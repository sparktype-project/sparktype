import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useAppStore } from '@/core/state/useAppStore';
import { getActiveImageService } from '@/core/services/images/images.service';
import { UPLOAD_CANCELLED_MESSAGE } from '@/core/services/images/cloudinaryImage.service';
import { useEditor } from '@/features/editor/contexts/useEditor';
import { MEMORY_CONFIG } from '@/config/editorConfig';
import type { ImageRef } from '@/core/types';

const PREVIEW_OPTIONS = {
  width: 960,
  height: 540,
  crop: 'fit' as const,
};

function getProviderPreviewUrl(providerData: unknown): string | null {
  if (!providerData || typeof providerData !== 'object') return null;
  const secureUrl = (providerData as Record<string, unknown>).secureUrl;
  return typeof secureUrl === 'string' ? secureUrl : null;
}

interface UseImageUploadOptions {
  siteId: string;
  /** What the image is called in messages, such as "Banner image". */
  label: string;
  value: ImageRef | undefined;
  onChange: (next: ImageRef | undefined) => void;
}

/**
 * Upload, preview and removal for one image field of a page, shared by the sidebar widget and
 * the banner row on the canvas. Handles both the file-input and the provider-picker services.
 */
export function useImageUpload({ siteId, label, value: imageRef, onChange }: UseImageUploadOptions) {
  const site = useAppStore((state) => state.getSiteById(siteId));
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const { beginProviderUpload, endProviderUpload } = useEditor();
  const service = site?.manifest ? getActiveImageService(site.manifest) : undefined;
  const usesProviderWidget =
    service?.capabilities?.uploadInteraction === 'provider-widget' && typeof service.startUpload === 'function';

  useEffect(() => {
    const generatePreview = async () => {
      if (imageRef && site?.manifest && service) {
        try {
          const url = await service.getDisplayUrl(site.manifest, imageRef, PREVIEW_OPTIONS, false, false, true);
          setPreviewUrl(url || getProviderPreviewUrl(imageRef.providerData));
        } catch (error) {
          console.error(`[useImageUpload] Could not generate preview for ${label}:`, error);
          setPreviewUrl(getProviderPreviewUrl(imageRef.providerData));
        }
      } else {
        setPreviewUrl(null);
      }
    };
    generatePreview();
  }, [imageRef, label, service, site]);

  // Revoke blob URLs only on unmount: re-running whenever the preview changes would revoke a URL
  // the <img> is still displaying, so the cleanup reads the latest URL from a ref.
  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      const url = previewUrlRef.current;
      if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
    };
  }, []);

  const uploadContext = site?.manifest
    ? { manifest: site.manifest, secrets: site.secrets, site }
    : undefined;

  const handleProviderUpload = async () => {
    if (!site?.manifest || !service?.startUpload || !uploadContext) return;

    beginProviderUpload();
    try {
      const newRef = await service.startUpload(siteId, uploadContext);
      onChange(newRef);
      toast.success(`${label} uploaded successfully.`);
    } catch (error) {
      if (error instanceof Error && error.message === UPLOAD_CANCELLED_MESSAGE) return;
      console.error(`[useImageUpload] Provider upload failed for ${label}:`, error);
      toast.error(error instanceof Error ? error.message : 'Upload failed. Please try again.');
    } finally {
      endProviderUpload();
    }
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !site?.manifest || !service || !uploadContext) return;

    const isSvg = file.type === 'image/svg+xml';
    if (!MEMORY_CONFIG.SUPPORTED_IMAGE_TYPES.includes(file.type as typeof MEMORY_CONFIG.SUPPORTED_IMAGE_TYPES[number])) {
      toast.error(`Unsupported file type.`);
      return;
    }
    const maxSize = isSvg ? MEMORY_CONFIG.MAX_SVG_SIZE : MEMORY_CONFIG.MAX_UPLOAD_SIZE;
    if (file.size > maxSize) {
      const maxSizeFormatted = (maxSize / 1024 / (isSvg ? 1 : 1024)).toFixed(1);
      toast.error(`Image is too large. Max size is ${maxSizeFormatted}${isSvg ? 'KB' : 'MB'}.`);
      return;
    }

    setIsUploading(true);
    try {
      const newRef = await service.upload(file, siteId, uploadContext);
      onChange(newRef);
      toast.success(`${label} uploaded successfully.`);
    } catch (error) {
      console.error(`[useImageUpload] Upload failed for ${label}:`, error);
      toast.error(error instanceof Error ? error.message : 'Upload failed. Please try again.');
    } finally {
      setIsUploading(false);
      event.target.value = '';
    }
  };

  const handleRemove = () => onChange(undefined);

  return {
    previewUrl,
    isUploading,
    usesProviderWidget,
    providerName: service?.name,
    handleProviderUpload,
    handleFileSelect,
    handleRemove,
  };
}
