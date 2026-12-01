import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { localToday } from '../../features/enquiries/schemas.js';
import { useOrderStore } from '../../features/orders/orderStore.js';
import { renderRoute, resetClientState } from '../../tests/renderRoute.jsx';

const T = { timeout: 20000 };
const h1 = (name) => screen.findByRole('heading', { level: 1, name }, T);
const setField = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = (name) => userEvent.click(screen.getByRole('button', { name }));
const nextYear = () => localToday(new Date(), 1);

beforeEach(resetClientState);

describe('About and Mission', () => {
  it('About tells the brand story, who we work with, and why to support women entrepreneurs', async () => {
    renderRoute('/about');
    await h1('About Sakhi Cart');
    for (const heading of [/why sakhi cart exists/i, /artisans, groups and entrepreneurs/i, /handmade, and rooted in a place/i, /why support women entrepreneurs/i]) {
      expect(await screen.findByRole('heading', { name: heading }, T)).toBeInTheDocument();
    }
    expect(screen.getByText(/the person who makes a product should be visible/i)).toBeInTheDocument();
    expect(screen.getByText(/a note on this demo/i)).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: /our mission/i })).toHaveAttribute('href', '/our-mission');
  });

  it('Our Mission states the mission, principles and the demo caveat', async () => {
    renderRoute('/our-mission');
    await h1('Our Mission');
    expect(await screen.findByText(/visibility, fair access and a trusted place to sell/i, {}, T)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /what you can expect from us/i })).toBeInTheDocument();
    expect(screen.getByText(/this is a demonstration site/i)).toBeInTheDocument();
  });
});

describe('Policy pages', () => {
  const pages = [
    ['/shipping-policy', 'Shipping & Delivery Policy'],
    ['/cancellation-policy', 'Cancellation Policy'],
    ['/returns-and-exchange', 'Returns & Exchange Policy'],
    ['/refund-policy', 'Refund Policy'],
    ['/privacy-policy', 'Privacy Policy'],
    ['/terms', 'Terms & Conditions'],
    ['/grievance-redressal', 'Grievance Redressal'],
    ['/seller-agreement', 'Seller Agreement'],
  ];

  it.each(pages)('%s shows a visible DRAFT notice, a contents list, and what is still undecided', async (path, title) => {
    renderRoute(path);
    await h1(title);
    const note = await screen.findByRole('note', {}, T);
    expect(note).toHaveTextContent(/draft/i);
    expect(note).toHaveTextContent(/not legal advice/i);
    expect(screen.getByRole('navigation', { name: /on this page/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /still to be decided/i })).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/faq');
  });

  it('links to the other policies', async () => {
    renderRoute('/refund-policy');
    await h1('Refund Policy');
    const other = await screen.findByRole('complementary', {}, T);
    expect(within(other).getByRole('link', { name: 'Shipping & Delivery Policy' })).toHaveAttribute('href', '/shipping-policy');
    expect(within(other).queryByRole('link', { name: 'Refund Policy' })).toBeNull();
  });

  it('the privacy policy describes what this demo actually stores', async () => {
    renderRoute('/privacy-policy');
    await h1('Privacy Policy');
    expect(await screen.findByText(/stay in your own browser storage/i, {}, T)).toBeInTheDocument();
    expect(screen.getByText(/do not send, email or store your message/i)).toBeInTheDocument();
  });
});

describe('FAQ', () => {
  it('groups questions and expands an answer on demand', async () => {
    renderRoute('/faq');
    await h1('Frequently Asked Questions');
    const summary = await screen.findByText('Will I be charged?', {}, T);
    const details = summary.closest('details');
    expect(details.open).toBe(false);
    await userEvent.click(summary);
    expect(details.open).toBe(true);
    expect(within(details).getByText(/never asks for card, upi or bank details/i)).toBeInTheDocument();
  });

  it('opens the question named in the URL hash', async () => {
    renderRoute('/faq#refunds');
    const summary = await screen.findByText('How do refunds work?', {}, T);
    await waitFor(() => expect(summary.closest('details').open).toBe(true));
  });

  it('makes no promise about delivery time or refund periods', async () => {
    renderRoute('/faq');
    await screen.findByText('How long will delivery take?', {}, T);
    expect(document.body.textContent).toMatch(/have not been finalised/i);
  });
});

