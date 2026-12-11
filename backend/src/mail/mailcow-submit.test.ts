import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../errors';
import { HttpMailcowPlane, type SmtpTransport } from './http-mailcow';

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

function setup(behaviour: (attempt: number, pass: string) => Error | null) {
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
  assert.ok(result.id);
  const stored = await plane.listMessages('org-1', 'p-1', 'ada@northwind.example');
  assert.equal(stored.length, 1);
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
