import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "./db";
import { clinics, practitioners, practitionerServices, services, type Clinic } from "./schema";

export async function findClinicBySlug(slug: string): Promise<Clinic | null> {
  const [clinic] = await db().select().from(clinics).where(eq(clinics.slug, slug)).limit(1);
  return clinic ?? null;
}

export async function listClinics() {
  return db()
    .select({ slug: clinics.slug, nameEn: clinics.nameEn, nameAr: clinics.nameAr, timeZone: clinics.timeZone })
    .from(clinics)
    .orderBy(asc(clinics.nameEn));
}

export interface CatalogPractitioner {
  id: string;
  nameEn: string;
  nameAr: string;
  titleEn: string;
  titleAr: string;
  serviceIds: string[];
}

/** What a patient can pick from: active services, and the active practitioners who offer them. */
export async function bookingCatalog(clinicId: string) {
  const [serviceRows, practitionerRows] = await Promise.all([
    db()
      .select()
      .from(services)
      .where(and(eq(services.clinicId, clinicId), eq(services.active, true)))
      .orderBy(asc(services.nameEn)),
    db()
      .select()
      .from(practitioners)
      .where(and(eq(practitioners.clinicId, clinicId), eq(practitioners.active, true)))
      .orderBy(asc(practitioners.nameEn)),
  ]);

  const links = practitionerRows.length
    ? await db()
        .select({ practitionerId: practitionerServices.practitionerId, serviceId: practitionerServices.serviceId })
        .from(practitionerServices)
        .where(
          and(
            eq(practitionerServices.clinicId, clinicId),
            inArray(
              practitionerServices.practitionerId,
              practitionerRows.map((p) => p.id),
            ),
          ),
        )
    : [];

  const offered = new Set(serviceRows.map((s) => s.id));
  const catalogPractitioners: CatalogPractitioner[] = practitionerRows.map((p) => ({
    id: p.id,
    nameEn: p.nameEn,
    nameAr: p.nameAr,
    titleEn: p.titleEn,
    titleAr: p.titleAr,
    serviceIds: links.filter((l) => l.practitionerId === p.id && offered.has(l.serviceId)).map((l) => l.serviceId),
  }));

  return { services: serviceRows, practitioners: catalogPractitioners };
}
