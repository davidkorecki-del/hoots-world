// Synthetic dry run for the Option B shadow-copy adapter.
// - Loads shadow-adapter.js (the exact bytes spliced into the app).
// - Extracts the host engine's OWN helpers (STORES, storeHasProgress,
//   hashStr/canon/flatten/mergeFromCloud, tombstone helpers) from the
//   SPLICED shadow-app/index.html, so the merge semantics under test are
//   the app's real code, not a re-implementation.
// - Runs two simulated devices against the LIVE sandbox Worker
//   (https://hoot-family-sync.dk-homeschool.workers.dev) with an invented
//   synthetic family code. Supabase is modelled as an independent in-memory
//   store whose content the test sets explicitly (the steady state the
//   engine's own pushes produce); verify() reads it through the same
//   read-only pullRow shape the app uses. NO real family data anywhere.
// - Rate limiter: unit-tested locally against src/worker.js with a stub
//   RATE_LIMITER binding (120/60s), plus a live probe of the sandbox.
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import vm from "node:vm";
import { createRequire } from "node:module";
const { makeCloudflareSync, makeShadowSync, CF_SHADOW_BASE } = createRequire(import.meta.url)("./shadow-adapter.js");

const LOCAL_MODE = process.env.SHADOW_BASE === "local";
const LIVE = LOCAL_MODE ? "http://sync.test" : CF_SHADOW_BASE;
let mf = null, localFetch = null;
if (LOCAL_MODE) {
  const { Miniflare } = await import("miniflare");
  const { readFileSync: rf } = await import("node:fs");
  mf = new Miniflare({ modules: true, script: rf(new URL("../src/worker.js", import.meta.url), "utf8"),
    d1Databases: ["DB"], compatibilityDate: "2026-08-01" });
  const db = await mf.getD1Database("DB");
  for (const stmt of rf(new URL("../migrations/0001_init.sql", import.meta.url), "utf8")
    .split(";").map(x => x.replace(/--.*$/gm, "").trim()).filter(Boolean)) await db.prepare(stmt).run();
  localFetch = (url, opts) => mf.dispatchFetch(url, opts);
}
const CODE = "OWL-SHDWT1-TEST01"; // invented for this test only
/* This VM's egress proxy hangs on keepalive/bodyless requests (proven in
   PROOF-2026-12-11): every live call goes through a retrying fetch with
   Connection: close and a 20s timeout — same pattern as proof-live.mjs. */
async function fetchRetry(url, opts = {}, tries = 2) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fetch(url, { ...opts, signal: AbortSignal.timeout(9000),
        headers: { "Connection": "close", ...(opts.headers || {}) } });
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 700 * (i + 1))); }
  }
  throw last;
}
const results = [];
async function t(name, fn) {
  console.log("RUN | " + name);
  try { const note = await fn(); results.push(["PASS", name, note || ""]); console.log("PASS | " + name); }
  catch (e) { results.push(["FAIL", name, String((e && e.message) || e)]); console.log("FAIL | " + name + " | " + String((e && e.message) || e)); }
}
function assert(c, m) { if (!c) throw new Error(m || "assertion failed"); }
const sha16 = b => createHash("sha256").update(b).digest("hex").slice(0, 16);

/* ---------- extract the app's real engine helpers from the spliced app ---------- */
const appHtml = readFileSync(new URL("../shadow-app/index.html", import.meta.url), "utf8");
function sliceBetween(a, b) {
  const i = appHtml.indexOf(a), j = appHtml.indexOf(b, i);
  assert(i >= 0 && j > i, "extract markers: " + a);
  return appHtml.slice(i, j);
}
const storesSrc = sliceBetween('var STORES = [', "];") + "];";
const chunkProgress = sliceBetween("function storeHasProgress", "var store0 = null");
const chunkHash = sliceBetween("function hashStr", "function markSynced");
const chunkTomb = sliceBetween('var TOMB_KEY =', "function recountPhotos");

