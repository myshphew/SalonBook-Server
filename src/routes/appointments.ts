import { Router } from "express";
import {
  cancelAppointment,
  cancelOwnAppointment,
  confirmAppointment,
  getOwnAppointment,
  listAllAppointments,
  listOwnAppointments,
  listSlots,
  requestAppointment,
} from "../controllers/appointments.js";
import { getAppointmentByCheckout, startCheckout } from "../controllers/checkout.js";
import { requireRole, verifyToken } from "../middleware/auth.js";
import { requireDatabase } from "../middleware/database.js";
import { limitCheckout, limitRequests } from "../middleware/limits.js";

/** A customer's own appointments. Admins can't request any. */
export const appointmentsRouter = Router();
appointmentsRouter.use(requireDatabase, verifyToken, requireRole("customer"));

appointmentsRouter.get("/slots", listSlots);
appointmentsRouter.get("/", listOwnAppointments);
appointmentsRouter.post("/", limitRequests, requestAppointment);
appointmentsRouter.get("/:id", getOwnAppointment);
appointmentsRouter.patch("/:id/cancel", cancelOwnAppointment);
appointmentsRouter.post("/:id/checkout", limitCheckout, startCheckout);
appointmentsRouter.get("/checkout/:sessionId", getAppointmentByCheckout);

/** Everybody's appointments. */
export const adminAppointmentsRouter = Router();
adminAppointmentsRouter.use(requireDatabase, verifyToken, requireRole("admin"));

adminAppointmentsRouter.get("/", listAllAppointments);
adminAppointmentsRouter.patch("/:id/confirm", confirmAppointment);
adminAppointmentsRouter.patch("/:id/cancel", cancelAppointment);
