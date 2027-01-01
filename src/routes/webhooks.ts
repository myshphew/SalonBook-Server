import express, { Router } from "express";
import { receiveStripeEvent } from "../controllers/stripe-webhook.js";
import { requireDatabase } from "../middleware/database.js";

/** Stripe calls this. The signature takes the place of a token. */
export const webhooksRouter = Router();
webhooksRouter.post(
  "/stripe",
  express.raw({ type: "application/json", limit: "1mb" }),
  requireDatabase,
  receiveStripeEvent,
);
