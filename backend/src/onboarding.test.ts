import assert from 'node:assert/strict';
import test from 'node:test';
import { testConfig } from './config';
import { clearRefreshCookie, refreshCookie } from './http/cookies';
import { MapDns } from './dns/lookup';
import { HttpMailcowPlane, parseDkim } from './mail/http-mailcow';
import { MockMailPlane } from './mail/mock-plane';
import type { MailPlane } from './mail/plane';
import { buildServer } from './server';
import { MemoryStore } from './store/memory';
import { lastVerificationToken, verifyEmailFor, verifyOwnership } from './test-support';

function makeApp(options?: { mail?: MailPlane; now?: () => Date; strictRates?: boolean }) {
  const dns = new MapDns();
  const app = buildServer({
    logger: false,
    config: options?.strictRates
      ? (() => {
          const base = testConfig();
          return {
            ...base,
            rateLimits: { ...base.rateLimits, passwordReset: { limit: 5, windowMs: 60_000 } },
          };
        })()
      : testConfig(),
    store: new MemoryStore(),
    mail: options?.mail ?? new MockMailPlane(),
    dns,
    ...(options?.now ? { now: options.now } : {}),
  });
  return { app, dns };
}

async function signUp(app: ReturnType<typeof makeApp>['app'], email = 'ada@northwind.example') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/signup',
    payload: {
      organizationName: 'Northwind',
      slug: `nw-${Math.random().toString(36).slice(2, 8)}`,
      email,
      password: 'correct-horse',
      fullName: 'Ada Iyer',
      planTier: 'free',
    },
  });
  assert.equal(response.statusCode, 201, response.body);
  const session = (
    response.json() as { session: { accessToken: string; user: { emailVerified: boolean } } }
  ).session;
  return {
    token: session.accessToken,
    headers: { authorization: `Bearer ${session.accessToken}` },
    session,
  };
}

test('sign-up emails a verification link and blocks domains and mailboxes until it is used', async () => {
  const { app } = makeApp();
  const { headers, session } = await signUp(app);
  assert.equal(session.user.emailVerified, false);
  assert.ok(lastVerificationToken(app, 'ada@northwind.example').length > 40);

  const blocked = await app.inject({
    method: 'POST',
    url: '/api/v1/domains',
    headers,
    payload: { domainName: 'northwind.example' },
  });
  assert.equal(blocked.statusCode, 403);
  assert.equal((blocked.json() as { code: string }).code, 'API-AUTH-004');

  await verifyEmailFor(app, 'ada@northwind.example');
  const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers });
  assert.equal((me.json() as { user: { emailVerified: boolean } }).user.emailVerified, true);

  const allowed = await app.inject({
    method: 'POST',
    url: '/api/v1/domains',
    headers,
    payload: { domainName: 'northwind.example' },
  });
  assert.equal(allowed.statusCode, 201, allowed.body);
});

test('verification links reject tampering, other people, and expiry; reuse is harmless', async () => {
  let clock = new Date('2026-12-01T10:00:00Z');
  const { app } = makeApp({ now: () => clock });
  await signUp(app);
  const token = lastVerificationToken(app, 'ada@northwind.example');
  const verify = (value: string) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/email/verify', payload: { token: value } });

  const [body, signature] = token.split('.');
  assert.equal((await verify(`${body}.${signature}x`)).statusCode, 401, 'bad signature');
  const forged = Buffer.from(
    JSON.stringify({
      ...JSON.parse(Buffer.from(body ?? '', 'base64url').toString()),
      e: 'eve@evil.test',
    }),
  ).toString('base64url');
  assert.equal((await verify(`${forged}.${signature}`)).statusCode, 401, 'edited claims');

  clock = new Date('2026-12-03T10:00:00Z');
  assert.equal((await verify(token)).statusCode, 401, 'expired after 24 hours');

  clock = new Date('2026-12-01T12:00:00Z');
  const first = await verify(token);
  assert.equal(first.statusCode, 200);
  assert.equal((first.json() as { alreadyVerified: boolean }).alreadyVerified, false);
  const second = await verify(token);
  assert.equal((second.json() as { alreadyVerified: boolean }).alreadyVerified, true);
});

