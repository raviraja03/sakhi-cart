import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { sellerLinksFor } from '../catalogue/PortalShell.jsx';
import { ENTRY_STATUS, ORDER_STATUS, PAYOUT_STATUS, RETURN_STATUS, SETTLEMENT_STATUS, SHIPMENT_STATUS, TODO_TEXT } from './portalLabels.js';
import SalesChart from './SalesChart.jsx';

const OWNER = { role: 'OWNER', status: 'ACTIVE', permissions: ['seller_products.manage', 'seller_inventory.manage', 'seller_orders.manage', 'seller_finance.view', 'seller_profile.manage'] };

describe('seller portal navigation follows the role (the API enforces the same rules)', () => {
  it('shows every area to an active owner', () => {
    expect(sellerLinksFor(OWNER).map((l) => l.text ?? l.textKey)).toEqual(['Home', 'Orders', 'Returns', 'Products', 'Stock', 'gi.nav', 'Earnings', 'Reports', 'Store profile', 'Application']);
  });

  it('hides money, profile and the application from staff', () => {
    const staff = { role: 'STAFF', status: 'ACTIVE', permissions: ['seller_orders.manage'] };
    expect(sellerLinksFor(staff).map((l) => l.text)).toEqual(['Home', 'Orders', 'Returns', 'Reports']);
  });

  it('shows only the application until the seller is approved', () => {
    expect(sellerLinksFor({ ...OWNER, status: 'PENDING', permissions: [] }).map((l) => l.text)).toEqual(['Application']);
  });
});

describe('status labels', () => {
  it('has words and an icon for every status the API can return (never colour alone)', () => {
    const all = [
      [ORDER_STATUS, ['PENDING', 'ACCEPTED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED']],
      [SHIPMENT_STATUS, ['PENDING', 'LABEL_CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RTO_INITIATED', 'RTO_DELIVERED', 'CANCELLED']],
      [RETURN_STATUS, ['REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED', 'CLOSED']],
      [ENTRY_STATUS, ['PENDING', 'ELIGIBLE', 'SETTLED', 'VOID']],
      [SETTLEMENT_STATUS, ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PROCESSING', 'PAID', 'FAILED']],
      [PAYOUT_STATUS, ['INITIATED', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED']],
    ];
    for (const [labels, codes] of all) {
      for (const code of codes) {
        expect(labels[code]?.label, code).toBeTruthy();
        expect(labels[code]?.icon, code).toBeTruthy();
      }
    }
  });

  it('writes to-do items as plain sentences with the right plural', () => {
    expect(TODO_TEXT['new-orders'](1)).toBe('1 new order to confirm');
    expect(TODO_TEXT['new-orders'](3)).toBe('3 new orders to confirm');
    expect(TODO_TEXT.returns(2)).toBe('2 returns need your answer');
  });
});

describe('sales overview chart', () => {
  const days = Array.from({ length: 30 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, salesMinor: i === 9 ? 249900 : 0, orders: i === 9 ? 2 : 0 }));

  it('gives the numbers as text and as a table, not only as a picture', () => {
    render(<MemoryRouter><SalesChart days={days} totalMinor={249900} orders={2} /></MemoryRouter>);
    expect(screen.getByText(/Sales in the last 30 days: ₹2,499 from 2 orders\. Best day 10 November 2026/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(31);
    expect(within(table).getByText('₹2,499')).toBeInTheDocument();
  });

  it('says so when there are no sales yet', () => {
    render(<SalesChart days={days.map((d) => ({ ...d, salesMinor: 0, orders: 0 }))} totalMinor={0} orders={0} />);
    expect(screen.getByText(/No sales yet\./)).toBeInTheDocument();
  });
});
