import { useState } from 'react';
import { FormProblem } from '../../components/forms/FormParts.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Button from '../../components/ui/Button.jsx';
import FormField from '../../components/ui/FormField.jsx';
import Input from '../../components/ui/Input.jsx';
import { errorText } from '../auth/helpers.js';

const EMPTY = { accountHolderName: '', bankName: '', ifsc: '', accountNumber: '', confirmAccountNumber: '' };

/** Payout details. The full account number is never shown again after saving: only the masked form comes back. */
export default function BankForm({ bank, editable, onSave, saving }) {
  const [open, setOpen] = useState(!bank);
  const [values, setValues] = useState(EMPTY);
  const [problem, setProblem] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setProblem('');
    setFieldErrors({});
    try {
      await onSave({ ...values, ifsc: values.ifsc.trim().toUpperCase() });
      setValues(EMPTY);
      setOpen(false);
    } catch (error) {
      setProblem(errorText(error));
      if (error.details && typeof error.details === 'object') setFieldErrors(error.details);
    }
  }

  return (
    <div>
      {bank && (
        <div className="mb-4 rounded-md bg-brown-50 p-4 text-small">
          <p className="font-medium text-brown">{bank.bankName} <Badge size="sm" tone={bank.verificationStatus === 'VERIFIED' ? 'green' : 'gold'}>{bank.verificationStatus === 'VERIFIED' ? 'Verified' : 'Waiting for verification'}</Badge></p>
          <p className="text-brown-muted">{bank.accountHolderName} · {bank.accountNumberMasked} · IFSC {bank.ifsc}</p>
        </div>
      )}
      {!bank && <p className="mb-4 text-small text-brown-muted">Bank details are needed before we can pay you. You can add them now or later. If you add them, we also need a cancelled cheque or passbook page.</p>}
      {editable && !open && <Button variant="secondary" onClick={() => setOpen(true)}>Change bank details</Button>}
      {editable && open && (
        <form onSubmit={submit} aria-label="Bank details" className="grid gap-5 sm:grid-cols-2" noValidate>
          <div className="sm:col-span-2"><FormProblem>{problem}</FormProblem></div>
          <FormField label="Account holder name" required error={fieldErrors.accountHolderName}>{(f) => <Input autoComplete="off" value={values.accountHolderName} onChange={set('accountHolderName')} {...f} />}</FormField>
          <FormField label="Bank name" required error={fieldErrors.bankName}>{(f) => <Input autoComplete="off" value={values.bankName} onChange={set('bankName')} {...f} />}</FormField>
          <FormField label="IFSC code" required error={fieldErrors.ifsc} hint="11 characters, for example SBIN0001234">{(f) => <Input autoComplete="off" maxLength={11} value={values.ifsc} onChange={set('ifsc')} {...f} />}</FormField>
          <div />
          <FormField label="Account number" required error={fieldErrors.accountNumber}>{(f) => <Input inputMode="numeric" autoComplete="off" value={values.accountNumber} onChange={set('accountNumber')} {...f} />}</FormField>
          <FormField label="Confirm account number" required error={fieldErrors.confirmAccountNumber}>{(f) => <Input inputMode="numeric" autoComplete="off" value={values.confirmAccountNumber} onChange={set('confirmAccountNumber')} {...f} />}</FormField>
          <div className="flex gap-3 sm:col-span-2">
            <Button type="submit" loading={saving}>Save bank details</Button>
            {bank && <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>}
          </div>
        </form>
      )}
    </div>
  );
}
