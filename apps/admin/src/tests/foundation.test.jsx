import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { RequirePermission } from '../auth/Guards.jsx';
import { DataTable } from '../components/ui/data.jsx';
import { NAV, allowed } from '../layout/nav.js';
import { money, toPaise } from '../lib/format.js';
import { toQuery } from '../lib/api.js';
import { bucket } from '../modules/dashboard/trend.js';
import { renderWithApp } from './render.jsx';

const columns = [{ key: 'name', header: 'Name' }];

describe('admin foundation', () => {
  it('shows each module only to roles that hold its permission', () => {
    const visible = (perms) => NAV.filter((n) => allowed(n, perms)).map((n) => n.label);
    expect(visible([])).toEqual(['Dashboard']);
    expect(visible(['support.handle', 'customers.view'])).toEqual(['Dashboard', 'Customers', 'Support']);
    expect(visible(['products.view'])).not.toContain('GI verification');
    expect(visible(['products.view', 'products.verify_claims'])).toContain('GI verification');
  });

  it('guards a page by permission', () => {
    renderWithApp(<RequirePermission any={['orders.view']}><p>Orders</p></RequirePermission>, { permissions: ['cms.manage'] });
    expect(screen.getByText('You do not have access to this area')).toBeInTheDocument();
    expect(screen.queryByText('Orders')).not.toBeInTheDocument();
  });

  it('renders loading, error, empty and data states for server-paginated tables', () => {
    const { rerender } = renderWithApp(<DataTable columns={columns} query={{ isPending: true }} />);
    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    rerender(<DataTable columns={columns} query={{ isError: true, error: { message: 'Down' }, refetch: () => {} }} />);
    expect(screen.getByText('Down')).toBeInTheDocument();
    rerender(<DataTable columns={columns} query={{ data: { data: [], meta: {} } }} emptyTitle="No customers" />);
    expect(screen.getByText('No customers')).toBeInTheDocument();
    rerender(<DataTable columns={columns} query={{ data: { data: [{ id: 1, name: 'Meena' }], meta: { pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 } } } }} />);
    expect(screen.getByRole('rowheader', { name: 'Meena' })).toBeInTheDocument();
    expect(screen.getByText('1–1 of 1')).toBeInTheDocument();
  });

  it('formats money and parses rupees', () => {
    expect(money(150000)).toBe('₹1,500');
    expect(toPaise('1,299.50')).toBe(129950);
    expect(toQuery({ status: ['A', 'B'], q: '', page: 2 })).toBe('status=A&status=B&page=2');
  });

  it('groups a year of daily sales into months', () => {
    const days = Array.from({ length: 365 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), salesMinor: 100, orders: 1 }));
    const months = bucket(days);
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ date: '2026-01', salesMinor: 3100, orders: 31 });
    expect(bucket(days.slice(0, 30))).toHaveLength(30);
  });
});
