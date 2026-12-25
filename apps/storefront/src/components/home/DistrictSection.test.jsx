import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { createQueryClient } from '../../app/queryClient.js';
import { getT } from '../../i18n/useT.js';
import { useLangStore } from '../../i18n/langStore.js';
import { sellerLocationLabel } from '../../lib/districtText.js';
import DistrictSection from './DistrictSection.jsx';

// Phase 4 review fixes, against the demo catalogue (same contract as the API): the section's state comes from its
// config, a state the catalogue does not have (404) hides the section while a real failure still shows the error,
// and the search box always points at an element that exists.

const T = { timeout: 20000 };
const renderSection = (props) => render(
  <QueryClientProvider client={createQueryClient()}><MemoryRouter><DistrictSection {...props} /></MemoryRouter></QueryClientProvider>,
);

afterEach(() => act(() => useLangStore.setState({ lang: 'en' })));

describe('DistrictSection', () => {
  it('lists the districts of the state in its config, Rajasthan when there is none', async () => {
    renderSection({ config: { state: 'rajasthan' } });
    expect(await screen.findByRole('list', { name: 'Districts of Rajasthan' }, T)).toBeInTheDocument();
  });

  it('hides itself when the configured state is not in the catalogue (404), with no error box', async () => {
    const { container } = renderSection({ config: { state: 'atlantis' } });
    await waitFor(() => expect(container).toBeEmptyDOMElement(), T);
    expect(screen.queryByRole('button', { name: /try again|retry/i })).not.toBeInTheDocument();
  });

  it('still shows the error, with a retry, for a real failure', async () => {
    window.history.replaceState({}, '', '/?demoError=1');
    renderSection();
    expect(await screen.findByRole('button', { name: /try again|retry/i }, T)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Explore products by district' })).toBeInTheDocument();
  });

  it('keeps aria-controls pointing at an element, also when nothing matches, with an announced empty state', async () => {
    renderSection();
    const box = await screen.findByRole('searchbox', { name: 'Search districts' }, T);
    const target = () => document.getElementById(box.getAttribute('aria-controls'));
    expect(target()).toBe(screen.getByRole('list', { name: 'Districts of Rajasthan' }));
    for (const b of screen.getAllByRole('button')) {
      const id = b.getAttribute('aria-controls');
      if (id) expect(document.getElementById(id)).not.toBeNull();
    }
    await userEvent.type(box, 'xyz');
    expect(target()).not.toBeNull();
    expect(target()).toHaveAttribute('role', 'status');
    expect(within(target()).getByText('No district matches “xyz”')).toBeInTheDocument();
    for (const b of screen.getAllByRole('button')) {
      const id = b.getAttribute('aria-controls');
      if (id) expect(document.getElementById(id)).not.toBeNull();
    }
    await userEvent.clear(box);
    expect(target().tagName).toBe('UL');
  });
});

describe('sellerLocationLabel', () => {
  const linked = { sellerLocation: 'jaipur dist., Rajasthan', sellerDistrict: { slug: 'jaipur', name: 'Jaipur', nameHi: 'जयपुर', state: { slug: 'rajasthan', name: 'Rajasthan' } } };
  it('uses the linked district and its state in the active language', () => {
    expect(sellerLocationLabel(linked, 'en', getT('en'))).toBe('Jaipur, Rajasthan');
    expect(sellerLocationLabel(linked, 'hi', getT('hi'))).toBe('जयपुर, राजस्थान');
  });
  it("falls back to the seller's own text when there is no linked district", () => {
    expect(sellerLocationLabel({ sellerLocation: 'Bhuj, Gujarat', sellerDistrict: null }, 'hi', getT('hi'))).toBe('Bhuj, Gujarat');
  });
});
