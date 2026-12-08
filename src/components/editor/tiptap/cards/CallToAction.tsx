import { useEffect, useId, useState, type CSSProperties } from 'react';
import { Node } from '@tiptap/core';
import {
  NodeViewContent,
  ReactNodeViewRenderer,
  type ReactNodeViewProps,
} from '@tiptap/react';
import { Input } from '@/core/components/ui/input';
import { getActiveImageService } from '@/core/services/images/images.service';
import { useAppStore } from '@/core/state/useAppStore';
import { isValidCtaHref, sanitizeCtaHref } from '@/core/services/renderer/cardHandlers/cta';
import type { ImageRef, PaletteColor } from '@/core/types';
import { inferImageRefFromSource } from '../helpers';
import { CardView } from './CardView';
import { CardToolbar } from './CardToolbar';
import { ColorSetting, SegmentedSetting, SettingsPanel, ToggleSetting } from './SettingsPanel';
import { DEFAULT_CTA_COLOR, resolveCalloutColor } from './constants';
import { createContainerDirective, renderContainerDirective } from './directives';
import { usePalette } from './usePalette';

const NODE_NAME = 'cta';

function paletteColorOptions(palette: PaletteColor[]) {
  return palette.map((entry) => ({
    name: entry.name,
    label: entry.label,
    swatch: { bg: entry.bg, border: entry.border },
  }));
}

/** Paint the editor card from the real palette values; content stores the name. */
function paletteCardStyle(entry: PaletteColor | undefined): CSSProperties | undefined {
  if (!entry) {
    return undefined;
  }

  return {
    '--callout-editor-bg': entry.bg,
    '--callout-editor-fg': entry.fg,
  } as CSSProperties;
}

const LAYOUT_OPTIONS = [
  { value: 'minimal', label: 'Minimal' },
  { value: 'immersive', label: 'Immersive' },
];

const ALIGN_OPTIONS = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
];

