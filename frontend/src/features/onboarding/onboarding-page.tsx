import type { ErrorCode } from '@mrrokesh/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Inbox,
  RefreshCw,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { ErrorNote, Field } from '../../components/ui/field';
import { Icon } from '../../components/ui/icon';
import { ApiProblem, readLive, writeLive } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useDocumentTitle } from '../../lib/use-document-title';
import { problemCode } from '../auth/auth-api';
import {
  RECORD_INFO,
  REGISTRAR_TIPS,
  TIER_TITLE,
  relativeHost,
  splitMx,
  type DnsRecord,
  type RecordInfo,
} from './dns-records';

const domainState = z.object({
  id: z.string(),
  domainName: z.string(),
  ownershipVerified: z.boolean(),
  mxVerified: z.boolean(),
  spfVerified: z.boolean(),
  dkimVerified: z.boolean(),
  dmarcVerified: z.boolean(),
  ready: z.boolean(),
});
const statusSchema = z.object({
  complete: z.boolean(),
  nextStep: z.enum(['verify_email', 'add_domain', 'dns', 'mailbox']).nullable(),
  domains: z.array(domainState),
  mailboxes: z.object({ count: z.number(), limit: z.number(), quotaGb: z.number() }),
});
type Status = z.infer<typeof statusSchema>;
type DomainState = z.infer<typeof domainState>;

const recordsSchema = z.object({
  records: z.array(
    z.object({ type: z.string(), host: z.string(), value: z.string(), purpose: z.string() }),
  ),
});

type View = 'domain' | 'dns' | 'mailbox' | 'done';

const STEPS: Array<{ view: Exclude<View, 'done'>; label: string; hint: string }> = [
  { view: 'domain', label: 'Add your domain', hint: 'The name you own' },
  { view: 'dns', label: 'Connect DNS', hint: 'Copy a few records' },
  { view: 'mailbox', label: 'Create a mailbox', hint: 'Your first address' },
];

function viewFor(next: Status['nextStep']): View {
  if (next === 'add_domain' || next === 'verify_email') return 'domain';
  if (next === 'dns') return 'dns';
  if (next === 'mailbox') return 'mailbox';
  return 'done';
}

