import { ImapFlow } from 'imapflow';
import { simpleParser, type AddressObject } from 'mailparser';
import type { StoredFolder, StoredMessage } from './plane';

/** Newest messages read from each folder. Keeps one list call fast on large mailboxes. */
const PER_FOLDER_LIMIT = 50;
/** Largest part of a message pulled for display. Bigger messages are cut, not skipped. */
const MAX_SOURCE_BYTES = 256 * 1024;

export type ImapRow = Omit<StoredMessage, 'organizationId' | 'principalId'>;

/** What the mail plane needs from an IMAP server. Tests supply a fake. */
export interface MailboxStore {
  list(user: string, pass: string): Promise<ImapRow[]>;
  /** Files a copy of an outgoing message in the Sent folder. Returns its id, or null. */
  appendSent(user: string, pass: string, raw: Buffer, at: Date): Promise<string | null>;
}

export function isImapAuthFailure(error: unknown): boolean {
  const e = error as { authenticationFailed?: boolean; responseStatus?: string } | null;
  return e?.authenticationFailed === true;
}

export function messageId(folder: StoredFolder, uidValidity: unknown, uid: number): string {
  return `${folder}-${String(uidValidity)}-${uid}`;
}

function folderFor(path: string, specialUse?: string): StoredFolder | null {
  if (path.toUpperCase() === 'INBOX') return 'inbox';
  const use = (specialUse ?? '').toLowerCase();
  if (use === '\\sent') return 'sent';
  if (use === '\\junk') return 'spam';
  if (use === '\\trash') return 'trash';
  if (use === '\\archive') return 'archive';
  if (use === '\\drafts') return null; // drafts are kept by the app, not shown from IMAP
  const name = path.toLowerCase();
  if (/^(sent|sent items|sent messages)$/.test(name)) return 'sent';
  if (/^(junk|spam)$/.test(name)) return 'spam';
  if (/^(trash|deleted items|deleted)$/.test(name)) return 'trash';
  if (name === 'archive') return 'archive';
  return null;
}

function addresses(field: AddressObject | AddressObject[] | undefined): string[] {
  if (!field) return [];
  const list = Array.isArray(field) ? field : [field];
  return list.flatMap((entry) =>
    entry.value.flatMap((a) => (a.address ? [a.address.toLowerCase()] : [])),
  );
}

/** Turns one raw RFC 5322 message into the fields the inbox shows. Plain text only. */
export async function parseRawMessage(
  source: Buffer,
  meta: { id: string; folder: StoredFolder; size: number; at: Date; seen: boolean },
): Promise<ImapRow> {
  const parsed = await simpleParser(source);
  return {
    id: meta.id,
    from: addresses(parsed.from)[0] ?? '',
    to: addresses(parsed.to),
    subject: parsed.subject?.trim() || '(No subject)',
    text: (parsed.text ?? '').trim(),
    sizeBytes: meta.size,
    at: (parsed.date ?? meta.at).toISOString(),
    folder: meta.folder,
    seen: meta.seen,
  };
}

/** IMAP over TLS against Mailcow's Dovecot. `address` is the IP to connect to. */
export function createImapStore(options: {
  address: () => Promise<string>;
  port: number;
  /** Hostname the TLS certificate is checked against. */
  servername: string;
}): MailboxStore {
  async function connect(user: string, pass: string): Promise<ImapFlow> {
    const client = new ImapFlow({
      host: await options.address(),
      port: options.port,
      secure: true,
      tls: { servername: options.servername },
      auth: { user, pass },
      logger: false,
      socketTimeout: 30_000,
      greetingTimeout: 10_000,
      connectionTimeout: 10_000,
    });
    client.on('error', () => undefined); // reported through the awaited calls below
    await client.connect();
    return client;
  }

  return {
    async list(user, pass) {
      const client = await connect(user, pass);
      try {
        const rows: ImapRow[] = [];
        for (const box of await client.list()) {
          const folder = folderFor(box.path, box.specialUse);
          if (!folder || box.flags.has('\\Noselect')) continue;
          const lock = await client.getMailboxLock(box.path, { readOnly: true });
          try {
            const total = client.mailbox ? client.mailbox.exists : 0;
            if (total === 0) continue;
            const uidValidity = client.mailbox ? client.mailbox.uidValidity : 0;
            const range = `${Math.max(1, total - PER_FOLDER_LIMIT + 1)}:*`;
            for await (const msg of client.fetch(range, {
              uid: true,
              flags: true,
              internalDate: true,
              size: true,
              source: { maxLength: MAX_SOURCE_BYTES },
            })) {
              if (!msg.source) continue;
              try {
                rows.push(
                  await parseRawMessage(msg.source, {
                    id: messageId(folder, uidValidity, msg.uid),
                    folder,
                    size: msg.size ?? msg.source.length,
                    at: msg.internalDate instanceof Date ? msg.internalDate : new Date(),
                    seen: msg.flags?.has('\\Seen') ?? false,
                  }),
                );
              } catch (error) {
                console.warn('[imap] skipped unreadable message', error);
              }
            }
          } finally {
            lock.release();
          }
        }
        return rows;
      } finally {
        await client.logout().catch(() => undefined);
      }
    },

    async appendSent(user, pass, raw, at) {
      const client = await connect(user, pass);
      try {
        const sent = (await client.list()).find((b) => folderFor(b.path, b.specialUse) === 'sent');
        const result = await client.append(sent?.path ?? 'Sent', raw, ['\\Seen'], at);
        if (!result || !result.uid) return null;
        return messageId('sent', result.uidValidity, result.uid);
      } finally {
        await client.logout().catch(() => undefined);
      }
    },
  };
}
