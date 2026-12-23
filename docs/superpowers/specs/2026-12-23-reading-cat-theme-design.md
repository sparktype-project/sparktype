# Reading Cat theme design

Recreates https://github.com/MattKevan/reading-cat (Astro + EmDash, live at reading.cat) as a custom Sparktype theme. Two aims: move the site to Sparktype, and test the custom theme system. Matt sets up the collection and moves the content by hand.

## Approaches

1. **New theme from the generators, porting the existing CSS (chosen).** Closest match, and it exercises the whole custom theme route.
2. Adapt Sparksite. Rejected: its styling would need stripping out.
3. Write each review in the page body. Rejected: loses the question fields.

## Design

- Source in `themes/reading-cat`, imported as a zip. Not in `CORE_THEMES`.
- Layouts: `home` (page), `page` (page), `review` (item, with `card` and `full` partials), `book-grid` (list).
- The homepage is an ordinary page. The banner is its title, description and featured image; the reviews come from a collection block in the body.
- The review questions are fields on the review layout. The cover is `featured_image`, so sharing works.
- Setting names (`--color-page`, `--color-banner`, `footer_words`...) deliberately differ from the built-in themes'. See finding 2.
- Out of scope: login, drafts page, three-step form, content migration.

Theme system problems found on the way: `docs/theme-system-findings.md`.
