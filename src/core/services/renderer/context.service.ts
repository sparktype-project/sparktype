// src/core/services/renderer/context.service.ts

import Handlebars from 'handlebars';
import type {
    LocalSiteData,
    PageResolutionResult,
    ParsedMarkdownFile,
    ImageService,
    LayoutManifest,
    Tag,
    ThemeManifest,
} from '@/core/types';
import { PageType } from '@/core/types';
import { generateNavLinks } from '@/core/services/navigationStructure.service';
import { getUrlForNode } from '@/core/services/urlUtils.service';
import { generateStyleOverrides } from './asset.service';
import { type RenderOptions } from './render.types';
import { getExportPagePath, getItemUrl, getUrlNode } from './pagePaths';
import { resolveThemeStylesheets } from './themeStylesheets';
import { getTagsByIds } from '@/core/services/tags.service';
import { getJsonAsset } from '@/core/services/config/configHelpers.service';
import { mergePalette } from '@/core/services/palette.service';
import { getSiteOrigin } from '@/core/services/siteOrigin.service';
import { buildJsonLd } from '@/core/services/seo/jsonLd';
import { resolveCanonicalUrl, resolveNoindex, resolveOgType, resolveSocialImage, resolveTwitterCard } from './headMeta';

// The context object passed into the main body template.
type ResolvedTags = Record<string, Tag[]>;
type EnrichedCollectionItem = ParsedMarkdownFile & { url: string; resolvedTags?: ResolvedTags };

type EnrichedPageContext = (PageResolutionResult & {
    siteData?: LocalSiteData;
    collectionItems?: EnrichedCollectionItem[];
    layoutManifest?: LayoutManifest | null;
    options?: RenderOptions;
    resolvedTags?: ResolvedTags;
});

/**
 * Resolves tag IDs to full tag objects with names for all tag groups in content.
 */
function resolveContentTags(contentFile: ParsedMarkdownFile, siteData: LocalSiteData): ResolvedTags {
    const result: ResolvedTags = {};

    if (!contentFile.frontmatter.tags) return result;

    const { manifest } = siteData;

    for (const [groupId, tagIds] of Object.entries(contentFile.frontmatter.tags)) {
        if (Array.isArray(tagIds)) {
            result[groupId] = getTagsByIds(manifest, tagIds);
        }
    }

    return result;
}


/**
 * Assembles the complete context object for the main page body template.
 * Images are now preprocessed before template rendering, so no async image resolution needed.
 */
export async function assemblePageContext(
    siteData: LocalSiteData,
    resolution: PageResolutionResult,
    options: RenderOptions,
    _imageService: ImageService,
    pageLayoutManifest: LayoutManifest | null
): Promise<EnrichedPageContext> {
    if (resolution.type === PageType.NotFound) {
        return resolution;
    }

    // When rendering a collection page, we need to process its items.
    const processedCollectionItems = resolution.collectionItems
        ? await Promise.all(resolution.collectionItems.map(async (item: ParsedMarkdownFile) => {
            return {
                ...item,
                url: getItemUrl(siteData, item, options, resolution.contentFile, resolution.pageNumber),
                resolvedTags: resolveContentTags(item, siteData),
            };
        }))
        : [];

    return {
        ...resolution,
        siteData,
        collectionItems: processedCollectionItems,
        layoutManifest: pageLayoutManifest,
        options: options, // Add render options to context for helpers
        resolvedTags: resolveContentTags(resolution.contentFile, siteData),
    };
}

/**
 * Assembles the final, top-level context for the theme's base shell.
 */
export async function assembleBaseContext(
    siteData: LocalSiteData,
    resolution: PageResolutionResult,
    options: RenderOptions,
    _imageService: ImageService,
    pageContext: EnrichedPageContext
) {
    if (resolution.type === PageType.NotFound || pageContext.type === PageType.NotFound) {
        return {};
    }

    const { manifest } = siteData;
    const themeManifest = await getJsonAsset<ThemeManifest>(
        siteData,
        'theme',
        manifest.theme.name,
        'theme.json'
    );
    const themeStylesheets = await resolveThemeStylesheets(siteData, manifest.theme.name, themeManifest, options);

    const siteOrigin = getSiteOrigin(manifest);
    const socialImage = resolveSocialImage(siteData, resolution.contentFile, siteOrigin, options.isExport);

    const urlNode = getUrlNode(siteData, resolution.contentFile);

    const canonicalUrl = resolveCanonicalUrl(
        resolution.contentFile,
        siteOrigin,
        getUrlForNode(urlNode, manifest, false, resolution.pageNumber, siteData),
        resolution.pageNumber,
    );
    const jsonLd = buildJsonLd({
        file: resolution.contentFile,
        manifest,
        origin: siteOrigin,
        pageUrl: canonicalUrl,
        imageUrl: socialImage && !socialImage.isFallback ? socialImage.url : undefined,
        pageNumber: resolution.pageNumber,
    });

    // For navigation link calculation, we need the full file path (with index.html)
    // to correctly calculate relative paths from the current page
    const currentPagePath = getExportPagePath(siteData, resolution.contentFile, resolution.pageNumber);

    // Logo and favicon are now handled by the image helper system via preprocessing
    return {
        siteData,
        manifest,
        options,
        pageContext,
        navLinks: generateNavLinks(siteData, currentPagePath, options),
        headContext: {
            pageTitle: resolution.pageTitle,
            manifest,
            contentFile: resolution.contentFile,
            themeStylesheets,
            logo: manifest.logo,
            favicon: manifest.favicon,
            canonicalUrl,
            noindex: resolveNoindex(resolution.contentFile, manifest),
            socialImage,
            ogType: resolveOgType(resolution.contentFile, manifest),
            twitterCard: resolveTwitterCard(socialImage),
            jsonLd: new Handlebars.SafeString(jsonLd ?? ''),
            hasFeed: !options.isExport || siteOrigin !== null,
            baseUrl: options.relativeAssetPath ?? '/',
            styleOverrides: new Handlebars.SafeString(
                generateStyleOverrides(
                    manifest.theme.config,
                    mergePalette(themeManifest?.palette, manifest.theme.palette),
                ),
            ),
        },
    };
}
