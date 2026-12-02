import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import type { RestaurantUserRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { signInSchema } from "@/lib/auth/validators";
import { getDefaultRestaurantAccess } from "@/lib/auth-routing";
import {
  checkRateLimit,
  clientIpFromHeaders,
  opaqueRateLimitIdentifier,
} from "@/lib/rate-limit";

const secureCookies = (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)?.startsWith("https://");
const cookiePrefix = secureCookies ? "__Secure-" : "";

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  cookies: {
    sessionToken: { name: `${cookiePrefix}mizino.session-token`, options: {} },
    callbackUrl: { name: `${cookiePrefix}mizino.callback-url`, options: {} },
    csrfToken: { name: `${secureCookies ? "__Host-" : ""}mizino.csrf-token`, options: {} },
  },
  pages: {
    signIn: "/sign-in",
  },
  session: {
    strategy: "jwt",
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        preferredRestaurantSlug: { label: "Preferred restaurant", type: "text" },
      },
      async authorize(credentials, request) {
        const result = signInSchema.safeParse(credentials);
        if (!result.success) return null;

        const email = result.data.email.toLowerCase();
        const ip = clientIpFromHeaders(request.headers);
        const [networkLimit, accountLimit] = await Promise.all([
          checkRateLimit({
            identifier: ip,
            limit: 30,
            scope: "auth-network",
            windowMs: 15 * 60 * 1_000,
          }),
          checkRateLimit({
            identifier: `${ip}:${opaqueRateLimitIdentifier(email)}`,
            limit: 8,
            scope: "auth-account",
            windowMs: 15 * 60 * 1_000,
          }),
        ]);
        if (!networkLimit.allowed || !accountLimit.allowed) return null;

        const user = await prisma.user.findUnique({
          where: { email },
        });

        if (!user?.passwordHash || !user.isActive) return null;

        const passwordMatches = await compare(result.data.password, user.passwordHash);
        if (!passwordMatches) return null;

        const preferredRestaurantSlug =
          typeof credentials.preferredRestaurantSlug === "string"
            ? credentials.preferredRestaurantSlug
            : undefined;
        const access =
          user.role === "SUPER_ADMIN"
            ? null
            : await getDefaultRestaurantAccess(user.id, preferredRestaurantSlug);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          role: user.role,
          isActive: user.isActive,
          activeRestaurantId: access?.restaurantId,
          restaurantSlug: access?.restaurantSlug,
          restaurantRole: access?.restaurantRole,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user?.id) {
        token.id = user.id;
        token.activeRestaurantId = user.activeRestaurantId;
        token.restaurantSlug = user.restaurantSlug;
        token.restaurantRole = user.restaurantRole;
      }

      if (trigger === "update" && session?.user?.restaurantSlug) {
        token.restaurantSlug = session.user.restaurantSlug;
      }

      if (token.id) {
        const currentUser = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { role: true, isActive: true },
        });

        if (!currentUser?.isActive) {
          token.isActive = false;
          token.role = "USER";
          token.activeRestaurantId = undefined;
          token.restaurantSlug = undefined;
          token.restaurantRole = undefined;
          return token;
        }

        token.role = currentUser.role;
        token.isActive = currentUser.isActive;

        if (currentUser.role === "SUPER_ADMIN") {
          token.activeRestaurantId = undefined;
          token.restaurantSlug = undefined;
          token.restaurantRole = undefined;
        } else {
          const access = await getDefaultRestaurantAccess(
            token.id as string,
            token.restaurantSlug as string | undefined,
          );
          token.activeRestaurantId = access?.restaurantId;
          token.restaurantSlug = access?.restaurantSlug;
          token.restaurantRole = access?.restaurantRole;
        }
      }

      return token;
    },
    session({ session, token }) {
      if (session.user && token.id) session.user.id = token.id as string;
      if (session.user && token.role) session.user.role = token.role as "USER" | "SUPER_ADMIN";
      if (session.user && token.isActive !== undefined) session.user.isActive = token.isActive as boolean;
      if (session.user) {
        session.user.activeRestaurantId = token.activeRestaurantId as string | undefined;
        session.user.restaurantSlug = token.restaurantSlug as string | undefined;
        session.user.restaurantRole = token.restaurantRole as RestaurantUserRole | undefined;
      }
      return session;
    },
  },
});
