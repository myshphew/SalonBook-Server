import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose, { Types } from "mongoose";
import { cleanUp, createUser, request } from "./helpers.js";

const { addDays, bookableDates } = await import("../src/config/salon.js");
const { Appointment, prepareAppointments } = await import("../src/models/appointment.js");
const { Service } = await import("../src/models/service.js");
const { Transaction } = await import("../src/models/transaction.js");
const { User } = await import("../src/models/user.js");

// A name that only this run uses, because other tests add customers at the same time.
const mark = new Types.ObjectId().toString();
const customer = await createUser({ name: `Zoya (${mark})` });
const other = await createUser({ name: `Arif ${mark}` });
const admin = await createUser({ role: "admin", name: `Admin ${mark}` });
const secondAdmin = await createUser({ role: "admin" });
const service = await Service.create({
  serviceName: "Overview test service",
  category: "Makeup",
  description: "Only used by the overview tests.",
  price: 40,
  duration: 30,
  image: "https://i.ibb.co/test/photo.jpg",
  status: "inactive",
});

const sessions = () => mongoose.connection.collection("session");

cleanUp(() => Transaction.deleteMany({ customerId: customer.id }));
cleanUp(() => Appointment.deleteMany({ serviceId: service._id }));
cleanUp(() => Service.deleteOne({ _id: service._id }));
cleanUp(() => sessions().deleteMany({ userId: { $in: [customer.id, other.id, admin.id] } }));
await prepareAppointments();

// Far from the dates in the other test files.
let day = 335 + Math.floor(Math.random() * 15);
const book = (values: Record<string, unknown> = {}) =>
  Appointment.create({
    serviceId: service._id,
    customerId: customer.id,
    appointmentDate: addDays(bookableDates().today, day++),
    timeSlot: "13:00",
    servicePrice: 40,
    ...values,
  });

const list = (query: string, token = admin.token) => request(`/admin/users?${query}`, { token });
const block = (id: Types.ObjectId | string, isBlocked: unknown, token = admin.token) =>
  request(`/admin/users/${id}/block`, { method: "PATCH", token, body: { isBlocked } });

// ---- Manage users ----

test("only an admin reads users, transactions and the admin totals", async () => {
  const paths = ["/admin/users", `/admin/users/${other.id}`, "/admin/transactions", "/stats/admin"];
  for (const path of paths) {
    assert.equal((await request(path)).status, 401, path);
    assert.equal((await request(path, { token: customer.token })).status, 403, path);
    assert.equal((await request(path, { token: admin.token })).status, 200, path);
  }
  assert.equal((await request("/stats/customer", { token: admin.token })).status, 403);
  assert.equal((await block(other.id, true, customer.token)).status, 403);
});

test("the list has customers only, with search and status", async () => {
  const all = await list(`search=${mark}`);
  const names = all.body.users.map(({ name }: { name: string }) => name);
  assert.deepEqual(names.sort(), [`Arif ${mark}`, `Zoya (${mark})`]);
  // Nothing beyond what the page shows.
  assert.deepEqual(
    Object.keys(all.body.users[0]).filter(
      (key) => !["_id", "name", "email", "image", "phone", "isBlocked", "createdAt"].includes(key),
    ),
    [],
  );
  // By email, in any case, and with special characters taken literally.
  assert.equal((await list(`search=${String(other.id).toUpperCase()}`)).body.total, 1);
  assert.equal((await list(`search=${encodeURIComponent(`(${mark})`)}`)).body.total, 1);
  assert.equal((await list(`search=.*${mark}.*`)).body.total, 0);
  assert.equal((await list("status=wrong")).status, 400);
  assert.equal((await list(`search=${"a".repeat(81)}`)).status, 400);
});

test("details show the customer and how many appointments they have", async () => {
  const { body } = await request(`/admin/users/${other.id}`, { token: admin.token });
  assert.equal(body.name, `Arif ${mark}`);
  assert.deepEqual(body.appointments, { total: 0, pending: 0, confirmed: 0, cancelled: 0 });
  for (const id of ["nope", new Types.ObjectId(), secondAdmin.id]) {
    assert.equal((await request(`/admin/users/${id}`, { token: admin.token })).status, 404);
  }
});

