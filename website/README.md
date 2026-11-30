# Onboarder public website and documentation

Static source for https://onboarder.amit.codes/ and `/docs/`, describing
Onboarder **2.0.0**. The website is separate from the repository-scanning web app.
It has no runtime package dependencies or application server.

- `site/`: homepage, support/legal pages, shared theme, scripts, and local assets.
- `content/*.md`: 34 documentation guides.
- `content/pages.json`: titles, descriptions, groups, and reading order.
- `content/reference.json`: versioned commands, standalone MCP schemas, languages,
  and HTTP routes extracted from the tool. No credentials or private state.
- `build.py`: Python-standard-library builder; output is ignored `dist/`.
- `validate.py`: checks local links/anchors/assets, IDs, strict-CSP compatibility,
  search targets, and complete command/tool coverage.
- `extract-reference.mjs`: updates reference metadata from a compiled checkout.

## 2.0.0 documentation

The [2.0.0 changelog](https://onboarder.amit.codes/docs/changelog/) covers the
GitHub repository picker, Telegram setup, API-key model discovery, and
feature briefs. The [installation guide](https://onboarder.amit.codes/docs/installation/)
links the exact GitHub tag. The homepage npm command follows npm’s `latest`
tag, and the prebuilt Mac download is versioned separately.

Build revision `20261130-v200` retains the live site’s navigation and responsive
styles. Validation checked 42 HTML pages, 3,761 links and assets, and 322 search
targets. The deployed homepage and changelog passed at 390 px and 1440 px.

## Build and preview

```sh
python3 website/build.py
python3 website/validate.py
python3 -m http.server 4325 --bind 127.0.0.1 --directory website/dist
```

Open http://127.0.0.1:4325/. Publish **only `dist/`** to the static document root.
The authored Markdown, builder, and local verification artifacts are not public
web resources. No client-side router is needed: each page has its own directory
and `index.html`, so direct navigation and reload work with Nginx `try_files`.

## Update guides

Edit the controlled Markdown subset: headings, paragraphs, ordered/unordered
lists, fenced code, tables, links/images, emphasis, and quote callouts. Raw HTML
is escaped. Keep examples free of real credentials. Review claims against the
actual package release, especially permissions, storage, and security exceptions.

After changing TypeScript commands/tools, build the application first, then run:

```sh
node website/extract-reference.mjs
```

The content, visible version labels, builder version assertion, changelog, and
release descriptions must be reviewed together when changing the documented
release. The metadata extraction does not call tools or read user configuration.

## Browser behavior

- Cmd/Ctrl-K or `/` opens local documentation search. Queries stay in the browser.
- Search uses a static, same-origin JSON index, text-only result rendering,
  native-dialog focus, arrow-key navigation, and Escape.
- Mobile guide navigation and page TOCs remain separate from main site navigation.
- Code blocks copy their exact text, with selection fallback when clipboard
  permission is unavailable.
- The existing `im-theme` preference is preserved across the product and
  amit.codes domains. `/cookies/` resets it.
- Fonts, screenshots, the brand mark, and showcase film are hosted locally.
- Web screenshots retain their real 1.0.5 provenance in both themes. The terminal
  screenshot is a labeled 1.0.4 controlled example, not a live AI quality claim.
  Version 1.1.0 review/fix/triage capabilities are documented separately.

## Deployment

The VPS serves this site through `/srv/onboarder-site`. Website builds are kept
under `/srv/onboarder-releases/`; the public root becomes a symlink to a verified
release. Nginx routes, TLS certificates, the studio site, and Q3 stay separate.
Prepare a complete release, preserve the existing root as a dated backup, then
switch the symlink. Future switches can use `ln -s` plus `mv -Tf` for atomicity.
Run `sudo nginx -t` and verify HTTPS pages, HTTP redirects, actual 404 status,
video byte ranges, CSP, and neighboring applications after deployment.

Keep rollback releases and the backup outside the served directory. Record actual
release paths and verification in the VPS workspace deployment notes. Never put
SSH keys, tokens, or application credentials in this directory.

## Verification completed 11 October 2026

34 HTML documents (33 normal routes and the 404 document), 2,529 links/assets,
232 search targets, 70 slash commands, and 16 standalone MCP tools validated.
Local browser checks covered every normal route at 320, 768, and 1440 pixels;
there were no page errors, missing local assets, or horizontal overflow. Tested
search keyboard navigation, direct anchors, guide/header menus, theme persistence
and reset, exact code copying, gallery tabs/modal, installation tabs, and example
map selection/focus/reset. Light/dark mobile and desktop layouts were inspected.

## Theme image update — 11 October 2026

Added matched 1440×900 light/dark captures of the real 1.0.4 workspace and
file dependency view. Captures use tracked release source in a temporary
checkout, without AI or private credentials. The terminal and cinematic video
poster retain their native dark appearance. The shared theme controller selects
image sources on startup, theme toggles, stored preference changes, and reset.
Gallery tab selection keeps the image modal synchronized. Docs image variants
are generated by the builder and checked by the validator.

Verified both themes, all three gallery tabs, full-image view, theme persistence
after reload, docs images, mobile layout, and preference reset. Original release
root: `/srv/onboarder-releases/20261011-images2`; the prior docs1 build remains
available for rollback.

## Fixed dark UI screenshots — 11 October 2026

Refreshed the dark Explorer and Workspace JPEGs from the current application
source, including the corrected dark diagram panels, connection contrast, and
readable zoom controls. The app scans a temporary copy of its source, keeping
private machine paths and configuration out of the screenshots. These dark
images preview local UI improvements; npm/GitHub still publish version 1.0.4.
Light captures and the terminal layout preview retain their published provenance.

New image filenames avoid reusing cached pale-panel screenshots. Gallery tabs,
the full-image viewer, and documentation theme mappings use the refreshed
assets. Script/style revision is `20261011-images3`. The complete 66-file build
was verified by SHA-256 before atomically activating
`/srv/onboarder-releases/20261011-images3`; images2 remains available for rollback.
Static validation and local/public theme, modal, reload, docs, mobile, and
preference reset checks passed with no first-party page errors or missing assets.
# Live documentation enhancement — 17 October 2026

Current product release: `20261017-docs2`. The docs shell now includes
`site/docs-motion.css` and `site/docs-motion.js`, progressive reading feedback,
motion preferences and an animated overview schematic. Markdown and runtime
reference metadata remain unchanged. Build with `python3 build.py`, validate
with `python3 validate.py`, and stage a new immutable release before publishing.
Evidence and deployment/rollback details: `../docs-redesign/README.md`.


## 1.0.5 release — 18 October 2026

Preserves the live 17 October homepage and documentation-reader improvements.
Adds repository-intelligence, lightweight-graph and VS Code guides, refreshes
commands/MCP schemas from 1.0.5, updates installation/release links and documents
tab-memory provider keys. Historical terminal captures keep their real 1.0.4
provenance. Build revision: `20261018-v105`.


## 1.1.0 release update — 22 October 2026

Build revision `20261022-v110`. Homepage installation and release copy now match
public npm/GitHub 1.1.0. Three new guides cover contextual AI review, exact-approved
fixes/real verification and read-only PR triage; source reference metadata contains
70 slash commands and 18 standalone MCP tools. Review/export/policy provenance,
VS Code 0.2.0, tab-memory credentials, source artifact privacy and the fixed KaTeX
advisory are updated. Scope and live-provider limitations remain explicit.

Preserve the 17 October owl/scroll/docs-reader design and original screenshot
provenance. Deploy only the validated static build, with the previous release
kept for atomic rollback. This website update does not upgrade the VPS CLI or
change Nginx/TLS, authentication, neighboring sites or the published v1.1.0 tag.

## 1.2.0 release — 28 October 2026

Build revision `20261028-v120`. Preserves the existing homepage/docs-reader
design and authored guides, adds the shared workspace refresh and a Mac guide,
and exposes the Apple Silicon 0.1.6 development DMG/ZIP through GitHub Releases.
Downloads clearly disclose ad-hoc signing, no notarization and macOS 14+; no Intel
artifact is linked. npm installation examples and current docs metadata use 1.2.0.
The website remains static; no public repository-reading server is enabled.
Deploy only the validated dist tree and retain the existing release for rollback.

## Direct downloads and terminal install — 28 October 2026

Revision `20261028-downloads1` makes the hero's primary action a direct Apple
Silicon Mac DMG download and adds the same shortcut to desktop headers. The
versioned npm command directly beneath it has a keyboard-accessible Copy button,
nearby status feedback and manual-copy fallback. The existing installation tabs
keep their copy behavior. Current signing status remains visible beside the Mac
action until a real Developer ID-signed and notarized replacement is available.

## 1.4.0 release — 23 November 2026

Build revision `20261123-v140`. The canonical sites are now
`https://amit.codes/` and `https://onboarder.amit.codes/`. The separate
portfolio source is maintained outside this repository and is not included in
the npm package. The Onboarder site no longer promotes Q3.

The release changes domain metadata, canonical links, install examples, the
portfolio and public documentation. It does not change CLI, API or MCP behavior.
Legacy `intellimatrix.in` hostnames redirect to the new domains.

## 1.3.0 release — 23 November 2026

Build revision `20261123-v130`. Preserves the established homepage and docs-reader
design, adds the Phase 4B Change Stack guide and homepage section, and updates
installation commands, runtime command/MCP metadata and current docs labels to
1.3.0. The 0.1.6 Mac preview remains a separate historical download containing
core 1.2.0; its signing and platform requirements are unchanged.

The public website remains static and does not expose a repository scanner. Deploy
only the validated `dist/` tree as a new immutable release, preserve the previous
release for rollback, and leave Nginx, TLS and neighboring applications unchanged.

## 1.5.0 release — 25 November 2026

Build revision `20261125-v150`. Updates install/changelog/macOS docs to **1.5.0**
and **macos-v0.1.7**, refreshes extracted reference metadata (`/update`, `/api/update*`),
and links direct downloads to `Onboarder-0.1.7-DEVELOPMENT-arm64.dmg`.
