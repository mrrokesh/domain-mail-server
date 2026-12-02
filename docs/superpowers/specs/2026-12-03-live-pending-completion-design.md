# Live Pending Completion — Design Spec

Date: 2026-12-03  
Branch: `feat/ui-portals-complete`  
Status: Approved for implementation

## Goal

Complete the MR Rokesh Mail pending backlog as strict vertical slices while keeping the Fastify control plane + unmodified Stalwart sidecar. Apply system-design discipline (idempotent webhooks, Redis job queues, CI quality gates) without cloning external reference repos.

## Order

1. Spine (spec, Lighthouse CI, cutover runbook)
2. Track A — Live Stalwart mail
3. Track B — Redis, LiveKit, Collabora
4. Track C — Razorpay webhook secret, GST PDF, transactional email
5. Workers — BullMQ (dunning, SIEM/partner, campaigns, AI, import)
6. Sync + Hindi i18n (CalDAV/CardDAV/iMIP)
7. Mobile push (expo-notifications + FCM/APNs)
8. Docs / CHANGELOG / PR to `main` (merge only with explicit approval)

## Architecture decisions

| Decision       | Choice                                        | Rationale                                                         |
| -------------- | --------------------------------------------- | ----------------------------------------------------------------- |
| Service shape  | Monolith Fastify + sidecars                   | Existing codebase; scale does not justify microservices           |
| Mail           | `MAIL_PLANE=http` → `HttpStalwartPlane`       | Already gated in `backend/src/index.ts`                           |
| Jobs           | BullMQ + ioredis on Redis                     | Async SIEM/partner/dunning/campaigns; rate limiter stays raw RESP |
| Invoices       | PDFKit GST PDF on disk                        | Server-side, no browser dependency                                |
| LLM            | OpenAI-compatible HTTP                        | Fail closed to stub without key                                   |
| Sync           | Stalwart CalDAV/CardDAV                       | Avoid parallel sync daemon                                        |
| Push           | expo-notifications                            | Standard Expo path                                                |
| ActiveSync/EWS | Deferred unless Stalwart Community exposes it | Honest README deferral                                            |

## Data flow (billing)

1. Checkout creates Razorpay order (existing).
2. Razorpay `payment.captured` hits `POST /api/v1/billing/webhooks/razorpay` with HMAC.
3. `applyRazorpayWebhook` activates subscription + inserts invoice row (existing).
4. PDF generator writes GST invoice; path stored on invoice.
5. Transactional receipt enqueued/sent via mail plane.

## Error handling

- Mail plane unreachable → `API-SRV-503`, `syncStatus: pending` (existing honesty).
- Missing LLM/OAuth → stub/pending adapters, never fake success.
- Webhook bad signature → `API-BILL-001`.
- Worker failures → BullMQ retries with backoff; dead-letter logged.

## Testing

- Unit/integration: existing backend suites + PDF/email hooks with mock mail.
- Live gates: Docker compose health + send/recv smoke + Meet/Docs adapter flip.
- CI: lint, typecheck, test, Lighthouse (warn budgets on first land).

## Out of scope

- Cloning lighthouse-ci / ecommerce-microservices / ECC / t9t into the monorepo
- Copying AGPL Stalwart source
- Force-merge to `main` without owner approval
