import { Router } from "express";
import { getAdminStats, getCustomerStats } from "../controllers/stats.js";
import { listTransactions } from "../controllers/transactions.js";
import { getUser, listUsers, setBlocked } from "../controllers/users.js";
import { requireRole, verifyToken } from "../middleware/auth.js";
import { requireDatabase } from "../middleware/database.js";

export const adminUsersRouter = Router();
adminUsersRouter.use(requireDatabase, verifyToken, requireRole("admin"));

adminUsersRouter.get("/", listUsers);
adminUsersRouter.get("/:id", getUser);
adminUsersRouter.patch("/:id/block", setBlocked);

/** Read only, for everybody. */
export const adminTransactionsRouter = Router();
adminTransactionsRouter.use(requireDatabase, verifyToken, requireRole("admin"));

adminTransactionsRouter.get("/", listTransactions);

/** The totals on each role's overview page. */
export const statsRouter = Router();
statsRouter.use(requireDatabase, verifyToken);

statsRouter.get("/customer", requireRole("customer"), getCustomerStats);
statsRouter.get("/admin", requireRole("admin"), getAdminStats);
