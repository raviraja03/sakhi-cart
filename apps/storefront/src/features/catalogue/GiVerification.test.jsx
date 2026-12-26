import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../../app/queryClient.js';
import { ProvenanceSection } from '../../components/product/pdp/ProductSections.jsx';
import ProvenanceBadges from '../../components/product/ProvenanceBadges.jsx';
import { mapProduct } from '../../data/api/liveCatalog.js';
import { getVerifiedProvenance, isCompleteGi } from '../../lib/provenance.js';
import ToastProvider from '../../components/ui/toast/ToastProvider.jsx';
import { getT } from '../../i18n/useT.js';
import { useLangStore } from '../../i18n/langStore.js';
import GiVerification from './GiVerification.jsx';
import { giErrorText, giStatusKey, validateGiForm } from './giHelpers.js';
import { sellerLinksFor } from './PortalShell.jsx';

// Phase 5: GI tag verification in the seller portal, and the verified GI information on product pages.

const T = { timeout: 15000 };
const RAJ = { id: '11111111-1111-4111-8111-111111111111', slug: 'rajasthan', name: 'Rajasthan', type: 'STATE' };
const options = { categories: [], crafts: [], regions: [RAJ], claimTypes: [{ type: 'GI', label: 'GI Tag' }] };
const baseClaim = {
  id: 'c1', type: 'GI', label: 'GI Tag', claimText: null, referenceCode: null, status: 'UNVERIFIED', reviewNote: null, submittedAt: null, reviewedAt: null, verifiedAt: null,
  onboardingDocumentId: null, evidence: [], giName: null, giProprietor: null, giAuthorisedUser: null, giAuthorisedUserNumber: null, originPlace: null, originRegionId: null,
  validUntil: null, reviewFlow: true, badgeActive: false,
  checklist: [{ key: 'giName', done: false }, { key: 'origin', done: false }, { key: 'evidence', done: false }, { key: 'validity', done: true }],
};
const product = (claim, extra = {}) => ({ id: 'p1', title: 'Blue pottery surahi', slug: 'blue-pottery-surahi', status: 'ACTIVE', claims: claim ? [claim] : [], history: [], ...extra });
const complete = (over = {}) => ({
  ...baseClaim, giName: 'Jaipur Blue Pottery', originPlace: 'Jaipur', evidence: [{ id: 'e1', filename: 'certificate.pdf', mimeType: 'application/pdf', sizeBytes: 1200 }],
  checklist: baseClaim.checklist.map((c) => ({ ...c, done: true })), ...over,
});

let calls;
let routes;
function stubApi(table) {
  calls = [];
  routes = table;
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    const [status, payload] = typeof handler === 'function' ? handler(body) : [200, handler];
    return new Response(JSON.stringify(status < 400 ? { data: payload } : { error: payload }), { status, headers: { 'Content-Type': 'application/json' } });
  }));
}
const renderAt = (path) => render(
  <QueryClientProvider client={createQueryClient()}><ToastProvider><MemoryRouter initialEntries={[path]}><GiVerification /></MemoryRouter></ToastProvider></QueryClientProvider>,
);

beforeEach(() => act(() => useLangStore.setState({ lang: 'en' })));
afterEach(() => { vi.unstubAllGlobals(); act(() => useLangStore.setState({ lang: 'en' })); });

