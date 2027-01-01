import type { RequestHandler } from "express";
import type { QueryFilter } from "mongoose";
import { salonNow, timeSlots } from "../config/salon.js";
import { currentUser } from "../middleware/auth.js";
import { activeStatuses, Appointment, type AppointmentRecord } from "../models/appointment.js";
import { Service } from "../models/service.js";
import { Transaction } from "../models/transaction.js";
import { User } from "../models/user.js";
import { readAppointments } from "./appointments.js";

/** How many appointments there are, in total and per status. */
export async function countAppointments(filter: QueryFilter<AppointmentRecord>) {
  const count = (status?: AppointmentRecord["status"]) =>
    Appointment.countDocuments(status ? { ...filter, status } : filter);
  const [total, pending, confirmed, cancelled] = await Promise.all([
    count(),
    count("pending"),
    count("confirmed"),
    count("cancelled"),
  ]);
  return { total, pending, confirmed, cancelled };
}

/** The customer's four totals, and the appointment they have next. */
export const getCustomerStats: RequestHandler = async (req, res) => {
  const filter = { customerId: currentUser(req).id };
  const { today, time } = salonNow();
  const [appointments, next] = await Promise.all([
    countAppointments(filter),
    readAppointments(
      {
        ...filter,
        status: { $in: activeStatuses },
        $or: [
          { appointmentDate: { $gt: today } },
          { appointmentDate: today, timeSlot: { $in: timeSlots.filter((slot) => slot > time) } },
        ],
      },
      { sort: { appointmentDate: 1, timeSlot: 1 }, limit: 1 },
    ),
  ]);
  res.json({ appointments, next: next[0] ?? null });
};

/** The admin's six totals, and the newest requests that are waiting for an answer. */
export const getAdminStats: RequestHandler = async (_req, res) => {
  const [customers, activeServices, appointments, payments, newest] = await Promise.all([
    User.countDocuments({ role: "customer" }),
    Service.countDocuments({ status: "active" }),
    countAppointments({}),
    Transaction.countDocuments({ status: "paid" }),
    readAppointments({ status: "pending" }, { limit: 5 }),
  ]);
  res.json({ customers, activeServices, appointments, payments, newest });
};
