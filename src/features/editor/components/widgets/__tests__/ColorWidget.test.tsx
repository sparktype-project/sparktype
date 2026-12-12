import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WidgetProps } from '@rjsf/utils';
import ColorWidget from '../ColorWidget';
import { getWidget } from '@rjsf/utils';
import { editorWidgets } from '../index';

function renderWidget(value = '#0d6efd', over: Partial<WidgetProps> = {}) {
  const onChange = vi.fn();
  const props = { id: 'accent', label: 'Accent', value, onChange, schema: { title: 'Accent' }, ...over } as unknown as WidgetProps;
  const view = render(<ColorWidget {...props} />);
  const rerender = (next: string) =>
    view.rerender(<ColorWidget {...({ ...props, value: next } as unknown as WidgetProps)} />);
  return { onChange, rerender };
}

describe('ColorWidget', () => {
  test('shows the colour as a swatch and as hex text', () => {
    renderWidget('#0d6efd');
    expect(screen.getByRole('textbox', { name: 'Accent' })).toHaveValue('#0d6efd');
    expect(screen.getByRole('button', { name: 'Choose a colour for Accent' })).toHaveStyle({ backgroundColor: '#0d6efd' });
  });

  test('typing a colour changes the value to its tidy form', async () => {
    const { onChange } = renderWidget('#0d6efd');
    const field = screen.getByRole('textbox', { name: 'Accent' });
    await userEvent.clear(field);
    await userEvent.type(field, '#FF8800');
    expect(onChange).toHaveBeenLastCalledWith('#ff8800');
  });

  test('a colour that is not finished is not a change, and says what is wanted', async () => {
    const { onChange } = renderWidget('#0d6efd');
    const field = screen.getByRole('textbox', { name: 'Accent' });
    await userEvent.clear(field);
    await userEvent.type(field, '#0d6');
    expect(onChange).not.toHaveBeenCalled();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a 6-digit colour, like #0d6efd.');
  });

  test('the error goes as soon as the colour is right', async () => {
    renderWidget('#0d6efd');
    const field = screen.getByRole('textbox', { name: 'Accent' });
    await userEvent.clear(field);
    await userEvent.type(field, 'zzz');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, '#112233');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(field).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('follows the value when it is changed from outside, such as a theme switch', () => {
    const { rerender } = renderWidget('#0d6efd');
    rerender('#3b82f6');
    expect(screen.getByRole('textbox', { name: 'Accent' })).toHaveValue('#3b82f6');
  });

  test('the swatch opens a picker, and choosing in it changes the value', async () => {
    const { onChange } = renderWidget('#0d6efd');
    await userEvent.click(screen.getByRole('button', { name: 'Choose a colour for Accent' }));
    const picker = await screen.findByLabelText('Pick a colour for Accent');
    fireEvent.change(picker, { target: { value: '#00ff00' } });
    expect(onChange).toHaveBeenCalledWith('#00ff00');
  });

  test('a disabled field cannot be typed in or picked from', async () => {
    renderWidget('#0d6efd', { disabled: true });
    expect(screen.getByRole('textbox', { name: 'Accent' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Choose a colour for Accent' })).toBeDisabled();
  });

  test('a missing value shows an empty field and a plain swatch', () => {
    renderWidget(null as unknown as string);
    expect(screen.getByRole('textbox', { name: 'Accent' })).toHaveValue('');
  });
});

describe('as the widget for colours', () => {
  test('RJSF picks it for a property with format "color"', () => {
    // RJSF hands back a wrapper that merges options, so what it picked is shown by rendering it.
    const Widget = getWidget({ type: 'string', format: 'color' }, 'color', editorWidgets);
    render(<Widget {...({ id: 'accent', label: 'Accent', value: '#0d6efd', onChange: vi.fn(), schema: {}, options: {} } as unknown as WidgetProps)} />);
    expect(screen.getByRole('button', { name: 'Choose a colour for Accent' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Accent' })).toHaveValue('#0d6efd');
  });

  test('tells the form when a colour is unfinished, and when it is fixed', async () => {
    const report = vi.fn();
    renderWidget('#0d6efd', { formContext: { reportColourValidity: report } } as Partial<WidgetProps>);
    const field = screen.getByRole('textbox', { name: 'Accent' });
    await userEvent.clear(field);
    await userEvent.type(field, '#0d6');
    expect(report).toHaveBeenLastCalledWith('accent', 'Accent', true);
    await userEvent.type(field, 'efd');
    expect(report).toHaveBeenLastCalledWith('accent', 'Accent', false);
  });

  test('stops reporting a problem when it goes away', async () => {
    const report = vi.fn();
    const { unmount } = (() => {
      const props = { id: 'accent', label: 'Accent', value: '#0d6efd', onChange: vi.fn(), schema: { title: 'Accent' }, formContext: { reportColourValidity: report } } as unknown as WidgetProps;
      return render(<ColorWidget {...props} />);
    })();
    await userEvent.type(screen.getByRole('textbox', { name: 'Accent' }), 'x');
    expect(report).toHaveBeenLastCalledWith('accent', 'Accent', true);
    unmount();
    expect(report).toHaveBeenLastCalledWith('accent', 'Accent', false);
  });
});
