// One kind of error for everything the server refuses. The codes are the same
// ones the web app's ApiError uses, so a refusal reads the same on both sides.

export type ErrorCode = "not-found" | "not-allowed" | "cap-reached" | "signed-out" | "unavailable";

const STATUS: Record<ErrorCode, number> = {
  "signed-out": 401,
  "not-allowed": 403,
  "not-found": 404,
  "cap-reached": 409,
  unavailable: 503,
};

/** A refusal with a plain-language message that is safe to show to the client. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;

  constructor(code: ErrorCode, message: string, status: number = STATUS[code]) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

export const notFound = (message: string) => new AppError("not-found", message);
export const notAllowed = (message: string) => new AppError("not-allowed", message);
/** The request itself was wrong: a missing field, a file that is too large. */
export const invalid = (message: string) => new AppError("not-allowed", message, 400);
export const signedOut = () => new AppError("signed-out", "Please sign in again.");
