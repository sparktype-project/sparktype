import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from 'react';
import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { GripVertical, ImagePlus, Trash2 } from 'lucide-react';
import { getActiveImageService } from '@/core/services/images/images.service';
import { galleryRows } from '@/core/services/renderer/galleryRows';
import { useAppStore } from '@/core/state/useAppStore';
import { useSparkTypeUpload } from '@/hooks/use-sparktype-upload';
import type { ImageRef } from '@/core/types';
import { CardView } from './CardView';
import { CardToolbar, CardToolbarButton } from './CardToolbar';
import { createContainerDirective } from './directives';
import { GALLERY_MAX_IMAGES } from './constants';
import { FIGURE_WIDTH_OPTIONS } from './Figure';
import { SegmentedSetting, SettingsPanel } from './SettingsPanel';
import { DEFAULT_FIGURE_WIDTH, normalizeFigureWidth } from '@/core/services/renderer/figureContract';
import {
  appendGalleryImages,
  captionFromContent,
  galleryOverflowMessage,
  imagesFromContent,
  moveGalleryImage,
  normalizeGalleryImages,
  planGalleryInsert,
  serializeGallery,
  type GalleryAttrs,
  type GalleryImage,
} from './galleryImages';
import { NODE_NAMES } from '../constants';
import { parseImageRef } from '../helpers';

interface GalleryOptions {
  siteId?: string;
}

const galleryDirective = createContainerDirective('gallery');

interface GalleryTileImageProps {
  image: GalleryImage;
  siteId?: string;
}

/** Resolve an image's display URL the same way `SparktypeImage` does. */
function GalleryTileImage({ image, siteId }: GalleryTileImageProps) {
  const [displayUrl, setDisplayUrl] = useState(image.src);

  useEffect(() => {
    setDisplayUrl(image.src);
  }, [image.src]);

  useEffect(() => {
    if (!siteId || image.src.startsWith('blob:') || image.src.startsWith('data:')) {
      return;
    }

    let cancelled = false;

    async function resolveDisplayUrl() {
      try {
        const site = useAppStore.getState().getSiteById(siteId!);

        if (!site) {
          return;
        }

        const imageService = getActiveImageService(site.manifest);
        const imageRef = image.imageRef ?? parseImageRef(image.src, image.alt);

        if (!imageRef) {
          return;
        }

        const url = await imageService.getDisplayUrl(
          site.manifest,
          imageRef,
          { width: imageRef.width, height: imageRef.height },
          false,
        );

        if (!cancelled && url) {
          setDisplayUrl(url);
        }
      } catch {
        // Keep the stored source if the provider cannot resolve it.
      }
    }

    void resolveDisplayUrl();

    return () => {
      cancelled = true;
    };
  }, [image.src, image.alt, image.imageRef, siteId]);

  return (
    <img
      src={displayUrl}
      alt={image.alt}
      title={image.caption ?? undefined}
      className="gallery-card__image"
      draggable={false}
    />
  );
}

interface GalleryRow {
  images: GalleryImage[];
  offset: number;
}

function groupIntoRows(images: GalleryImage[]): GalleryRow[] {
  const rows: GalleryRow[] = [];
  let offset = 0;

  for (const count of galleryRows(images.length)) {
    rows.push({ images: images.slice(offset, offset + count), offset });
    offset += count;
  }

  return rows;
}

