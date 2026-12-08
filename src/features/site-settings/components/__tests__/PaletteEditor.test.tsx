import { describe, expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PaletteColor } from '@/core/types';
import { deriveBorder } from '@/core/services/palette.service';
import { PaletteEditor } from '../PaletteEditor';

const white: PaletteColor = {
  name: 'white',
  label: 'White',
  bg: '#ffffff',
  fg: '#1f2937',
  border: '#e5e7eb',
};

const blue: PaletteColor = {
  name: 'blue',
  label: 'Blue',
  bg: '#e8f1fd',
  fg: '#123a63',
  border: '#b6d4f5',
};

const themePalette = [white, blue];

describe('PaletteEditor', () => {
  test('adding a custom colour reports the contrast text colour', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <PaletteEditor palette={themePalette} themePalette={themePalette} onChange={onChange} />,
    );

    await user.type(screen.getByLabelText('Colour name'), 'brand');
    fireEvent.change(screen.getByLabelText('Colour'), { target: { value: '#336699' } });
    await user.click(screen.getByRole('button', { name: 'Add colour' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith([
      {
        name: 'brand',
        label: 'Brand',
        bg: '#336699',
        fg: '#ffffff',
        border: deriveBorder('#336699'),
      },
    ]);
  });

  test('an invalid name shows an error and does not call onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <PaletteEditor palette={themePalette} themePalette={themePalette} onChange={onChange} />,
    );

    await user.type(screen.getByLabelText('Colour name'), 'Brand Blue');
    fireEvent.change(screen.getByLabelText('Colour'), { target: { value: '#336699' } });
    await user.click(screen.getByRole('button', { name: 'Add colour' }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/lowercase/i);
  });

  test('overriding a theme colour stores one entry with that name', () => {
    const onChange = vi.fn();

    render(
      <PaletteEditor palette={themePalette} themePalette={themePalette} onChange={onChange} />,
    );

    fireEvent.change(screen.getByLabelText('Change Blue background'), {
      target: { value: '#0000ff' },
    });

    expect(onChange).toHaveBeenCalledWith([
      {
        name: 'blue',
        label: 'Blue',
        bg: '#0000ff',
        fg: '#ffffff',
        border: deriveBorder('#0000ff'),
      },
    ]);
  });

  test('a theme colour generated from a mix cannot be overridden with the picker', () => {
    const accent: PaletteColor = {
      name: 'accent',
      label: 'Accent',
      bg: 'color-mix(in srgb, var(--color-primary, #0d6efd) 12%, #ffffff)',
      fg: 'color-mix(in srgb, var(--color-primary, #0d6efd) 80%, #000000)',
      border: 'color-mix(in srgb, var(--color-primary, #0d6efd) 40%, #ffffff)',
    };

    render(
      <PaletteEditor
        palette={[white, accent]}
        themePalette={[white, accent]}
        onChange={vi.fn()}
      />,
    );

    expect(screen.getByLabelText('Change Accent background')).toBeDisabled();
    expect(screen.getByText(/generated from the theme's primary colour/i)).toBeInTheDocument();
  });

  test('a theme colour cannot be removed, only reset', () => {
    const overriddenBlue: PaletteColor = {
      ...blue,
      bg: '#0000ff',
      fg: '#ffffff',
      border: deriveBorder('#0000ff'),
    };

    render(
      <PaletteEditor
        palette={[white, overriddenBlue]}
        themePalette={themePalette}
        onChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Remove Blue' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset Blue' })).toBeInTheDocument();
  });

  test('resetting an override removes the site entry', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const overriddenBlue: PaletteColor = {
      ...blue,
      bg: '#0000ff',
      fg: '#ffffff',
      border: deriveBorder('#0000ff'),
    };

    render(
      <PaletteEditor
        palette={[white, overriddenBlue]}
        themePalette={themePalette}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Reset Blue' }));

    expect(onChange).toHaveBeenCalledWith([]);
  });

  test('a custom colour can be removed', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const brand: PaletteColor = {
      name: 'brand',
      label: 'Brand',
      bg: '#336699',
      fg: '#ffffff',
      border: deriveBorder('#336699'),
    };

    render(
      <PaletteEditor
        palette={[...themePalette, brand]}
        themePalette={themePalette}
        onChange={onChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Remove Brand' }));

    expect(onChange).toHaveBeenCalledWith([]);
  });
});