test('resend sends a fresh link, is rate limited, and does nothing once verified', async () => {
  const { app } = makeApp({ strictRates: true });
  const { headers } = await signUp(app);
  const resend = () => app.inject({ method: 'POST', url: '/api/v1/auth/email/resend', headers });
  const first = await resend();
  assert.equal(first.statusCode, 200);
  assert.equal((first.json() as { sent: boolean }).sent, true);
  let limited = false;
  for (let index = 0; index < 10; index += 1) {
    if ((await resend()).statusCode === 429) limited = true;
  }
  assert.equal(limited, true, 'resend is rate limited');

  const other = makeApp();
  const verified = await signUp(other.app, 'bea@northwind.example');
  await verifyEmailFor(other.app, 'bea@northwind.example');
  const again = await other.app.inject({
    method: 'POST',
    url: '/api/v1/auth/email/resend',
    headers: verified.headers,
  });
  assert.deepEqual(again.json(), { sent: false, alreadyVerified: true });
});

test('onboarding progresses verify email, add domain, DNS, then mailbox', async () => {
  const { app, dns } = makeApp();
  const { headers, token } = await signUp(app);
  const status = async () =>
    (await app.inject({ method: 'GET', url: '/api/v1/onboarding', headers })).json() as {
      complete: boolean;
      nextStep: string | null;
      mailboxes: { count: number; limit: number; quotaGb: number };
      domains: Array<{ ownershipVerified: boolean; ready: boolean }>;
    };

  let state = await status();
  assert.equal(state.nextStep, 'verify_email');
  assert.deepEqual(
    { limit: state.mailboxes.limit, quotaGb: state.mailboxes.quotaGb },
    { limit: 3, quotaGb: 5 },
    'Free plan is 3 mailboxes of 5 GB',
  );

  await verifyEmailFor(app, 'ada@northwind.example');
  assert.equal((await status()).nextStep, 'add_domain');

  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/domains',
    headers,
    payload: { domainName: 'northwind.example' },
  });
  const domainId = (created.json() as { domain: { id: string } }).domain.id;
  state = await status();
  assert.equal(state.nextStep, 'dns');
  assert.equal(state.domains[0]?.ownershipVerified, false);

  await verifyOwnership(app, dns, token, domainId);
  state = await status();
  assert.equal(state.nextStep, 'dns', 'ownership alone is not a working mail setup');
  assert.equal(state.domains[0]?.ownershipVerified, true);
  assert.equal(state.domains[0]?.ready, false);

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
    if (record.purpose === 'mx')
      dns.setMx(record.host, [{ exchange: 'mx1.rokeshcloud.com', priority: 10 }]);
    else if (record.type === 'CNAME') dns.setCname(record.host, [record.value]);
    else dns.setTxt(record.host, [record.value]);
  }
  await app.inject({ method: 'POST', url: `/api/v1/domains/${domainId}/verify`, headers });
  state = await status();
  assert.equal(state.domains[0]?.ready, true);
  assert.equal(state.nextStep, 'mailbox');

  const mailbox = await app.inject({
    method: 'POST',
    url: '/api/v1/mailboxes',
    headers,
    payload: { domainId, localPart: 'ada', kind: 'user' },
  });
  assert.equal(mailbox.statusCode, 201, mailbox.body);
  state = await status();
  assert.equal(state.complete, true);
  assert.equal(state.nextStep, null);
});

