import { useState } from 'react';
import type { z } from 'zod';

/** Per-field messages from a zod schema: shown on submit, and when leaving a filled field. */
export function useFormErrors<T extends z.ZodTypeAny>(schema: T) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  function validate(values: unknown): z.infer<T> | null {
    const result = schema.safeParse(values);
    if (result.success) {
      setErrors({});
      return result.data as z.infer<T>;
    }
    const next: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = String(issue.path[0]);
      if (!next[key]) next[key] = issue.message;
    }
    setErrors(next);
    return null;
  }

  function validateField(name: string, values: unknown) {
    const result = schema.safeParse(values);
    const issue = result.success
      ? undefined
      : result.error.issues.find((item) => String(item.path[0]) === name);
    setErrors((current) => {
      const next = { ...current };
      if (issue) next[name] = issue.message;
      else delete next[name];
      return next;
    });
  }

  function clearField(name: string) {
    setErrors((current) => {
      if (!(name in current)) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  return { errors, validate, validateField, clearField };
}
