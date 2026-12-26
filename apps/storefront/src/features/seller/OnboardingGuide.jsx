import { hasMessage } from '../../i18n/translate.js';
import { useT } from '../../i18n/useT.js';

/**
 * The steps, in order. The application page highlights one by its position (0 = account ... 4 = selling), so keep five
 * and keep the order. The wording is in sellerJoin.guide.steps, in Hindi and English (Phase 7.2, D-02).
 */
const GUIDE_STEPS = ['account', 'application', 'documents', 'review', 'selling'];

/** The numbered "how this works" list, shown on the public page and inside the portal. */
export default function OnboardingGuide({ current = null, className }) {
  const t = useT();
  return (
    <ol className={className ?? 'space-y-4'}>
      {GUIDE_STEPS.map((id, i) => {
        const key = `sellerJoin.guide.steps.${id}`;
        return (
          <li key={id} className="flex gap-3" aria-current={current === i ? 'step' : undefined}>
            <span className={`grid size-8 shrink-0 place-items-center rounded-full text-small font-semibold text-white ${current === i ? 'bg-pink' : 'bg-leaf'}`} aria-hidden="true">{i + 1}</span>
            <div className="min-w-0">
              <h3 className="text-h4">{t(`${key}.title`)}</h3>
              <p className="mt-0.5 text-small text-brown-muted">{t(`${key}.text`)}</p>
              {hasMessage(`${key}.note`) && <p className="mt-1 text-caption text-brown-muted">{t(`${key}.note`)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