const BUTTON_COLOR_OPTIONS = [
  { value: 'accent', label: 'Accent' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

type CtaAttrs = Record<string, unknown>;

const directive = createContainerDirective(NODE_NAME);

function readString(attrs: CtaAttrs, key: string, fallback = ''): string {
  const value = attrs[key];

  return typeof value === 'string' ? value : fallback;
}

function readLayout(attrs: CtaAttrs): string {
  return readString(attrs, 'layout') === 'minimal' ? 'minimal' : 'immersive';
}

function readAlign(attrs: CtaAttrs): string {
  return readString(attrs, 'align') === 'center' ? 'center' : 'left';
}

function readButtonColor(attrs: CtaAttrs): string {
  const value = readString(attrs, 'buttonColor', 'accent');

  return value === 'dark' || value === 'light' ? value : 'accent';
}

/** Resolve a stored image through the same image service SparktypeImage uses. */
function useCtaImageUrl(src: string, imageRef: ImageRef | null, siteId?: string): string {
  const [displayUrl, setDisplayUrl] = useState(src);

  useEffect(() => {
    let cancelled = false;

    async function resolveDisplayUrl() {
      try {
        if (!src) {
          setDisplayUrl('');
          return;
        }

        if (!siteId) {
          setDisplayUrl(src);
          return;
        }

        const site = useAppStore.getState().getSiteById(siteId);

        if (!site) {
          setDisplayUrl(src);
          return;
        }

        const imageService = getActiveImageService(site.manifest);
        const ref = imageRef ?? inferImageRefFromSource(src, '', imageService.id);

        if (!ref) {
          setDisplayUrl(src);
          return;
        }

        const url = await imageService.getDisplayUrl(
          site.manifest,
          ref,
          { width: ref.width, height: ref.height },
          false,
        );

        if (!cancelled) {
          setDisplayUrl(url || src);
        }
      } catch {
        if (!cancelled) {
          setDisplayUrl(src);
        }
      }
    }

    void resolveDisplayUrl();

    return () => {
      cancelled = true;
    };
  }, [imageRef, siteId, src]);

  return displayUrl;
}

export interface CallToActionSettingsProps {
  attrs: CtaAttrs;
  onChange: (patch: CtaAttrs) => void;
  siteId?: string;
}

/**
 * Settings for a selected CTA. The URL field commits only safe values, so
 * `javascript:` and `data:` never reach the node attributes.
 */
export function CallToActionSettings({ attrs, onChange, siteId = '' }: CallToActionSettingsProps) {
  const palette = usePalette(siteId);
  const colorOptions = paletteColorOptions(palette);
  const urlId = useId();
  const urlHintId = useId();
  const imageId = useId();
  const [hrefDraft, setHrefDraft] = useState(readString(attrs, 'href'));
  const [hrefTouched, setHrefTouched] = useState(false);
  const [imageDraft, setImageDraft] = useState(readString(attrs, 'image'));

  const hrefInvalid = hrefDraft.trim() !== '' && !isValidCtaHref(hrefDraft);
  const target = readString(attrs, 'target') === '_blank' ? '_blank' : null;

  return (
    <SettingsPanel>
      <SegmentedSetting
        label="Layout"
        options={LAYOUT_OPTIONS}
        value={readLayout(attrs)}
        onChange={(layout) => onChange({ layout })}
      />
      <SegmentedSetting
        label="Alignment"
        options={ALIGN_OPTIONS}
        value={readAlign(attrs)}
        onChange={(align) => onChange({ align })}
      />
      <ColorSetting
        label="Background"
        options={colorOptions}
        value={resolveCalloutColor(attrs.color, DEFAULT_CTA_COLOR)}
        onChange={(color) => onChange({ color })}
      />
      <SegmentedSetting
        label="Button colour"
        options={BUTTON_COLOR_OPTIONS}
        value={readButtonColor(attrs)}
        onChange={(buttonColor) => onChange({ buttonColor })}
      />

      <div className="card-settings__row">
        <label htmlFor={urlId} className="card-settings__label">
          Button URL
        </label>
        <Input
          id={urlId}
          value={hrefDraft}
          placeholder="/page, https://… or mailto:…"
          aria-invalid={hrefInvalid ? true : undefined}
          aria-describedby={hrefInvalid ? urlHintId : undefined}
          onChange={(event) => {
            const value = event.target.value;
            setHrefDraft(value);

            if (value.trim() === '') {
              onChange({ href: '' });
              return;
            }

            if (isValidCtaHref(value)) {
              onChange({ href: value.trim() });
            }
          }}
          onBlur={() => setHrefTouched(true)}
        />
        {hrefTouched && hrefInvalid ? (
          <p id={urlHintId} className="card-settings__error">
            Use an http(s), mailto or a site path.
          </p>
        ) : null}
      </div>

      <ToggleSetting
        label="Open in new tab"
        checked={target === '_blank'}
        onChange={(checked) => onChange({ target: checked ? '_blank' : null })}
      />

      <div className="card-settings__row">
        <label htmlFor={imageId} className="card-settings__label">
          Image URL
        </label>
        <Input
          id={imageId}
          value={imageDraft}
          placeholder="assets/images/… or https://…"
          onChange={(event) => {
            const value = event.target.value;
            setImageDraft(value);
            onChange({ image: value.trim(), imageRef: null });
          }}
        />
      </div>
    </SettingsPanel>
  );
}

export function CallToActionNodeView(props: ReactNodeViewProps<HTMLDivElement>) {
  const { node, updateAttributes, selected, extension } = props;
  const attrs = (node.attrs ?? {}) as CtaAttrs;
  const siteId = extension.options.siteId as string | undefined;
  const palette = usePalette(siteId ?? '');
  const layout = readLayout(attrs);
  const align = readAlign(attrs);
  const color = resolveCalloutColor(attrs.color, DEFAULT_CTA_COLOR);
  const paletteEntry = palette.find((entry) => entry.name === color);
  const buttonColor = readButtonColor(attrs);
  const button = readString(attrs, 'button');
  const href = sanitizeCtaHref(readString(attrs, 'href'));
  const target = readString(attrs, 'target') === '_blank' ? '_blank' : null;
  const image = readString(attrs, 'image');
  const displayUrl = useCtaImageUrl(image, (attrs.imageRef as ImageRef | null) ?? null, siteId);

  const buttonClasses = `sparktype-cta__button sparktype-cta__button--${buttonColor}`;

  return (
    <CardView
      selected={selected}
      label="Call to action"
      toolbar={
        <CardToolbar>
          <Input
            aria-label="Button text"
            className="cta-toolbar__input"
            value={button}
            placeholder="Button text"
            onChange={(event) => updateAttributes({ button: event.target.value })}
          />
        </CardToolbar>
      }
      settings={
        <CallToActionSettings
          attrs={attrs}
          onChange={(patch) => updateAttributes(patch)}
          siteId={siteId}
        />
      }
    >
      <div
        className={`sparktype-cta sparktype-cta--${layout} sparktype-cta--align-${align} sparktype-color--${color} cta-card cta-card--${layout} cta-card--align-${align} callout-card--${color}`}
        style={paletteCardStyle(paletteEntry)}
      >
        {displayUrl ? (
          <img className="sparktype-cta__image" src={displayUrl} alt="" contentEditable={false} />
        ) : null}
        <NodeViewContent as="div" className="sparktype-cta__body" />
        {button ? (
          href ? (
            <a
              className={buttonClasses}
              href={href}
              target={target ?? undefined}
              rel={target === '_blank' ? 'noopener noreferrer' : undefined}
              contentEditable={false}
              onClick={(event) => event.preventDefault()}
            >
              {button}
            </a>
          ) : (
            <span className={buttonClasses} contentEditable={false}>
              {button}
            </span>
          )
        ) : null}
      </div>
    </CardView>
  );
}

export const CallToAction = Node.create({
  name: NODE_NAME,
  group: 'block',
  content: 'paragraph+',
  defining: true,
  isolating: true,
  draggable: true,

  addOptions() {
    return { siteId: '' };
  },

  addAttributes() {
    return {
      layout: { default: 'immersive' },
      align: { default: 'left' },
      color: { default: DEFAULT_CTA_COLOR },
      button: { default: '' },
      href: { default: '' },
      target: { default: null },
      buttonColor: { default: 'accent' },
      image: { default: '' },
      imageRef: {
        default: null,
        renderHTML: () => ({}),
        parseHTML: () => null,
      },
      /** Opening fence length, kept so nested containers re-serialize byte-for-byte. */
      fence: { default: 3, renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-cta]',
        getAttrs: (element) => ({
          layout: element.getAttribute('data-layout') ?? 'immersive',
          align: element.getAttribute('data-align') ?? 'left',
          color: element.getAttribute('data-color') ?? DEFAULT_CTA_COLOR,
          button: element.getAttribute('data-button') ?? '',
          href: element.getAttribute('data-href') ?? '',
          target: element.getAttribute('data-target'),
          buttonColor: element.getAttribute('data-button-color') ?? 'accent',
          image: element.getAttribute('data-image') ?? '',
          fence: Number(element.getAttribute('data-fence')) || 3,
        }),
      },
    ];
  },

  renderHTML() {
    return ['div', { 'data-cta': 'true' }, 0];
  },

  markdownTokenName: directive.markdownTokenName,
  markdownTokenizer: directive.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = directive.tokenFor(token, helpers);
    const attrs = parsed.attrs;
    const content =
      parsed.content.length > 0 ? parsed.content : [{ type: 'paragraph', content: [] }];

    return helpers.createNode(
      NODE_NAME,
      {
        layout: attrs.layout === 'minimal' ? 'minimal' : 'immersive',
        align: attrs.align === 'center' ? 'center' : 'left',
        color: attrs.color ? resolveCalloutColor(attrs.color, DEFAULT_CTA_COLOR) : DEFAULT_CTA_COLOR,
        button: attrs.button ?? '',
        href: attrs.href ?? '',
        target: attrs.target === '_blank' ? '_blank' : null,
        buttonColor:
          attrs.buttoncolor === 'dark' || attrs.buttoncolor === 'light' ? attrs.buttoncolor : 'accent',
        image: attrs.image ?? '',
        fence: parsed.fence,
      },
      content,
    );
  },

  renderMarkdown: (node, helpers) => {
    const attrs = (node.attrs ?? {}) as CtaAttrs;

    return renderContainerDirective(
      NODE_NAME,
      {
        layout: readLayout(attrs) === 'immersive' ? undefined : 'minimal',
        align: readAlign(attrs) === 'left' ? undefined : 'center',
        color:
          resolveCalloutColor(attrs.color, DEFAULT_CTA_COLOR) === DEFAULT_CTA_COLOR
            ? undefined
            : resolveCalloutColor(attrs.color, DEFAULT_CTA_COLOR),
        button: readString(attrs, 'button'),
        href: readString(attrs, 'href'),
        target: readString(attrs, 'target') === '_blank' ? '_blank' : undefined,
        buttoncolor: readButtonColor(attrs) === 'accent' ? undefined : readButtonColor(attrs),
        image: readString(attrs, 'image') || undefined,
      },
      helpers.renderChildren(node.content ?? [], '\n\n'),
      Number(attrs.fence ?? 3),
    );
  },

  addNodeView() {
    // Show the card chrome while the cursor is inside the card, not only for a
    // node selection: a content card is edited by typing into it.
    return ReactNodeViewRenderer(CallToActionNodeView, { selectedOnTextSelection: true });
  },
});
