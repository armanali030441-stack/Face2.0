import { ZodError, type ZodType } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "./errors";

const maxJsonBodyBytes = 32_768;

export async function limitRequestBody(request: Request, maxBytes: number) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) {
    throw new AppError("Request body is too large.", 413, "PAYLOAD_TOO_LARGE");
  }
  if (!request.body) {
    throw new AppError("Request body must not be empty.", 400, "INVALID_BODY");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      throw new AppError("Request body is too large.", 413, "PAYLOAD_TOO_LARGE");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: bytes,
  });
}

export async function readJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxJsonBodyBytes) {
    throw new AppError("Request body is too large.", 413, "PAYLOAD_TOO_LARGE");
  }

  if (!request.body) {
    throw new AppError("Request body must be valid JSON.", 400, "INVALID_JSON");
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxJsonBodyBytes) {
      throw new AppError("Request body is too large.", 413, "PAYLOAD_TOO_LARGE");
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AppError("Request body must be valid JSON.", 400, "INVALID_JSON");
  }
  return schema.parse(body);
}

export function apiError(error: unknown) {
  if (error instanceof AppError) {
    return Response.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status },
    );
  }

  if (error instanceof ZodError) {
    return Response.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed.",
          issues: error.issues.map(({ path, message }) => ({
            path,
            message,
          })),
        },
      },
      { status: 422 },
    );
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return Response.json(
        {
          error: {
            code: "CONFLICT",
            message: "A record with the supplied unique value already exists.",
          },
        },
        { status: 409 },
      );
    }
    if (error.code === "P2025") {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "The requested record was not found." } },
        { status: 404 },
      );
    }
  }

  console.error(
    "Unhandled API error:",
    error instanceof Error ? error.name : "UnknownError",
  );
  return Response.json(
    {
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "The request could not be completed.",
      },
    },
    { status: 500 },
  );
}
