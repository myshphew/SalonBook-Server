import { rateLimit } from "express-rate-limit";
import { countRequest, forgetRequests, undoRequest } from "../models/request-count.js";
import { currentUser } from "./auth.js";
import { HttpError } from "./errors.js";

const TEN_MINUTES = 10 * 60 * 1000;

/**
 * Limits how often one account can use a route. Use after verifyToken.
 * Sign-in and sign-up have their own limits in the client, where Better Auth runs.
 */
function limitPerAccount(name: string, limit: number) {
  return rateLimit({
    windowMs: TEN_MINUTES,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => `${name}:${currentUser(req).id.toString()}`,
    handler: (_req, _res, next) => {
      next(new HttpError(429, "That's a lot of tries. Wait ten minutes, then try again.", undefined, "limited"));
    },
    store: {
      async increment(key) {
        const { hits, resetAt } = await countRequest(key, TEN_MINUTES);
        return { totalHits: hits, resetTime: resetAt };
      },
      async decrement(key) {
        await undoRequest(key);
      },
      async resetKey(key) {
        await forgetRequests(key);
      },
    },
  });
}

export const limitRequests = limitPerAccount("appointments", 15);
export const limitCheckout = limitPerAccount("checkout", 15);
export const limitUploads = limitPerAccount("uploads", 30);
