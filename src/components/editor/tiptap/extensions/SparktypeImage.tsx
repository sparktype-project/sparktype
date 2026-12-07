import { useEffect, useId, useState } from 'react';
import Image from '@tiptap/extension-image';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { Link2, Replace, Trash2 } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { getActiveImageService } from '@/core/services/images/images.service';
import { useAppStore } from '@/core/state/useAppStore';
import type { ImageRef } from '@/core/types';
import { CardToolbar, CardToolbarButton } from '../cards/CardToolbar';
import { CardView } from '../cards/CardView';
import { SegmentedSetting, SettingsPanel } from '../cards/SettingsPanel';
import {
  DEFAULT_FIGURE_WIDTH,
  FIGURE_WIDTH_OPTIONS,
  createFigureTokenizer,
  isFigureToken,
  isImageMediaLine,
  normalizeFigureWidth,
  readFigureToken,
  sanitizeFigureHref,
  serializeFigure,
  type FigureWidth,
} from '../cards/Figure';
import { inferImageRefFromSource, parseImageRef } from '../helpers';

interface SparktypeImageOptions {
  siteId?: string;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sparktypeImageCard: {
      /** Set the image width preset; wraps the image in `:::figure` unless `regular`. */
      setImageWidth: (width: FigureWidth) => ReturnType;
      /** Set the plain-text caption; an empty value clears it. */
      setImageCaption: (caption: string) => ReturnType;
      /**
       * Set the image link. Rejects anything that is not http, https, mailto or
       * a site-relative path, leaving the current value unchanged.
       */
      setImageHref: (href: string) => ReturnType;
    };
  }
}

/** `![alt](src "title")` — the plain image line, also the figure body's first line. */
const IMAGE_LINE_PATTERN = /^!\[([^\]]*)\]\(\s*(<[^>\s]*>|[^\s)]+?)\s*(?:"([^"]*)")?\s*\)$/;

interface ParsedImageLine {
  src: string;
  alt: string;
  title: string | null;
}

function parseImageMediaLine(line: string): ParsedImageLine | null {
  const match = IMAGE_LINE_PATTERN.exec(line.trim());

  if (!match) {
    return null;
  }

  const rawSrc = match[2];
  const src = rawSrc.startsWith('<') && rawSrc.endsWith('>') ? rawSrc.slice(1, -1) : rawSrc;

  return {
    src,
    alt: match[1] ?? '',
    title: match[3] ?? null,
  };
}

function SparktypeImageView(props: ReactNodeViewProps<HTMLDivElement>) {
  const { node, selected, updateAttributes, editor, extension } = props;
  const siteId = extension.options.siteId as string | undefined;
  const [displayUrl, setDisplayUrl] = useState<string>(node.attrs.src as string);
  const [hrefDraft, setHrefDraft] = useState<string>((node.attrs.href as string) ?? '');
  const [hrefError, setHrefError] = useState(false);
  const altId = useId();
  const hrefId = useId();

  const src = (node.attrs.src as string) || '';
  const alt = (node.attrs.alt as string) || '';
  const caption = (node.attrs.caption as string) || '';
  const width = normalizeFigureWidth(node.attrs.width);
  const href = (node.attrs.href as string) || '';

  useEffect(() => {
    setHrefDraft(href);
    setHrefError(false);
  }, [href]);

  useEffect(() => {
    let cancelled = false;

    async function resolveDisplayUrl() {
      try {
        const fallbackSrc = node.attrs.src as string;
        const fallbackAlt = (node.attrs.alt as string) || '';
        let imageRef = (node.attrs.imageRef as ImageRef | null) ?? parseImageRef(fallbackSrc, fallbackAlt);

        if (!siteId) {
          setDisplayUrl(fallbackSrc);
          return;
        }

        const site = useAppStore.getState().getSiteById(siteId);
        if (!site) {
          setDisplayUrl(fallbackSrc);
          return;
        }

        const imageService = getActiveImageService(site.manifest);
        imageRef ??= inferImageRefFromSource(fallbackSrc, fallbackAlt, imageService.id);

        if (!imageRef) {
          setDisplayUrl(fallbackSrc);
          return;
        }

        const url = await imageService.getDisplayUrl(
          site.manifest,
          imageRef,
          {
            width: imageRef.width,
            height: imageRef.height,
          },
          false,
        );

        if (!cancelled) {
          setDisplayUrl(url || fallbackSrc);
        }
      } catch {
        if (!cancelled) {
          setDisplayUrl(node.attrs.src as string);
        }
      }
    }

    void resolveDisplayUrl();

    return () => {
      cancelled = true;
    };
  }, [node.attrs.alt, node.attrs.imageRef, node.attrs.src, siteId]);

  function commitHref() {
    const applied = editor.commands.setImageHref(hrefDraft);
    setHrefError(!applied);

    if (applied) {
      setHrefDraft(sanitizeFigureHref(hrefDraft) ?? '');
    }
  }

  return (
    <CardView
      selected={selected}
      readOnly={!editor.isEditable}
      label="Image"
      toolbar={
        <CardToolbar>
          <CardToolbarButton
            icon={<Replace className="h-4 w-4" />}
            label="Replace image"
            onClick={() => editor.commands.requestImageUpload?.()}
          />
          <CardToolbarButton
            icon={<Link2 className="h-4 w-4" />}
            label={href ? 'Edit link' : 'Add link'}
            active={Boolean(href)}
            onClick={() => document.getElementById(hrefId)?.focus()}
          />
          <CardToolbarButton
            icon={<Trash2 className="h-4 w-4" />}
            label="Remove image"
            onClick={() => editor.chain().focus().deleteSelection().run()}
          />
        </CardToolbar>
      }
      settings={
        <SettingsPanel>
          <SegmentedSetting
            label="Width"
            options={FIGURE_WIDTH_OPTIONS.map((option) => ({ ...option }))}
            value={width}
            onChange={(value) => editor.commands.setImageWidth(normalizeFigureWidth(value))}
          />

          <div className="card-settings__row">
            <label htmlFor={altId} className="card-settings__label">
              Alt text
            </label>
            <Input
              id={altId}
              value={alt}
              placeholder="Describe the image"
              onChange={(event) => updateAttributes({ alt: event.target.value })}
            />
          </div>

          <div className="card-settings__row">
            <label htmlFor={hrefId} className="card-settings__label">
              Link
            </label>
            <Input
              id={hrefId}
              value={hrefDraft}
              placeholder="https://example.com or /page"
              aria-invalid={hrefError}
              onChange={(event) => {
                setHrefDraft(event.target.value);
                setHrefError(false);
              }}
              onBlur={commitHref}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitHref();
                }
              }}
            />
            {hrefError ? (
              <p role="alert" className="card-figure__error">
                Use an http, https or mailto link, or a path on this site.
              </p>
            ) : null}
          </div>
        </SettingsPanel>
      }
    >
      <div className={`card-figure card-figure--${width}`} contentEditable={false}>
        {src ? (
          <img
            src={displayUrl}
            alt={alt}
            title={(node.attrs.title as string) || undefined}
            className="card-figure__image"
          />
        ) : (
          <div className="card-figure__empty">
            <p className="card-figure__empty-label">No image yet</p>
            <div className="card-figure__empty-actions">
              <Button
                type="button"
                size="sm"
                onClick={() => editor.commands.requestImageUpload?.()}
              >
                Upload
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => editor.commands.openImageUrlDialog?.()}
              >
                Paste URL
              </Button>
            </div>
          </div>
        )}

        <input
          type="text"
          aria-label="Image caption"
          className="card-figure__caption"
          placeholder="Add a caption"
          value={caption}
          onChange={(event) =>
            updateAttributes({ caption: event.target.value === '' ? null : event.target.value })
          }
        />
      </div>
    </CardView>
  );
}

