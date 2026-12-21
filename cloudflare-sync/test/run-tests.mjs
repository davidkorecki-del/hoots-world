// Synthetic-only test suite. Runs the real Worker in Miniflare (real D1/SQLite
// + D1 photo-blob emulation). No real family code or data anywhere: codes below are
// invented test strings, profiles are "Test Kid" fixtures.
import { Miniflare } from "miniflare";
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
const { makeCloudflareSync } = createRequire(import.meta.url)("../adapter-prototype.js");

const mf = new Miniflare({
  modules: true,
  script: readFileSync(new URL("../src/worker.js", import.meta.url), "utf8"),
  d1Databases: ["DB"],
  compatibilityDate: "2026-08-01",
});
const db = await mf.getD1Database("DB");
for (const stmt of readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8")
  .split(";").map(s => s.replace(/--.*$/gm, "").trim()).filter(Boolean))
  await db.prepare(stmt).run();

const BASE = "http://sync.test";
const fetchFn = (url, opts) => mf.dispatchFetch(url, opts);
const results = [];
async function t(name, fn) {
  try { const note = await fn(); results.push(["PASS", name, note || ""]); }
  catch (e) { results.push(["FAIL", name, String(e && e.message || e)]); }
}
function assert(c, m) { if (!c) throw new Error(m || "assertion failed"); }
const sha = b => createHash("sha256").update(b).digest("hex").slice(0, 16);

const CODE_A = "OWL-TESTAA-111111", CODE_B = "OWL-TESTBB-222222", CODE_WRONG = "OWL-WRONGX-999999";
function synthState(updated, extra = {}) {
  return {
    v: 1, updated_at: updated,
    profiles: { snaps: { kid1: { lessons: [{ done: true, stars: 3 }], ctap: [true, false, true], stickers: ["owl", "star"] },
                         kid2: { lessons: [], ctap: [true], stickers: ["bunny"] } } },
    nylessons: { "ela-1": [true, true, false] }, nyneed: { "ela-1": { reteach: true } },
    roadmap: { kid1: { games: { fishing: { best: 12 } } } },
    lessons: { kid1: { "letter-a": { done: true } } }, children: { kid1: { label: "Test Kid One" } },
    pets: { kid1: { egg: { warm: 4 }, friends: [] } }, lotw: { kid1: "C" },
    log: { kid1: [{ d: "2026-12-11", what: "letter-a" }] }, plan: { kids: {} },
    stories: { kid3: { drafts: { d1: { title: "Synthetic Story", pages: ["Once upon a test."] } } } },
    photos: [{ id: "photo-test-1", key: "act1", prof: "kid1", caption: "synthetic", ts: 1 }],
    deletedPhotoIds: [],
    ...extra,
  };
}
const H = c => ({ "X-Family-Code": c, "Content-Type": "application/json" });
const T1 = "2026-12-11T12:00:00.000Z", T2 = "2026-12-11T12:05:00.000Z", T0 = "2026-12-11T11:00:00.000Z";

await t("health endpoint", async () => {
  const r = await fetchFn(BASE + "/health"); const j = await r.json();
  assert(r.status === 200 && j.ok); return "200 ok";
});
await t("no code -> 401, malformed code -> 401", async () => {
  assert((await fetchFn(BASE + "/v1/state")).status === 401);
  assert((await fetchFn(BASE + "/v1/state", { headers: H("OWL-SHORT") })).status === 401);
  return "both 401";
});
await t("create family, then exists", async () => {
  const r1 = await fetchFn(BASE + "/v1/family", { method: "POST", headers: H(CODE_A) });
  const r2 = await fetchFn(BASE + "/v1/family", { method: "POST", headers: H(CODE_A) });
  assert(r1.status === 201 && r2.status === 200); return "201 then 200";
});
await t("wrong code gets nothing (404, indistinguishable)", async () => {
  const r = await fetchFn(BASE + "/v1/state", { headers: H(CODE_WRONG) });
  assert(r.status === 404); return "404";
});

