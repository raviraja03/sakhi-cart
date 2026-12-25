import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CmsPage from '../modules/cms/CmsPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const banner = (over = {}) => ({
  id: 'b1', placement: 'HOME_HERO', title: 'Festive gifts', titleHi: null, subtitle: null, subtitleHi: null, ctaLabel: null, ctaLabelHi: null,
  altText: null, altTextHi: null, linkUrl: '/shop', sortOrder: 0, startsAt: null, endsAt: null, isActive: true, live: true,
  imageUrl: '/media/cms/b1/x.webp', imageSmallUrl: '/media/cms/b1/x-sm.webp', mobileImageUrl: null, mobileImageSmallUrl: null, ...over,
});
const open = () => renderWithApp(<CmsPage />, { permissions: ['cms.manage'], route: '/cms?tab=banners' });

describe('homepage banners (Phase 3)', () => {
  it('saves English and Hindi text separately, sending empty fields as null', async () => {
    const calls = mockApi({ 'GET /admin/cms/banners': () => ({ data: [] }), 'POST /admin/cms/banners': () => [201, { data: banner() }] });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New banner' }));
    const dialog = screen.getByRole('dialog', { name: 'New banner' });
    const english = within(dialog).getByRole('group', { name: 'English' });
    const hindi = within(dialog).getByRole('group', { name: 'हिंदी (Hindi)' });
    await userEvent.type(within(hindi).getByLabelText('Heading'), 'त्योहार के उपहार');
    await userEvent.type(within(hindi).getByLabelText('Button label'), 'उपहार खरीदें');
    await userEvent.type(within(english).getByLabelText('Description'), 'Made by women artisans');
    expect(within(hindi).getByLabelText('Heading')).toHaveAttribute('lang', 'hi');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/cms/banners')?.body).toMatchObject({
      title: null, titleHi: 'त्योहार के उपहार', subtitle: 'Made by women artisans', subtitleHi: null, ctaLabel: null, ctaLabelHi: 'उपहार खरीदें',
    }));
  });

  it('labels banners as live, off, scheduled or ended', async () => {
    const day = 86_400_000;
    mockApi({ 'GET /admin/cms/banners': () => ({ data: [
      banner({ id: 'a', title: 'Now' }),
      banner({ id: 'b', title: 'Paused', isActive: false, live: false }),
      banner({ id: 'c', title: 'Later', live: false, startsAt: new Date(Date.now() + day).toISOString() }),
      banner({ id: 'd', title: 'Over', live: false, startsAt: new Date(Date.now() - 2 * day).toISOString(), endsAt: new Date(Date.now() - day).toISOString() }),
    ] }) });
    open();
    const badge = async (title) => within((await screen.findByText(title)).closest('li')).getByText(/^(Live|Off|Scheduled|Ended)$/).textContent;
    expect(await badge('Now')).toBe('Live');
    expect(await badge('Paused')).toBe('Off');
    expect(await badge('Later')).toBe('Scheduled');
    expect(await badge('Over')).toBe('Ended');
  });

  it('needs a heading in at least one language', async () => {
    const calls = mockApi({ 'GET /admin/cms/banners': () => ({ data: [] }) });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New banner' }));
    const dialog = screen.getByRole('dialog', { name: 'New banner' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Give a heading in English or Hindi.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admin/cms/banners')).toBe(false);
  });

  it('shows desktop and phone images separately, uploads a phone image and removes it', async () => {
    let current = banner();
    const calls = mockApi({
      'GET /admin/cms/banners': () => ({ data: [current] }),
      'POST /admin/banners/b1/image': (u) => { current = { ...current, mobileImageUrl: '/media/cms/b1/m.webp', mobileImageSmallUrl: '/media/cms/b1/m-sm.webp' }; return [201, { data: { variant: u.searchParams.get('variant') } }]; },
      'DELETE /admin/banners/b1/image': () => { current = { ...current, mobileImageUrl: null, mobileImageSmallUrl: null }; return { data: current }; },
    });
    open();
    expect(await screen.findByAltText('Desktop image preview')).toBeInTheDocument();
    expect(screen.getByText('None: phones crop the desktop image')).toBeInTheDocument();
    expect(screen.getByText('No Hindi')).toBeInTheDocument();

    // Wrong type: refused before uploading.
    const input = screen.getByLabelText('Phone image for Festive gifts');
    await userEvent.upload(input, new File(['x'], 'a.gif', { type: 'image/gif' }), { applyAccept: false });
    expect(await screen.findByText('Choose a JPG, PNG or WebP image.')).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /admin/banners/b1/image')).toBe(false);

    await userEvent.upload(input, new File(['x'], 'p.png', { type: 'image/png' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/banners/b1/image')?.url.searchParams.get('variant')).toBe('mobile'));
    expect(await screen.findByAltText('Phone image preview')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Remove phone image for Festive gifts' }));
    const confirm = screen.getByRole('dialog', { name: 'Remove the phone image?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'DELETE /admin/banners/b1/image')?.url.searchParams.get('variant')).toBe('mobile'));
    expect(await screen.findByText('None: phones crop the desktop image')).toBeInTheDocument();
  });
});
