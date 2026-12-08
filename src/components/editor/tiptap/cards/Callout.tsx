import { useState, type CSSProperties } from 'react';
import { Node } from '@tiptap/core';
import {
  NodeViewContent,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { Popover, PopoverContent, PopoverTrigger } from '@/core/components/ui/popover';
import { CardView } from './CardView';
import { CardToolbar, CardToolbarButton, CardToolbarSeparator } from './CardToolbar';
import { ColorSetting, SettingsPanel, ToggleSetting } from './SettingsPanel';
import {
  DEFAULT_CALLOUT_COLOR,
  DEFAULT_CALLOUT_EMOJI,
  NO_CALLOUT_EMOJI,
  resolveCalloutColor,
} from './constants';
import { createContainerDirective, renderContainerDirective } from './directives';
import { usePalette } from './usePalette';

const NODE_NAME = 'callout';

/** A small fixed picker list; no dependency and enough for callout icons. */
const CALLOUT_EMOJI = [
  '💡',
  '⚠️',
  '📌',
  '✅',
  '❌',
  'ℹ️',
  '🔥',
  '⭐',
  '🎉',
  '📝',
  '🔔',
  '🚀',
  '💬',
  '❗',
  '❓',
  '👋',
  '👍',
  '🙌',
  '🧠',
  '📣',
  '🛠️',
  '⏰',
  '🎯',
  '🌱',
] as const;

const directive = createContainerDirective(NODE_NAME);

/**
 * Normalise a stored emoji value. The attribute defaults to 💡; `''` and the
 * token `none` both mean "no emoji". The token is used because the shared
 * directive serializer omits empty attribute values by contract.
 */
function readEmoji(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  const emoji = String(value);

  return emoji === NO_CALLOUT_EMOJI ? '' : emoji;
}

/** The stored form of an emoji: default omitted, none as the `none` token. */
function renderEmojiAttr(emoji: string): string | undefined {
  if (emoji === '') {
    return NO_CALLOUT_EMOJI;
  }

  return emoji === DEFAULT_CALLOUT_EMOJI ? undefined : emoji;
}

/** The colour token a node renders with, falling back to the default. */
function calloutColorOf(attrs: Record<string, unknown> | undefined): string {
  return resolveCalloutColor(attrs?.color, DEFAULT_CALLOUT_COLOR);
}

export function CalloutNodeView(props: ReactNodeViewProps<HTMLDivElement>) {
  const { node, updateAttributes, selected, extension } = props;
  const siteId = (extension.options.siteId as string | undefined) ?? '';
  const palette = usePalette(siteId);
  const color = calloutColorOf(node.attrs);
  const paletteEntry = palette.find((entry) => entry.name === color);
  const colorOptions = palette.map((entry) => ({
    name: entry.name,
    label: entry.label,
    swatch: { bg: entry.bg, border: entry.border },
  }));
  const cardStyle = paletteEntry
    ? ({
        '--callout-editor-bg': paletteEntry.bg,
        '--callout-editor-fg': paletteEntry.fg,
      } as CSSProperties)
    : undefined;
  const emoji = readEmoji(node.attrs.emoji);
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <CardView
      selected={selected}
      label="Callout"
      toolbar={
        <CardToolbar>
          <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="callout-card__emoji-button"
                aria-label="Choose callout emoji"
                title="Choose callout emoji"
              >
                {emoji || <span aria-hidden="true">＋</span>}
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="callout-emoji-picker">
              <div className="callout-emoji-picker__grid" role="group" aria-label="Callout emoji">
                {CALLOUT_EMOJI.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="callout-emoji-picker__option"
                    aria-label={`Use ${option} as the callout emoji`}
                    aria-pressed={option === emoji}
                    onClick={() => {
                      updateAttributes({ emoji: option });
                      setPickerOpen(false);
                    }}
                  >
                    {option}
                  </button>
                ))}
                <button
                  type="button"
                  className="callout-emoji-picker__option callout-emoji-picker__option--none"
                  aria-label="Use no callout emoji"
                  aria-pressed={emoji === ''}
                  onClick={() => {
                    updateAttributes({ emoji: '' });
                    setPickerOpen(false);
                  }}
                >
                  None
                </button>
              </div>
            </PopoverContent>
          </Popover>
          <CardToolbarSeparator />
          <CardToolbarButton
            icon={<span aria-hidden="true">✕</span>}
            label="Remove emoji"
            disabled={emoji === ''}
            onClick={() => updateAttributes({ emoji: '' })}
          />
        </CardToolbar>
      }
      settings={
        <SettingsPanel>
          <ToggleSetting
            label="Show emoji"
            checked={emoji !== ''}
            onChange={(checked) =>
              updateAttributes({ emoji: checked ? DEFAULT_CALLOUT_EMOJI : '' })
            }
          />
          <ColorSetting
            label="Background"
            options={colorOptions}
            value={color}
            onChange={(name) => updateAttributes({ color: name })}
          />
        </SettingsPanel>
      }
    >
      <div
        className={`sparktype-callout sparktype-color--${color} callout-card callout-card--${color}`}
        style={cardStyle}
      >
        {emoji ? (
          <span className="sparktype-callout__emoji" contentEditable={false} aria-hidden="true">
            {emoji}
          </span>
        ) : null}
        <NodeViewContent as="div" className="sparktype-callout__body" />
      </div>
    </CardView>
  );
}

export const Callout = Node.create({
  name: NODE_NAME,
  group: 'block',
  content: 'paragraph',
  defining: true,
  isolating: true,
  draggable: true,

  addOptions() {
    return { siteId: '' };
  },

  addAttributes() {
    return {
      color: { default: DEFAULT_CALLOUT_COLOR },
      emoji: { default: DEFAULT_CALLOUT_EMOJI },
      /** Opening fence length, kept so nested containers re-serialize byte-for-byte. */
      fence: { default: 3, renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-callout]',
        getAttrs: (element) => ({
          color: element.getAttribute('data-color') ?? DEFAULT_CALLOUT_COLOR,
          emoji: element.getAttribute('data-emoji') ?? DEFAULT_CALLOUT_EMOJI,
          fence: Number(element.getAttribute('data-fence')) || 3,
        }),
      },
    ];
  },

  renderHTML() {
    return ['div', { 'data-callout': 'true' }, 0];
  },

  markdownTokenName: directive.markdownTokenName,
  markdownTokenizer: directive.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = directive.tokenFor(token, helpers);
    const color = parsed.attrs.color;
    const emoji = parsed.attrs.emoji;

    return helpers.createNode(
      NODE_NAME,
      {
        color: color ? color : DEFAULT_CALLOUT_COLOR,
        emoji: emoji === undefined ? DEFAULT_CALLOUT_EMOJI : readEmoji(emoji),
        fence: parsed.fence,
      },
      parsed.content,
    );
  },

  renderMarkdown: (node, helpers) => {
    const attrs = node.attrs ?? {};
    const color = calloutColorOf(attrs);

    return renderContainerDirective(
      NODE_NAME,
      {
        color: color === DEFAULT_CALLOUT_COLOR ? undefined : color,
        emoji: renderEmojiAttr(readEmoji(attrs.emoji)),
      },
      helpers.renderChildren(node.content ?? [], '\n\n'),
      Number(attrs.fence ?? 3),
    );
  },

  addNodeView() {
    // Show the card chrome while the cursor is inside the card, not only for a
    // node selection: a content card is edited by typing into it.
    return ReactNodeViewRenderer(CalloutNodeView, { selectedOnTextSelection: true });
  },
});
