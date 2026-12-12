/* Family Sync SHADOW-COPY adapter — Option B (CoS ruling 2026-12-11 20:02 EST).
   Branch-only build (cf-family-sync-sandbox). The live app stays 100% on
   Supabase: this adapter is an ADDITIONAL push only. It never writes to
   Supabase, never alters the existing Supabase sync behaviour, and every
   failure is silent and non-blocking for the app.

   What it does:
   - Uses the family code ALREADY in this device's localStorage (via the
     engine's own getCode()) to shadow-push local state + photos to the
     Cloudflare Worker at CF_BASE, using the established per-piece merge
     (the engine's mergeFromCloud) and the Worker's rev guard: on a 409
     conflict it re-pulls, re-merges and retries (max 5), exactly like the
     engine's account path.
   - The code is never displayed, typed, logged or stored anywhere new by
     this adapter: it moves only inside the app on the device, in the
     X-Family-Code header, exactly as it already does for Supabase sync.
   - verify(): compares Supabase vs Cloudflare COUNTS (profiles, keys,
     items, photos, bucket objects) and the SHA-256 of the canonical
     merged state (canon(), updated_at excluded), computed on-device.
     Only counts and hashes ever surface. ANY mismatch HALTS shadow
     pushes until a verify passes again (stop on mismatch).

   This file is the single source of truth: splice-shadow.mjs injects it
   verbatim into index.html's Family Sync IIFE, and shadow-test.mjs loads
   the same bytes for the synthetic dry run. */
var CF_SHADOW_BASE = "https://hoot-family-sync.dk-homeschool.workers.dev";

/* Cloudflare transport — same code as adapter-prototype.js (the proven
   19/19 + live-proof transport): rev-aware pull/upsert, 409 marked
   .conflict, photo list/upload/download/delete. */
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

/* The shadow engine. deps are the host engine's own functions, passed in
   by the wiring block in index.html (and by stubs in shadow-test.mjs):
   { cf, getCode, readStores, storesList, idbAll, pullSupabase (READ ONLY),
     bucketListSupabase (READ ONLY), tombSet, localTombs, photoMeta,
     mergeFromCloud, flatten, canon, stateHash, lsGet, lsSet, onStatus } */
