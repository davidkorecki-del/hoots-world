# Hoot's World Family Sync on Cloudflare (beside Supabase — NOT live)

Built 2026-12-11 on Dawid's decision: "Build the Cloudflare version beside
Supabase and test it." Supabase stays the live backend. Synthetic data only;
no real family data, photos or codes were read, copied or migrated. Data
Safety Gate stands: real migration + app switch-over need Dawid's explicit yes.

## What's here
- `CONTRACT.md` — the live engine's exact contract, read from the code, incl.
  three corrections to the brief (per-piece merge, dormant account lock,
  unconditional upsert).
- `src/worker.js` — the whole service: one Worker, D1 for state AND photos
  (D1 blobs, chunked — no R2 anywhere, per Grok/CoS ruling 2026-12-11:
  R2 is not activated on Dawid's account, code 10042, and no card is to be added).
- `migrations/0001_init.sql`, `wrangler.toml` — schema + deploy config.
- `adapter-prototype.js` — the exact app diff (5 transport functions), NOT deployed.
- `test/run-tests.mjs` — 19 synthetic tests in Miniflare (real D1/SQLite,
  photo tests against D1 blobs): `npm i miniflare@4 && node test/run-tests.mjs`
- `COST.md` — 1 / 100 / 1,000 families vs free tier; what breaks first.
- `TEAM-NOTE.md` — draft note for Grok/Gemini (not sent).

## Endpoints (family code in `X-Family-Code` header, never the URL)
- `GET /health`
- `POST /v1/family` — create/reserve (201) or exists (200 + rev)
- `GET /v1/state` — {state, updated_at, rev} or 404 (wrong code looks identical)
- `PUT /v1/state` — {state, baseRev}; 409 on rev conflict or stale updated_at
- `GET /v1/photos` — {names:["<id>.jpg"]} · `DELETE /v1/photos` — {names:[...]}
- `PUT|GET|DELETE /v1/photos/<id>.jpg` — private bytes, code-scoped

## Security, vs today
Code is the credential (same ~59-bit OWL code, same UX), but: code never stored
(SHA-256 keys), never in URLs/logs, photos private instead of public-read
bucket, no family listing, CORS allowlist (app origin), size limits (8 MB state,
10 MB photo), optional per-IP rate-limit binding, errors echo nothing.
Honest limit: anyone holding the code holds the family — same as today. The
dormant parent-account lock (hoot-account.js) is the stronger future; Cloudflare
has no drop-in Supabase Auth, so accounts would be their own small build.

## Deploy (CoS sandbox deploy; ~10 minutes)
Deploy is CoS's step (Grok/CoS ruling 2026-12-11): this code ships on branch
`cf-family-sync-sandbox` only — never main, no Pages deploy of the app — and
CoS deploys the isolated Worker + D1 sandbox on Dawid's Cloudflare account.
1. `npx wrangler login`  2. `npx wrangler d1 create hoot-family-sync` (paste id
into wrangler.toml; pick a name that does not collide with existing resources:
Pages kids-homeschool / hoots-world-ll / hoots-merge-v2 / hoots-world-staging
and others, D1 kids-homeschool-db and corkboard-db, KV LONGROAD_WAITLIST and
wch-logins, Worker kids-homeschool-push)  3. NO R2 step — photos are D1 blobs.
4. `npx wrangler d1 migrations apply hoot-family-sync --remote`
5. `npx wrangler deploy`  6. Re-run the test suite against the dev URL with a
synthetic family before any app touches it.

## Migration / rollback plan (for Dawid's later yes — nothing here runs itself)
Copy, never move. (1) Deploy + synthetic device proof: two real devices, a
SYNTHETIC family, progress + photo both directions, offline/online.
(2) App gets a backend flag, Supabase default; Cloudflare only when the flag
says so. (3) Real migration, only on Dawid's yes + Data Safety Gate (per-device
backup exports + recorded photo count first): a one-off script pulls the family
row + photos from Supabase and PUTs them to Cloudflare under the SAME code,
then verifies byte counts + hashes both sides. Supabase data stays untouched.
(4) Flip the flag for Dawid's devices, watch a week, Supabase project kept
alive as rollback. Rollback = flip the flag back; at worst re-run the copy in
reverse. KindredPaw/SparkKey is Grok/Gemini's lane and not part of this.
