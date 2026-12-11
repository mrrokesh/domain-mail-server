import type { ErrorCode } from '@mrrokesh/shared';
import { useQuery } from '@tanstack/react-query';
import { MailCheck } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorNote } from '../../components/ui/field';
import { Icon } from '../../components/ui/icon';
import { readLive, writeLive } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useDocumentTitle } from '../../lib/use-document-title';
import { problemCode } from './auth-api';

const COOLDOWN_SECONDS = 60;

function parseMe(input: unknown): { verified: boolean } | null {
  const user = (input as { user?: { emailVerified?: unknown } } | null)?.user;
  return user && typeof user.emailVerified === 'boolean' ? { verified: user.emailVerified } : null;
}

export function VerifyEmailPage() {
  useDocumentTitle('Verify your email');
  const [params] = useSearchParams();
  const token = params.get('token');
  return token ? <ConfirmLink token={token} /> : <CheckInbox />;
}

/** The person clicked the link in their email. */
function ConfirmLink({ token }: { token: string }) {
  const { user, markEmailVerified } = useSession();
  const navigate = useNavigate();
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const started = useRef(false);

  useEffect(() => {
    // StrictMode runs effects twice in dev. The link is safe to reuse, but there is no need to.
    if (started.current) return;
    started.current = true;
    writeLive('/auth/email/verify', { method: 'POST', body: JSON.stringify({ token }) }, (input) =>
      input && typeof input === 'object' ? input : null,
    )
      .then(() => {
        setState('done');
        markEmailVerified();
        if (user) window.setTimeout(() => navigate('/onboarding', { replace: true }), 1200);
      })
      .catch(() => setState('failed'));
  }, [token, markEmailVerified, navigate, user]);

  if (state === 'working') {
    return (
      <header className="stack" role="status" aria-live="polite">
        <h1 className="h3">Verifying your email</h1>
        <p className="muted">One moment.</p>
      </header>
    );
  }
  if (state === 'done') {
    return (
      <>
        <header className="auth-head">
          <span className="verify-icon verify-icon-ok" aria-hidden="true">
            <Icon icon={MailCheck} size={28} />
          </span>
          <h1 className="h3">Email verified</h1>
          <p className="muted">Thanks. Next you will connect your domain and create a mailbox.</p>
        </header>
        <Link
          className="btn btn-primary auth-submit"
          to={user ? '/onboarding' : '/login?next=%2Fonboarding'}
        >
          {user ? 'Continue setup' : 'Sign in to continue'}
        </Link>
      </>
    );
  }
  return (
    <>
      <header className="auth-head">
        <h1 className="h3">This link has expired</h1>
        <p className="muted">
          Verification links work for 24 hours and for one email address. Sign in and we will send a
          new one.
        </p>
      </header>
      <Link
        className="btn btn-primary auth-submit"
        to={user ? '/verify-email' : '/login?next=%2Fverify-email'}
      >
        {user ? 'Send a new link' : 'Sign in'}
      </Link>
    </>
  );
}

/** Signed in but not verified yet: tell them to check their inbox. */
function CheckInbox() {
  const { user, signOut, markEmailVerified } = useSession();
  const navigate = useNavigate();
  const [cooldown, setCooldown] = useState(COOLDOWN_SECONDS);
  const [sent, setSent] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [code, setCode] = useState<ErrorCode | null>(null);

  // They may click the link in another tab or on their phone. Notice it and move on.
  const me = useQuery({
    queryKey: ['verify-poll'],
    queryFn: () => readLive('/me', parseMe),
    refetchInterval: 5000,
    enabled: Boolean(user) && user?.emailVerified === false,
    retry: false,
  });
  useEffect(() => {
    if (me.data?.verified) {
      markEmailVerified();
      navigate('/onboarding', { replace: true });
    }
  }, [me.data, markEmailVerified, navigate]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const resend = useCallback(async () => {
    setSent('sending');
    setCode(null);
    try {
      await writeLive('/auth/email/resend', { method: 'POST' }, (input) =>
        input && typeof input === 'object' ? input : null,
      );
      setSent('sent');
      setCooldown(COOLDOWN_SECONDS);
    } catch (error) {
      setSent('failed');
      setCode(problemCode(error));
    }
  }, []);

  if (!user) return <Navigate to="/login?next=%2Fverify-email" replace />;
  if (user.emailVerified !== false) return <Navigate to="/onboarding" replace />;

  return (
    <>
      <header className="auth-head">
        <span className="verify-icon" aria-hidden="true">
          <Icon icon={MailCheck} size={28} />
        </span>
        <h1 className="h3">Check your inbox</h1>
        <p className="muted">
          We sent a verification link to <strong>{user.email}</strong>. Open it to confirm this is
          your address. It works for 24 hours.
        </p>
      </header>
      <div className="stack">
        <button
          className="btn btn-primary auth-submit"
          type="button"
          onClick={resend}
          disabled={cooldown > 0 || sent === 'sending'}
        >
          {sent === 'sending'
            ? 'Sending'
            : cooldown > 0
              ? `Resend email in ${cooldown}s`
              : 'Resend verification email'}
        </button>
        <p className="caption muted" role="status" aria-live="polite">
          {sent === 'sent'
            ? 'A new link is on its way. Check spam if you do not see it.'
            : 'Nothing there? Check your spam folder.'}
        </p>
        {code ? <ErrorNote code={code} /> : null}
      </div>
      <button className="auth-link auth-center" type="button" onClick={signOut}>
        Use a different account
      </button>
    </>
  );
}
