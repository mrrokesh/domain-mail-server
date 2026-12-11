import type { ErrorCode } from '@mrrokesh/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { ErrorNote, Field, PasswordField } from '../../components/ui/field';
import { useSession } from '../../lib/session';
import { safeNext, useDocumentTitle } from '../../lib/use-document-title';
import { problemCode, requestSignIn } from './auth-api';
import { useLoginBrand } from './use-brand';
import { useFormErrors } from './use-form-errors';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address, like name@company.com.'),
  password: z.string().min(1, 'Enter your password.').max(128),
});

export function LoginPage() {
  useDocumentTitle('Sign in');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { signIn } = useSession();
  const brand = useLoginBrand();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  const form = useFormErrors(schema);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setCode(null);
    const values = form.validate({ email, password });
    if (!values) return;
    setPending(true);
    try {
      const result = await requestSignIn(values);
      signIn(result.user, result.accessToken);
      navigate(safeNext(params.get('next')));
    } catch (error) {
      setCode(problemCode(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <header className="auth-head">
        <h1 className="h3">Welcome back</h1>
        <p className="muted">Sign in to your {brand.productName} workspace.</p>
      </header>
      {params.get('expired') === '1' ? (
        <p className="notice" role="status">
          You were signed out to keep your account safe. Sign in to pick up where you left off.
        </p>
      ) : null}
      {params.get('reset') === '1' ? (
        <p className="notice notice-ok" role="status">
          Your password was updated. Sign in with the new one.
        </p>
      ) : null}
      <form className="stack-4" onSubmit={onSubmit} noValidate>
        <Field
          label="Email address"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          placeholder="you@company.com"
          value={email}
          error={form.errors.email}
          onChange={(event) => {
            setEmail(event.target.value);
            form.clearField('email');
          }}
          onBlur={() => email && form.validateField('email', { email, password: 'x' })}
          required
        />
        <PasswordField
          label="Password"
          autoComplete="current-password"
          value={password}
          error={form.errors.password}
          onChange={(event) => {
            setPassword(event.target.value);
            form.clearField('password');
          }}
          action={
            <Link className="caption auth-link" to="/forgot-password">
              Forgot password?
            </Link>
          }
          required
        />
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
          {pending ? 'Signing in' : 'Sign in'}
        </button>
      </form>
      <p className="auth-switch">
        New to {brand.productName}? <Link to="/signup">Create a free workspace</Link>
      </p>
    </>
  );
}
