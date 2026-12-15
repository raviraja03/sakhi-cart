import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CategoriesPage from '../modules/categories/CategoriesPage.jsx';
import { mockApi, renderWithApp } from './render.jsx';

const tree = [{
  id: 'c1', name: 'Home Decor', slug: 'home-decor', sortOrder: 1, isActive: true, productCount: 3, onSaleCount: 2, imageUrl: null,
  subcategories: [{ id: 'c2', parentId: 'c1', name: 'Cushions', slug: 'home-decor-cushions', sortOrder: 1, isActive: false, productCount: 1, onSaleCount: 0 }],
}];

describe('categories module', () => {
  it('shows categories with their subcategories, visibility and images', async () => {
    mockApi({ 'GET /admin/categories': () => ({ data: tree }), 'GET /admin/regions': () => ({ data: [] }) });
    renderWithApp(<CategoriesPage />, { permissions: ['categories.manage'], route: '/categories' });
    expect(await screen.findByRole('rowheader', { name: /Home Decor/ })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Cushions/ })).toBeInTheDocument();
    expect(screen.getByText('Hidden')).toBeInTheDocument();
    expect(screen.getByLabelText('Image for Home Decor')).toBeInTheDocument();
  });

  it('validates the form and creates a subcategory under its parent', async () => {
    const calls = mockApi({ 'GET /admin/categories': () => ({ data: tree }), 'GET /admin/regions': () => ({ data: [] }), 'POST /admin/categories': () => [201, { data: { id: 'c3' } }] });
    renderWithApp(<CategoriesPage />, { permissions: ['categories.manage'], route: '/categories' });
    await userEvent.click(await screen.findByRole('button', { name: 'Subcategory' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Web address/), 'Bad Slug');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('At least 2 characters.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Lowercase letters/)).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText(/Web address/));
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Throws');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /admin/categories')?.body).toMatchObject({ name: 'Throws', parentId: 'c1', isActive: true }));
  });
});