describe('GI verification: product list', () => {
  const overview = [
    { product: { id: 'p1', title: 'Blue pottery surahi', status: 'ACTIVE', imageUrl: null }, claim: null },
    { product: { id: 'p2', title: 'Sanganeri print stole', status: 'ACTIVE', imageUrl: null }, claim: { id: 'c2', status: 'CORRECTION_REQUIRED', giName: 'Sanganer Hand Block Printing', reviewNote: 'Upload page 2 of the certificate.', badgeActive: false } },
    { product: { id: 'p3', title: 'Kota doria saree', status: 'ACTIVE', imageUrl: null }, claim: { id: 'c3', status: 'VERIFIED', giName: 'Kota Doria', reviewNote: null, badgeActive: false, validUntil: '2020-01-01' } },
    { product: { id: 'p4', title: 'Lac bangles', status: 'ACTIVE', imageUrl: null }, claim: { id: 'c4', status: 'VERIFIED', giName: 'Jaipur Lac', badgeActive: true } },
  ];

  it('shows each product with its status, remarks and the next step', async () => {
    stubApi({ 'GET /seller/gi-verifications': overview });
    renderAt('/seller/gi-verification');
    const list = await screen.findByRole('heading', { name: 'Your products' }, T);
    const section = list.closest('section');
    expect(within(section).getByText('1 approved')).toBeInTheDocument();
    expect(within(section).getByText('1 need corrections')).toBeInTheDocument();
    const rows = within(section).getAllByRole('listitem').filter((li) => li.querySelector('h3'));
    expect(rows).toHaveLength(4);
    expect(rows[0]).toHaveTextContent('Not submitted');
    expect(within(rows[0]).getByRole('link', { name: /Start GI verification/ })).toHaveAttribute('href', '/seller/gi-verification?product=p1');
    expect(rows[1]).toHaveTextContent('Corrections needed');
    expect(rows[1]).toHaveTextContent('Remarks from our team: Upload page 2 of the certificate.');
    expect(within(rows[1]).getByRole('link', { name: /Correct and resubmit/ })).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('Approval expired');
    expect(rows[3]).toHaveTextContent('Approved');
    expect(screen.getByText(/A GI registration number helps, but it is not required/)).toBeInTheDocument();
  });

  it('is in Hindi when the visitor reads Hindi', async () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    stubApi({ 'GET /seller/gi-verifications': overview });
    renderAt('/seller/gi-verification');
    expect(await screen.findByRole('heading', { name: 'आपके उत्पाद' }, T)).toBeInTheDocument();
    expect(screen.getByText('सुधार चाहिए')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /जीआई सत्यापन शुरू करें/ })).toHaveLength(1);
    expect(screen.getByText('स्वीकृति की अवधि समाप्त')).toBeInTheDocument();
  });
});

