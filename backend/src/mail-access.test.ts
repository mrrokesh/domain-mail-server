import assert from 'node:assert/strict';
import test from 'node:test';
import { testConfig } from './config';
import { openSecret } from './crypto/aes';
import { MapDns } from './dns/lookup';
import { MockMailPlane } from './mail/mock-plane';
import type { MailPlane } from './mail/plane';
import { buildServer } from './server';
import { MemoryStore } from './store/memory';
import { verifyAllRecords, verifyEmailFor } from './test-support';

/** A mail engine that records the passwords it is given, like Mailcow would hold them. */
class RecordingPlane extends MockMailPlane {
  readonly passwords = new Map<string, string>();
  failPasswordChange = false;
  override async ensurePrincipal(input: Parameters<MailPlane['ensurePrincipal']>[0]) {
    if (input.password) this.passwords.set(input.address, input.password);
    return super.ensurePrincipal(input);
  }
  async setMailboxPassword(address: string, password: string): Promise<void> {
    if (this.failPasswordChange) throw new Error('Mailcow refused');
    this.passwords.set(address, password);
  }
}

async function setup() {
  const dns = new MapDns();
  const store = new MemoryStore();
  const plane = new RecordingPlane();
  const config = testConfig();
  const app = buildServer({ logger: false, config, store, mail: plane, dns });
  const signup = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signup',
    payload: {
      organizationName: 'Northwind',
      slug: `nw-${Math.random().toString(36).slice(2, 8)}`,
      email: 'ada@northwind.example',
      password: 'correct-horse',
      fullName: 'Ada Iyer',
      planTier: 'free',
    },
  });
  const token = (signup.json() as { session: { accessToken: string } }).session.accessToken;
  const headers = { authorization: `Bearer ${token}` };
  await verifyEmailFor(app, 'ada@northwind.example');
  const domain = await app.inject({
    method: 'POST',
    url: '/api/v1/domains',
    headers,
    payload: { domainName: 'northwind.example' },
  });
  const domainId = (domain.json() as { domain: { id: string } }).domain.id;
  await verifyAllRecords(app, dns, token, domainId);
  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/mailboxes',
    headers,
    payload: { domainId, localPart: 'ada', kind: 'user' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const mailboxId = (created.json() as { mailbox: { id: string } }).mailbox.id;
  return { app, store, plane, config, headers, domainId, mailboxId };
}

type Access = {
  username: string;
  password: string;
  imap: { host: string; port: number; security: string };
  smtp: { host: string; port: number; security: string };
};

test('a new mailbox gets a password: the mail engine holds it, and the database holds it encrypted', async () => {
  const { app, store, plane, config, headers, mailboxId } = await setup();
  const res = await app.inject({
    method: 'GET',
    url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
    headers,
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.headers['cache-control'], 'no-store');
  const access = res.json() as Access;
  assert.equal(access.username, 'ada@northwind.example');
  assert.deepEqual(
    { port: access.imap.port, security: access.imap.security },
    { port: 993, security: 'SSL/TLS' },
  );
  assert.deepEqual(
    { port: access.smtp.port, security: access.smtp.security },
    { port: 587, security: 'STARTTLS' },
  );
  assert.equal(plane.passwords.get('ada@northwind.example'), access.password);

  const row = (
    await store.listMailboxes(
      (await store.findMailboxByAddress('ada@northwind.example'))!.organizationId,
    )
  )[0];
  assert.ok(row?.mailPasswordEnc, 'a sealed password is stored');
  assert.ok(!row.mailPasswordEnc.includes(access.password), 'never stored as plain text');
  assert.match(row.mailPasswordEnc, /^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
  assert.equal(openSecret(config.dataEncryptionKey, row.mailPasswordEnc), access.password);
});

test('resetting issues a new password to the mail engine and the database', async () => {
  const { app, plane, headers, mailboxId } = await setup();
  const before = (
    (
      await app.inject({
        method: 'GET',
        url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
        headers,
      })
    ).json() as Access
  ).password;
  const reset = await app.inject({
    method: 'POST',
    url: `/api/v1/mailboxes/${mailboxId}/mail-access/reset`,
    headers,
  });
  assert.equal(reset.statusCode, 200, reset.body);
  const after = (reset.json() as Access).password;
  assert.notEqual(after, before);
  assert.equal(plane.passwords.get('ada@northwind.example'), after);
  const again = (
    (
      await app.inject({
        method: 'GET',
        url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
        headers,
      })
    ).json() as Access
  ).password;
  assert.equal(again, after, 'later reads return the new password');
});

test('if the mail engine refuses a new password, the stored one is left alone', async () => {
  const { app, plane, headers, mailboxId } = await setup();
  const before = (
    (
      await app.inject({
        method: 'GET',
        url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
        headers,
      })
    ).json() as Access
  ).password;
  plane.failPasswordChange = true;
  const reset = await app.inject({
    method: 'POST',
    url: `/api/v1/mailboxes/${mailboxId}/mail-access/reset`,
    headers,
  });
  assert.equal(reset.statusCode, 503);
  plane.failPasswordChange = false;
  const still = (
    (
      await app.inject({
        method: 'GET',
        url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
        headers,
      })
    ).json() as Access
  ).password;
  assert.equal(still, before);
});

test('a mailbox from before passwords were stored gets one the first time it is asked for', async () => {
  const { app, store, plane, headers, mailboxId } = await setup();
  const mailbox = (await store.findMailboxByAddress('ada@northwind.example'))!;
  const legacy = { ...mailbox, mailPasswordEnc: null };
  (store as unknown as { mailboxes: Map<string, unknown> }).mailboxes.set(mailbox.id, legacy);
  plane.passwords.delete('ada@northwind.example');
  const access = (
    (
      await app.inject({
        method: 'GET',
        url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
        headers,
      })
    ).json() as Access
  ).password;
  assert.ok(access.length > 20);
  assert.equal(plane.passwords.get('ada@northwind.example'), access);
  const next = (
    (
      await app.inject({
        method: 'GET',
        url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
        headers,
      })
    ).json() as Access
  ).password;
  assert.equal(next, access, 'it is generated once, not on every read');
});

test('another member cannot see or reset a colleague’s mailbox password', async () => {
  const { app, headers, mailboxId } = await setup();
  const invited = await app.inject({
    method: 'POST',
    url: '/api/v1/users',
    headers,
    payload: { email: 'bo@northwind.example', fullName: 'Bo Lin', role: 'member' },
  });
  assert.equal(invited.statusCode, 201, invited.body);
  const temporary = (invited.json() as { temporaryPassword: string }).temporaryPassword;
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email: 'bo@northwind.example', password: temporary },
  });
  assert.equal(login.statusCode, 200, login.body);
  const body = login.json() as { accessToken?: string; session?: { accessToken: string } };
  const boToken = body.accessToken ?? body.session?.accessToken;
  assert.ok(boToken, `login returned a token: ${login.body.slice(0, 120)}`);
  const bo = { authorization: `Bearer ${boToken}` };
  const read = await app.inject({
    method: 'GET',
    url: `/api/v1/mailboxes/${mailboxId}/mail-access`,
    headers: bo,
  });
  assert.equal(read.statusCode, 403);
  const reset = await app.inject({
    method: 'POST',
    url: `/api/v1/mailboxes/${mailboxId}/mail-access/reset`,
    headers: bo,
  });
  assert.equal(reset.statusCode, 403);
});
