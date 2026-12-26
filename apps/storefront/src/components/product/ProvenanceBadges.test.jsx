import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { isVerified } from '../../lib/provenance.js';
import ProvenanceBadges from './ProvenanceBadges.jsx';

describe('isVerified', () => {
  it('accepts only an explicit verified status or a true handmade flag', () => {
    expect(isVerified(true)).toBe(true);
    expect(isVerified({ status: 'verified' })).toBe(true);
    expect(isVerified({ status: 'unverified' })).toBe(false);
    expect(isVerified({ status: 'pending' })).toBe(false);
    expect(isVerified({ status: 'none' })).toBe(false);
    expect(isVerified(undefined)).toBe(false);
    expect(isVerified('verified')).toBe(false);
  });
});

describe('ProvenanceBadges', () => {
  it('shows only verified claims and never infers verification', () => {
    render(
      <ProvenanceBadges
        provenance={{
          handmade: true,
          odop: { status: 'unverified' },
          gi: { status: 'verified' },
          shg: { status: 'none' },
        }}
      />,
    );
    expect(screen.getByText('Handmade')).toBeInTheDocument();
    expect(screen.getByText('Verified GI')).toBeInTheDocument();
    expect(screen.queryByText('ODOP')).not.toBeInTheDocument();
    expect(screen.queryByText('SHG')).not.toBeInTheDocument();
  });

  it('renders nothing when nothing is verified', () => {
    const { container } = render(<ProvenanceBadges provenance={{ odop: { status: 'unverified' } }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('caps the number of badges with `max`', () => {
    render(
      <ProvenanceBadges
        max={2}
        provenance={{
          handmade: true,
          odop: { status: 'verified' },
          gi: { status: 'verified' },
          shg: { status: 'verified' },
        }}
      />,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});
