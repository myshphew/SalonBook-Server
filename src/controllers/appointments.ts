import type { Request, RequestHandler } from "express";
import { isValidObjectId, type QueryFilter, type SortOrder, type Types } from "mongoose";
import { z } from "zod";
import { bookableDates, timeSlots } from "../config/salon.js";
import { closeCheckout } from "../config/stripe.js";
import { currentUser } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import {
  activeStatuses,
  Appointment,
  appointmentStatuses,
  prepareAppointments,
  type AppointmentRecord,
  type AppointmentStatus,
} from "../models/appointment.js";
import { isDuplicate } from "../models/duplicate.js";
import { Service, type ServiceRecord } from "../models/service.js";
import { Transaction } from "../models/transaction.js";
import type { UserRecord } from "../models/user.js";
import { pageFields, pageInfo, skipTo } from "./paging.js";

// ---- What people may send ----

const date = z.iso.date("Choose a date.");

const slotsQuery = z.object({ date: date.optional() });

const newAppointment = z.object({
  serviceId: z
    .string({ error: "Choose a service." })
    .refine((id) => isValidObjectId(id), "We couldn't find that service."),
  appointmentDate: date,
  timeSlot: z.enum(timeSlots, { error: "Choose a time slot." }),
  message: z
    .string({ error: "Write the message as text." })
    .trim()
    .max(500, "Keep the message to 500 characters or fewer.")
    .default(""),
});

const listQuery = z.object({
  status: z.enum(appointmentStatuses, { error: "Choose a status from the list." }).optional(),
  ...pageFields(10),
});

// ---- Time slots ----

/** Each slot on one date, and whether it can still be requested. Never says who has it. */
export const listSlots: RequestHandler = async (req, res) => {
  const { today, time, lastDate } = bookableDates();
  const { date = today } = slotsQuery.parse(req.query);

  const taken = await Appointment.distinct("timeSlot", {
    appointmentDate: date,
    status: { $in: activeStatuses },
  });
  const slots = timeSlots.map((slot) => ({
    time: slot,
    status:
      date < today || (date === today && slot <= time)
        ? "past"
        : taken.includes(slot)
          ? "booked"
          : "free",
  }));
  res.json({ date, today, lastDate, slots });
};

// ---- Requesting, for customers only ----

export const requestAppointment: RequestHandler = async (req, res) => {
  const { serviceId, ...values } = newAppointment.parse(req.body);

  const { today, time, lastDate } = bookableDates();
  if (values.appointmentDate < today) {
    throw new HttpError(400, "That date has passed. Choose a later one.", "appointmentDate");
  }
  if (values.appointmentDate > lastDate) {
    throw new HttpError(400, "Choose a date within the next year.", "appointmentDate");
  }
  if (values.appointmentDate === today && values.timeSlot <= time) {
    throw new HttpError(400, "That time has passed today. Choose a later one.", "timeSlot");
  }

  const service = await Service.findById(serviceId).select("price status").lean();
  if (!service) throw new HttpError(404, "We couldn't find that service.");
  if (service.status !== "active") {
    throw new HttpError(409, "The salon isn't offering this service right now.", undefined, "inactive");
  }

  await prepareAppointments();
  try {
    const { _id } = await Appointment.create({
      ...values,
      serviceId: service._id,
      // Both come from the server, never from the browser.
      customerId: currentUser(req).id,
      servicePrice: service.price,
    });
    res.status(201).json(await findAppointment({ _id }));
  } catch (error) {
    if (isDuplicate(error)) {
      throw new HttpError(
        409,
        "Someone has just taken that time slot. Choose another one.",
        "timeSlot",
        "slot_taken",
      );
    }
    throw error;
  }
};

// ---- Reading ----

type Joined = Omit<AppointmentRecord, "serviceId" | "customerId"> & {
  serviceId: Pick<ServiceRecord, "_id" | "serviceName" | "category" | "image" | "duration"> | null;
  customerId: Pick<UserRecord, "_id" | "name" | "email" | "image" | "phone"> | null;
};

const joins = [
  { path: "serviceId", select: "serviceName category image duration" },
  { path: "customerId", select: "name email image phone" },
];

/**
 * Adds when each one was paid, and gives the joined records plain names.
 * The service is null when the admin has deleted it since.
 */
async function present(appointments: Joined[]) {
  const paid = appointments.filter(({ paymentStatus }) => paymentStatus === "paid");
  const payments = paid.length
    ? await Transaction.find({ appointmentId: { $in: paid.map(({ _id }) => _id) }, status: "paid" })
        .select("appointmentId createdAt")
        .lean()
    : [];
  const paidAt = new Map(payments.map((item) => [item.appointmentId.toString(), item.createdAt]));

  return appointments.map(({ serviceId: service, customerId: customer, ...rest }) => ({
    ...rest,
    service,
    customer,
    paidAt: paidAt.get(rest._id.toString()),
  }));
}

