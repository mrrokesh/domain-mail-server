import crypto from 'node:crypto';
import type { MailboxKind } from '../store/types';
import { MockMailPlane } from './mock-plane';
import type { MailPlane, StoredMessage } from './plane';

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

type MailcowResult = { ok: boolean; msg: string; raw: unknown };

function parseApiResult(body: unknown): MailcowResult {
  if (!body) return { ok: false, msg: 'Empty Mailcow response', raw: body };
  const row = Array.isArray(body) ? body[0] : body;
  if (!row || typeof row !== 'object') return { ok: true, msg: 'ok', raw: body };
  const record = row as { type?: string; msg?: string | string[] };
  const type = record.type || (record.msg ? 'unknown' : 'success');
  const msg = Array.isArray(record.msg) ? record.msg.join(' ') : String(record.msg || type);
  const ok = type !== 'error' && type !== 'danger';
  return { ok, msg, raw: body };
}

/** Reads Mailcow's /get/dkim answer. Empty object or array means no key yet. */
export function parseDkim(body: unknown): { selector: string; publicKeyDns: string } | null {
  const row = Array.isArray(body) ? body[0] : body;
  if (!row || typeof row !== 'object') return null;
  const data = row as { dkim_txt?: string; pubkey?: string; dkim_selector?: string };
  const selector = data.dkim_selector;
  if (!selector) return null;
  if (data.dkim_txt) return { selector, publicKeyDns: data.dkim_txt.trim() };
  if (data.pubkey) return { selector, publicKeyDns: `v=DKIM1;k=rsa;p=${data.pubkey}` };
  return null;
}

function splitAddress(address: string): [string, string] {
  const at = address.lastIndexOf('@');
  if (at <= 0) throw new Error(`Invalid mailbox address: ${address}`);
  return [address.slice(0, at), address.slice(at + 1)];
}

/**
 * Provisions domains, mailboxes, and aliases on the existing Mailcow host.
 * Message storage stays in the in-process mirror (same pattern as Stalwart HTTP).
 */
export class HttpMailcowPlane implements MailPlane {
  readonly deliversMail = true;
  private readonly mirror = new MockMailPlane();
  private readonly domains = new Set<string>();
  private readonly quotaMb: string;

  constructor(
    private readonly apiUrl: string,
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
    quotaMb = process.env.MAILCOW_MAILBOX_QUOTA_MB || '3072',
  ) {
    this.quotaMb = String(quotaMb);
  }

  async ensureTenant(input: {
    organizationId: string;
    stalwartTenantId: string;
    name: string;
  }): Promise<{ syncStatus: 'synced' | 'pending' }> {
    await this.mirror.ensureTenant(input);
    const name = input.name.trim().toLowerCase();
    if (!DOMAIN_RE.test(name)) return { syncStatus: 'synced' };
    return this.attempt(async () => {
      await this.ensureDomain(name, input.name);
    });
  }

  async ensurePrincipal(input: {
    organizationId: string;
    stalwartTenantId: string;
    principalId: string;
    address: string;
    kind: MailboxKind;
    quotaMb?: number;
  }): Promise<{ syncStatus: 'synced' | 'pending' }> {
    await this.mirror.ensurePrincipal(input);
    const address = input.address.toLowerCase();
    const [local, domainName] = splitAddress(address);
    return this.attempt(async () => {
      await this.ensureDomain(domainName, domainName);
      const existing = await this.getMailbox(address);
      if (existing) return;
      const password = `Mc_${crypto.randomBytes(18).toString('base64url')}!a1`;
      const body = await this.request('POST', '/add/mailbox', {
        active: '1',
        domain: domainName,
        local_part: local,
        name: local,
        password,
        password2: password,
        quota: input.quotaMb ? String(input.quotaMb) : this.quotaMb,
        force_pw_update: '0',
        tls_enforce_in: '0',
        tls_enforce_out: '0',
      });
      const result = parseApiResult(body);
      const exists = `${result.msg} ${JSON.stringify(result.raw || '')}`
        .toLowerCase()
        .includes('exist');
      if (!result.ok && !exists) {
        throw new Error(result.msg || 'Could not create Mailcow mailbox');
      }
    });
  }

  /**
   * Mailcow signs outgoing mail with a key it generates per domain. Create it if missing and
   * return its public half so the DNS record we hand the customer matches the signing key.
   */
  async ensureDomainKey(
    domainName: string,
  ): Promise<{ selector: string; publicKeyDns: string } | null> {
    const domain = domainName.toLowerCase();
    try {
      await this.ensureDomain(domain, domain);
      let key = parseDkim(await this.request('GET', `/get/dkim/${encodeURIComponent(domain)}`));
      if (!key) {
        const body = await this.request('POST', '/add/dkim', {
          domains: domain,
          dkim_selector: 'dkim',
          key_size: 2048,
        });
        const result = parseApiResult(body);
        if (!result.ok) throw new Error(result.msg || 'Could not create Mailcow DKIM key');
        key = parseDkim(await this.request('GET', `/get/dkim/${encodeURIComponent(domain)}`));
      }
      return key;
    } catch (error) {
      console.warn('[mailcow] dkim', error instanceof Error ? error.message : error);
      return null;
    }
  }

