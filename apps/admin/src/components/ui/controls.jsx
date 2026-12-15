import { forwardRef, useId } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/format.js';

const BUTTON = {
  primary: 'bg-pink text-white hover:bg-pink-600',
  green: 'bg-leaf text-white hover:bg-leaf-600',
  secondary: 'border border-pink bg-white text-pink hover:bg-pink-50',
  neutral: 'border border-brown/25 bg-white text-brown hover:bg-brown-50',
  ghost: 'text-brown hover:bg-brown-50',
  danger: 'bg-pink-700 text-white hover:bg-pink-600',
  link: 'h-auto p-0 text-pink underline underline-offset-4 hover:text-pink-600',
};
const SIZE = { sm: 'min-h-8 px-3 text-small', md: 'min-h-10 px-4 text-body' };

export function Button({ as: As = 'button', variant = 'primary', size = 'md', loading, leftIcon: Icon, className, children, disabled, type, ...props }) {
  const isButton = As === 'button';
  return (
    <As
      className={cn('inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60', BUTTON[variant], variant !== 'link' && SIZE[size], className)}
      {...(isButton ? { type: type ?? 'button', disabled: disabled || loading } : {})}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : Icon && <Icon className="size-4" aria-hidden="true" />}
      {children}
    </As>
  );
}

const control = 'block w-full rounded-md border border-brown/25 bg-white px-3 text-body text-ink placeholder:text-brown-muted/70 hover:border-brown/45 focus:border-pink focus:outline-none focus:ring-2 focus:ring-pink/30 disabled:bg-brown-50 disabled:opacity-70 aria-[invalid=true]:border-pink-600';

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(control, 'min-h-10', className)} {...props} />;
});
export const Textarea = forwardRef(function Textarea({ className, rows = 4, ...props }, ref) {
  return <textarea ref={ref} rows={rows} className={cn(control, 'py-2', className)} {...props} />;
});
export const Select = forwardRef(function Select({ className, children, ...props }, ref) {
  return <select ref={ref} className={cn(control, 'min-h-10 pr-8', className)} {...props}>{children}</select>;
});

export const Checkbox = forwardRef(function Checkbox({ label, description, className, ...props }, ref) {
  const id = useId();
  return (
    <div className={cn('flex items-start gap-2', className)}>
      <input ref={ref} id={id} type="checkbox" className="mt-1 size-4 accent-pink" {...props} />
      <label htmlFor={id} className="text-small text-ink">{label}{description && <span className="block text-caption text-brown-muted">{description}</span>}</label>
    </div>
  );
});

/** Label, hint and error around a control. `children` gets the props to spread on the control. */
export function Field({ label, hint, error, required, className, children }) {
  const id = useId();
  const described = [hint && !error ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('space-y-1', className)}>
      <label htmlFor={id} className="block text-small font-medium text-brown">{label}{required && <span className="ml-0.5 text-pink" aria-hidden="true">*</span>}</label>
      {children({ id, required, 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}
      {hint && !error && <p id={`${id}-hint`} className="text-caption text-brown-muted">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="text-caption font-medium text-pink-600">{error}</p>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-brown-50 text-brown', green: 'bg-leaf-50 text-leaf', gold: 'bg-gold-50 text-brown', orange: 'bg-marigold-50 text-marigold-text',
  pink: 'bg-pink-50 text-pink-600', blue: 'bg-sky-50 text-sky-800',
};
export function Badge({ tone = 'neutral', children, className }) {
  return <span className={cn('inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-caption font-medium', TONES[tone] ?? TONES.neutral, className)}>{children}</span>;
}