const state1 = synthState(T1);
await t("progress round-trip byte-identical", async () => {
  const put = await fetchFn(BASE + "/v1/state", { method: "PUT", headers: H(CODE_A),
    body: JSON.stringify({ state: state1, baseRev: 0 }) });
  assert(put.status === 200, "put " + put.status);
  const row = await (await fetchFn(BASE + "/v1/state", { headers: H(CODE_A) })).json();
  assert(JSON.stringify(row.state) === JSON.stringify(state1), "bytes differ");
  assert(row.rev === 1 && row.updated_at === T1);
  return `rev1, sha ${sha(JSON.stringify(row.state))} == sent`;
});
await t("join second device (fresh adapter pulls family)", async () => {
  const dev2 = makeCloudflareSync(BASE, fetchFn);
  const row = await dev2.pullRow(CODE_A);
  assert(row && row.state.profiles.snaps.kid1.stickers.join() === "owl,star");
  return "device 2 sees kid1 stickers + NY store";
});
await t("older write does not clobber (stale updated_at -> 409)", async () => {
  const r = await fetchFn(BASE + "/v1/state", { method: "PUT", headers: H(CODE_A),
    body: JSON.stringify({ state: synthState(T0, { profiles: { snaps: {} } }), baseRev: 1 }) });
  assert(r.status === 409, "got " + r.status);
  const row = await (await fetchFn(BASE + "/v1/state", { headers: H(CODE_A) })).json();
  assert(row.updated_at === T1 && row.state.profiles.snaps.kid1);
  return "409, stored state still T1 intact";
});
await t("concurrent-ish writes: second writer on stale rev -> 409 conflict", async () => {
  const a = makeCloudflareSync(BASE, fetchFn), b = makeCloudflareSync(BASE, fetchFn);
  await a.pullRow(CODE_A); await b.pullRow(CODE_A);            // both read rev1
  await a.upsertRow(CODE_A, synthState(T2, { lotw: { kid1: "D" } })); // a wins -> rev2
  let conflict = false;
  try { await b.upsertRow(CODE_A, synthState("2026-12-11T12:06:00.000Z", { lotw: { kid1: "Z" } })); }
  catch (e) { conflict = !!e.conflict; }
  assert(conflict, "b should get .conflict");
  const row = await b.pullRow(CODE_A);                          // engine path: re-pull, merge, retry
  assert(row.state.lotw.kid1 === "D");
  await b.upsertRow(CODE_A, { ...row.state, updated_at: "2026-12-11T12:07:00.000Z", lotw: { kid1: "D", kid2: "B" } });
  return "409 marked conflict; re-pull+retry landed, no work lost";
});
await t("cloud-newer wins for a joining device (adapter clock bump)", async () => {
  const slow = makeCloudflareSync(BASE, fetchFn);
  const row = await slow.pullRow(CODE_A);
  // device clock an hour behind: adapter must bump updated_at past cloud's
  const r = await slow.upsertRow(CODE_A, { ...row.state, updated_at: T0 });
  assert(Date.parse(r.updated_at) > Date.parse(row.updated_at));
  return "slow-clock device still syncs";
});

