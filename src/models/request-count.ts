import { model, Schema } from "mongoose";
import { runOnce } from "../config/run-once.js";
import { isDuplicate } from "./duplicate.js";

/**
 * How often someone used a limited route. It's in the database, because Vercel
 * runs several copies of the server that don't share memory.
 */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    hits: { type: Number, required: true },
    resetAt: { type: Date, required: true },
  },
  { versionKey: false, autoIndex: false },
);

// MongoDB removes old counts by itself.
schema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

const RequestCount = model("RequestCount", schema, "requestCounts");
const prepareRequestCounts = runOnce(() => RequestCount.createIndexes());

/** Adds one, or starts again at one when the time is over. One step, so parallel requests all count. */
export async function countRequest(key: string, windowMs: number) {
  await prepareRequestCounts();
  const now = new Date();
  const isCurrent = { $gt: ["$resetAt", now] };

  const add = () =>
    RequestCount.findOneAndUpdate(
      { _id: key },
      [
        {
          $set: {
            hits: { $cond: [isCurrent, { $add: ["$hits", 1] }, 1] },
            resetAt: { $cond: [isCurrent, "$resetAt", new Date(now.getTime() + windowMs)] },
          },
        },
      ],
      { upsert: true, returnDocument: "after", updatePipeline: true },
    ).lean();

  // Two first requests at the same moment both try to create the record. The second then adds to it.
  const { hits, resetAt } = await add().catch((error: unknown) => {
    if (isDuplicate(error)) return add();
    throw error;
  });
  return { hits, resetAt };
}

export const undoRequest = (key: string) =>
  RequestCount.updateOne({ _id: key, hits: { $gt: 0 } }, { $inc: { hits: -1 } });

export const forgetRequests = (key: string) => RequestCount.deleteOne({ _id: key });
