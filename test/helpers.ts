// Runs the real app against the salonbook-test database, with its own signing key.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import mongoose, { Types } from "mongoose";

const uri = /^(mongodb(?:\+srv)?:\/\/[^/]+\/)[^?]*(\?.*)?$/.exec(process.env.MONGODB_URI ?? "");
if (!uri) throw new Error("Add MONGODB_URI to .env. The tests use the same server, in another database.");
process.env.MONGODB_URI = `${uri[1]}salonbook-test${uri[2] ?? ""}`;

// Stands in for the client, which publishes the public keys.
const { privateKey, publicKey } = await generateKeyPair("EdDSA");
const jwks = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: "test", alg: "EdDSA" }] });
const client = createServer((_req, res) => {
  res.setHeader("Content-Type", "application/json").end(jwks);
});
await new Promise<void>((resolve) => client.listen(0, "127.0.0.1", resolve));

export const CLIENT_URL = `http://127.0.0.1:${(client.address() as AddressInfo).port}`;
process.env.CLIENT_URL = CLIENT_URL;
process.env.IMGBB_API_KEY = "test-key";
// Made up, so a test that forgets to replace a Stripe call can't reach a real account.
process.env.STRIPE_SECRET_KEY = "sk_test_made_up";
export const WEBHOOK_SECRET = "whsec_made_up";
process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;

// Imported after the settings above, because the app reads them when it loads.
const { app } = await import("../src/app.js");
const { connectDatabase, disconnectDatabase } = await import("../src/config/db.js");
const { User } = await import("../src/models/user.js");

await connectDatabase();
if (mongoose.connection.name !== "salonbook-test") throw new Error("Wrong database. Nothing was run.");

const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
export const API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const userIds: Types.ObjectId[] = [];
const cleanups: (() => Promise<unknown>)[] = [];

/** Each file removes only what it created, so the files can run at the same time. */
export function cleanUp(task: () => Promise<unknown>) {
  cleanups.push(task);
}

/** One test file shares a few accounts, so clear their counts before they reach a limit. */
export const resetLimits = () =>
  mongoose.connection
    .collection<{ _id: string }>("requestCounts")
    .deleteMany({ _id: { $in: userIds.flatMap((id) => ["appointments", "checkout", "uploads"].map((name) => `${name}:${id.toString()}`)) } });

after(async () => {
  for (const task of cleanups) await task();
  await resetLimits();
  await User.deleteMany({ _id: { $in: userIds } });
  server.close();
  client.close();
  await disconnectDatabase();
});

type TestUser = { id: Types.ObjectId; token: string };

export async function createUser(
  values: { role?: "customer" | "admin"; isBlocked?: boolean; name?: string } = {},
): Promise<TestUser> {
  const id = new Types.ObjectId();
  userIds.push(id);
  await User.create({
    _id: id,
    name: "Test Customer",
    email: `${id.toString()}@example.test`,
    createdAt: new Date(),
    ...values,
  });
  return { id, token: await createToken(id.toString()) };
}

export function createToken(
  id: string,
  { issuer = CLIENT_URL, audience = CLIENT_URL, expires = "15m", key = privateKey } = {},
) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "EdDSA", kid: "test" })
    .setSubject(id)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key);
}

type Options = { method?: string; token?: string; body?: unknown };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Result = { status: number; body: any };

export async function request(
  path: string,
  { method = "GET", token, body }: Options = {},
): Promise<Result> {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers.set("Content-Type", "application/json");

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => undefined) };
}
