# Theme thumbnails

Themes can ship a preview image. The theme picker and the Theme settings page show it. A theme without one shows a palette tile instead.

## Decisions

- **Authors supply it.** Sparktype does not render a sample site to make one. This is the only option that works for uploaded themes, and it lets authors choose what the card shows.
- **Size 1200 x 900 pixels (4:3).** The picker card and the current-theme card both use a 4:3 frame.

## `theme.json`

An optional field, a path inside the theme folder:

```json
{ "name": "Sparkdocs", "version": "2.0.0", "thumbnail": "thumbnail.png" }
```

## Rules

- Formats: PNG, JPG or WebP.
- Dimensions: exactly 1200 x 900. Anything else is accepted but shown cropped to 4:3, and the import report says so.
- File size: at most 500 KB. A larger file is dropped and the import report says so.
- The file must be inside the theme folder. A path that leaves it is rejected, like any other theme file path.
- A missing, unreadable or invalid thumbnail never blocks a theme import. It produces a warning in the import report and the palette tile is used.

## Fallback: the palette tile

When there is no thumbnail, the card shows the theme's default colours as swatches (from `appearanceSchema`), an "Aa" in the heading colour, and the heading and body font names. Every theme has these, so the fallback is always available. The same tile is shown if the image fails to load.

## Where it shows

- Theme page, current theme card.
- Theme picker, one card per theme.
- A future catalogue can use the same field.

## Bundled themes

Sparktype theme and Sparkdocs each need a `thumbnail.png`. Capture them from a built sample site at 1200 x 900.

## Build tasks

1. Add `thumbnail` to the theme manifest type and the validation in `themeValidation.service.ts` (path, format, size, warnings).
2. Carry the file through theme import and storage, so an uploaded theme's thumbnail is available offline.
3. Add the thumbnail and the palette tile as one `ThemeThumbnail` component, used by the Theme page and the picker.
4. Add thumbnails to the two bundled themes.
5. Tests: valid, missing, too large, wrong format, path outside the theme folder, and image load failure showing the tile.

## Design

Axo file "Sparktype", page "Settings": "Settings - theme" and "Settings - theme picker" show a thumbnail (Sparktype theme, Sparkdocs) and the fallback tile (Journal, an uploaded theme).