export async function findAppointment(filter: QueryFilter<AppointmentRecord>) {
  const appointment = await Appointment.findOne(filter).populate(joins).lean<Joined>();
  const [result] = appointment ? await present([appointment]) : [];
  if (!result) throw appointmentNotFound();
  return result;
}

/** Newest requests first, unless another order is given. */
export async function readAppointments(
  filter: QueryFilter<AppointmentRecord>,
  {
    sort = { createdAt: -1, _id: -1 },
    skip = 0,
    limit,
  }: { sort?: Record<string, SortOrder>; skip?: number; limit: number },
) {
  const appointments = await Appointment.find(filter)
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .populate(joins)
    .lean<Joined[]>();
  return present(appointments);
}

async function findAppointments(req: Request, filter: QueryFilter<AppointmentRecord>) {
  const { status, page, limit } = listQuery.parse(req.query);
  if (status) filter.status = status;

  const [appointments, total] = await Promise.all([
    readAppointments(filter, { skip: skipTo(page, limit), limit }),
    Appointment.countDocuments(filter),
  ]);
  return { appointments, ...pageInfo(total, page, limit) };
}

/** The same answer for a missing appointment and for somebody else's. */
export const appointmentNotFound = () => new HttpError(404, "We couldn't find that appointment.");

function appointmentId(req: Request) {
  const { id } = req.params;
  if (!isValidObjectId(id)) throw appointmentNotFound();
  return id as unknown as Types.ObjectId;
}

/** Limits a customer to their own appointments, using the ID from the token. */
export const ownAppointment = (req: Request) => ({
  _id: appointmentId(req),
  customerId: currentUser(req).id,
});

export const listOwnAppointments: RequestHandler = async (req, res) => {
  res.json(await findAppointments(req, { customerId: currentUser(req).id }));
};

export const getOwnAppointment: RequestHandler = async (req, res) => {
  res.json(await findAppointment(ownAppointment(req)));
};

export const listAllAppointments: RequestHandler = async (req, res) => {
  res.json(await findAppointments(req, {}));
};

// ---- Changing the status ----

type Change = {
  from: AppointmentStatus[];
  to: AppointmentStatus;
  /** What to say when the appointment is no longer in one of the "from" statuses. */
  refusals: Partial<Record<AppointmentStatus, string>>;
};

const alreadyCancelled = "This appointment is already cancelled.";

const customerCancels: Change = {
  from: ["pending"],
  to: "cancelled",
  refusals: {
    confirmed: "The salon has confirmed this appointment, so only the salon can cancel it now.",
    cancelled: alreadyCancelled,
  },
};

const adminConfirms: Change = {
  from: ["pending"],
  to: "confirmed",
  refusals: {
    confirmed: "This appointment is already confirmed.",
    cancelled: "This appointment was cancelled, so it can't be confirmed.",
  },
};

const adminCancels: Change = {
  from: ["pending", "confirmed"],
  to: "cancelled",
  refusals: { cancelled: alreadyCancelled },
};

/** The current status is part of the query, so two clicks can't both succeed. */
async function changeStatus(
  filter: { _id: Types.ObjectId; customerId?: Types.ObjectId },
  { from, to, refusals }: Change,
) {
  const changed = await Appointment.findOneAndUpdate(
    { ...filter, status: { $in: from } },
    { $set: { status: to } },
  )
    .select("+checkoutSessionId")
    .lean();

  // Otherwise the customer could still pay for a cancelled appointment.
  if (changed?.checkoutSessionId && to === "cancelled" && changed.paymentStatus === "unpaid") {
    await closeCheckout(changed.checkoutSessionId);
  }

  const appointment = await findAppointment(filter);
  if (!changed) {
    const reason = refusals[appointment.status] ?? "This appointment has just changed. Try again.";
    throw new HttpError(409, reason, undefined, "status_changed");
  }
  return appointment;
}

export const cancelOwnAppointment: RequestHandler = async (req, res) => {
  res.json(await changeStatus(ownAppointment(req), customerCancels));
};

export const confirmAppointment: RequestHandler = async (req, res) => {
  res.json(await changeStatus({ _id: appointmentId(req) }, adminConfirms));
};

export const cancelAppointment: RequestHandler = async (req, res) => {
  res.json(await changeStatus({ _id: appointmentId(req) }, adminCancels));
};
