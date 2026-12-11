/* App adapter PROTOTYPE — NOT deployed, live app untouched.
   The whole switch-over diff in index.html's Family Sync engine is:
     1. Delete SB_URL / SB_KEYS / sbFetch (Supabase REST + publishable keys).
     2. Replace the five transport functions below (pullRow, upsertRow,
        bucketList, bucketUpload, bucketDownload, bucketDelete) with these.
     3. Everything else — STORES, per-piece merge, empty-store guard,
        tombstones, debounce/poll/flush, card UI, code generation — is
        UNCHANGED, because the Cloudflare service speaks the same contract:
        pullRow -> {state, updated_at, rev} | null; photos by <id>.jpg.
   Two small behaviours the adapter adds, both forced by the rev guard:
     - upsertRow remembers the rev from the last pull and sends it as
       baseRev; on 409 it throws an error marked .conflict, which is exactly
       what the engine already handles for the account path (re-pull, merge,
       retry) — see hoot-account.js conflict().
     - updated_at is bumped 1ms past the cloud's if this device's clock is
       behind, so the stale-write guard never locks a slow-clock device out.
   No code set / offline: identical to today — the engine never calls these
   without a code, and every failure is caught by the engine's wrappers. */
function makeCloudflareSync(baseUrl, fetchFn) {
  var F = fetchFn || fetch;
  var lastRev = null, lastCloudUpdatedAt = null;
  function call(code, path, opts) {
    opts = opts || {};
    var h = { "X-Family-Code": code };
    if (opts.headers) for (var k in opts.headers) h[k] = opts.headers[k];
    return F(baseUrl.replace(/\/+$/, "") + path, {
      method: opts.method || "GET", headers: h, body: opts.body, keepalive: !!opts.keepalive,
    });
  }
  function pullRow(code) {
    return call(code, "/v1/state").then(function (res) {
      if (res.status === 404) { lastRev = 0; lastCloudUpdatedAt = null; return null; }
      if (!res.ok) throw new Error("pull " + res.status);
      return res.json().then(function (row) {
        lastRev = row.rev; lastCloudUpdatedAt = row.updated_at; return row;
      });
    });
  }
  function upsertRow(code, state, keepalive) {
    if (lastCloudUpdatedAt && Date.parse(state.updated_at) < Date.parse(lastCloudUpdatedAt))
      state.updated_at = new Date(Date.parse(lastCloudUpdatedAt) + 1).toISOString();
    return call(code, "/v1/state", {
      method: "PUT", keepalive: keepalive,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state: state, baseRev: lastRev }),
    }).then(function (res) {
      if (res.status === 409) { var e = new Error("someone else saved first"); e.conflict = true; throw e; }
      if (!res.ok) throw new Error("push " + res.status);
      return res.json().then(function (r) { lastRev = r.rev; lastCloudUpdatedAt = r.updated_at; return r; });
    });
  }
  function bucketList(code) {
    return call(code, "/v1/photos").then(function (res) {
      if (!res.ok) throw new Error("list " + res.status);
      return res.json().then(function (r) { return r.names || []; });
    });
  }
  function bucketUpload(code, rec, blobOrBytes) {
    return call(code, "/v1/photos/" + encodeURIComponent(rec.id) + ".jpg", {
      method: "PUT",
      headers: { "Content-Type": rec.type || "image/jpeg" },
      body: blobOrBytes != null ? blobOrBytes : rec.blob,
    }).then(function (res) { if (!res.ok) throw new Error("upload " + res.status); });
  }
  function bucketDownload(code, id) {
    return call(code, "/v1/photos/" + encodeURIComponent(id) + ".jpg").then(function (res) {
      if (!res.ok) throw new Error("download " + res.status);
      return res.blob ? res.blob() : res.arrayBuffer();
    });
  }
  function bucketDelete(code, names) {
    if (!names.length) return Promise.resolve();
    return call(code, "/v1/photos", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ names: names }),
    }).then(function (res) { if (!res.ok) throw new Error("delete " + res.status); });
  }
  return { pullRow, upsertRow, bucketList, bucketUpload, bucketDownload, bucketDelete };
}
if (typeof module !== "undefined") module.exports = { makeCloudflareSync };
