import { Router } from "express";
import { isDatabaseConnected } from "../config/db.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  const connected = isDatabaseConnected();
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "unavailable",
    database: connected ? "connected" : "disconnected",
  });
});
