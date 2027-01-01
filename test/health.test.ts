import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import { createUser, request } from "./helpers.js";

// Vercel pauses the server between requests. Mongoose then reports the connection
// as lost until its next heartbeat, although the database still answers.
function pause() {
  (mongoose.connection as unknown as { _lastHeartbeatAt: number })._lastHeartbeatAt = 1;
}

test("says the database is connected", async () => {
  const { status, body } = await request("/health");
  assert.equal(status, 200);
  assert.equal(body.database, "connected");
});

test("still says so after the server was paused", async () => {
  pause();
  assert.equal((await request("/health")).status, 200);
});

test("answers quickly after the server was paused", async () => {
  const { token } = await createUser();
  pause();
  const start = Date.now();
  assert.equal((await request("/uploads/service", { method: "POST", token })).status, 403);
  const took = Date.now() - start;
  assert.ok(took < 2000, `took ${took} ms`);
});
