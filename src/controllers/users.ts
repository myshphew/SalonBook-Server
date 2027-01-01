import type { Request, RequestHandler } from "express";
import { isValidObjectId, type QueryFilter } from "mongoose";
import { z } from "zod";
import { HttpError } from "../middleware/errors.js";
import { endSessions } from "../models/session.js";
import { User, type UserRecord } from "../models/user.js";
import { contains, pageFields, pageInfo, searchField, skipTo } from "./paging.js";
import { countAppointments } from "./stats.js";

const listQuery = z.object({
  search: searchField,
  status: z.enum(["active", "blocked"], { error: "Choose a status from the list." }).optional(),
  ...pageFields(10),
});

const blockChange = z.object({ isBlocked: z.boolean({ error: "Choose Block or Unblock." }) });

const visibleFields = "name email image phone isBlocked createdAt";

/** Customers only. Admin accounts are never listed, and can't be blocked. */
const customers = { role: "customer" } as const;

export const listUsers: RequestHandler = async (req, res) => {
  const { search, status, page, limit } = listQuery.parse(req.query);
  const filter: QueryFilter<UserRecord> = { ...customers };
  if (search) filter.$or = [{ name: contains(search) }, { email: contains(search) }];
  if (status) filter.isBlocked = status === "blocked" ? true : { $ne: true };

  const [users, total] = await Promise.all([
    User.find(filter)
      .select(visibleFields)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skipTo(page, limit))
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  res.json({ users, ...pageInfo(total, page, limit) });
};

/** One customer, with how many appointments they have. */
export const getUser: RequestHandler = async (req, res) => {
  const filter = oneCustomer(req);
  const [user, appointments] = await Promise.all([
    User.findOne(filter).select(visibleFields).lean(),
    countAppointments({ customerId: filter._id }),
  ]);
  if (!user) throw userNotFound();
  res.json({ ...user, appointments });
};

export const setBlocked: RequestHandler = async (req, res) => {
  const { isBlocked } = blockChange.parse(req.body);
  const user = await User.findOneAndUpdate(
    oneCustomer(req),
    { $set: { isBlocked } },
    { returnDocument: "after" },
  )
    .select(visibleFields)
    .lean();
  // Also the answer for an admin's ID, so that nobody blocks an admin or themselves.
  if (!user) throw userNotFound();

  // After the change above, because a blocked account can't start a new session.
  if (isBlocked) await endSessions(user._id);
  res.json(user);
};

function oneCustomer(req: Request) {
  const { id } = req.params;
  if (!isValidObjectId(id)) throw userNotFound();
  return { _id: id, ...customers };
}

const userNotFound = () => new HttpError(404, "We couldn't find that customer.");
