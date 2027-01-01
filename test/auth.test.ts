import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPair } from "jose";
import { Types } from "mongoose";
import { createToken, createUser, request } from "./helpers.js";

// Admin photo uploads need a token, an unblocked account and the right role.
const upload = (token?: string) => request("/uploads/service", { method: "POST", token });

test("refuses a request without a token", async () => {
  assert.equal((await upload()).status, 401);
});

test("refuses tokens that are made up, expired, or meant for another site", async () => {
  const { id } = await createUser({ role: "admin" });
  const otherKey = (await generateKeyPair("EdDSA")).privateKey;
  const bad = [
    "not-a-token",
    await createToken(id.toString(), { key: otherKey }),
    await createToken(id.toString(), { expires: "-1m" }),
    await createToken(id.toString(), { issuer: "https://example.com" }),
    await createToken(id.toString(), { audience: "https://example.com" }),
    await createToken("not-an-id"),
    await createToken(new Types.ObjectId().toString()),
  ];
  for (const token of bad) assert.equal((await upload(token)).status, 401);
});

test("refuses a customer on an admin route", async () => {
  const { token } = await createUser();
  assert.equal((await upload(token)).status, 403);
});

test("refuses a blocked account even though its token is still valid", async () => {
  const { User } = await import("../src/models/user.js");
  const { id, token } = await createUser({ role: "admin" });
  assert.equal((await upload(token)).status, 400); // allowed in, but no photo was sent

  await User.updateOne({ _id: id }, { isBlocked: true });
  const { status, body } = await upload(token);
  assert.equal(status, 403);
  assert.equal(body.code, "blocked");
});
