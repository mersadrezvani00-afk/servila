import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import type { RestaurantUserRole } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { consumeAdminLoginTicket, currentAdminSession } from "@/lib/auth/admin-passkeys";
import { allowPasswordAttempt, resetPasswordAttempts } from "@/lib/auth/security-throttle";
import { signInSchema } from "@/lib/auth/validators";
import { getDefaultRestaurantAccess } from "@/lib/auth-routing";

const secureCookies = process.env.NODE_ENV === "production" || (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL)?.startsWith("https://");
const cookiePrefix = secureCookies ? "__Secure-" : "";

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  useSecureCookies: secureCookies,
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
        if (!await allowPasswordAttempt(email, request.headers)) return null;

        const user = await prisma.user.findUnique({
          where: { email },
        });

        if (!user?.passwordHash || !user.isActive || user.role === "SUPER_ADMIN") return null;

        const passwordMatches = await compare(result.data.password, user.passwordHash);
        if (!passwordMatches) return null;
        await resetPasswordAttempts(email);

        const preferredRestaurantSlug =
          typeof credentials.preferredRestaurantSlug === "string"
            ? credentials.preferredRestaurantSlug
            : undefined;
        const access = await getDefaultRestaurantAccess(user.id, preferredRestaurantSlug);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          image: user.image,
          role: user.role,
          isActive: user.isActive,
          sessionVersion: user.sessionVersion,
          activeRestaurantId: access?.restaurantId,
          restaurantSlug: access?.restaurantSlug,
          restaurantRole: access?.restaurantRole,
        };
      },
    }),
    Credentials({
      id: "admin-passkey",
      credentials: { ticket: { type: "text" } },
      async authorize(credentials) {
        const user = await consumeAdminLoginTicket(credentials.ticket);
        if (user) await resetPasswordAttempts(user.email);
        return user;
      },
    }),
  ],
  events: {
    async signOut(message) {
      const token = "token" in message ? message.token : null;
      if (token?.id && token.adminSessionId) {
        await prisma.adminLoginSession.deleteMany({ where: { id: token.adminSessionId, userId: token.id } });
      }
    },
  },
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user?.id) {
        token.id = user.id;
        token.role = user.role;
        token.sessionVersion = user.sessionVersion;
        token.adminSessionId = user.adminSessionId;
        token.activeRestaurantId = user.activeRestaurantId;
        token.restaurantSlug = user.restaurantSlug;
        token.restaurantRole = user.restaurantRole;
      }

      if (trigger === "update" && session?.user?.restaurantSlug) {
        token.restaurantSlug = session.user.restaurantSlug;
      }

      if (token.id) {
        const currentUser = await prisma.user.findUnique({
          where: { id: token.id },
          select: { role: true, isActive: true, sessionVersion: true },
        });

        if (!currentUser?.isActive || (token.role ?? "USER") !== currentUser.role || (token.sessionVersion ?? 0) !== currentUser.sessionVersion) return null;

        token.role = currentUser.role;
        token.isActive = currentUser.isActive;

        if (currentUser.role === "SUPER_ADMIN") {
          if (!await currentAdminSession(token.adminSessionId, token.id, currentUser.sessionVersion)) return null;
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
        session.user.sessionVersion = token.sessionVersion ?? 0;
        session.user.adminSessionId = token.adminSessionId;
        session.user.activeRestaurantId = token.activeRestaurantId as string | undefined;
        session.user.restaurantSlug = token.restaurantSlug as string | undefined;
        session.user.restaurantRole = token.restaurantRole as RestaurantUserRole | undefined;
      }
      return session;
    },
  },
});
