import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isStaleChunkError } from '../../lib/errors.js';
import RouteError, { RootError } from './RouteError.jsx';

function renderBroken(error, ErrorElement = RouteError) {
  const Broken = () => { throw error; };
  const router = createMemoryRouter([{ path: '/', element: <Broken />, errorElement: <ErrorElement /> }], { initialEntries: ['/'] });
  return render(<RouterProvider router={router} />);
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe('isStaleChunkError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/Page-abc.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/x.css',
  ])('recognises: %s', (message) => expect(isStaleChunkError(new Error(message))).toBe(true));

  it('does not mistake an ordinary bug for a stale chunk', () => {
    expect(isStaleChunkError(new Error("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
  });
});

describe('RouteError', () => {
  it('tells visitors a new version is available when a page chunk is missing after a deployment, and offers a reload', () => {
    renderBroken(new TypeError('Failed to fetch dynamically imported module: /assets/ShopPage-old.js'));
    expect(screen.getByRole('heading', { name: /a new version is available/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload the page/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to home/i })).toHaveAttribute('href', '/');
  });

  it('shows a friendly message, never a stack trace, for any other failure', () => {
    renderBroken(new Error('boom: secret internal detail'));
    expect(screen.getByRole('heading', { name: /this page could not be shown/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/boom|secret internal detail|at Broken/);
    expect(screen.getByRole('button', { name: /reload the page/i })).toBeInTheDocument();
  });

  it('marks the error page noindex', () => {
    renderBroken(new Error('x'));
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow');
  });
});

describe('RootError (layout failed)', () => {
  it('still renders a usable reload message with no dependency on the layout', () => {
    renderBroken(new Error('layout exploded'), RootError);
    expect(screen.getByRole('heading', { name: /could not load/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^reload$/i })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/layout exploded/);
  });
});