describe('Contact', () => {
  it('shows configurable demo contact details and FAQ shortcuts', async () => {
    renderRoute('/contact');
    await h1('Contact Us');
    expect(await screen.findByRole('link', { name: 'hello@sakhicart.example' }, T)).toHaveAttribute('href', 'mailto:hello@sakhicart.example');
    expect(screen.getByText(/not in service/i)).toBeInTheDocument();
    const shortcut = await screen.findByRole('link', { name: 'How do refunds work?' }, T);
    expect(shortcut).toHaveAttribute('href', '/faq#refunds');
    expect(screen.getByRole('complementary', { name: /demo notice/i })).toHaveTextContent(/nobody receives it/i);
  });

  it('validates the form and shows an error beside each missing field', async () => {
    renderRoute('/contact');
    await h1('Contact Us');
    await submit(/send demo message/i);
    expect(await screen.findByText('Enter your full name.')).toBeInTheDocument();
    expect(screen.getByText('Enter your email address.')).toBeInTheDocument();
    expect(screen.getByText('Choose what your message is about.')).toBeInTheDocument();
    expect(screen.getByText(/at least a few words/i)).toBeInTheDocument();
    expect(screen.getByText(/confirm that you understand this is a demo/i)).toBeInTheDocument();
    setField(/^email address/i, 'nope');
    await userEvent.tab();
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
  });

  it('records a demo message and says plainly that nothing was sent', async () => {
    renderRoute('/contact');
    await h1('Contact Us');
    setField(/full name/i, 'Asha Rao');
    setField(/^email address/i, 'asha@example.com');
    await userEvent.selectOptions(screen.getByLabelText(/your message is about/i), 'A product question');
    setField(/^message/i, 'Is the blue saree available in other colours?');
    await userEvent.click(screen.getByRole('checkbox', { name: /i understand this is a demo/i }));
    await submit(/send demo message/i);
    const status = await screen.findByRole('status', {}, T);
    expect(await within(await screen.findByTestId('demo-reference', {}, T)).findByText(/^DEMO-MSG-/)).toBeTruthy();
    expect(status).toHaveTextContent(/nothing was sent/i);
    expect(status).toHaveTextContent('Asha Rao');
    await userEvent.click(screen.getByRole('button', { name: /write another message/i }));
    expect(await screen.findByLabelText(/full name/i)).toHaveValue('');
  });

  it('shows an error and keeps what was typed when the submission fails', async () => {
    renderRoute('/contact');
    await h1('Contact Us');
    window.history.replaceState({}, '', '/?demoError=1'); // from now on every mock API call fails
    setField(/full name/i, 'Asha Rao');
    setField(/^email address/i, 'asha@example.com');
    await userEvent.selectOptions(screen.getByLabelText(/your message is about/i), 'Something else');
    setField(/^message/i, 'Testing the failure path.');
    await userEvent.click(screen.getByRole('checkbox', { name: /i understand this is a demo/i }));
    await submit(/send demo message/i);
    expect(await screen.findByText(/could not submit this just now/i, {}, T)).toBeInTheDocument();
    expect(screen.getByLabelText(/full name/i)).toHaveValue('Asha Rao');
  });
});

