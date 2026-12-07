import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorContext, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { CardView } from '../CardView';
import { CardToolbar, CardToolbarButton, CardToolbarSeparator } from '../CardToolbar';
import {
  ColorSetting,
  SegmentedSetting,
  SettingsPanel,
  ToggleSetting,
} from '../SettingsPanel';
import { getCardExtensions } from '../index';

function SampleCard({
  selected,
  readOnly,
  settings = (
    <SettingsPanel>
      <ToggleSetting label="Emoji" checked={false} onChange={() => {}} />
    </SettingsPanel>
  ),
}: {
  selected: boolean;
  readOnly?: boolean;
  settings?: React.ReactNode;
}) {
  return (
    <CardView
      selected={selected}
      readOnly={readOnly}
      label="Callout"
      toolbar={
        <CardToolbar>
          <CardToolbarButton icon={<span aria-hidden="true">x</span>} label="Remove" onClick={() => {}} />
          <CardToolbarSeparator />
          <CardToolbarButton icon={<span aria-hidden="true">w</span>} label="Wide" active onClick={() => {}} />
        </CardToolbar>
      }
      settings={settings}
    >
      <p>Card body</p>
    </CardView>
  );
}

describe('CardView', () => {
  test('settings and toolbar are not rendered when not selected', () => {
    render(<SampleCard selected={false} />);

    expect(screen.getByText('Card body')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.queryByText('Emoji')).not.toBeInTheDocument();
  });

  test('selected card shows toolbar above and settings below the body', () => {
    render(<SampleCard selected />);

    const card = screen.getByRole('group', { name: 'Callout' });
    const toolbar = screen.getByRole('toolbar', { name: 'Callout tools' });
    const body = screen.getByText('Card body');
    const settings = screen.getByRole('region', { name: 'Callout settings' });

    expect(card).toHaveAttribute('data-card');
    expect(card).toHaveAttribute('data-selected', 'true');
    expect(toolbar).toBeInTheDocument();
    expect(settings).toBeInTheDocument();

    const toolbarPosition = toolbar.compareDocumentPosition(body);
    const settingsPosition = body.compareDocumentPosition(settings);
    expect(toolbarPosition & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(settingsPosition & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('read-only editor never renders toolbar or settings', () => {
    function ReadOnlyEditorCard() {
      const editor = useEditor({
        extensions: [StarterKit],
        content: '<p>hello</p>',
        editable: false,
        immediatelyRender: true,
      });

      if (!editor) {
        return null;
      }

      return (
        <EditorContext.Provider value={{ editor }}>
          <SampleCard selected />
        </EditorContext.Provider>
      );
    }

    render(<ReadOnlyEditorCard />);

    expect(screen.getByText('Card body')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.queryByText('Emoji')).not.toBeInTheDocument();
  });

  test('toolbar buttons expose their label and pressed state', () => {
    render(<SampleCard selected />);

    const remove = screen.getByRole('button', { name: 'Remove' });
    const wide = screen.getByRole('button', { name: 'Wide' });

    expect(remove).toHaveAttribute('aria-pressed', 'false');
    expect(wide).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('separator')).toBeInTheDocument();
  });

  test('ColorSetting calls onChange with the swatch name', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <ColorSetting
        label="Background"
        value="blue"
        onChange={onChange}
        options={[
          { name: 'blue', label: 'Blue', className: 'bg-blue-100' },
          { name: 'grey', label: 'Grey', className: 'bg-neutral-100' },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: 'Background: Blue' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Background: Grey' }));

    expect(onChange).toHaveBeenCalledWith('grey');
  });

  test('ToggleSetting reports the next checked state', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<ToggleSetting label="Loop" checked={false} onChange={onChange} />);

    await user.click(screen.getByRole('switch', { name: 'Loop' }));

    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('SegmentedSetting marks the current option and reports a change', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <SegmentedSetting
        label="Width"
        value="regular"
        onChange={onChange}
        options={[
          { value: 'regular', label: 'Regular' },
          { value: 'wide', label: 'Wide' },
        ]}
      />,
    );

    expect(screen.getByRole('button', { name: 'Regular' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Wide' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'Wide' }));

    expect(onChange).toHaveBeenCalledWith('wide');
  });

  test('getCardExtensions is the registration point for card nodes', () => {
    const names = getCardExtensions().map((extension) => extension.name);
    expect(names).toEqual(expect.arrayContaining(['gallery', 'callout', 'cta']));
    expect(
      Array.isArray(getCardExtensions({ siteId: 'site-1', collections: [{ id: 'news', name: 'News' }] })),
    ).toBe(true);
  });
});
