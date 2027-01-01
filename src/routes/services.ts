import { Router } from "express";
import {
  createService,
  deleteService,
  getService,
  listActiveServices,
  listAllServices,
  listCategories,
  updateService,
} from "../controllers/services.js";
import { requireRole, verifyToken } from "../middleware/auth.js";
import { requireDatabase } from "../middleware/database.js";

const adminOnly = [verifyToken, requireRole("admin")];

export const servicesRouter = Router();
servicesRouter.use(requireDatabase);

// Anyone can browse. Opening one service needs an account.
servicesRouter.get("/", listActiveServices);
servicesRouter.get("/categories", listCategories);
servicesRouter.get("/:id", verifyToken, getService);

servicesRouter.post("/", adminOnly, createService);
servicesRouter.patch("/:id", adminOnly, updateService);
servicesRouter.delete("/:id", adminOnly, deleteService);

/** Includes inactive services. */
export const adminServicesRouter = Router();
adminServicesRouter.get("/", requireDatabase, adminOnly, listAllServices);
