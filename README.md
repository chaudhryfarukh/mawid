# mawid

[![CI](https://github.com/chaudhryfarukh/mawid/actions/workflows/ci.yml/badge.svg)](https://github.com/chaudhryfarukh/mawid/actions/workflows/ci.yml)

mawid (موعد, "appointment") is an appointment booking app for small clinics, in Arabic and English. Patients book on the clinic's own page without an account and can move or cancel through the link they get, and staff run the day from a calendar.

It exists to get the unglamorous parts of booking right, in a codebase you can read in an afternoon. Those parts are slots that stay correct across time zones and DST, no double booking when two people click at once, and an Arabic interface that is properly right-to-left rather than mirrored English.

| Booking in Arabic | Staff calendar |
| --- | --- |
| ![Arabic booking page for a Riyadh dental clinic](docs/screenshots/booking-ar.png) | ![Staff day calendar with four practitioners](docs/screenshots/admin-schedule-en.png) |
| ![Arabic booking page on a phone](docs/screenshots/booking-ar-mobile.png) | ![Staff day calendar in Arabic, right to left](docs/screenshots/admin-schedule-ar.png) |

The screenshots come from the demo seed with `npm run screenshots` (see [scripts/screenshots.ts](scripts/screenshots.ts)). The clinics, people and phone numbers in the seed are invented. Saudi numbers use the unassigned +966 52 range and North American ones the 555-01xx range reserved for fiction.

## How it fits together

```mermaid
flowchart LR
  patient["Patient<br/>/ar/c/:slug"] -->|links, form POST| app
  staff["Staff<br/>/en/admin"] -->|session cookie| app

  subgraph app["Next.js (App Router)"]
    proxy["proxy.ts<br/>locale redirect"]
    pages["Server components"]
    actions["Server actions<br/>zod validation"]
  end

  pages --> engine["lib/availability<br/>pure slot engine"]
  actions --> engine
  pages --> queries["server/*<br/>every query takes clinic_id"]
  actions --> booking["server/booking<br/>insert, classify conflicts"]
  queries --> db[("PostgreSQL")]
  booking --> db
  db --- guard["exclusion constraint<br/>per practitioner"]
  db --- fks["composite FKs<br/>(clinic_id, id)"]
```

`src/lib` holds pure TypeScript: availability, time zone maths, money, phone parsing, signed tokens and validation. Everything that touches the database is in `src/server`, and it is the only layer the routes in `src/app` call.

## Quickstart

You need Node 22.12 or newer and PostgreSQL. CI and development use 16. The bundled compose file runs one for you.

```sh
npm ci
docker compose up -d db      # or point DATABASE_URL at your own Postgres with a `mawid` database
cp .env.example .env         # set APP_SECRET to something random: openssl rand -base64 48
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000. The seed creates two clinics with about five weeks of appointments around today. All staff accounts use the password `mawid-demo-2026`.

Patients who leave an email address get a confirmation with an `.ics` calendar file, and another when they move the appointment. Without `SMTP_URL`, `npm run dev` prints those emails to the terminal instead of sending them. A production server with no `SMTP_URL` sends nothing and logs a warning.

| Clinic | Staff email | Role |
| --- | --- | --- |
| Bustan Al-Sidra Dental Clinic, Riyadh (`/ar/c/bustan-dental`) | `owner@bustan-dental.example` | owner |
| | `reception@bustan-dental.example` | staff |
| Larchmere Physiotherapy & Massage, Toronto (`/en/c/larchmere-physio`) | `owner@larchmere-physio.example` | owner |
| | `frontdesk@larchmere-physio.example` | staff |

Every staff member sees the day calendar and a per-practitioner week view, can cancel appointments, marks visits completed or no-show once they start, and records time off. Owners also manage services, practitioners, working hours and booking rules, see recent activity from the audit log, and export appointments as CSV.

For a production build, run `npm run build && npm start`. That serves Next's standalone output with plain `node`. `docker compose up --build` builds the image, migrates, seeds and serves it on port 3000.

## Tests

```sh
npm run lint
npm run typecheck
npm run test:unit            # pure modules, no database
npm run test:integration     # Postgres; uses mawid_test
npm run build && npm run test:e2e
```

- **Integration tests** use `TEST_DATABASE_URL`, which defaults to `postgres://postgres@127.0.0.1:5432/mawid_test`. They refuse to run against a database whose name does not end in `_test`. The compose Postgres creates `mawid_test` on first start; elsewhere, run `createdb mawid_test`.
- **E2E tests** start the production server on port 3100, then migrate and reseed `E2E_DATABASE_URL` (the same default) before the run. They use Playwright's Chromium, or any Chromium given in `CHROMIUM_PATH`.
- **Accessibility** is checked with axe in the e2e run, against WCAG 2.2 A and AA plus axe's best practices: the public pages in both languages, the booking, manage and reschedule pages at phone width, and every page of the staff console. Axe finds only part of what a screen reader user would hit, so it is a floor, not a sign-off.

The tests that matter most:

- DST transitions in Toronto (2026-03-08, 2026-11-01) and London (2026-03-29, 2026-10-25).
- Twelve simultaneous requests for one slot, of which exactly one wins.
- A double-submitted form, which returns the same booking twice.
- Reads and writes across clinics, which behave like missing rows.
- An Arabic patient typing their number in Arabic-Indic digits.

## Design notes

**The database decides who gets a slot.**
- `appointments_no_overlap` is a GiST exclusion constraint on `(practitioner_id, tstzrange(starts_at, held_until, '[)'))` for every row that is not cancelled.
- The availability check before the insert only exists to give a good error ("taken" versus "not offered"). A `23P01` from the insert is the real answer.
- Visits marked completed or no-show keep holding their time. The constraint first covered `status = 'booked'` only, which would have let a visit marked completed ten minutes in free the rest of its slot for a new booking. It now excludes only cancellations, and the availability engine uses the same rule.
- The alternatives were `SELECT ... FOR UPDATE` on the practitioner row or serializable transactions. Both are correct only if every code path remembers to use them. The constraint also covers paths written later and hand-run SQL.

**Rescheduling is one UPDATE.**
- Moving an appointment rewrites its row's times inside the same advisory lock as booking. The old range is released and the new one claimed in a single statement, so a patient never holds both slots or neither, and the id, reference and link stay the same.
- The exclusion constraint compares a row only with other rows, so moving 10:00 to 10:30 is allowed even though the two ranges overlap. Availability for a move leaves the appointment itself out for the same reason.
- A move keeps the length the patient booked, even if the service's duration has been edited since.
- The alternative, cancel plus a new booking, would have meant a new reference and link, and a window in which the old slot could be lost before the new one was secured.

**An advisory lock, for speed rather than correctness.** The concurrency test exposed this.
- Postgres checks an exclusion constraint after the new row is already in the index, so two conflicting inserts can each end up waiting on the other.
- Postgres breaks that deadlock with `40P01`, but only after `deadlock_timeout` (1s by default). Under twelve-way contention those waits stacked up past the connection pool's timeout.
- Booking now takes `pg_advisory_xact_lock` keyed on the practitioner before inserting. Competing requests queue for a few milliseconds, and the constraint still decides who wins.

**Buffers belong to the practitioner, not the patient.**
- An appointment holds `[start, end + buffer)`.
- Patients see when they are done; staff see the clean-up time blocked out.
- The buffer may run past closing time, because tidying up after the last patient is staff time.

**Time zones with Intl, not a library.**
- `lib/time.ts` converts clinic wall-clock times to instants by probing offsets with `Intl.DateTimeFormat`.
- It follows Temporal's "compatible" rule: a time inside a spring-forward gap moves later, and an ambiguous fall-back time takes the earlier instant.
- A Temporal polyfill or date-fns-tz would also work. The Intl version is about 150 lines with no dependency, and it is the one file to replace when Temporal is available everywhere the app runs.

**Tenant isolation lives in the schema as well as the queries.**
- Every query function takes the clinic id from the session as its first argument, and a foreign id behaves exactly like a missing one.
- Child tables also reference `(clinic_id, id)` composite keys, so even a buggy query cannot attach an appointment to another clinic's practitioner. The integration suite tries this and expects `23503`.
- Row-level security would be stronger. It needs a per-request setting on pooled connections, so it is on the roadmap rather than in the first version.

**Arabic that reads correctly.**
- `<html>` gets `lang` and `dir` from the URL locale. Layout uses logical properties (`ms-`, `ps-`, `start`, `end`), and directional icons flip in RTL.
- Dates and numbers use the Intl tags `ar-u-nu-arab-ca-gregory` and `en-u-ca-gregory`. Plain `ar` gives Latin digits in current ICU, and `ar-SA` has historically defaulted to the Hijri calendar, so both choices are spelled out.
- Phone numbers and booking references are isolated as left-to-right runs, so `+966 52 418 7730` never comes out scrambled.

**Prices in minor units.**
- Amounts are stored as integers in halalas or cents.
- The number of decimals comes from ICU rather than a hard-coded 2. KWD has three and JPY none.
- Each clinic has one currency, set when it is created.

**A booking flow that works before JavaScript loads.**
- Choosing a service, practitioner, day and slot is a series of plain links that update the URL. The last step is a form posted to a server action.
- Slow phones get a working page straight away; JavaScript only adds pending states.
- A client-side wizard would have smoother transitions, but it would need availability logic in the browser as well.

**Patient links are signed, not stored.**
- The manage link carries the appointment id plus an HMAC-SHA256 of it under `APP_SECRET`, so there is nothing to store or look up. It is the patient's only credential, for moving the appointment as well as cancelling it.
- The cost: rotating the secret invalidates every link, and one link cannot be revoked on its own.
- The manage page sets a `no-referrer` policy so the token does not leak to other sites.

**Email goes out after the response.**
- Booking and rescheduling hand the confirmation to Next's `after()`, so a slow or failing SMTP server never delays or fails a booking. The cost is that a failed send is logged and not retried. An outbox table drained by a worker would add retries, and is the plan for reminders.
- `Mailer` has two implementations: SMTP through nodemailer with short timeouts, and a console one for development. Tests use a recording fake and nodemailer's stream transport, which builds the exact MIME without a network.
- Links in emails use the configured `APP_URL`, never the request's `Host` header, which a client could point at another site.
- The `.ics` file is written by hand in about 70 lines: UTC times, lines folded at 75 octets without splitting an Arabic character, a UID that survives reschedules and a `SEQUENCE` taken from the appointment's revision, so calendars update the event rather than add a second one.

**Rate limits in Postgres.**
- Public booking is limited per client address (10 submissions in 10 minutes, valid or not) and per normalised phone number (5 an hour). The phone limit stops one name filling a diary from many addresses.
- Staff sign-in counts failures only: 30 per address and 10 per email in 15 minutes, checked before the password is verified. Unknown emails are limited the same way, so the lockout message reveals nothing. The cost is that someone who knows a staff email can lock it out for 15 minutes.
- Counters are fixed windows in a `rate_limits` table, bumped with one `INSERT ... ON CONFLICT DO UPDATE`, so twelve concurrent requests cannot slip past a limit of three. Keys are stored as an HMAC under `APP_SECRET`, never as raw addresses or numbers. Day-old windows are deleted whenever a new window opens.
- In-process memory would be faster but resets on deploy and splits the count across instances. Redis would be the next step if something hit on every page view needed limiting.
- A fixed window lets a client fit up to twice the limit across a boundary. A sliding log would be exact at the cost of a row per request.
- The address comes from `X-Forwarded-For`, read `PROXY_HOPS` entries from the right. Without a proxy in front, a client can send its own header and choose its key.
- The booking form also carries a honeypot input, off screen, out of the tab order and hidden from assistive tech. A submission that fills it is refused.

**The audit log is written in the same transaction as the change.**
- Cancellations, moves, attendance, and edits to services, practitioners, hours, time off and booking rules each append a row to `audit_log` inside the transaction that made the change. If the entry cannot be written, the change rolls back, so the log neither misses a change nor records one that did not happen.
- Entries store the actor's name and the names involved in both languages, not only ids, so they still read correctly after a practitioner is renamed or a staff account is deleted.
- Patients have no account, so their entries say they acted through their link.
- New bookings are not logged; the appointment row already records when it was made.
- The owner sees the latest 50 entries under Settings.

**CSV export for the owner.**
- Settings offers every appointment starting in a date range, up to 366 days, as CSV. Days are clinic-local, so a clinic east of UTC does not lose its mornings to the previous UTC day.
- Dates and times are written as `2026-03-19` and `14:30` in clinic time, which spreadsheets parse, with headers and names in the owner's language.
- The file starts with a UTF-8 byte order mark, without which Excel shows Arabic as mojibake.
- Free text, such as names and emails, that starts with `=`, `+`, `-` or `@` gets a leading apostrophe, so a name like `=HYPERLINK(...)` stays text instead of becoming a live formula. Phone numbers use the spaced international format, which spreadsheets keep as text.
- Each export is written to the audit log with its range and row count before the file is sent.

**Staff sessions.**
- The cookie holds a random 32-byte token (httpOnly, SameSite=Lax). The database stores only its SHA-256, so a leaked table does not hand out live sessions.
- Passwords use argon2id with OWASP's minimum parameters.
- Server actions accept POST only, and Next compares `Origin` with `Host`. That is the CSRF protection.

**Cache Components.**
- Pages render a static shell. Anything that reads the clock, cookies or the database sits behind Suspense and `connection()`.
- As a side effect, `next build` needs no database.

## Known limitations

- Email confirmations only: no reminders and no SMS yet. A failed send is logged, not retried.
- No Content-Security-Policy yet. The other security headers are set.
- Rate limits key on the client address, which is only trustworthy behind a proxy that sets `X-Forwarded-For` (see `PROXY_HOPS`).
- Time off added after a booking does not flag or cancel that booking. The database prevents overlapping appointments, not appointments that overlap time off.
- Working hours cannot cross midnight, and the hours form offers two windows per day.
- Patients always choose a practitioner; there is no "first available".
- Staff emails are unique across the whole system, so one person cannot work at two clinics with the same address.
- In production the session cookie is `Secure`, so the app must be served over HTTPS (browsers exempt `localhost`).
- Staff-entered text, such as time-off reasons, is shown as typed and not translated.
- Settings shows the latest 50 audit entries. Older ones are kept but cannot be searched or paged through yet.
- An unknown clinic or appointment link shows the not-found page with status 200, not 404, because those pages have started streaming before the lookup fails. Unmatched paths do get a 404.
- CI does not build the Docker image yet.

## Roadmap

- Reminder emails from an outbox table with retries, then SMS through a provider.
- "Any available practitioner" booking.
- Row-level security as a second layer of tenant isolation.
- A Content-Security-Policy with per-request nonces.
- Build and smoke-test the Docker image in CI.

## License

[MIT](LICENSE)
