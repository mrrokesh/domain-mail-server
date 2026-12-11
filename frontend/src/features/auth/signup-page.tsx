import { PLAN_TIER_LABEL, type ErrorCode, type PlanTier } from '@mrrokesh/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { ErrorNote, Field, PasswordField, PasswordStrength } from '../../components/ui/field';
import { useSession } from '../../lib/session';
import { useDocumentTitle } from '../../lib/use-document-title';
import { isPlan, problemCode, requestSignUp } from './auth-api';
import { useFormErrors } from './use-form-errors';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(80),
  email: z.string().trim().email('Enter a valid email address, like name@company.com.'),
  organization: z.string().trim().min(2, 'Enter your company or team name.').max(80),
  password: z
    .string()
    .min(8, 'Use at least 8 characters.')
    .max(128, 'Use 128 characters or fewer.'),
});

export function SignupPage() {
  useDocumentTitle('Create your workspace');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('plan');
  const plan: PlanTier = isPlan(requested) ? requested : 'free';
  const { signIn } = useSession();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState<ErrorCode | null>(null);
  const [pending, setPending] = useState(false);
  const form = useFormErrors(schema);
  const values = { name, email, organization, password };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setCode(null);
    const parsed = form.validate(values);
    if (!parsed) return;
    setPending(true);
    try {
      const result = await requestSignUp({ ...parsed, plan });
      signIn(result.user, result.accessToken);
      navigate(result.user.emailVerified === false ? '/verify-email' : '/onboarding');
    } catch (error) {
      setCode(problemCode(error));
    } finally {
      setPending(false);
    }
  }

  const bind = (key: keyof typeof values, set: (value: string) => void) => ({
    value: values[key],
    error: form.errors[key],
    onChange: (event: { target: { value: string } }) => {
      set(event.target.value);
      form.clearField(key);
    },
    onBlur: () => values[key] && form.validateField(key, { ...values, password: 'xxxxxxxx' }),
  });

  return (
    <>
      <header className="auth-head">
        <h1 className="h3">Create your workspace</h1>
        <p className="muted">
          {plan === 'free'
            ? 'Free forever: 3 mailboxes with 5 GB each. No credit card.'
            : `You are starting on the ${PLAN_TIER_LABEL[plan]} plan.`}{' '}
          {plan !== 'free' ? (
            <Link className="auth-link" to="/pricing">
              Change plan
            </Link>
          ) : null}
        </p>
      </header>
      <form className="stack-4" onSubmit={onSubmit} noValidate>
        <Field
          label="Full name"
          autoComplete="name"
          autoFocus
          placeholder="Ada Iyer"
          required
          {...bind('name', setName)}
        />
        <Field
          label="Work email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@company.com"
          hint="We will send a link to confirm this address."
          required
          {...bind('email', setEmail)}
        />
        <Field
          label="Company or team name"
          autoComplete="organization"
          placeholder="Northwind Studio"
          required
          {...bind('organization', setOrganization)}
        />
        <div className="stack-2">
          <PasswordField
            label="Password"
            autoComplete="new-password"
            required
            {...bind('password', setPassword)}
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
          {pending ? 'Creating workspace' : 'Create workspace'}
        </button>
      </form>
      <p className="auth-switch">
        Already have an account? <Link to="/login">Sign in</Link>
      </p>
    </>
  );
}
