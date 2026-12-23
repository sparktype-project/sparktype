// src/core/services/images/imagePreprocessor.service.ts

import type { LocalSiteData, ImageRef, ImageTransformOptions, ImagePreset, ImageService } from '@/core/types';
import { getActiveImageService } from '@/core/services/images/images.service';
import { getThemeAssetContent } from '@/core/services/config/configHelpers.service';
import { BASE_IMAGE_PRESETS } from '@/config/editorConfig';

// ImagePreset interface now imported from types

/**
 * Processed image data ready for synchronous template rendering
 * Structure: contentPath -> fieldName -> presetName -> URL
 * Note: We store different URLs for different contexts (export vs preview)
 */
interface FieldPresets {
  [presetName: string]: string | undefined | 'export' | 'preview' | 'iframe'; // The processed URL/path for this preset, or metadata
  _originalSrc?: string; // Original source path (for markdown images only)
  _context?: 'export' | 'preview' | 'iframe'; // Context this URL was generated for
  _sourceSignature?: string; // Detects when an ImageRef changes for the same field
}

interface ProcessedImageData {
  [fieldName: string]: FieldPresets;
}

interface PresetManifest {
  image_presets?: Record<string, Partial<ImagePreset>>;
}

function buildProcessedImageKey(siteId: string, contentPath: string): string {
  return `${siteId}:${contentPath}`;
}

/**
 * Determines the rendering context based on flags
 */
function getRenderContext(isExport: boolean, forIframe?: boolean): 'export' | 'preview' | 'iframe' {
  if (isExport) return 'export';
  if (forIframe) return 'iframe';
  return 'preview';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function buildImageRefSignature(imageRef: ImageRef): string {
  const signatureData = {
    serviceId: imageRef.serviceId,
    src: imageRef.src,
    version: typeof imageRef.providerData?.version === 'number' ? imageRef.providerData.version : null,
    secureUrl: typeof imageRef.providerData?.secureUrl === 'string' ? imageRef.providerData.secureUrl : null,
  };

  return JSON.stringify(signatureData);
}

function parsePresetDefinition(value: unknown): Partial<ImagePreset> | null {
  if (!isRecord(value)) {
    return null;
  }

  const preset: Partial<ImagePreset> = {};

  if (typeof value.width === 'number') preset.width = value.width;
  if (typeof value.height === 'number') preset.height = value.height;
  if (value.crop === 'fill' || value.crop === 'fit' || value.crop === 'scale') preset.crop = value.crop;
  if (
    value.gravity === 'center' ||
    value.gravity === 'north' ||
    value.gravity === 'south' ||
    value.gravity === 'east' ||
    value.gravity === 'west'
  ) {
    preset.gravity = value.gravity;
  }
  if (typeof value.description === 'string') preset.description = value.description;

  return Object.keys(preset).length > 0 ? preset : null;
}

function parsePresetManifest(content: string): PresetManifest | null {
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed)) {
    return null;
  }

  const imagePresets = parsed.image_presets;
  if (!isRecord(imagePresets)) {
    return {};
  }

  const normalizedPresets: Record<string, Partial<ImagePreset>> = {};
  for (const [name, value] of Object.entries(imagePresets)) {
    const preset = parsePresetDefinition(value);
    if (preset) {
      normalizedPresets[name] = preset;
    }
  }

  return { image_presets: normalizedPresets };
}

/**
 * Service for pre-processing images based on manifest-defined presets.
 * This eliminates the need for async helpers by generating all required
 * derivatives before template rendering begins.
 */
export class ImagePreprocessorService {
  private processedImages = new Map<string, ProcessedImageData>();

