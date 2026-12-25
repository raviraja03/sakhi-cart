import { cn } from '../../lib/cn.js';
import { useT } from '../../i18n/useT.js';

/** One radio group per variant, styled as chips. Native radios keep keyboard and screen-reader behaviour. */
export default function VariantPicker({ variants, selection, onChange, error, idPrefix = 'variant' }) {
  const t = useT();
  if (!variants?.length) return null;
  return (
    <div className="space-y-4">
      {variants.map((group) => (
        <fieldset key={group.name}>
          <legend className="mb-2 text-small font-medium text-brown">
            {group.name}
            {selection?.[group.name] && <span className="ml-1.5 font-normal text-brown-muted">: {selection[group.name]}</span>}
          </legend>
          <div className="flex flex-wrap gap-2">
            {group.values.map((value) => {
              const id = `${idPrefix}-${group.name}-${value}`.replace(/\s+/g, '-');
              return (
                <div key={value}>
                  <input
                    id={id}
                    type="radio"
                    name={`${idPrefix}-${group.name}`}
                    value={value}
                    checked={selection?.[group.name] === value}
                    onChange={() => onChange(group.name, value)}
                    className="peer sr-only"
                  />
                  <label
                    htmlFor={id}
                    className={cn(
                      'inline-flex min-h-10 cursor-pointer items-center rounded-md border border-brown/30 bg-white px-4 text-small text-brown transition-colors coarse:min-h-tap',
                      'hover:border-brown peer-checked:border-pink peer-checked:bg-pink-50 peer-checked:font-medium peer-checked:text-pink-600',
                      'peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pink',
                    )}
                  >
                    {value}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      {error && <p role="alert" className="text-caption font-medium text-pink-600">{t.maybe(error)}</p>}
    </div>
  );
}
