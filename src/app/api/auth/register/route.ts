import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { registrationSchema } from "@/lib/auth/schemas";
import { requireRegistrationRateLimit } from "@/lib/admin/access";

export async function POST(request: Request) {
  try {
    await requireRegistrationRateLimit(request);
    const input = await readJson(request, registrationSchema);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash,
      },
      select: { id: true, email: true, name: true, createdAt: true },
    });
    return Response.json({ user }, { status: 201 });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json(
        {
          error: {
            code: "EMAIL_ALREADY_REGISTERED",
            message: "An account with this email already exists.",
          },
        },
        { status: 409 },
      );
    }
    return apiError(error);
  }
}
