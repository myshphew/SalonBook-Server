import type { RequestHandler } from "express";
import { isValidObjectId } from "mongoose";
import type Stripe from "stripe";
import { env } from "../config/env.js";
import { CURRENCY, requireStripe, toCents } from "../config/stripe.js";
import { HttpError } from "../middleware/errors.js";
import { Appointment } from "../models/appointment.js";
import { isDuplicate } from "../models/duplicate.js";
import { prepareTransactions, Transaction } from "../models/transaction.js";

/** The only place where an appointment becomes Paid. */
export const receiveStripeEvent: RequestHandler = async (req, res) => {
  const stripe = requireStripe();
  if (!env.STRIPE_WEBHOOK_SECRET) throw new HttpError(503, "The webhook isn't set up.");

  let event: Stripe.Event;
  try {
    // Needs the exact bytes that Stripe signed, so the body isn't parsed before this.
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"] ?? "",
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    throw new HttpError(400, "The signature isn't valid.");
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      // Completed can also mean "still waiting for the money".
      if (event.data.object.payment_status === "paid") await record(event.data.object, "paid");
      break;
    case "checkout.session.async_payment_failed":
      await record(event.data.object, "failed");
      break;
  }
  // An error above leaves with a 500 instead, and Stripe sends the event again later.
  res.json({ received: true });
};

async function record(session: Stripe.Checkout.Session, status: "paid" | "failed") {
  const { appointmentId, customerId } = session.metadata ?? {};
  const appointment = isValidObjectId(appointmentId)
    ? await Appointment.findById(appointmentId).select("customerId servicePrice").lean()
    : null;

  // One Stripe account can serve other projects, and this one on localhost. Their
  // events arrive here too, and sending them again wouldn't help.
  if (!appointment) {
    console.warn("Ignored a Stripe payment for an appointment that isn't in this database.");
    return;
  }

  const matches =
    session.currency === CURRENCY &&
    session.amount_total === toCents(appointment.servicePrice) &&
    customerId === appointment.customerId.toString();
  if (!matches) {
    console.error(`A Stripe payment doesn't match appointment ${appointment._id}. Nothing was changed.`);
    throw new HttpError(400, "The payment doesn't match the appointment.");
  }

  await prepareTransactions();
  const values = {
    appointmentId: appointment._id,
    customerId: appointment.customerId,
    amount: appointment.servicePrice,
    currency: CURRENCY,
  };
  try {
    // Sending the same event again finds the same record and changes nothing.
    await Transaction.updateOne(
      { stripeSessionId: session.id },
      // "Failed" never replaces "Paid", because it's only written to a new record.
      status === "paid"
        ? { $set: { status }, $setOnInsert: values }
        : { $setOnInsert: { ...values, status } },
      { upsert: true },
    );
  } catch (error) {
    // The same event is being saved by another request at this moment.
    if (!isDuplicate(error)) throw error;
  }

  if (status === "paid") {
    await Appointment.updateOne(
      { _id: appointment._id, paymentStatus: "unpaid" },
      { $set: { paymentStatus: "paid" } },
    );
  }
}
