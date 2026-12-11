import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../errors';
import { HttpMailcowPlane, type SmtpTransport } from './http-mailcow';
import type { ImapRow, MailboxStore } from './imap-store';

const SECRET = Buffer.alloc(32, 7);
const message = {
  organizationId: 'org-1',
  principalId: 'p-1',
  mailboxAddress: 'Ada@Northwind.Example',
  from: 'ada@northwind.example',
  to: ['bob@gmail.test'],
  subject: 'Hello',
  text: 'Body',
  sizeBytes: 4,
};

function fakeStore(overrides: Partial<MailboxStore> = {}) {
  const calls = { list: 0, append: 0 };
  const rows: ImapRow[] = [];
  const store: MailboxStore = {
    async list() {
      calls.list += 1;
      return rows;
    },
    async appendSent() {
      calls.append += 1;
      return 'sent-1-9';
    },
    ...overrides,
  };
  return { store, calls, rows };
}

function setup(
  behaviour: (attempt: number, pass: string) => Error | null,
  store: MailboxStore = fakeStore().store,
) {
  const apiCalls: Array<{ path: string; body: unknown }> = [];
  const sent: Array<{ user: string; pass: string; to: string[] }> = [];
  let attempt = 0;
  const fakeFetch = (async (url: string, init?: { body?: string }) => {
    apiCalls.push({
      path: new URL(url).pathname.replace('/api/v1', ''),
      body: init?.body ? JSON.parse(init.body) : null,
    });
    return {
      ok: true,
      text: async () => JSON.stringify([{ type: 'success', msg: 'ok' }]),
    };
  }) as unknown as typeof fetch;
  const plane = new HttpMailcowPlane('https://mail.example/api/v1', 'key', fakeFetch, '3072', {
    host: 'mail.example',
    port: 587,
    secret: SECRET,
    store,
    transport: (user, pass): SmtpTransport => ({
      async sendMail(mail) {
        attempt += 1;
        const failure = behaviour(attempt, pass);
        if (failure) throw failure;
        sent.push({ user, pass, to: mail.to });
        return { accepted: mail.to };
      },
    }),
  });
  return { plane, apiCalls, sent };
}

test('mail is submitted over SMTP as the sending mailbox and is recorded as sent', async () => {
  const { plane, sent } = setup(() => null);
  const result = await plane.submitMessage(message);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.user, 'ada@northwind.example');
  assert.deepEqual(sent[0]?.to, ['bob@gmail.test']);
  assert.equal(result.id, 'sent-1-9', 'id of the copy filed in Sent');
});

test('the submission password is stable per mailbox and differs between mailboxes', async () => {
  const one = setup(() => null);
  const two = setup(() => null);
  await one.plane.submitMessage(message);
  await two.plane.submitMessage(message);
  await two.plane.submitMessage({ ...message, mailboxAddress: 'bob@northwind.example' });
  assert.equal(one.sent[0]?.pass, two.sent[0]?.pass, 'same secret and mailbox, same password');
  assert.notEqual(two.sent[0]?.pass, two.sent[1]?.pass);
  assert.match(one.sent[0]?.pass ?? '', /^Mc_[A-Za-z0-9_-]{32}!a1$/);
});

test('an older mailbox with an unknown password is reset once and the send retried', async () => {
  const auth = Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 });
  const { plane, apiCalls, sent } = setup((attempt) => (attempt === 1 ? auth : null));
  await plane.submitMessage(message);
  const reset = apiCalls.find((call) => call.path === '/edit/mailbox');
  assert.ok(reset, 'password reset through the Mailcow API');
  assert.deepEqual((reset.body as { items: string[] }).items, ['ada@northwind.example']);
  assert.equal(sent.length, 1, 'retry delivered the message');
});

test('a refused send raises API-MAIL-006 and is not recorded as sent', async () => {
  const down = Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' });
  const { plane } = setup(() => down);
  await assert.rejects(
    () => plane.submitMessage(message),
    (error: unknown) => error instanceof ApiError && error.code === 'API-MAIL-006',
  );
  assert.equal((await plane.listMessages('org-1', 'p-1', 'ada@northwind.example')).length, 0);
});

