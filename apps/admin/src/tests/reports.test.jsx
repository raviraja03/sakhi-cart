import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import ReportsPage from '../modules/reports/ReportsPage.jsx';
import { presetRange } from '../modules/reports/periods.js';
import { mockApi, renderWithApp } from './render.jsx';

const list = [{ key: 'sales', title: 'Sales by day', columns: [] }];
const report = { key: 'sales', title: 'Sales by day', period: { from: '2026-12-01', to: '2026-12-02' }, columns: [{ key: 'date', label: 'Date', type: 'text' }, { key: 'gross', label: 'Order value', type: 'money' }], rows: [{ date: '2026-12-01', gross: 150000 }, { date: '2026-12-02', gross: 50000 }], totals: { gross: 200000 }, summary: null, truncated: false };

describe('reports module', () => {
  it('shows the report with a totals row and export buttons only with reports.export', async () => {
    mockApi({ 'GET /admin/reports': () => ({ data: list }), 'GET /admin/reports/sales': () => ({ data: report }) });
    const { unmount } = renderWithApp(<ReportsPage />, { permissions: ['reports.view'], route: '/reports?from=2026-12-01&to=2026-12-02' });
    expect(await screen.findByText('₹2,000')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'CSV' })).not.toBeInTheDocument();
    unmount();
    mockApi({ 'GET /admin/reports': () => ({ data: list }), 'GET /admin/reports/sales': () => ({ data: report }) });
    renderWithApp(<ReportsPage />, { permissions: ['reports.view', 'reports.export'], route: '/reports?from=2026-12-01&to=2026-12-02' });
    expect(await screen.findByRole('button', { name: 'Excel' })).toBeInTheDocument();
  });

  it('computes Indian financial-year and calendar periods', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(presetRange('year', now)).toEqual({ from: '2026-04-01', to: '2026-12-15' });
    expect(presetRange('year', new Date('2027-02-10T12:00:00Z'))).toEqual({ from: '2026-04-01', to: '2027-02-10' });
    expect(presetRange('lastMonth', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-15' });
  });
});
