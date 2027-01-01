import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import { runOnce } from "../config/run-once.js";

/** Written only by the Stripe webhook. No route changes or deletes one. */
const schema = new Schema(
  {
    appointmentId: { type: Schema.Types.ObjectId, ref: "Appointment", required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    /** In the currency's main unit, so 85 means $85. */
    amount: { type: Number, required: true },
    currency: { type: String, required: true },
    stripeSessionId: { type: String, required: true },
    status: { type: String, enum: ["paid", "failed"], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, autoIndex: false },
);

// Stripe can send the same event more than once. One Checkout page gives one record.
schema.index({ stripeSessionId: 1 }, { unique: true });
schema.index({ appointmentId: 1 });
schema.index({ createdAt: -1 });

export type TransactionRecord = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const Transaction = model("Transaction", schema, "transactions");

/** Call before saving, so that the unique index is there. */
export const prepareTransactions = runOnce(() => Transaction.createIndexes());
