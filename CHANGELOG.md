# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-20

### Added

- Patients can move an appointment to another free time from their manage link. The move is a single `UPDATE` under the practitioner's advisory lock, so the old slot is released and the new one taken together, and the reference and link stay the same.
- Confirmation emails in Arabic or English when a patient leaves an address, with an `.ics` attachment that calendars update in place after a move. Sent through SMTP when `SMTP_URL` is set, printed to the terminal in development otherwise.
- Rate limits on public booking (per client address and per phone number) and on failed staff sign-ins (per address and per email), counted in a Postgres table. New settings: `PROXY_HOPS`, `APP_URL`, `SMTP_URL`, `MAIL_FROM`.
- A honeypot field on the booking form.
- Staff can mark a visit completed or no-show once it has started, and filter the day's agenda by status.
- A week view per practitioner, starting on the clinic country's first day of the week.
- An audit log of cancellations, moves, attendance and every change to services, practitioners, hours, time off and booking rules, written in the same transaction as the change. Owners see the latest entries under Settings.
- CSV export of appointments for a date range, for owners, with a byte order mark for Excel and formula-injection protection. Each export is logged.
- Axe accessibility checks in the e2e suite for public pages, the booking flow at phone width and the staff console.

### Changed

- The overlap constraint now covers every appointment that is not cancelled, so completed and no-show visits keep holding their time.
- Day links in the booking strip and the week view are named starting with the text they show (WCAG 2.5.3).

### Fixed

- Paths that match no route now get a 404 page with a `lang` attribute and a main landmark, in both languages, instead of Next's built-in page.

### Migrations

- `0003_rate_limits`, `0004_appointment_revision`, `0005_attendance`, `0006_audit_log`. Run `npm run db:migrate` before starting the new version.

## [0.1.0] - 2026-12-20

First public version: bilingual booking pages, the availability engine, double-booking protection in the database, signed patient links for cancelling, and the staff console with the day calendar, services, practitioners, working hours, time off and booking rules.

[0.2.0]: https://github.com/chaudhryfarukh/mawid/compare/8a26c75...v0.2.0
[0.1.0]: https://github.com/chaudhryfarukh/mawid/tree/8a26c75
