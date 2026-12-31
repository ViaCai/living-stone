# 📖 Living Stone

[简体中文](README.zh.md) · **English**

**Read ebooks directly inside Obsidian — EPUB, FB2, PDF, MOBI, AZW3, CBZ, DOCX and TXT — keeping the book's original typography, highlighting and notes, Traditional ↔ Simplified Chinese conversion, and Bible reference detection with Bible Search and Reader.**

Works on desktop and mobile (Windows, macOS, Linux, Android, iOS).

> **Feedback & issues**: [GitHub Issues](https://github.com/ViaCai/living-stone/issues) · For related features such as the annotated Bible and Hymns, join QQ group **1128049033**. [Latest Release](https://github.com/ViaCai/living-stone/releases/latest) · In-plugin **Settings → About** offers a usage guide and the full changelog.

---

## What it does

**Read.** EPUB (plus FB2, PDF, unprotected MOBI / AZW3, CBZ comics, DOCX, and TXT) renders directly in the Obsidian workspace — no external reader needed. Two-column pagination turns like a real book, or switch to scroll mode. Light, sepia, dark, and E-ink themes follow Obsidian's light/dark mode automatically; font family, size, line height, alignment, page width, and first-line indent are all adjustable. The table of contents comes from the book's own navigation and headings, and full-text search covers the entire book. Scanned PDFs, PDFs with a few damaged pages, and CJK PDFs without embedded fonts are handled, SVG illustrations in EPUB are visible, and large PDFs can be read while they are still loading.

**Original typography preserved.** Living Stone parses the book's CSS and inline element styles to restore bold, italic, colored emphasis, and "reveal on click" hidden content. Neutral black / gray text is mapped to the reader's theme color so dark mode never leaves unreadable black text; red, blue, and other emphasis colors are preserved and automatically brightened in dark themes. Original `<aside epub:type="footnote">` footnotes become tap-to-open popovers, and the yellow "Scripture" image buttons in morning-devotional / study EPUBs open a verse popover instead of flattening footnotes into the body text.

**Chapters start on a new page.** Every EPUB chapter boundary is explicit: in pagination mode each chapter begins on a new page; in scroll mode each chapter is rendered independently instead of joining one long scroll stream. Drag past the end of a chapter and blank space stretches at its end (without revealing the next chapter's text early); release past the threshold and the next chapter slides in from the bottom edge and stops at **its beginning**. Dragging down at the start of a chapter switches symmetrically to the **end of the previous chapter**. The threshold is about 20% of viewport height, and 180px of accumulated wheel / trackpad scroll works too; below the threshold the blank space springs back smoothly.

**Bible reference linkage.** With [Bible Search and Reader (BSAR)](https://github.com/ViaCai/obsidian-bible-search-reader) installed, opening an EPUB scans references such as "John 3:16", "Genesis 1:1", or "【太1:5】" once at the `bookHtml` stage without modifying BSAR's source. Single-click opens the BSAR verse card; double-click jumps straight to the corresponding chapter in the Bible reader. Multi-reference expressions like "1 John 1:18, 3:16" are parsed completely with correct book, chapter, and verse numbers, while `<sup>` footnote / note numbers are skipped so ordinary digits are not misread as verses. Linkage, single-click popover, and double-click jump can be toggled separately in Settings.

**Traditional ↔ Simplified Chinese.** Powered by `opencc-js` phrase-level dictionaries, with whole-book display conversion (Traditional → Simplified / Simplified → Traditional) and an independent book-title display conversion (follows body text by default). Selected text can be converted instantly from the "More" menu, then copied or turned into a note; bookshelf search matches both scripts. Conversion affects the display layer only — **the EPUB file, original note text, and saved highlights are never modified**.

**Highlights, notes, and progress.** Six highlight colors with optional comments; export a book note or append entries to a book note as Markdown inside your vault, with links back to the exact location in the book. Structured annotations are the single source of truth; Markdown notes are derived output. Reading position is paragraph-anchored and stored in the vault alongside the bookshelf, progress, and history, so it syncs across devices with your existing sync solution (Obsidian Sync, iCloud, Google Drive, Remotely Save, etc.).

**Bookshelf.** Covers, categories, and reading progress at a glance; add a book folder or drag books in directly. Renaming or moving a book preserves progress, highlights, and links. From a book's **⋯** menu you can assign a shelf (Next / Reading / Finished) and a star rating, or import highlights and notes from KOReader and Kindle into the matching book (new KOReader highlights can also be imported automatically). Reading progress, shelf, rating, and quote count can optionally be written to the book note's frontmatter for Bases. The search box filters by title by default; tap **全文** (Full Text) to search the body text of all books in the library, or long-press / right-click / Shift+Enter to pick multiple folders, categories, or reading states as the scope. Simplified and Traditional Chinese are equivalent in search, results are grouped by book and paginated 50 per page, tapping a hit jumps straight to the passage with the keyword highlighted, and focus switches pause / resume the scan automatically. The local-only index lives in IndexedDB and never writes to your vault.

**Reading extras.** Footnotes open in a small popover without losing your page; after jumping via contents, search, or links, a "Back to XX%" button returns you to where you were. Turn a highlight into a shareable quote image (square, portrait, or story) or drag it into a note, Canvas, or Excalidraw with a link back to the passage. Settings → Home includes a day-by-day reading map for the year, finished-book count, and a yearly goal.

**Update check.** On startup Living Stone checks GitHub for the latest Release and prompts when a new version is available. Upgrading from the old Markdown reader presents a paged walkthrough showing legacy data cleanup, what's new, and a quick usage guide, and reminds you that old `.md` books may be deleted manually. Regular upgrades show Living Stone's own Chinese release notes; **Settings → About → What's New → Show** displays the current notes and full history at any time.

---

## Interface preview

**Library and categories**: covers, category tabs, and reading progress in one place; add books, filter by category, and search by title on the same screen. Progress, highlights, and links survive renaming or moving a book.

![Library view: covers, category tabs, and Add Books](docs/images/screenshot-library.jpg)

**Two-column reading and original typography**: two-column pagination turns like a real book, preserving the original illustrations, bold headings, and colored emphasis. Footnote superscripts open as popovers instead of flattening notes into the body text, and text colors adapt to light and dark themes.

![Two-column reading view: original illustration, bold heading, and tap-to-open footnote superscript](docs/images/screenshot-reading.png)

**Title search and library-wide full-text search**: type a keyword in the library search box to filter books instantly (Traditional / Simplified equivalent); tap **全文** to search inside the books themselves, long-press to choose a scope, and use the **×** button to clear the box in one tap.

![Library search view: instant filtering by book title](docs/images/screenshot-search.png)

---

## Installation

Living Stone is not yet listed in Obsidian's official community plugin directory. Install it in one of the following ways:

### Via BRAT (recommended for beta updates)

1. Install and enable **BRAT** from Obsidian's community plugins.
2. BRAT → *Add Beta plugin* → enter `ViaCai/living-stone`.
3. Enable **Living Stone** in the community plugin list.

### Manual installation

Download `main.js`, `manifest.json`, and `styles.css` from the [latest Release](https://github.com/ViaCai/living-stone/releases/latest), place them in `<vault>/.obsidian/plugins/living-stone/`, reload Obsidian, and enable the plugin.

**Upgrading from the old Markdown reader does not preserve legacy settings or reading data**: on first launch Living Stone automatically clears old settings in `data.json` plus `history.json`, `reading-now.json`, `library-index.json`, and `marks-cache.json`, and notifies you after cleanup. Your existing `.md` books are **not** deleted automatically and are no longer read by the new version; you may delete them manually when no longer needed. If you plan to roll back to 1.1.24, back up the plugin directory (including `data.json`) and keep your `.md` books first; rollback only requires restoring the old three program files, without uninstalling the plugin.

> To use BSAR verse linkage, also install and enable **Bible Search and Reader**. Without it, EPUB reading, script conversion, and notes continue to work normally.

---

## Usage and settings

- **Open a book**: add a book folder in the bookshelf and click a cover, or open a supported file directly from Obsidian's file explorer (EPUB, FB2, PDF, MOBI, AZW3, CBZ, DOCX, TXT; MOBI / AZW3 must be DRM-free).
- **Contents & search**: open the table of contents on the left of the reading view to jump between chapters; full-text search locates text across chapters.
- **Library-wide full-text search**: in the bookshelf, the **全文** button is off by default (title search); tap it to search all books' body text, long-press / right-click / Shift+Enter to select multiple folders, categories, or reading states. Results list every book in scope (no result cap), 50 per page with a page-number jump bar fixed below the search box; tap a hit to jump to the passage. Search ignores Simplified / Traditional differences, and result snippets and titles follow your script-conversion setting. A blue top line on the search box shows library indexing progress (full width = 100%), a red bottom line shows candidate scan progress (full width = done). Exiting full-text mode clears the search box, and **×** clears it at any time. Index options (PDF opt-in, rebuild, clear) are under **Settings → Features → Full-text search**.
- **Highlights & notes**: select text and choose a highlight color or add a comment; the selection "More" menu exports notes, copies a quote, or converts between scripts. From a book's **⋯** menu, import highlights from KOReader / Kindle or set a shelf and star rating; quote images and drag-and-drop are also available from highlights.
- **Yearly reading goal**: Settings → Reading sets the yearly book goal (0 = off), and Settings → Home shows the day-by-day reading map, finished books, and goal progress.
- **Bible linkage**: configure toggles under **BSAR Scripture Linkage** in Settings; reopen the book for changes to take effect.
- **Script conversion**: configure body and title conversion under **Features** in Settings; the selection menu switches are on the same page.
- **Chapters start on a new page**: toggle in display settings; turning it off returns scroll mode to a continuous scroll stream.
- **Plugin usage guide**: Settings → About → **Plugin Usage Guide**, with a 6-screen quick tour and a 22-screen step-by-step guide.
- **What's new**: Settings → About → **What's New → Show**, for current release notes, update history, and GitHub Releases.

---

## Release notes

**Current version: 2.1.0 — Upstream 5.1.0 Core Upgrade**

- **Core upgrade**: fully merged elton-reader **5.1.0** (MIT) as the new core while keeping every Living Stone customization — BSAR verse linkage, Traditional ↔ Simplified conversion, original book CSS and hidden-content restoration, footnote popovers, independent chapter rendering and drag-to-switch chapters in scroll mode, library-wide full-text search, our own guide / settings / About / update dialogs and branding. Upstream branding, AI, TTS, translation, Telegram, and payment entry points remain removed.
- **New formats**: alongside EPUB / FB2 / PDF, added DRM-free Kindle books (MOBI / AZW3), comics (CBZ), Word documents (DOCX), and plain text (TXT).
- **Rendering & PDF fixes**: scanned PDFs no longer show blank pages, partially damaged PDFs open, CJK PDFs without embedded fonts render text, SVG illustrations in EPUB are visible, large PDFs load incrementally while paging, position is preserved after changing font size / family / device, and PDF display on landscape phones and older Android / iOS builds is fixed.
- **Highlights & notes**: import highlights and notes from KOReader and Kindle with correct in-book placement, plus automatic import of new KOReader highlights; footnotes open in a popover without leaving the page; quotes can be rendered as images (square, portrait, or story, with cover and attribution) or dragged into notes, Canvas, and Excalidraw; a "Back, XX%" action returns to your previous position after TOC, search, or link jumps.
- **Shelves & yearly stats**: "Continue / Reading / Finished" shelves with five-star ratings; shelf, rating, progress, and quote count are written to book note properties for Bases; the About tab adds a yearly reading calendar, books finished, and an annual goal.
- **Settings & localization**: settings are grouped into tabs and reflow automatically when panels open or close without losing your place; fixed a bug that created a folder per typed character in a path setting; filled in all remaining Russian UI strings (279 Chinese, 589 English) so neither Chinese nor English mode falls back to Russian; both READMEs, the in-plugin guide, and the settings walkthrough now match the actual 5.1.0 UI.
- **File size note**: `main.js` is about 5.87 MB (embedded PDF worker / WASM / cmaps and conversion dictionaries), above Obsidian Sync Standard's 5 MB file limit and triggering the community directory size warning. Remotely Save, iCloud, network drive, or local sync are unaffected; reading stays fully offline.
- **2.0.4 — Library-wide Full-Text Search & Search Box Refinements**: added the library **全文** button to search body text across all books, with Simplified / Traditional equivalence, multi-select scope, uncapped paginated results, focus-aware pause / resume, a local IndexedDB signature index, search progress lines, one-tap clear, and smaller cover caches.
- **2.0.3 — Mobile External Panel Interaction Fixes**: fixed the soft keyboard in BSAR, Hymns, and the verse-reference popover opened while reading; corrected double-subtracted keyboard height on Android that collapsed the BSAR panel, kept the verse popover pager inside its frame after hiding the keyboard, and hid unresponsive native bars while the reader steps aside. The persistent drawer panel is preserved.
- Moved the "📖 返回《书名》" (Return to book) button to the top title bar of the external panel — left-aligned with right-side ellipsis for long titles and a clear button appearance — so it avoids the status bar / dynamic island without covering Scripture text or the hymn player; it follows panel switches and restores the library on return.
- **2.0.2 — Branding & Mobile Bible Sidebar Fix**: unified all remaining upstream brand strings (`Book Reader` / `Elton Reader`) to **Living Stone** across the ribbon icon, reader title, library subtitle, commands, menus, settings, notices, and About dialog; added an explicit Bible sidebar entry and a bridge to Bible Search and Reader.
- **2.0.1 — Community Directory Compliance Fix**: removed `Obsidian` from the manifest description, restored a standard MIT `LICENSE` recognized by GitHub, made `README.md` the English primary document (Chinese in `README.zh.md`), and reduced `main.js` below 5 MB (4,816,365 B) for Obsidian Sync Standard users.
- **2.0.0 — EPUB Rewrite**: Rebuilt from elton-reader 5.0.4 (MIT) as an EPUB reader, removing the old Markdown reading features; legacy settings and reading data are cleared automatically on upgrade with an on-screen notice, and old `.md` books may be deleted manually. Three rollback layers are kept (old plugin backup, `backup/1.1.24` tag, and the frozen `main` branch).
- Added BSAR verse linkage, Traditional ↔ Simplified conversion, original CSS and hidden-content restoration, theme-aware text color mapping in dark mode, footnote / verse popovers, chapters starting on a new page, and independent chapter switching in scroll mode.
- Fixed `NaN` book/chapter display in verse popovers, only the first reference of multi-reference expressions being detected, `<sup>` footnote numbers misread as verses, and Scripture buttons failing to open after switching books.
- Settings, About, guide, update dialogs, and outbound links are all handled by Living Stone; automatic update prompts and release notes use Living Stone's own Chinese copy and changelog.

For the full itemized list see [CHANGELOG.md](CHANGELOG.md), the in-plugin **What's New** dialog, and [GitHub Releases](https://github.com/ViaCai/living-stone/releases). Changelogs for the older 1.1.24 Markdown reader and earlier versions remain available in **What's New → Update History** inside the plugin.

---

## Privacy and network use

**Reading works fully offline.** Books, progress, highlights, notes, and conversion dictionaries are bundled with the plugin on your device; nothing is uploaded, and there is no telemetry, analytics, or advertising.

Only one network request is enabled by default:

| Purpose | Service | Data sent | Default |
| --- | --- | --- | --- |
| Check for new versions | GitHub `api.github.com` (latest Release of `ViaCai/living-stone`) | A single version query, with no personal information | **On** — disable in Settings → About → New version reminder |

- External network images inside EPUB files are not loaded; the update dialog requests no remote screenshots.
- The interface screenshots in this README and the donation QR code at the bottom are loaded by GitHub when rendering the page, and are unrelated to plugin runtime.

---

## elton-reader origin and license

Living Stone's modifications, additions, and overall distribution are licensed under the **MIT License** (`Copyright (c) 2026 ViaCai`); see [LICENSE](LICENSE) for the full text.

Living Stone is a customized distribution derived from [swayinfo/elton-reader](https://github.com/swayinfo/elton-reader) (**Book Reader**, Copyright © 2026 Elton Labs, MIT License). Thanks to [swayinfo](https://github.com/swayinfo) and Elton Labs for the original project. The upstream original code remains under its original MIT License, with the upstream `Copyright (c) 2026 Elton Labs`, full MIT license text, and attribution preserved.

Built on the 5.1.0 upstream kernel, Living Stone modifies, removes, and adds code as permitted by the upstream MIT License: upstream branding, AI, text-to-speech, translation, Telegram, and payment entry points were removed; the Settings / About / Guide / What's New shell was replaced; BSAR verse linkage, script conversion, original style restoration, and independent chapter scrolling were added. See [docs/UPSTREAM.md](docs/UPSTREAM.md) for the layering baseline, custom layer, and rules for absorbing future upstream updates.

This distribution is independently maintained by [ViaCai](https://github.com/ViaCai) and is **not** an official release of Elton Labs, carries no upstream endorsement, and receives no technical support or liability from upstream. Upstream names are used only to accurately state provenance and fulfill license attribution obligations. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for full licensing and attribution; `NOTICE.md` and the "Bundled license information" section in the bundled `main.js` also list the original licenses and copyright notices of third-party dependencies including epub.js, PDF.js, JSZip, localForage, @xmldom/xmldom, and opencc-js.

Bible Search and Reader is a separate plugin and is not part of Living Stone; obtain it from [its repository](https://github.com/ViaCai/obsidian-bible-search-reader) and follow its own license.

Please report Living Stone issues and suggestions to [ViaCai/living-stone/issues](https://github.com/ViaCai/living-stone/issues) or QQ group **1128049033**, not to the upstream repository.

---

## Build from source

```bash
npm install
npm run build      # generates main.js
npx eslint src/    # community plugin lint checks
```

`src/main.js` is the plugin source, `src/custom/` holds Living Stone's own modules, and `main.js` at the repository root is the esbuild bundle (including npm dependencies and license information). See [docs/UPSTREAM.md](docs/UPSTREAM.md) for maintenance and upstream-merge checklists.

---

## ☕ Support my work if this plugin helps you

Galatians 6:10 — "So then, as we have opportunity, let us do good to everyone, and especially to those who are of the household of faith."

<img src="https://raw.githubusercontent.com/ViaCai/bitiful-helper/main/images/wechat-pay.png" alt="WeChat Pay QR code" width="240" />
