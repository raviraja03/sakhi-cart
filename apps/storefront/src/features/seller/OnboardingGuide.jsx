import { ONBOARDING_STEPS } from './labels.js';

/** The numbered "how this works" list, shown on the public page and inside the portal. */
export default function OnboardingGuide({ current = null, className }) {
  return (
    <ol className={className ?? 'space-y-4'}>
      {ONBOARDING_STEPS.map((s, i) => (
        <li key={s.title} className="flex gap-3" aria-current={current === i ? 'step' : undefined}>
          <span className={`grid size-8 shrink-0 place-items-center rounded-full text-small font-semibold text-white ${current === i ? 'bg-pink' : 'bg-leaf'}`} aria-hidden="true">{i + 1}</span>
          <div>
            <h3 className="text-h4">{s.title}</h3>
            <p className="mt-0.5 text-small text-brown-muted">{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