test('mailcow plane: DKIM comes from Mailcow, quota follows the plan, domain caps allow big plans', async () => {
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  let dkimCreated = false;
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? 'GET', path, body });
    const reply = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });
    if (path.startsWith('/get/domain/')) return reply({});
    if (path === '/add/domain') return reply([{ type: 'success', msg: 'ok' }]);
    if (path === '/add/dkim') {
      dkimCreated = true;
      return reply([{ type: 'success', msg: 'ok' }]);
    }
    if (path.startsWith('/get/dkim/')) {
      return reply(
        dkimCreated
          ? { dkim_selector: 'dkim', dkim_txt: 'v=DKIM1;k=rsa;t=s;s=email;p=MIIBIjANmailcow' }
          : {},
      );
    }
    if (path.startsWith('/get/mailbox/')) return reply({});
    if (path === '/add/mailbox') return reply([{ type: 'success', msg: 'ok' }]);
    return reply({});
  }) as unknown as typeof fetch;
  const plane = new HttpMailcowPlane('https://mail.example/api/v1', 'key', fakeFetch);

  const key = await plane.ensureDomainKey('northwind.example');
  assert.deepEqual(key, {
    selector: 'dkim',
    publicKeyDns: 'v=DKIM1;k=rsa;t=s;s=email;p=MIIBIjANmailcow',
  });
  assert.ok(
    calls.some((call) => call.path === '/add/dkim'),
    'key created when missing',
  );

  await plane.ensurePrincipal({
    organizationId: 'o',
    stalwartTenantId: 's',
    principalId: 'p',
    address: 'ada@northwind.example',
    kind: 'user',
    quotaMb: 5120,
  });
  const mailbox = calls.find((call) => call.path === '/add/mailbox');
  assert.equal(
    (mailbox?.body as { quota: string }).quota,
    '5120',
    'plan quota, not the 3 GB default',
  );
  const domain = calls.find((call) => call.path === '/add/domain');
  assert.ok(Number((domain?.body as { maxquota: string }).maxquota) >= 102400, '100 GB plans fit');

  assert.equal(parseDkim({}), null);
  assert.equal(parseDkim([]), null);
  assert.deepEqual(parseDkim({ dkim_selector: 's1', pubkey: 'AAA' }), {
    selector: 's1',
    publicKeyDns: 'v=DKIM1;k=rsa;p=AAA',
  });
});

test('creating a domain shows the engine DKIM key when the mail engine owns signing', async () => {
  class SigningPlane extends MockMailPlane {
    async ensureDomainKey() {
      return { selector: 'dkim', publicKeyDns: 'v=DKIM1;k=rsa;p=ENGINEKEY' };
    }
  }
  const { app } = makeApp({ mail: new SigningPlane() });
  const { headers } = await signUp(app);
  await verifyEmailFor(app, 'ada@northwind.example');
  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/domains',
    headers,
    payload: { domainName: 'northwind.example' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const dkim = (
    created.json() as { records: Array<{ purpose: string; host: string; value: string }> }
  ).records.find((row) => row.purpose === 'dkim');
  assert.equal(dkim?.host, 'dkim._domainkey.northwind.example');
  assert.equal(dkim?.value, 'v=DKIM1;k=rsa;p=ENGINEKEY');
});

test('NotifyMailer posts to /v1/send with the bearer key and never leaks it in errors', async () => {
  const { NotifyMailer } = await import('./mail/transactional');
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response('{}', { status: calls.length === 1 ? 200 : 401 });
  }) as typeof fetch;
  try {
    const mailer = new NotifyMailer({
      baseUrl: 'https://notify.example/',
      apiKey: 'ntf_live_secret',
      from: 'Me <noreply@notify.example>',
    });
    await mailer.send({ to: 'a@b.test', subject: 'Hi', text: 'Body' });
    assert.equal(calls[0]?.url, 'https://notify.example/v1/send');
    const headers = calls[0]?.init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer ntf_live_secret');
    const body = JSON.parse(String(calls[0]?.init.body)) as Record<string, string>;
    assert.equal(body.to, 'a@b.test');
    assert.equal(body.from, 'Me <noreply@notify.example>');
    await assert.rejects(
      mailer.send({ to: 'a@b.test', subject: 'Hi', text: 'Body' }),
      (error: Error) => /401/.test(error.message) && !error.message.includes('ntf_live_secret'),
    );
  } finally {
    globalThis.fetch = original;
  }
});

