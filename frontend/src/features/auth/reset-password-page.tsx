import type { ErrorCode } from '@mrrokesh/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorNote, PasswordField, PasswordStrength } from '../../components/ui/field';
import { writeLive } from '../../lib/api';
import { useDocumentTitle } from '../../lib/use-document-title';
import { problemCode } from './auth-api';

export function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const [params] = useSearchParams();
  const token = params.get('token');
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  const [tooShort, setTooShort] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    if (password.length < 8) {
      setTooShort(true);
      return;
    }
    setPending(true);
    setCode(null);
    try {
      await writeLive(
        '/auth/password/reset',
        { method: 'POST', body: JSON.stringify({ token, password }) },
        () => ({}),
      );
      navigate('/login?reset=1', { replace: true });
    } catch (error) {
      setCode(problemCode(error));
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <>
        <header className="auth-head">
          <h1 className="h3">This reset link is incomplete</h1>
          <p className="muted">Open the link from your email again, or ask for a new one.</p>
        </header>
        <Link className="btn btn-primary auth-submit" to="/forgot-password">
          Request a new link
        </Link>
      </>
    );
  }
  return (
    <>
      <header className="auth-head">
        <h1 className="h3">Choose a new password</h1>
        <p className="muted">You will use it to sign in on every device.</p>
      </header>
      <form className="stack-4" onSubmit={onSubmit} noValidate>
        <div className="stack-2">
          <PasswordField
            label="New password"
            autoComplete="new-password"
            autoFocus
            value={password}
            error={tooShort ? 'Use at least 8 characters.' : undefined}
            onChange={(event) => {
              setPassword(event.target.value);
              setTooShort(false);
            }}
            required
          />
          <PasswordStrength password={password} />
        </div>
        {code ? (
          <div className="auth-alert">
            <ErrorNote code={code} />
          </div>
        ) : null}
        <button
          className="btn btn-primary auth-submit"
          type="submit"
          disabled={pending}
          aria-busy={pending}
        >
          {pending ? 'Saving password' : 'Save new password'}
        </button>
      </form>
    </>
  );
}
