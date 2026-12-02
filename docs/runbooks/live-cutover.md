# Live cutover runbook

Companion to [local-dev.md](../local-dev.md) and the design spec.

## Preflight

1. Replace every remaining `CHANGE_ME` in `.env`.
2. `docker compose --env-file .env -f infra/docker-compose.yml up -d`
3. Complete Stalwart wizard; put admin password in `STALWART_ADMIN_TOKEN`.
4. Set `MAIL_PLANE=http`.
5. Set Redis / LiveKit / Collabora / Razorpay webhook secret per track table in local-dev.

## Per-track smoke

### A — Mail

Stalwart Community already finished the wizard on this machine. Copy the admin **password** from the Stalwart admin UI into `.env` as `STALWART_ADMIN_TOKEN`, then set `MAIL_PLANE=http`.

```bash
curl -s http://127.0.0.1:8081/ | head
# Sign up in the web UI, open Mail, send a message to another local mailbox.
```

### B — Collaboration

```bash
redis-cli -a "$REDIS_PASSWORD" ping
curl -s http://127.0.0.1:9980/hosting/discovery | head
# Create a Meet room; response adapter must be livekit, not livekit-stub.
```

### C — Billing

Point Razorpay test webhooks at `https://<public-host>/api/v1/billing/webhooks/razorpay` with the same `RAZORPAY_WEBHOOK_SECRET`. Locally use `POST /api/v1/billing/checkout/:id/test-webhook` when keys are placeholders.

### Workers

```bash
pnpm --filter @mrrokesh/backend worker
```

Confirm SIEM/partner dispatch and dunning logs without faking delivery when URLs are missing.

## Rollback

1. Set `MAIL_PLANE=mock` to stop live Stalwart writes.
2. Blank `REDIS_URL` / `COLLABORA_URL` / `LIVEKIT_URL` to return stubs.
3. `docker compose --env-file .env -f infra/docker-compose.yml stop stalwart livekit collabora` as needed.
