import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ImageRef } from '@/core/types';

const { upload } = vi.hoisted(() => ({
  upload: {
    previewUrl: null as string | null,
    isUploading: false,
    usesProviderWidget: false,
    providerName: 'Provider',
    handleProviderUpload: vi.fn(),
    handleFileSelect: vi.fn(),
    handleRemove: vi.fn(),
  },
}));

vi.mock('@/features/editor/hooks/useImageUpload', () => ({ useImageUpload: () => upload }));

import BannerImageRow from '../BannerImageRow';

const ref: ImageRef = { serviceId: 'local', src: 'assets/originals/b.jpg' };

beforeEach(() => {
  Object.assign(upload, { previewUrl: null, isUploading: false, usesProviderWidget: false });
  upload.handleProviderUpload.mockClear();
  upload.handleFileSelect.mockClear();
  upload.handleRemove.mockClear();
});

describe('BannerImageRow', () => {
  test('without an image it is one line that opens the file picker', () => {
    render(<BannerImageRow siteId="s" value={undefined} onChange={vi.fn()} />);
    expect(screen.getByText('Add banner image')).toBeInTheDocument();
    const input = screen.getByLabelText('Add banner image', { selector: 'input[type="file"]' });
    fireEvent.change(input, { target: { files: [new File(['x'], 'b.png', { type: 'image/png' })] } });
    expect(upload.handleFileSelect).toHaveBeenCalled();
  });

  test('with a provider picker it is a button that starts the provider upload', async () => {
    upload.usesProviderWidget = true;
    render(<BannerImageRow siteId="s" value={undefined} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add banner image' }));
    expect(upload.handleProviderUpload).toHaveBeenCalled();
  });

  test('while uploading it says so and offers nothing else', () => {
    upload.isUploading = true;
    render(<BannerImageRow siteId="s" value={undefined} onChange={vi.fn()} />);
    expect(screen.getByText('Uploading')).toBeInTheDocument();
    expect(screen.queryByText('Add banner image')).not.toBeInTheDocument();
  });

  test('with an image it shows the banner and a Remove button', async () => {
    upload.previewUrl = 'blob:banner';
    const { container } = render(<BannerImageRow siteId="s" value={ref} onChange={vi.fn()} />);
    expect(container.querySelector('img')).toHaveAttribute('src', 'blob:banner');
    await userEvent.click(screen.getByRole('button', { name: 'Remove banner image' }));
    expect(upload.handleRemove).toHaveBeenCalled();
  });

  test('an image whose preview is still loading keeps its place and can be removed', () => {
    render(<BannerImageRow siteId="s" value={ref} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Remove banner image' })).toBeInTheDocument();
  });
});