test('without SMTP settings the plane behaves as before and does not try to send', async () => {
  const plane = new HttpMailcowPlane('https://mail.example/api/v1', 'key', (async () => {
    throw new Error('no network expected');
  }) as unknown as typeof fetch);
  const result = await plane.submitMessage(message);
  assert.ok(result.id);
});

test('the inbox is read from the mail server, with the plane ids attached', async () => {
  const fake = fakeStore();
  fake.rows.push({
    id: 'inbox-1-4',
    from: 'bob@gmail.test',
    to: ['ada@northwind.example'],
    subject: 'Hi',
    text: 'Hello',
    sizeBytes: 5,
    at: '2026-01-01T00:00:00.000Z',
    folder: 'inbox',
    seen: false,
  });
  const { plane } = setup(() => null, fake.store);
  const rows = await plane.listMessages('org-1', 'p-1', 'ada@northwind.example');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.organizationId, 'org-1');
  assert.equal(rows[0]?.principalId, 'p-1');
  assert.equal(rows[0]?.folder, 'inbox');
  await plane.listMessages('org-1', 'p-1', 'ada@northwind.example');
  assert.equal(fake.calls.list, 1, 'a second read within seconds reuses the first');
});

test('reading with an unknown password resets it once and retries', async () => {
  let first = true;
  const fake = fakeStore({
    async list() {
      if (first) {
        first = false;
        throw Object.assign(new Error('Invalid credentials'), { authenticationFailed: true });
      }
      return [];
    },
  });
  const { plane, apiCalls } = setup(() => null, fake.store);
  await plane.listMessages('org-1', 'p-1', 'ada@northwind.example');
  assert.ok(apiCalls.some((call) => call.path === '/edit/mailbox'));
});

test('if the mail server cannot be read, the in-memory copy is shown instead of an error', async () => {
  const fake = fakeStore({
    async list() {
      throw new Error('connect ETIMEDOUT');
    },
  });
  const { plane } = setup(() => null, fake.store);
  assert.deepEqual(await plane.listMessages('org-1', 'p-1', 'ada@northwind.example'), []);
});

test('a sent message that cannot be filed in Sent is still delivered and kept in memory', async () => {
  const fake = fakeStore({
    async appendSent() {
      throw new Error('IMAP down');
    },
  });
  const { plane, sent } = setup(() => null, fake.store);
  const result = await plane.submitMessage(message);
  assert.equal(sent.length, 1);
  assert.ok(result.id);
});

test('a stored mailbox password is used to log in, instead of the derived one', async () => {
  const used: string[] = [];
  const plane = new HttpMailcowPlane(
    'https://mail.example/api/v1',
    'key',
    (async () => ({ ok: true, text: async () => '[]' })) as unknown as typeof fetch,
    '3072',
    {
      host: 'mail.example',
      port: 587,
      secret: SECRET,
      store: fakeStore().store,
      passwordFor: async (address) =>
        address === 'ada@northwind.example' ? 'stored-secret' : null,
      transport: (_user, pass): SmtpTransport => ({
        async sendMail(mail) {
          used.push(pass);
          return { accepted: mail.to };
        },
      }),
    },
  );
  await plane.submitMessage(message);
  await plane.submitMessage({ ...message, mailboxAddress: 'bob@northwind.example' });
  assert.equal(used[0], 'stored-secret');
  assert.match(
    used[1] ?? '',
    /^Mc_/,
    'a mailbox with nothing stored falls back to the derived one',
  );
});

test('changing a mailbox password sends it to Mailcow for that mailbox only', async () => {
  const { plane, apiCalls } = setup(() => null);
  await plane.setMailboxPassword('ada@northwind.example', 'brand-new-secret');
  const call = apiCalls.find((row) => row.path === '/edit/mailbox');
  assert.ok(call);
  const body = call.body as { items: string[]; attr: { password: string; password2: string } };
  assert.deepEqual(body.items, ['ada@northwind.example']);
  assert.equal(body.attr.password, 'brand-new-secret');
  assert.equal(body.attr.password2, 'brand-new-secret');
});
