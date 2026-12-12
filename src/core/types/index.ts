// src/core/types/index.ts

export type StrictUiSchema = import('@rjsf/utils').UiSchema & { 'ui:groups'?: { title: string; fields: string[] }[] };
export type AssetFileType = 'manifest' | 'base' | 'template' | 'partial' | 'stylesheet' | 'script' | 'asset' | 'editor-preview';

export interface AssetFile {
  path: string;
  type: AssetFileType;
  name?: string;
}

export interface BaseAssetManifest {
  name: string;
  version: string;
  description?: string;
  icon?: string;
  files: AssetFile[];
}

/**
 * One colour in a theme's palette. Content stores the `name`; the build emits
 * a `.sparktype-color--<name>` rule from the three colour values.
 */
export interface PaletteColor {
  name: string;
  label: string;
  bg: string;
  fg: string;
  border: string;
}

export interface ThemeManifest extends BaseAssetManifest {
  appearanceSchema?: import('@rjsf/utils').RJSFSchema;
  themeDataSchema?: import('@rjsf/utils').RJSFSchema;

  // Colours the theme's cards offer; a theme without one falls back to the
  // built-in nine in palette.service.
  palette?: PaletteColor[];

  // Theme-specific stylesheets
  stylesheets?: Array<{
    path: string;
    type: 'main' | 'print' | 'addon';
  }>;

  // Layout IDs provided by this theme (convention: layouts/{id}/)
  layouts?: string[];

  /** Path to a 1200 x 900 PNG, JPG or WebP preview inside the theme (docs/theme-thumbnails.md). */
  thumbnail?: string;
}

export interface ImagePreset {
  width?: number;
  height?: number;
  crop?: 'fill' | 'fit' | 'scale';
  gravity?: 'center' | 'north' | 'south' | 'east' | 'west';
  description?: string;
}

/**
 * Declarative image field preset configuration supporting context-aware presets
 */
export interface ImageFieldPreset {
  contexts?: Record<string, string>; // context -> preset name
  default?: string; // fallback preset name
}

/**
 * Display type configuration for collection layouts
 */
export interface DisplayTypeConfig {
  partial: string; // partial template name
  imageContext: string; // context name for image preset resolution
  description?: string;
}

interface DataFileDefinition {
  id: string;
  path_template: string;
  schema: import('@rjsf/utils').RJSFSchema;
  initial_content: unknown[];
}

interface DynamicRoute {
  data_source: { id: string; };
  path_template: string;
  layout: string;
  content_filter: {
    by_frontmatter_field: string;
    contains_value_from: string;
  };
}

export interface LayoutManifest extends BaseAssetManifest {
  id: string;
  layoutType: 'page' | 'item' | 'list';

  // Parent layout for Jekyll-style inheritance
  parentLayout?: string;

  // Schema for the content entity using this layout
  // - 'page': schema defines page fields
  // - 'item': schema defines collection item fields
  // - 'list': schema defines list page fields (not the items it displays)
  schema?: import('@rjsf/utils').RJSFSchema;
  uiSchema?: StrictUiSchema;

  // Available partials for collection layouts
  partials?: {
    path: string;
    name: string;
    description?: string;
    isDefault?: boolean;
  }[];

  display_options?: Record<string, DisplayOption>;
  image_presets?: Record<string, ImageFieldPreset | string>;
  displayTypes?: Record<string, DisplayTypeConfig>;
  data_files?: DataFileDefinition[];
  dynamic_routes?: Record<string, DynamicRoute>;
}

/**
 * Represents a single choice within a `DisplayOption` variant group.
 * e.g., A "Grid View" option within a "Listing Style" variant.
 */
export interface DisplayOptionChoice {
  name: string;
  description?: string;
  template: string;
}

/**
 * Defines a group of user-selectable display variants in a layout manifest.
 * e.g., The "Listing Style" variant, which contains "List" and "Grid" options.
 */
export interface DisplayOption {
  name: string;
  description?: string;
  default: string;
  options: Record<string, DisplayOptionChoice>;
}

// ============================================================================
// COLLECTION TYPE SYSTEM
// ============================================================================

/**
 * Represents a layout option within a collection type.
 * e.g., 'Blog Listing', 'Featured Posts', 'Archive'
 */
export interface CollectionLayout {
  name: string;
  description?: string;
  template: string;
  supportsPagination?: boolean;
  maxItems?: number;
  display_options?: Record<string, DisplayOption>;
}

