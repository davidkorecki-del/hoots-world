# Shadow-copy adapter (Option B) — branch staging README

CoS ruling 2026-12-11 20:02 EST (#hoot-lab Cloudflare thread, reply 15):
the app itself shadow-pushes family state + photos to Cloudflare using the
code already in the device's localStorage. No human touches, types,
displays or logs the code. Supabase stays the live primary; the shadow
path is an additional push only, never writes to Supabase, and its
failures are silent and non-blocking.

## Files (cloudflare-sync/shadow/ on branch cf-family-sync-sandbox)
- `shadow-adapter.js` — single source of truth: the Cloudflare transport
  (same code as adapter-prototype.js) + `makeShadowSync` (shadow push with
  per-piece merge + rev-guard 409 retry, first-contact merge, photo
  upload/delete by tombstone, and `verify()` — counts + SHA-256 of the
  canonical state, halt-on-mismatch).
- `shadow-wiring.js` — the in-app wiring block: status line + "Check
  shadow copy" button in the Family Sync card, `__hootShadowSyncNow()` /
  `__hootShadowVerify()`, shadow push on synced store writes (via the
  setItem chain the engine itself extends), 15s local-hash backstop,
  flush on hide/beforeunload.
- `splice-shadow.mjs` — deterministic build: `node splice-shadow.mjs
  <main index.html> <out index.html>` inserts both files verbatim into
  the Family Sync IIFE before the card-UI section, verifies the anchor
  occurs once, that output-minus-block == input byte-for-byte (Supabase
  code untouched), and that the spliced sync script parses.
- `shadow-test.mjs` — synthetic dry run (two simulated devices; the
  engine helpers are extracted from the SPLICED app file, so the real
  app merge code is what runs). `node shadow-test.mjs` = live sandbox;
  `SHADOW_BASE=local node shadow-test.mjs` = local Miniflare Worker.
- `wrangler.toml` — Worker config with the RATE_LIMITER binding ENABLED
  (120 requests / 60s per IP) for CoS to deploy before any flip.

## Staged build
The spliced app (main index.html + shadow block, +19,297 bytes) is staged
locally in Muse's workspace as `shadow-app/index.html` (2,798,157 bytes);
it is NOT on main and NOT deployed. CoS can reproduce it byte-for-byte
with splice-shadow.mjs from main's index.html + these branch files.

## Proof
See SHADOW-PROOF-2026-12-11.md in the parent cloudflare-sync folder.