  async upsertAlias(input: {
    organizationId: string;
    principalId: string;
    address: string;
    alias: string;
  }): Promise<{ syncStatus: 'synced' | 'pending' }> {
    await this.mirror.upsertAlias(input);
    const alias = input.alias.toLowerCase();
    const goto = input.address.toLowerCase();
    return this.attempt(async () => {
      const [, domainName] = splitAddress(alias);
      await this.ensureDomain(domainName, domainName);
      const existing = await this.findAlias(alias);
      if (existing) {
        const body = await this.request('POST', '/edit/alias', {
          items: [String(existing.id)],
          attr: { address: alias, goto, active: '1' },
        });
        const result = parseApiResult(body);
        if (!result.ok) throw new Error(result.msg || 'Could not update Mailcow alias');
        return;
      }
      const body = await this.request('POST', '/add/alias', {
        address: alias,
        goto,
        active: '1',
      });
      const result = parseApiResult(body);
      const exists = `${result.msg} ${JSON.stringify(result.raw || '')}`
        .toLowerCase()
        .includes('exist');
      if (!result.ok && !exists) throw new Error(result.msg || 'Could not create Mailcow alias');
    });
  }

  async removeAlias(input: {
    organizationId: string;
    principalId: string;
    address: string;
    alias: string;
  }): Promise<{ syncStatus: 'synced' | 'pending' }> {
    await this.mirror.removeAlias(input);
    const alias = input.alias.toLowerCase();
    return this.attempt(async () => {
      const existing = await this.findAlias(alias);
      if (!existing) return;
      const body = await this.request('POST', '/delete/alias', [String(existing.id)]);
      const result = parseApiResult(body);
      if (!result.ok) throw new Error(result.msg || 'Could not delete Mailcow alias');
    });
  }

  async submitMessage(input: {
    organizationId: string;
    principalId: string;
    mailboxAddress: string;
    from: string;
    to: string[];
    subject: string;
    text: string;
    sizeBytes: number;
  }): Promise<{ id: string }> {
    return this.mirror.submitMessage(input);
  }

  async listMessages(
    organizationId: string,
    principalId: string,
    address: string,
  ): Promise<StoredMessage[]> {
    return this.mirror.listMessages(organizationId, principalId, address);
  }

  private async ensureDomain(domainName: string, description: string): Promise<void> {
    const domain = domainName.toLowerCase();
    if (this.domains.has(domain)) return;
    const existing = await this.getDomain(domain);
    if (existing) {
      this.domains.add(domain);
      return;
    }
    const body = await this.request('POST', '/add/domain', {
      domain,
      description: description || domain,
      aliases: '5000',
      mailboxes: '1000',
      defquota: this.quotaMb,
      // Plans go up to 100 GB per mailbox. This app enforces the plan; Mailcow just must not
      // reject what the plan allows.
      maxquota: '204800',
      quota: '5242880',
      active: '1',
      relayhost: '0',
      backupmx: '0',
      gal: '1',
    });
    const result = parseApiResult(body);
    const exists = `${result.msg} ${JSON.stringify(result.raw || '')}`
      .toLowerCase()
      .includes('exist');
    if (!result.ok && !exists) {
      throw new Error(result.msg || `Could not create Mailcow domain ${domain}`);
    }
    this.domains.add(domain);
  }

  private async getDomain(domain: string): Promise<unknown | null> {
    try {
      const body = await this.request('GET', `/get/domain/${encodeURIComponent(domain)}`);
      if (!body || JSON.stringify(body) === '{}' || JSON.stringify(body) === '[]') return null;
      if (Array.isArray(body) && body[0]?.type === 'error') return null;
      return body;
    } catch {
      return null;
    }
  }

  private async getMailbox(email: string): Promise<unknown | null> {
    try {
      const body = await this.request('GET', `/get/mailbox/${encodeURIComponent(email)}`);
      if (!body || JSON.stringify(body) === '{}' || JSON.stringify(body) === '[]') return null;
      if (Array.isArray(body) && body[0]?.type === 'error') return null;
      const username = (body as { username?: string }).username;
      if (username) return body;
      return typeof body === 'object' && body && Object.keys(body as object).length ? body : null;
    } catch {
      return null;
    }
  }

  private async findAlias(address: string): Promise<{ id: string | number } | null> {
    try {
      const body = await this.request('GET', '/get/alias/all');
      if (!Array.isArray(body)) return null;
      const hit = body.find(
        (row) => String((row as { address?: string }).address || '').toLowerCase() === address,
      ) as { id?: string | number } | undefined;
      return hit?.id != null ? { id: hit.id } : null;
    } catch {
      return null;
    }
  }

  private async request(method: string, path: string, payload?: unknown): Promise<unknown> {
    const url = `${this.apiUrl.replace(/\/$/, '')}${path}`;
    const res = await this.fetchImpl(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': this.apiKey,
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!res.ok) {
      throw new Error(
        `Mailcow API ${res.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`,
      );
    }
    return body;
  }

  private async attempt(run: () => Promise<void>): Promise<{ syncStatus: 'synced' | 'pending' }> {
    try {
      await run();
      return { syncStatus: 'synced' };
    } catch (error) {
      console.warn('[mailcow]', error instanceof Error ? error.message : error);
      return { syncStatus: 'pending' };
    }
  }
}