/**
 * Defines a collection type bundle (like themes) containing schemas and templates.
 * Collection types are discovered dynamically from the file system.
 */
export interface CollectionTypeManifest extends BaseAssetManifest {
  name: string;
  description?: string;
  
  // Template and partial files available in this collection type
  files: Array<{
    path: string;
    type: 'template' | 'partial';
  }>;
  
  // Content schema for collection items
  itemSchema: import('@rjsf/utils').RJSFSchema;
  itemUiSchema?: StrictUiSchema;
  
  // Available layouts this type provides
  layouts: Record<string, CollectionLayout>;
  
  // Default settings
  defaultSort?: {
    field: string;
    order: 'asc' | 'desc';
  };
}

/**
 * Represents a collection instance within a site.
 * Collections are named instances of collection types with a specific content folder.
 */
export interface Collection {
  id: string;
  name: string;
  contentPath: string;
  defaultItemLayout: string;
  settings?: Record<string, unknown>;
}

// ============================================================================
// TAG SYSTEM
// ============================================================================

/**
 * Represents a tag group that can contain multiple tags.
 * Tag groups can be applied to specific collections.
 */
export interface TagGroup {
  id: string;
  name: string;
  description?: string;
  applicableCollections: string[]; // Array of collection IDs this group applies to
  settings?: Record<string, unknown>;
}

/**
 * Represents an individual tag within a tag group.
 */
export interface Tag {
  id: string;
  name: string;
  groupId: string;
  description?: string;
  slug?: string; // URL-friendly version of the name
}

/**
 * Reference structure for tag assignments in content frontmatter.
 */
export interface TagGroupRef {
  groupId: string;
  groupName: string;
  tags: string[]; // Array of tag IDs
}

export interface CollectionItemRef {
  collectionId: string;
  slug: string;
  path: string;
  title: string;
  url: string;
}

/**
 * Represents the layout configuration stored in frontmatter for collection layouts.
 * Used when a page uses a collection type layout to display collection content.
 */
export interface LayoutConfig {
  collectionId: string;
  layout: string;
  displayType?: string; // Controls which partial to use for rendering items
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  maxItems?: number;
  itemsPerPage?: number;
  filterTags?: string[];
  pagination?: {
    enabled: boolean;
    itemsPerPage?: number;
  };
  templateVariables?: Record<string, unknown>;
  displayOptions?: Record<string, string>;
}

/**
 * Represents metadata for a layout asset in the file system.
 */
export interface LayoutInfo {
  id: string;
  name:string;
  type: 'single' | 'collection';
  path: string;
  description?: string;
}


/**
 * Represents a block instance in the editor with content, configuration, and nested regions.
 */
export interface Block {
  id: string;      // Unique instance ID, e.g., "a3b8z_1p"
  type: string;    // Manifest ID, e.g., "core:two_column"
  content: Record<string, unknown>; // Data corresponding to contentSchema
  config: Record<string, unknown>;  // Data corresponding to configSchema
  regions: Record<string, Block[]>; // Key is region name, value is nested blocks
}

// ============================================================================
// CORE DATA STRUCTURES
// ============================================================================

/**
 * Represents a node in the site's hierarchical structure, as defined in `manifest.json`.
 */
export interface StructureNode {
  type: 'page';
  title: string;
  menuTitle?: string;
  path: string;
  slug: string;
  navOrder?: number;
  children?: StructureNode[];
  [key: string]: unknown;
}

/**
 * Represents the theme-specific appearance configuration saved in the manifest.
 */
export interface ThemeConfig {
  name: string;
  config: Record<string, string | boolean | number>;
  themeData?: Record<string, unknown>;
  // Site palette entries, keyed by `name`. A name matching a theme colour
  // overrides it; a new name is a custom colour.
  palette?: PaletteColor[];
}

/**
 * Represents metadata for a theme asset, used for populating UI selectors.
 */
export interface ThemeInfo {
  id: string;
  name: string;
  path: string;
}

/**
 * Represents the fields within a content file's YAML frontmatter.
 */
export interface MarkdownFrontmatter {
  title: string;
  layout: string; 
  displayCollection?: boolean;
  layoutConfig?: LayoutConfig; // Collection layout configuration
  homepage?: boolean;
  /** ISO datetime with offset; the page is held back from builds until then. */
  publishAt?: string;
  tags?: Record<string, string[]>; // groupId -> array of tag IDs
  [key: string]: unknown;
}

