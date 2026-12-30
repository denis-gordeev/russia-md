# Russia.md

`Russia.md` is a Russia-focused fork of [frank890417/taiwan-md](https://github.com/frank890417/taiwan-md). It keeps the upstream category-first country-atlas structure, then rebuilds the active site around Russia-specific content, links, and agent-facing documentation.

Active fork:

- [denis-gordeev/russia-md](https://github.com/denis-gordeev/russia-md)

Original upstream:

- [frank890417/taiwan-md](https://github.com/frank890417/taiwan-md)

## Scope

- Preserve the useful 12-category information architecture from `taiwan-md`
- Rebrand the active site as `Russia.md` while explicitly keeping fork lineage visible
- Replace active Taiwan-specific content with a clean Russia starter corpus under `russia-knowledge/`
- Keep archived upstream material under `legacy-content/` and `legacy-pages/` instead of deleting provenance
- Ship repo-local skill bundles under `skills/` covering Gosuslugi, VK, Yandex, DaData, CBR, FNS, banking, telecom, document-signature, and marketplace integrations for LLM agents

## Status

This is still a foundation fork, not a finished editorial product. The active site now builds from the Russia corpus and deploys through GitHub Pages for the forked repository.

## Progress Plan

- [x] Fork upstream `taiwan-md` and preserve its structure as the base
- [x] Replace the active content source with `russia-knowledge/`
- [x] Remove active Taiwan-specific pages and move upstream leftovers into `legacy-*`
- [x] Create starter Russia articles across 12 categories
- [x] Add `SKILLS.md` for Russia-oriented agent integrations
- [x] Create and push the active fork to `denis-gordeev/russia-md`
- [x] Enable GitHub Pages for the fork and deploy the current site
- [x] Connect the custom domain `russia-md.ru` in GitHub Pages
- [x] Restore visible attribution that this project is a fork of `taiwan-md`
- [x] Replace placeholder GitHub links on the site with the real fork URL
- [x] Split the monolithic `SKILLS.md` brief into repository skill folders
- [x] Add first-wave repo-local skills for ESIA, VK, VK ID, DaData, Yandex, CBR, and FNS
- [x] Add `agents/openai.yaml` metadata for repo-local skills
- [x] Add second-wave skills for banking and marketplaces
- [x] Add references and example payloads for each current skill
- [x] Add shared schemas and per-skill output schemas for current skills
- [x] Add automatic validation for example payloads against skill schemas
- [x] Run skill validation in the GitHub Pages build workflow
- [x] Add a dedicated CI workflow for skill validation outside deploys
- [x] Add cross-skill composition guides for identity, onboarding, and marketplace workflows
- [ ] Finish DNS propagation for `www.russia-md.ru` and enable HTTPS
- [x] Add skills for telecom, document-signature, and marketplace ops beyond the first wave
- [ ] Add icons/assets for high-value skills in `agents/openai.yaml`
- [ ] Add scripts/templates for high-friction integration workflows
- [ ] Add richer schema coverage for nested objects and stricter cross-field validation
- [ ] Add pull-request checks for content quality and editorial consistency
- [ ] Add machine-readable composition manifests for multi-skill orchestration
- [ ] Add scenario templates for OTP recovery, signature packets, and marketplace incident response
- [x] Add validation that every skill ships metadata, references, schemas, and examples together
- [x] Update GitHub Actions dependencies for Node 24 compatibility before the June 2026 runner switch
- [ ] Add higher-level operator playbooks that connect skills to site content and category pages
- [ ] Add Russia-specific charts, maps, and supporting datasets
- [ ] Expand each category beyond the single starter essay
- [ ] Add a stronger editorial policy and sourcing checklist
- [x] Add schema-level validation for `agents/openai.yaml` metadata fields and allowed UI keys
- [ ] Add scenario template bundles under skills for ready-to-run operator handoffs
- [x] Add CI checks for broken local links inside `README.md`, `SKILL.md`, and docs pages
- [x] Add schema fixtures and negative tests for invalid skill bundles to harden the validator
- [x] Add incremental `check:skills` support for changed skill folders to speed up local iteration
- [x] Add linting for referenced asset paths in `agents/openai.yaml` before icons land
- [x] Add anchor-aware link validation for local markdown references with `#fragment` checks
- [x] Add support for validating shared schemas and validator inputs separately from changed skill folders in `check:skills:changed`
- [ ] Add first local icon asset set and wire it into `agents/openai.yaml`
- [x] Add negative tests for broken markdown anchors and invalid metadata/icon paths
- [x] Add front-matter-aware markdown validation for docs and skill references
- [x] Add fixture coverage for missing bundle files and shared-schema regression cases
- [x] Run incremental skill and Markdown validation against the base parent of the pull-request merge commit before the full pass
- [x] Recheck inbound Markdown links when a target document or heading changes
- [x] Add fixture coverage for malformed front matter and invalid markdown link syntax edge cases
- [x] Teach the validator to report all markdown-link failures in one pass instead of failing on the first error
- [x] Add line-aware markdown diagnostics so broken links report the source line number
- [x] Extend incremental validation to repository docs outside `skills/` when only shared references or `README.md` change
- [x] Add pull-request workflow split so PRs run `check:skills:changed` before the full fixture suite
- [x] Add nearest-anchor suggestions for broken markdown fragment diagnostics
- [x] Add a small validator unit for line-number handling in front-matter-heavy markdown files
- [x] Reuse installed dependencies across skill-validation jobs to cut repeated `npm install` work in CI
- [x] Add a dedicated validator flag for staged-path or explicit-path validation outside git-status heuristics
- [x] Add repository community-health docs and contribution templates for issues, PRs, conduct, governance, and security
- [x] Scope repository markdown validation to explicit `--paths` / `--staged` inputs when only selected docs changed
- [ ] Add automated dependency update policy for validator and site tooling
- [ ] Add contributor-facing docs for how CODEOWNERS, issue forms, and review lanes map to content vs tooling changes
- [x] Recheck links from unchanged Markdown documents when a linked file is moved or deleted
- [x] Add clearer no-op validator output for path-scoped runs with no skill or markdown targets
- [x] Add path-scoped validator diagnostics that distinguish unmatched paths from ignored non-markdown files
- [x] Add fixture coverage for staged and changed no-op validator runs outside `--paths`
- [x] Add directory-aware `--paths` expansion for repo docs and shared references
- [x] Add capped/truncated `--paths` diagnostics for large ignored or unmatched path sets
- [x] Add directory-aware `--paths` expansion for direct skill-folder selections
- [x] Add fixture coverage for mixed directory-scoped `--paths` selections that combine tracked docs with ignored paths
- [x] Add capped/truncated anchor-suggestion output when headings generate many similar slugs
- [x] Add fixture coverage for anchor-suggestion fallbacks when no close heading exists
- [x] Add fixture coverage for direct skill-folder `--paths` selections and nested subpaths
- [x] Add capped/truncated diagnostics when a markdown validation run surfaces many broken links at once
- [x] Add validator diagnostics for malformed YAML in `agents/openai.yaml` with file-local context, similar to markdown front matter errors
- [x] Add fixture coverage for truncated `--paths` diagnostics when ignored markdown and unmatched inputs are mixed in one run
- [ ] Add fallback fixture coverage for malformed `agents/openai.yaml` cases that do not report parser line/column data
- [x] Add aggregated diagnostics truncation when many markdown failures occur across both skill docs and repo docs in one run
- [ ] Skip full fixture runs on PRs that only touch editorial docs outside validator-owned paths
- [ ] Add a shared composite GitHub Action or reusable workflow for Node setup + cached install across validation jobs
- [x] Make markdown-error truncation configurable for local debugging while keeping CI output capped by default
- [x] Group repeated markdown validation failures by source file before applying global truncation
- [x] Add fixture coverage for truncated markdown diagnostics during path-scoped `--paths` runs
- [x] Add fixture coverage for invalid `--markdown-error-limit` CLI/env inputs and grouped truncation overrides
- [x] Add per-file summary counts when grouped markdown truncation hides later files
- [x] Rank nearest-anchor suggestions by slug family before generic edit distance so repeated heading variants stay grouped
- [x] Add fixture coverage for line-number diagnostics when one front-matter-heavy markdown file reports multiple broken links
- [x] Add validator coverage for explicit HTML `id=""` anchors inside front-matter-heavy markdown docs
- [x] Add fixture coverage for hidden per-file truncation summaries when more than five files are suppressed at once
- [x] Make the hidden-file truncation summary limit configurable separately from the visible markdown error cap
- [x] Add path-scoped fixture coverage for `--markdown-hidden-file-limit` so scoped runs keep predictable hidden-file summaries
- [x] Surface the active hidden-file summary override in truncation diagnostics so local debugging can see which cap applied
- [x] Keep nearest-anchor family ranking stable when mixed explicit HTML `id=""` anchors and repeated heading slugs coexist in one document
- [x] Add fixture coverage for nearest-anchor family ranking in front-matter-heavy markdown files with repeated headings
- [x] Add a small validator helper test for repeated-heading slug-family ordering so future truncation or scoring tweaks do not reshuffle suggestions silently
- [ ] Add fixture coverage for hidden-file summary wording when the visible markdown error cap is disabled and only grouped source summaries remain relevant
- [ ] Distinguish default vs CLI/env origin for markdown truncation caps in validator diagnostics when operators need provenance, not just the active numeric limit
- [x] Add CRLF front-matter fixtures so source line diagnostics stay correct across Windows-authored markdown
- [x] Add coverage for percent-encoded and non-ASCII markdown fragments, including malformed URI escape diagnostics
- [x] Detect duplicate explicit HTML anchor IDs before ambiguous links reach the site build
- [x] Add CRLF fixture coverage for duplicate explicit HTML anchor diagnostics after front matter
- [x] Reject empty or whitespace-only explicit HTML anchor IDs with line-aware diagnostics
- [x] Reject unencoded whitespace in HTTP(S) Markdown link destinations without flagging CommonMark angle-bracket destinations
- [x] Add anchor-cache invalidation coverage for validator helper imports and repeated in-process validation runs
- [x] Add local-link coverage for percent-encoded file paths and fragments that mix encoded and literal Unicode
- [x] Ignore anchor-like HTML inside markdown comments and inline code while preserving real explicit IDs
- [x] Detect collisions between explicit HTML IDs and generated heading slugs, not only duplicate explicit IDs
- [x] Detect explicit HTML anchor IDs whose opening tags or attributes span multiple lines
- [x] Add generated-anchor validation for Setext-style Markdown headings
- [x] Add fixtures for collisions involving repeated heading suffixes such as `#guide-1`
- [x] Share one parsed anchor-definition index between integrity checks and local-link resolution
- [x] Validate local paths and fragments in definitions used by reference-style Markdown links
- [ ] Add Setext-heading fixtures for inline formatting, escaped punctuation, and mixed ATX/Setext slug suffixes
- [x] Recognize legacy `<a name="...">` anchors with the same duplicate and collision safeguards as `id="..."`
- [ ] Add structured JSON diagnostics for CI annotations and editor integrations
- [x] Add malformed multi-line HTML tag fixtures so incomplete attributes cannot leak into adjacent Markdown
- [x] Add fixtures for `>` characters inside quoted HTML attributes and mixed `id`/`name` anchors on one `<a>` element
- [x] Support unquoted legacy `<a name=...>` anchors without accepting partial or malformed attributes
- [x] Add an exported anchor-parser helper test suite so HTML-tag edge cases can run without fixture-repository setup
- [x] Add entity-decoding coverage for explicit HTML anchors and fragments such as `&amp;`
- [x] Add self-closing and void-element anchor fixtures so tag termination stays stable across HTML styles
- [x] Add malformed and semicolon-less named-entity fixtures for ambiguous HTML attribute sequences
- [x] Add direct anchor-parser helper coverage for ignored Markdown syntax and multi-line line-number offsets
- [x] Add mixed-newline fixtures for explicit-anchor parsing across LF, CRLF, and lone-CR inputs
- [ ] Add a deterministic fuzz corpus for HTML tag, quote, and entity boundary combinations
- [x] Add percent-encoded local-path fixtures for filenames containing `#` and `%`
- [x] Add mixed-newline fixture coverage for Setext headings and broken-link line diagnostics after front matter
- [x] Add malformed percent-encoding aggregation coverage when local paths and fragments fail in the same document
- [x] Add cache-behavior coverage when multiple source documents resolve anchors from the same edited Markdown target in one process
- [x] Add direct helper coverage for anchor-cache invalidation after front matter changes without a pathname change
- [ ] Read Markdown and assets from the Git index in `--staged` mode so partially staged files are checked as they will be committed
- [ ] Avoid rereading unchanged Markdown sources during inbound checks when their link targets can be reused
- [ ] Cover asset-only pull requests in a workflow integration test
- [ ] Define how encoded path separators should resolve and cover the behavior in fixtures
- [x] Make heading and explicit-anchor checks respect fenced code delimiter lengths and indentation
- [x] Ignore local Markdown link examples inside top-level fenced code while preserving source line numbers
- [ ] Add anchor and link fixtures for code blocks nested in lists and blockquotes
- [ ] Check how indented code blocks and indented headings affect anchor resolution
- [x] Ignore local links inside single-line code spans and HTML comments while validating adjacent prose links
- [ ] Cover multi-line inline code spans without suppressing links in the next paragraph
- [x] Handle escaped opening and closing brackets and escaped image markers in local link validation
- [ ] Compare HTML comments inside link labels with the site renderer before defining which destination to validate
- [ ] Add fixtures for nested brackets and inline code containing Markdown punctuation inside link labels
- [x] Resolve escaped parentheses in local link paths and fragments
- [x] Add a committed-range fixture for a moved asset referenced from both prose and a fenced code example
- [x] Recognize balanced unescaped parentheses in bare local link destinations
- [x] Resolve angle-bracket destinations containing literal spaces and parentheses, with regression fixtures
- [x] Validate links with single-quoted, double-quoted, and parenthesized titles, including escaped delimiters
- [x] Add a committed-range fixture for a moved asset linked through an angle-bracket destination
- [x] Match the site renderer when whitespace precedes an inline destination and preserve the opening line in diagnostics
- [x] Recheck reference-style links after an asset rename in committed-range validation
- [x] Cover moved assets whose Markdown link destinations begin on a continuation line in committed-range validation
- [x] Decode HTML character references in inline link destinations before resolving local paths and fragments
- [x] Validate inline links with empty labels and nonempty destinations
- [x] Resolve local link paths separately from query strings and cover percent-encoded question marks in filenames
- [ ] Add renderer comparison fixtures for local images with empty alternative text before adding image checks to the skill validator
- [x] Match the site renderer's distinction between root-relative paths and external protocol-relative URLs
- [x] Validate directory links with trailing slashes, query strings, and fragments, including directory names ending in `.md`
- [x] Report broken inbound links when a committed change removes the last file from a directory tree
- [ ] Compare relative links using `.` and `..` path segments against browser URL resolution, including percent-encoded segments
- [ ] Cover symlinks to Markdown files and directories in full and incremental link checks
- [ ] Match the site renderer's reference-label normalization for nonbreaking spaces and Unicode case variants such as `ß` and `SS`
- [x] Cover reference definitions used from GFM tables and links that share a definition with an image
- [x] Resolve reference labels with escaped pipes inside GFM table cells as the site renderer does
- [x] Ignore reference links in overflow cells that the site renderer omits from rows with extra columns
- [x] Check inline links against the same table cell boundaries and column limits as reference links
- [ ] Compare table parsing in tight lists and blockquotes with the site renderer, including rows without leading pipes
- [ ] Compare consecutive backslashes before pipes in table link destinations with the site renderer
- [ ] Add renderer comparisons for table cells containing linked images or links with code spans in their labels

## Latest Round

- Inline link validation uses the rendered table's cell boundaries and column limits. Fixtures cover split labels and destinations, extra columns, escaped pipes in file paths, and an aligned one-column table without pipes. The committed-range fixture also checks the row number when a target is renamed and the table stays unchanged.

- Reference links in GFM tables use the same escaped-pipe labels and column limits as the site renderer. Fixtures cover full, collapsed, and shortcut labels in a blockquote table, verify that prose keeps its original label rules, and report a moved asset once at its definition line during committed-range validation.

- Reference-link validation recognizes GFM table cells, so brackets split across cells no longer create a broken-link report. A link and image that share a definition produce one diagnostic at the definition line. Fixtures compare the output with the site renderer and verify that renaming a target still triggers a recheck of an unchanged table.

- Full, collapsed, and shortcut reference links now go through the same local path and anchor checks as inline links. Each used definition is checked once and errors point to the definition line. Fixtures compare rendered destinations, verify line numbers after CRLF front matter, and cover rechecking an unchanged README after a committed asset rename.

- Incremental validation rechecks links from unchanged documents when deleting a tracked file also removes its parent directories. A committed-range fixture covers nested directories and limits diagnostics to paths affected by the deletion.

- Local-link validation checks root-relative paths from the repository root and skips external protocol-relative URLs, including entity-encoded ones. Existing directories accept trailing slashes and queries. Fragment lookup runs only for Markdown files, and appending a slash to a file reports a broken link. Regression fixtures compare the rendered URLs and verify line-specific diagnostics for missing paths.

- Local-link validation resolves file paths before query strings and checks fragments on query-only links against the source document. Fixtures cover filenames with a question mark encoded as `%3F`, malformed path and fragment escapes, and links with queries to assets moved in a committed range.

- Local-link validation checks links with empty labels and decodes HTML character references in destinations before resolving paths and anchors. Diagnostics keep the original destination and source line. Regression tests compare the validator with the site renderer and cover a link with an empty label and an encoded space after an asset rename.

- Local-link validation checks destinations preceded by spaces, tabs, or a single line break and reports failures on the line where the link opens. Regression tests compare the validator with the site renderer for bare and angle-bracket destinations, blank-line separation, and empty destinations. A committed-range fixture verifies that moving an asset also surfaces a broken link whose destination starts on the next line.

- Local-link validation checks destinations with all three Markdown title delimiters and preserves diagnostics for adjacent links when a title is malformed. The committed-range fixture verifies that moving an asset reports its angle-bracket link in prose while skipping the same link in a fenced example.

- Local-link validation checks the full path and fragment when a bare destination contains balanced parentheses or an angle-bracket destination contains literal spaces and parentheses. Regression fixtures verify that malformed destinations leave adjacent links visible and that diagnostics preserve the destination and physical source line.

- Local-link validation resolves backslash-escaped parentheses in paths and fragments and preserves the original destination in errors. Fixtures cover percent-encoded equivalents, optional titles, and adjacent links.

- Committed-range validation reports the prose link to a moved asset and skips the same destination in a fenced example. The fixture uses a clean Git checkout and checks the exact diagnostic line.

- Local-link validation follows backslash escaping around link brackets and image markers. Regression fixtures cover literal link examples, real links after escaped backslashes or exclamation marks, and escaped closing brackets inside labels. Diagnostics preserve the physical source line.

- Local-link validation ignores links inside single-line code spans and HTML comments, including during inbound checks. Prose links on the same line still report their original line numbers, and escaped or unmatched backticks leave prose visible.

- Local-link validation skips examples in top-level backtick and tilde fences, including when checking inbound links after a target is deleted. Fixtures cover mixed line endings, front matter, and multi-line prose links with exact diagnostic line numbers.

- Fixed heading and explicit HTML anchor checks for fenced code blocks. Closing fences must use the same character, be at least as long as the opening fence, and have no trailing text. Added regressions for indentation, unclosed blocks, and links to anchors shown only in code examples.

- Reused one content-aware anchor index for duplicate and collision diagnostics and for fragment resolution. Headings inside HTML comments no longer create anchors or trigger collisions.
- Normalized line endings before parsing YAML front matter so mixed CRLF, LF, and lone-CR documents resolve Setext headings and report broken links on the original source lines.
- Added regressions for shared targets edited between validations, diagnostic line offsets after front-matter edits, reserved filename characters, and multiple malformed URL escapes in one document.

- Fixed pull-request validation on clean checkouts by comparing the merge commit with its base parent.
- Added inbound Markdown link checks and Git regression fixtures for heading changes, file moves, and asset deletions.

- Made the Markdown anchor cache content-aware so imported validator helpers cannot reuse stale anchors after an in-process file rewrite.
- Exported the Markdown-link validation helper and added a repeated-run regression that rewrites one same-sized file between valid anchor sets.
- Normalized Markdown line splitting and source-line counting across LF, CRLF, and lone-CR inputs so mixed-newline files retain correct explicit-anchor offsets.
- Added direct parser-helper and end-to-end duplicate-anchor regressions for mixed newline styles.
- Decoded percent-encoded local file paths before filesystem resolution, including paths that mix encoded Cyrillic with literal Unicode.
- Added a dedicated malformed local-path encoding diagnostic instead of reporting an encoded path as an ordinary missing file.

## Development

```bash
nvm use
npm install
npm run check:contributors
npm run check:skills
npm run check:skills:changed
npm run check:skills:staged
npm run check:skills:fixtures
npm run build
```

The repo now includes `.nvmrc` pinned to Node 24 so local shells match the CI/runtime baseline used by the GitHub Actions workflows.

`npm run check:skills` now validates that every repo-local skill ships its core bundle together: `SKILL.md`, `agents/openai.yaml`, `references/integration-notes.md`, `examples/output.json`, and `schemas/output.schema.json`. It also validates `agents/openai.yaml` against a shared metadata schema, rejects unknown UI keys, checks that each default prompt explicitly mentions the matching `$skill-name`, verifies local markdown links across `README.md`, `skills/**/SKILL.md`, required per-skill integration notes, and shared docs/reference pages, ignores YAML front matter while scanning markdown bodies, validates local markdown `#fragment` anchors against ATX and Setext headings plus tag-aware explicit `id=""` and legacy `<a name="">` anchors whose tags and attributes may span lines, tracks physical source lines across LF, CRLF, and lone-CR inputs, separates query strings from local paths before decoding percent-encoded paths and fragments, including mixed encoded/literal Unicode, decodes HTML character references in explicit anchor values before link resolution and collision checks, rejects empty or duplicate explicit HTML anchors, detects collisions between explicit anchors and generated heading slugs with original definition lines, ignores incomplete multi-line tags before they can consume adjacent Markdown, reports malformed percent escapes and broken markdown references with physical source line numbers after front matter, groups repeated markdown failures by source file before capped output is truncated, adds per-file hidden summaries when grouped truncation suppresses later files, lets the hidden-file summary cap be overridden separately from the visible markdown error cap while surfacing the active hidden-file summary limit directly in truncated diagnostics, fails fast on invalid markdown-error-limit and markdown-hidden-file-limit CLI or environment input, suggests the nearest matching anchor when a markdown fragment misses by a small typo, and lints local `interface.icon` asset paths when icons are present.

`npm run check:skills:changed` validates only skill folders currently changed in git status, but automatically falls back to validating all skills when shared schema inputs or validator wiring change. When the change set only touches repository docs such as `README.md`, `docs/**`, or `skills/shared/references/**`, the validator checks the changed documents in full and checks links to changed targets from other documents. Pull-request CI uses `npm run check:skills -- --base HEAD^1` to compare the checked-out merge commit with its base parent and validate committed changes before the full validation and fixture jobs. For a local committed range, pass a base revision such as `--base origin/main`. The validation workflow runs for every pull request because Markdown can link to files anywhere in the repository. It cancels superseded runs for the same PR or ref.

`npm run check:skills:staged` selects changes from the Git index and reads files from the working tree. In `--changed`, `--staged`, and `--base` runs, the validator also checks inbound links from unchanged repository and skill docs when a linked Markdown target changes or a linked file is moved or deleted. For ad hoc path-scoped runs outside git-status heuristics, use `npm run check:skills -- --paths README.md,skills/esia/SKILL.md`; path-scoped runs now validate only the selected repo docs plus any directly targeted skill folders, can expand tracked markdown directories such as `docs` and `skills/shared/references`, return an explicit no-op message when the selected paths do not match any skill bundle or tracked markdown document, explain whether a `--paths` miss came from an unmatched path or an existing file that was ignored because it is outside the validator scope, and truncate long ignored/unmatched path lists so diagnostics stay readable. For local debugging when one run surfaces many markdown failures, use `npm run check:skills -- --markdown-error-limit 0` or set `SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS=0` to disable truncation without changing the default CI cap. To show more or fewer source files in the hidden per-file truncation summary without changing the visible error count, use `npm run check:skills -- --markdown-hidden-file-limit 0` or set `SKILL_VALIDATOR_MAX_HIDDEN_MARKDOWN_FILES=0`.

`npm run check:skills:fixtures` runs a small fixture suite for the validator itself, including front-matter-aware markdown regression coverage plus CRLF variants for Windows-authored files, mixed LF/CRLF/lone-CR explicit-anchor parsing and duplicate diagnostics, repeated imported-helper validation with content-aware anchor-cache invalidation after same-sized in-process file rewrites, ATX and Setext generated-anchor resolution, repeated Setext heading suffixes and their explicit-anchor collisions in both definition orders, percent-encoded non-ASCII path and anchor resolution with mixed literal Unicode, malformed path and fragment escape diagnostics, empty-anchor rejection, single- and multi-line explicit HTML `id` and legacy `<a name>` resolution, self-closing and void-element anchor parsing, named and numeric HTML entity decoding before fragment and duplicate checks, a direct exported-parser helper regression that avoids fixture-repository setup, duplicate explicit HTML anchor aggregation across repository docs and per-skill integration notes, explicit-anchor/generated-heading collision checks in both definition orders for ATX and Setext headings, malformed multi-line tag isolation, CRLF duplicate-ID diagnostics after front matter, inline-code, fenced-code, HTML-comment, `data-id`, and non-`a` `name` exclusions including multi-line ignored markup, whitespace-tolerant HTML anchor parsing, negative cases for broken markdown anchors with nearest-anchor suggestions and no-suggestion fallbacks, slug-family ordering for repeated-heading and explicit-HTML anchor suggestions, malformed YAML front matter, malformed `agents/openai.yaml` files with file-local line/column diagnostics, malformed markdown-link syntax that should be ignored safely, aggregated markdown-link failures with line-aware diagnostics, grouped/capped markdown error output when one run surfaces many broken links, explicit coverage for unlimited and low-limit `--markdown-error-limit` overrides, invalid CLI/env markdown-error-limit and markdown-hidden-file-limit input, grouped truncation overrides through both CLI args and `SKILL_VALIDATOR_MAX_MARKDOWN_ERRORS`, per-file hidden-summary output for truncated markdown groups including runs that suppress more than five source files, explicit path-scoped hidden-file-limit coverage for grouped truncation during `--paths` runs, dedicated regression coverage for multiple exact broken-link line numbers in one front-matter-heavy markdown file, valid explicit HTML anchors after front matter, missing shared metadata schema files, invalid `interface.icon` metadata, path-scoped no-op output when `--paths` selects only ignored or unmatched files including mixed ignored-markdown and unmatched selections, path-scoped truncated markdown diagnostics, no-op coverage for `--changed` and `--staged` runs that touch only out-of-scope files, truncated diagnostics for large ignored/unmatched `--paths` selections, and directory-scoped `--paths` coverage for tracked repository markdown trees as well as direct skill-folder selections.

`npm run check:contributors` verifies that active-corpus git authors resolve cleanly through `.mailmap` and `.all-contributorsrc`, so contributor cards do not silently fall back to raw author names or broken profile links. Maintenance notes for this layer live in `docs/contributors-maintenance.md`.

## Key Paths

- `src/` site shell and Astro pages
- `russia-knowledge/` active source markdown used by category and article pages
- `skills/` repo-local agent skills, one integration per folder
- `.agents/skills` symlink target for Codex repository skill discovery
- `skills/shared/` cross-skill schema guidance and shared validation patterns
- `skills/shared/schemas/agent-metadata.schema.json` shared schema for `skills/*/agents/openai.yaml`
- `skills/shared/references/` composition guides spanning multiple skills
- `skills/*/agents/openai.yaml` UI metadata and invocation defaults for skills
- `skills/*/references/` per-skill implementation notes
- `skills/*/examples/` example payloads and output contracts
- `skills/*/schemas/` per-skill JSON schema definitions for output contracts
- `scripts/validate-skill-examples.mjs` local and CI validator for skill bundle completeness, metadata schema checks, markdown-link and anchor validation with ATX/Setext headings plus tag-aware multi-line `id` and legacy `<a name>` support, browser-equivalent HTML entity decoding, incomplete-tag isolation, empty/duplicate explicit-anchor rejection and generated-heading collision detection, nearest-match suggestions, and repeated-heading slug-family ranking, grouped/capped aggregate markdown diagnostics with per-file hidden summaries, a separate hidden-file summary cap, and inline reporting of the active hidden-file summary limit, optional icon asset path linting, changed-skill filtering, and directory-aware `--paths` expansion for tracked markdown trees
- `scripts/test-validate-skill-examples.mjs` validator fixture and exported-helper runner covering valid and negative bundle cases, including content-aware anchor-cache invalidation across repeated in-process file rewrites, ATX/Setext fragment resolution, repeated Setext slug suffixes and their collision ordering, single- and multi-line explicit-ID and legacy-name diagnostics, self-closing and void-element anchors, HTML character-reference decoding, incomplete-tag isolation, explicit-anchor/generated-heading collisions, markdown-code/comment exclusions, anchor-suggestion ordering and no-suggestion fallbacks, malformed-agent-metadata diagnostics, LF/CRLF front-matter line-number regressions, encoded Unicode anchors and malformed percent escapes, grouped markdown truncation with configurable visible-error and hidden-file-summary limits plus invalid-input handling, and directory-scoped `--paths` regressions including path-scoped hidden-file-limit coverage
- `scripts/verify-contributors.mjs` warning-only contributor metadata check for the active corpus
- `scripts/fixtures/skill-validator/` minimal fixture repositories for validator regression checks
- `docs/contributors-maintenance.md` maintainer guide for `.mailmap` and `.all-contributorsrc`
- GitHub Actions skill validation and deploy workflows now run on Node 24 with `npm ci` and built-in npm dependency caching
- `.github/workflows/skills.yml` standalone CI workflow for incremental PR validation plus full skill and fixture validation
- `.github/CODEOWNERS`, issue templates, and `pull_request_template.md` define review routing and contribution intake
- `CODE_OF_CONDUCT.md`, `GOVERNANCE.md`, and `SECURITY.md` document repository participation and disclosure rules
- `skills/telecom/`, `skills/document-signature/`, and `skills/marketplace-ops/` third-wave operational skills
- `legacy-content/` archived upstream content kept for reference
- `legacy-pages/` archived upstream routes kept out of the active build
- `public/llms.txt` AI-oriented project summary

## Notes

- The active deployment target is `https://russia-md.ru`
- The default GitHub Pages URL for the fork is `https://denis-gordeev.github.io/russia-md/`
- The site intentionally presents itself as `Russia.md`, but the repository remains a visible fork of `taiwan-md`
