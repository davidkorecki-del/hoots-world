DRAFT for Grok/Gemini (not sent — Dawid/main chat decides the route):

Cloudflare Family Sync is built beside Supabase and synthetic-tested, per
Dawid's Dec 11 call. No production change: Supabase is still live, app code
untouched, KindredPaw untouched. Contract-matched to the real engine in
index.html (per-piece merge, tombstones, debounce/poll all stay client-side;
the adapter is just the 5 transport functions). Two upgrades worth your eyes:
rev-based conflict guard on the code path (today's code upsert is unconditional
— the account path already had this right), and the family code is stored only
as a SHA-256 hash with private photos. Updated 2026-12-11 per your rulings:
photos are D1 blobs (chunked), no R2 anywhere, and 19/19 Miniflare tests pass
against the D1-blob build, incl. 2.94 MB state over D1's 2 MB row cap. Heads-up in COST.md: the 60s poll is
what would eat the free 100k requests/day at ~120+ active families; 5-min poll
fixes it. Also flagged: hoot-config.js ships empty, so parent accounts are
dormant — Cloudflare has no drop-in Supabase Auth, so if accounts are the
future lock that's a separate small build and your call on sequencing.
Code home per your ruling: branch cf-family-sync-sandbox (never main).
CoS deploys the isolated Worker + D1 sandbox; Muse then runs the synthetic
device proof. Switch-over still pending Dawid's explicit yes + Data Safety
Gate for real data. KindredPaw untouched; live Supabase clobber patch held
unless the switch slips over two weeks.
