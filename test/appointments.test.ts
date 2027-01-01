import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { Types } from "mongoose";
import { cleanUp, createUser, request, resetLimits } from "./helpers.js";

const { Appointment } = await import("../src/models/appointment.js");
const { Service } = await import("../src/models/service.js");
const { addDays, bookableDates, salonNow, timeSlots } = await import("../src/config/salon.js");

const customer = await createUser({ name: "Nadia Customer" });
const other = await createUser({ name: "Other Customer" });
const admin = await createUser({ role: "admin" });
const blocked = await createUser({ isBlocked: true });

const service = await Service.create({
  serviceName: "Appointment test service",
  category: "Makeup",
  description: "Only used by the appointment tests.",
  price: 42.5,
  duration: 30,
  image: "https://i.ibb.co/test/photo.jpg",
  status: "inactive",
});

cleanUp(() => Appointment.deleteMany({ serviceId: service._id }));
cleanUp(() => Service.deleteOne({ _id: service._id }));

// Every test uses its own dates, far from the ones used by hand.
const { today } = bookableDates();
let day = 180 + Math.floor(Math.random() * 120);
const nextDate = () => addDays(today, day++);

const ask = (token: string | undefined, body: Record<string, unknown> = {}) =>
  request("/appointments", {
    method: "POST",
    token,
    body: {
      serviceId: service._id.toString(),
      appointmentDate: nextDate(),
      timeSlot: "10:00",
      ...body,
    },
  });
const patch = (path: string, token?: string) => request(path, { method: "PATCH", token });

beforeEach(async () => void (await resetLimits()));

before(async () => {
  // Active only while the tests run, and only ever in salonbook-test.
  await Service.updateOne({ _id: service._id }, { status: "active" });
});

test("a request starts as Pending and Unpaid, with the price from the service", async () => {
  const date = nextDate();
  const { status, body } = await ask(customer.token, {
    appointmentDate: date,
    timeSlot: "13:00",
    message: "  <b>Ring the bell</b>  ",
    // None of these may be chosen by the customer.
    servicePrice: 1,
    status: "confirmed",
    paymentStatus: "paid",
    customerId: other.id.toString(),
  });
  assert.equal(status, 201);
  assert.equal(body.status, "pending");
  assert.equal(body.paymentStatus, "unpaid");
  assert.equal(body.servicePrice, 42.5);
  assert.equal(body.appointmentDate, date);
  assert.equal(body.timeSlot, "13:00");
  assert.equal(body.message, "<b>Ring the bell</b>");
  assert.equal(body.service.serviceName, "Appointment test service");
  assert.equal(body.customer._id, customer.id.toString());

  // A later price change leaves the saved price alone.
  await Service.updateOne({ _id: service._id }, { price: 99 });
  const again = await request(`/appointments/${body._id}`, { token: customer.token });
  assert.equal(again.body.servicePrice, 42.5);
  await Service.updateOne({ _id: service._id }, { price: 42.5 });
});

test("only signed-in, unblocked customers can send a request", async () => {
  assert.equal((await ask(undefined)).status, 401);
  assert.equal((await ask(admin.token)).status, 403);
  assert.equal((await ask(blocked.token)).status, 403);
});

test("dates and times are checked", async () => {
  const wrong: [Record<string, unknown>, string][] = [
    [{ appointmentDate: addDays(today, -1) }, "appointmentDate"],
    [{ appointmentDate: addDays(today, 366) }, "appointmentDate"],
    [{ appointmentDate: "2027-02-31" }, "appointmentDate"],
    [{ appointmentDate: "soon" }, "appointmentDate"],
    [{ appointmentDate: { $gt: "" } }, "appointmentDate"],
    [{ appointmentDate: undefined }, "appointmentDate"],
    [{ timeSlot: "12:00" }, "timeSlot"],
    [{ timeSlot: undefined }, "timeSlot"],
    [{ message: "x".repeat(501) }, "message"],
    [{ serviceId: "nope" }, "serviceId"],
    [{ serviceId: { $ne: null } }, "serviceId"],
  ];
  for (const [body, field] of wrong) {
    const result = await ask(customer.token, body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.body.field, field, JSON.stringify(body));
  }
});

test("the salon's clock decides which day it is", () => {
  // 19:00 in London is already the next day in Dhaka.
  assert.deepEqual(salonNow(new Date("2027-01-14T19:00:00Z")), { today: "2027-01-15", time: "01:00" });
  assert.deepEqual(salonNow(new Date("2027-01-14T18:00:00Z")), { today: "2027-01-15", time: "00:00" });
  assert.equal(addDays("2027-12-31", 1), "2028-01-01");
});

test("a slot that has passed today can't be requested", async () => {
  const { time } = salonNow();
  const passed = timeSlots.filter((slot) => slot <= time);
  const { body } = await request("/appointments/slots", { token: customer.token });
  assert.equal(body.today, today);
  for (const slot of body.slots) assert.equal(slot.status === "past", passed.includes(slot.time), slot.time);

  const [slot] = passed;
  if (!slot) return;
  const result = await ask(customer.token, { appointmentDate: today, timeSlot: slot });
  assert.equal(result.status, 400);
  assert.equal(result.body.field, "timeSlot");
});

