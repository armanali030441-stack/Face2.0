import "server-only";
import { UserRole } from "@prisma/client";
import { compare } from "bcryptjs";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { consumeRateLimit } from "@/lib/redis";
import { credentialsSchema } from "@/lib/auth/schemas";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: process.env.AUTH_SECRET,
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 8,
  },
  pages: {
    signIn: "/sign-in",
  },
  providers: [
    Credentials({
      credentials: {
        email: { type: "email", label: "Email" },
        password: { type: "password", label: "Password" },
      },
      async authorize(credentials, request) {
        const parsed = credentialsSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const forwardedFor = request.headers.get("x-forwarded-for");
        const clientIp =
          forwardedFor?.split(",")[0]?.trim() ||
          request.headers.get("x-real-ip") ||
          "unknown";
        const limit = await consumeRateLimit(`signin:${clientIp}`, 20, 900);
        if (!limit.allowed) {
          throw new AppError(
            "Too many sign-in attempts. Try again later.",
            429,
            "RATE_LIMITED",
          );
        }

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
        });
        if (!user?.passwordHash || !user.isActive) return null;

        const passwordMatches = await compare(
          parsed.data.password,
          user.passwordHash,
        );
        if (!passwordMatches) return null;

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    async session({ session, token }) {
      if (session.user && token.sub) {
        const user = await prisma.user.findUnique({
          where: { id: token.sub },
          select: { id: true, role: true, isActive: true },
        });
        if (!user?.isActive) {
          session.user.id = "";
          session.user.role = UserRole.USER;
        } else {
          session.user.id = user.id;
          session.user.role = user.role;
        }
      }
      return session;
    },
  },
});
