import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../../i18n/langStore.js';
import { bannerField, bannerSrcSet } from '../../lib/bannerText.js';
import HeroCarousel from './HeroCarousel.jsx';

const banner = (id, over = {}) => ({
  id, placement: 'HOME_HERO', title: `English ${id}`, titleHi: `हिंदी ${id}`, subtitle: `About ${id}`, subtitleHi: `विवरण ${id}`,
  ctaLabel: 'Shop gifts', ctaLabelHi: 'उपहार खरीदें', altText: `Picture ${id}`, altTextHi: `चित्र ${id}`, linkUrl: '/collections/festive',
  imageUrl: `/media/cms/${id}/a.webp`, imageSmallUrl: `/media/cms/${id}/a-sm.webp`, mobileImageUrl: null, mobileImageSmallUrl: null, ...over,
});
const three = () => [banner('one'), banner('two'), banner('three')];

function renderCarousel(banners) {
  return render(<MemoryRouter><HeroCarousel banners={banners} /></MemoryRouter>);
}
const slides = () => screen.getAllByRole('group');
const dots = () => screen.getAllByRole('button', { name: /^(स्लाइड \d+ पर जाएँ|Go to slide)/ });

describe('HeroCarousel', () => {
  beforeEach(() => act(() => useLangStore.setState({ lang: 'hi' })));

  it('shows Hindi by default and switches to English at once', () => {
    renderCarousel([banner('one')]);
    expect(screen.getByRole('heading', { level: 2, name: 'हिंदी one' })).toHaveAttribute('lang', 'hi');
    expect(screen.getByText('विवरण one')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /उपहार खरीदें/ })).toHaveAttribute('href', '/collections/festive');
    expect(screen.getByRole('img')).toHaveAttribute('alt', 'चित्र one');
    act(() => useLangStore.setState({ lang: 'en' }));
    expect(screen.getByRole('heading', { level: 2, name: 'English one' })).toHaveAttribute('lang', 'en');
    expect(screen.getByRole('link', { name: /Shop gifts/ })).toBeInTheDocument();
    // The page keeps one main heading.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sakhi Cart');
  });

  it('falls back to the other language when a field is missing, marked with its language', () => {
    renderCarousel([banner('one', { titleHi: '', subtitleHi: null, ctaLabelHi: '', ctaLabel: '' }), banner('two', { title: null, subtitle: '' })]);
    const [first, second] = slides();
    expect(within(first).getByRole('heading', { name: 'English one' })).toHaveAttribute('lang', 'en');
    expect(within(first).getByText('About one')).toHaveAttribute('lang', 'en');
    // No button label in either language: the site's own wording.
    expect(within(first).getByRole('link', { name: /अभी खरीदें/ })).toBeInTheDocument();
    act(() => useLangStore.setState({ lang: 'en' }));
    expect(within(second).getByRole('heading', { name: 'हिंदी two', hidden: true })).toHaveAttribute('lang', 'hi');
    expect(within(second).getByText('विवरण two')).toBeInTheDocument();
    // Never an empty heading or a raw key.
    expect(screen.queryByText(/home\.carousel|home\.hero/)).not.toBeInTheDocument();
  });

  it('moves with the next and previous buttons and the dots, wrapping at the ends', async () => {
    renderCarousel(three());
    expect(screen.getByRole('region', { name: 'विशेष' })).toHaveAttribute('aria-roledescription', 'कैरोसेल');
    expect(slides().map((s) => s.getAttribute('aria-label'))).toEqual(['स्लाइड 1, कुल 3', 'स्लाइड 2, कुल 3', 'स्लाइड 3, कुल 3']);
    expect(dots()[0]).toHaveAttribute('aria-current', 'true');
    expect(dots()[0]).toHaveAccessibleName('स्लाइड 1 पर जाएँ, कुल 3: हिंदी one');
    // Only the visible slide can be reached with Tab.
    expect(slides()[0]).not.toHaveAttribute('inert');
    expect(slides()[1]).toHaveAttribute('inert');

    await userEvent.click(screen.getByRole('button', { name: 'अगली स्लाइड' }));
    expect(dots()[1]).toHaveAttribute('aria-current', 'true');
    expect(slides()[0]).toHaveAttribute('inert');
    expect(slides()[1]).not.toHaveAttribute('inert');
    expect(screen.getByText('स्लाइड 2, कुल 3', { selector: '[aria-live]' })).toBeInTheDocument();

    await userEvent.click(dots()[2]);
    expect(dots()[2]).toHaveAttribute('aria-current', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'अगली स्लाइड' }));
    expect(dots()[0]).toHaveAttribute('aria-current', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'पिछली स्लाइड' }));
    expect(dots()[2]).toHaveAttribute('aria-current', 'true');
  });

  it('moves with the arrow, Home and End keys while focus is in the carousel', async () => {
    renderCarousel(three());
    dots()[0].focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(dots()[1]).toHaveAttribute('aria-current', 'true');
    await userEvent.keyboard('{End}');
    expect(dots()[2]).toHaveAttribute('aria-current', 'true');
    await userEvent.keyboard('{ArrowRight}');
    expect(dots()[0]).toHaveAttribute('aria-current', 'true');
    await userEvent.keyboard('{ArrowLeft}');
    expect(dots()[2]).toHaveAttribute('aria-current', 'true');
    await userEvent.keyboard('{Home}');
    expect(dots()[0]).toHaveAttribute('aria-current', 'true');
  });

  it('follows a swipe (the track scrolling to another slide)', () => {
    const { container } = renderCarousel(three());
    const track = container.querySelector('.snap-x');
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 390 });
    Object.defineProperty(track, 'scrollLeft', { configurable: true, value: 780 });
    fireEvent.scroll(track);
    expect(dots()[2]).toHaveAttribute('aria-current', 'true');
    expect(slides()[2]).not.toHaveAttribute('inert');
  });

  it('loads the first picture with high priority and the others lazily, with a phone picture where given', () => {
    const { container } = renderCarousel([banner('one', { mobileImageUrl: '/media/cms/one/m.webp', mobileImageSmallUrl: '/media/cms/one/m-sm.webp' }), banner('two')]);
    const imgs = container.querySelectorAll('img');
    expect(imgs[0]).toHaveAttribute('loading', 'eager');
    expect(imgs[0]).toHaveAttribute('fetchpriority', 'high');
    expect(imgs[0]).toHaveAttribute('srcset', '/media/cms/one/a-sm.webp 600w, /media/cms/one/a.webp 1600w');
    expect(imgs[1]).toHaveAttribute('loading', 'lazy');
    expect(imgs[1]).not.toHaveAttribute('fetchpriority');
    const sources = container.querySelectorAll('source');
    expect(sources).toHaveLength(1);
    expect(sources[0]).toHaveAttribute('media', '(max-width: 767px)');
    expect(sources[0]).toHaveAttribute('srcset', '/media/cms/one/m-sm.webp 600w, /media/cms/one/m.webp 1600w');
  });

  it('shows a single banner without carousel controls, and a banner without picture or link as text only', () => {
    const { container } = renderCarousel([banner('one', { imageUrl: null, imageSmallUrl: null, linkUrl: null })]);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: 'हिंदी one' })).toBeInTheDocument();
    expect(screen.getByRole('region')).not.toHaveAttribute('aria-roledescription');
  });

  it('uses the phone picture on every screen when it is the only one', () => {
    const { container } = renderCarousel([banner('one', { imageUrl: null, imageSmallUrl: null, mobileImageUrl: '/m.webp', mobileImageSmallUrl: '/m-sm.webp' })]);
    expect(container.querySelector('img')).toHaveAttribute('src', '/m.webp');
  });
});

describe('banner text helpers', () => {
  it('picks the language asked for, then the other one, ignoring blank text', () => {
    expect(bannerField({ title: 'Hi there', titleHi: 'नमस्ते' }, 'title', 'hi')).toEqual({ text: 'नमस्ते', lang: 'hi' });
    expect(bannerField({ title: 'Hi there', titleHi: '   ' }, 'title', 'hi')).toEqual({ text: 'Hi there', lang: 'en' });
    expect(bannerField({ title: null, titleHi: 'नमस्ते' }, 'title', 'en')).toEqual({ text: 'नमस्ते', lang: 'hi' });
    expect(bannerField({}, 'title', 'en')).toBeNull();
  });

  it('builds a srcset only when both sizes exist', () => {
    expect(bannerSrcSet('/a-sm.webp', '/a.webp')).toBe('/a-sm.webp 600w, /a.webp 1600w');
    expect(bannerSrcSet(null, '/a.webp')).toBeNull();
    expect(bannerSrcSet('/a-sm.webp', null)).toBeNull();
  });
});