test("inactive and missing services can't be requested", async () => {
  await Service.updateOne({ _id: service._id }, { status: "inactive" });
  const inactive = await ask(customer.token);
  await Service.updateOne({ _id: service._id }, { status: "active" });
  assert.equal(inactive.status, 409);
  assert.equal(inactive.body.code, "inactive");
  assert.equal((await ask(customer.token, { serviceId: new Types.ObjectId().toString() })).status, 404);
});

test("six requests for one slot at the same moment give one appointment", async () => {
  const body = { appointmentDate: nextDate(), timeSlot: "11:30" } as const;
  const results = await Promise.all(
    [customer, other, customer, other, customer, other].map(({ token }) => ask(token, body)),
  );
  assert.equal(results.filter(({ status }) => status === 201).length, 1);
  const refused = results.filter(({ status }) => status === 409);
  assert.equal(refused.length, 5);
  for (const { body } of refused) {
    assert.equal(body.code, "slot_taken");
    assert.equal(body.field, "timeSlot");
  }
  assert.equal(await Appointment.countDocuments({ ...body, serviceId: service._id }), 1);
});

test("a taken slot shows as booked, and cancelling frees it", async () => {
  const appointmentDate = nextDate();
  const first = await ask(customer.token, { appointmentDate });
  const slotAt10 = async () => {
    const { body } = await request(`/appointments/slots?date=${appointmentDate}`, { token: other.token });
    assert.equal(body.slots.length, timeSlots.length);
    return body.slots[0];
  };
  assert.deepEqual(await slotAt10(), { time: "10:00", status: "booked" });
  assert.equal((await ask(other.token, { appointmentDate })).status, 409);

  // It stays taken once the salon has confirmed it.
  assert.equal((await patch(`/admin/appointments/${first.body._id}/confirm`, admin.token)).status, 200);
  assert.equal((await ask(other.token, { appointmentDate })).status, 409);

  assert.equal((await patch(`/admin/appointments/${first.body._id}/cancel`, admin.token)).status, 200);
  assert.equal((await slotAt10()).status, "free");
  assert.equal((await ask(other.token, { appointmentDate })).status, 201);
});

test("customers see and cancel only their own appointments", async () => {
  const mine = await ask(customer.token);
  const path = `/appointments/${mine.body._id}`;

  assert.equal((await request(path, { token: customer.token })).status, 200);
  assert.equal((await request(path, { token: other.token })).status, 404);
  assert.equal((await patch(`${path}/cancel`, other.token)).status, 404);
  assert.equal((await patch(`${path}/cancel`)).status, 401);
  assert.equal((await request("/appointments/nope", { token: customer.token })).status, 404);

  const { body } = await request("/appointments?limit=50", { token: other.token });
  assert.ok(body.total >= 1);
  for (const item of body.appointments) assert.equal(item.customer._id, other.id.toString());
});

test("a customer can cancel a pending request, but not a confirmed one", async () => {
  const pending = await ask(customer.token);
  const results = await Promise.all([
    patch(`/appointments/${pending.body._id}/cancel`, customer.token),
    patch(`/appointments/${pending.body._id}/cancel`, customer.token),
  ]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);

  const confirmed = await ask(customer.token);
  await patch(`/admin/appointments/${confirmed.body._id}/confirm`, admin.token);
  const refused = await patch(`/appointments/${confirmed.body._id}/cancel`, customer.token);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /only the salon/);
});

test("only an admin confirms, and only a pending request", async () => {
  const { body } = await ask(customer.token);
  const path = `/admin/appointments/${body._id}`;
  assert.equal((await patch(`${path}/confirm`, customer.token)).status, 403);
  assert.equal((await patch(`${path}/cancel`, customer.token)).status, 403);
  assert.equal((await request("/admin/appointments", { token: customer.token })).status, 403);

  const confirmed = await patch(`${path}/confirm`, admin.token);
  assert.equal(confirmed.body.status, "confirmed");
  assert.equal(confirmed.body.paymentStatus, "unpaid");
  assert.equal((await patch(`${path}/confirm`, admin.token)).status, 409);
  assert.equal((await patch(`${path}/cancel`, admin.token)).body.status, "cancelled");
  assert.equal((await patch(`${path}/cancel`, admin.token)).status, 409);
  assert.equal((await patch(`${path}/confirm`, admin.token)).status, 409);
});

test("the admin sees everybody's appointments and can filter by status", async () => {
  const { body } = await request("/admin/appointments?status=confirmed&limit=50", { token: admin.token });
  assert.ok(body.total >= 1);
  for (const item of body.appointments) assert.equal(item.status, "confirmed");
  assert.equal((await request("/admin/appointments?status=paid", { token: admin.token })).status, 400);
});

test("a service with active appointments can't be deleted", async () => {
  const { body } = await ask(customer.token);
  const remove = () => request(`/services/${service._id}`, { method: "DELETE", token: admin.token });
  const refused = await remove();
  assert.equal(refused.status, 409);
  assert.equal(refused.body.code, "in_use");
  assert.ok(await Service.exists({ _id: service._id }));

  // A deleted service leaves its old appointments readable.
  await Appointment.updateMany({ serviceId: service._id }, { status: "cancelled" });
  assert.equal((await remove()).status, 204);
  const old = await request(`/appointments/${body._id}`, { token: customer.token });
  assert.equal(old.status, 200);
  assert.equal(old.body.service, null);
});
