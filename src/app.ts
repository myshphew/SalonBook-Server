import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { healthRouter } from "./routes/health.js";

// Vercel starts from this file and never runs index.ts. Any route that uses the
// database must therefore call connectDatabase() first.
export const app = express();

app.use(helmet());
app.use(cors({ origin: env.CLIENT_URL }));

// The Stripe webhook must be added above this line, because it needs the raw body.
app.use(express.json({ limit: "100kb" }));

app.use("/health", healthRouter);

app.use(notFound);
app.use(errorHandler);

export default app;