const photoBytes = randomBytes(180000); // ~180KB synthetic JPEG-sized blob
photoBytes[0] = 0xff; photoBytes[1] = 0xd8; photoBytes[2] = 0xff; // JPEG magic bytes
await t("photo upload/download byte-identical + list", async () => {
  const dev = makeCloudflareSync(BASE, fetchFn);
  await dev.bucketUpload(CODE_A, { id: "photo-test-1", type: "image/jpeg" }, photoBytes);
  const names = await dev.bucketList(CODE_A);
  assert(names.join() === "photo-test-1.jpg", names.join());
  const got = Buffer.from(await (await dev.bucketDownload(CODE_A, "photo-test-1")).arrayBuffer());
  assert(got.equals(photoBytes), "bytes differ");
  return `180000 bytes, sha ${sha(got)} == sent`;
});
await t("photo isolation: other/wrong code cannot list or fetch it", async () => {
  const other = makeCloudflareSync(BASE, fetchFn);
  assert((await other.bucketList(CODE_B)).length === 0);
  let denied = false; try { await other.bucketDownload(CODE_WRONG, "photo-test-1"); } catch { denied = true; }
  assert(denied); return "empty list + 404";
});
await t("photo delete (bulk, live call shape)", async () => {
  const dev = makeCloudflareSync(BASE, fetchFn);
  await dev.bucketDelete(CODE_A, ["photo-test-1.jpg"]);
  assert((await dev.bucketList(CODE_A)).length === 0); return "gone";
});
await t("path traversal photo id rejected", async () => {
  const r = await fetchFn(BASE + "/v1/photos/..%2F..%2Fsecret.jpg", { headers: H(CODE_A) });
  assert([400, 404].includes(r.status)); return String(r.status);
});
await t("photo GET forces image/jpeg + nosniff even if upload Content-Type is text/html", async () => {
  const id = "photo-html-1";
  const bytes = randomBytes(64);
  bytes[0] = 0xff; bytes[1] = 0xd8; bytes[2] = 0xff; // JPEG magic bytes
  const put = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", {
    method: "PUT",
    headers: { "X-Family-Code": CODE_A, "Content-Type": "text/html" },
    body: bytes,
  });
  assert(put.status === 200, "put " + put.status);
  const got = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", {
    headers: { "X-Family-Code": CODE_A, Origin: "https://davidkorecki-del.github.io" },
  });
  assert(got.status === 200, "get " + got.status);
  assert(got.headers.get("Content-Type") === "image/jpeg", "ct " + got.headers.get("Content-Type"));
  assert(got.headers.get("X-Content-Type-Options") === "nosniff",
    "nosniff " + got.headers.get("X-Content-Type-Options"));
  assert(got.headers.get("Access-Control-Allow-Origin") === "https://davidkorecki-del.github.io",
    "cors dropped");
  const body = Buffer.from(await got.arrayBuffer());
  assert(body.equals(bytes), "bytes differ");
  const del = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", {
    method: "DELETE", headers: { "X-Family-Code": CODE_A },
  });
  assert(del.status === 200);
  return "text/html upload served as image/jpeg; nosniff; cors kept";
});
const jpegBytes = (n = 64) => { const b = randomBytes(n); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };
await t("JSON responses carry X-Content-Type-Options: nosniff", async () => {
  const rs = [
    await fetchFn(BASE + "/health"),
    await fetchFn(BASE + "/v1/state", { headers: H(CODE_A) }),
    await fetchFn(BASE + "/v1/state"),
    await fetchFn(BASE + "/v1/photos", { headers: H(CODE_A) }),
    await fetchFn(BASE + "/v1/nope", { headers: H(CODE_A) }),
  ];
  for (const r of rs) {
    assert((r.headers.get("Content-Type") || "").startsWith("application/json"), "not json: " + r.headers.get("Content-Type"));
    assert(r.headers.get("X-Content-Type-Options") === "nosniff", "status " + r.status + " nosniff " + r.headers.get("X-Content-Type-Options"));
  }
  return rs.map(r => r.status).join(",") + " all nosniff";
});
await t("photo upload rejects bytes that are not a JPEG (415), even with Content-Type image/jpeg", async () => {
  const id = "photo-notjpeg-1";
  const html = Buffer.from("<!doctype html><script>alert(1)</script>");
  const put = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", {
    method: "PUT", headers: { "X-Family-Code": CODE_A, "Content-Type": "image/jpeg" }, body: html,
  });
  assert(put.status === 415, "put " + put.status);
  const got = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", { headers: H(CODE_A) });
  assert(got.status === 404, "rejected upload was stored: get " + got.status);
  const tooShort = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", {
    method: "PUT", headers: { "X-Family-Code": CODE_A, "Content-Type": "image/jpeg" }, body: Buffer.from([0xff, 0xd8]),
  });
  assert(tooShort.status === 415, "2-byte put " + tooShort.status);
  return "html bytes 415 and not stored; truncated magic 415";
});
await t("photo upload ignores client Content-Type and stores image/jpeg", async () => {
  const id = "photo-ct-1";
  const put = await fetchFn(BASE + "/v1/photos/" + id + ".jpg", {
    method: "PUT", headers: { "X-Family-Code": CODE_A, "Content-Type": "text/html" }, body: jpegBytes(128),
  });
  assert(put.status === 200, "put " + put.status);
  const row = await db.prepare("SELECT content_type FROM family_photos WHERE name=?").bind(id + ".jpg").first();
  assert(row && row.content_type === "image/jpeg", "stored content_type " + (row && row.content_type));
  await fetchFn(BASE + "/v1/photos/" + id + ".jpg", { method: "DELETE", headers: H(CODE_A) });
  return "text/html upload stored as image/jpeg";
});

