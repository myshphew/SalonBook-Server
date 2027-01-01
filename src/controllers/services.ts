import type { Request, RequestHandler } from "express";
import { isValidObjectId, type QueryFilter, type SortOrder } from "mongoose";
import { z } from "zod";
import { currentUser } from "../middleware/auth.js";
import { HttpError } from "../middleware/errors.js";
import { activeStatuses, Appointment } from "../models/appointment.js";
import { categories, Service, serviceStatuses, type ServiceRecord } from "../models/service.js";

// ---- What people may send ----

const text = (min: number, max: number, empty: string, long: string) =>
  z.string({ error: empty }).trim().min(min, empty).max(max, long);

const fields = z.object({
  serviceName: text(2, 80, "Enter the service name.", "Keep the name to 80 characters or fewer."),
  category: z.enum(categories, { error: "Choose a category." }),
  description: text(
    10,
    1000,
    "Describe the service in at least 10 characters.",
    "Keep the description to 1,000 characters or fewer.",
  ),
  price: z
    .number({ error: "Enter the price as a number." })
    .positive("Enter a price above zero.")
    .min(0.5, "The lowest price is $0.50, because Stripe can't charge less.")
    .max(10_000, "Enter a price of $10,000 or less.")
    .refine((price) => Number(price.toFixed(2)) === price, "Use two decimals at most."),
  duration: z
    .number({ error: "Enter the duration in minutes." })
    .int("Enter whole minutes.")
    .positive("Enter a duration above zero.")
    .max(600, "Enter 600 minutes or less."),
  // Only an address from our own upload route, never one that somebody pasted.
  image: z
    .string({ error: "Upload a photo of the service." })
    .regex(/^https:\/\/i\.ibb\.co\/[\w./-]+$/, "Upload a photo of the service."),
  status: z.enum(serviceStatuses, { error: "Choose Active or Inactive." }),
});

const newService = fields.extend({ status: fields.shape.status.default("active") });
// Fields that weren't sent stay as they are.
const serviceChanges = fields
  .partial()
  .refine((changes) => Object.keys(changes).length > 0, "Change something first.");

const durations = {
  short: { $lt: 45 },
  medium: { $gte: 45, $lte: 90 },
  long: { $gt: 90 },
};

const listQuery = z.object({
  search: z.string().trim().max(80, "Search with 80 characters or fewer.").optional(),
  category: z.enum(categories, { error: "Choose a category from the list." }).optional(),
  duration: z.enum(["short", "medium", "long"]).optional(),
  sort: z.enum(["newest", "price-asc", "price-desc"]).default("newest"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const sorts: Record<z.infer<typeof listQuery>["sort"], Record<string, SortOrder>> = {
  newest: { createdAt: -1, _id: -1 },
  // The ID keeps the order the same from page to page when prices match.
  "price-asc": { price: 1, _id: 1 },
  "price-desc": { price: -1, _id: 1 },
};

/** Search text is matched letter by letter, so ".*" finds only a name that contains ".*". */
const escapePattern = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---- Reading ----

async function findServices(req: Request, filter: QueryFilter<ServiceRecord>) {
  const { search, category, duration, sort, page, limit } = listQuery.parse(req.query);
  if (search) filter.serviceName = { $regex: escapePattern(search), $options: "i" };
  if (category) filter.category = category;
  if (duration) filter.duration = durations[duration];

  const [services, total] = await Promise.all([
    Service.find(filter)
      .sort(sorts[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Service.countDocuments(filter),
  ]);
  return { services, total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

export const listActiveServices: RequestHandler = async (req, res) => {
  res.json(await findServices(req, { status: "active" }));
};

export const listAllServices: RequestHandler = async (req, res) => {
  res.json(await findServices(req, {}));
};

/** Every category with the number of active services in it, in a fixed order. */
export const listCategories: RequestHandler = async (_req, res) => {
  const counts = await Service.aggregate<{ _id: string; count: number }>([
    { $match: { status: "active" } },
    { $group: { _id: "$category", count: { $sum: 1 } } },
  ]);
  const count = new Map(counts.map((item) => [item._id, item.count]));
  res.json(categories.map((name) => ({ name, count: count.get(name) ?? 0 })));
};

function serviceId(req: Request) {
  const { id } = req.params;
  if (!isValidObjectId(id)) throw serviceNotFound();
  return id;
}

const serviceNotFound = () => new HttpError(404, "We couldn't find that service.");

export const getService: RequestHandler = async (req, res) => {
  const service = await Service.findById(serviceId(req)).lean();
  if (!service) throw serviceNotFound();
  if (service.status !== "active" && currentUser(req).role !== "admin") {
    throw new HttpError(404, "The salon isn't offering this service right now.", undefined, "inactive");
  }
  res.json(service);
};

// ---- Changing, for admins only ----

export const createService: RequestHandler = async (req, res) => {
  const service = await Service.create(newService.parse(req.body));
  res.status(201).json(service);
};

export const updateService: RequestHandler = async (req, res) => {
  const changes = serviceChanges.parse(req.body);
  const service = await Service.findByIdAndUpdate(
    serviceId(req),
    { $set: changes },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!service) throw serviceNotFound();
  res.json(service);
};

export const deleteService: RequestHandler = async (req, res) => {
  const id = serviceId(req);
  const isInUse = await Appointment.exists({ serviceId: id, status: { $in: activeStatuses } });
  if (isInUse) {
    throw new HttpError(
      409,
      "This service has pending or confirmed appointments. Deactivate it instead, and nobody new can request it.",
      undefined,
      "in_use",
    );
  }

  const service = await Service.findByIdAndDelete(id).lean();
  if (!service) throw serviceNotFound();
  res.status(204).end();
};
