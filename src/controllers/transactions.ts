import type { RequestHandler } from "express";
import { z } from "zod";
import type { AppointmentRecord } from "../models/appointment.js";
import type { ServiceRecord } from "../models/service.js";
import { Transaction, type TransactionRecord } from "../models/transaction.js";
import type { UserRecord } from "../models/user.js";
import { pageFields, pageInfo, skipTo } from "./paging.js";

const listQuery = z.object(pageFields(10));

type JoinedAppointment = Pick<AppointmentRecord, "_id" | "appointmentDate" | "timeSlot"> & {
  serviceId: Pick<ServiceRecord, "_id" | "serviceName"> | null;
};

type Joined = Omit<TransactionRecord, "customerId" | "appointmentId"> & {
  customerId: Pick<UserRecord, "_id" | "name" | "email"> | null;
  appointmentId: JoinedAppointment | null;
};

/** Every payment, newest first. There's no route that adds, changes or deletes one. */
export const listTransactions: RequestHandler = async (req, res) => {
  const { page, limit } = listQuery.parse(req.query);
  const [found, total] = await Promise.all([
    Transaction.find()
      .sort({ createdAt: -1, _id: -1 })
      .skip(skipTo(page, limit))
      .limit(limit)
      .populate([
        { path: "customerId", select: "name email" },
        {
          path: "appointmentId",
          select: "appointmentDate timeSlot serviceId",
          populate: { path: "serviceId", select: "serviceName" },
        },
      ])
      .lean<Joined[]>(),
    Transaction.countDocuments(),
  ]);

  const transactions = found.map(({ customerId: customer, appointmentId: appointment, ...rest }) => ({
    ...rest,
    customer,
    service: appointment?.serviceId ?? null,
    appointmentDate: appointment?.appointmentDate,
    timeSlot: appointment?.timeSlot,
  }));
  res.json({ transactions, ...pageInfo(total, page, limit) });
};
