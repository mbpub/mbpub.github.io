# Copilot Instructions

## Project structure

This is a static Markdown blog SPA. The shell is [index.html](../index.html), application logic is in `code/js/`, and styles are in `code/css/`. Blog posts and their local assets live under `blog/`. User-facing setup and content details are in [details.md](./details.md); the implementation plan is in [plan.md](./plan.md).

There is no Node.js/npm workflow, build step, automated test suite, or linter.

## Commands

- Regenerate `blog/index.json` and the no-JavaScript Markdown archive: `bash code/bash/index.sh`. This uses Bash and standard shell utilities; it does not require Python.
- Start the local static server from the repository root: `bash code/bash/start.sh`. It serves on `http://127.0.0.1:8000/` by default, needs Python 3 or Python on `PATH`, and disables browser caching for local files; use `PORT=8004 bash code/bash/start.sh` if the default port is occupied.
- Optionally validate generated JSON when Python is available: `python -m json.tool blog/index.json`.
- No single-test command exists. Smoke-test the app in a browser using the local server; check archive, search/tag filtering, post links, relative assets, theme persistence, and previous/next navigation.

## Content layout and manifest

Posts are recursively discovered from `blog/` and use `YYYY-MM-DD-title.md` filenames. The date comes from the filename. Within the first five lines, the first `# ` heading sets the title; if absent, the filename's title portion is used. An optional `<!-- tags: tag1, tag2 -->` comment supplies tags.

The manifest is generated, not hand-maintained. Each entry has a blog-relative `path`, `title`, ISO `date`, and `tags` array. The generator sorts newest first, warns about invalid filenames/dates and relative Markdown links that escape `blog/`, and writes `blog/index.md` as a Markdown archive. `index.html` links to that archive inside `<noscript>`.

## Content guidelines

These posts are primarily personal learning notes and reference material, with some value as polished showcase content. When editing or rewriting posts, prioritize:

- fast recall and later reuse by the repository owner
- accurate, structured reference content
- compact summary tables, mappings, and checklists when they improve recall
- diagrams when they clarify relationships, flows, or layered views
- removing raw interview-prep tone, duplicated filler, or overly generic prose without flattening the notes into broad-audience blog style
- preserving enough polish that the content still reads well to others

Blog post style must stay factual and impersonal. Do not add opinions, recommendations, preference language, or option-style phrasing such as "good", "better", "best", "useful", "practical", "recommended", "prefer", or "Option A/B/C". Do not use rhetorical questions or question-and-answer phrasing where the text asks and then answers its own question. State facts directly.

Blog post structure should avoid stacked headings with no bridge text. Do not place one heading immediately after another, even when the second heading is nested under the first. When a heading is followed by another heading, add a short lead-in sentence or paragraph under the first heading that explains what the following subsection or subsections cover, unless the first heading is only the document title.

Do not add Markdown links inside blog section headings. Keep links in body text, lists, tables, and code-adjacent explanatory text instead of the heading line itself.

## Routing and rendering

The hash router in `code/js/app.js` handles `#archive`, `#archive?year=2025&page=2`, `#archive?q=test`, `#archive?tag=azure`, and `#blog/<encoded-blog-relative-path>`. With no hash it displays the newest post, or `blog/cover.md` when present; the header's Home link returns to this view. Archive year, page, query, and selected tag live in the hash. Fetch the config, manifest, and post Markdown with `cache: "no-store"` so local content edits appear after reload. Post headings and previous/next navigation labels are capitalized in CSS, and section headings automatically populate a linked table of contents that moves beside the article on wide screens and above it on small screens. Markdown links to indexed posts become SPA routes; resolve local images and assets relative to their source post and keep them within `blog/`. HTTPS images from external hosts are allowed with a no-referrer policy.

Paginate archive results client-side, showing no more than 10 posts at a time while retaining the complete manifest in memory. Derive archive year options and heading counts from the full manifest; reset the archive page to 1 when the year, query, or selected tag changes.

Keep the archive tag filters compact and scrollable so a large tag set does not overwhelm the page. On wide screens they stay in a side column; on small screens they move below the pagination controls.

Markdown is parsed with Marked 18.4.0, sanitized with DOMPurify 3.5.1, and code blocks are highlighted with Highlight.js 11.12.0 plus its local PowerShell grammar module. Keep these libraries local in `code/libs/`, retain their license files, and do not add a router dependency or package manager. Never execute scripts or event handlers from Markdown. Preserve the restrictive CSP and avoid inline scripts, event handlers, and styles.

When changing blog application code or behavior in `code/js/`, `code/css/`, `index.html`, `code/bash/index.sh`, or `config.json`, update the directly related user-facing documentation in [details.md](./details.md) in the same change.

When changing `code/css/styles.css`, `code/css/math.css`, `code/js/app.js`, or other user-loaded local CSS or JS files referenced by `index.html`, update the related cache-busting `?v=...` query strings in `index.html` in the same change. Leave vendored library file references unchanged unless the library file itself changed.

The configured blog name is `blogName` in the root `config.json`; optional `blogUrl` links the header and footer blog name to an HTTP(S) URL. Theme preference is stored in local storage.

## Git Bash

Copilot runs using a Git Bash shell on Windows.
