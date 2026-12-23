# Theme system findings

Found on 2026-12-23 while building and importing the Reading Cat theme, and fixed the same day.

## Bugs that affected imported themes

1. **Preview had no styling.** An imported theme's files are only in browser storage, so its stylesheet had no address to link to. The preview now carries the stylesheet, and any fonts or images it refers to, inside the page (`renderer/themeStylesheets.ts`).
2. **Switching theme kept the old theme's defaults.** A new site saves every default as if the user had chosen it. Switching now carries over only settings that differ from the old theme's defaults (`config/theme.service.ts`). A setting deliberately left at the old default can't be told apart, so it takes the new default.
3. **A theme's own image sizes were ignored.** `image_presets` in `theme.json` and `layout.json` now work (`imagePreprocessor.service.ts`). Validation warns when a template asks for a size nothing defines.

## Bugs that affected any theme

4. **Images broke on page 2 onwards of a listing, and on every collection item and nested page.** The second part was missed at first: image paths were one folder too shallow, which only shows when the address ends in a slash, as it does on most hosts. Images inside page content had the same fault. Every relative path now comes from one place (`renderer/pagePaths.ts`).
5. **Resized PNGs lost transparency.** Images with transparent pixels now stay PNG or WebP. Opaque ones still become JPEGs, because they are much smaller, and keep their original file extension. Resized copies of non-JPEG images are remade once, under a new name ending `_v2`.
6. **The `query` helper couldn't find collections.** It now takes a collection ID, and gives each item a `url`.
7. **Collection block links started at the site root.** They are now relative, so a site in a subfolder works. The home links in the built-in themes and the new-theme template had the same fault.
8. **Image alt text wasn't escaped.** Alt text and class names now are.

## Gaps

9. The collection block now offers the theme's own list layouts after List and Grid. The choice sets a `collection-view--<layout-id>` class for the theme to style; it doesn't use the list layout's template, which includes a page title and pager.
10. The theme generator now includes `blocks.css`, copied from Sparksite.
11. The `pager` helper is now a labelled `nav` with `sparktype-pager` classes, styled in `blocks.css`. A theme imported before this needs the `sparktype-pager` rules added.

## Still open

- `getCollectionItemUrl` still returns links from the site root in an export, and `getUrl` and `getPageUrl` ignore how deep the current page is. No bundled theme uses them. Templates should use an item's `url` and a nav link's `href`.
- Every image size is generated for every image, whether or not a template uses it, so themes that define more sizes publish more files.