export const SparktypeImage = Image.extend<SparktypeImageOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      siteId: undefined,
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      // Replaces the Image extension's numeric HTML width: a card width is a
      // preset that also decides the markdown form, not an inline pixel size.
      width: {
        default: DEFAULT_FIGURE_WIDTH,
      },
      caption: {
        default: null,
      },
      href: {
        default: null,
      },
      fence: {
        default: 3,
      },
      imageRef: {
        default: null,
        renderHTML: () => ({}),
        parseHTML: () => null,
      },
    };
  },

  addCommands() {
    return {
      setImageWidth:
        (width: FigureWidth) =>
        ({ commands }) =>
          commands.updateAttributes(this.name, { width: normalizeFigureWidth(width) }),

      setImageCaption:
        (caption: string) =>
        ({ commands }) => {
          const trimmed = typeof caption === 'string' ? caption.trim() : '';

          return commands.updateAttributes(this.name, { caption: trimmed === '' ? null : caption });
        },

      setImageHref:
        (href: string) =>
        ({ commands }) => {
          const raw = typeof href === 'string' ? href : '';
          const trimmed = raw.trim();

          if (trimmed !== '' && sanitizeFigureHref(trimmed) === null) {
            return false;
          }

          return commands.updateAttributes(this.name, { href: trimmed === '' ? null : trimmed });
        },
    };
  },

  markdownTokenName: 'image',

  markdownTokenizer: createFigureTokenizer('figureImage', 'image', isImageMediaLine),

  parseMarkdown: (token, helpers) => {
    if (isFigureToken(token)) {
      const figure = readFigureToken(token);
      const image = figure ? parseImageMediaLine(figure.mediaLine) : null;

      if (!figure || !image) {
        return [];
      }

      return helpers.createNode('image', {
        src: image.src,
        alt: image.alt,
        title: image.title,
        imageRef: parseImageRef(image.src, image.alt),
        width: normalizeFigureWidth(figure.attrs.width),
        caption: figure.caption,
        href: sanitizeFigureHref(figure.attrs.href),
        fence: figure.fence,
      });
    }

    const alt = typeof token.text === 'string' ? token.text : '';
    const src = typeof token.href === 'string' ? token.href : '';
    const imageRef = parseImageRef(src, alt);

    return helpers.createNode('image', {
      src,
      alt,
      title: typeof token.title === 'string' ? token.title : null,
      imageRef,
      width: DEFAULT_FIGURE_WIDTH,
      caption: null,
      href: null,
      fence: 3,
    });
  },

  renderMarkdown: (node) => {
    const attrs = node.attrs ?? {};
    const imageRef = attrs.imageRef as ImageRef | null;
    const src = typeof imageRef?.src === 'string' ? imageRef.src : (attrs.src as string) || '';
    const alt = (attrs.alt as string) || '';
    const title = (attrs.title as string | null) || null;
    const mediaLine = title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;

    return serializeFigure(
      {
        width: attrs.width,
        caption: attrs.caption,
        href: attrs.href,
        fence: attrs.fence,
      },
      mediaLine,
    );
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'img',
      {
        src: HTMLAttributes.src,
        alt: HTMLAttributes.alt,
        title: HTMLAttributes.title,
      },
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SparktypeImageView);
  },
});
