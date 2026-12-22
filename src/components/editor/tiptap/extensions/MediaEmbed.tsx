import { useEffect, useState } from 'react';
import ReactPlayer from 'react-player';
import { Node } from '@tiptap/core';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { Replace, Trash2 } from 'lucide-react';
import { CardToolbar, CardToolbarButton } from '../cards/CardToolbar';
import { CardView } from '../cards/CardView';
import { SegmentedSetting, SettingsPanel } from '../cards/SettingsPanel';
import {
  DEFAULT_FIGURE_WIDTH,
  FIGURE_WIDTH_OPTIONS,
  createFigureTokenizer,
  isEmbedMediaLine,
  isFigureToken,
  normalizeFigureWidth,
  readFigureToken,
  serializeFigure,
} from '../cards/Figure';
import { escapeHtmlAttribute, getEmbedProvider, getEmbedSrc } from '../helpers';
import { NODE_NAMES } from '../constants';

const PROVIDER_LABELS: Record<string, string> = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  twitter: 'Twitter',
};

function getEmbedProviderLabel(provider: string | null): string {
  if (!provider) {
    return 'This embed';
  }

  return PROVIDER_LABELS[provider] ?? provider;
}

function MediaEmbedView({ node, selected, updateAttributes, editor }: ReactNodeViewProps<HTMLDivElement>) {
  const url = node.attrs.url as string;
  const provider = getEmbedProvider(url) ?? (node.attrs.provider as string | null);
  const providerLabel = getEmbedProviderLabel(provider);
  const width = normalizeFigureWidth(node.attrs.width);
  const caption = (node.attrs.caption as string) || '';
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const isLoaded = loadedUrl === url;

  // A loaded player belongs to the URL it was opened for. Clear the choice on any URL change so
  // revisiting an earlier URL still starts at the placeholder.
  useEffect(() => {
    setLoadedUrl(null);
  }, [url]);

  const loadLabel = url
    ? `Load player for ${providerLabel} (${url})`
    : `Load player for ${providerLabel}`;

  return (
    <CardView
      selected={selected}
      readOnly={!editor.isEditable}
      label="Embed"
      toolbar={
        <CardToolbar>
          <CardToolbarButton
            icon={<Replace className="h-4 w-4" />}
            label="Replace embed"
            onClick={() => editor.commands.openVideoUrlDialog?.()}
          />
          <CardToolbarButton
            icon={<Trash2 className="h-4 w-4" />}
            label="Remove embed"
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
            onChange={(value) => updateAttributes({ width: normalizeFigureWidth(value) })}
          />
        </SettingsPanel>
      }
    >
      <div className={`card-video card-figure--${width}`} contentEditable={false}>
        {!isLoaded ? (
          <div className="card-video__placeholder">
            <span className="card-video__placeholder-label">{providerLabel}</span>
            <button
              type="button"
              className="card-video__load-button"
              aria-label={loadLabel}
              onClick={() => setLoadedUrl(url)}
            >
              Load player
            </button>
          </div>
        ) : provider === 'twitter' ? (
          <div className="card-video__link">
            <a href={url} target="_blank" rel="noreferrer" className="text-primary underline">
              {url}
            </a>
          </div>
        ) : (
          <div className="card-video__player-wrapper">
            <ReactPlayer src={url} width="100%" height="100%" controls />
          </div>
        )}

        <input
          type="text"
          aria-label="Embed caption"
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

const figureEmbedTokenizer = createFigureTokenizer('figureEmbed', 'mediaEmbed', isEmbedMediaLine);

export const MediaEmbed = Node.create({
  name: NODE_NAMES.mediaEmbed,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      url: {
        default: '',
      },
      embedSrc: {
        default: '',
      },
      provider: {
        default: null,
      },
      width: {
        default: DEFAULT_FIGURE_WIDTH,
      },
      caption: {
        default: null,
      },
      fence: {
        default: 3,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'iframe[src]',
        getAttrs: (element) => {
          const iframe = element as HTMLIFrameElement;
          const url = iframe.getAttribute('data-sparktype-embed-url') || iframe.getAttribute('src') || '';

          return {
            url,
            embedSrc: iframe.getAttribute('src') || getEmbedSrc(url),
            provider: getEmbedProvider(url),
          };
        },
      },
      {
        tag: 'div[data-sparktype-media-embed]',
        getAttrs: (element) => {
          const url = element.getAttribute('data-url') || '';

          return {
            url,
            embedSrc: element.getAttribute('data-embed-src') || getEmbedSrc(url),
            provider: getEmbedProvider(url),
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const url = (HTMLAttributes.url as string) || '';
    const embedSrc = (HTMLAttributes.embedSrc as string) || getEmbedSrc(url);

    return [
      'iframe',
      {
        src: embedSrc,
        'data-sparktype-embed-url': url,
        allowfullscreen: 'true',
        sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups',
      },
    ];
  },

  markdownTokenName: 'mediaEmbed',

  markdownTokenizer: figureEmbedTokenizer,

  parseMarkdown: (token, helpers) => {
    if (!isFigureToken(token)) {
      return [];
    }

    const figure = readFigureToken(token);
    if (!figure) {
      return [];
    }

    const iframe = new DOMParser()
      .parseFromString(figure.mediaLine, 'text/html')
      .querySelector('iframe');

    if (!iframe) {
      return [];
    }

    const url = iframe.getAttribute('data-sparktype-embed-url') || iframe.getAttribute('src') || '';

    return helpers.createNode(NODE_NAMES.mediaEmbed, {
      url,
      embedSrc: iframe.getAttribute('src') || getEmbedSrc(url),
      provider: getEmbedProvider(url),
      width: normalizeFigureWidth(figure.attrs.width),
      caption: figure.caption,
      fence: figure.fence,
    });
  },

  renderMarkdown(node) {
    const attrs = node.attrs ?? {};
    const url = (attrs.url as string) || '';
    const embedSrc = ((attrs.embedSrc as string) || getEmbedSrc(url)) || url;

    const markup = `<iframe src="${escapeHtmlAttribute(embedSrc)}" data-sparktype-embed-url="${escapeHtmlAttribute(url)}" allowfullscreen="true"></iframe>`;

    return serializeFigure(
      {
        width: attrs.width,
        caption: attrs.caption,
        fence: attrs.fence,
      },
      markup,
    );
  },
  addNodeView() {
    return ReactNodeViewRenderer(MediaEmbedView);
  },
});