await t("big state JSON (~3 MB, over D1 2 MB row cap) round-trips via chunks", async () => {
  const big = synthState(T1, { log: { kid1: Array.from({ length: 30000 }, (_, i) =>
    ({ d: "2026-12-11", what: "synthetic-activity-" + i, note: "x".repeat(40) })) } });
  const bytes = JSON.stringify(big).length;
  const put = await fetchFn(BASE + "/v1/state", { method: "PUT", headers: H(CODE_B),
    body: JSON.stringify({ state: big, baseRev: 0 }) });
  assert(put.status === 200, "put " + put.status);
  const row = await (await fetchFn(BASE + "/v1/state", { headers: H(CODE_B) })).json();
  assert(JSON.stringify(row.state) === JSON.stringify(big));
  return `${(bytes / 1048576).toFixed(2)} MB byte-identical`;
});
await t("oversized / malformed state rejected", async () => {
  const bad = await fetchFn(BASE + "/v1/state", { method: "PUT", headers: H(CODE_B),
    body: JSON.stringify({ state: { v: 2 }, baseRev: 1 }) });
  assert(bad.status === 400); return "400 on non-v1";
});
await t("CORS: app origin allowed, random origin not", async () => {
  const ok = await fetchFn(BASE + "/v1/state", { method: "OPTIONS",
    headers: { Origin: "https://davidkorecki-del.github.io" } });
  const no = await fetchFn(BASE + "/v1/state", { method: "OPTIONS",
    headers: { Origin: "https://evil.example" } });
  assert(ok.headers.get("Access-Control-Allow-Origin"));
  assert(!no.headers.get("Access-Control-Allow-Origin"));
  return "allowlist holds";
});
await t("family code never stored (DB keys are hashes)", async () => {
  const { results: rows } = await db.prepare("SELECT family_key FROM family_state").all();
  assert(rows.length >= 2 && rows.every(r => /^[0-9a-f]{64}$/.test(r.family_key)));
  return rows.length + " families, all SHA-256 keys";
});
await t("no-code/offline adapter behaviour (engine contract)", async () => {
  // Engine never calls transport without a code; offline = fetch rejects and
  // the engine's wrappers swallow it. Prove the adapter surfaces a rejection
  // (not a hang or a fake success) so those wrappers keep working.
  const off = makeCloudflareSync(BASE, () => Promise.reject(new Error("Failed to fetch")));
  let rejected = false; try { await off.pullRow(CODE_A); } catch { rejected = true; }
  assert(rejected); return "rejects cleanly, local save stays the working layer";
});
await t("many families side by side (25 synthetic)", async () => {
  for (let i = 0; i < 25; i++) {
    const code = "OWL-FAM" + String(i).padStart(3, "0") + "-ABCDEF";
    const r = await fetchFn(BASE + "/v1/state", { method: "PUT", headers: H(code),
      body: JSON.stringify({ state: synthState(T1, { lotw: { kid1: String(i) } }), baseRev: 0 }) });
    assert(r.status === 200, "family " + i);
  }
  const row = await (await fetchFn(BASE + "/v1/state", { headers: H("OWL-FAM017-ABCDEF") })).json();
  assert(row.state.lotw.kid1 === "17"); return "25 written, spot-check exact";
});

console.log(results.map(r => r.join(" | ")).join("\n"));
const fails = results.filter(r => r[0] === "FAIL").length;
console.log(`\n${results.length - fails}/${results.length} passed`);
await mf.dispose();
process.exit(fails ? 1 : 0);
