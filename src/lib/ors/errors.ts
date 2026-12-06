/** Typed ORS errors. Messages contain metadata only — never keys or coordinates. */

export type OrsErrorCode =
  | "rate_limited"
  | "quota_exceeded"
  | "no_route"
  | "timeout"
  | "upstream"
  | "disabled"
  | "invalid_request";

export class OrsError extends Error {
  readonly code: OrsErrorCode;
  readonly status?: number;
  readonly endpoint?: string;

  constructor(
    code: OrsErrorCode,
    message: string,
    options: { status?: number; endpoint?: string } = {},
  ) {
    super(message);
    this.name = "OrsError";
    this.code = code;
    this.status = options.status;
    this.endpoint = options.endpoint;
  }
}

/** Convert an unknown thrown value into a safe, typed ORS error. */
export function toOrsError(error: unknown, endpoint?: string): OrsError {
  if (error instanceof OrsError) return error;
  if (error instanceof Error) {
    if (error.name === "AbortError" || /timeout/i.test(error.message)) {
      return new OrsError("timeout", "ORS request timed out", { endpoint });
    }
    return new OrsError("upstream", "ORS upstream request failed", {
      endpoint,
    });
  }
  return new OrsError("upstream", "ORS upstream request failed", { endpoint });
}
