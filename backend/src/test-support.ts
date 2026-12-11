import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import { ConsoleMailer } from './mail/transactional';

/** The most recent verification token mailed to an address, read from the console mailer. */
export function lastVerificationToken(app: FastifyInstance, email: string): string {
  const mailer = app.deps.mailer;
  assert.ok(mailer instanceof ConsoleMailer, 'tests use the console mailer');
  const mail = [...mailer.sent]
    .reverse()
    .find((row) => row.to === email && /verify-email/.test(row.text));
  assert.ok(mail, `no verification email was sent to ${email}`);
  const token = /verify-email\?token=([^\s]+)/.exec(mail.text)?.[1];
  assert.ok(token, 'verification email has no token');
  return decodeURIComponent(token);
}

/** Completes email verification the way a person would: by using the emailed link. */
export async function verifyEmailFor(app: FastifyInstance, email: string): Promise<void> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/email/verify',
    payload: { token: lastVerificationToken(app, email) },
  });
  assert.equal(response.statusCode, 200, response.body);
}

/**
 * Proves domain ownership only (the TXT record), the way a customer does first. The domain can
 * then hold mailboxes, but outbound mail stays blocked until SPF and DKIM are in place too.
 */
export async function verifyOwnership(
  app: FastifyInstance,
  dns: { setTxt(host: string, values: string[]): void },
  accessToken: string,
  domainId: string,
): Promise<void> {
  const headers = { authorization: `Bearer ${accessToken}` };
  const records = await app.inject({
    method: 'GET',
    url: `/api/v1/domains/${domainId}/dns`,
    headers,
  });
  const ownership = (
    records.json() as { records: Array<{ host: string; value: string; purpose: string }> }
  ).records.find((row) => row.purpose === 'ownership');
  assert.ok(ownership, 'domain has an ownership record');
  dns.setTxt(ownership.host, [ownership.value]);
  const verified = await app.inject({
    method: 'POST',
    url: `/api/v1/domains/${domainId}/verify`,
    headers,
  });
  assert.equal(verified.statusCode, 200, verified.body);
}

/** Publishes every record we ask for (ownership, MX, SPF, DKIM, DMARC) and runs the check. */
export async function verifyAllRecords(
  app: FastifyInstance,
  dns: {
    setTxt(host: string, values: string[]): void;
    setMx(host: string, values: Array<{ exchange: string; priority: number }>): void;
    setCname(host: string, values: string[]): void;
  },
  accessToken: string,
  domainId: string,
): Promise<void> {
  const headers = { authorization: `Bearer ${accessToken}` };
  const records = await app.inject({
    method: 'GET',
    url: `/api/v1/domains/${domainId}/dns`,
    headers,
  });
  for (const record of (
    records.json() as {
      records: Array<{ type: string; host: string; value: string; purpose: string }>;
    }
  ).records) {
    if (record.purpose === 'mx') {
      dns.setMx(record.host, [{ exchange: 'mx1.rokeshcloud.com', priority: 10 }]);
    } else if (record.type === 'CNAME') dns.setCname(record.host, [record.value]);
    else dns.setTxt(record.host, [record.value]);
  }
  const verified = await app.inject({
    method: 'POST',
    url: `/api/v1/domains/${domainId}/verify`,
    headers,
  });
  assert.equal(verified.statusCode, 200, verified.body);
}
