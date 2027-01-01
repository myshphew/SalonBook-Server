import type { Request, RequestHandler } from "express";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import { isValidObjectId, type Types } from "mongoose";
import { env } from "../config/env.js";
import { User, type Role } from "../models/user.js";
import { HttpError } from "./errors.js";

export type CurrentUser = { id: Types.ObjectId; role: Role };

declare global {
  namespace Express {
    interface Request {
      user?: CurrentUser;
    }
  }
}

// The client signs tokens with a private key. This address holds the matching public keys.
const publicKeys = createRemoteJWKSet(new URL("/api/auth/jwks", env.CLIENT_URL));

/** Checks the signature, issuer, audience and expiry, and returns the user's ID. */
async function readToken(token: string) {
  try {
    const { payload } = await jwtVerify(token, publicKeys, {
      issuer: env.CLIENT_URL,
      audience: env.CLIENT_URL,
      algorithms: ["EdDSA"],
      requiredClaims: ["sub", "exp"],
    });
    return payload.sub;
  } catch (error) {
    if (isBadToken(error)) return undefined;
    // The keys couldn't be read, so this isn't the customer's fault.
    console.error("Couldn't read the public keys:", error instanceof Error ? error.message : error);
    throw new HttpError(503, "We couldn't check your sign-in. Try again in a moment.");
  }
}

function isBadToken(error: unknown) {
  return (
    error instanceof errors.JWTExpired ||
    error instanceof errors.JWTClaimValidationFailed ||
    error instanceof errors.JWTInvalid ||
    error instanceof errors.JWSInvalid ||
    error instanceof errors.JWSSignatureVerificationFailed ||
    error instanceof errors.JOSEAlgNotAllowed ||
    error instanceof errors.JWKSNoMatchingKey
  );
}

/**
 * Finds out who is asking. The role and blocked status come from the database on
 * every request, because a token stays valid for up to 15 minutes.
 */
export const verifyToken: RequestHandler = async (req, _res, next) => {
  const [scheme, token] = req.headers.authorization?.split(" ") ?? [];
  const id = scheme === "Bearer" && token ? await readToken(token) : undefined;
  if (!id || !isValidObjectId(id)) throw new HttpError(401, "Sign in to continue.");

  const user = await User.findById(id).select("role isBlocked").lean();
  if (!user) throw new HttpError(401, "Sign in to continue.");
  if (user.isBlocked) {
    throw new HttpError(
      403,
      "Your account is blocked. Contact the salon if you think this is a mistake.",
      undefined,
      "blocked",
    );
  }

  req.user = { id: user._id, role: user.role };
  next();
};

/** Use after verifyToken. */
export function requireRole(role: Role): RequestHandler {
  return (req, _res, next) => {
    if (currentUser(req).role !== role) {
      throw new HttpError(403, "Your account doesn't have access to this.");
    }
    next();
  };
}

export function currentUser(req: Request): CurrentUser {
  if (!req.user) throw new Error("This route needs verifyToken first.");
  return req.user;
}
