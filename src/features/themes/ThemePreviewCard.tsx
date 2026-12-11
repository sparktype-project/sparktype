import ThemeThumbnail from './ThemeThumbnail';
import { useThemePreview } from './useThemePreview';

interface ThemePreviewCardProps {
  siteId: string;
  themeId: string;
  name: string;
}

/** A theme's thumbnail, or its palette tile, once it has loaded. */
export default function ThemePreviewCard({ siteId, themeId, name }: ThemePreviewCardProps) {
  const preview = useThemePreview(siteId, themeId);
  if (!preview) return null;
  return <ThemeThumbnail name={name} palette={preview.palette} src={preview.thumbnailUrl} />;
}
