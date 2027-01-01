import Stripe from "stripe";
import { HttpError } from "../middleware/errors.js";
import { env } from "./env.js";

const key = env.STRIPE_SECRET_KEY;
// This project takes test payments only, so a live key is never used.
const isTestKey = /^(sk|rk)_test_/.test(key ?? "");
if (key && !isTestKey) console.error("STRIPE_SECRET_KEY isn't a test key, so payments are off.");

/** Missing without a test key. The rest of the server still works. */
export const stripe =
  key && isTestKey ? new Stripe(key, { maxNetworkRetries: 2, timeout: 15_000 }) : undefined;

export function requireStripe() {
  if (!stripe) throw new HttpError(503, "Payments aren't available right now. Try again later.");
  return stripe;
}

/** Every price on SalonBook is in US dollars. */
export const CURRENCY = "usd";

/** Stripe counts in cents. Rounding removes the tiny errors in numbers such as 60.35 * 100. */
export const toCents = (dollars: number) => Math.round(dollars * 100);

/** Logs what kind of problem it was. Stripe's full message can contain part of the key. */
function logStripeError(action: string, error: unknown) {
  const details = error instanceof Stripe.errors.StripeError ? [error.type, error.code] : [error];
  console.error(`Stripe couldn't ${action}:`, ...details);
}

export async function askStripe<Result>(action: string, request: () => Promise<Result>) {
  try {
    return await request();
  } catch (error) {
    logStripeError(action, error);
    throw new HttpError(502, "Stripe isn't answering right now. Nothing was charged. Try again.");
  }
}

/** Returns undefined when this Stripe account doesn't have the page, such as after a key change. */
export function readCheckout(sessionId: string) {
  return askStripe("read a Checkout page", async () => {
    try {
      return await requireStripe().checkout.sessions.retrieve(sessionId);
    } catch (error) {
      if (error instanceof Stripe.errors.StripeError && error.code === "resource_missing") return;
      throw error;
    }
  });
}

/** Closes a Checkout page so that nobody can pay on it. Does nothing if it's already closed. */
export async function closeCheckout(sessionId: string) {
  try {
    await stripe?.checkout.sessions.expire(sessionId);
  } catch (error) {
    // Already paid or expired. If it was paid, the webhook still records the money.
    logStripeError("close a Checkout page", error);
  }
}