/**
 * Represents a raw markdown file that has been parsed from storage.
 */
export interface ParsedMarkdownFile {
  slug: string;
  path: string;
  frontmatter: MarkdownFrontmatter;
  content: string;
}

/**
 * Represents a generic raw file (e.g., theme CSS, layout JSON) read from storage.
 */
export interface RawFile {
  path: string;
  content: string;
}

/**
 * Represents the data required for rendering pager controls.
 */
export interface PaginationData {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    hasPrevPage: boolean;
    hasNextPage: boolean;
    prevPageUrl?: string;
    nextPageUrl?: string;
}

/**
 * Represents the main `manifest.json` file for a single site.
 */
export interface Manifest {
  siteId: string;
  generatorVersion: string;
  title: string;
  description: string;
  author?: string;
  baseUrl?: string;
  /** Asks crawlers to stay away: robots.txt disallows everything and every page carries noindex. */
  discourageSearchEngines?: boolean;
  theme: ThemeConfig;
  structure: StructureNode[];
  layouts?: LayoutInfo[];
  themes?: ThemeInfo[];
  collections?: Collection[];
  collectionItems?: CollectionItemRef[];
  tagGroups?: TagGroup[];
  tags?: Tag[];
  logo?: ImageRef;
  favicon?: ImageRef;
  imagePresets?: Record<string, ImagePreset>;
  settings?: {
    imageService?: string;
    imageProvider?: {
      id: string;
    };
    imageProviders?: Record<string, Record<string, unknown>>;
    cloudinary?: {
      cloudName?: string;
    },
    [key: string]: unknown; 
  };
  publishingConfig?: {
    provider: 'zip' | 'netlify' | 'github';
    netlify?: {
      siteId?: string;
      siteName?: string;
    };
    github?: {
      owner: string;
      repo: string;
      branch?: string;
    };
  };
  auth?: {
    publicKey: string;
    credentialId: string;
    requiresAuth: boolean;
    userDisplayName?: string;
    registeredAt: string;
  };
  /** Optional array of data file paths for export/import system (e.g., "data/media.json") */
  dataFiles?: string[];
  // Removed imageFiles - images discovered from content scanning
}

/** Defines the shape of the sensitive, non-public data for a site. */
import type { SiteSecrets } from '@/core/services/siteSecrets.service';
export type { SiteSecrets };

/**
 * Represents the complete data for a single site when held in the application's memory.
 */
export interface LocalSiteData {
  siteId: string;
  manifest: Manifest;
  contentFiles?: ParsedMarkdownFile[];
  layoutFiles?: RawFile[];
  themeFiles?: RawFile[];
  dataFiles?: Record<string, string>; // Added for storing data like categories.json
  secrets?: SiteSecrets;
  /**
   * Uploaded (custom) theme files, keyed theme name → file path → content.
   *
   * Sync-only transport: the services sync mapper fills this from (and writes it back to) the
   * per-site `customThemeFiles` metadata store, which is the source of truth. It is never part of
   * a stored site and other code must not depend on it.
   */
  customThemes?: Record<string, Record<string, string | Blob>>;
}

// ============================================================================
// DERIVED & HELPER TYPES FOR RENDERING
// ============================================================================

/**
 * Represents a link used for rendering navigation menus.
 */
export interface NavLinkItem {
  href: string;
  label: string;
  isActive?: boolean;
  children?: NavLinkItem[];
}

/**
 * A runtime object to provide namespacing for page types, similar to an enum.
 * e.g., `PageType.SinglePage`
 */
export const PageType = {
  SinglePage: 'SinglePage',
  DynamicPage: 'DynamicPage',
  NotFound: 'NotFound',
} as const;

/**
 * A type derived from the PageType object's values.
 * This creates the union type: 'SinglePage' | 'DynamicPage' | 'NotFound'
 * This is fully erasable and perfect for discriminated unions.
 */
export type PageType = typeof PageType[keyof typeof PageType];


/**
 * Represents a single term from a taxonomy data file (e.g., a single category).
 */
export interface TaxonomyTerm {
  slug: string;
  name: string;
  description?: string;
  [key: string]: unknown; // Allows for other properties
}

/**
 * The base structure for a page resolution result, containing common properties.
 */
