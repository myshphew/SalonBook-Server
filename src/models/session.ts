import mongoose, { type Types } from "mongoose";

/**
 * Better Auth keeps one record per signed-in browser in this collection. Without
 * it, the browser has to sign in again, and a blocked account can't.
 */
export const endSessions = (userId: Types.ObjectId) =>
  mongoose.connection.collection("session").deleteMany({ userId });
