import type { RequestHandler } from "express";
import { connectDatabase } from "../config/db.js";
import { HttpError } from "./errors.js";

/** Vercel never runs index.ts, so every route that needs the database connects here. */
export const requireDatabase: RequestHandler = async (_req, _res, next) => {
  try {
    await connectDatabase();
  } catch (error) {
    console.error("Couldn't connect to MongoDB:", error instanceof Error ? error.message : error);
    throw new HttpError(503, "SalonBook is unavailable right now. Try again in a moment.");
  }
  next();
};
