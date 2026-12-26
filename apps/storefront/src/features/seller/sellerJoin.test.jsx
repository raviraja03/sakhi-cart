import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SellerSignUp } from '../../pages/seller/SellerSignUpPage.jsx';
import { getT } from '../../i18n/useT.js';
import { useLangStore } from '../../i18n/langStore.js';
import { useSellerAuthStore } from '../auth/authStore.js';
import CompletionCard from './CompletionCard.jsx';
import ProfileForm from './ProfileForm.jsx';
import { joinError, nextLocation, signUpBody, signUpReady, usesMasterLocation } from './joinHelpers.js';

// Client feedback, Phase 6: simplified seller registration and profile completion.

const LOCATIONS = [
  { id: 'raj', slug: 'rajasthan', name: 'Rajasthan', districts: [{ id: 'jai', slug: 'jaipur', name: 'Jaipur', nameHi: 'जयपुर' }, { id: 'udr', slug: 'udaipur', name: 'Udaipur', nameHi: 'उदयपुर' }] },
  { id: 'guj', slug: 'gujarat', name: 'Gujarat', districts: [{ id: 'kut', slug: 'kutch', name: 'Kutch', nameHi: 'कच्छ' }] },
];
const original = { register: useSellerAuthStore.getState().register, verifyCode: useSellerAuthStore.getState().verifyCode };

afterEach(() => {
  act(() => useLangStore.setState({ lang: 'en' }));
  useSellerAuthStore.setState(original);
});

