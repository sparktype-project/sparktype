import { ImagePlus, X } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { MEMORY_CONFIG } from '@/config/editorConfig';
import { useImageUpload } from '@/features/editor/hooks/useImageUpload';
import type { ImageRef } from '@/core/types';

interface BannerImageRowProps {
  siteId: string;
  value: ImageRef | undefined;
  onChange: (next: ImageRef | undefined) => void;
}

const LABEL = 'Banner image';

/**
 * The banner image of the open page, on the writing canvas above the title. Empty, it is one
 * quiet line; with an image, it is the image across the width of the page. The same field is
 * editable in the page settings sidebar.
 */
export default function BannerImageRow({ siteId, value, onChange }: BannerImageRowProps) {
  const { previewUrl, isUploading, usesProviderWidget, handleProviderUpload, handleFileSelect, handleRemove } =
    useImageUpload({ siteId, label: LABEL, value, onChange });

  if (value) {
    return (
      <div className="relative mb-6 aspect-[8/3] w-full overflow-hidden rounded-md bg-muted">
        {previewUrl && <img src={previewUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <Button
          type="button"
          size="icon"
          variant="secondary"
          className="absolute right-2 top-2 h-7 w-7"
          onClick={handleRemove}
          aria-label="Remove banner image"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  if (isUploading) {
    return <p className="mb-6 text-sm text-muted-foreground">Uploading</p>;
  }

  const rowClass =
    'mb-4 inline-flex h-8 items-center gap-2 rounded-md px-2 -ml-2 text-sm text-muted-foreground transition-colors hover:text-foreground focus-within:text-foreground focus-visible:text-foreground';

  if (usesProviderWidget) {
    return (
      <Button type="button" variant="ghost" className={rowClass} onClick={handleProviderUpload}>
        <ImagePlus className="h-4 w-4" aria-hidden="true" />
        Add banner image
      </Button>
    );
  }

  return (
    <label className={`${rowClass} cursor-pointer`}>
      <ImagePlus className="h-4 w-4" aria-hidden="true" />
      Add banner image
      <input type="file" className="sr-only" accept={MEMORY_CONFIG.SUPPORTED_EXTENSIONS.join(',')} onChange={handleFileSelect} />
    </label>
  );
}