export function OnboardingPage() {
  useDocumentTitle('Set up your mail');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: ['onboarding'],
    queryFn: () =>
      readLive('/onboarding', (input) => {
        const parsed = statusSchema.safeParse(input);
        return parsed.success ? parsed.data : null;
      }),
    retry: false,
  });
  const [view, setView] = useState<View | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const data = status.data;
  const domains = data?.domains ?? [];
  const active =
    domains.find((item) => item.id === activeId) ??
    domains.find((item) => !item.ready) ??
    domains[0] ??
    null;
  const readyDomain = domains.find((item) => item.ready) ?? null;
  const wanted: View | null = view ?? (data ? viewFor(data.nextStep) : null);
  // A mailbox needs a domain that can both receive and send. Never show that step before then.
  const current: View | null = wanted === 'mailbox' && !readyDomain ? 'dns' : wanted;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['onboarding'] });

  if (status.isError) {
    const code = status.error instanceof ApiProblem ? status.error.code : 'API-SRV-500';
    return (
      <section className="onboard-card stack" role="alert">
        <h1 className="h2">We could not load your setup</h1>
        <ErrorNote code={code} />
        <button className="btn btn-primary" type="button" onClick={() => status.refetch()}>
          Try again
        </button>
      </section>
    );
  }
  if (!data || !current) {
    return (
      <section className="onboard-card" role="status" aria-label="Loading setup">
        <div className="skeleton skeleton-block" />
      </section>
    );
  }

  const stepIndex = current === 'done' ? STEPS.length : STEPS.findIndex((s) => s.view === current);
  const firstName = user?.name.split(' ')[0] ?? 'there';

  return (
    <div className="setup">
      <nav className="setup-rail" aria-label="Setup progress">
        <p className="setup-rail-title">Set up your mail</p>
        <ol className="stepper">
          {STEPS.map((step, index) => {
            const done = index < stepIndex;
            const here = index === stepIndex;
            const reachable =
              done ||
              (step.view === 'dns' && domains.length > 0) ||
              (step.view === 'mailbox' && Boolean(readyDomain));
            return (
              <li
                key={step.view}
                className={`step${done ? ' step-done' : ''}${here ? ' step-here' : ''}`}
                aria-current={here ? 'step' : undefined}
              >
                <button
                  type="button"
                  className="step-button"
                  disabled={!reachable && !here}
                  onClick={() => setView(step.view)}
                >
                  <span className="step-dot" aria-hidden="true">
                    {done ? <Icon icon={Check} size={16} /> : index + 1}
                  </span>
                  <span className="step-text">
                    <span className="step-label">{step.label}</span>
                    <span className="step-sub">{step.hint}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="caption muted setup-rail-foot">
          Signed in as {user?.email}. Your progress is saved, so you can leave and come back.
        </p>
      </nav>

      <div className="setup-body">
        {current === 'domain' || current === 'done' ? (
          <header className="stack">
            <h1 className="h3">
              {current === 'done'
                ? 'Your mail is ready'
                : `Welcome, ${firstName}. Let's set up your mail`}
            </h1>
            <p className="muted measure">
              {current === 'done'
                ? 'Everything below is saved to your account.'
                : 'Three short steps. You get 3 free mailboxes with 5 GB each. No card needed.'}
            </p>
          </header>
        ) : null}

        {current === 'domain' ? (
          <AddDomain
            hasDomain={domains.length > 0}
            onAdded={async (id) => {
              setActiveId(id);
              await refresh();
              setView('dns');
            }}
            onSkipToDns={() => setView('dns')}
          />
        ) : null}
        {current === 'dns' && active ? (
          <ConnectDns
            domain={active}
            domains={domains}
            onSelect={setActiveId}
            onChanged={refresh}
            onContinue={() => setView('mailbox')}
            onAddAnother={() => setView('domain')}
          />
        ) : null}
        {current === 'mailbox' && readyDomain ? (
          <CreateMailbox
            domains={domains}
            preferred={active?.ready ? active : readyDomain}
            emailLocal={user?.email.split('@')[0] ?? ''}
            counts={data.mailboxes}
            onCreated={async () => {
              await refresh();
              setView('done');
            }}
          />
        ) : null}
        {current === 'done' ? <Done status={data} domain={active} /> : null}
      </div>
    </div>
  );
}

function AddDomain({
  hasDomain,
  onAdded,
  onSkipToDns,
}: {
  hasDomain: boolean;
  onAdded: (domainId: string) => Promise<void>;
  onSkipToDns: () => void;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState<ErrorCode | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const domainName = name
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/.*$/, '');
    if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domainName)) {
      setFieldError('Enter a domain like yourcompany.com, without http:// or spaces.');
      return;
    }
    setFieldError(undefined);
    setPending(true);
    setCode(null);
    try {
      const result = await writeLive(
        '/domains',
        { method: 'POST', body: JSON.stringify({ domainName }) },
        (input) => {
          const id = (input as { domain?: { id?: unknown } } | null)?.domain?.id;
          return typeof id === 'string' ? id : null;
        },
      );
      await onAdded(result.data);
    } catch (error) {
      setCode(problemCode(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="onboard-card stack-6" aria-labelledby="add-domain-title">
      <div className="stack">
        <h2 className="setup-step-title" id="add-domain-title">
          Which domain do you want email on?
        </h2>
        <p className="muted measure">
          Enter a domain you own, like <code>yourcompany.com</code>. Your addresses will look like{' '}
          <code>you@yourcompany.com</code>. You will add a few DNS records next; we show you exactly
          which.
        </p>
      </div>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field
          label="Domain name"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          placeholder="yourcompany.com"
          hint="Use the root domain you own. Subdomains work too."
          value={name}
          error={fieldError}
          onChange={(event) => {
            setName(event.target.value);
            setFieldError(undefined);
          }}
          required
        />
        {code ? <ErrorNote code={code} /> : null}
        <div className="cluster">
          <button className="btn btn-primary" type="submit" disabled={pending} aria-busy={pending}>
            {pending ? 'Adding domain' : 'Add domain'}
          </button>
          {hasDomain ? (
            <button className="btn btn-text" type="button" onClick={onSkipToDns}>
              Back to DNS records
            </button>
          ) : null}
        </div>
      </form>
      <p className="caption muted">
        Do not have a domain yet? Buy one at any registrar, then come back. It takes about two
        minutes.
      </p>
    </section>
  );
}

function ConnectDns({
  domain,
  domains,
  onSelect,
  onChanged,
  onContinue,
  onAddAnother,
}: {
  domain: DomainState;
  domains: DomainState[];
  onSelect: (id: string) => void;
  onChanged: () => Promise<unknown>;
  onContinue: () => void;
  onAddAnother: () => void;
}) {
  const records = useQuery({
    queryKey: ['dns', domain.id],
    queryFn: () =>
      readLive(`/domains/${domain.id}/dns`, (input) => {
        const parsed = recordsSchema.safeParse(input);
        return parsed.success ? parsed.data.records : null;
      }),
    retry: false,
  });
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');
  const [auto, setAuto] = useState(true);

  async function check(quiet = false) {
    setChecking(true);
    if (!quiet) setNote('');
    try {
      await writeLive(`/domains/${domain.id}/verify`, { method: 'POST' }, () => ({}));
      if (!quiet) setNote('Checked. Records we can see are marked below.');
    } catch (error) {
      // "Verification record not found" is the normal state before DNS has propagated.
      if (error instanceof ApiProblem && error.code === 'API-DNS-001') {
        if (!quiet)
          setNote('We cannot see the verification record yet. DNS can take a few minutes.');
      } else if (!quiet) {
        setNote(
          error instanceof ApiProblem && error.code === 'API-SRV-503'
            ? 'The check is taking longer than usual. Your records are not lost. Try again in a moment.'
            : error instanceof ApiProblem
              ? error.message
              : 'The check failed. Try again.',
        );
      }
    } finally {
      await onChanged();
      setChecking(false);
    }
  }

  // While waiting on DNS, quietly re-check every 30 seconds so progress appears on its own.
  useEffect(() => {
    if (!auto || domain.ready) return undefined;
    const timer = window.setInterval(() => void check(true), 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, domain.id, domain.ready]);

  const flags: Record<string, boolean | undefined> = {
    ownership: domain.ownershipVerified,
    mx: domain.mxVerified,
    spf: domain.spfVerified,
    dkim: domain.dkimVerified,
    dmarc: domain.dmarcVerified,
  };
  const required = [
    { label: 'Verify your domain', ok: domain.ownershipVerified, missing: 'Add the TXT record' },
    { label: 'Receive mail', ok: domain.mxVerified, missing: 'Add the MX record' },
    {
      label: 'Send mail',
      ok: domain.spfVerified && domain.dkimVerified,
      missing: `Add the ${[!domain.spfVerified && 'SPF', !domain.dkimVerified && 'DKIM'].filter(Boolean).join(' and ')} record`,
    },
  ];
  const grouped = useMemo(() => {
    const byPurpose = new Map<string, DnsRecord>();
    for (const record of records.data ?? []) byPurpose.set(record.purpose, record);
    const tiers = new Map<RecordInfo['tier'], Array<{ info: RecordInfo; record: DnsRecord }>>();
    for (const info of RECORD_INFO) {
      const record = byPurpose.get(info.purpose);
      if (!record) continue;
      tiers.set(info.tier, [...(tiers.get(info.tier) ?? []), { info, record }]);
    }
    return tiers;
  }, [records.data]);

  return (
    <section className="onboard-card stack-6" aria-labelledby="dns-title">
      <div className="stack">
        <h1 className="setup-step-title" id="dns-title">
          Add these records at your domain registrar
        </h1>
        <p className="muted measure">
          Log in where you bought <strong>{domain.domainName}</strong> and add the records below.
          Copy each value exactly. Most changes show up in minutes; some registrars take up to a few
          hours.
        </p>
        {domains.length > 1 ? (
          <label className="field">
            <span className="caption field-label">Domain</span>
            <select
              className="select"
              value={domain.id}
              onChange={(event) => onSelect(event.target.value)}
            >
              {domains.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.domainName}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <details className="tips">
        <summary>Where do I add DNS records?</summary>
        <dl className="stack">
          {REGISTRAR_TIPS.map((item) => (
            <div key={item.name} className="stack-2">
              <dt className="strong">{item.name}</dt>
              <dd className="muted">{item.tip}</dd>
            </div>
          ))}
        </dl>
      </details>

      {records.isError ? (
        <ErrorNote code="API-SRV-500" />
      ) : records.isLoading ? (
        <div className="skeleton skeleton-block" role="status" aria-label="Loading records" />
      ) : (
        (['verify', 'receive', 'send', 'recommended'] as const).map((tier) => {
          const rows = grouped.get(tier);
          if (!rows?.length) return null;
          const body = (
            <>
              <ul className="record-list">
                {rows.map(({ info, record }) => (
                  <RecordRow
                    key={info.purpose}
                    info={info}
                    record={record}
                    domain={domain.domainName}
                    state={flags[info.purpose]}
                  />
                ))}
              </ul>
            </>
          );
          if (tier === 'recommended') {
            return (
              <details key={tier} className="tips tips-records">
                <summary>
                  {TIER_TITLE[tier].title} ({rows.length})
                  <span className="caption muted"> {TIER_TITLE[tier].hint}</span>
                </summary>
                <div className="stack tips-body">{body}</div>
              </details>
            );
          }
          return (
            <div key={tier} className="stack">
              <div>
                <h3 className="strong">{TIER_TITLE[tier].title}</h3>
                <p className="caption muted">{TIER_TITLE[tier].hint}</p>
              </div>
              {body}
            </div>
          );
        })
      )}

      <div className="stack" aria-live="polite">
        <div className="cluster">
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void check()}
            disabled={checking}
          >
            <Icon icon={RefreshCw} size={16} />
            {checking ? 'Checking DNS' : 'Check my DNS now'}
          </button>
          <label className="caption muted recheck">
            <input
              type="checkbox"
              checked={auto}
              onChange={(event) => setAuto(event.target.checked)}
            />
            Re-check automatically every 30 seconds
          </label>
        </div>
        {note ? <p className="caption">{note}</p> : null}
        {domain.ownershipVerified && !domain.ready ? (
          <p className="caption muted">
            Domain verified. MX, SPF and DKIM still need to be live before mail flows.
          </p>
        ) : null}
        {domain.ready ? (
          <p className="notice notice-ok">
            <Icon icon={CheckCircle2} size={20} /> All required records are live. Mail can flow.
          </p>
        ) : null}
      </div>

      <ul className="ready-list" aria-label="Required records">
        {required.map((item) => (
          <li key={item.label} className={item.ok ? 'ready-ok' : 'ready-wait'}>
            <Icon icon={item.ok ? CheckCircle2 : Clock} size={16} />
            <span>
              <span className="strong">{item.label}</span>
              <span className="caption muted"> {item.ok ? 'Found' : item.missing}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="cluster">
        <button
          className="btn btn-primary"
          type="button"
          onClick={onContinue}
          disabled={!domain.ready}
        >
          Continue to create a mailbox
        </button>
        <button className="btn btn-text" type="button" onClick={onAddAnother}>
          Add another domain
        </button>
      </div>
      {!domain.ready ? (
        <p className="caption muted">
          Continue unlocks when all three are found. We re-check for you, or press Check my DNS now
          after you save the records.
        </p>
      ) : null}
    </section>
  );
}

function RecordRow({
  info,
  record,
  domain,
  state,
}: {
  info: RecordInfo;
  record: DnsRecord;
  domain: string;
  state: boolean | undefined;
}) {
  const isMx = record.type === 'MX';
  const mx = isMx ? splitMx(record.value) : null;
  const host = relativeHost(record.host, domain);
  return (
    <li className="record">
      <div className="record-head">
        <div className="stack-1">
          <p className="strong">{info.title}</p>
          <p className="caption muted">{info.why}</p>
        </div>
        <span
          className={`status-chip ${state === true ? 'status-chip-ok' : state === false ? 'status-chip-wait' : 'status-chip-idle'}`}
        >
          {state === true ? 'Found' : state === false ? 'Not found yet' : 'Optional'}
        </span>
      </div>
      <dl className="record-grid">
        <Cell label="Type" value={record.type} />
        <Cell label="Host / Name" value={host} full={record.host} copy />
        {mx ? <Cell label="Priority" value={mx.priority} /> : null}
        <Cell
          label={isMx ? 'Points to' : 'Value'}
          value={mx ? mx.target : record.value}
          copy
          mono
        />
      </dl>
    </li>
  );
}

function Cell({
  label,
  value,
  full,
  copy,
  mono,
}: {
  label: string;
  value: string;
  full?: string;
  copy?: boolean;
  mono?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  async function onCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* Clipboard blocked: the value is selectable text, so the person can copy by hand. */
    }
  }
  return (
    <div className="record-cell">
      <dt className="caption muted">{label}</dt>
      <dd className="cell-value">
        <span className={mono ? 'mono cell-text' : 'cell-text'}>{value}</span>
        {copy ? (
          <button
            className="icon-btn"
            type="button"
            onClick={onCopy}
            aria-label={`Copy ${label.toLowerCase()}`}
          >
            <Icon icon={copied ? Check : Copy} size={16} />
          </button>
        ) : null}
      </dd>
      {full && full !== value ? <p className="caption muted">Full name: {full}</p> : null}
    </div>
  );
}

function CreateMailbox({
  domains,
  preferred,
  emailLocal,
  counts,
  onCreated,
}: {
  domains: DomainState[];
  preferred: DomainState;
  emailLocal: string;
  counts: Status['mailboxes'];
  onCreated: () => Promise<void>;
}) {
  const usable = domains.filter((item) => item.ready);
  const [domainId, setDomainId] = useState((preferred.ready ? preferred : usable[0])?.id ?? '');
  const [local, setLocal] = useState(emailLocal.toLowerCase().replace(/[^a-z0-9._+-]/g, ''));
  const [code, setCode] = useState<ErrorCode | null>(null);
  const [localError, setLocalError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const chosen = usable.find((item) => item.id === domainId);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!/^[a-z0-9][a-z0-9._+-]{0,63}$/.test(local)) {
      setLocalError('Use letters, numbers, dots or dashes. Start with a letter or number.');
      return;
    }
    if (!chosen) {
      setCode('API-VAL-001');
      return;
    }
    setPending(true);
    setCode(null);
    try {
      await writeLive(
        '/mailboxes',
        { method: 'POST', body: JSON.stringify({ domainId, localPart: local, kind: 'user' }) },
        () => ({}),
      );
      await onCreated();
    } catch (error) {
      setCode(problemCode(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="onboard-card stack-6" aria-labelledby="mailbox-title">
      <div className="stack">
        <h1 className="setup-step-title" id="mailbox-title">
          Create your first mailbox
        </h1>
        <p className="muted measure">
          This is the address you will sign in to webmail with and send from.
        </p>
      </div>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <div className="address-row">
          <Field
            label="Mailbox name"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            value={local}
            error={localError}
            onChange={(event) => {
              setLocal(event.target.value.toLowerCase());
              setLocalError(undefined);
            }}
            required
          />
          <span className="address-at" aria-hidden="true">
            @
          </span>
          <label className="field">
            <span className="caption field-label">Domain</span>
            <select
              className="select"
              value={domainId}
              onChange={(event) => setDomainId(event.target.value)}
            >
              {usable.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.domainName}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="caption muted">
          {counts.quotaGb} GB of storage. {counts.count} of{' '}
          {counts.limit < 0 ? 'unlimited' : counts.limit} mailboxes used on your plan.
        </p>
        {code ? <ErrorNote code={code} /> : null}
        <div>
          <button className="btn btn-primary" type="submit" disabled={pending || !chosen}>
            {pending ? 'Creating mailbox' : 'Create mailbox'}
          </button>
        </div>
      </form>
    </section>
  );
}

function Done({ status, domain }: { status: Status; domain: DomainState | null }) {
  const left = status.mailboxes.limit < 0 ? null : status.mailboxes.limit - status.mailboxes.count;
  return (
    <section className="onboard-card stack-6">
      <p className="notice notice-ok">
        <Icon icon={CheckCircle2} size={20} /> Your domain{domain ? ` ${domain.domainName}` : ''}{' '}
        and mailbox are set up.
      </p>
      {domain && !domain.ready ? (
        <div className="stack">
          <p className="strong">One thing left: finish your DNS records</p>
          <p className="muted measure">
            Until MX, SPF and DKIM are live, you cannot receive or send mail from this domain.
          </p>
          <div>
            <Link className="btn btn-quiet" to={`/admin/domains/${domain.id}`}>
              Open the DNS checklist
            </Link>
          </div>
        </div>
      ) : null}
      <ul className="next-grid">
        <li>
          <Link className="next-card next-card-primary" to="/mail">
            <span className="next-icon">
              <Icon icon={Inbox} size={20} />
            </span>
            <span className="next-text">
              <span className="strong">Open your inbox</span>
              <span className="caption muted">Send and receive on your new address.</span>
            </span>
            <Icon icon={ArrowRight} size={16} />
          </Link>
        </li>
        <li>
          <Link className="next-card" to="/admin/users">
            <span className="next-icon">
              <Icon icon={Users} size={20} />
            </span>
            <span className="next-text">
              <span className="strong">Add teammates</span>
              <span className="caption muted">
                {left !== null ? `${left} free mailboxes left.` : 'Invite people to your domain.'}
              </span>
            </span>
            <Icon icon={ArrowRight} size={16} />
          </Link>
        </li>
      </ul>
      <Link className="auth-link caption" to="/docs">
        Set up Outlook or your phone
      </Link>
    </section>
  );
}
