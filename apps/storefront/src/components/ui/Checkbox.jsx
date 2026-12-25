import { useId } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../lib/cn.js';

/**
 * Checkbox (type="checkbox") or radio (type="radio") with an inline label.
 * `description` is announced as the control's DESCRIPTION (aria-describedby), not as part of its name,
 * so a screen reader reads "Cash on delivery, radio button", followed by the note.
 */
export default function Checkbox({ label, description, type = 'checkbox', className, id: idProp, 'aria-describedby': describedByProp, ...props }) {
  // A caller-supplied id must reach BOTH the input and the label's htmlFor, or the label stops working.
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const descId = description ? `${id}-description` : undefined;
  const describedBy = [describedByProp, descId].filter(Boolean).join(' ') || undefined;
  const isRadio = type === 'radio';
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <span className="relative mt-0.5 grid size-5 coarse:mt-3 shrink-0 place-items-center">
        <input
          id={id}
          type={type}
          aria-describedby={describedBy}
          className={cn(
            'peer size-5 cursor-pointer appearance-none border border-brown/40 bg-white transition-colors',
            'checked:border-pink checked:bg-pink disabled:cursor-not-allowed disabled:opacity-60',
            isRadio ? 'rounded-full' : 'rounded-sm',
          )}
          {...props}
        />
        {isRadio ? (
          <span className="pointer-events-none absolute size-2 rounded-full bg-white opacity-0 peer-checked:opacity-100" />
        ) : (
          <Check className="pointer-events-none absolute size-3.5 text-white opacity-0 peer-checked:opacity-100" strokeWidth={3} aria-hidden="true" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block cursor-pointer text-body leading-snug text-ink coarse:py-2.5">{label}</label>
        {description && <p id={descId} className="text-caption text-brown-muted">{description}</p>}
      </div>
    </div>
  );
}
