import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FormField from './FormField.jsx';
import Input from './Input.jsx';

describe('FormField', () => {
  it('links label and error to the control with ARIA', () => {
    render(
      <FormField label="Email" error="Enter a valid email" required>
        {(f) => <Input {...f} />}
      </FormField>,
    );
    const input = screen.getByLabelText(/email/i);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Enter a valid email');
  });

  it('shows the hint only when there is no error', () => {
    const { rerender } = render(
      <FormField label="PIN" hint="6 digits">
        {(f) => <Input {...f} />}
      </FormField>,
    );
    expect(screen.getByLabelText('PIN')).toHaveAccessibleDescription('6 digits');
    rerender(
      <FormField label="PIN" hint="6 digits" error="Too short">
        {(f) => <Input {...f} />}
      </FormField>,
    );
    expect(screen.getByLabelText('PIN')).toHaveAccessibleDescription('Too short');
  });
});
