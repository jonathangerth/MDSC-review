# Medical Specialty Camp Literature Database

A searchable, filterable website of the studies included in a systematic review of research conducted at medical and disability-specialty camps, published 2000–2025.

**Live site:** <https://jonathangerth.github.io/MDSC-review/>

The site is a static page published by GitHub Pages straight from the `main` branch. There is no build step: any commit to `main` goes live within a few minutes.

## Files you will edit

| File | What it controls |
|---|---|
| `assets/database.csv` | The articles: one row per study |
| `assets/config.json` | Page title and subtitle, filter names, detail-field names, colors, favicon |

Everything else (`index.html`, `assets/js/database.js`, `assets/css/database.css`, `assets/vendor/`) is the site code and normally doesn't need to change.

## Adding or editing articles

Edit `assets/database.csv` in Excel, Google Sheets, or directly on GitHub (open the file, click the pencil icon, then **Commit changes**). If you use a spreadsheet program, export as **CSV (UTF-8)** and keep the header row exactly as it is.

### Columns

| Column | Shown as | Notes |
|---|---|---|
| `id` | — | For the team's bookkeeping; not displayed |
| `title` | Card title | Full article title |
| `authors_abbrev` | Card byline | e.g. `Yan et al.`, `Hill & Sibthorp` |
| `year` | Card byline | Four-digit year |
| `venue` | Card byline | Journal name |
| `abstract` | **Abstract** (expanded card) | The review's summary of the study |
| `doi_link` | **Access Paper** button | Full URL, e.g. `https://doi.org/10.1177/1074840714520717`. The button only appears when this starts with `http` |
| `filter1` | **Diagnosis** filter | |
| `filter2` | **Study Type** filter | |
| `filter3` | **Camp Type** filter | |
| `filter4` | **Session Length** filter | |
| `filter5` | **Outcome Category** filter | |
| `info1` | Data Collection Timing | Semicolon-separated, e.g. `first day of camp; last day of camp`. Shown as a bulleted list |
| `info2` | Methods | Semicolon-separated, e.g. `interviews; surveys`. Shown as a bulleted list |
| `info3` | Research Participants (table) | `Type=n` pairs separated by commas, e.g. `Campers=16, Parent Campers=11`. Shown as a small table with a total. Write `N/A` when a count isn't reported |
| `info4` | Participant Ages | |
| `info5` | Camp Location | |
| `info6` | Measures | |
| `badge` | SeriousFun smiley on the card | `TRUE` (or any code, e.g. `SFCN`) if the data were collected at a SeriousFun Children's Network camp. Blank or `FALSE` shows no smiley |

Filter columns become checkbox lists. Info columns are shown only when a card is expanded, and empty info cells are skipped.

### Tagging rules (important at 200+ articles)

Filter options are built from the exact text in the filter columns, so small differences create duplicate options.

1. **Separate multiple values with a semicolon:** `campers; siblings`.
2. **Use the same spelling and capitalization every time.** `surveys`, `Surveys` and `survey` become three separate options. Keep all filter values lowercase.
3. **Write durations in one format:** `7 days`, not `7-day` or `one week`.
4. **Check for typos before committing.** A misspelled value appears as its own option with a count of `[1]`. Scanning each filter list for `[1]` entries is a quick way to catch them.

## Changing labels, colors, or the title

Edit `assets/config.json`. It must stay valid JSON: keep the quotes and commas as they are, and make sure the last item in each block has no trailing comma.

