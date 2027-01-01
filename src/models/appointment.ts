import { model, Schema, type InferSchemaType, type Types } from "mongoose";
import { runOnce } from "../config/run-once.js";
import { timeSlots } from "../config/salon.js";

export const appointmentStatuses = ["pending", "confirmed", "cancelled"] as const;
export type AppointmentStatus = (typeof appointmentStatuses)[number];

/** These hold their time slot. A cancelled appointment gives it back. */
export const activeStatuses = ["pending", "confirmed"] as const;

const schema = new Schema(
  {
    serviceId: { type: Schema.Types.ObjectId, ref: "Service", required: true },
    customerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    /** The date at the salon, as "2027-01-14", so time zones can't move it. */
    appointmentDate: { type: String, required: true },
    timeSlot: { type: String, enum: timeSlots, required: true },
    message: { type: String, default: "" },
    /** US dollars, copied from the service when the request was sent. */
    servicePrice: { type: Number, required: true },
    status: { type: String, enum: appointmentStatuses, default: "pending" },
    /** Only the Stripe webhook changes this. */
    paymentStatus: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
    /** The latest Stripe Checkout page. Left out of every answer unless asked for. */
    checkoutSessionId: { type: String, select: false },
  },
  // prepareAppointments() below creates the indexes.
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, autoIndex: false },
);

// The database itself refuses a second active appointment in the same slot, even
// when two requests arrive at the same moment.
schema.index(
  { appointmentDate: 1, timeSlot: 1 },
  {
    name: "one_active_appointment_per_slot",
    unique: true,
    partialFilterExpression: { status: { $in: activeStatuses } },
  },
);
schema.index({ customerId: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ serviceId: 1, status: 1 });
schema.index({ checkoutSessionId: 1 }, { sparse: true });

export type AppointmentRecord = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const Appointment = model("Appointment", schema, "appointments");

/** Call before saving a request. Without the unique index, a slot could be taken twice. */
export const prepareAppointments = runOnce(() => Appointment.createIndexes());
