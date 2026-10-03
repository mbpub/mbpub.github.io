# Project details

A lightweight static blog SPA that renders Markdown posts from `blog/`. It uses browser JavaScript and local libraries; there is no Node.js, npm, or build step.

## Requirements

- Git for Windows with Git Bash, for generating the post manifest.
- A modern browser with JavaScript enabled for the SPA.
- Python 3 or Python on `PATH` only for the optional local static server.

## Local use

From the repository root in Git Bash:

```bash
bash code/bash/index.sh
bash code/bash/start.sh
```

Open [http://127.0.0.1:8001/](http://127.0.0.1:8001/) in a browser. The generator uses Git Bash utilities and does not require Python. The local server uses Python's standard-library HTTP server; stop it with Ctrl+C. If port 8000 is occupied, choose another port, for example `PORT=8004 bash code/bash/start.sh`, then open `http://127.0.0.1:8004/`.

`code/bash/index.sh` recursively finds Markdown files named `YYYY-MM-DD-title.md` and regenerates:

- `blog/index.json`, the manifest used by the SPA.
- `blog/index.md`, a date-grouped Markdown archive linked from the no-JavaScript fallback.

If `blog/about.md` exists, it is treated as a standalone About page. It is not included in `blog/index.json` or the Archive view, and it does not need a date-based filename, date, or tags.

If `blog/cover.md` exists, it is treated as a standalone Cover page. It becomes the default Home page, is not included in the Archive view, and does not need a date-based filename, date, or tags. If it contains `<!-- last -->`, the app replaces that marker with a `Latest Entries` section listing up to five latest dated posts.

The script warns about invalid dates and relative Markdown links that escape `blog/`. Non-dated Markdown files are allowed as standalone linked pages and are skipped without a warning. It does not require a separate JSON validator.

## Writing posts

- Store posts and local images or other assets under `blog/`; subdirectories are supported.
- Files or folders whose names start with `_` are treated as private drafts and are excluded from generated indexes and feeds.
- Use the filename form `YYYY-MM-DD-title.md`, for example `blog/2026-12-02-first-post.md`.
- Within the first five lines, the first `# ` heading is the post title. Without one, the title is derived from the filename by removing the date prefix and `.md` suffix, then converting `-` and `_` to spaces.
- Optionally add `<!-- tags: tag1, tag2 -->` within the first five lines. Tags power search filters.
- When a section heading is followed immediately by a subheading, add at least one short factual line after the section heading before the subheading.
- Use relative links for assets and other posts. Links to indexed Markdown posts and standalone Markdown pages under `blog/` become SPA routes; use `#archive` for the archive page directly; image and asset paths resolve relative to the post.
- Markdown files under `blog/` without a dated filename stay out of the manifest and Archive, but when linked directly they still render and use their first `# ` heading as the page title.
- This can be used for standalone public profile pages such as `blog/projects/experience.md` that are linked from dated or indexed content.
- HTTPS images may be hosted outside `blog/`; they load without sending a referrer.
- Inline math uses `$...$`; block math uses `$$...$$` on its own block.
- Supported math commands are intentionally minimal: superscripts `^`, subscripts `_`, `\frac{...}{...}`, `\sqrt{...}`, Greek names such as `\alpha` and `\Omega`, and a few operators such as `\cdot`, `\times`, `\pm`, `\leq`, `\geq`, `\neq`, `\approx`, `\to`, and `\infty`.
- Advanced LaTeX features such as matrices, alignment environments, macros, and full TeX layout are not supported.
- YouTube embeds are allowed with `<iframe>` only for `https://www.youtube.com/embed/...` and `https://www.youtube-nocookie.com/embed/...` URLs. The target video itself must also allow embedding, otherwise YouTube will show that the video is unavailable in the embedded player.
- Posts are ordered newest first. When `blog/cover.md` exists it is shown when the site opens without a hash; otherwise the newest post is shown.

Regenerate the manifest after adding, removing, or renaming posts or changing their title or tags. The SPA fetches `config.json`, the manifest, and post Markdown with a timestamp query plus `cache: "no-store"`, so edits appear after reloading the page.

## Site configuration

Set `blogName` in the root `config.json`. Optionally set `blogDescription` to plain text shown under the blog name in the header. Optionally set `blogUrl` to an HTTP or HTTPS URL (absolute or relative); when set, the blog name in the header and footer links to it. Leave it empty or omit it to keep the default header link and plain footer name.

## Features

The site uses bundled local webfonts from `code/css/inter/` and `code/css/source-serif-4/` so typography stays consistent across machines without third-party font requests. Inter is used for body text and Source Serif 4 is used for headings.


- Hash routes: `#archive`, `#archive?year=2025&page=2`, `#archive?q=test`, `#archive?tag=azure`, and `#blog/<post-path>`.
- Use `#archive` directly when linking to the archive page from Markdown.
- Header navigation to Home (the cover page when `blog/cover.md` exists, otherwise the newest post) and Archive with semibold emphasis; plus capitalized newer/older post navigation.
- When `blog/about.md` exists, dated posts show an About link in the right-side post navigation, and the About page is available without being indexed as a dated post.
- When `blog/cover.md` exists, it becomes the Home page and remains excluded from Archive.
- If `blog/cover.md` contains `<!-- last -->`, the marker is replaced with a `Latest Entries` section linking to up to five latest dated posts.
- Browser tab titles combine the configured blog name with the current post or page title.
- Post headings include copy-link buttons for direct section links. After copy feedback, the button returns to its original chain icon.
- The generator can emit `blog/rss.xml` and `blog/atom.xml` for the latest five public posts when `config.json` defines `blogUrl`; `index.html` advertises them with `<link rel="alternate">` tags and the footer shows icon-only links to both feeds.
- Archive shows up to 10 posts per page. The current page is bookmarkable and the archive keeps its selected year, query, and tag in the URL; changing the year, query, or tag resets to page 1.
- The Blog archive shows each year's post count, includes title/tag filtering, and can be filtered by available post years and tags.
- Archive tag filters use compact buttons in a scrollable list, and on narrower tablet-sized widths they move below the archive controls and pagination instead of staying in a side column. Archive listings show tags under each post title.
- Automatically generated table of contents for post section headings; it moves beside the article on wide screens and stays above it on smaller screens.
- Title/tag filtering and tag counts directly within the Archive page.
- Light and dark themes, with the selected theme saved in local storage. Mermaid diagrams follow the active blog theme through a custom Mermaid palette instead of Mermaid's stock light and dark colors, and rendered node outlines use a 2px stroke for slightly stronger box borders.
- A footer button to return to the top of the current page, plus a small in-content loading message during slower route changes.
- Responsive layouts for phone and desktop widths; mobile navigation shows icons only while retaining accessible labels.
- Print styles omit interactive controls, including section heading copy-link buttons, hide embedded YouTube iframes, and keep post content legible on paper. In print, code blocks also drop the extra top spacing reserved for on-screen code action controls, and tables switch back from horizontal scrolling to fixed-width table layout so all columns stay on the page.
- Markdown tables keep top-aligned cell content, let columns shrink and wrap more before horizontal scrolling is needed, and still scroll horizontally when the available width becomes too narrow on screen. Syntax highlighting is available for Bash, Dockerfile, Python, JavaScript, C#, R, PowerShell, YAML, JSON, XML, and additional common languages. Shell-like fenced blocks tagged as Bash, sh, shell, or zsh use extra CLI-oriented highlighting for command words, flags, variables, and literals so multi-line command sequences remain easier to scan. YAML examples render more clearly when the fenced block includes a short Kubernetes-specific comment header, which gives the highlighter stronger context for nested manifest fields. YAML keys and values also use separate highlight colors so manifest structure is easier to scan.
- Mermaid diagrams in fenced `mermaid` code blocks, rendered client-side from the local `code/libs/mermaid.min.js` library without npm or a build step. The vendored Mermaid version is 13.0.0. Each rendered diagram includes a copy button for the Mermaid source and an open-image button that opens the rendered SVG in a new tab. The Mermaid palette is driven by the blog's light and dark theme tokens so diagrams switch with the site theme, Mermaid node borders render at 2px, the app applies explicit SVG text colors without forcing Mermaid's HTML-label colors, Mermaid line geometry follows the diagram text color for more reliable browser-side recoloring, and the initial page load runs a short sequence of Mermaid rerenders to catch late browser-side recoloring passes with less visible delay.
- Minimal built-in math rendering for `$...$` and `$$...$$`, with support for superscripts, subscripts, `\frac{...}{...}`, `\sqrt{...}`, selected Greek letters, and a few common operators. Dollar signs remain literal inside inline code spans and fenced code blocks, so code examples do not require `\$` only to avoid math parsing.
- Copy button on fenced code blocks for copying raw code, plus a small wrap toggle for long lines and an inline language badge such as `@ python` when the fenced block declares a language other than plain text. The `@` marker uses stronger emphasis than the italic language name, with a small visual gap between them. Mermaid diagram blocks use the same top-right action area for copying the Mermaid source and opening the rendered SVG in a new tab. The code action buttons sit just above the top-right edge of each code block so they do not cover the first code line. Code blocks use a very tight line height on the `<pre>` and code content so blank lines do not appear oversized, and the code text is slightly smaller than the main body text. Syntax highlighting is applied from plain code text before the highlighted HTML is inserted, which avoids Highlight.js warnings about unescaped HTML in rendered blocks.
- Embedded YouTube videos through safe iframe embeds.
- A `<noscript>` link to the generated Markdown archive.

## Security and dependencies

Markdown is rendered with Marked, sanitized by DOMPurify, highlighted with Highlight.js plus local PowerShell, Bicep, HCL/Terraform, and Dockerfile grammar modules, and Mermaid diagrams are rendered with the local Mermaid 13.0.0 browser bundle. The libraries are vendored under `code/libs/`; retain their accompanying license files when updating them.

Markdown scripts and event handlers are not executed. Keep the Content Security Policy in `index.html` restrictive and do not add inline scripts. Inline styles are currently allowed because Mermaid runtime rendering emits multiple inline style applications that are not practical to maintain with hashes alone in this no-build setup. Local images and assets must remain within `blog/`; external HTTPS images are allowed without a referrer, external links are marked with an arrow and opened in a new tab, and embedded iframes are limited to YouTube embed URLs with the related YouTube media domains allowed by CSP. DOMPurify allows standard safe links while restricting iframe embeds to the approved YouTube URLs. The app also limits generated links to safe targets such as HTTPS, `mailto:`, and `tel:`.

There is currently no automated test suite, build, or lint command. Validate changes by regenerating the manifest and checking the app in a browser.
