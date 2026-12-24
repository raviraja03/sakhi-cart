import { useId } from 'react';
import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

/**
 * Wraps a control with label, hint and error, and wires up the ARIA attributes.
 * Children is a render function receiving props to spread on the control:
 *
 *   <FormField label="Email" error={errors.email} required>
 *     {(field) => <Input type="email" {...field} />}
 *   </FormField>
 *
 * `error` may be a message key (the Zod schemas emit keys such as 'validation.mobile') or final text from the API;
 * keys are translated into the visitor's language here, so every form gets translated errors in one place.
 */
export default function FormField({ label, hint, error, required, className, children }) {
  const t = useT();
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-small font-medium text-brown">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-pink">
            *
          </span>
        )}
      </label>
      {children({ id, required, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {hint && !error && (
        <p id={hintId} className="text-caption text-brown-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-caption font-medium text-pink-600">
          {t.maybe(error)}
        </p>
      )}
    </div>
  );
}
