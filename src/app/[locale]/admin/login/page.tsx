import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { messages } from "@/i18n/messages";
import { currentLocale, localeAndMessages } from "@/i18n/server";
import { getSession } from "@/server/session";
import { signIn } from "../actions";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: messages(await currentLocale()).admin.signInTitle };
}

export default async function LoginPage() {
  const { locale, m } = await localeAndMessages();
  return (
    <>
      <SiteHeader locale={locale} m={m} />
      <main id="main" className="mx-auto max-w-sm px-4 py-16">
        <div className="space-y-6 rounded-2xl border border-line bg-white p-6 shadow-xs">
          <h1 className="text-xl font-semibold">{m.admin.signInTitle}</h1>
          <Suspense>
            <RedirectIfSignedIn to={`/${locale}/admin`} />
          </Suspense>
          <LoginForm
            action={signIn.bind(null, locale)}
            labels={{
              email: m.admin.email,
              password: m.admin.password,
              submit: m.admin.signIn,
              submitting: m.admin.signingIn,
              errors: { badCredentials: m.admin.badCredentials, tooManyAttempts: m.admin.tooManyAttempts },
            }}
          />
        </div>
      </main>
    </>
  );
}

async function RedirectIfSignedIn({ to }: { to: string }) {
  if (await getSession()) redirect(to);
  return null;
}
