import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import type { Locale } from "@/i18n/config";
import { createSession, deleteSession, findSession, type SessionContext } from "./auth";
import { env } from "./env";

const COOKIE = "mawid_session";

/** The signed-in staff member and their clinic, read once per request. */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  // Session validity depends on the current time, so this must not run during prerendering.
  await connection();
  return findSession(token);
});

export async function requireSession(locale: Locale): Promise<SessionContext> {
  const session = await getSession();
  if (!session) redirect(`/${locale}/admin/login`);
  return session;
}

export async function startSession(staffId: string): Promise<void> {
  const { token, expiresAt } = await createSession(staffId);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    // SameSite=Lax keeps the cookie off cross-site POSTs; Next additionally
    // rejects Server Actions whose Origin doesn't match the host.
    sameSite: "lax",
    secure: env().NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await deleteSession(token);
  jar.delete(COOKIE);
}