test("blocking ends the sessions and every request, and unblocking gives access back", async () => {
  const target = await createUser({ name: `Blocked ${mark}` });
  cleanUp(() => sessions().deleteMany({ userId: target.id }));
  await sessions().insertMany([
    { userId: target.id, token: `a-${target.id}` },
    { userId: target.id, token: `b-${target.id}` },
    { userId: other.id, token: `c-${target.id}` },
  ]);
  assert.equal((await request("/stats/customer", { token: target.token })).status, 200);

  const blocked = await block(target.id, true);
  assert.equal(blocked.status, 200);
  assert.equal(blocked.body.isBlocked, true);
  assert.equal(await sessions().countDocuments({ userId: target.id }), 0);
  assert.equal(await sessions().countDocuments({ userId: other.id }), 1);

  // The token is still valid for a few minutes, and is refused all the same.
  const refused = await request("/stats/customer", { token: target.token });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, "blocked");
  assert.equal((await list(`search=Blocked ${mark}&status=blocked`)).body.total, 1);
  assert.equal((await list(`search=Blocked ${mark}&status=active`)).body.total, 0);

  assert.equal((await block(target.id, false)).body.isBlocked, false);
  assert.equal((await request("/stats/customer", { token: target.token })).status, 200);
});

test("admins can't be blocked, by others or by themselves", async () => {
  for (const id of [secondAdmin.id, admin.id]) {
    assert.equal((await block(id, true)).status, 404);
    assert.equal((await User.findById(id).lean())?.isBlocked, false);
  }
});

test("blocking changes nothing else, and needs a clear yes or no", async () => {
  for (const value of ["true", 1, undefined, null]) assert.equal((await block(other.id, value)).status, 400);
  const { status } = await request(`/admin/users/${other.id}/block`, {
    method: "PATCH",
    token: admin.token,
    body: { isBlocked: false, role: "admin", name: "Changed" },
  });
  assert.equal(status, 200);
  const saved = await User.findById(other.id).lean();
  assert.equal(saved?.role, "customer");
  assert.equal(saved?.name, `Arif ${mark}`);
});

// ---- Overview and transactions ----

test("a customer's totals count only their own, and show what comes next", async () => {
  const empty = await request("/stats/customer", { token: other.token });
  assert.deepEqual(empty.body, {
    appointments: { total: 0, pending: 0, confirmed: 0, cancelled: 0 },
    next: null,
  });

  const today = bookableDates().today;
  await book({ appointmentDate: addDays(today, -3), timeSlot: "10:00", status: "confirmed" });
  await book({ status: "cancelled" });
  const next = await book({ status: "confirmed" });
  await book();
  const { body } = await request("/stats/customer", { token: customer.token });
  assert.deepEqual(body.appointments, { total: 4, pending: 1, confirmed: 2, cancelled: 1 });
  // Not the past one, and not the cancelled one.
  assert.equal(body.next._id, next.id);
  assert.equal(body.next.service.serviceName, "Overview test service");
});

test("the admin sees six totals and the newest requests", async () => {
  const newest = await book();
  const { body } = await request("/stats/admin", { token: admin.token });
  const { customers, activeServices, appointments, payments } = body;
  for (const value of [customers, activeServices, appointments.total, payments]) {
    assert.ok(Number.isInteger(value));
  }
  assert.ok(customers >= 2);
  assert.equal(appointments.total, appointments.pending + appointments.confirmed + appointments.cancelled);
  assert.ok(body.newest.length <= 5);
  assert.ok(body.newest.every(({ status }: { status: string }) => status === "pending"));
  assert.ok(body.newest.some(({ _id }: { _id: string }) => _id === newest.id));
});

test("transactions can be read, and no route changes them", async () => {
  const appointment = await book({ status: "confirmed", paymentStatus: "paid" });
  const transaction = await Transaction.create({
    appointmentId: appointment._id,
    customerId: customer.id,
    amount: 40,
    currency: "usd",
    stripeSessionId: `cs_test_${mark}`,
    status: "paid",
  });
  const { body } = await request("/admin/transactions?limit=50", { token: admin.token });
  const found = body.transactions.find(({ _id }: { _id: string }) => _id === transaction.id);
  assert.equal(found.amount, 40);
  assert.equal(found.currency, "usd");
  assert.equal(found.status, "paid");
  assert.equal(found.stripeSessionId, `cs_test_${mark}`);
  assert.equal(found.customer.name, `Zoya (${mark})`);
  assert.equal(found.service.serviceName, "Overview test service");
  assert.equal(found.appointmentDate, appointment.appointmentDate);
  assert.ok(found.createdAt);

  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    for (const path of ["/admin/transactions", `/admin/transactions/${transaction.id}`]) {
      const result = await request(path, { method, token: admin.token, body: { status: "paid" } });
      assert.equal(result.status, 404, `${method} ${path}`);
    }
  }
});