interface BasePageResolution {
  pageTitle: string;
  layoutPath: string;
  collectionItems?: ParsedMarkdownFile[]; 
  pagination?: PaginationData;
  pageNumber?: number;
}

/**
 * Represents the resolved data for a standard, static page from the `structure.json`.
 */
interface SinglePageResolution extends BasePageResolution {
  type: typeof PageType.SinglePage; // Use `typeof` to reference the object's property type
  contentFile: ParsedMarkdownFile;
}

/**
 * Represents the resolved data for a dynamically generated page, like a category archive.
 * It includes the `term` (e.g., the specific category object) that this page represents.
 */
interface DynamicPageResolution extends BasePageResolution {
  type: typeof PageType.DynamicPage; // Use `typeof`
  /** The content file of the parent collection (e.g., the main 'blog' page). */
  contentFile: ParsedMarkdownFile;
  /** The specific taxonomy term object (e.g., the category) this page is for. */
  term: TaxonomyTerm;
}

/**
 * Represents the complete, resolved data package for any page render.
 * This is the primary object passed to the theme engine.
 */
export type PageResolutionResult = 
  | SinglePageResolution
  | DynamicPageResolution
  | {
      type: typeof PageType.NotFound; // Use `typeof`
      errorMessage: string;
    };

/**
 * A resolution that has a page to render: everything except `PageType.NotFound`.
 * Renderers return early for NotFound, so stages downstream can rely on `contentFile` and
 * `layoutPath` being present. `pageNumber` stays optional: it is only set for paginated
 * collection pages.
 */
export type RenderablePageResolution = Exclude<PageResolutionResult, { type: typeof PageType.NotFound }>;


// ============================================================================
// IMAGE & SERVICE TYPES
// ============================================================================

/** The storable reference to an uploaded image. This goes in frontmatter. */
export interface ImageRef {
  serviceId: string;
  src: string;
  alt?: string;
  width?: number;
  height?: number;
  providerData?: Record<string, unknown>;
}

/** The storable reference to an uploaded or external video. */
export interface VideoRef {
  serviceId: string;
  src: string;
  poster?: string;
  width?: number;
  height?: number;
  duration?: number;
  providerData?: Record<string, unknown>;
}

// Removed separate image tracking - images are discovered from content files

/** Transformation options requested by the theme engine. */
export interface ImageTransformOptions {
  width?: number;
  height?: number;
  crop?: 'fill' | 'fit' | 'scale';
  gravity?: 'center' | 'north' | 'south' | 'east' | 'west' | 'auto';
  format?: 'webp' | 'avif' | 'jpeg';
}

export interface ImageProviderConfigField {
  key: string;
  label: string;
  description?: string;
  placeholder?: string;
  type?: 'text' | 'password' | 'url';
  secret?: boolean;
  required?: boolean;
}

export interface ImageProviderCapabilities {
  upload: boolean;
  uploadInteraction?: 'file-input' | 'provider-widget';
  transforms: boolean;
  exportMode: 'bundle' | 'metadata-only';
  importMode: 'full' | 'metadata-only';
  videoUpload: boolean;
  videoTransforms?: boolean;
  videoExportMode?: 'bundle' | 'metadata-only';
  migrationTargets?: string[];
}

export interface ImageProviderValidationResult {
  valid: boolean;
  errors: string[];
  warnings?: string[];
}

export interface ImageServiceContext {
  manifest: Manifest;
  secrets?: SiteSecrets;
  site?: LocalSiteData;
}

/** The interface/contract that all image services must implement. */
export interface ImageService {
  id: string;
  name: string;
  kind?: 'local' | 'remote';
  capabilities?: ImageProviderCapabilities;
  configFields?: {
    public: ImageProviderConfigField[];
    secret: ImageProviderConfigField[];
  };
  upload(file: File, siteId: string, context?: ImageServiceContext): Promise<ImageRef>;
  startUpload?(siteId: string, context?: ImageServiceContext): Promise<ImageRef>;
  uploadVideo?(file: File, siteId: string, context?: ImageServiceContext): Promise<VideoRef>;
  startVideoUpload?(siteId: string, context?: ImageServiceContext): Promise<VideoRef>;
  getDisplayUrl(manifest: Manifest, ref: ImageRef, options: ImageTransformOptions, isExport: boolean, forIframe?: boolean, skipDerivatives?: boolean): Promise<string>;
  getVideoDisplayUrl?(manifest: Manifest, ref: VideoRef, isExport: boolean): Promise<string>;
  getExportableAssets(siteId: string, allImageRefs: ImageRef[]): Promise<{ path: string; data: Blob; }[]>;
  getExportableVideoAssets?(siteId: string, allVideoRefs: VideoRef[]): Promise<{ path: string; data: Blob; }[]>;
  validateConfig?(context: ImageServiceContext): Promise<ImageProviderValidationResult> | ImageProviderValidationResult;
  createMediaEntry?(ref: ImageRef): Record<string, unknown> | undefined;
  createVideoMediaEntry?(ref: VideoRef): Record<string, unknown> | undefined;
  migrateAssetPath?(originalPath: string, fromProviderId: string): string;
}


