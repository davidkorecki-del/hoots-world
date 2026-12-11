# Current Family Sync contract (read from the live code, 2026-12-11)

Source of truth read directly: the live app's `index.html` Family Sync
engine (the sync engine lives there, not in js/hw-ll-shell.js — the shell only
holds the backup/safety card), `js/hoot-account.js`, `js/hoot-config.js`, and
the sync-backend notes. No real family code or data was read or copied.

## Corrections to the brief's assumptions (evidence first)
1. It is NO LONGER simple "cloud-newer wins". Since 3e40 the engine MERGES
   per piece (store / child / item, plan 5 levels deep) against the marker of
   what the device last agreed with the cloud: piece only the other device
   changed -> take cloud; only this device changed -> keep; both changed ->
   keep this device's. First sign-in/join: cloud wins where both have
   something, device-only pieces kept. An EMPTY cloud store never erases a
   non-empty local one (NY-store incident guard).
2. There are TWO locks on one engine: family code (live today) and a parent
   email/password account (`hoot-account.js`, Supabase Auth + RLS + rev-based
   optimistic concurrency). The account lock is DORMANT: `hoot-config.js` ships
   empty url/anonKey in this tree, so accounts are off and the code is the lock.
   The Cloudflare build replaces the CODE transport; if accounts are wanted
   later, that is a separate decision (Cloudflare has no drop-in Supabase Auth).
3. The live code path upserts UNCONDITIONALLY (merge-duplicates) — two devices
   pushing in the same seconds can clobber. The account path fixed this with
   `rev`; the Cloudflare service adopts the rev guard for the code path too.
4. Photos: `family-photos` bucket, `<family_code>/<photo-id>.jpg`, public-read
   bucket per sync-backend.md; videos never sync (3e54); deletion propagates
   ONLY via `deletedPhotoIds` tombstones. While signed into an account, photos
   currently stay on-device.

## The contract
- Code: `OWL-XXXXXX-XXXXXX`, 12 chars from a 31-char unambiguous alphabet
  (ABCDEFGHJKMNPQRSTUVWXYZ23456789), crypto.getRandomValues, stored in
  `hootworld.familycode.v1`. ~59 bits — the only credential, no accounts.
- One JSON document per family, `v:1`, `updated_at` ISO, stores:
  profiles (per-child snaps: lesson stars/done, ctap counting, stickers),
  nylessons + nyneed (Kaitlyn NY tutor store + re-teach flags), roadmap,
  lessons (hl), children (names/settings), pets (egg/friends), lotw, log
  (dashboard activity), plan (grown-up planner), stories (Kaitlyn drafts),
  plus `photos` metadata [{id,key,prof,caption,title,ts,...}] and
  `deletedPhotoIds`. A store a device never saved is never sent empty over
  the family's copy.
- Transport calls the engine makes (the entire adapter surface):
  pullRow(code) -> {state, updated_at} | null; upsertRow(code, state, keepalive);
  bucketList(code) -> ["<id>.jpg"]; bucketUpload(code, rec);
  bucketDownload(code, id) -> Blob; bucketDelete(code, names).
- Timing: pull/reconcile on load; push debounced 2s after a synced store
  write; 10s local-hash backstop; 60s reconcile poll while visible and no
  lesson/game/story open; flush on hide/beforeunload (keepalive); reconcile on
  `online`. Push pulls FIRST so photo metadata merges. Push never fires before
  every local store has been read once. A merge that changes the device is
  applied only when safe (nothing open), then one reload.
- No code / offline: every network step wrapped, failure silent, on-device
  save is the always-working layer. No behaviour change without a code.

## Little Learners compatibility note (Grok/CoS, 2026-12-11)
Little Learners (on Dawid's Cloudflare account) uses a different contract:
12-char codes formatted XXXX-XXXX-XXXX from the same unambiguous charset,
POST /api/family to create and GET /api/family?code=... to check, and
POST /api/sync with up to 2,000 records shaped {k, v, t, d} (key up to 200
chars, JSON value up to 50 KB) returning records with server rev greater
than `since`. Its conflict rule is last-write-wins per (fam, k) strictly on
client timestamp t, with soft-delete tombstone boolean d and a server
monotonic rev. Its photos are PUT/GET/DELETE at /api/photo/:id?code=...
stored as D1 blobs (about 1.5 MB max per object there).
Compatibility decision for this sandbox: Hoot keeps its own OWL code format
(OWL-XXXXXX-XXXXXX) and its one-document state + per-piece client merge,
as Grok's thread did not direct a format change. The shared ideas are the
ones that matter for a later merge: D1-blob photos, server rev, tombstone
deletes, and hashed/never-logged codes. Endpoint shapes differ deliberately;
unifying them is a merge-time decision for Grok/CoS, not a sandbox change.
Photos in this build are chunked in D1, so the 1.5 MB single-object limit
Little Learners lives with does not apply here (10 MB cap, chunked).
