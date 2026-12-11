import crypto from 'node:crypto';
import { lookup } from 'node:dns/promises';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import { ApiError } from '../errors';
import { createImapStore, isImapAuthFailure, type ImapRow, type MailboxStore } from './imap-store';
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

/** The slice of a mail transport this plane needs, so tests can supply a fake. */
export interface SmtpTransport {
  sendMail(message: {
    from: string;
    to: string[];
    subject: string;
    text: string;
    messageId?: string;
    date?: Date;
  }): Promise<{ accepted: unknown[] }>;
}

export interface SmtpSubmission {
  host: string;
  port: number;
  /** Server secret the per-mailbox submission passwords are derived from. */
  secret: Buffer;
  /** IMAP over TLS port used to read mail. Defaults to 993. */
  imapPort?: number;
  /** Reads and files mail for a mailbox. Defaults to IMAP against `host`. Tests supply a fake. */
  store?: MailboxStore;
  /**
   * Returns the stored password of a mailbox, or null if none is stored yet. When null the
   * password derived from `secret` is used (mailboxes created before passwords were stored).
   */
  passwordFor?: (address: string) => Promise<string | null>;
  /** Builds a transport authenticated as one mailbox. Defaults to nodemailer over STARTTLS. */
  transport?: (user: string, pass: string) => SmtpTransport;
}

/** Reading a mailbox is cached this long, so polling does not open an IMAP login each time. */
const LIST_CACHE_MS = 15_000;

function isAuthFailure(error: unknown): boolean {
  const e = error as { code?: string; responseCode?: number } | null;
  return e?.code === 'EAUTH' || e?.responseCode === 535;
}

