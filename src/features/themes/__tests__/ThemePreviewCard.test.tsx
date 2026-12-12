import { render, screen } from '@testing-library/react';

const { useThemePreview } = vi.hoisted(() => ({ useThemePreview: vi.fn() }));
vi.mock('../useThemePreview', () => ({ useThemePreview }));

import ThemePreviewCard from '../ThemePreviewCard';

const palette = { swatches: ['#fff'], background: '#fff', headingColor: '#000' };

beforeEach(() => useThemePreview.mockReset());

describe('ThemePreviewCard', () => {
  test('shows nothing until the preview has loaded', () => {
    useThemePreview.mockReturnValue(null);
    const { container } = render(<ThemePreviewCard siteId="s" themeId="sparksite" name="Sparktype theme" />);
    expect(container).toBeEmptyDOMElement();
  });

  test('shows the thumbnail once it is known', () => {
    useThemePreview.mockReturnValue({ palette, thumbnailUrl: '/themes/sparksite/thumbnail.png', dispose: vi.fn() });
    render(<ThemePreviewCard siteId="s" themeId="sparksite" name="Sparktype theme" />);
    expect(screen.getByRole('img', { name: 'Sparktype theme preview' })).toHaveAttribute('src', '/themes/sparksite/thumbnail.png');
  });

  test('shows the palette tile for a theme with no thumbnail', () => {
    useThemePreview.mockReturnValue({ palette, dispose: vi.fn() });
    render(<ThemePreviewCard siteId="s" themeId="journal" name="Journal" />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('Aa')).toBeInTheDocument();
  });
});
