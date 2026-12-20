import { expect, test } from "@playwright/test";
import { instantToCivil } from "../../src/lib/time";
import { fillPatient, openSaraConsultation, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

let booking: { url: string; reference: string; date: string };

test("a patient books a slot in the Arabic interface", async ({ page }) => {
  await openSaraConsultation(page);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");

  // Times are rendered with Arabic-Indic digits.
  const firstSlot = page.locator("label:has(input[name=start])").first();
  await expect(firstSlot).toHaveText(/[٠-٩]/);
  await firstSlot.click();

  // Arabic-Indic digits in the phone number are accepted and normalised.
  await fillPatient(page, "نورة العتيبي", "٠٥٥٥١٢٣٤٥٦");
  // With an address the confirmation email is handed off after the response.
  await page.getByLabel("البريد الإلكتروني").fill("noura.alotaibi@example.com");
  await page.getByRole("button", { name: "تأكيد الحجز" }).click();

  await expect(page.getByRole("heading", { name: "تم تأكيد موعدك" })).toBeVisible();
  const reference = (await page.getByTestId("reference").textContent())!.trim();
  expect(reference).toMatch(/^[0-9A-Z]{6}$/);
  const startsAt = await page.locator("time").getAttribute("datetime");
  booking = { url: page.url(), reference, date: instantToCivil(new Date(startsAt!), "Asia/Riyadh").date };
});

test("staff sign in and see the new booking on the calendar", async ({ page }) => {
  await signIn(page, "owner@bustan-dental.example");
  await page.goto(`/en/admin?date=${booking.date}`);

  const row = page.getByRole("row", { name: new RegExp(booking.reference) });
  await expect(row).toContainText("نورة العتيبي");
  await expect(row).toContainText("+966 55 512 3456");
  await expect(row).toContainText("Dr. Sara Al-Qahtani");

  await row.getByRole("link", { name: "نورة العتيبي" }).click();
  await expect(page.getByRole("heading", { name: `Appointment ${booking.reference}` })).toBeVisible();
});

test("the patient moves the appointment to another day with the same link", async ({ page }) => {
  // Next keeps recently visited routes mounted but hidden, so only look at what is on screen.
  const shownTime = () => page.locator("time:visible").first().getAttribute("datetime");
  await page.goto(booking.url);
  const before = await shownTime();
  await page.getByRole("link", { name: "تغيير الموعد" }).click();
  await expect(page.getByRole("heading", { name: "اختر موعدًا جديدًا" })).toBeVisible();

  // Any other day with free times; the first one is selected by default.
  await page.locator("ol a[aria-label]:not([aria-current]):visible").first().click();
  await expect(page).toHaveURL(/reschedule\?.*day=/);
  await page.locator("label:has(input[name=start]):visible").first().click();
  await page.getByRole("button", { name: "نقل موعدي" }).click();

  await expect(page.getByText("تم نقل موعدك")).toBeVisible();
  await expect(page.getByTestId("reference").filter({ visible: true })).toHaveText(booking.reference);
  const after = await shownTime();
  expect(after).not.toBe(before);
  expect(page.url()).toContain(new URL(booking.url).pathname);
});

test("the patient cancels with the link from the confirmation page", async ({ page }) => {
  await page.goto(booking.url);
  await page.getByRole("button", { name: "إلغاء هذا الموعد" }).click();
  await expect(page.getByRole("heading", { name: "هذا الموعد ملغى" })).toBeVisible();
});

test("a slot taken by someone else in the meantime is reported, not double booked", async ({ browser }) => {
  const first = await browser.newPage();
  const second = await browser.newPage();
  await openSaraConsultation(first);
  await openSaraConsultation(second);

  const slot = await second.locator("input[name=start]").first().getAttribute("value");
  for (const page of [first, second]) {
    await page.locator(`label:has(input[value="${slot}"])`).click();
  }

  await fillPatient(first, "هيا البقمي", "0503318842");
  await first.getByRole("button", { name: "تأكيد الحجز" }).click();
  await expect(first.getByRole("heading", { name: "تم تأكيد موعدك" })).toBeVisible();

  await fillPatient(second, "راكان الحارثي", "0506624179");
  await second.getByRole("button", { name: "تأكيد الحجز" }).click();
  await expect(second.getByRole("alert").filter({ hasText: "حجز شخص آخر هذا الوقت" })).toBeVisible();
  // The list re-renders without the lost slot, and what the patient typed is kept.
  await expect(second.locator(`input[value="${slot}"]`)).toHaveCount(0);
  await expect(second.getByLabel("الاسم الكامل")).toHaveValue("راكان الحارثي");

  await first.close();
  await second.close();
});

test("an invalid phone number is explained next to the field", async ({ page }) => {
  await openSaraConsultation(page);
  await page.locator("label:has(input[name=start])").first().click();
  await fillPatient(page, "سلمان الفيفي", "12345");
  await page.getByRole("button", { name: "تأكيد الحجز" }).click();
  await expect(page.getByLabel("رقم الجوال")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("أدخل رقم جوال صحيحًا")).toBeVisible();
});

test("a submission with the hidden honeypot field filled in is not booked", async ({ page }) => {
  await openSaraConsultation(page);
  await page.locator("label:has(input[name=start])").first().click();
  await fillPatient(page, "بوت", "0521234999");
  // Off screen and out of the tab order, so only something filling every input finds it.
  await page.locator("input[name=mw_extra]").fill("https://spam.example", { force: true });
  await page.getByRole("button", { name: "تأكيد الحجز" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "حدث خطأ ما" })).toBeVisible();
  await expect(page).not.toHaveURL(/\/a\//);
});
