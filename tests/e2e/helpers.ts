import { expect, type Page } from "@playwright/test";

export const DEMO_PASSWORD = "mawid-demo-2026";

export async function signIn(page: Page, email: string, locale = "en") {
  await page.goto(`/${locale}/admin/login`);
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(DEMO_PASSWORD);
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/admin$`));
}

/** Opens the Riyadh clinic in Arabic with the consultation and Dr. Sara chosen. */
export async function openSaraConsultation(page: Page) {
  await page.goto("/ar/c/nakheel-dental");
  await page.getByRole("link", { name: /استشارة/ }).click();
  await page.getByRole("link", { name: /سارة القحطاني/ }).click();
  await expect(page.getByRole("radio").first()).toBeAttached();
}

export async function fillPatient(page: Page, name: string, phone: string) {
  await page.getByLabel("الاسم الكامل").fill(name);
  await page.getByLabel("رقم الجوال").fill(phone);
}