  /**
   * Pre-processes all images for a site based on content and manifest presets.
   * This scans all content for image references and generates derivatives
   * according to theme and layout presets with proper inheritance.
   */
  async preprocessImages(siteData: LocalSiteData, isExport: boolean, forIframe?: boolean): Promise<void> {
    const context = getRenderContext(isExport, forIframe);

    const imageService = getActiveImageService(siteData.manifest);

    // Update processing - only clear entries that are no longer valid
    // Instead of clearing everything, we'll update only the images that need processing

    // Get all image references from content
    const allImageRefs = this.extractImageReferences(siteData);

    // Get current content paths to identify removed content
    const currentContentPaths = new Set(siteData.contentFiles?.map(file => buildProcessedImageKey(siteData.siteId, file.path)) || []);
    currentContentPaths.add(buildProcessedImageKey(siteData.siteId, '_manifest'));

    // Remove processed images for content that no longer exists
    // OR if the context has changed (export vs preview)
    for (const contentKey of this.processedImages.keys()) {
      if (!currentContentPaths.has(contentKey)) {
        this.processedImages.delete(contentKey);
      } else {
        // Check if context changed for existing content
        const contentData = this.processedImages.get(contentKey);
        const firstField = Object.keys(contentData || {})[0];
        const existingContext = firstField ? contentData![firstField]._context : undefined;

        // If context is undefined (old cache) or different from current, clear cache
        if (firstField && (existingContext === undefined || existingContext !== context)) {
          this.processedImages.delete(contentKey);
        }
      }
    }

    const presetsByLayout = await this.loadPresetsByLayout(
      siteData,
      new Set(allImageRefs.map(({ layoutPath }) => layoutPath)),
    );

    // Process each image reference
    for (const { imageRef, fieldName, layoutPath, contentPath } of allImageRefs) {
      await this.processImageForField(
        siteData,
        imageRef,
        fieldName,
        presetsByLayout.get(layoutPath)!,
        contentPath,
        imageService,
        isExport,
        forIframe,
        context
      );
    }

  }

  /**
   * Gets the processed URL for a specific image field and preset.
   * This is used by the synchronous image helper.
   */
  getProcessedImageUrl(siteId: string, contentPath: string, fieldName: string, presetName: string): string | null;
  getProcessedImageUrl(contentPath: string, fieldName: string, presetName: string): string | null;
  getProcessedImageUrl(
    siteIdOrContentPath: string,
    contentPathOrFieldName: string,
    fieldNameOrPresetName: string,
    presetName?: string
  ): string | null {
    const key = presetName
      ? buildProcessedImageKey(siteIdOrContentPath, contentPathOrFieldName)
      : Array.from(this.processedImages.keys()).find((candidate) => candidate.endsWith(`:${siteIdOrContentPath}`));
    const contentData = key ? this.processedImages.get(key) : undefined;
    const fieldName = presetName ? fieldNameOrPresetName : contentPathOrFieldName;
    const resolvedPresetName = presetName ?? fieldNameOrPresetName;

    return contentData?.[fieldName]?.[resolvedPresetName] || null;
  }

  /**
   * Gets the processed URL for a markdown image by its source path.
   * Used by the markdown renderer to replace image URLs with preprocessed derivatives.
   */
  getProcessedMarkdownImageUrl(siteId: string, contentPath: string, imageSrc: string, presetName?: string): string | null;
  getProcessedMarkdownImageUrl(contentPath: string, imageSrc: string, presetName?: string): string | null;
  getProcessedMarkdownImageUrl(
    siteIdOrContentPath: string,
    contentPathOrImageSrc: string,
    imageSrcOrPresetName?: string,
    explicitPresetName?: string
  ): string | null {
    const hasExplicitSiteId = explicitPresetName !== undefined;
    const key = hasExplicitSiteId
      ? buildProcessedImageKey(siteIdOrContentPath, contentPathOrImageSrc)
      : Array.from(this.processedImages.keys()).find((candidate) => candidate.endsWith(`:${siteIdOrContentPath}`));
    const contentData = key ? this.processedImages.get(key) : undefined;
    const imageSrc = hasExplicitSiteId ? (imageSrcOrPresetName || '') : contentPathOrImageSrc;
    const resolvedPresetName = hasExplicitSiteId ? (explicitPresetName || 'page_display') : (imageSrcOrPresetName || 'page_display');
    if (!contentData) return null;

    // Find the markdown image field that matches this source
    for (const [fieldName, presets] of Object.entries(contentData)) {
      if (fieldName.startsWith('markdown_image_') && presets._originalSrc === imageSrc) {
        // Try the requested preset first, fallback to original
        return presets[resolvedPresetName] || presets['original'] || null;
      }
    }

    return null;
  }