function renderSignUp() {
  const register = vi.fn().mockResolvedValue({ channel: 'SMS' });
  const verifyCode = vi.fn().mockResolvedValue({});
  useSellerAuthStore.setState({ register, verifyCode });
  render(
    <MemoryRouter initialEntries={['/seller/sign-up']}>
      <Routes>
        <Route path="/seller/sign-up" element={<SellerSignUp locations={LOCATIONS} />} />
        <Route path="/seller/application" element={<p>Application page</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return { register, verifyCode };
}

async function fillRequired(user) {
  await user.type(screen.getByLabelText(/^seller name/i), 'Kamla Devi');
  await user.type(screen.getByLabelText(/^mobile number/i), '9876543210');
  await user.selectOptions(screen.getByLabelText(/^state/i), 'raj');
  await user.selectOptions(screen.getByLabelText(/^district/i), 'udr');
}

describe('seller sign-up helpers', () => {
  it('needs only the four fields, and sends optional ones only when filled in', () => {
    const empty = { fullName: '', phone: '', regionId: '', districtId: '', displayName: '', sellerType: '', email: '', password: '' };
    const four = { ...empty, fullName: ' Kamla ', phone: '9876543210 ', regionId: 'raj', districtId: 'jai' };
    expect(signUpReady(empty)).toBe(false);
    expect(signUpReady({ ...four, districtId: '' })).toBe(false);
    expect(signUpReady(four)).toBe(true);
    expect(signUpBody(four)).toEqual({ fullName: 'Kamla', phone: '9876543210', regionId: 'raj', districtId: 'jai' });
    expect(signUpBody({ ...four, displayName: ' Kamla Prints ', sellerType: 'SHG', email: 'k@e.co', password: 'a long pass phrase' }))
      .toEqual({ fullName: 'Kamla', phone: '9876543210', regionId: 'raj', districtId: 'jai', displayName: 'Kamla Prints', sellerType: 'SHG', email: 'k@e.co', password: 'a long pass phrase' });
  });

  it('clears a district that is not in the newly chosen state', () => {
    expect(nextLocation(LOCATIONS, { regionId: 'raj', districtId: 'jai' }, { regionId: 'guj' })).toEqual({ regionId: 'guj', districtId: '' });
    expect(nextLocation(LOCATIONS, { regionId: 'raj', districtId: 'jai' }, { regionId: 'raj' })).toEqual({ regionId: 'raj', districtId: 'jai' });
    expect(nextLocation(LOCATIONS, { regionId: 'raj', districtId: 'jai' }, { districtId: 'udr' })).toEqual({ regionId: 'raj', districtId: 'udr' });
    expect(nextLocation(LOCATIONS, { regionId: 'raj', districtId: 'jai' }, { regionId: '' })).toEqual({ regionId: '', districtId: '' });
  });

  it('translates server errors by field and code', () => {
    const hi = getT('hi');
    const en = getT('en');
    expect(joinError(hi, { code: 'VALIDATION_ERROR', details: { districtId: 'This district is not in the state you chose.' } }).fields.districtId).toBe('चुने गए राज्य का ज़िला चुनें।');
    expect(joinError(en, { code: 'VALIDATION_ERROR', details: { phone: 'x' } }).problem).toMatch(/10-digit mobile number/);
    expect(joinError(hi, { code: 'RATE_LIMITED', message: 'Too many' }).problem).toMatch(/बहुत अधिक प्रयास/);
    expect(joinError(en, { code: 'UNPROCESSABLE', message: 'That code is invalid or has expired.' }).problem).toMatch(/code is not correct/);
    expect(joinError(en, { code: 'SOMETHING_NEW', message: 'Server says no.' }).problem).toBe('Server says no.');
  });
});

describe('seller sign-up form', () => {
  it('marks the four required fields, keeps the rest optional, and enables sending only when the four are filled', async () => {
    const user = userEvent.setup();
    renderSignUp();
    const required = screen.getByRole('group', { name: 'To start' });
    for (const name of [/^seller name/i, /^mobile number/i, /^state/i, /^district/i]) expect(within(required).getByLabelText(name)).toBeRequired();
    const optional = screen.getByRole('group', { name: /optional/i });
    for (const name of [/group or enterprise name/i, /^type/i, /^e-mail/i, /^password/i]) {
      const field = within(optional).getByLabelText(name);
      expect(field).not.toBeRequired();
    }
    expect(within(optional).getByText(/Group or enterprise name \(optional\)/)).toBeInTheDocument();
    const send = screen.getByRole('button', { name: 'Send verification code' });
    expect(send).toBeDisabled();
    await fillRequired(user);
    expect(send).toBeEnabled();
    expect(screen.getByText(/Registration is open for sellers in Rajasthan, Gujarat/)).toBeInTheDocument();
  });

  it('offers districts only for the chosen state and clears the district when the state changes', async () => {
    const user = userEvent.setup();
    renderSignUp();
    const district = screen.getByLabelText(/^district/i);
    expect(district).toBeDisabled();
    await user.selectOptions(screen.getByLabelText(/^state/i), 'raj');
    expect(within(district).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose your district', 'Jaipur', 'Udaipur']);
    await user.selectOptions(district, 'jai');
    await user.selectOptions(screen.getByLabelText(/^state/i), 'guj');
    expect(district).toHaveValue('');
    expect(within(district).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose your district', 'Kutch']);
  });

  it('registers with only the four fields, then verifies the mobile number and opens the application', async () => {
    const user = userEvent.setup();
    const { register, verifyCode } = renderSignUp();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Send verification code' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith({ fullName: 'Kamla Devi', phone: '9876543210', regionId: 'raj', districtId: 'udr' }));
    const code = await screen.findByLabelText(/6-digit code/i);
    await user.type(code, '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and continue' }));
    await waitFor(() => expect(verifyCode).toHaveBeenCalledWith('REGISTER', '9876543210', '123456'));
    expect(await screen.findByText('Application page')).toBeInTheDocument();
  });

  it('sends the optional details when given', async () => {
    const user = userEvent.setup();
    const { register } = renderSignUp();
    await fillRequired(user);
    await user.type(screen.getByLabelText(/group or enterprise name/i), 'Kamla Prints');
    await user.selectOptions(screen.getByLabelText(/^type/i), 'SHG');
    await user.type(screen.getByLabelText(/^e-mail/i), 'kamla@example.test');
    await user.click(screen.getByRole('button', { name: 'Send verification code' }));
    await waitFor(() => expect(register).toHaveBeenCalledWith({ fullName: 'Kamla Devi', phone: '9876543210', regionId: 'raj', districtId: 'udr', displayName: 'Kamla Prints', sellerType: 'SHG', email: 'kamla@example.test' }));
  });

  it('says on the code step that an e-mail given is only the contact e-mail, not a sign-in name (English and Hindi)', async () => {
    const user = userEvent.setup();
    renderSignUp();
    await fillRequired(user);
    await user.type(screen.getByLabelText(/^e-mail/i), 'kamla@example.test');
    await user.click(screen.getByRole('button', { name: 'Send verification code' }));
    const note = await screen.findByRole('note');
    expect(note).toHaveTextContent('We saved kamla@example.test as the contact e-mail for your application. It is not used to sign in');
    act(() => useLangStore.setState({ lang: 'hi' }));
    expect(screen.getByRole('note')).toHaveTextContent('हमने kamla@example.test को आपके आवेदन के संपर्क ई-मेल के रूप में सेव किया है');
  });

  it('shows no e-mail note when no e-mail was given', async () => {
    const user = userEvent.setup();
    renderSignUp();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Send verification code' }));
    await screen.findByLabelText(/6-digit code/i);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('shows server field errors next to the fields, translated', async () => {
    const user = userEvent.setup();
    const { register } = renderSignUp();
    register.mockRejectedValue(Object.assign(new Error('Please correct the highlighted fields.'), { code: 'VALIDATION_ERROR', details: { phone: 'Enter a valid mobile number.' } }));
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect((await screen.findAllByText('Enter a valid 10-digit mobile number, e.g. 9876543210.')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText(/^mobile number/i)).toHaveAttribute('aria-invalid', 'true');
  });

  it('is in Hindi, with Hindi district names, when the visitor reads Hindi', async () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    const user = userEvent.setup();
    renderSignUp();
    expect(screen.getByRole('form', { name: 'विक्रेता आवेदन शुरू करें' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^विक्रेता का नाम/)).toBeRequired();
    expect(screen.getByText(/समूह या उद्यम का नाम \(वैकल्पिक\)/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText(/^राज्य/), 'raj');
    expect(within(screen.getByLabelText(/^ज़िला/)).getAllByRole('option').map((o) => o.textContent)).toEqual(['अपना ज़िला चुनें', 'जयपुर', 'उदयपुर']);
    expect(screen.getByRole('button', { name: 'पुष्टि कोड भेजें' })).toBeDisabled();
  });
});

describe('profile completion', () => {
  const options = { sellerTypes: ['SHG', 'ARTISAN'], states: ['Goa', 'Rajasthan'], categories: [{ id: 'c1', name: 'Textiles', slug: 'textiles' }], locations: LOCATIONS };
  const fresh = {
    displayName: 'Kamla Devi', legalName: null, sellerType: null, memberCount: null, gstin: null, contactPerson: 'Kamla Devi', contactPhone: '+919876543210',
    contactEmail: null, addressLine1: null, addressLine2: null, city: null, district: 'Jaipur', state: 'Rajasthan', regionId: 'raj', districtId: 'jai', pincode: null,
    shortBio: null, businessDescription: null, story: null, categoryIds: [],
  };
  const editable = [...Object.keys(fresh)];

  it('uses the master state and district when the master covers the seller, typed fields otherwise', () => {
    expect(usesMasterLocation(fresh, LOCATIONS)).toBe(true);
    expect(usesMasterLocation({ ...fresh, regionId: null, districtId: null, state: 'Kerala', district: 'Wayanad' }, LOCATIONS)).toBe(false);
    expect(usesMasterLocation({ ...fresh, districtId: null, state: null }, LOCATIONS)).toBe(true);
    expect(usesMasterLocation(fresh, [])).toBe(false);
  });

  it('starts from what sign-up saved, asks for the type, and saves one change at a time', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({});
    render(<ProfileForm profile={fresh} options={options} editableFields={editable} onSave={onSave} />);
    expect(screen.getByLabelText(/^state/i)).toHaveValue('raj');
    expect(screen.getByLabelText(/^district/i)).toHaveValue('jai');
    const type = screen.getByLabelText(/^type/i);
    expect(type).toHaveValue('');
    expect(screen.getByLabelText(/^address line 2/i)).not.toBeRequired();
    expect(screen.getByLabelText(/^pin code/i)).toBeRequired();
    await user.selectOptions(type, 'ARTISAN');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ sellerType: 'ARTISAN' }));
  });

  it('sends a new district with its state, as ids, and never the typed text', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({});
    render(<ProfileForm profile={fresh} options={options} editableFields={editable} onSave={onSave} />);
    await user.selectOptions(screen.getByLabelText(/^district/i), 'udr');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ regionId: 'raj', districtId: 'udr' }));
  });

  it('keeps the typed district for a seller in a state the master does not cover', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue({});
    const kerala = { ...fresh, regionId: null, districtId: null, state: 'Goa', district: 'North Goa' };
    render(<ProfileForm profile={kerala} options={options} editableFields={editable} onSave={onSave} />);
    const district = screen.getByLabelText(/^district/i);
    expect(district.tagName).toBe('INPUT');
    await user.clear(district);
    await user.type(district, 'South Goa');
    await user.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ district: 'South Goa' }));
  });

  describe('a typed district that is not in the district master', () => {
    const typed = { ...fresh, regionId: null, districtId: null, state: 'Rajasthan', district: 'Jaipur Rural' };
    const renderTyped = (onSave) => render(<MemoryRouter><ProfileForm profile={typed} options={options} editableFields={editable} onSave={onSave} /></MemoryRouter>);

    it('keeps the typed text, says it is not linked, and offers the list or help', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue({});
      renderTyped(onSave);
      const note = screen.getByTestId('unlinked-district');
      expect(note).toHaveTextContent('Your district is saved as “Jaipur Rural”. It is not linked to our district list yet');
      expect(within(note).getByRole('link', { name: 'contact us' })).toHaveAttribute('href', '/contact');
      expect(screen.getByLabelText(/^state/i)).toHaveValue('raj');
      expect(screen.getByLabelText(/^district/i)).toHaveValue('');
      await user.selectOptions(screen.getByLabelText(/^type/i), 'SHG');
      await user.click(screen.getByRole('button', { name: 'Save details' }));
      await waitFor(() => expect(onSave).toHaveBeenCalledWith({ sellerType: 'SHG' }), 'the location is not touched');
    });

    it('links the district only when the seller chooses one from the list', async () => {
      const user = userEvent.setup();
      const onSave = vi.fn().mockResolvedValue({});
      renderTyped(onSave);
      await user.selectOptions(screen.getByLabelText(/^district/i), 'jai');
      expect(screen.queryByTestId('unlinked-district')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Save details' }));
      await waitFor(() => expect(onSave).toHaveBeenCalledWith({ regionId: 'raj', districtId: 'jai' }));
    });

    it('is in Hindi when the visitor reads Hindi', () => {
      act(() => useLangStore.setState({ lang: 'hi' }));
      renderTyped(vi.fn());
      const note = screen.getByTestId('unlinked-district');
      expect(note).toHaveTextContent('आपका ज़िला “Jaipur Rural” के रूप में सेव है');
      expect(within(note).getByRole('link', { name: 'हमसे संपर्क करें' })).toBeInTheDocument();
    });
  });

  it('is in Hindi when the visitor reads Hindi', () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    render(<ProfileForm profile={fresh} options={options} editableFields={editable} onSave={vi.fn()} />);
    expect(screen.getByRole('form', { name: 'आवेदन का विवरण' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^पिन कोड/)).toBeRequired();
    expect(screen.getByRole('button', { name: 'विवरण सहेजें' })).toBeInTheDocument();
  });

  it('shows the completion checklist in the visitor language', () => {
    const completion = { percent: 13, items: [{ key: 'details', label: 'Group or enterprise name and type', done: false, required: true }, { key: 'bank', label: 'Bank details for payouts', done: true, required: false }] };
    act(() => useLangStore.setState({ lang: 'hi' }));
    render(<CompletionCard completion={completion} />);
    expect(screen.getByRole('heading', { name: 'प्रोफ़ाइल की प्रगति' })).toBeInTheDocument();
    expect(screen.getByText('समूह या उद्यम का नाम और प्रकार')).toBeInTheDocument();
    expect(screen.getByText(/भुगतान पाने के लिए ज़रूरी/)).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'प्रोफ़ाइल की प्रगति' })).toHaveAttribute('aria-valuenow', '13');
  });
});
