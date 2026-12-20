import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { messages } from "@/i18n/messages";
import { exportRangeSchema } from "@/lib/validation";
import { actorOf } from "@/server/audit";
import { exportAppointments } from "@/server/export";
import { getSession } from "@/server/session";

const text = (body: string, status: number) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** GET /:locale/admin/export?from=YYYY-MM-DD&to=YYYY-MM-DD, for the owner only. */
export async function GET(request: Request, { params }: RouteContext<"/[locale]/admin/export">) {
  const { locale } = await params;
  if (!isLocale(locale)) return text("Not found", 404);
  const m = messages(locale);

  const session = await getSession();
  if (!session) redirect(`/${locale}/admin/login`);
  if (session.staff.role !== "owner") return text(m.errors.forbidden, 403);

  const query = new URL(request.url).searchParams;
  const range = exportRangeSchema.safeParse({ from: query.get("from") ?? "", to: query.get("to") ?? "" });
  if (!range.success) return text(m.export.invalidRange, 400);

  const { csv } = await exportAppointments(session.clinic, range.data, actorOf(session), locale, m);
  const filename = `appointments-${session.clinic.slug}-${range.data.from}-to-${range.data.to}.csv`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      // Patient contact details: keep them out of shared and browser caches.
      "Cache-Control": "no-store",
    },
  });
}
