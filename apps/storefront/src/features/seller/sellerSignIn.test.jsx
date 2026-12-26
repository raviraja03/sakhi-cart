import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NoResults from '../../components/catalog/NoResults.jsx';
import { getT } from '../../i18n/useT.js';
import { useLangStore } from '../../i18n/langStore.js';
import { SellerSignIn } from '../../pages/seller/SellerSignInPage.jsx';
import { useSellerAuthStore } from '../auth/authStore.js';
import { signInError } from './joinHelpers.js';
import OnboardingGuide from './OnboardingGuide.jsx';

// Client feedback, Phase 7.2 (Batch A): the onboarding guide (D-02), seller sign-in in Hindi and English (D-06) and
// 44px touch targets (D-07).

const original = { ...useSellerAuthStore.getState() };

afterEach(() => {
  act(() => useLangStore.setState({ lang: 'en' }));
  useSellerAuthStore.setState(original, true);
});

describe('onboarding guide', () => {
  it('lists the five steps with the four required sign-up fields, the code step and what is optional (English)', () => {
    render(<OnboardingGuide />);
    const steps = screen.getAllByRole('listitem');
    expect(steps).toHaveLength(5);
    expect(steps.map((li) => within(li).getByRole('heading').textContent)).toEqual(['Create your account', 'Complete your application', 'Upload documents', 'We review it', 'Start selling']);
    const first = steps[0];
    expect(first).toHaveTextContent('Required: seller name, mobile number, state and district.');
    expect(first).toHaveTextContent(/6-digit code to your mobile/);
    expect(first).toHaveTextContent('Optional: group name, type, e-mail and a password.');
    expect(first).toHaveTextContent(/contact e-mail\. It is not used to sign in: you sign in with your mobile number/);
    // The pre-Phase 6 wording is gone.
    expect(screen.queryByText(/mobile number or e-mail/i)).toBeNull();
  });

  it('is in Hindi when the visitor reads Hindi', () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    render(<OnboardingGuide />);
    const steps = screen.getAllByRole('listitem');
    expect(within(steps[0]).getByRole('heading', { name: 'अपना खाता बनाएँ' })).toBeInTheDocument();
    expect(steps[0]).toHaveTextContent('ज़रूरी: विक्रेता का नाम, मोबाइल नंबर, राज्य और ज़िला।');
    expect(steps[0]).toHaveTextContent(/वैकल्पिक: समूह का नाम, प्रकार, ई-मेल और पासवर्ड।/);
    expect(steps[0]).toHaveTextContent(/संपर्क ई-मेल .* इससे साइन इन नहीं होता/);
    expect(within(steps[4]).getByRole('heading', { name: 'बेचना शुरू करें' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Create your account|Start selling/);
  });

  it('marks the current step on the application page', () => {
    render(<OnboardingGuide current={1} />);
    const steps = screen.getAllByRole('listitem');
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(steps.filter((li) => li.hasAttribute('aria-current'))).toHaveLength(1);
  });
});

describe('seller sign-in errors', () => {
  const en = getT('en');
  const hi = getT('hi');

  it('translates every code the sign-in endpoints return', () => {
    for (const code of ['INVALID_CREDENTIALS', 'ACCOUNT_NOT_VERIFIED', 'ACCOUNT_SUSPENDED', 'SELLER_CLOSED', 'TOO_MANY_ATTEMPTS', 'RATE_LIMITED', 'UNPROCESSABLE', 'NETWORK_ERROR']) {
      const english = signInError(en, { code, message: 'server text' });
      const hindi = signInError(hi, { code, message: 'server text' });
      expect(english).not.toBe('server text');
      expect(hindi).toMatch(/[\u0900-\u097F]/);
      expect(hindi).not.toBe(english);
    }
    expect(signInError(hi, { code: 'INVALID_CREDENTIALS' })).toBe('आपके दिए गए विवरण सही नहीं हैं।');
  });

  it('translates field problems, and never shows English server text for something unknown', () => {
    expect(signInError(hi, { code: 'VALIDATION_ERROR', details: { identifier: 'Enter a valid e-mail or mobile number.' } })).toBe('अपना 10 अंकों का मोबाइल नंबर, या अपने खाते का ई-मेल पता लिखें।');
    expect(signInError(en, { code: 'VALIDATION_ERROR', details: { code: 'x' } })).toBe('Enter the 6-digit code.');
    expect(signInError(hi, { code: 'SOMETHING_NEW', message: 'Server says no.' })).toBe('कुछ गड़बड़ हो गई। कृपया फिर कोशिश करें।');
    expect(signInError(en, undefined)).toBe('Something went wrong. Please try again.');
  });
});

function renderSignIn(store = {}) {
  const signIn = vi.fn().mockRejectedValue(Object.assign(new Error('The details you entered are not correct.'), { code: 'INVALID_CREDENTIALS' }));
  const requestCode = vi.fn().mockResolvedValue({});
  const verifyCode = vi.fn().mockRejectedValue(Object.assign(new Error('That code is invalid or has expired.'), { code: 'UNPROCESSABLE' }));
  useSellerAuthStore.setState({ status: 'anonymous', restore: vi.fn(), signIn, requestCode, verifyCode, ...store });
  render(
    <MemoryRouter initialEntries={['/seller/sign-in']}>
      <Routes>
        <Route path="/seller/sign-in" element={<SellerSignIn />} />
        <Route path="/seller" element={<p>Seller portal</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return { signIn, requestCode, verifyCode };
}

describe('seller sign-in form', () => {
  it('signs in with a password through the seller store, and shows a failure in Hindi', async () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    const user = userEvent.setup();
    const { signIn } = renderSignIn();
    expect(screen.getByRole('tab', { name: 'पासवर्ड' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'एक बार का कोड' })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/ईमेल या मोबाइल नंबर/), ' 9876543210 ');
    await user.type(screen.getByLabelText(/^पासवर्ड/, { selector: 'input' }), 'not the password');
    await user.click(screen.getByRole('button', { name: 'साइन इन करें' }));
    expect(signIn).toHaveBeenCalledWith('9876543210', 'not the password');
    expect(await screen.findByText('आपके दिए गए विवरण सही नहीं हैं।')).toBeInTheDocument();
    expect(screen.queryByText(/not correct/)).toBeNull();
    expect(screen.getByRole('link', { name: 'आवेदन शुरू करें' })).toHaveAttribute('href', '/seller/sign-up');
  });

  it('signs in with a one-time code and opens the seller portal (English)', async () => {
    const user = userEvent.setup();
    const { requestCode } = renderSignIn({ verifyCode: vi.fn().mockResolvedValue({}) });
    expect(screen.getByRole('link', { name: 'Start an application' })).toHaveAttribute('href', '/seller/sign-up');
    await user.click(screen.getByRole('tab', { name: 'One-time code' }));
    await user.type(screen.getByLabelText(/email or mobile number/i), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Send code' }));
    expect(requestCode).toHaveBeenCalledWith('9876543210');
    await user.type(await screen.findByLabelText(/6-digit code/), '123456');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));
    expect(useSellerAuthStore.getState().verifyCode).toHaveBeenCalledWith('LOGIN', '9876543210', '123456');
    expect(await screen.findByText('Seller portal')).toBeInTheDocument();
  });

  it('shows a wrong code in Hindi', async () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    const user = userEvent.setup();
    renderSignIn();
    await user.click(screen.getByRole('tab', { name: 'एक बार का कोड' }));
    await user.type(screen.getByLabelText(/ईमेल या मोबाइल नंबर/), '9876543210');
    await user.click(screen.getByRole('button', { name: 'कोड भेजें' }));
    await user.type(await screen.findByLabelText(/6 अंकों का कोड/), '000000');
    await user.click(screen.getByRole('button', { name: 'जाँचें और साइन इन करें' }));
    expect(await screen.findByText('यह कोड सही नहीं है या समाप्त हो चुका है। इसे जाँचें, या नया कोड माँगें।')).toBeInTheDocument();
  });
});

describe('touch targets (D-07)', () => {
  it('gives the sign-in method tabs a 44px height on touch screens', () => {
    renderSignIn();
    for (const tab of screen.getAllByRole('tab')) expect(tab).toHaveClass('min-h-9', 'coarse:min-h-tap');
  });

  it('gives the category chips of an empty result a 44px height on touch screens', () => {
    render(<MemoryRouter><NoResults query="zzz" /></MemoryRouter>);
    const chips = screen.getAllByRole('link');
    expect(chips.length).toBeGreaterThan(0);
    for (const chip of chips) expect(chip).toHaveClass('min-h-9', 'coarse:min-h-tap');
  });
});
