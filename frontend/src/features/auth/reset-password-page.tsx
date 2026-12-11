import type { ErrorCode } from '@mrrokesh/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorNote, Field } from '../../components/ui/field';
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

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!token || password.length < 8) {
      setCode('API-VAL-001');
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
        <header className="stack">
          <h1 className="h1">Reset link missing</h1>
          <p className="measure">Open the link from your email, or request a new one.</p>
        </header>
        <Link className="btn btn-primary" to="/forgot-password">
          Request a new link
        </Link>
      </>
    );
  }
  return (
    <>
      <header className="stack">
        <h1 className="h1">Choose a new password</h1>
        <p className="measure">You will sign in again with it on every device.</p>
      </header>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {code ? <ErrorNote code={code} /> : null}
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? 'Saving' : 'Save password'}
        </button>
      </form>
    </>
  );
}