export function GalleryNode(props: ReactNodeViewProps<HTMLDivElement>) {
  const { node, updateAttributes, selected, extension } = props;
  const siteId = extension.options.siteId as string | undefined;
  const images = useMemo(() => normalizeGalleryImages(node.attrs.images), [node.attrs.images]);
  const caption = typeof node.attrs.caption === 'string' ? node.attrs.caption : '';
  const width = normalizeFigureWidth(node.attrs.width);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragIndexRef = useRef<number | null>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const { uploadFile, isUploading } = useSparkTypeUpload({ siteId: siteId ?? '' });

  useEffect(() => {
    const objectUrls = objectUrlsRef.current;

    return () => {
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
      objectUrls.clear();
    };
  }, []);

  const commitImages = useCallback(
    (next: GalleryImage[]) => {
      updateAttributes({ images: normalizeGalleryImages(next) });
    },
    [updateAttributes],
  );

  const addFiles = useCallback(
    async (files: File[]) => {
      const imageFiles = files.filter((file) => file.type.startsWith('image/'));

      if (imageFiles.length === 0) {
        return;
      }

      const plan = planGalleryInsert(images.length, imageFiles.length);
      const previews = imageFiles.slice(0, plan.acceptedCount).map((file) => {
        const url = URL.createObjectURL(file);
        objectUrlsRef.current.add(url);

        return { file, url };
      });

      const previewImages: GalleryImage[] = previews.map((preview) => ({
        src: preview.url,
        alt: preview.file.name.replace(/\.[^.]+$/, ''),
        caption: null,
        imageRef: null,
      }));
      const appended = appendGalleryImages(images, previewImages);
      const dropped = plan.dropped + appended.dropped;

      setError(dropped > 0 ? galleryOverflowMessage(dropped) : null);

      let working = appended.images;
      commitImages(working);

      for (const preview of previews.slice(0, appended.accepted.length)) {
        const uploaded = await uploadFile(preview.file);

        if (!uploaded) {
          working = working.filter((image) => image.src !== preview.url);
          commitImages(working);
          URL.revokeObjectURL(preview.url);
          objectUrlsRef.current.delete(preview.url);
          continue;
        }

        const mediaRef = uploaded.mediaRef as ImageRef;
        working = working.map((image) =>
          image.src === preview.url
            ? {
                src: uploaded.url,
                alt: mediaRef.alt || image.alt,
                caption: image.caption,
                imageRef: mediaRef,
                width: mediaRef.width,
                height: mediaRef.height,
              }
            : image,
        );
        commitImages(working);
        URL.revokeObjectURL(preview.url);
        objectUrlsRef.current.delete(preview.url);
      }
    },
    [commitImages, images, uploadFile],
  );

  const removeImage = useCallback(
    (index: number) => {
      const target = images[index];

      if (!target) {
        return;
      }

      if (target.src.startsWith('blob:')) {
        URL.revokeObjectURL(target.src);
        objectUrlsRef.current.delete(target.src);
      }

      commitImages(images.filter((_image, imageIndex) => imageIndex !== index));
      setError(null);
    },
    [commitImages, images],
  );

  const updateImage = useCallback(
    (index: number, patch: Partial<GalleryImage>) => {
      commitImages(
        images.map((image, imageIndex) =>
          imageIndex === index ? { ...image, ...patch } : image,
        ),
      );
    },
    [commitImages, images],
  );

  const moveImage = useCallback(
    (from: number, to: number) => {
      const next = moveGalleryImage(images, from, to);

      if (next !== images) {
        commitImages(next);
      }
    },
    [commitImages, images],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLElement>, targetIndex?: number) => {
      event.preventDefault();
      setDragOver(false);

      if (event.dataTransfer.files.length > 0) {
        void addFiles(Array.from(event.dataTransfer.files));
        return;
      }

      const from = dragIndexRef.current;
      dragIndexRef.current = null;

      if (from === null) {
        return;
      }

      const to = targetIndex ?? Number(event.dataTransfer.getData('text/plain'));

      if (Number.isInteger(to)) {
        moveImage(from, to);
      }
    },
    [addFiles, moveImage],
  );

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;

      if (target?.closest('input, textarea')) {
        return;
      }

      const files = Array.from(event.clipboardData.files).filter((file) =>
        file.type.startsWith('image/'),
      );

      if (files.length > 0) {
        event.preventDefault();
        void addFiles(files);
      }
    },
    [addFiles],
  );

  const addButton = (
    <button
      type="button"
      className="gallery-card__add"
      onClick={() => fileInputRef.current?.click()}
      disabled={images.length >= GALLERY_MAX_IMAGES}
    >
      <ImagePlus aria-hidden="true" className="h-4 w-4" />
      Add images
    </button>
  );

  return (
    <CardView
      selected={selected}
      label="Gallery"
      readOnly={!props.editor.isEditable}
      toolbar={
        <CardToolbar>
          <CardToolbarButton
            icon={<ImagePlus className="h-4 w-4" />}
            label="Add images"
            disabled={images.length >= GALLERY_MAX_IMAGES}
            onClick={() => fileInputRef.current?.click()}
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
      <NodeViewWrapper
        className={`gallery-card card-gallery${
          width === DEFAULT_FIGURE_WIDTH ? '' : ` card-gallery--${width}`
        }${dragOver ? ' gallery-card--drag-over' : ''}`}
        data-gallery=""
        contentEditable={false}
        onPaste={handlePaste}
        onDragOver={(event: DragEvent<HTMLDivElement>) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            void addFiles(files);
          }}
        />

        {images.length === 0 ? (
          <div className="gallery-card__empty">
            <p className="gallery-card__hint">Drop images here, paste, or choose files.</p>
            {addButton}
          </div>
        ) : (
          <>
            <div className="gallery-card__rows">
              {groupIntoRows(images).map((row) => (
                <div key={row.offset} className="gallery-card__row">
                  {row.images.map((image, indexInRow) => {
                    const index = row.offset + indexInRow;

                    return (
                      <figure
                        key={`${image.src}-${index}`}
                        className="gallery-card__tile"
                        draggable
                        onDragStart={(event) => {
                          dragIndexRef.current = index;
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', String(index));
                        }}
                        onDragEnd={() => {
                          dragIndexRef.current = null;
                        }}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.stopPropagation();
                          handleDrop(event, index);
                        }}
                      >
                        <span className="gallery-card__grip" aria-hidden="true">
                          <GripVertical className="h-3 w-3" />
                        </span>
                        <GalleryTileImage image={image} siteId={siteId} />
                        <button
                          type="button"
                          className="gallery-card__remove"
                          aria-label={`Remove image ${index + 1}`}
                          onClick={() => removeImage(index)}
                        >
                          <Trash2 aria-hidden="true" className="h-3 w-3" />
                        </button>
                        <figcaption className="gallery-card__fields">
                          <label className="gallery-card__field">
                            <span className="gallery-card__field-label">Alt text</span>
                            <input
                              type="text"
                              value={image.alt}
                              onChange={(event) => updateImage(index, { alt: event.target.value })}
                            />
                          </label>
                          <label className="gallery-card__field">
                            <span className="gallery-card__field-label">Caption</span>
                            <input
                              type="text"
                              value={image.caption ?? ''}
                              onChange={(event) =>
                                updateImage(index, {
                                  caption: event.target.value === '' ? null : event.target.value,
                                })
                              }
                            />
                          </label>
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="gallery-card__footer">
              {addButton}
              <label className="gallery-card__field gallery-card__caption">
                <span className="gallery-card__field-label">Gallery caption</span>
                <input
                  type="text"
                  value={caption}
                  onChange={(event) =>
                    updateAttributes({
                      caption: event.target.value === '' ? null : event.target.value,
                    })
                  }
                />
              </label>
            </div>
          </>
        )}

        {isUploading ? <p className="gallery-card__status">Uploading…</p> : null}

        {error ? (
          <p role="alert" className="gallery-card__error">
            {error}
          </p>
        ) : null}
      </NodeViewWrapper>
    </CardView>
  );
}

export const Gallery = Node.create<GalleryOptions>({
  name: NODE_NAMES.gallery,
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      siteId: undefined,
    };
  },

  addAttributes() {
    return {
      images: {
        default: [],
      },
      caption: {
        default: null,
      },
      fence: {
        default: 3,
      },
      width: {
        default: DEFAULT_FIGURE_WIDTH,
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-gallery]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      {
        'data-gallery': 'true',
        'data-image-count': String(normalizeGalleryImages(HTMLAttributes.images).length),
      },
    ];
  },

  markdownTokenName: galleryDirective.markdownTokenName,
  markdownTokenizer: galleryDirective.markdownTokenizer,

  parseMarkdown: (token, helpers) => {
    const parsed = galleryDirective.tokenFor(token, helpers);
    const content = parsed.content as unknown as Parameters<typeof imagesFromContent>[0];

    return helpers.createNode(NODE_NAMES.gallery, {
      images: imagesFromContent(content),
      caption: captionFromContent(content),
      fence: parsed.fence,
      width: normalizeFigureWidth(parsed.attrs.width),
    });
  },

  renderMarkdown: (node) => serializeGallery((node.attrs ?? {}) as Partial<GalleryAttrs>),

  addNodeView() {
    return ReactNodeViewRenderer(GalleryNode);
  },
});
