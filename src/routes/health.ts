import { Router } from "express";
import { pingDatabase } from "../config/db.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  try {
    await pingDatabase();
    res.json({ status: "ok", database: "connected" });
  } catch (error) {
    console.error("Couldn't reach MongoDB:", error instanceof Error ? error.message : error);
    res.status(503).json({ status: "unavailable", database: "disconnected" });
  }
});
