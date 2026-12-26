import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { useT } from '../../i18n/useT.js';
import { errorText } from '../auth/helpers.js';
import LocationFields from './LocationFields.jsx';
import { unlinkedDistrict, usesMasterLocation } from './joinHelpers.js';
import { changesBetween } from './profileChanges.js';

/** Fields needed before the application can be submitted (marked *); the others are optional. Same as the server checklist. */
const NEEDED = new Set(['displayName', 'sellerType', 'contactPerson', 'contactPhone', 'contactEmail', 'addressLine1', 'city', 'district', 'state', 'pincode', 'businessDescription', 'story']);

/**
 * The application / profile form. `editableFields` is the list the server will accept for this stage; the rest are
 * shown read-only. The server enforces the same rule, this only avoids offering fields it would refuse. Every save
 * sends only what changed, so a seller can fill it in a bit at a time (Phase 6: profile completion after sign-up).
 */
export default function ProfileForm({ profile, options, editableFields, onSave, saving, submitLabel, note }) {
  const t = useT();
  const locations = options.locations ?? [];
  const master = usesMasterLocation(profile, locations);
  const typedOnly = master ? unlinkedDistrict(profile) : null;
  // Pre-select the state the seller already has, so only the district needs choosing; nothing is saved until both are set.
  const knownRegion = profile.regionId ?? locations.find((s) => s.name === profile.state)?.id ?? '';
  const [values, setValues] = useState(() => ({
    ...profile,
    sellerType: profile.sellerType ?? '',
    memberCount: profile.memberCount ?? '',
    legalName: profile.legalName ?? '', addressLine2: profile.addressLine2 ?? '', gstin: profile.gstin ?? '', shortBio: profile.shortBio ?? '',
    businessDescription: profile.businessDescription ?? '', story: profile.story ?? '',
    regionId: knownRegion, districtId: profile.districtId ?? '',
  }));
  const [problem, setProblem] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saved, setSaved] = useState(false);
  const can = (name) => editableFields.includes(name);
  const set = (name) => (e) => { setSaved(false); setValues((v) => ({ ...v, [name]: e.target.value })); };
  const label = (name) => t(`sellerJoin.profile.fields.${name}`);
  const hint = (name) => t(`sellerJoin.profile.hints.${name}`);

  const text = (name, props = {}) => (
    <FormField label={label(name)} required={NEEDED.has(name)} error={fieldErrors[name]} hint={props.hint} className={props.className}>
      {(f) => <Input value={values[name] ?? ''} onChange={set(name)} readOnly={!can(name)} disabled={!can(name)} {...props.input} {...f} />}
    </FormField>
  );
  const area = (name, rows) => (
    <FormField label={label(name)} required={NEEDED.has(name)} error={fieldErrors[name]} hint={hint(name)} className="sm:col-span-2">
      {(f) => <Textarea rows={rows} value={values[name] ?? ''} onChange={set(name)} readOnly={!can(name)} disabled={!can(name)} {...f} />}
    </FormField>
  );

  /** What to send: only changed, editable fields; the state and district go as master ids (together) or as text. */
  function pendingChanges() {
    const editable = Object.fromEntries(Object.entries(values).filter(([k]) => can(k)));
    const changes = changesBetween(profile, editable);
    delete changes.regionId;
    delete changes.districtId;
    if (master) {
      delete changes.state;
      delete changes.district;
      const moved = values.regionId !== (profile.regionId ?? '') || values.districtId !== (profile.districtId ?? '');
      if (moved && can('districtId') && values.regionId && values.districtId) Object.assign(changes, { regionId: values.regionId, districtId: values.districtId });
    }
    if (changes.sellerType === '') delete changes.sellerType; // the type cannot be cleared, only chosen
    return changes;
  }

  async function submit(event) {
    event.preventDefault();
    setProblem('');
    setFieldErrors({});
    const changes = pendingChanges();
    if (!Object.keys(changes).length) return setSaved(true);
    try {
      await onSave(changes);
      setSaved(true);
    } catch (error) {
      setProblem(errorText(error));
      if (error.details && typeof error.details === 'object') setFieldErrors(error.details);
    }
  }

  const toggleCategory = (id) => {
    setSaved(false);
    setValues((v) => ({ ...v, categoryIds: v.categoryIds.includes(id) ? v.categoryIds.filter((c) => c !== id) : [...v.categoryIds, id] }));
  };

  return (
    <form onSubmit={submit} aria-label={t('sellerJoin.profile.formLabel')} className="space-y-8" noValidate>
      <FormProblem>{problem}</FormProblem>
      {note && <p className="text-small text-brown-muted">{note}</p>}
      {editableFields.length > 0 && <p className="text-small text-brown-muted">{t('sellerJoin.profile.requiredNote')}</p>}

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">{t('sellerJoin.profile.about')}</legend>
        {text('displayName', { className: 'sm:col-span-2' })}
        <FormField label={label('sellerType')} required error={fieldErrors.sellerType}>
          {(f) => (
            <Select value={values.sellerType} onChange={set('sellerType')} disabled={!can('sellerType')} {...f}>
              {!profile.sellerType && <option value="">{t('sellerJoin.signUp.chooseType')}</option>}
              {options.sellerTypes.map((type) => <option key={type} value={type}>{t(`sellerJoin.sellerTypes.${type}`)}</option>)}
            </Select>
          )}
        </FormField>
        {text('memberCount', { input: { type: 'number', min: 1, inputMode: 'numeric' }, hint: hint('memberCount') })}
        {text('legalName')}
        {text('gstin', { hint: hint('gstin') })}
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">{t('sellerJoin.profile.contact')}</legend>
        {text('contactPerson', { className: 'sm:col-span-2' })}
        {text('contactPhone', { input: { type: 'tel', inputMode: 'tel', autoComplete: 'tel' } })}
        {text('contactEmail', { input: { type: 'email', autoComplete: 'email' } })}
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">{t('sellerJoin.profile.where')}</legend>
        {text('addressLine1', { className: 'sm:col-span-2' })}
        {text('addressLine2', { className: 'sm:col-span-2' })}
        {text('city')}
        {text('pincode', { input: { inputMode: 'numeric', maxLength: 6 } })}
        {master ? (
          <>
            <LocationFields
              className="contents"
              locations={locations}
              value={{ regionId: values.regionId, districtId: values.districtId }}
              onChange={(next) => { setSaved(false); setValues((v) => ({ ...v, ...next })); }}
              errors={fieldErrors}
              disabled={!can('districtId')}
            />
            {typedOnly && !values.districtId && (
              <div role="note" data-testid="unlinked-district" className="space-y-1 rounded-md bg-gold-50 p-3 text-small text-brown sm:col-span-2">
                <p>{t('sellerJoin.profile.unlinkedDistrict', { district: typedOnly })}</p>
                <p>{t.rich('sellerJoin.profile.unlinkedDistrictHelp', { link: (s) => <Link to="/contact" className="font-semibold text-pink underline">{s}</Link> })}</p>
              </div>
            )}
          </>
        ) : (
          <>
            {text('district')}
            <FormField label={label('state')} required error={fieldErrors.state}>
              {(f) => (
                <Select value={values.state ?? ''} onChange={set('state')} disabled={!can('state')} {...f}>
                  <option value="">{t('sellerJoin.signUp.chooseState')}</option>
                  {options.states.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              )}
            </FormField>
            {locations.length > 0 && <p className="text-caption text-brown-muted sm:col-span-2">{t('sellerJoin.profile.typedDistrict')}</p>}
          </>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-h4">{t('sellerJoin.profile.what')} <span className="text-pink" aria-hidden="true">*</span></legend>
        <p className="mb-3 text-small text-brown-muted">{t('sellerJoin.profile.whatHint')}</p>
        {fieldErrors.categoryIds && <p role="alert" className="mb-2 text-caption font-medium text-pink-600">{fieldErrors.categoryIds}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {options.categories.map((c) => (
            <Checkbox key={c.id} label={t.taxonomy('category', c.slug, c.name)} checked={values.categoryIds.includes(c.id)} disabled={!can('categoryIds')} onChange={() => toggleCategory(c.id)} />
          ))}
        </div>
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">{t('sellerJoin.profile.story')}</legend>
        {text('shortBio', { className: 'sm:col-span-2', hint: hint('shortBio') })}
        {area('businessDescription', 5)}
        {area('story', 6)}
      </fieldset>

      {editableFields.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" loading={saving}>{submitLabel ?? t('sellerJoin.profile.save')}</Button>
          {saved && <p role="status" className="text-small text-leaf-700">{t('sellerJoin.profile.saved')}</p>}
        </div>
      )}
    </form>
  );
}