/**
 * Provisions domains, mailboxes, and aliases on the existing Mailcow host, and submits outgoing
 * mail to its SMTP submission port so Mailcow signs it (DKIM) and delivers it.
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
    private readonly smtp?: SmtpSubmission,
  ) {
    this.quotaMb = String(quotaMb);
  }

  /**
   * Stable submission password for one mailbox, derived from a server secret so nothing needs
   * storing. Mailcow holds only its hash; the app can always recompute it to send.
   */
  private mailboxPassword(address: string): string {
    const key = this.smtp?.secret ?? Buffer.alloc(0);
    const digest = crypto
      .createHmac('sha256', key)
      .update(`mailbox-submission:${address.toLowerCase()}`)
      .digest('base64url');
    return `Mc_${digest.slice(0, 32)}!a1`;
  }

  private store: MailboxStore | null = null;
  private readonly lists = new Map<string, { at: number; rows: Promise<ImapRow[]> }>();

  private async currentPassword(address: string): Promise<string> {
    const stored = await this.smtp?.passwordFor?.(address.toLowerCase());
    return stored ?? this.mailboxPassword(address);
  }

  /** Puts the password the app will use for this mailbox onto Mailcow (self-heal). */
  private async healMailboxPassword(address: string): Promise<void> {
    await this.setMailboxPassword(address, await this.currentPassword(address));
  }

  async setMailboxPassword(address: string, password: string): Promise<void> {
    const body = await this.request('POST', '/edit/mailbox', {
      items: [address],
      attr: { password, password2: password, active: '1' },
    });
    const result = parseApiResult(body);
    if (!result.ok) throw new Error(result.msg || 'Could not set the Mailcow mailbox password');
  }

  /** Hands the message to Mailcow over authenticated SMTP submission. Throws if not accepted. */
  private async deliver(input: {
    mailboxAddress: string;
    from: string;
    to: string[];
    subject: string;
    text: string;
  }): Promise<{ messageId: string; date: Date } | null> {
    const smtp = this.smtp;
    if (!smtp) return null;
    const identity = {
      messageId: `<${crypto.randomUUID()}@${splitAddress(input.from)[1]}>`,
      date: new Date(),
    };
    const user = input.mailboxAddress.toLowerCase();
    // nodemailer resolves names with the DNS servers only and ignores /etc/hosts, which is how
    // this app reaches Mailcow on the Docker host. Resolve the normal way and connect to that
    // address, while TLS is still verified against the real hostname.
    const address = smtp.transport ? smtp.host : (await lookup(smtp.host, { family: 4 })).address;
    const make =
      smtp.transport ??
      ((u: string, pass: string): SmtpTransport =>
        nodemailer.createTransport({
          host: address,
          port: smtp.port,
          tls: { servername: smtp.host },
          secure: smtp.port === 465,
          requireTLS: smtp.port !== 465,
          auth: { user: u, pass },
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 30_000,
        }));
    const send = async () => {
      const info = await make(user, await this.currentPassword(user)).sendMail({
        from: input.from,
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...identity,
      });
      if (info.accepted.length === 0) throw new Error('No recipient was accepted');
    };
    try {
      await send();
      return identity;
    } catch (error) {
      if (!isAuthFailure(error)) {
        console.warn('[mailcow] submit', error instanceof Error ? error.message : error);
        throw new ApiError('API-MAIL-006');
      }
    }
    // Mailboxes made before passwords were derived have an unknown one. Set it once and retry.
    try {
      await this.healMailboxPassword(user);
      await send();
      return identity;
    } catch (error) {
      console.warn('[mailcow] submit retry', error instanceof Error ? error.message : error);
      throw new ApiError('API-MAIL-006');
    }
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
    password?: string;
  }): Promise<{ syncStatus: 'synced' | 'pending' }> {
    await this.mirror.ensurePrincipal(input);
    const address = input.address.toLowerCase();
    const [local, domainName] = splitAddress(address);
    return this.attempt(async () => {
      await this.ensureDomain(domainName, domainName);
      const existing = await this.getMailbox(address);
      if (existing) return;
      const password =
        input.password ??
        (this.smtp
          ? this.mailboxPassword(address)
          : `Mc_${crypto.randomBytes(18).toString('base64url')}!a1`);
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
    const sent = await this.deliver(input);
    this.lists.delete(input.mailboxAddress.toLowerCase());
    if (sent) {
      // Mailcow does not file submitted mail in Sent, so put a copy there. If that fails the
      // message is already delivered; keep it visible from memory until the next restart.
      try {
        const raw = await new MailComposer({
          from: input.from,
          to: input.to,
          subject: input.subject,
          text: input.text,
          ...sent,
        })
          .compile()
          .build();
        const id = await this.withMailboxLogin(input.mailboxAddress, (user, pass) =>
          this.mailboxStore().appendSent(user, pass, raw, sent.date),
        );
        if (id) return { id };
      } catch (error) {
        console.warn(
          '[mailcow] could not file sent copy',
          error instanceof Error ? error.message : error,
        );
      }
    }
    return this.mirror.submitMessage(input);
  }

  async listMessages(
    organizationId: string,
    principalId: string,
    address: string,
  ): Promise<StoredMessage[]> {
    const key = address.toLowerCase();
    const cached = this.lists.get(key);
    let pending = cached && Date.now() - cached.at < LIST_CACHE_MS ? cached.rows : null;
    if (!pending) {
      if (!this.smtp) return this.mirror.listMessages(organizationId, principalId, address);
      pending = this.withMailboxLogin(address, (user, pass) =>
        this.mailboxStore().list(user, pass),
      );
      this.lists.set(key, { at: Date.now(), rows: pending });
    }
    try {
      const rows = await pending;
      return rows.map((row) => ({ ...row, organizationId, principalId }));
    } catch (error) {
      this.lists.delete(key);
      console.warn(
        '[mailcow] could not read mailbox',
        error instanceof Error ? error.message : error,
      );
      return this.mirror.listMessages(organizationId, principalId, address);
    }
  }

  private mailboxStore(): MailboxStore {
    const smtp = this.smtp;
    if (!smtp) throw new Error('Mail reading is not configured');
    this.store ??=
      smtp.store ??
      createImapStore({
        address: async () => (await lookup(smtp.host, { family: 4 })).address,
        port: smtp.imapPort ?? 993,
        servername: smtp.host,
      });
    return this.store;
  }

  /** Runs a mailbox login. If the password is not the derived one yet, sets it once and retries. */
  private async withMailboxLogin<T>(
    address: string,
    run: (user: string, pass: string) => Promise<T>,
  ): Promise<T> {
    const user = address.toLowerCase();
    try {
      return await run(user, await this.currentPassword(user));
    } catch (error) {
      if (!isImapAuthFailure(error) && !isAuthFailure(error)) throw error;
    }
    await this.healMailboxPassword(user);
    return run(user, await this.currentPassword(user));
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
