export class AppError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function serviceUnavailable(message: string) {
  return new AppError(message, 503, "SERVICE_UNAVAILABLE");
}