describe('Corporate and bulk enquiry', () => {
  const fillValid = async () => {
    setField(/company or organisation name/i, 'Example Industries');
    setField(/contact person/i, 'Meera Nair');
    setField(/^email address/i, 'meera@example.com');
    setField(/mobile number/i, '9876543210');
    await userEvent.selectOptions(screen.getByLabelText(/product or category/i), 'Home & Living');
    setField(/required quantity/i, '250');
    await userEvent.selectOptions(screen.getByLabelText(/budget range/i), '₹1,00,000 to ₹5,00,000');
    setField(/needed by/i, nextYear());
    setField(/delivery location/i, 'Pune, Maharashtra');
    setField(/customisation requirements/i, 'Our logo on a gift card');
    await userEvent.click(screen.getByRole('checkbox', { name: /i understand this is a demo/i }));
  };

  it('has every requested field', async () => {
    renderRoute('/corporate-enquiry');
    await h1('Corporate & Bulk Orders');
    for (const label of [/company or organisation name/i, /contact person/i, /^email address/i, /mobile number/i, /product or category/i, /required quantity/i, /budget range/i, /needed by/i, /delivery location/i, /customisation requirements/i]) {
      expect(screen.getByLabelText(label), String(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('complementary', { name: /demo notice/i })).toHaveTextContent(/nothing is sent/i);
  });

  it('validates every required field, the quantity and the date', async () => {
    renderRoute('/corporate-enquiry');
    await h1('Corporate & Bulk Orders');
    await submit(/submit demo enquiry/i);
    for (const message of ['Enter your company or organisation name.', 'Enter the contact person’s name.', 'Enter your email address.', 'Enter a valid 10-digit mobile number.', 'Choose a product or category.', 'Enter the quantity as a whole number, 1 or more.', 'Choose a budget range.', 'Choose the date you need the order by.', 'Enter the city or town to deliver to.']) {
      expect(await screen.findByText(message), message).toBeInTheDocument();
    }
    setField(/required quantity/i, '0');
    setField(/needed by/i, '2020-01-01');
    await submit(/submit demo enquiry/i);
    expect(await screen.findByText('Enter the quantity as a whole number, 1 or more.')).toBeInTheDocument();
    expect(await screen.findByText('Choose today or a later date.')).toBeInTheDocument();
    expect(screen.queryByText(/demo enquiry recorded/i)).toBeNull();
  });

  it('confirms a valid enquiry as a demo and summarises it without claiming it was sent', async () => {
    renderRoute('/corporate-enquiry');
    await h1('Corporate & Bulk Orders');
    await fillValid();
    await submit(/submit demo enquiry/i);
    expect(await screen.findByRole('heading', { name: /demo enquiry recorded/i }, T)).toBeInTheDocument();
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(/nothing was sent/i);
    expect(status).toHaveTextContent('Example Industries');
    expect(status).toHaveTextContent('Pune, Maharashtra');
    expect(status).toHaveTextContent('₹1,00,000 to ₹5,00,000');
    expect(screen.getByTestId('demo-reference').textContent).toMatch(/^DEMO-ENQ-[A-Z0-9]+$/);
    expect(document.body.textContent).not.toMatch(/enquiry (has been )?(sent|received|submitted successfully)/i);
  });
});

describe('Become a Seller', () => {
  it('validates, then confirms as a demo that no application was started', async () => {
    renderRoute('/become-a-seller');
    await h1('Become a Seller');
    await submit(/submit demo interest form/i);
    expect(await screen.findByText('Enter your group or business name.')).toBeInTheDocument();
    expect(screen.getByText('Tell us what you make.')).toBeInTheDocument();

    setField(/your name/i, 'Lata Devi');
    setField(/mobile number/i, '9876543210');
    setField(/^email address/i, 'lata@example.com');
    setField(/group or business name/i, 'Example Group');
    await userEvent.selectOptions(screen.getByLabelText(/^type/i), 'Self Help Group');
    await userEvent.selectOptions(screen.getByLabelText(/^state/i), 'Bihar');
    setField(/what do you make or sell/i, 'Madhubani painting');
    await userEvent.click(screen.getByRole('checkbox', { name: /i understand this is a demo/i }));
    await submit(/submit demo interest form/i);
    const status = await screen.findByRole('status', {}, T);
    expect(status).toHaveTextContent(/no application was started/i);
    expect(screen.getByTestId('demo-reference').textContent).toMatch(/^DEMO-SELL-/);
  });
});

describe('Track order', () => {
  const order = { id: 'o1', number: 'DEMO-ABC12XYZ', placedAt: '2026-12-01T10:00:00.000Z', totals: { itemCount: 2, totalPaise: 129900 } };

  it('finds a demo order recorded in this browser and says there is no real tracking', async () => {
    useOrderStore.setState({ orders: [order] });
    renderRoute('/track-order');
    await h1('Track Your Order');
    setField(/demo order number/i, ' demo-abc12xyz ');
    await submit(/find demo order/i);
    expect(await screen.findByText(/status: demo order recorded/i)).toBeInTheDocument();
    expect(screen.getByText(/nothing was packed, shipped or delivered/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view demo order/i })).toHaveAttribute('href', '/order-confirmation/o1');
  });

  it('says so when no such demo order exists, and rejects a malformed number', async () => {
    renderRoute('/track-order');
    await h1('Track Your Order');
    setField(/demo order number/i, 'hello');
    await submit(/find demo order/i);
    expect(await screen.findByText(/look like DEMO-/i)).toBeInTheDocument();
    setField(/demo order number/i, 'DEMO-NOSUCH1');
    await submit(/find demo order/i);
    expect(await screen.findByText(/no demo order DEMO-NOSUCH1 in this browser/i)).toBeInTheDocument();
  });
});

describe('Account (demo)', () => {
  it('summarises what this browser holds and lists demo orders', async () => {
    useOrderStore.setState({ orders: [{ id: 'o9', number: 'DEMO-ZZZ999', placedAt: '2026-12-01T10:00:00.000Z', totals: { itemCount: 1, totalPaise: 59900 } }] });
    renderRoute('/account');
    await h1(/your account/i);
    expect(screen.getByRole('complementary', { name: /demo notice/i })).toHaveTextContent(/no accounts in this demo/i);
    expect(screen.getByText('DEMO-ZZZ999')).toBeInTheDocument();
    expect(within(screen.getByRole('main')).getByRole('link', { name: /wishlist/i })).toHaveAttribute('href', '/wishlist');
  });
});

describe('Journal', () => {
  it('lists the stories and opens one', async () => {
    renderRoute('/journal');
    await h1('Stories from the craft');
    const card = await screen.findByRole('link', { name: /how a block print is made/i }, T);
    expect(card).toHaveAttribute('href', '/journal/how-block-printing-works');
    await userEvent.click(card);
    await h1(/how a block print is made/i);
    expect(await screen.findByRole('heading', { name: 'Start with the block' }, T)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /caring for a handloom saree/i })).toBeInTheDocument();
  });

  it('shows a helpful not-found page for an unknown story', async () => {
    renderRoute('/journal/does-not-exist');
    expect(await screen.findByText(/couldn't find that story/i, {}, T)).toBeInTheDocument();
  });
});

describe('Meet Our Sakhis', () => {
  it('shows a profile card for every sample group, with region, craft, story and a products link', async () => {
    renderRoute('/meet-our-sakhis');
    await h1('Meet Our Sakhis');
    const cards = await screen.findAllByRole('article', {}, T);
    expect(cards).toHaveLength(12);
    const first = within(cards[0]);
    expect(first.getByRole('heading', { level: 3 })).toBeInTheDocument();
    expect(first.getByRole('img', { name: /photo placeholder/i })).toBeInTheDocument();
    expect(first.getByText('Sample group')).toBeInTheDocument();
    expect(first.getByRole('link', { name: /explore products by/i })).toHaveAttribute('href', expect.stringMatching(/^\/sellers\/.+/));
    expect(screen.getByRole('status')).toHaveTextContent('12 Sakhi groups');
  });

  it('filters by region through the URL, and clears', async () => {
    const router = renderRoute('/meet-our-sakhis');
    await screen.findAllByRole('article', {}, T);
    await userEvent.selectOptions(screen.getByLabelText('Region'), 'Odisha');
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2), T);
    expect(router.state.location.search).toBe('?region=odisha');
    expect(screen.getByRole('status')).toHaveTextContent('2 Sakhi groups match your filters');
    await userEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(12), T);
    expect(router.state.location.search).toBe('');
  });

  it('shows an empty state with a way out when nothing matches', async () => {
    renderRoute('/meet-our-sakhis?region=kerala&type=individual');
    expect(await screen.findByText(/no sakhis match these filters/i, {}, T)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /clear filters/i }).length).toBeGreaterThan(0);
  });

  it('shows an error state with retry when loading fails', async () => {
    window.history.replaceState({}, '', '/?demoError=1');
    renderRoute('/meet-our-sakhis');
    expect(await screen.findByText(/we could not load the sakhis/i, {}, T)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('/sellers redirects here', async () => {
    const router = renderRoute('/sellers');
    await h1('Meet Our Sakhis');
    expect(router.state.location.pathname).toBe('/meet-our-sakhis');
  });
});

describe('Seller profile', () => {
  it('shows cover, profile details, story, product collection and the seller’s own products', async () => {
    renderRoute('/sellers/sunehri-dhaaga-collective');
    await h1('Sunehri Dhaaga Collective');
    expect(screen.getByRole('img', { name: /photo placeholder/i })).toBeInTheDocument();
    expect(screen.getByText(/jaipur,/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Rajasthan' })).toHaveAttribute('href', '/regions/rajasthan');
    expect(screen.getByText('Self Help Group')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /our story/i })).toBeInTheDocument();
    expect(screen.getByText(/fictional group created for this demo/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /product collection/i })).toBeInTheDocument();
    expect(screen.getByText(/illustrative craft photo/i)).toBeInTheDocument();
    const products = await screen.findAllByRole('article', {}, T);
    expect(products.length).toBeGreaterThan(0);
    for (const p of products) expect(within(p).getByText(/sunehri dhaaga collective/i)).toBeInTheDocument();
  });

  it('collection chips narrow the seller’s products', async () => {
    const router = renderRoute('/sellers/sunehri-dhaaga-collective');
    await h1('Sunehri Dhaaga Collective');
    const chips = screen.getByRole('heading', { name: /product collection/i }).nextElementSibling;
    const chip = within(chips).getAllByRole('link')[0];
    await userEvent.click(chip);
    await waitFor(() => expect(router.state.location.search).toMatch(/^\?category=/));
  });
});
