import type { ErrorCode } from '@mrrokesh/shared';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { ErrorNote, Field } from '../../components/ui/field';
import { Icon } from '../../components/ui/icon';
import { useDocumentTitle } from '../../lib/use-document-title';
import { problemCode, requestPasswordReset } from './auth-api';
import { useFormErrors } from './use-form-errors';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address, like name@company.com.'),
});

export function ForgotPage() {
  useDocumentTitle('Reset your password');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState<ErrorCode | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const form = useFormErrors(schema);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setCode(null);
    const values = form.validate({ email });
    if (!values) return;
    setPending(true);
    try {
      await requestPasswordReset(values.email);
      setSent(true);
    } catch (error) {
      setCode(problemCode(error));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <>
        <header className="auth-head">
          <span className="verify-icon" aria-hidden="true">
            <Icon icon={MailCheck} size={24} />
          </span>
          <h1 className="h3">Check your email</h1>
          <p className="muted" role="status">
            If <strong>{email.trim()}</strong> has an account, we sent a link to reset the password.
            It works for 30 minutes.
          </p>
        </header>
        <p className="caption muted">Nothing there? Check spam, or try again in a minute.</p>
        <Link className="btn btn-quiet auth-submit" to="/login">
          Back to sign in
        </Link>
      </>
    );
  }

  return (
    <>
      <header className="auth-head">
        <h1 className="h3">Forgot your password?</h1>
        <p className="muted">Enter your email and we will send you a link to choose a new one.</p>
      </header>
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
          {pending ? 'Sending link' : 'Send reset link'}
        </button>
      </form>
      <Link className="auth-back" to="/login">
        <Icon icon={ArrowLeft} size={16} /> Back to sign in
      </Link>
    </>
  );
}
