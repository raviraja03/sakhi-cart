import { useState } from 'react';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import Button from '../../components/ui/Button.jsx';
import Checkbox from '../../components/ui/Checkbox.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Textarea from '../../components/ui/Textarea.jsx';
import { errorText } from '../auth/helpers.js';
import { PROFILE_FIELD_LABELS as L, SELLER_TYPE_LABELS } from './labels.js';
import { changesBetween } from './profileChanges.js';

/**
 * The application / profile form. `editableFields` is the list the server will accept for this stage; the rest are
 * shown read-only. The server enforces the same rule, this only avoids offering fields it would refuse.
 */
export default function ProfileForm({ profile, options, editableFields, onSave, saving, submitLabel = 'Save', note }) {
  const [values, setValues] = useState(() => ({
    ...profile,
    memberCount: profile.memberCount ?? '',
    legalName: profile.legalName ?? '', addressLine2: profile.addressLine2 ?? '', gstin: profile.gstin ?? '', shortBio: profile.shortBio ?? '',
    businessDescription: profile.businessDescription ?? '', story: profile.story ?? '',
  }));
  const [problem, setProblem] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [saved, setSaved] = useState(false);
  const can = (name) => editableFields.includes(name);
  const set = (name) => (e) => { setSaved(false); setValues((v) => ({ ...v, [name]: e.target.value })); };

  const text = (name, props = {}) => (
    <FormField label={L[name]} required={props.required} error={fieldErrors[name]} hint={props.hint} className={props.className}>
      {(f) => <Input value={values[name] ?? ''} onChange={set(name)} readOnly={!can(name)} disabled={!can(name)} {...props.input} {...f} />}
    </FormField>
  );
  const area = (name, rows, hint) => (
    <FormField label={L[name]} required error={fieldErrors[name]} hint={hint} className="sm:col-span-2">
      {(f) => <Textarea rows={rows} value={values[name] ?? ''} onChange={set(name)} readOnly={!can(name)} disabled={!can(name)} {...f} />}
    </FormField>
  );

  async function submit(event) {
    event.preventDefault();
    setProblem('');
    setFieldErrors({});
    const changes = changesBetween(profile, Object.fromEntries(Object.entries(values).filter(([k]) => can(k))));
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
    <form onSubmit={submit} aria-label="Application details" className="space-y-8" noValidate>
      <FormProblem>{problem}</FormProblem>
      {note && <p className="text-small text-brown-muted">{note}</p>}

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">About your group</legend>
        {text('displayName', { required: true, className: 'sm:col-span-2' })}
        <FormField label={L.sellerType} required error={fieldErrors.sellerType}>
          {(f) => (
            <Select value={values.sellerType} onChange={set('sellerType')} disabled={!can('sellerType')} {...f}>
              {options.sellerTypes.map((t) => <option key={t} value={t}>{SELLER_TYPE_LABELS[t] ?? t}</option>)}
            </Select>
          )}
        </FormField>
        {text('memberCount', { input: { type: 'number', min: 1, inputMode: 'numeric' }, hint: 'For SHGs and cooperatives' })}
        {text('legalName')}
        {text('gstin', { hint: 'Only if you are registered for GST' })}
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">Contact</legend>
        {text('contactPerson', { required: true, className: 'sm:col-span-2' })}
        {text('contactPhone', { required: true, input: { type: 'tel', inputMode: 'tel', autoComplete: 'tel' } })}
        {text('contactEmail', { required: true, input: { type: 'email', autoComplete: 'email' } })}
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">Where you work</legend>
        {text('addressLine1', { required: true, className: 'sm:col-span-2' })}
        {text('addressLine2', { className: 'sm:col-span-2' })}
        {text('city', { required: true })}
        {text('district', { required: true })}
        <FormField label={L.state} required error={fieldErrors.state}>
          {(f) => (
            <Select value={values.state ?? ''} onChange={set('state')} disabled={!can('state')} {...f}>
              <option value="">Choose a state</option>
              {options.states.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          )}
        </FormField>
        {text('pincode', { required: true, input: { inputMode: 'numeric', maxLength: 6 } })}
      </fieldset>

      <fieldset>
        <legend className="mb-1 text-h4">What you make or sell <span className="text-pink" aria-hidden="true">*</span></legend>
        <p className="mb-3 text-small text-brown-muted">Choose up to 8 categories.</p>
        {fieldErrors.categoryIds && <p role="alert" className="mb-2 text-caption font-medium text-pink-600">{fieldErrors.categoryIds}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {options.categories.map((c) => (
            <Checkbox key={c.id} label={c.name} checked={values.categoryIds.includes(c.id)} disabled={!can('categoryIds')} onChange={() => toggleCategory(c.id)} />
          ))}
        </div>
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <legend className="mb-3 text-h4">Your story</legend>
        {text('shortBio', { className: 'sm:col-span-2', hint: 'Up to 300 characters. Shown on your storefront.' })}
        {area('businessDescription', 5, 'What does your group or business do? At least 50 characters.')}
        {area('story', 6, 'Who are the artisans, what is the craft, and what does it mean to your community? At least 50 characters.')}
      </fieldset>

      {editableFields.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" loading={saving}>{submitLabel}</Button>
          {saved && <p role="status" className="text-small text-leaf-700">Saved.</p>}
        </div>
      )}
    </form>
  );
}
