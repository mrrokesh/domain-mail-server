import type { ErrorCode } from '@mrrokesh/shared';
import { ERROR_CODES, userHint } from '@mrrokesh/shared';
import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { Icon } from './icon';

interface ErrorProps {
  error?: string;
  code?: ErrorCode;
  /** Helper text under the input. Hidden while there is an error. */
  hint?: ReactNode;
}

export function ErrorNote({ code, detail }: { code: ErrorCode; detail?: string }) {
  const spec = ERROR_CODES[code];
  return (
    <p className="field-error" role="alert">
      {detail ?? (spec.message || spec.meaning)}
      {userHint(code) ? <span className="field-error-hint"> {userHint(code)}</span> : null}
      <span className="code"> Error code: {code}</span>
    </p>
  );
}

export function Field({
  label,
  error,
  code,
  hint,
  ...props
}: { label: string } & ErrorProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const described = error || code ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label className="caption field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        aria-invalid={Boolean(error || code)}
        aria-describedby={described}
        {...props}
      />
      {hint && !error && !code ? (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      ) : null}
      {code ? (
        <div id={`${id}-error`}>
          <ErrorNote code={code} detail={error} />
        </div>
      ) : error ? (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function TextArea({
  label,
  error,
  code,
  ...props
}: { label: string } & ErrorProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className="field">
      <label className="caption" htmlFor={id}>
        {label}
      </label>
      <textarea
        id={id}
        className="textarea"
        aria-invalid={Boolean(error || code)}
        aria-describedby={error || code ? `${id}-error` : undefined}
        {...props}
      />
      {code ? (
        <div id={`${id}-error`}>
          <ErrorNote code={code} detail={error} />
        </div>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  children,
  ...props
}: { label: string; children: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="field">
      <label className="caption" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="select" {...props}>
        {children}
      </select>
    </div>
  );
}

/** Password input with a show/hide toggle, so people can check what they typed. */
export function PasswordField({
  label,
  error,
  code,
  hint,
  action,
  ...props
}: {
  label: string;
  /** Sits on the label row, for example a "Forgot password?" link. */
  action?: ReactNode;
} & ErrorProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const described = error || code ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <div className="field-row">
        <label className="caption field-label" htmlFor={id}>
          {label}
        </label>
        {action}
      </div>
      <div className="input-wrap">
        <input
          id={id}
          className="input input-has-action"
          type={shown ? 'text' : 'password'}
          aria-invalid={Boolean(error || code)}
          aria-describedby={described}
          autoCapitalize="none"
          spellCheck={false}
          {...props}
        />
        <button
          type="button"
          className="input-action"
          onClick={() => setShown((value) => !value)}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
        >
          <Icon icon={shown ? EyeOff : Eye} size={18} />
        </button>
      </div>
      {hint && !error && !code ? (
        <div id={`${id}-hint`} className="field-hint">
          {hint}
        </div>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function passwordStrength(password: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!password) return { score: 0, label: '' };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (password.length < 8) return { score: 1, label: 'Too short' };
  let score = 1;
  if (password.length >= 12) score += 1;
  if (classes >= 3) score += 1;
  if (password.length >= 16 || (password.length >= 12 && classes === 4)) score += 1;
  const capped = Math.min(score, 4) as 1 | 2 | 3 | 4;
  return { score: capped, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][capped] ?? '' };
}

/** Four-segment meter. Colour is never the only signal: the label says it in words too. */
export function PasswordStrength({ password }: { password: string }) {
  const { score, label } = passwordStrength(password);
  return (
    <div className="strength" aria-live="polite">
      <div className={`strength-bar strength-${score}`} aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <p className="caption muted">
        {password
          ? `Password strength: ${label}`
          : 'Use 8 or more characters. A longer phrase is stronger.'}
      </p>
    </div>
  );
}
