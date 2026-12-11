# Cost + limits sheet (2026-12-11, D1-only — updated for the D1-blob ruling)

Free: Workers 100,000 requests/day (account-wide, hard stop, resets 00:00 UTC);
D1 5M rows read/day, 100k rows written/day, 5 GB total storage but 500 MB per
database, 2 MB row cap (we chunk state at 400k chars and photos at 500 KB).
NO R2 anywhere (Grok/CoS ruling 2026-12-11: R2 is not activated on the account,
code 10042; no payment method is to be added). Photos live in D1 as chunked
blobs, so photo bytes now count against D1 database storage — that is the
main change from the earlier R2 draft of this sheet.
Paid step: Workers Paid $5/mo (10M requests/mo incl, then $0.30/M; D1 up to
10 GB per database on paid). No inactivity pausing on either plan — the whole
point of moving off Supabase free.

Usage model, from the engine's real timers (assumptions, stated): an active
family = ~3 devices, ~4 device-hours/day open. The 60s reconcile poll is
60 pulls per device-hour (~240/day), plus pushes (each = pull + photo list + put).
Round, deliberately pessimistic: ~700 requests/family/day, ~100 pushes,
state ~300 KB, photos ~200 x 200 KB = 40 MB/family accumulated.

| Scale | Requests/day | D1 storage (state + photo blobs) | Verdict |
|---|---|---|---|
| 1 family (us) | ~700 (0.7% of free) | ~40 MB of the 500 MB free per-db cap | Free, comfortable headroom |
| 100 families | ~70,000 (70% of free) | ~4 GB — over the 500 MB free per-db cap | Needs the $5 paid step (10 GB/db) well before this |
| 1,000 families | ~700,000 = ~21M/mo | ~40 GB — over one paid db, needs sharding/pruning | Paid + design work; not a free-tier shape |

What breaks first, D1-only: PHOTO STORAGE in the single D1 database — at the
model's 40 MB/family, the 500 MB free per-database cap is reached at roughly
12 accumulated families (long before the request cap). For the one-family
sandbox and Dawid's own family this is a non-issue (about 8% of the cap).
Cheap mitigations before paying anything, in order: (1) poll every 5 min
instead of 1, and only when the tab was interacted with recently (cuts
requests ~5x; sync still feels instant because load/hide/online all
reconcile); (2) skip the photo LIST on pushes where the local photo hash is
unchanged; (3) cap/downscale synced photos in the app (Little Learners lives
with about 1.5 MB per photo object in D1). With (1)+(2) the request side
stretches to ~600 active families on free; storage is then the binding
constraint and the $5 paid step (10 GB/db) is the honest next rung — still
far under Supabase Pro $25-35/mo, and with no 7-day inactivity pausing.
