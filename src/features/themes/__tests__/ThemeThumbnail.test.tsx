import { fireEvent, render, screen } from '@testing-library/react';
import ThemeThumbnail from '../ThemeThumbnail';

const palette = {
  swatches: ['#f8f9fa', '#212529', '#000000', '#0d6efd'],
  background: '#f8f9fa',
  headingColor: '#000000',
  headingFontName: 'Inter',
  bodyFontName: 'Gentium Book Plus',
};

describe('ThemeThumbnail', () => {
  test('shows the image when there is one', () => {
    render(<ThemeThumbnail name="Sparkdocs" src="/themes/sparkdocs/thumbnail.png" palette={palette} />);
    expect(screen.getByRole('img', { name: 'Sparkdocs preview' })).toHaveAttribute('src', '/themes/sparkdocs/thumbnail.png');
  });

  test('without an image it shows the theme colours, an Aa and the font names', () => {
    render(<ThemeThumbnail name="Journal" palette={palette} />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('theme-swatch')).toHaveLength(4);
    expect(screen.getByText('Aa')).toBeInTheDocument();
    expect(screen.getByText('Inter · Gentium Book Plus')).toBeInTheDocument();
  });

  test('an image that fails to load gives way to the same tile', () => {
    render(<ThemeThumbnail name="Journal" src="/broken.png" palette={palette} />);
    fireEvent.error(screen.getByRole('img', { name: 'Journal preview' }));
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.getByText('Aa')).toBeInTheDocument();
  });

  test('a theme with no fonts or colours shows just the Aa', () => {
    render(<ThemeThumbnail name="Bare" palette={{ swatches: [], background: '#ffffff', headingColor: '#18181b' }} />);
    expect(screen.queryAllByTestId('theme-swatch')).toHaveLength(0);
    expect(screen.getByText('Aa')).toBeInTheDocument();
  });
});