function makeDevice(supabase) {
  const ls = {};
  const device = { ls, photos: [], statuses: [] };
  const lsGet = k => (k in ls ? ls[k] : null);
  const lsSet = (k, v) => { ls[k] = String(v); };
  const ctx = { console, JSON, Promise, Date, Math };
  vm.createContext(ctx);
  vm.runInContext(
    "var storesRead = {};\n" +
    "var lsGet = __lsGet, lsSet = __lsSet;\n" +
    storesSrc + "\nvar SYNCED = {}; STORES.forEach(function(s){ SYNCED[s.key] = true; });\n" +
    chunkProgress + chunkHash + chunkTomb,
    Object.assign(ctx, { __lsGet: lsGet, __lsSet: lsSet }));
  device.ctx = ctx;
  device.setStore = (name, value) => {
    const st = ctx.STORES.find(s => s.name === name);
    ls[st.key] = JSON.stringify(value);
  };
  device.shadow = makeShadowSync({
    cf: makeCloudflareSync(LIVE, LOCAL_MODE ? localFetch : fetchRetry),
    getCode: () => CODE,
    readStores: () => ctx.readStores(),
    storesList: ctx.STORES,
    idbAll: async () => device.photos,
    pullSupabase: async () => (supabase.state ? { state: supabase.state, updated_at: supabase.state.updated_at } : null),
    bucketListSupabase: async () => supabase.bucket.slice(),
    tombSet: s => ctx.tombSet(s),
    localTombs: () => ctx.localTombs(),
    photoMeta: r => ({ id: r.id, key: r.key, caption: r.caption, title: r.title, prof: r.prof, ts: r.ts }),
    mergeFromCloud: (l, c, b, f) => ctx.mergeFromCloud(l, c, b, f),
    flatten: s => ctx.flatten(s),
    canon: v => ctx.canon(v),
    stateHash: s => ctx.stateHash(s),
    lsGet, lsSet,
    onStatus: txt => device.statuses.push(txt),
  });
  return device;
}

/* ---------- modelled Supabase (independent store, test-set content) ---------- */
const supabase = { state: null, bucket: [] };
const cfDirect = makeCloudflareSync(LIVE, LOCAL_MODE ? localFetch : fetchRetry);

function baseStores(device, kid, stars) {
  device.setStore("profiles", { snaps: { [kid]: { lessons: [{ done: true, stars }], ctap: [true], stickers: ["owl"] } } });
  device.setStore("children", { [kid]: { label: "Synthetic Kid" } });
  device.setStore("lotw", { [kid]: "S" });
}

/* Model the app's own adopt(): on join/reconcile the engine writes the
   cloud state into the device's local stores. The shadow adapter rides on
   a device that has done this, so the harness does it between pushes. */
async function adoptInto(device) {
  const row = await cfDirect.pullRow(CODE);
  if (!row) return;
  for (const st of device.ctx.STORES) {
    if (row.state[st.name] !== null && row.state[st.name] !== undefined) device.setStore(st.name, row.state[st.name]);
  }
}

const devA = makeDevice(supabase);
const devB = makeDevice(supabase);
let revAfterA = 0, finalState = null;

await t("device A shadow-push lands on the live sandbox (state round-trip)", async () => {
  baseStores(devA, "synkid1", 3);
  const ok = await devA.shadow.pushNow(false);
  assert(ok, "push returned false");
  const row = await cfDirect.pullRow(CODE);
  assert(row && row.state.profiles.snaps.synkid1.lessons[0].stars === 3, "kid1 stars not on CF");
  revAfterA = row.rev;
  return "rev=" + row.rev + ", kid1 stars=3 on Cloudflare";
});

await t("verify A: Supabase vs Cloudflare counts + SHA-256 match", async () => {
  const row = await cfDirect.pullRow(CODE);
  supabase.state = JSON.parse(JSON.stringify(row.state)); // steady state: engine's Supabase copy holds the same merged content
  supabase.bucket = await cfDirect.bucketList(CODE);
  const r = await devA.shadow.verify();
  assert(r.ok, "verify not ok: " + JSON.stringify(r.reason || r));
  assert(r.supabase.sha256 === r.cloudflare.sha256, "hash mismatch");
  assert(r.supabase.counts.profiles === 1 && r.supabase.counts.photos === 0, "counts off");
  return `profiles=${r.cloudflare.counts.profiles} keys=${r.cloudflare.counts.keys} items=${r.cloudflare.counts.items} photos=${r.cloudflare.counts.photos} bucket=${r.cloudflare.counts.bucket} sha256=${r.cloudflare.sha256.slice(0, 16)}… match`;
});

await t("device B joins + shadow-push: per-piece merge keeps BOTH kids (no loss)", async () => {
  baseStores(devB, "synkid2", 5); // B has only its own kid locally
  const ok = await devB.shadow.pushNow(false);
  assert(ok, "B push returned false");
  const row = await cfDirect.pullRow(CODE);
  assert(row.state.profiles.snaps.synkid1, "kid1 lost");
  assert(row.state.profiles.snaps.synkid2, "kid2 missing");
  assert(row.rev > revAfterA, "rev did not advance");
  finalState = row.state;
  return `rev=${row.rev}, kid1+${"kid2"} both present after B's push`;
});

const photoBytes = randomBytes(8198);
await t("photo shadow-push: upload + byte-identical download", async () => {
  await adoptInto(devA); // app reconcile on open: A now holds both kids locally
  devA.photos = [{ id: "shadow-photo-1", key: "act1", prof: "synkid1", caption: "synthetic", ts: 1,
                   blob: new Blob([photoBytes], { type: "image/jpeg" }), type: "image/jpeg" }];
  const ok = await devA.shadow.pushNow(false);
  assert(ok, "A photo push returned false");
  const names = await cfDirect.bucketList(CODE);
  assert(names.join() === "shadow-photo-1.jpg", "bucket: " + names.join());
  const got = Buffer.from(await (await cfDirect.bucketDownload(CODE, "shadow-photo-1")).arrayBuffer());
  assert(got.equals(photoBytes), "photo bytes differ");
  return `8198 bytes, sha256 ${sha16(got)} == sent`;
});

