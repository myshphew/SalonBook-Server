import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { Service } from "../src/models/service.js";
import { cleanUp, createUser, request } from "./helpers.js";

// Every name carries this word, so the tests find only their own services.
const tag = `t${new Types.ObjectId().toString()}`;
cleanUp(() => Service.deleteMany({ serviceName: { $regex: tag } }));

const admin = await createUser({ role: "admin" });
const customer = await createUser();
const blocked = await createUser({ isBlocked: true });

const values = {
  serviceName: `${tag} cut`,
  category: "Haircut & Styling",
  description: "A test service with a description.",
  price: 50,
  duration: 45,
  image: "https://i.ibb.co/abc/photo.jpg",
};

const create = (changes: object = {}, token: string | undefined = admin.token) =>
  request("/services", { method: "POST", token, body: { ...values, ...changes } });
const find = (query: string) => request(`/services?search=${tag}&${query}`);
const names = (body: { services: { serviceName: string }[] }) =>
  body.services.map((service) => service.serviceName.replace(`${tag} `, ""));

await create({ serviceName: `${tag} a`, price: 90, duration: 30 });
await create({ serviceName: `${tag} b`, price: 20, duration: 90, category: "Makeup" });
await create({ serviceName: `${tag} c.*`, price: 60.5, duration: 120 });
const hidden = await create({ serviceName: `${tag} hidden`, status: "inactive" });

test("only an admin can add, change or delete a service", async () => {
  const id = hidden.body._id;
  for (const [token, status] of [[undefined, 401], [customer.token, 403], [blocked.token, 403]] as const) {
    assert.equal((await request("/services", { method: "POST", token, body: values })).status, status);
    assert.equal((await request(`/services/${id}`, { method: "PATCH", token, body: { price: 1 } })).status, status);
    assert.equal((await request(`/services/${id}`, { method: "DELETE", token })).status, status);
    assert.equal((await request("/admin/services", { token })).status, status);
  }
});

test("new services are active by default", async () => {
  const { status, body } = await create({ serviceName: `${tag} default` });
  assert.equal(status, 201);
  assert.equal(body.status, "active");
  assert.ok(body.createdAt);
  await request(`/services/${body._id}`, { method: "DELETE", token: admin.token });
});

test("refuses values that break the rules, and names the field", async () => {
  const wrong: [string, unknown][] = [
    ["price", 0],
    ["price", -5],
    ["price", "50"],
    ["price", 10.999],
    ["price", { $gt: 0 }],
    ["duration", 0],
    ["duration", -30],
    ["duration", 30.5],
    ["category", "Tattoos"],
    ["status", "deleted"],
    ["serviceName", "  "],
    ["description", "short"],
    ["image", "https://example.com/photo.jpg"],
    ["image", "https://i.ibb.co.example.com/photo.jpg"],
    ["image", "javascript:alert(1)"],
  ];
  for (const [field, value] of wrong) {
    const { status, body } = await create({ [field]: value });
    assert.equal(status, 400, `${field}: ${JSON.stringify(value)}`);
    assert.equal(body.field, field);
  }
});

test("the public list shows active services only", async () => {
  const { body } = await find("");
  assert.deepEqual(names(body).sort(), ["a", "b", "c.*"]);
  assert.equal(body.total, 3);
});

test("the admin list also shows inactive services", async () => {
  const { body } = await request(`/admin/services?search=${tag}`, { token: admin.token });
  assert.ok(names(body).includes("hidden"));
});

test("sorts by price both ways", async () => {
  assert.deepEqual(names((await find("sort=price-asc")).body), ["b", "c.*", "a"]);
  assert.deepEqual(names((await find("sort=price-desc")).body), ["a", "c.*", "b"]);
});

test("filters by category and by duration", async () => {
  assert.deepEqual(names((await find("category=Makeup")).body), ["b"]);
  assert.deepEqual(names((await find("duration=short")).body), ["a"]);
  assert.deepEqual(names((await find("duration=medium")).body), ["b"]);
  assert.deepEqual(names((await find("duration=long")).body), ["c.*"]);
});

test("splits the list into pages", async () => {
  const first = await find("sort=price-asc&limit=2&page=1");
  const second = await find("sort=price-asc&limit=2&page=2");
  assert.deepEqual([...names(first.body), ...names(second.body)], ["b", "c.*", "a"]);
  assert.equal(first.body.pages, 2);
});

test("treats search text as plain text, in any case", async () => {
  const search = (text: string) => request(`/services?search=${encodeURIComponent(text)}`);
  assert.deepEqual(names((await search(`${tag.toUpperCase()} C.*`)).body), ["c.*"]);
  assert.deepEqual(names((await search(`${tag} .*`)).body), []);
  assert.equal((await search("$ne")).status, 200);
  assert.equal((await search("x".repeat(81))).status, 400);
  // A list or an object instead of text.
  assert.equal((await request("/services?search=a&search=b")).status, 400);
  assert.equal((await request("/services?search[$ne]=a")).status, 200);
});

test("opening a service needs an account", async () => {
  const { body } = await find("");
  const path = `/services/${body.services[0]._id}`;
  assert.equal((await request(path)).status, 401);
  assert.equal((await request(path, { token: blocked.token })).status, 403);
  assert.equal((await request(path, { token: customer.token })).status, 200);
});

test("an invalid or unknown ID gives a clear 404", async () => {
  for (const id of ["nope", "123456789012", new Types.ObjectId().toString()]) {
    const { status, body } = await request(`/services/${id}`, { token: customer.token });
    assert.equal(status, 404);
    assert.equal(body.message, "We couldn't find that service.");
  }
});

test("customers can't open an inactive service, and admins can", async () => {
  const path = `/services/${hidden.body._id}`;
  const { status, body } = await request(path, { token: customer.token });
  assert.equal(status, 404);
  assert.equal(body.code, "inactive");
  assert.equal((await request(path, { token: admin.token })).status, 200);
});

test("an update changes only the fields that were sent", async () => {
  const path = `/services/${hidden.body._id}`;
  const update = (body: object) => request(path, { method: "PATCH", token: admin.token, body });
  const { status, body } = await update({ price: 75, _id: "x", createdAt: "2000-01-01" });
  assert.equal(status, 200);
  assert.equal(body.price, 75);
  assert.equal(body.status, "inactive");
  assert.equal(body.createdAt, hidden.body.createdAt);
  assert.equal((await update({})).status, 400);
  assert.equal((await update({ price: -1 })).status, 400);
  assert.equal((await update({ status: "active" })).body.status, "active");
  await update({ status: "inactive" });
});

test("deletes a service", async () => {
  const { body } = await create({ serviceName: `${tag} delete` });
  const remove = () => request(`/services/${body._id}`, { method: "DELETE", token: admin.token });
  assert.equal((await remove()).status, 204);
  assert.equal((await remove()).status, 404);
});

test("lists all seven categories with the number of active services", async () => {
  const { body } = await request("/services/categories");
  assert.equal(body.length, 7);
  assert.equal(body[0].name, "Haircut & Styling");
  assert.ok(body[0].count >= 2);
});
