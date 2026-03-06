export type ErrorType =
  | "VALIDATION_ERROR"
  | "AUTH_ERROR"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"
  | "MALFORMED_RESPONSE"
  | "TIMEOUT_ERROR";

export class CarrierError extends Error {
  constructor(
    public readonly type: ErrorType,
    public readonly code: string,
    message: string,
    public readonly carrier: string,
    public readonly statusCode?: number,
    public readonly details?: unknown,
    public readonly retryable: boolean = false,
  ) {
    super(message);
    this.name = "CarrierError";
  }
}
