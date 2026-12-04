import type { Request, Response, NextFunction } from "express";

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly headers?: Record<string, string>;

  constructor(statusCode: number, detail: string, headers?: Record<string, string>) {
    super(detail);
    this.statusCode = statusCode;
    this.headers = headers;
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function globalErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    if (err.headers) {
      for (const [k, v] of Object.entries(err.headers)) {
        res.setHeader(k, v);
      }
    }
    res.status(err.statusCode).json({ detail: err.message });
    return;
  }

  console.error("Unhandled Express error:", err);
  res.status(500).json({
    detail: "Internal server error",
    error_code: "INTERNAL_ERROR",
  });
}
