import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { adminTransactionsRouter, adminUsersRouter, statsRouter } from "./routes/admin.js";
import { adminAppointmentsRouter, appointmentsRouter } from "./routes/appointments.js";
import { healthRouter } from "./routes/health.js";
import { adminServicesRouter, servicesRouter } from "./routes/services.js";
import { uploadsRouter } from "./routes/uploads.js";
import { webhooksRouter } from "./routes/webhooks.js";

// Vercel starts from this file and never runs index.ts. Any route that uses the
// database must therefore call connectDatabase() first.
export const app = express();

// Vercel puts one proxy in front, so req.ip is the visitor and not the proxy.
app.set("trust proxy", 1);

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL }));

// Above the next line, because the Stripe signature covers the raw body.
app.use("/webhooks", webhooksRouter);
app.use(express.json({ limit: "100kb" }));

app.use("/health", healthRouter);
app.use("/services", servicesRouter);
app.use("/admin/services", adminServicesRouter);
app.use("/appointments", appointmentsRouter);
app.use("/admin/appointments", adminAppointmentsRouter);
app.use("/admin/users", adminUsersRouter);
app.use("/admin/transactions", adminTransactionsRouter);
app.use("/stats", statsRouter);
app.use("/uploads", uploadsRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