await t("tombstone: B deletes the photo -> shadow bucket empties, state records the tombstone", async () => {
  await adoptInto(devB); // app reconcile on open
  devB.ls["hootworld.sync.deltomb.v1"] = JSON.stringify(["shadow-photo-1"]);
  const ok = await devB.shadow.pushNow(false);
  assert(ok, "B tombstone push returned false");
  const names = await cfDirect.bucketList(CODE);
  assert(names.length === 0, "bucket not empty: " + names.join());
  const row = await cfDirect.pullRow(CODE);
  assert((row.state.deletedPhotoIds || []).includes("shadow-photo-1"), "tombstone not in state");
  return "bucket empty, deletedPhotoIds contains the synthetic id";
});

await t("verify STOP on mismatch: halt blocks pushes until a clean verify", async () => {
  const row = await cfDirect.pullRow(CODE);
  supabase.state = JSON.parse(JSON.stringify(row.state));
  supabase.bucket = [];
  supabase.state.profiles.snaps.synkid1.stickers.push("tampered-synthetic"); // Supabase side diverges
  const bad = await devA.shadow.verify();
  assert(bad.ok === false && devA.shadow.isHalted(), "mismatch did not halt");
  const revBefore = (await cfDirect.pullRow(CODE)).rev;
  devA.setStore("lotw", { synkid1: "Z" });
  const pushed = await devA.shadow.pushNow(false);
  const revAfter = (await cfDirect.pullRow(CODE)).rev;
  assert(pushed === false && revAfter === revBefore, "halted push leaked through");
  supabase.state = JSON.parse(JSON.stringify((await cfDirect.pullRow(CODE)).state)); // restore steady state
  const good = await devA.shadow.verify();
  assert(good.ok && !devA.shadow.isHalted(), "clean verify did not clear the halt");
  return "mismatch -> halted, push refused (rev unchanged); clean verify -> halt cleared";
});

await t("rate limiter unit: worker honours RATE_LIMITER binding at 120/60s", async () => {
  const worker = (await import("../src/worker.js")).default;
  let n = 0;
  const env = {
    RATE_LIMITER: { limit: async () => ({ success: ++n <= 120 }) },
    DB: { prepare: () => { throw new Error("db stub"); } },
    ALLOWED_ORIGINS: "https://davidkorecki-del.github.io",
  };
  const statuses = [];
  for (let i = 0; i < 125; i++) {
    const res = await worker.fetch(new Request(LIVE + "/v1/state", {
      headers: { "X-Family-Code": CODE, "CF-Connecting-IP": "203.0.113.7" },
    }), env);
    statuses.push(res.status);
  }
  assert(statuses.slice(0, 120).every(s => s !== 429), "429 before the limit");
  assert(statuses.slice(120).every(s => s === 429), "no 429 after the limit: " + statuses.slice(120).join());
  const cfg = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  assert(/^\[\[unsafe\.bindings\]\]\nname = "RATE_LIMITER"\ntype = "ratelimit"\nnamespace_id = "1001"\nsimple = \{ limit = 120, period = 60 \}/m.test(cfg),
    "branch wrangler.toml does not carry the enabled 120/60 binding");
  return "requests 1-120 pass the limiter, 121+ get 429; branch config enables limit=120 period=60";
});

await t("live probe: is the rate limiter live on the sandbox yet? (recorded, not required)", async () => {
  if (LOCAL_MODE) return "skipped in local mode (run live for this probe)";
  let got429 = 0, total = 0;
  for (let batch = 0; batch < 13; batch++) {
    const rs = await Promise.all(Array.from({ length: 10 }, () =>
      fetchRetry(LIVE + "/v1/state", { headers: { "X-Family-Code": "OWL-SHDRL1-TEST01" } }, 1)
        .then(r => { total++; if (r.status === 429) got429++; }).catch(() => { total++; })));
    void rs;
  }
  return `130 live requests, ${got429} x 429 — ` + (got429 ? "limiter appears LIVE" : "limiter NOT live on sandbox yet (expected: branch config built, awaiting CoS deploy)");
});

/* cleanup: delete any leftover synthetic photos (state residue is noted in the proof) */
try { await cfDirect.bucketDelete(CODE, await cfDirect.bucketList(CODE)); } catch {}

console.log(results.map(r => r.join(" | ")).join("\n"));
const fails = results.filter(r => r[0] === "FAIL").length;
console.log(`\n${results.length - fails}/${results.length} passed (mode: ${LOCAL_MODE ? "local Miniflare Worker" : "live sandbox"})`);
if (mf) await mf.dispose();
process.exit(fails ? 1 : 0);
