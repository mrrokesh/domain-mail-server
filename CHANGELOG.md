# Changelog

All notable changes to MR Rokesh Mail are recorded here. The docs page "What's new" follows this file, newest first.

## [Unreleased]

### Security

- Campaign sends (`POST /api/v1/campaigns/:id/send`) now follow the normal sending rules: campaign owner or admin only, sending-paused block, verified domain with SPF and DKIM, daily/per-minute/external counters (each recipient counts as one message), unsubscribed addresses skipped, and an unsubscribe link in every message. Mail goes from the sender's own mailbox.
- Each booking gets its own meeting room (`booking-<bookingId>`); guests of different bookings no longer share one call. Guest tokens cannot create rooms.
- Booking no longer hands out a meeting token at booking time (it expired after 6 hours, often before the meeting). The guest gets a private join link (`/book/<slug>/join/<bookingId>?key=…`, in the reply and the confirmation email); `POST /api/v1/public/booking/:slug/join` issues the token only from 15 minutes before the start until 30 minutes after the end. Hosts see **Upcoming bookings** on the Booking page with a Join button (`GET /api/v1/booking/appointments`, `POST /api/v1/booking/appointments/:id/join`).
- Booking pages no longer offer times that have already passed, and only offered times can be booked.
- AI Studio only sends text to an outside AI provider when both `LLM_API_URL` (https) and `LLM_API_KEY` are set; there is no default provider. Calls time out after 20 seconds and fall back to the local draft.
- A phone can be registered for push on more than one organization (tokens are unique per organization, migration `0007`), and the mobile app removes its token on sign-out (`DELETE /api/v1/devices/push-token`).
- SIEM and partner webhook URLs must be public `https` addresses (no localhost, private, link-local or metadata IPs, no login in the URL, standard port). The worker re-checks DNS before each call and never follows redirects. SIEM events are only sent when `SIEM_SIGNING_SECRET` (16+ characters) is set; the old guessable fallback to the organization ID is gone.
- Privacy key hook: the private key is now locked with a key derived from the user's passphrase (PBKDF2-SHA-256, 600,000 rounds, AES-GCM). The unlock key is no longer stored next to it. Fingerprints are now a SHA-256 of the public key (before, every key showed the same fingerprint). The page no longer calls the key OpenPGP; it is an RSA-OAEP key pair.

### Added

- Live cutover spine: design spec, Lighthouse CI (warn budgets), and [`docs/runbooks/live-cutover.md`](docs/runbooks/live-cutover.md) / DNS checklist.
- GST invoice PDF generation (PDFKit) + receipt mail after Razorpay `payment.captured`; `GET /api/v1/billing/invoices/:id/pdf`.
- BullMQ workers (`pnpm dev:worker`) for SIEM, partner webhooks, campaigns, attack-sim, mail-import, and dunning heartbeat.
- OpenAI-compatible LLM adapter for AI Studio when `LLM_API_KEY` is set.
- `GET /api/v1/sync/status` for CalDAV/CardDAV/iMIP; Hindi/English workspace shell i18n; client OpenPGP key generation on Privacy.
- Mobile push token registration (`POST /api/v1/devices/push-token`) and More → Notifications.

### Fixed

- Stalwart adapter (`backend/src/mail/http-stalwart.ts`) now reads and sends mail as each mailbox owner (master-user login `owner%admin`) instead of the shared admin mailbox, so one user can no longer see or send from another user's or another organization's mail.
- Sending uses the owner's JMAP identity (`identityId`), files the copy in Sent, and returns `API-SRV-503` when Stalwart refuses, instead of reporting success.
- Accounts are created with the real Stalwart `domainId`; aliases are added and removed by position on the account (`aliases/<n>`), so alias removal works.
- Management calls only report `synced` when Stalwart confirms `created`/`updated`; JMAP `error` and `notCreated` answers stay `pending`.
- Webmail reads every page of the mailbox (up to 1,000 messages) and takes Inbox, Sent, Drafts, Archive, Spam and Trash from Stalwart folder roles.
- With a real engine, local recipients are delivered by Stalwart over SMTP; the API no longer adds a duplicate copy to their mailbox.
- Invoice PDFs show amounts as `INR 1,23,456.00`; the built-in PDF font has no rupee sign, so `₹` printed as a broken character.
- Payment receipts are sent from `BILLING_FROM_ADDRESS` (a real mailbox on the mail engine) instead of a made-up `billing@<org>.mail.local` address; without it, receipts are skipped and the audit log says so.
- Attack simulations go from and to the admin's own mailbox, not the login email.
- The default GST supplier state code is now `33` (Tamil Nadu) instead of `29` (Karnataka).
- Mail import and dunning workers no longer report success: import returns `not_available` (enable with `MAIL_IMPORT_ENABLED=1` once built) and dunning reports `scanned: false`.
- Signup no longer creates a stray `rokeshcloud.com` domain in Stalwart from the organization name.

### Added