describe('GI verification: one application', () => {
  it('saves a draft with checked fields, then asks for documents before it can be submitted', async () => {
    let current = product(null);
    stubApi({
      'GET /seller/products/p1': () => [200, current],
      'GET /seller/catalogue/options': options,
      'PUT /seller/products/p1/claims/GI': (body) => {
        current = product({ ...baseClaim, ...body, checklist: [{ key: 'giName', done: true }, { key: 'origin', done: true }, { key: 'evidence', done: false }, { key: 'validity', done: true }] });
        return [200, current.claims[0]];
      },
    });
    renderAt('/seller/gi-verification?product=p1');
    const name = await screen.findByLabelText(/GI product name/, {}, T);
    expect(screen.getByText('Save the GI details first, then upload documents.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit for verification' })).not.toBeInTheDocument();

    await userEvent.type(name, 'J');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter the GI product name (at least 2 characters).')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);

    await userEvent.type(name, 'aipur Blue Pottery');
    await userEvent.type(screen.getByLabelText(/Place of origin/), 'Jaipur');
    await userEvent.selectOptions(screen.getByLabelText(/State of origin/), RAJ.id);
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ giName: 'Jaipur Blue Pottery', originPlace: 'Jaipur', originRegionId: RAJ.id, referenceCode: null }));

    expect(await screen.findByRole('button', { name: 'Upload' }, T)).toBeDisabled();
    const submit = screen.getByRole('button', { name: 'Submit for verification' });
    expect(submit).toBeDisabled();
    const review = screen.getByRole('heading', { name: 'Review and submit' }).closest('section');
    expect(review).toHaveTextContent('Jaipur Blue Pottery');
    expect(within(review).getByText('At least one supporting document')).toBeInTheDocument();
  });

  it('refuses files that are not PDF, JPG or PNG, or too large, before uploading', async () => {
    stubApi({ 'GET /seller/products/p1': product(complete({ evidence: [] })), 'GET /seller/catalogue/options': options });
    renderAt('/seller/gi-verification?product=p1');
    const input = await screen.findByLabelText('Choose a file', {}, T);
    await userEvent.upload(input, new File(['MZ'], 'tool.exe', { type: 'application/x-msdownload' }), { applyAccept: false });
    expect(await screen.findByText('Upload a PDF, JPG or PNG file.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeDisabled();
    const big = new File([new Uint8Array(5_000_001)], 'big.pdf', { type: 'application/pdf' });
    await userEvent.upload(input, big);
    expect(await screen.findByText('This file is larger than 5 MB. Please upload a smaller file.')).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('submits a complete draft', async () => {
    let current = product(complete());
    stubApi({
      'GET /seller/products/p1': () => [200, current],
      'GET /seller/catalogue/options': options,
      'POST /seller/products/p1/claims/GI/submit': () => {
        current = product(complete({ status: 'PENDING', submittedAt: '2026-12-25T10:00:00Z' }));
        return [200, current.claims[0]];
      },
    });
    renderAt('/seller/gi-verification?product=p1');
    const submit = await screen.findByRole('button', { name: 'Submit for verification' }, T);
    expect(submit).toBeEnabled();
    expect(screen.getByText(/By submitting, you confirm the details and documents are genuine/)).toBeInTheDocument();
    await userEvent.click(submit);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/seller/products/p1/claims/GI/submit')).toBe(true));
    expect(await screen.findByText('This application is with our team, so it cannot be changed now.', {}, T)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
  });

  it('shows the remarks of a claim sent back, and lets the seller withdraw', async () => {
    let current = product(complete({ status: 'CORRECTION_REQUIRED', reviewNote: 'Please upload both pages.' }), {
      history: [{ id: 'h1', kind: 'CLAIM', claimType: 'GI', toStatus: 'CORRECTION_REQUIRED', note: 'Please upload both pages.', internal: false, at: '2026-12-24T10:00:00Z', by: 'Asha' },
        { id: 'h2', kind: 'CLAIM', claimType: 'GI', toStatus: 'UNDER_REVIEW', note: 'internal', internal: true, at: '2026-12-24T09:00:00Z' }],
    });
    stubApi({
      'GET /seller/products/p1': () => [200, current],
      'GET /seller/catalogue/options': options,
      'POST /seller/products/p1/claims/GI/withdraw': () => {
        current = product(complete({ status: 'WITHDRAWN' }));
        return [200, current.claims[0]];
      },
    });
    renderAt('/seller/gi-verification?product=p1');
    expect(await screen.findByRole('note', {}, T)).toHaveTextContent('Remarks from our team');
    expect(screen.getAllByText('Please upload both pages.').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Submit corrections' })).toBeEnabled();
    const history = screen.getByRole('heading', { name: 'Application history' }).closest('section');
    expect(within(history).getAllByRole('listitem')).toHaveLength(1);
    expect(history).not.toHaveTextContent('internal');

    await userEvent.click(screen.getByRole('button', { name: 'Withdraw application' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Withdraw this GI application?');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Withdraw application' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/seller/products/p1/claims/GI/withdraw')).toBe(true));
    expect(await screen.findAllByText('Withdrawn', {}, T)).not.toHaveLength(0);
  });

  it('translates server errors for the seller', () => {
    const hi = getT('hi');
    const en = getT('en');
    expect(giErrorText(en, { code: 'CLAIM_IN_REVIEW', message: 'x' })).toMatch(/Withdraw it first/);
    expect(giErrorText(hi, { code: 'FILE_TYPE_MISMATCH', message: 'x' })).toMatch(/मूल PDF/);
    expect(giErrorText(hi, { code: 'VALIDATION_ERROR', details: { evidence: 'Needed', giName: 'x' } })).toBe('कम से कम एक सहायक दस्तावेज़ अपलोड करें। जीआई उत्पाद का नाम लिखें (कम से कम 2 अक्षर)।');
    expect(giErrorText(en, { code: 'SOMETHING_NEW', message: 'Server says no.' })).toBe('Server says no.');
    expect(validateGiForm({ giName: 'J', originPlace: '', giProprietor: '', giAuthorisedUser: '', validUntil: '2001-01-01' })).toEqual({ giName: 'gi.errors.fields.giName', validUntil: 'gi.errors.fields.validUntil' });
    expect(giStatusKey(null)).toBe('NONE');
    expect(giStatusKey({ status: 'VERIFIED', badgeActive: false, validUntil: '2001-01-01' })).toBe('EXPIRED');
    // An approval without GI details (from before Phase 5): no badge, but not expired.
    expect(giStatusKey({ status: 'VERIFIED', badgeActive: false, validUntil: null })).toBe('INCOMPLETE');
    expect(giStatusKey({ status: 'VERIFIED', badgeActive: false, validUntil: '2099-12-31' })).toBe('INCOMPLETE');
    expect(giStatusKey({ status: 'VERIFIED', badgeActive: true })).toBe('VERIFIED');
    expect(en('gi.status.INCOMPLETE')).toBe('GI details needed');
    expect(hi('gi.status.INCOMPLETE')).toBe('जीआई विवरण चाहिए');
  });

  it('shows the GI page in the seller navigation for people who manage products', () => {
    const owner = { role: 'OWNER', status: 'ACTIVE', permissions: ['seller_products.manage'] };
    expect(sellerLinksFor(owner).find((l) => l.to === '/seller/gi-verification')?.textKey).toBe('gi.nav');
    expect(sellerLinksFor({ ...owner, permissions: ['seller_orders.manage'] }).some((l) => l.to === '/seller/gi-verification')).toBe(false);
  });
});

describe('verified GI on product pages', () => {
  // A minimal public API product for mapProduct (the real shapes are covered in liveCatalog.test.js).
  const apiLike = { id: 'p1', slug: 'surahi', title: 'Blue pottery surahi', priceMinor: 149900, currency: 'INR', image: null, media: [], seller: { name: 'Meena Group' }, stockStatus: 'in_stock' };
  const live = {
    craftName: 'Blue pottery', regionName: 'Rajasthan', sellerName: 'Meena Group', sellerLocation: 'Jaipur, Rajasthan', sellerDistrict: null,
    provenance: { handmade: true, odop: { status: 'none' }, gi: { status: 'verified' }, shg: { status: 'none' } },
    verifiedProvenance: [{ type: 'GI', label: 'GI Tag', referenceCode: 'GI-APP-0012', gi: { name: 'Jaipur Blue Pottery', originPlace: 'Jaipur', originRegion: { slug: 'rajasthan', name: 'Rajasthan' }, verifiedAt: '2026-12-20T10:00:00Z', validUntil: '2031-12-31' } }],
  };

  it('explains the GI tag, names the verified GI and its origin, and does not claim a government certificate', () => {
    render(<MemoryRouter><ProvenanceSection product={live} /></MemoryRouter>);
    const block = screen.getByTestId('gi-verified');
    expect(within(block).getByRole('heading', { name: /Verified Geographical Indication \(GI\)/ })).toBeInTheDocument();
    expect(block).toHaveTextContent('Jaipur Blue Pottery');
    expect(block).toHaveTextContent('Jaipur, Rajasthan');
    expect(block).toHaveTextContent('GI-APP-0012');
    expect(block).toHaveTextContent('Documents checked by Sakhi Cart on 20 December 2026');
    expect(block).toHaveTextContent('31 December 2031');
    expect(block).toHaveTextContent('This badge is not a certificate issued by the government or the GI Registry.');
    expect(block.querySelector('img')).toBeNull();
  });

  it('in Hindi too', () => {
    act(() => useLangStore.setState({ lang: 'hi' }));
    render(<MemoryRouter><ProvenanceSection product={live} /></MemoryRouter>);
    const block = screen.getByTestId('gi-verified');
    expect(block).toHaveTextContent('सत्यापित भौगोलिक संकेत (जीआई)');
    expect(block).toHaveTextContent('Jaipur, राजस्थान');
    expect(block).toHaveTextContent('यह बैज सरकार या जीआई रजिस्ट्री द्वारा जारी प्रमाणपत्र नहीं है।');
  });

  it('shows no GI badge or block for a claim that is not verified', () => {
    const pending = { ...live, provenance: { ...live.provenance, gi: { status: 'none' } }, verifiedProvenance: [] };
    render(<MemoryRouter><ProvenanceSection product={pending} /><ProvenanceBadges provenance={pending.provenance} /></MemoryRouter>);
    expect(screen.queryByTestId('gi-verified')).toBeNull();
    expect(screen.queryByText(/Geographical Indication/)).toBeNull();
    expect(screen.queryByText('Verified GI')).toBeNull();
  });

  // H1 (Phase 5 review): an approved GI claim without a GI name or origin (from before GI details were collected) is not
  // a verified GI. The API leaves it out; the storefront checks the values too, never just the presence of a gi object.
  describe('legacy approvals without GI details', () => {
    const legacyGi = (gi) => [{ type: 'GI', label: 'GI Tag', referenceCode: 'DEMO-ONLY', gi: { name: null, originPlace: null, originRegion: null, verifiedAt: '2025-01-01T00:00:00Z', validUntil: null, ...gi } }];

    it('a GI needs a name and an origin', () => {
      expect(isCompleteGi(live.verifiedProvenance[0].gi)).toBe(true);
      expect(isCompleteGi({ name: 'Jaipur Blue Pottery', originPlace: null, originRegion: { slug: 'rajasthan', name: 'Rajasthan' } })).toBe(true);
      expect(isCompleteGi(legacyGi()[0].gi)).toBe(false);
      expect(isCompleteGi(legacyGi({ originPlace: 'Jaipur' })[0].gi)).toBe(false);
      expect(isCompleteGi(legacyGi({ name: 'Jaipur Blue Pottery' })[0].gi)).toBe(false);
      expect(isCompleteGi(legacyGi({ name: '   ', originPlace: 'Jaipur' })[0].gi)).toBe(false);
      expect(isCompleteGi({})).toBe(false);
      expect(isCompleteGi(undefined)).toBe(false);
    });

    for (const [name, gi] of [['no GI name', { originPlace: 'Jaipur' }], ['no origin', { name: 'Jaipur Blue Pottery' }], ['neither', {}]]) {
      it(`shows no badge and no GI section (${name})`, () => {
        const product = { ...live, verifiedProvenance: legacyGi(gi) }; // even if a badge flag slipped through
        render(<MemoryRouter><ProvenanceSection product={product} /><ProvenanceBadges provenance={mapProduct({ ...apiLike, verifiedClaims: ['GI'], verifiedProvenance: legacyGi(gi) }).provenance} /></MemoryRouter>);
        expect(screen.queryByTestId('gi-verified')).toBeNull();
        expect(screen.queryByText(/Geographical Indication/)).toBeNull();
        expect(screen.queryByText('Verified GI')).toBeNull();
      });
    }

    it('the product mapping drops GI from the badges but keeps the other verified claims', () => {
      const mapped = mapProduct({ ...apiLike, verifiedClaims: ['GI', 'ODOP'], verifiedProvenance: [...legacyGi(), { type: 'ODOP', label: 'ODOP', referenceCode: 'Jaipur' }] });
      expect(getVerifiedProvenance(mapped.provenance).map((d) => d.key)).toEqual(['odop']);
      const complete = mapProduct({ ...apiLike, verifiedClaims: ['GI'], verifiedProvenance: live.verifiedProvenance });
      expect(getVerifiedProvenance(complete.provenance).map((d) => d.key)).toEqual(['gi']);
      // Cards (no verifiedProvenance in list items) follow the API's verifiedClaims, which already applies the rule.
      expect(getVerifiedProvenance(mapProduct({ ...apiLike, verifiedClaims: ['GI'] }).provenance).map((d) => d.key)).toEqual(['gi']);
    });
  });

  it('labels the card badge as a verified GI', () => {
    render(<ProvenanceBadges provenance={live.provenance} />);
    expect(screen.getByText('Verified GI')).toBeInTheDocument();
  });
});
