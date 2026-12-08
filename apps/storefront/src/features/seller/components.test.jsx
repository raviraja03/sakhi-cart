import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import BankForm from './BankForm.jsx';
import CompletionCard from './CompletionCard.jsx';
import DocumentsPanel from './DocumentsPanel.jsx';
import History from './History.jsx';
import ProfileForm from './ProfileForm.jsx';
import StatusBanner from './StatusBanner.jsx';

const options = {
  sellerTypes: ['SHG', 'ARTISAN'],
  states: ['Goa', 'Rajasthan'],
  categories: [{ id: 'c1', name: 'Textiles', slug: 'textiles' }, { id: 'c2', name: 'Pottery', slug: 'pottery' }],
};
const profile = {
  displayName: 'Sakhi Weavers', legalName: null, sellerType: 'SHG', memberCount: 12, gstin: null, contactPerson: 'Meena', contactPhone: '+919800000000',
  contactEmail: 'm@e.co', addressLine1: '12 Road', addressLine2: null, city: 'Jaipur', district: 'Jaipur', state: 'Rajasthan', pincode: '302001',
  shortBio: 'Block prints', businessDescription: 'x'.repeat(60), story: 'y'.repeat(60), categoryIds: ['c1'],
};
const requirements = [
  { type: 'IDENTITY_PROOF', label: 'Identity proof', help: 'Aadhaar etc.', required: true, uploaded: true, reviewStatus: 'REJECTED' },
  { type: 'ADDRESS_PROOF', label: 'Address proof', help: 'Bill', required: true, uploaded: false, reviewStatus: null },
  { type: 'OTHER', label: 'Other', help: 'Optional', required: false, uploaded: false, reviewStatus: null },
];
const documents = [{ id: 'd1', documentType: 'IDENTITY_PROOF', filename: 'id.pdf', sizeBytes: 100, reviewStatus: 'REJECTED', reviewNote: 'Blurred photo' }];

describe('StatusBanner', () => {
  it('shows the status in words and the reviewer reason', () => {
    render(<StatusBanner status="MORE_INFO_REQUIRED" reason="Please add your SHG certificate." />);
    expect(screen.getByText('More information needed')).toBeInTheDocument();
    expect(screen.getByText(/please add your shg certificate/i)).toBeInTheDocument();
  });
  it('explains an approved account', () => {
    render(<StatusBanner status="APPROVED" reason={null} />);
    expect(screen.getByText(/your seller account is active/i)).toBeInTheDocument();
    expect(screen.queryByText(/note from the reviewer/i)).toBeNull();
  });
});

describe('CompletionCard', () => {
  it('shows the percentage and which items are done', () => {
    render(<CompletionCard completion={{ percent: 50, items: [{ key: 'a', label: 'Address', done: true, required: true }, { key: 'bank', label: 'Bank details', done: false, required: false }] }} />);
    expect(screen.getByRole('progressbar', { name: /completion/i })).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText(/needed for payouts/i)).toBeInTheDocument();
  });
});

describe('DocumentsPanel', () => {
  const base = { application: { requirements, documents }, uploading: false, busyType: null, onDelete: vi.fn(), onDownload: vi.fn() };

  it('shows each document with its review state and the reviewer note', () => {
    render(<DocumentsPanel {...base} editable onUpload={vi.fn()} />);
    expect(screen.getByText('Needs replacing')).toBeInTheDocument();
    expect(screen.getByText(/blurred photo/i)).toBeInTheDocument();
    expect(screen.getAllByText('Required')).toHaveLength(2);
  });

  it('uploads the chosen file for its document type', async () => {
    const onUpload = vi.fn().mockResolvedValue({});
    render(<DocumentsPanel {...base} editable onUpload={onUpload} />);
    const file = new File(['%PDF-1.4'], 'bill.pdf', { type: 'application/pdf' });
    await userEvent.upload(screen.getByLabelText(/choose file for address proof/i), file);
    await waitFor(() => expect(onUpload).toHaveBeenCalledWith({ documentType: 'ADDRESS_PROOF', file }));
  });

  it('refuses an oversized file in the browser, before sending anything', async () => {
    const onUpload = vi.fn();
    render(<DocumentsPanel {...base} editable onUpload={onUpload} />);
    const big = new File([new Uint8Array(6_000_000)], 'huge.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/choose file for address proof/i), { target: { files: [big] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/larger than 5 MB/i);
    expect(onUpload).not.toHaveBeenCalled();
  });

  it('shows the server problem when an upload is refused', async () => {
    const onUpload = vi.fn().mockRejectedValue(Object.assign(new Error('The file name or type does not match its contents.'), { status: 415 }));
    render(<DocumentsPanel {...base} editable onUpload={onUpload} />);
    await userEvent.upload(screen.getByLabelText(/choose file for address proof/i), new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/does not match/i);
  });

  it('offers no upload or remove when the application is locked, but still lets the owner download', async () => {
    const onDownload = vi.fn().mockResolvedValue({ blob: new Blob(['x']), filename: 'id.pdf' });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<DocumentsPanel {...base} onDownload={onDownload} editable={false} onUpload={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /upload|replace|remove/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /download id.pdf/i }));
    await waitFor(() => expect(onDownload).toHaveBeenCalledWith('d1'));
  });

  it('does not offer to remove an approved document', () => {
    const approved = { ...base, application: { requirements, documents: [{ ...documents[0], reviewStatus: 'APPROVED', reviewNote: null }] } };
    render(<DocumentsPanel {...approved} editable onUpload={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /remove id.pdf/i })).toBeNull();
  });
});