- Restored phone list-to-detail pane toggle (`setPane('list' | 'read')`) in Web `DnsWizardPage` (`/admin/domains/:id`).
- Synced Expo mobile mail app (`mobile/`) with Webmail folders (`Snoozed`, `Trash`), filter pills (`All`, `Unread`, `Starred`), persistent drafts, snooze, star/pin/mute, labels, internal notes, and Reply/Forward support.
- FAANG-grade UI/UX overhaul across Marketing (`/`, `/pricing`, `/security`), Auth, 3-pane Webmail (bulk actions, star/snooze/archive/trash, quick reply, templates, visual Sieve rules, preferences, EML export), Calendar event pills, Contacts directory, Drive quota & share modal, Tasks/Notes, Booking links, Admin Domains & DNS Wizard, Users & Roles, Billing & GST console, Compliance, SSO/SCIM, Enterprise, White-label Brand, Privacy, Chat, Meet, Docs, and `Ctrl/Cmd+K` Command Palette using `DESIGN.md` tokens.
- Reseller & Partner Console (`/admin/partner`, `/api/v1/partner/*`) with partner margin tiers (`20%` / `28%` / `35%`), wholesale INR pricing catalog, managed customer tenant provisioning, audited "act as admin" sessions, and REST provisioning webhooks.
- Platform Operator & Abuse Console (`/operator`, `/api/v1/operator/*`) gated by `OPERATOR_EMAILS` with tenant oversight, sending holds/suspensions, abuse/IP-pool queue triage, and immutable tenant-visible operator access audit logs.
- Backend endpoints for message state (`PATCH /api/v1/mail/messages/:id`, `POST /api/v1/mail/messages/bulk`, `GET /api/v1/mail/messages/:id/eml`), drafts, templates, visual Sieve rules, user mail preferences, `POST /api/v1/users/:id/activate`, `GET /api/v1/admin/overview`, `/.well-known/mta-sts.txt`, and `/mail/config-v1.1.xml`.

### Fixed

- Enabled safe auto-inbox provisioning in `signupAccount` and `loginAccount` (`backend/src/services/mailboxes.ts` `ensurePrimaryMailbox`) so users automatically receive their primary mailbox only when their workspace already owns that domain, preventing public/external domain hijacking or Free-tier quota exhaustion.
- Local Compose services for LiveKit (`127.0.0.1:7880`) and Collabora (`127.0.0.1:9980`).
- Stalwart JMAP provisioning from the API, with a local message mirror while the engine is in setup.
- Redis fixed-window rate limits when `REDIS_URL` is set.
- Drive file bytes on disk, and a content download route.
- Postgres tables for documents, meetings, calendar events, contacts, AI usage, compliance, SSO, and SCIM.
- Booking reservations queue a confirmation through the mail plane.
- Mobile Calendar and Contacts lists against the API.

## [0.4.0] - 2026-11-26

### Added

- Chat for direct messages, groups, channels, and threads on an in-house service (`mrrokesh-chat`), with web and mobile entry from More. Business and above.
- Privacy add-on stubs: masked aliases, a dashboard that does not invent tracker counts, and client key hooks that do not generate keys or encrypt mail.
- Enterprise hooks for a BYOK key version, a SIEM webhook or syslog destination, an attack-simulation placeholder, and a dedicated IP flag. None of these send data or move mail.
- Partner login brand: host, product name, and https logo. Colour stays on the brand token.
- Campaign drafts as a separate add-on, with an RFC 8058 one-click unsubscribe placeholder. Drafts are not mailbox messages.
- Postgres tables and an adapter for drive metadata, tasks, notes, booking, and the v2 records. `CONTROL_STORE=postgres` loads an organisation on first use and writes it back at the end of the request. The default store remains memory.

## [0.3.0] - 2026-11-26

### Added

- Drive upload metadata, file list, and share-link stubs, plus Drive, Docs, Meet, booking, tasks, notes, and AI screens.
- Docs WOPI check and save stubs, and a LiveKit meeting shell that does not start a media server.
- Public booking pages with slot reservation (`API-CAL-001` when a slot is taken).
- AI writing and summaries with a daily cap (`API-QUOTA-006`) and an admin off switch.
- Business Plus hooks for archive, retention, eDiscovery, legal hold, and journaling.
- Encrypted SAML/OIDC settings and a SCIM 2.0 user skeleton. ActiveSync and EWS stay on Stalwart; the API only records the plan flag.
- Web list shapes for calendar, contacts, domains, users, and `/api/v1/plans`.
- Sign-in accepts `totpCode`, or returns a challenge that `POST /api/v1/auth/mfa/verify` completes.

## [0.2.0] - 2026-11-26

### Added

- Control-plane API for auth, tenants, users, domains, mailboxes, audit, billing stubs, and a JMAP/mail proxy.
- Drizzle schema and `0001_initial_schema.sql` with row-level security. Plan tiers are Free, Starter, Business, Business Plus, and Enterprise.
- Web screens for marketing, sign-in, three-pane mail, calendar, contacts, and admin (domains, DNS wizard, users).
- Expo Router shell with sign-in, sign-up, and a mail tab. Calendar, contacts, and Drive say they are later.
- Plan entitlements, Razorpay and GST stubs, TOTP and passkey hooks, rate limits, and tenant isolation tests.
- `POST /api/v1/auth/sign-in` and `/sign-up` as aliases of `/login` and `/signup`, plus sign-out and password-reset aliases. Mail list and send accept the web and mobile bodies.
- Screen and API inventory in `docs/screens-and-apis.md`.

## [0.1.0] - 2026-11-26

### Added

- pnpm workspace for `frontend`, `backend`, `mobile`, and `packages/shared`, with ESLint, Prettier, a pre-commit format hook, and CI.
- Locked `DESIGN.md` (nine sections) and design tokens in `packages/shared/tokens`.
- Shared error-code registry and the docs page that lists every code.
- Root `PROJECT_BRIEF.md`, `CHANGELOG.md`, pull-request template, and the docs set.
- OpenAPI skeleton and a health check on the API.
- Local Compose file for PostgreSQL 16, Redis 7, and unmodified Stalwart Community, plus `.env.example`.
