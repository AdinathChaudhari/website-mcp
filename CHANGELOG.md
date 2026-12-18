# Changelog

## Unreleased

Page tools now see same-origin iframes and open shadow roots. `page_snapshot` enters them (marked `iframe "<path>"` and `#shadow`); `page_capture` inlines same-origin frame documents as `srcdoc` so captures replay offline (old captures load unchanged); `wm.docs()` returns the page document plus every same-origin frame document; and the `wm.challenge()` guard also checks rendered same-origin frames, so reads never run on a block page drawn inside a frame. Extension 0.1.1. `page-helpers.js` changed, so every approved **write** tool asks for approval again in the popup; read tools are unaffected. Reload the unpacked extension.

Explore window is now a choice in the popup: Off, 1 hour, 1 day, or until the browser closes (session storage, fails closed). Replaces the fixed 15-minute window.

## 0.1.0

Phase 8 — release preparation: MIT licence, README, `docs/model-seam.md`, `docs/prior-art.md`, safety page on writes and site terms, `src/mint/minter.ts` (interfaces only), npm `files` allowlist.

### Phase 7 — Writes, both kinds
Write tools with `mint_effect`, automatic `dryRun`, `wm.commit` marks for browser tools, `wm.fill` and `wm.handOff` for page tools (the user presses Save), `committed` / `possibleCommit` results, no retries.

### Phase 6 — Hard-target signed-in read
`hardTarget` and `minIntervalSec`, visible-tab requirement, challenge detection that stops a run, live-run budget.

### Phase 5 — Mint page tools
`page_tabs`, `page_snapshot`, `page_explore`, `page_capture`; 15-minute explore window; per-version approval bound to the executed code.

### Phase 4 — Page bridge
MV3 extension and native-messaging host; per-site grant; network CSP on the user-script world.

### Phase 3 — Plugin, reviewer, guides
Claude Code plugin with `/website-mcp:mint`, a read-only reviewer subagent, and the `authoring/` guides.

### Phase 2 — Gates and fixtures
Draft, test and publish gates; fixture site; scripted-minter tests that mint with no model.

### Phase 1 — Core loop
stdio MCP server, model-free runtime and Playwright runner, CLI.
