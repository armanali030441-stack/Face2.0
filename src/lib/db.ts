import "server-only";
import { PrismaClient } from "@prisma/client";

const prismaGlobal = globalThis as typeof globalThis & {
  faceWebPrisma?: PrismaClient;
};

export const prisma =
  prismaGlobal.faceWebPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  prismaGlobal.faceWebPrisma = prisma;
}