test('hashing uses the same pepper that sign-in verifies with when PASSWORD_PEPPER_V1 differs', async () => {
  const { loadConfig } = await import('./config');
  const keys = [
    'PASSWORD_PEPPER',
    'PASSWORD_PEPPER_V1',
    'PASSWORD_PEPPER_ACTIVE_VERSION',
    'JWT_ACCESS_SECRET',
    'DATA_ENCRYPTION_KEY_V1',
  ] as const;
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.PASSWORD_PEPPER = 'a'.repeat(48);
    process.env.PASSWORD_PEPPER_V1 = 'b'.repeat(48);
    process.env.PASSWORD_PEPPER_ACTIVE_VERSION = '1';
    process.env.JWT_ACCESS_SECRET = 'c'.repeat(48);
    process.env.DATA_ENCRYPTION_KEY_V1 = Buffer.alloc(32, 7).toString('base64');
    const config = loadConfig();
    assert.equal(config.passwordPepper, config.peppers[config.pepperVersion]);
    assert.equal(config.passwordPepper, 'b'.repeat(48));
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

test('used or expired links return API-AUTH-005, not the wrong-password error', async () => {
  const { app } = makeApp();
  const bad = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/password/reset',
    payload: { token: 'x'.repeat(40), password: 'a-brand-new-passphrase-1' },
  });
  assert.equal(bad.statusCode, 401);
  assert.equal((bad.json() as { code: string }).code, 'API-AUTH-005');
  const verify = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/email/verify',
    payload: { token: 'aaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbb' },
  });
  assert.equal((verify.json() as { code: string }).code, 'API-AUTH-005');
});

test('refresh cookie path follows the sub-path the app is served under', () => {
  assert.match(refreshCookie('t', 60, true), /Path=\/api\/v1\/auth;/);
  const behindProxy = refreshCookie('t', 60, true, '/domain-mail/api/v1/auth');
  assert.match(behindProxy, /Path=\/domain-mail\/api\/v1\/auth;/);
  assert.match(behindProxy, /HttpOnly/);
  assert.match(clearRefreshCookie(true, '/domain-mail/api/v1/auth'), /Max-Age=0/);
  assert.equal(testConfig().refreshCookiePath, '/api/v1/auth');
});

test('a leftover MX from a previous provider, or a second SPF record, fails the DNS check', async () => {
  const { app, dns } = makeApp();
  const { headers, token } = await signUp(app);
  await verifyEmailFor(app, 'ada@northwind.example');
  const created = await app.inject({
    method: 'POST',
    url: '/api/v1/domains',
    headers,
    payload: { domainName: 'northwind.example' },
  });
  const domainId = (created.json() as { domain: { id: string } }).domain.id;
  await verifyOwnership(app, dns, token, domainId);
  const records = (
    (
      await app.inject({ method: 'GET', url: `/api/v1/domains/${domainId}/dns`, headers })
    ).json() as { records: Array<{ type: string; host: string; value: string; purpose: string }> }
  ).records;
  const publish = (extraMx: boolean, extraSpf: boolean) => {
    for (const record of records) {
      if (record.purpose === 'mx') {
        dns.setMx(record.host, [
          { exchange: 'mx1.rokeshcloud.com', priority: 10 },
          ...(extraMx ? [{ exchange: 'mx.zoho.in', priority: 10 }] : []),
        ]);
      } else if (record.type === 'CNAME') {
        dns.setCname(record.host, [record.value]);
      } else if (record.purpose === 'spf') {
        const other = extraSpf ? ['v=spf1 include:_spf.google.com ~all'] : [];
        dns.setTxt(record.host, [record.value, ...other]);
      } else {
        dns.setTxt(record.host, [record.value]);
      }
    }
  };
  const checks = async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/domains/${domainId}/verify`,
      headers,
    });
    const list = (res.json() as { checks: Array<{ id: string; ok: boolean }> }).checks;
    return Object.fromEntries(list.map((row) => [row.id, row.ok]));
  };

  publish(true, false);
  assert.equal((await checks()).mx, false, 'a leftover MX is not accepted');
  publish(false, true);
  const withTwoSpf = await checks();
  assert.equal(withTwoSpf.spf, false, 'two SPF records are not accepted');
  assert.equal(withTwoSpf.mx, true);
  publish(false, false);
  const clean = await checks();
  assert.equal(clean.mx, true);
  assert.equal(clean.spf, true);
});
