import { Router } from "express";
import { connectDatabase, isDatabaseConnected } from "../config/db.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  try {
    await connectDatabase();
  } catch (error) {
    console.error("Couldn't connect to MongoDB:", error instanceof Error ? error.message : error);
  }

  const connected = isDatabaseConnected();
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "unavailable",
    database: connected ? "connected" : "disconnected",
  });
});
