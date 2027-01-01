import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

/** Throw this from any route to send a clear error to the client. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly field?: string,
    /** Lets the client tell two errors with the same status apart. */
    public readonly code?: string,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = () => {
  throw new HttpError(404, "This address doesn't exist.");
};

// Every error leaves the API in the same shape: { message, field?, code? }
export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof HttpError) {
    res
      .status(error.status)
      .json({ message: error.message, field: error.field, code: error.code });
    return;
  }

  if (error instanceof ZodError) {
    const issue = error.issues[0];
    res.status(400).json({
      message: issue?.message ?? "Check the form and try again.",
      field: issue?.path.join(".") || undefined,
    });
    return;
  }

  if (error?.type === "entity.parse.failed") {
    res.status(400).json({ message: "The request isn't valid JSON." });
    return;
  }

  if (error?.type === "entity.too.large") {
    res.status(413).json({ message: "The request is too large." });
    return;
  }

  // Log the details here, and never send them to the client.
  console.error(error);
  res.status(500).json({ message: "Something went wrong on the server. Try again." });
};
