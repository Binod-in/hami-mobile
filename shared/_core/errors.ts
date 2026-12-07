/**
 * Base HTTP error class with status code.
 * Throw this from route handlers to send specific HTTP errors.
 */
export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

// Convenience constructors
export const BadRequestError = (msg: string) => new HttpError(400, msg);
export const UnauthorizedError = (msg: string) => new HttpError(401, msg);
export const ForbiddenError = (msg: string) => new HttpError(403, msg);
export const NotFoundError = (msg: string) => new HttpError(404, msg);
export const ConflictError = (msg: string) => new HttpError(409, msg);
export const TooManyRequestsError = () => new HttpError(429, "Too many attempts. Please try again later.");

/**
 * Thrown when the server cannot serve a request because an operator-provided
 * backend (database, object storage) has no credentials configured.
 * API layers map this to a 503 / PRECONDITION_FAILED "not configured" state.
 */
export class NotConfiguredError extends HttpError {
  constructor(message: string) {
    super(503, message);
    this.name = "NotConfiguredError";
  }
}

export const DatabaseNotConfiguredError = () =>
  new NotConfiguredError("The HAMI database is not configured yet.");
export const StorageNotConfiguredError = () =>
  new NotConfiguredError("HAMI media storage is not configured yet.");
