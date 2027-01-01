import { mongo } from "mongoose";

/** True when a unique index refused the record. */
export const isDuplicate = (error: unknown) =>
  error instanceof mongo.MongoServerError && error.code === 11000;