- `site.pageTitle` / `site.pageSubtitle`: the page heading and subtitle. Also update the `<title>` and `<meta name="description">` in `index.html`, which are what search engines and link previews show.
- `filters.filterN.param`: the filter's name in shareable links (e.g. `days` gives `?days=7+days`). Changing it breaks links that were already shared.
- `filters.filterN.label`: the name of a filter group. Remove a block to hide that filter. Add `filter6` here and a `filter6` column in the CSV to add one.
- `filters.filterN.order`: optional list that sets the order of that filter's options by hand, for values that don't sort well alphabetically (Session Length uses it for its ranges). Spell each value exactly as it appears in the CSV. Values not in the list appear after it, alphabetically. Without `order`, options are alphabetical.
- `filters.filterN.valueSuffix`: optional text added after that filter's numeric values wherever they're shown, so the CSV can hold plain numbers. Session Length uses `" days"`, so `7` shows as "7 days" and `8-10` as "8-10 days"; values that don't start with a number (`Varied`, `N/A`) are left as they are. Values in `order` must include the suffix.
- `infoFields.infoN.label`: the name of a detail field. Fields appear in number order. Adding `"format": "list"` to a field shows its semicolon-separated values as a bulleted list. Adding `"format": "counts"` displays its `Type=n` pairs as a table; `nameHeading` and `countHeading` set the column headings, and `countHeadingSpoken` sets what screen readers say for a symbol heading like `#`. A `counts` field can also set `mergeField` (another field's column, e.g. `"info4"`) and `mergeHeading` (e.g. `"Ages"`) to show that field's `Type=value` pairs as an extra column of the same table, matched by group name. Research Participants uses this to show Participant Ages, which is then not listed separately. If a row's ages don't line up with its groups, they're shown as their own field instead, so nothing is lost.
- `badge`: the marker shown for rows whose `badge` column is filled in (anything except blank or `FALSE`/`NO`). `icon` is the image (currently the SeriousFun smiley, `assets/uploads/seriousfun-mark.png`, cropped from the SeriousFun media-kit logo). With `"iconOnly": true`, cards show just the icon, and `description` becomes its hover text and screen-reader text. The study panel always shows the icon with the description written out. `"filter": false` keeps it off the filter panel.
- `card`: what article cards show. Cards are for finding and sorting studies, so they only show filter fields. `fields` lists the filters shown as labeled lines (currently Diagnosis, Study Type, Camp Type, Session Length). `tags` is the filter shown as pills (currently Outcome Category), and `tagRows` is how many rows of pills a card has room for; pills that don't fit become "+N more" (optional `maxTags` caps the count too). Every card is the same height: titles get 4 lines and end in "…" if longer (the full title shows on hover, to screen readers, and in the study panel), each field gets one line, and an empty field shows "—". Values matching an active filter are highlighted. Everything else appears in the study panel.
- `filterLayout`: `"dropdowns"` shows each filter as a dropdown pill in one compact bar, which stays pinned to the top on tablets and desktops. Leave it out for the template's original layout with open filter panels.
- `filterToggles`: `false` removes the on/off switch beside each filter category, so every filter is always available.
- `venueFilter.enabled`: `false` hides the built-in journal (Venues) filter. Journal names still show on cards.
- `colors.primaryAccent`: the header band. It is automatically darkened so the white heading text stays readable.
- `colors.secondaryAccent`: buttons, links, checked filters and the keyboard focus outline. **It must have at least 4.5:1 contrast against white** (check at <https://webaim.org/resources/contrastchecker/>). The current `#0064B9` is 5.96:1.
- `branding.favicon`: the browser-tab icon. The current icon is Bootstrap Icons' [`signpost-2`](https://icons.getbootstrap.com/icons/signpost-2/), recolored to the secondary accent.

## Study details and sharing

- Selecting a card opens the study's full details in a side panel (full screen on phones). **Previous** and **Next** step through the studies that match the current filters.
- **Links reproduce what you see.** Filter choices are stored in the page address, and so is the open study, e.g. `…/MDSC-review/?diagnosis=cancer&days=7+days#study-5`. **Copy link to this view** (under the article count) and **Copy link** (in the panel) copy that address to share.
- Study links use the CSV `id` column (`#study-5` is the row with `id` 5). Don't reuse or renumber ids, or old links will open the wrong study.

## For developers

- `assets/js/database.js` loads the config and CSV and draws the filters and cards. When it's ready it fires a `litdb:ready` event on `document` and exposes a read-only `window.LitDB` interface: records, the currently filtered records, field labels, and shared formatting helpers.
- `assets/js/study-detail.js` is the study panel. It uses only `window.LitDB`. `StudyDetail.renderHTML(record)` returns a study's full detail layout for reuse elsewhere.
- New views (e.g. report export, charts) should follow the same pattern: a separate script that waits for `litdb:ready`, reads through `window.LitDB`, and reuses the shared helpers so values are formatted the same way everywhere.

## Accessibility

The site is built to WCAG 2.2 AA:

- Every control works by keyboard, and a "Skip to articles" link appears on the first Tab.
- Article titles are buttons that expand the card's details and announce whether they are expanded.
- Filter categories are labelled groups, and the article count is read out by screen readers whenever filters change.
- Text and controls meet contrast requirements. The layout reflows down to 320px wide with no sideways scrolling, and content stops widening at 1400px.
- The site respects the "reduce motion" setting and Windows High Contrast mode.

Filters are dropdown pills. Each pill shows how many options are selected, and the active filters appear as removable chips (e.g. "Diagnosis: cancer ✕") above the articles. That way someone opening a shared link can see what is filtering the list. On tablets and desktops the filter bar stays pinned to the top while scrolling. On phones it scrolls away, and a floating **Filters** button jumps back to it.

## Previewing locally

Because the page loads its data with `fetch`, opening `index.html` directly from the file system won't work. From the repository folder run:

```sh
python3 -m http.server 8000
```

Then open <http://localhost:8000>.
