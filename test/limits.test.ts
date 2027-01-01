import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import { API_URL, createUser, request } from "./helpers.js";

const counts = () => mongoose.connection.collection<{ _id: string; hits: number; resetAt: Date }>("requestCounts");

// An empty request is refused with 400, so nothing is saved, but it still counts.
const ask = (token: string) => request("/appointments", { method: "POST", token, body: {} });

test("the sixteenth appointment request in ten minutes is refused, even when they arrive together", async () => {
  const { id, token } = await createUser();
  const results = await Promise.all(Array.from({ length: 18 }, () => ask(token)));
  assert.deepEqual(
    results.map(({ status }) => status).sort(),
    [...Array(15).fill(400), ...Array(3).fill(429)],
  );
  const refused = results.find(({ status }) => status === 429);
  assert.equal(refused?.body.code, "limited");
  assert.match(refused?.body.message, /Wait ten minutes/);

  // Someone else isn't affected, and neither are the other routes.
  const other = await createUser();
  assert.equal((await ask(other.token)).status, 400);
  assert.equal((await request("/appointments", { token })).status, 200);

  // Once the time is over, the count starts again.
  await counts().updateOne({ _id: `appointments:${id.toString()}` }, { $set: { resetAt: new Date(0) } });
  assert.equal((await ask(token)).status, 400);
  assert.equal((await counts().findOne({ _id: `appointments:${id.toString()}` }))?.hits, 1);
});

test("checkout and uploads have their own limits", async () => {
  const { id, token } = await createUser();
  const until = new Date(Date.now() + 60_000);
  await counts().insertMany([
    { _id: `checkout:${id.toString()}`, hits: 15, resetAt: until },
    { _id: `uploads:${id.toString()}`, hits: 30, resetAt: until },
  ]);
  const path = `/appointments/${new mongoose.Types.ObjectId().toString()}/checkout`;
  assert.equal((await request(path, { method: "POST", token })).status, 429);
  assert.equal((await request("/uploads/profile", { method: "POST", token, body: new FormData() })).status, 429);

  const response = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.ok(Number(response.headers.get("retry-after")) > 0);
});

test("a request without a token is refused before it's counted", async () => {
  const before = await counts().countDocuments({ _id: /undefined/ });
  assert.equal((await request("/appointments", { method: "POST", body: {} })).status, 401);
  assert.equal(await counts().countDocuments({ _id: /undefined/ }), before);
});
