import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { AddressField } from '../AddressField';
import type { SlugAvailability } from '../useSlugAvailability';

function renderField(availability: SlugAvailability, value = 'harbour-cafe') {
  const onChange = vi.fn();
  render(
    <AddressField value={value} onChange={onChange} availability={availability} />,
  );
  return { onChange };
}

describe('AddressField', () => {
  test('labels the input and shows the fixed cloud domain', () => {
    renderField({ state: 'available' });

    expect(screen.getByLabelText('Address')).toHaveValue('harbour-cafe');
    expect(screen.getByText('.sparktype.site')).toBeInTheDocument();
  });

  test('checks with a polite status line', () => {
    renderField({ state: 'checking' });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Checking harbour-cafe.sparktype.site',
    );
  });

  test('says an available address is available', () => {
    renderField({ state: 'available' });

    expect(screen.getByRole('status')).toHaveTextContent(
      'harbour-cafe.sparktype.site is available',
    );
  });

  test('a taken address offers the suggestion as a button that applies it', async () => {
    const user = userEvent.setup();
    const { onChange } = renderField({ state: 'taken', suggestion: 'harbour-cafe-2' });

    expect(screen.getByRole('status')).toHaveTextContent('harbour-cafe is taken. Try');
    await user.click(screen.getByRole('button', { name: 'harbour-cafe-2' }));

    expect(onChange).toHaveBeenCalledWith('harbour-cafe-2');
  });

  test('a taken address without a suggestion still explains what to do', () => {
    renderField({ state: 'taken' });

    expect(screen.getByRole('status')).toHaveTextContent('harbour-cafe is taken. Try another address.');
  });

  test('too short marks the input invalid and says the minimum', () => {
    renderField({ state: 'too_short' }, 'ab');

    expect(screen.getByLabelText('Address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Use at least 3 characters.');
  });

  test('invalid says which characters work', () => {
    renderField({ state: 'invalid' }, 'Bad Slug');

    expect(screen.getByLabelText('Address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Use lowercase letters, numbers and hyphens.',
    );
  });

  test('reserved says the address is not available', () => {
    renderField({ state: 'reserved' });

    expect(screen.getByLabelText('Address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('status')).toHaveTextContent("That address isn't available.");
  });

  test('a failed check is quiet and does not block the person', () => {
    renderField({ state: 'error' });

    expect(screen.getByLabelText('Address')).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByRole('status')).toHaveTextContent(
      "We couldn't check this address. You can still continue.",
    );
  });

  test('typing is lowercased before it reaches the form', () => {
    const { onChange } = renderField({ state: 'available' });

    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Harbour Cafe' } });

    expect(onChange).toHaveBeenCalledWith('harbour cafe');
  });

  test('the input points at the status line for screen readers', () => {
    renderField({ state: 'available' });

    const describedBy = screen.getByLabelText('Address').getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toBe(screen.getByRole('status'));
  });

  test('idle shows no status line', () => {
    renderField({ state: 'idle' }, '');

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
