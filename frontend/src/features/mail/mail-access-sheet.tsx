import type { ErrorCode } from '@mrrokesh/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { ErrorNote, SelectField } from '../../components/ui/field';
import { Icon } from '../../components/ui/icon';
import { Sheet } from '../../components/ui/sheet';
import { SkeletonLines } from '../../components/ui/skeleton';
import { ApiProblem, readLive, writeLive } from '../../lib/api';

const accessSchema = z.object({
  address: z.string(),
  username: z.string(),
  password: z.string(),
  imap: z.object({ host: z.string(), port: z.number(), security: z.string() }),
  smtp: z.object({ host: z.string(), port: z.number(), security: z.string() }),
});
type Access = z.infer<typeof accessSchema>;

function parse(input: unknown): Access | null {
  const result = accessSchema.safeParse(input);
  return result.success ? result.data : null;
}

function CopyRow({
  label,
  value,
  secret = false,
  shown = true,
  onToggle,
}: {
  label: string;
  value: string;
  secret?: boolean;
  shown?: boolean;
  onToggle?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="access-row">
      <span className="access-label">{label}</span>
      <span className="access-value mono">{secret && !shown ? '••••••••••••••••' : value}</span>
      <span className="access-actions">
        {secret && onToggle ? (
          <button
            type="button"
            className="btn btn-quiet btn-sm access-icon"
            aria-label={shown ? 'Hide password' : 'Show password'}
            onClick={onToggle}
          >
            <Icon icon={shown ? EyeOff : Eye} size={16} />
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-quiet btn-sm access-icon"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => {
            void navigator.clipboard.writeText(value).then(() => setCopied(true));
          }}
        >
          <Icon icon={copied ? Check : Copy} size={16} />
        </button>
      </span>
    </div>
  );
}

/** Connection settings and password for using a mailbox from Outlook, Apple Mail or a phone. */
export function MailAccessSheet({
  open,
  onClose,
  mailboxes,
}: {
  open: boolean;
  onClose: () => void;
  mailboxes: Array<{ id: string; address: string }>;
}) {
  const queryClient = useQueryClient();
  const [mailboxId, setMailboxId] = useState('');
  const [shown, setShown] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetCode, setResetCode] = useState<ErrorCode | null>(null);
  const selected = mailboxes.find((row) => row.id === mailboxId) ?? mailboxes[0];

  useEffect(() => {
    if (!open) {
      setShown(false);
      setConfirmReset(false);
      setResetCode(null);
    }
  }, [open]);

  const access = useQuery({
    queryKey: ['mail-access', selected?.id],
    enabled: open && Boolean(selected),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    queryFn: () => readLive(`/mailboxes/${selected?.id}/mail-access`, parse),
  });

  async function reset() {
    if (!selected) return;
    setResetting(true);
    setResetCode(null);
    try {
      const result = await writeLive(
        `/mailboxes/${selected.id}/mail-access/reset`,
        { method: 'POST', body: '{}' },
        parse,
      );
      queryClient.setQueryData(['mail-access', selected.id], result.data);
      setConfirmReset(false);
      setShown(true);
    } catch (error) {
      setResetCode(error instanceof ApiProblem ? error.code : 'API-SRV-500');
    } finally {
      setResetting(false);
    }
  }

  const data = access.data;
  const loadError = access.error instanceof ApiProblem ? access.error.code : 'API-SRV-500';

  return (
    <Sheet open={open} title="Use this mailbox in another app" onClose={onClose}>
      <div className="stack" style={{ marginTop: 16 }}>
        <p className="muted">
          Add the mailbox to Outlook, Apple Mail or a phone with these settings. Mail you read or
          send there shows up here too.
        </p>
        {mailboxes.length > 1 ? (
          <SelectField
            label="Mailbox"
            value={selected?.id ?? ''}
            onChange={(event) => {
              setMailboxId(event.target.value);
              setShown(false);
              setConfirmReset(false);
            }}
          >
            {mailboxes.map((row) => (
              <option key={row.id} value={row.id}>
                {row.address}
              </option>
            ))}
          </SelectField>
        ) : null}

        {access.isPending ? <SkeletonLines count={5} /> : null}
        {access.isError ? <ErrorNote code={loadError} /> : null}

        {data ? (
          <>
            <div className="access-list">
              <CopyRow label="Username" value={data.username} />
              <CopyRow
                label="Password"
                value={data.password}
                secret
                shown={shown}
                onToggle={() => setShown((value) => !value)}
              />
            </div>
            <div className="access-list">
              <h3 className="strong access-head">Incoming mail (IMAP)</h3>
              <CopyRow label="Server" value={data.imap.host} />
              <CopyRow label="Port" value={String(data.imap.port)} />
              <p className="caption muted access-note">Security: {data.imap.security}</p>
            </div>
            <div className="access-list">
              <h3 className="strong access-head">Outgoing mail (SMTP)</h3>
              <CopyRow label="Server" value={data.smtp.host} />
              <CopyRow label="Port" value={String(data.smtp.port)} />
              <p className="caption muted access-note">
                Security: {data.smtp.security}. Sign in with the same username and password.
              </p>
            </div>

            {confirmReset ? (
              <div className="card stack">
                <p className="strong">Make a new password?</p>
                <p className="caption muted">
                  Every app using the old password will be signed out and will need the new one.
                </p>
                {resetCode ? <ErrorNote code={resetCode} /> : null}
                <div className="access-buttons">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={resetting}
                    onClick={() => void reset()}
                  >
                    {resetting ? 'Changing…' : 'Make a new password'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-quiet"
                    disabled={resetting}
                    onClick={() => setConfirmReset(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-quiet"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => setConfirmReset(true)}
              >
                <Icon icon={RefreshCw} size={16} />
                <span>Make a new password</span>
              </button>
            )}
          </>
        ) : null}
      </div>
    </Sheet>
  );
}