/**
 * Represents the in-memory site bundle generated by the builder services.
 * It's a map of file paths to their content, which can be a string or a binary Blob.
 */
export interface SiteBundle {
  [filePath: string]: string | Blob;
}

// ============================================================================
// Media Management Types
// ============================================================================

/**
 * Complete metadata for an image stored in the registry.
 * This contains all information needed to recreate the image entry
 * and generate media.json for export/import.
 */
export interface ImageMetadata {
  /** Original path where the image is stored */
  originalPath: string;
  /** Array of derivative image paths generated from this image */
  derivativePaths: string[];
  /** Array of file paths where this image is referenced */
  referencedIn: string[];
  /** Timestamp of last access for LRU cleanup */
  lastAccessed: number;
  /** File size in bytes */
  sizeBytes: number;
  /** Image width in pixels (if available) */
  width?: number;
  /** Image height in pixels (if available) */
  height?: number;
  /** Alt text for accessibility */
  alt?: string;
  /** Timestamp when this image was first added */
  createdAt: number;
}

/**
 * Subset of image metadata specifically for media.json export.
 * This excludes internal tracking data like lastAccessed and derivativePaths.
 */
export interface MediaImageMetadata {
  /** Image width in pixels (if available) */
  width?: number;
  /** Image height in pixels (if available) */
  height?: number;
  /** File size in bytes */
  sizeBytes: number;
  /** Alt text for accessibility */
  alt?: string;
}

/**
 * Entry for a single image in the media manifest.
 * Contains usage tracking and essential metadata for import/export.
 */
export interface MediaImageEntry {
  /** Array of file paths where this image is referenced */
  referencedIn: string[];
  /** Essential image metadata for export/import */
  metadata: MediaImageMetadata;
  /** Provider responsible for resolving the image */
  providerId?: string;
  /** Provider-specific metadata needed for restore/migration */
  providerData?: Record<string, unknown>;
}

export interface MediaVideoMetadata {
  width?: number;
  height?: number;
  duration?: number;
  poster?: string;
}

export interface MediaVideoEntry {
  referencedIn: string[];
  metadata: MediaVideoMetadata;
  providerId?: string;
  providerData?: Record<string, unknown>;
}

/**
 * Complete media manifest structure for export/import.
 * This file enables smart image import/export with proper registry reconstruction.
 */
export interface MediaManifest {
  /** Format version for future compatibility */
  version: number;
  /** Legacy field preserved for backward compatibility */
  imageService?: string;
  /** Active provider for this site export */
  providerId?: string;
  /** Provider public configuration needed for restore/migration */
  providers?: Record<string, Record<string, unknown>>;
  /** Map of image paths to their entries (only referenced images) */
  images: Record<string, MediaImageEntry>;
  /** Map of video identifiers or URLs to their entries */
  videos?: Record<string, MediaVideoEntry>;
}

/**
 * Generic data file reference for extensible export system.
 * This allows the manifest to reference additional data files like media.json,
 * collections.json, themes.json, etc.
 */
export interface DataFile {
  /** Relative path to the data file within the site bundle */
  path: string;
  /** Type of data file for processing during import */
  type: 'media' | 'collections' | 'themes' | 'settings';
  /** Format version for future compatibility */
  version: number;
  /** Optional description of the data file contents */
  description?: string;
}

export type BackupTargetType = 'local-file' | 'local-folder' | 'webdav' | 's3-compatible';

export interface BackupTargetConfig {
  id: string;
  type: BackupTargetType;
  name: string;
  enabled: boolean;
  encrypted?: boolean;
  options?: Record<string, unknown>;
}
