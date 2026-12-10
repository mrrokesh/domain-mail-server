import assert from 'node:assert/strict';
import test from 'node:test';
import type { AppDeps } from './app-deps';
import { ApiError } from './errors';
import { isPrivateAddress, assertPublicHttpsUrl, publicHttpsUrlProblem } from './net/safe-url';
import type { TenantContext } from './services/access';
import { prepareBulkSend } from './services/mail';
import { MemoryStore } from './store/memory';
import { postSigned } from './workers/processors';

test('webhook URLs must be public https addresses', () => {
  assert.equal(publicHttpsUrlProblem('https://hooks.example.com/siem'), null);
  for (const bad of [
    'http://hooks.example.com/siem',
    'https://localhost/x',
    'https://127.0.0.1/x',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/x',
    'https://[::1]/x',
    'https://redis.internal/x',
    'https://user:pw@hooks.example.com/x',
    'https://hooks.example.com:6379/x',
    'https://intranet/x',
  ]) {
    assert.notEqual(publicHttpsUrlProblem(bad), null, bad);
  }
  assert.equal(isPrivateAddress('::ffff:192.168.1.4'), true);
  assert.equal(isPrivateAddress('100.64.0.1'), true);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
});

test('a public name that resolves to a private address is refused', async () => {
  await assert.rejects(
    assertPublicHttpsUrl('https://evil.example.com/hook', async () => [{ address: '10.1.2.3' }]),
  );
  const url = await assertPublicHttpsUrl('https://ok.example.com/hook', async () => [
    { address: '93.184.216.34' },
  ]);
  assert.equal(url.hostname, 'ok.example.com');
});

test('signed webhook posts skip private targets and never follow redirects', async () => {
  const calls: RequestInit[] = [];
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    calls.push(init ?? {});
    return new Response('ok', { status: 200 });
  }) as typeof fetch;
  const blocked = await postSigned(
    'https://evil.example.com/h',
    '{}',
    'sig',
    fetchImpl,
    async () => [{ address: '127.0.0.1' }],
  );
  assert.deepEqual(blocked, { delivered: false });
  assert.equal(calls.length, 0);
  const sent = await postSigned('https://ok.example.com/h', '{}', 'sig', fetchImpl, async () => [
    { address: '93.184.216.34' },
  ]);
  assert.deepEqual(sent, { delivered: true });
  assert.equal(calls[0]?.redirect, 'manual');
});

function bulkFixture(options: { verified: boolean; perDay: number; paused?: boolean }) {
  const store = new MemoryStore();
  const deps = {
    store,
    now: () => new Date('2026-12-10T10:00:00Z'),
  } as unknown as AppDeps;
  const domain = {
    domainName: 'acme.in',
    isVerified: options.verified,
    spfVerified: options.verified,
    dkimVerified: options.verified,
  };
  store.listDomains = async () => [domain] as never;
  store.listMailboxes = async () =>
    [{ id: 'mb1', userId: 'u1', kind: 'user', address: 'alice@acme.in' }] as never;
  const tenant = {
    user: { id: 'u1', email: 'alice@acme.in', role: 'member' },
    org: { id: 'org1', sendingPaused: options.paused ?? false },
    subscription: { status: 'active', currentPeriodEnd: new Date('2027-01-01') },
    limits: {
      messagesPerDay: options.perDay,
      recipientsPerDay: 1000,
      externalRecipientsPerDay: 1000,
      messagesPerMinute: 1000,
    },
  } as unknown as TenantContext;
  return { deps, tenant };
}

const isCode = (code: string) => (error: unknown) =>
  error instanceof ApiError && error.code === code;

test('campaign sends use the normal sending rules and counters', async () => {
  const ok = bulkFixture({ verified: true, perDay: 3 });
  const mailbox = await prepareBulkSend(ok.deps, ok.tenant, ['a@x.com', 'b@x.com']);
  assert.equal(mailbox.address, 'alice@acme.in');
  // Two of the three daily messages are used, so two more recipients go over the cap.
  await assert.rejects(
    prepareBulkSend(ok.deps, ok.tenant, ['c@x.com', 'd@x.com']),
    isCode('API-QUOTA-002'),
  );

  const unverified = bulkFixture({ verified: false, perDay: 100 });
  await assert.rejects(
    prepareBulkSend(unverified.deps, unverified.tenant, ['a@x.com']),
    isCode('API-MAIL-004'),
  );

  const paused = bulkFixture({ verified: true, perDay: 100, paused: true });
  await assert.rejects(
    prepareBulkSend(paused.deps, paused.tenant, ['a@x.com']),
    isCode('API-MAIL-003'),
  );
});

test('invoice amounts print as INR with Indian grouping, not a rupee glyph', async () => {
  const { paiseToInr } = await import('./billing/gst-pdf');
  assert.equal(paiseToInr(12345678), 'INR 1,23,456.78');
  assert.ok(!paiseToInr(100).includes('₹'));
});

test('receipts only go out from a configured platform billing mailbox', async () => {
  const { billingFromAddress } = await import('./billing/receipt-mail');
  const before = process.env.BILLING_FROM_ADDRESS;
  delete process.env.BILLING_FROM_ADDRESS;
  assert.equal(billingFromAddress(), null);
  process.env.BILLING_FROM_ADDRESS = 'Billing@RokeshCloud.com';
  assert.equal(billingFromAddress(), 'billing@rokeshcloud.com');
  if (before === undefined) delete process.env.BILLING_FROM_ADDRESS;
  else process.env.BILLING_FROM_ADDRESS = before;
});

test('the AI adapter needs an explicit https provider URL as well as a key', async () => {
  const { llmConfigured } = await import('./ai/llm');
  const saved = { key: process.env.LLM_API_KEY, url: process.env.LLM_API_URL };
  process.env.LLM_API_KEY = 'sk-test-value';
  delete process.env.LLM_API_URL;
  assert.equal(llmConfigured(), false);
  process.env.LLM_API_URL = 'https://llm.example.in/v1';
  assert.equal(llmConfigured(), true);
  for (const [name, value] of [
    ['LLM_API_KEY', saved.key],
    ['LLM_API_URL', saved.url],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

test('unbuilt workers say so instead of reporting success', async () => {
  const { processDunning, processMailImport } = await import('./workers/processors');
  await assert.rejects(processMailImport({ data: { provider: 'imap' } } as never));
  const dunning = await processDunning({} as never);
  assert.equal(dunning.scanned, false);
});

test('one phone can be registered on two organizations and removed on sign-out', async () => {
  const store = new MemoryStore();
  const base = {
    platform: 'expo' as const,
    token: 'ExponentPushToken[abc]',
    createdAt: new Date(),
  };
  await store.upsertDevicePushToken({ ...base, id: 'a', organizationId: 'org1', userId: 'u1' });
  await store.upsertDevicePushToken({ ...base, id: 'b', organizationId: 'org2', userId: 'u2' });
  assert.equal((await store.listDevicePushTokens('org1', 'u1')).length, 1);
  assert.equal((await store.listDevicePushTokens('org2', 'u2')).length, 1);
  await store.deleteDevicePushToken('org1', 'u1', base.token);
  assert.equal((await store.listDevicePushTokens('org1', 'u1')).length, 0);
  assert.equal((await store.listDevicePushTokens('org2', 'u2')).length, 1);
});