  /**
   * Debug method to get all processed images data
   */
  getProcessedImages(): Map<string, ProcessedImageData> {
    return this.processedImages;
  }

  /**
   * Extracts all image references from site content including frontmatter and markdown
   */
  private extractImageReferences(siteData: LocalSiteData): Array<{
    imageRef: ImageRef;
    fieldName: string;
    layoutPath: string;
    contentPath: string;
  }> {
    const imageRefs: Array<{
      imageRef: ImageRef;
      fieldName: string;
      layoutPath: string;
      contentPath: string;
    }> = [];

    // Scan all content files for image references in frontmatter
    if (!siteData.contentFiles) {
      console.warn('[ImagePreprocessor] No content files found in siteData');
      return [];
    }

    for (const contentFile of siteData.contentFiles) {
      const layoutPath = contentFile.frontmatter.layout || 'page';


      // Check frontmatter for image fields
      for (const [fieldName, value] of Object.entries(contentFile.frontmatter)) {

        if (this.isImageRef(value)) {
          imageRefs.push({
            imageRef: value as ImageRef,
            fieldName,
            layoutPath,
            contentPath: contentFile.path
          });
        }
      }

      // Extract markdown images from content body
      if (contentFile.content) {
        const markdownImageRefs = this.extractMarkdownImages(contentFile.content);
        imageRefs.push(...markdownImageRefs.map((ref, index) => ({
          imageRef: ref,
          fieldName: `markdown_image_${index}`,
          layoutPath,
          contentPath: contentFile.path
        })));
      }
    }

    // Add manifest-level images (logo, favicon)
    if (siteData.manifest.logo) {
      imageRefs.push({
        imageRef: siteData.manifest.logo,
        fieldName: 'logo',
        layoutPath: 'base',
        contentPath: '_manifest'
      });
    }

    if (siteData.manifest.favicon) {
      imageRefs.push({
        imageRef: siteData.manifest.favicon,
        fieldName: 'favicon',
        layoutPath: 'base',
        contentPath: '_manifest'
      });
    }

    return imageRefs;
  }

