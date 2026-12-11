import type { ImageService, Manifest } from '@/core/types';
import { cloudinaryImageService } from './cloudinaryImage.service';
import { localImageService } from './localImage.service';

// Built on first use: cloudinaryImage.service imports this file back, so building
// the map at module load hits a temporal dead zone when that file is loaded first.
let services: Map<string, ImageService> | undefined;

function registry(): Map<string, ImageService> {
  services ??= new Map<string, ImageService>([
    ['local', localImageService],
    ['cloudinary', cloudinaryImageService],
  ]);
  return services;
}

export function getRegisteredImageServices(): ImageService[] {
  return Array.from(registry().values());
}

export function getImageServiceById(serviceId: string): ImageService | undefined {
  return registry().get(serviceId);
}

export function getConfiguredImageServiceId(manifest: Manifest): string {
  return manifest.settings?.imageProvider?.id || manifest.settings?.imageService || 'local';
}

export function getImageProviderPublicConfig(manifest: Manifest, serviceId: string): Record<string, unknown> {
  const providerConfig = manifest.settings?.imageProviders?.[serviceId];
  if (providerConfig) {
    return providerConfig;
  }

  if (serviceId === 'cloudinary') {
    return manifest.settings?.cloudinary || {};
  }

  return {};
}

export function getActiveImageService(manifest: Manifest): ImageService {
  const serviceId = getConfiguredImageServiceId(manifest);
  return getImageServiceById(serviceId) || localImageService;
}
