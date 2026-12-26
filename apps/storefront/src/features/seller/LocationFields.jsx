import FormField from '../../components/ui/FormField.jsx';
import Select from '../../components/ui/Select.jsx';
import { useLanguage, useT } from '../../i18n/useT.js';
import { districtName } from '../../lib/districtText.js';
import { nextLocation } from './joinHelpers.js';

/**
 * State and district from the masters (client feedback, Phase 6; districts from Phase 4). The district list follows the
 * chosen state; changing the state clears a district that is not in it. Values are ids, as the API expects; the server
 * checks again that the district belongs to the state. `locations` is options.locations from /seller-onboarding/options.
 */
export default function LocationFields({ locations, value, onChange, errors = {}, required = true, disabled = false, className = 'grid gap-5 sm:grid-cols-2' }) {
  const t = useT();
  const { lang } = useLanguage();
  const state = locations.find((s) => s.id === value.regionId);
  const set = (key) => (event) => onChange(nextLocation(locations, value, { [key]: event.target.value }));
  return (
    <div className={className}>
      <FormField label={t('sellerJoin.signUp.state')} required={required} error={errors.regionId}>
        {(f) => (
          <Select value={value.regionId} onChange={set('regionId')} disabled={disabled} autoComplete="address-level1" {...f}>
            <option value="">{t('sellerJoin.signUp.chooseState')}</option>
            {locations.map((s) => <option key={s.id} value={s.id}>{t.taxonomy('region', s.slug, s.name)}</option>)}
          </Select>
        )}
      </FormField>
      <FormField label={t('sellerJoin.signUp.district')} required={required} error={errors.districtId}>
        {(f) => (
          <Select value={value.districtId} onChange={set('districtId')} disabled={disabled || !state} {...f}>
            <option value="">{t(state ? 'sellerJoin.signUp.chooseDistrict' : 'sellerJoin.signUp.chooseStateFirst')}</option>
            {state?.districts.map((d) => <option key={d.id} value={d.id} lang={lang}>{districtName(d, lang)}</option>)}
          </Select>
        )}
      </FormField>
    </div>
  );
}