  /**
   * Extracts image references from markdown content.
   * Matches markdown image syntax: ![alt](assets/originals/image.jpg) or ![alt](assets/images/image.jpg)
   */
  private extractMarkdownImages(content: string): ImageRef[] {
    const imageRefs: ImageRef[] = [];

    // Regex to match markdown images with sparktype asset paths
    const markdownImageRegex = /!\[([^\]]*)\]\((assets\/(?:originals|images)\/[^)]+)\)/g;

    let match;
    while ((match = markdownImageRegex.exec(content)) !== null) {
      const [, alt, src] = match;

      imageRefs.push({
        serviceId: 'local',
        src,
        alt: alt || '',
        width: 0,
        height: 0
      });
    }

    return imageRefs;
  }

  /**
   * Processes a single image for a specific field, generating all required presets.
   */
  private async processImageForField(
    siteData: LocalSiteData,
    imageRef: ImageRef,
    fieldName: string,
    presets: Record<string, ImagePreset>,
    contentPath: string,
    imageService: ImageService,
    isExport: boolean,
    forIframe?: boolean,
    context?: 'export' | 'preview' | 'iframe'
  ): Promise<void> {
    // Initialize storage for this content if needed
    const contentKey = buildProcessedImageKey(siteData.siteId, contentPath);
    if (!this.processedImages.has(contentKey)) {
      this.processedImages.set(contentKey, {});
    }

    const contentData = this.processedImages.get(contentKey)!;
    if (!contentData[fieldName]) {
      contentData[fieldName] = {};
    }

    const fieldData = contentData[fieldName];
    // Includes the sizes, so switching or updating a theme regenerates presets it defines differently.
    const sourceSignature = buildImageRefSignature(imageRef) + JSON.stringify(presets);

    if (fieldData._sourceSignature && fieldData._sourceSignature !== sourceSignature) {
      contentData[fieldName] = {};
    }

    // Store metadata
    if (fieldName.startsWith('markdown_image_')) {
      contentData[fieldName]._originalSrc = imageRef.src;
    }
    if (context) {
      contentData[fieldName]._context = context;
    }
    contentData[fieldName]._sourceSignature = sourceSignature;

    // Process each preset
    for (const [presetName, resolvedPreset] of Object.entries(presets)) {
      // Skip if already processed
      if (contentData[fieldName][presetName]) {
        continue;
      }

      try {
        // Generate the derivative
        const transformOptions: ImageTransformOptions = {
          width: resolvedPreset.width,
          height: resolvedPreset.height,
          crop: resolvedPreset.crop || 'scale',
          gravity: resolvedPreset.gravity || 'center'
        };

        const processedUrl = await imageService.getDisplayUrl(
          siteData.manifest,
          imageRef,
          transformOptions,
          isExport,
          forIframe
        );

        // Store the processed URL with preset name as key
        contentData[fieldName][presetName] = processedUrl;

      } catch (error) {
        console.error(`[ImagePreprocessor] Failed to process image for field '${fieldName}' with preset '${presetName}':`, error);
      }
    }
  }

  /**
   * The presets for content in each layout: the built-in ones, then `image_presets` from the
   * theme's theme.json, then from the layout's layout.json. A later tier can add presets or
   * override properties of an earlier one.
   */
  private async loadPresetsByLayout(
    siteData: LocalSiteData,
    layoutPaths: Set<string>
  ): Promise<Map<string, Record<string, ImagePreset>>> {
    const themePresets = await this.loadPresets(siteData, 'theme.json');

    return new Map(await Promise.all(Array.from(layoutPaths, async (layoutPath) => {
      const layoutPresets = await this.loadPresets(siteData, `layouts/${layoutPath}/layout.json`);
      const presets: Record<string, ImagePreset> = {};

      for (const tier of [BASE_IMAGE_PRESETS, themePresets, layoutPresets]) {
        for (const [name, preset] of Object.entries(tier)) {
          presets[name] = { ...(presets[name] ?? { crop: 'scale', gravity: 'center' }), ...preset };
        }
      }

      return [layoutPath, presets] as const;
    })));
  }

  /** Reads `image_presets` from a manifest in the active theme; empty if it has none. */
  private async loadPresets(
    siteData: LocalSiteData,
    manifestPath: string
  ): Promise<Record<string, Partial<ImagePreset>>> {
    try {
      const content = await getThemeAssetContent(siteData, siteData.manifest.theme.name, manifestPath);
      return (content && parsePresetManifest(content)?.image_presets) || {};
    } catch (error) {
      console.warn(`[ImagePreprocessor] Failed to read image presets from ${manifestPath}:`, error);
      return {};
    }
  }

  /**
   * Type guard to check if a value is an ImageRef
   */
  private isImageRef(value: unknown): value is ImageRef {
    const isValid = !!(
      value &&
      typeof value === 'object' &&
      'serviceId' in value &&
      'src' in value &&
      typeof value.serviceId === 'string' &&
      typeof value.src === 'string'
    );

    return isValid;
  }
}

// Export singleton instance
export const imagePreprocessor = new ImagePreprocessorService();
