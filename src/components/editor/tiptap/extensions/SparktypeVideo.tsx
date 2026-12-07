import { Node } from '@tiptap/core';
import { ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { Replace, Trash2 } from 'lucide-react';
import type { VideoRef } from '@/core/types';
import { CardToolbar, CardToolbarButton } from '../cards/CardToolbar';
import { CardView } from '../cards/CardView';
import { SegmentedSetting, SettingsPanel, ToggleSetting } from '../cards/SettingsPanel';
import {
  DEFAULT_FIGURE_WIDTH,
  FIGURE_WIDTH_OPTIONS,
  createFigureTokenizer,
  isFigureToken,
  isVideoMediaLine,
  normalizeFigureWidth,
  readFigureToken,
  serializeFigure,
} from '../cards/Figure';
import { escapeHtmlAttribute, normalizeProviderAttributeKey } from '../helpers';
import { NODE_NAMES } from '../constants';

/**
 * Reads the Sparktype video attributes from a <video> element. Shared by the HTML parse rule
 * (pasted/drag-dropped HTML) and the markdown tokenizer below.
 */
function readVideoAttrs(video: Element) {
  const serviceId = video.getAttribute('data-sparktype-service-id');
  const source = video.getAttribute('data-sparktype-video-src');
  const dataPoster = video.getAttribute('data-sparktype-poster');
  const poster = video.getAttribute('poster');
  const width = video.getAttribute('data-sparktype-width');
  const height = video.getAttribute('data-sparktype-height');
  const duration = video.getAttribute('data-sparktype-duration');
  const loop = video.hasAttribute('loop') || video.getAttribute('data-sparktype-loop') === 'true';

  const providerData = Object.fromEntries(
    [...video.attributes]
      .filter((attribute) => attribute.name.startsWith('data-sparktype-provider-'))
      .map((attribute) => [
        normalizeProviderAttributeKey(attribute.name.replace('data-sparktype-provider-', '')),
        attribute.value,
      ]),
  );

  const videoRef = serviceId && source
    ? {
        serviceId,
        src: source,
        poster: dataPoster ?? undefined,
        width: width ? Number(width) : undefined,
        height: height ? Number(height) : undefined,
        duration: duration ? Number(duration) : undefined,
        providerData: Object.keys(providerData).length > 0 ? providerData : undefined,
      }
    : null;

  return {
    src: video.getAttribute('src') ?? '',
    poster,
    isUpload: video.getAttribute('data-sparktype-upload') === 'true',
    videoRef,
    loop,
  };
}

const VIDEO_MARKUP_PATTERN = /^<video\b[^>\n]*>\s*<\/video>[ \t]*(?:\n{1,2}|$)/;

const figureVideoTokenizer = createFigureTokenizer('figureVideo', 'sparktype_video', isVideoMediaLine);

function SparktypeVideoView({ node, selected, updateAttributes, editor }: ReactNodeViewProps<HTMLDivElement>) {
  const videoRef = node.attrs.videoRef as VideoRef | null;
  const width = normalizeFigureWidth(node.attrs.width);
  const caption = (node.attrs.caption as string) || '';
  const loop = Boolean(node.attrs.loop);
  const serviceId = videoRef?.serviceId;

  return (
    <CardView
      selected={selected}
      readOnly={!editor.isEditable}
      label="Video"
      toolbar={
        <CardToolbar>
          <CardToolbarButton
            icon={<Replace className="h-4 w-4" />}
            label="Replace video"
            onClick={() => editor.commands.requestVideoUpload?.()}
          />
          <CardToolbarButton
            icon={<Trash2 className="h-4 w-4" />}
            label="Remove video"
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
          <ToggleSetting
            label="Loop"
            checked={loop}
            onChange={(checked) => updateAttributes({ loop: checked })}
          />
        </SettingsPanel>
      }
    >
      <div className={`card-video card-figure--${width}`} contentEditable={false}>
        <video
          src={node.attrs.src as string}
          poster={(node.attrs.poster as string) || videoRef?.poster || undefined}
          controls
          preload="metadata"
          loop={loop}
          className="card-video__player"
        />

        <p className="card-video__meta">
          <span>{serviceId ? `Uploaded via ${serviceId}` : 'Direct video'}</span>
          {videoRef?.duration ? <span>{Math.round(videoRef.duration)}s</span> : null}
        </p>

        <input
          type="text"
          aria-label="Video caption"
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

export const SparktypeVideo = Node.create({
  name: NODE_NAMES.video,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: {
        default: '',
      },
      poster: {
        default: null,
      },
      isUpload: {
        default: false,
      },
      videoRef: {
        default: null,
      },
      width: {
        default: DEFAULT_FIGURE_WIDTH,
      },
      caption: {
        default: null,
      },
      loop: {
        default: false,
      },
      fence: {
        default: 3,
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'video[src]',
        getAttrs: (element) => readVideoAttrs(element as HTMLVideoElement),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const attrs = HTMLAttributes as {
      src?: string;
      poster?: string | null;
      isUpload?: boolean;
      loop?: boolean;
      videoRef?: VideoRef | null;
    };

    const videoRef = attrs.videoRef;
    const htmlAttributes: Record<string, string> = {
      src: attrs.src || '',
      controls: '',
      preload: 'metadata',
    };

    if (attrs.loop) {
      htmlAttributes.loop = '';
      htmlAttributes['data-sparktype-loop'] = 'true';
    }
    if (attrs.poster) {
      htmlAttributes.poster = attrs.poster;
    }
    if (attrs.isUpload) {
      htmlAttributes['data-sparktype-upload'] = 'true';
    }
    if (videoRef?.serviceId) {
      htmlAttributes['data-sparktype-service-id'] = videoRef.serviceId;
    }
    if (videoRef?.src) {
      htmlAttributes['data-sparktype-video-src'] = videoRef.src;
    }
    if (videoRef?.poster) {
      htmlAttributes['data-sparktype-poster'] = videoRef.poster;
    }
    if (videoRef?.width) {
      htmlAttributes['data-sparktype-width'] = String(videoRef.width);
    }
    if (videoRef?.height) {
      htmlAttributes['data-sparktype-height'] = String(videoRef.height);
    }
    if (videoRef?.duration) {
      htmlAttributes['data-sparktype-duration'] = String(videoRef.duration);
    }

    if (videoRef?.providerData) {
      for (const [key, value] of Object.entries(videoRef.providerData)) {
        if (value === undefined || value === null) {
          continue;
        }

        htmlAttributes[`data-sparktype-provider-${key}`] = String(value);
      }
    }

    return ['video', htmlAttributes];
  },

  markdownTokenName: 'sparktype_video',

  // @tiptap/markdown only parses raw HTML found in an html token. CommonMark does not treat
  // `<video ...></video>` as an HTML block (it is not in the block-tag list), so marked emits inline
  // html tokens inside a paragraph, and TipTap 3.32+ strips the block-level video node from them.
  // Tokenizing the single-line form we serialize keeps uploaded videos intact on reload. The same
  // tokenizer recognises `:::figure` blocks whose body is a video, so a captioned video is one node.
  markdownTokenizer: {
    name: 'sparktype_video',
    level: 'block',
    start(src: string) {
      const videoIndex = src.search(/<video[\s>]/);
      const figureMatch = /^:{3,}figure(?=$|[\s{])/m.exec(src);
      const figureIndex = figureMatch ? figureMatch.index : -1;

      if (videoIndex === -1) {
        return figureIndex;
      }

      if (figureIndex === -1) {
        return videoIndex;
      }

      return Math.min(videoIndex, figureIndex);
    },
    tokenize(src, tokens, lexer) {
      const match = VIDEO_MARKUP_PATTERN.exec(src);
      if (match) {
        return { type: 'sparktype_video', raw: match[0], html: match[0].trim() };
      }

      return figureVideoTokenizer.tokenize?.(src, tokens, lexer);
    },
  },

  parseMarkdown: (token, helpers) => {
    if (isFigureToken(token)) {
      const figure = readFigureToken(token);
      if (!figure) {
        return [];
      }

      const video = new DOMParser()
        .parseFromString(figure.mediaLine, 'text/html')
        .querySelector('video');

      if (!video) {
        return [];
      }

      return helpers.createNode(NODE_NAMES.video, {
        ...readVideoAttrs(video),
        width: normalizeFigureWidth(figure.attrs.width),
        caption: figure.caption,
        fence: figure.fence,
      });
    }

    const video = new DOMParser().parseFromString(String(token.html || ''), 'text/html').querySelector('video');
    if (!video) {
      return [];
    }
    return helpers.createNode(NODE_NAMES.video, {
      ...readVideoAttrs(video),
      width: DEFAULT_FIGURE_WIDTH,
      caption: null,
      fence: 3,
    });
  },

  renderMarkdown(node) {
    const attrs = node.attrs as {
      src: string;
      poster?: string | null;
      isUpload?: boolean;
      loop?: boolean;
      width?: unknown;
      caption?: unknown;
      fence?: unknown;
      videoRef?: VideoRef | null;
    };

    const pieces = [`src="${escapeHtmlAttribute(attrs.src || '')}"`, 'controls', 'preload="metadata"'];

    if (attrs.loop) {
      pieces.push('loop');
      pieces.push('data-sparktype-loop="true"');
    }
    if (attrs.isUpload) {
      pieces.push('data-sparktype-upload="true"');
    }
    if (attrs.poster) {
      pieces.push(`poster="${escapeHtmlAttribute(attrs.poster)}"`);
    }
    if (attrs.videoRef?.serviceId) {
      pieces.push(`data-sparktype-service-id="${escapeHtmlAttribute(attrs.videoRef.serviceId)}"`);
    }
    if (attrs.videoRef?.src) {
      pieces.push(`data-sparktype-video-src="${escapeHtmlAttribute(attrs.videoRef.src)}"`);
    }
    if (attrs.videoRef?.poster) {
      pieces.push(`data-sparktype-poster="${escapeHtmlAttribute(attrs.videoRef.poster)}"`);
    }
    if (attrs.videoRef?.width) {
      pieces.push(`data-sparktype-width="${String(attrs.videoRef.width)}"`);
    }
    if (attrs.videoRef?.height) {
      pieces.push(`data-sparktype-height="${String(attrs.videoRef.height)}"`);
    }
    if (attrs.videoRef?.duration) {
      pieces.push(`data-sparktype-duration="${String(attrs.videoRef.duration)}"`);
    }

    if (attrs.videoRef?.providerData) {
      for (const [key, value] of Object.entries(attrs.videoRef.providerData)) {
        if (value === undefined || value === null) {
          continue;
        }

        pieces.push(`data-sparktype-provider-${key}="${escapeHtmlAttribute(String(value))}"`);
      }
    }

    const markup = `<video ${pieces.join(' ')}></video>`;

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
    return ReactNodeViewRenderer(SparktypeVideoView);
  },
});
