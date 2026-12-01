import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { pageWindow } from '../../lib/pagination.js';
import Pagination from './Pagination.jsx';

describe('pageWindow', () => {
  it('shows every page when there are few', () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
  });
  it('collapses the middle with ellipses and always keeps first, last and neighbours', () => {
    expect(pageWindow(6, 12)).toEqual([1, '…', 5, 6, 7, '…', 12]);
    expect(pageWindow(1, 12)).toEqual([1, 2, 3, 4, '…', 12]);
    expect(pageWindow(12, 12)).toEqual([1, '…', 9, 10, 11, 12]);
  });
});

describe('Pagination', () => {
  it('renders nothing for a single page', () => {
    const { container } = render(<Pagination page={1} pageCount={1} onChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('marks the current page, disables previous on page 1, and reports changes', async () => {
    const onChange = vi.fn();
    render(<Pagination page={1} pageCount={4} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onChange).toHaveBeenLastCalledWith(2);
    await userEvent.click(screen.getByRole('button', { name: 'Page 4' }));
    expect(onChange).toHaveBeenLastCalledWith(4);
  });

  it('disables next on the last page', () => {
    render(<Pagination page={4} pageCount={4} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
  });
});
