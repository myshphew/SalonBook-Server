import mongoose from "mongoose";
import { env } from "./env.js";

let connection: Promise<unknown> | undefined;

/** Connects once and shares that connection. If it fails, the next call tries again. */
export async function connectDatabase() {
  connection ??= mongoose
    .connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 })
    .catch((error) => {
      connection = undefined;
      throw error;
    });
  await connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  connection = undefined;
}

/**
 * Asks the database directly. Mongoose's own status is wrong after Vercel has paused
 * the server, until the next heartbeat.
 */
export async function pingDatabase() {
  await connectDatabase();
  await mongoose.connection.db?.command({ ping: 1 }, { timeoutMS: 10_000 });
}