function makeShadowSync(deps) {
  var MARK = "hootworld.shadowcf.v1";
  var marker = { lastSync: null, hash: "", paths: null, first: true };
  try { var m = JSON.parse(deps.lsGet(MARK) || "null"); if (m && typeof m === "object") marker = m; } catch (e) {}
  var pushing = false, queued = false, timer = null, halted = false;

  function saveMarker() { try { deps.lsSet(MARK, JSON.stringify(marker)); } catch (e) {} }
  function status(t) { try { if (deps.onStatus) deps.onStatus(t); } catch (e) {} }

  /* Compose the state exactly as the engine's pushNow composes it:
     pull the shadow copy first, fold its pieces in per-piece, merge
     photo metadata from both sides, subtract tombstones, and never
     send a never-saved store as empty over the shadow copy's own. */
  function composeState(stores, cfState, recs) {
    var tombs = deps.tombSet(cfState);
    var metaById = {};
    ((cfState && cfState.photos) || []).forEach(function (p) { if (p && p.id && !tombs[p.id]) metaById[p.id] = p; });
    (recs || []).forEach(function (r) { if (r && r.id && !tombs[r.id]) metaById[r.id] = deps.photoMeta(r); });
    var state = {
      v: 1,
      updated_at: new Date().toISOString(),
      photos: Object.keys(metaById).map(function (id) { return metaById[id]; }),
      deletedPhotoIds: Object.keys(tombs),
    };
    deps.storesList.forEach(function (st) {
      var v = stores[st.name];
      state[st.name] = (v === null || v === undefined) && cfState && cfState[st.name] != null ? cfState[st.name] : v;
    });
    return { state: state, tombs: tombs };
  }

  function pushNow(keepalive) {
    var code = deps.getCode();
    if (!code || halted) return Promise.resolve(false);
    if (pushing) { queued = true; return Promise.resolve(false); }
    pushing = true;
    var tries = 0;
    function attempt() {
      tries++;
      return deps.idbAll().then(function (recs) {
        return deps.cf.pullRow(code).catch(function () { return undefined; }).then(function (row) {
          if (row === undefined) throw new Error("shadow pull failed");
          var cfState = (row && row.state) || {};
          var stores = deps.readStores();
          if (row && cfState.updated_at) {
            if (marker.paths && marker.lastSync && cfState.updated_at > marker.lastSync) {
              deps.mergeFromCloud(stores, cfState, marker.paths, !!marker.first);
            } else if (!marker.paths || !marker.lastSync) {
              /* First shadow contact with an existing shadow copy (e.g.
                 the other device shadow-pushed first): fold the copy in
                 with first-join semantics — cloud pieces win where both
                 sides have them, device-only pieces are kept — so this
                 push can never erase the other device's work. */
              deps.mergeFromCloud(stores, cfState, marker.paths || {}, true);
            }
          }
          var composed = composeState(stores, cfState, recs);
          var state = composed.state, tombs = composed.tombs;
          var chain = deps.cf.bucketList(code).then(function (names) {
            var have = {};
            names.forEach(function (n) { have[n] = true; });
            var ups = recs.filter(function (r) {
              var t = (r.blob && r.blob.type) || r.type || "";
              return (r.blob || r.buf) && t.indexOf("video/") !== 0 && !tombs[r.id] && !have[r.id + ".jpg"];
            }).map(function (r) {
              var bytes = r.blob || (r.buf ? new Uint8Array(r.buf) : null);
              return deps.cf.bucketUpload(code, r, bytes).catch(function () {});
            });
            var dead = names.filter(function (n) { return !!tombs[n.replace(/\.jpg$/i, "")]; });
            return Promise.all(ups).then(function () { return deps.cf.bucketDelete(code, dead).catch(function () {}); });
          }).catch(function () {});
          return chain.then(function () { return deps.cf.upsertRow(code, state, !!keepalive); })
            .then(function () {
              delete marker.first;
              marker.lastSync = state.updated_at;
              marker.hash = deps.stateHash(state);
              marker.paths = deps.flatten(state);
              saveMarker();
              return true;
            });
        });
      }).catch(function (e) {
        if (e && e.conflict && tries < 5) return attempt(); /* re-pull, re-merge, retry */
        return false; /* silent: the app and Supabase sync are unaffected */
      });
    }
    return attempt().then(function (ok) {
      pushing = false;
      if (queued) { queued = false; kick(); }
      return ok;
    }, function () { pushing = false; return false; });
  }

  function kick() {
    if (halted || !deps.getCode()) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(function () { pushNow(false); }, 2500);
  }
  function flush() { return pushNow(true); }

  /* ---------- in-app verification (counts + SHA-256 only) ---------- */
  function summarize(state, bucketCount) {
    var profIds = {};
    var snaps = (state && state.profiles && state.profiles.snaps) || {};
    Object.keys(snaps).forEach(function (id) { profIds[id] = 1; });
    var children = (state && state.children) || {};
    Object.keys(children).forEach(function (id) { profIds[id] = 1; });
    var keys = 0;
    Object.keys(state || {}).forEach(function (k) { if (state[k] !== null && state[k] !== undefined) keys++; });
    return {
      profiles: Object.keys(profIds).length,
      keys: keys,
      items: Object.keys(deps.flatten(state || {})).length,
      photos: ((state && state.photos) || []).length,
      bucket: bucketCount,
    };
  }
  function canonicalHash(state) {
    var copy = {};
    Object.keys(state || {}).forEach(function (k) { if (k !== "updated_at") copy[k] = state[k]; });
    var text = deps.canon(copy);
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("");
    });
  }
  function verify() {
    var code = deps.getCode();
    if (!code) return Promise.resolve({ ok: false, reason: "no-code" });
    return Promise.all([
      deps.pullSupabase(code).catch(function () { return undefined; }),
      deps.cf.pullRow(code).catch(function () { return undefined; }),
      deps.bucketListSupabase(code).catch(function () { return undefined; }),
      deps.cf.bucketList(code).catch(function () { return undefined; }),
    ]).then(function (r) {
      var sbRow = r[0], cfRow = r[1], sbNames = r[2], cfNames = r[3];
      if (!sbRow || !cfRow || !sbNames || !cfNames) {
        halted = true;
        status("Shadow copy check stopped: one side could not be read. Nothing was changed.");
        return { ok: false, reason: "unreadable", halted: true };
      }
      var sbState = sbRow.state || {}, cfState = cfRow.state || {};
      return Promise.all([canonicalHash(sbState), canonicalHash(cfState)]).then(function (hs) {
        var sb = { counts: summarize(sbState, sbNames.length), sha256: hs[0] };
        var cf = { counts: summarize(cfState, cfNames.length), sha256: hs[1] };
        var match = sb.sha256 === cf.sha256
          && sb.counts.profiles === cf.counts.profiles
          && sb.counts.keys === cf.counts.keys
          && sb.counts.items === cf.counts.items
          && sb.counts.photos === cf.counts.photos
          && sb.counts.bucket === cf.counts.bucket;
        if (!match) {
          halted = true; /* STOP on any mismatch: no further shadow pushes */
          status("Shadow copy check stopped: the two copies do not match yet. Nothing was changed.");
        } else {
          halted = false;
          status("Shadow copy check passed: counts and fingerprint match.");
        }
        return { ok: match, supabase: sb, cloudflare: cf, halted: halted };
      });
    });
  }

  return {
    pushNow: pushNow, kick: kick, flush: flush, verify: verify,
    isHalted: function () { return halted; },
    markerHash: function () { return marker.hash || ""; },
  };
}
if (typeof module !== "undefined") module.exports = { makeCloudflareSync, makeShadowSync, CF_SHADOW_BASE };
