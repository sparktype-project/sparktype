import { useState } from 'react';
import { cn } from '@/core/libraries/utils';
import type { ThemePalette } from '@/core/services/themePalette';

interface ThemeThumbnailProps {
  name: string;
  palette: ThemePalette;
  /** The theme's preview image. Without one, or if it fails to load, the palette is shown. */
  src?: string;
  className?: string;
}

/**
 * A theme's preview: its 1200 x 900 thumbnail, shown cropped to 4:3, or a tile of its default
 * colours and fonts when it has no thumbnail or the image cannot be loaded.
 */
export default function ThemeThumbnail({ name, palette, src, className }: ThemeThumbnailProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = !!src && failedSrc !== src;
  const fonts = [palette.headingFontName, palette.bodyFontName].filter(Boolean).join(' · ');

  if (showImage) {
    return (
      <img
        src={src}
        alt={`${name} preview`}
        onError={() => setFailedSrc(src)}
        className={cn('aspect-[4/3] w-full rounded-lg border object-cover', className)}
      />
    );
  }

  return (
    <div
      className={cn('flex aspect-[4/3] w-full flex-col justify-center gap-2 rounded-lg border p-5', className)}
      style={{ backgroundColor: palette.background }}
    >
      {palette.swatches.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-hidden="true">
          {palette.swatches.map((colour, index) => (
            <span
              key={`${colour}-${index}`}
              data-testid="theme-swatch"
              className="size-8 rounded-md border border-black/10"
              style={{ backgroundColor: colour }}
            />
          ))}
        </div>
      )}
      <span className="text-5xl font-bold leading-none" style={{ color: palette.headingColor }}>Aa</span>
      {fonts && <span className="text-xs text-zinc-600">{fonts}</span>}
    </div>
  );
}