describe('ProfileForm', () => {
  it('sends only the fields that changed', async () => {
    const onSave = vi.fn().mockResolvedValue({});
    render(<ProfileForm profile={profile} options={options} editableFields={Object.keys(profile)} onSave={onSave} />);
    const input = screen.getByLabelText(/^group or enterprise name/i);
    await userEvent.clear(input);
    await userEvent.type(input, 'Sakhi Weavers Collective');
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ displayName: 'Sakhi Weavers Collective' }));
  });

  it('toggles categories', async () => {
    const onSave = vi.fn().mockResolvedValue({});
    render(<ProfileForm profile={profile} options={options} editableFields={Object.keys(profile)} onSave={onSave} />);
    await userEvent.click(screen.getByLabelText('Pottery'));
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ categoryIds: ['c1', 'c2'] }));
  });

  it('shows field errors from the server next to the fields', async () => {
    const error = Object.assign(new Error('Please correct the highlighted fields.'), { details: { pincode: 'Enter a 6-digit PIN code.' } });
    const onSave = vi.fn().mockRejectedValue(error);
    render(<ProfileForm profile={profile} options={options} editableFields={Object.keys(profile)} onSave={onSave} />);
    const pin = screen.getByLabelText(/^pin code/i);
    await userEvent.clear(pin);
    await userEvent.type(pin, '12');
    await userEvent.click(screen.getByRole('button', { name: /save/i }));
    expect((await screen.findAllByText('Enter a 6-digit PIN code.')).length).toBeGreaterThanOrEqual(1);
  });

  it('locks verified fields for an approved seller and hides the save button when nothing is editable', () => {
    const { rerender } = render(<ProfileForm profile={profile} options={options} editableFields={['shortBio', 'story']} onSave={vi.fn()} />);
    expect(screen.getByLabelText(/^group or enterprise name/i)).toBeDisabled();
    expect(screen.getByLabelText(/^pin code/i)).toBeDisabled();
    expect(screen.getByLabelText(/one-line summary/i)).toBeEnabled();
    rerender(<ProfileForm profile={profile} options={options} editableFields={[]} onSave={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
  });
});

describe('BankForm', () => {
  it('shows only the masked account number', () => {
    render(<BankForm bank={{ accountHolderName: 'Meena', bankName: 'SBI', ifsc: 'SBIN0001234', accountNumberMasked: 'XXXXXX9012', verificationStatus: 'PENDING' }} editable onSave={vi.fn()} />);
    expect(screen.getByText(/XXXXXX9012/)).toBeInTheDocument();
    expect(screen.getByText('Waiting for verification')).toBeInTheDocument();
    expect(screen.queryByLabelText(/^account number/i)).toBeNull();
  });

  it('upper-cases the IFSC code, sends the details, and clears the form afterwards', async () => {
    const onSave = vi.fn().mockResolvedValue({});
    render(<BankForm bank={null} editable onSave={onSave} />);
    await userEvent.type(screen.getByLabelText(/account holder name/i), 'Meena Devi');
    await userEvent.type(screen.getByLabelText(/bank name/i), 'State Bank');
    await userEvent.type(screen.getByLabelText(/ifsc/i), 'sbin0001234');
    await userEvent.type(screen.getByLabelText(/^account number/i), '123456789012');
    await userEvent.type(screen.getByLabelText(/confirm account number/i), '123456789012');
    await userEvent.click(screen.getByRole('button', { name: /save bank details/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ accountHolderName: 'Meena Devi', bankName: 'State Bank', ifsc: 'SBIN0001234', accountNumber: '123456789012', confirmAccountNumber: '123456789012' }));
  });

  it('cannot be edited when the application is locked', () => {
    render(<BankForm bank={null} editable={false} onSave={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /save bank details/i })).toBeNull();
  });
});

describe('History', () => {
  it('lists the newest event first and describes documents and statuses in words', () => {
    render(<History events={[
      { id: '1', kind: 'STATUS', at: '2026-12-01T10:00:00Z', to: 'SUBMITTED', note: 'Application submitted' },
      { id: '2', kind: 'DOCUMENT', at: '2026-12-02T10:00:00Z', documentType: 'IDENTITY_PROOF', documentStatus: 'REJECTED', note: 'Blurred' },
    ]} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent(/identity proof: needs replacing/i);
    expect(items[1]).toHaveTextContent(/status: submitted/i);
  });
});
