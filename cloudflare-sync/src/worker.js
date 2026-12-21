// Hoot's World Family Sync on Cloudflare — Worker + D1 (state AND photos).
// Photos are D1 blobs (chunked), per Grok/CoS ruling 2026-12-11: R2 is NOT
// activated on Dawid's account (code 10042) and must not be used — no R2
// binding anywhere, no payment method, no card. Little Learners uses the
// same D1-blob pattern on this account.
// Built BESIDE Supabase 2026-12-11, synthetic-tested only. Supabase stays live
// until Dawid says yes to switch-over. Contract-matched to the live engine in
// index.html (see CONTRACT.md): one long random family code is the only
// credential, one JSON state document per family, photos as <family>/<id>.jpg,
// client pulls first, merges per piece, then pushes.
//
// Improvements over today, cheap ones only:
//  - The family code is NEVER stored: rows/objects are keyed by SHA-256(code),
//    so a database leak does not hand out working family codes.
//  - Code travels in the X-Family-Code header, never in the URL (URLs get logged).
//  - Optimistic concurrency (rev): a write based on a stale read gets 409 and
//    the client re-pulls, re-merges, retries — today the code path upserts
//    unconditionally and can clobber a simultaneous device. (The dormant
//    account path in hoot-account.js already works this way; this matches it.)
//  - Photos are private: no public bucket, bytes only served to the code holder.
//  - State JSON is chunked across D1 rows (D1 caps a row/string at 2 MB).
//  - CORS limited to the app origins; size limits; no family listing; no data in logs.

const CODE_RE = /^OWL-[A-Z0-9]{6}-[A-Z0-9]{6}$/;
const PHOTO_ID_RE = /^[A-Za-z0-9._-]{1,120}$/;
const MAX_STATE_BYTES = 8 * 1024 * 1024;   // whole family document
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;  // app photos are JPEGs, videos never sync
const CHUNK_CHARS = 400000;                // well under D1's 2 MB row cap
const PHOTO_CHUNK_BYTES = 500000;          // photo blob chunk, also under the cap
const DEFAULT_ORIGINS = [
  "https://davidkorecki-del.github.io",
  "http://localhost:8787", "http://127.0.0.1:8787",
  "http://localhost:8000", "http://127.0.0.1:8000",
];

function corsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",") : DEFAULT_ORIGINS)
    .map((s) => s.trim()).filter(Boolean);
  const h = { "Vary": "Origin", "Cache-Control": "no-store" };
  if (origin && allowed.includes(origin)) {
    h["Access-Control-Allow-Origin"] = origin;
    h["Access-Control-Allow-Methods"] = "GET,PUT,POST,DELETE,OPTIONS";
    h["Access-Control-Allow-Headers"] = "Content-Type,X-Family-Code";
    h["Access-Control-Max-Age"] = "86400";
  }
  return h;
}
function json(req, env, status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...corsHeaders(req, env),
      "Content-Type": "application/json",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
async function familyKey(code) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("hoot-family:" + code));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function getCode(req) {
  const c = String(req.headers.get("X-Family-Code") || "").trim().toUpperCase();
  return CODE_RE.test(c) ? c : "";
}

async function readMeta(env, fk) {
  return env.DB.prepare("SELECT rev, updated_at, chunks FROM family_state WHERE family_key=?")
    .bind(fk).first();
}
async function readState(env, fk, meta) {
  const { results } = await env.DB.prepare(
    "SELECT idx, body FROM family_state_chunks WHERE family_key=? ORDER BY idx").bind(fk).all();
  if (!results || results.length !== meta.chunks) return null;
  return results.map((r) => r.body).join("");
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req, env) });
    if (path === "/health" && req.method === "GET")
      return json(req, env, 200, { ok: true, service: "hoot-family-sync", v: 1 });

    // Optional platform rate limiting: bind a Workers rate-limit binding as
    // RATE_LIMITER in wrangler.toml and it switches on with no code change.
    if (env.RATE_LIMITER) {
      const ip = req.headers.get("CF-Connecting-IP") || "local";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return json(req, env, 429, { error: "too many requests" });
    }

    const code = getCode(req);
    if (!code) return json(req, env, 401, { error: "missing or malformed family code" });
    const fk = await familyKey(code);

    try {
      // ---- create / join probe -------------------------------------------
      // POST /v1/family  -> 201 {created:true} first time, 200 {exists:true,rev} after.
      // Creating is just reserving the row; state arrives via PUT /v1/state.
      // Join = GET /v1/state with the code (404 = no such family / wrong code,
      // deliberately indistinguishable).
      if (path === "/v1/family" && req.method === "POST") {
        const meta = await readMeta(env, fk);
        if (meta) return json(req, env, 200, { exists: true, rev: meta.rev, updated_at: meta.updated_at });
        await env.DB.prepare(
          "INSERT INTO family_state (family_key, rev, updated_at, chunks) VALUES (?,0,?,0) ON CONFLICT(family_key) DO NOTHING")
          .bind(fk, "1970-01-01T00:00:00.000Z").run();
        return json(req, env, 201, { created: true, rev: 0 });
      }

      // ---- state ----------------------------------------------------------
      if (path === "/v1/state" && req.method === "GET") {
        const meta = await readMeta(env, fk);
        if (!meta || meta.chunks === 0) return json(req, env, 404, { error: "no family state" });
        const body = await readState(env, fk, meta);
        if (body == null) return json(req, env, 500, { error: "state incomplete" });
        // Same row shape the live engine consumes: { state, updated_at } + rev.
        return json(req, env, 200, { state: JSON.parse(body), updated_at: meta.updated_at, rev: meta.rev });
      }

      if (path === "/v1/state" && req.method === "PUT") {
        const raw = await req.text();
        if (raw.length > MAX_STATE_BYTES + 65536) return json(req, env, 413, { error: "state too large" });
        let payload;
        try { payload = JSON.parse(raw); } catch { return json(req, env, 400, { error: "bad json" }); }
        const state = payload && payload.state;
        const baseRev = payload && payload.baseRev;
        if (!state || typeof state !== "object" || Array.isArray(state) || state.v !== 1
            || typeof state.updated_at !== "string" || isNaN(Date.parse(state.updated_at)))
          return json(req, env, 400, { error: "state must be the v1 family document with updated_at" });
        const body = JSON.stringify(state);
        if (new TextEncoder().encode(body).length > MAX_STATE_BYTES)
          return json(req, env, 413, { error: "state too large" });

        const meta = await readMeta(env, fk);
        const curRev = meta ? meta.rev : 0;
        // Conflict rules (the heart of it):
        //  1. rev mismatch  -> someone saved since you read; re-pull/merge/retry.
        //  2. older updated_at than stored -> stale write, never clobbers.
        // The adapter bumps updated_at past the cloud's when merging, so a
        // device with a slow clock still syncs (see adapter-prototype.js).
        if (meta && meta.chunks > 0) {
          if (baseRev !== curRev)
            return json(req, env, 409, { error: "conflict", rev: curRev, updated_at: meta.updated_at });
          if (Date.parse(state.updated_at) < Date.parse(meta.updated_at))
            return json(req, env, 409, { error: "stale", rev: curRev, updated_at: meta.updated_at });
        }
        const chunks = [];
        for (let i = 0; i < body.length; i += CHUNK_CHARS) chunks.push(body.slice(i, i + CHUNK_CHARS));
        const newRev = curRev + 1;
        const stmts = [
          env.DB.prepare(
            `INSERT INTO family_state (family_key, rev, updated_at, chunks) VALUES (?,?,?,?)
             ON CONFLICT(family_key) DO UPDATE SET rev=excluded.rev, updated_at=excluded.updated_at, chunks=excluded.chunks`)
            .bind(fk, newRev, state.updated_at, chunks.length),
          env.DB.prepare("DELETE FROM family_state_chunks WHERE family_key=?").bind(fk),
          ...chunks.map((c, i) => env.DB.prepare(
            "INSERT INTO family_state_chunks (family_key, idx, body) VALUES (?,?,?)").bind(fk, i, c)),
        ];
        await env.DB.batch(stmts); // D1 batch = one transaction
        return json(req, env, 200, { ok: true, rev: newRev, updated_at: state.updated_at });
      }

      // ---- photos (D1 blobs, private, scoped to the family key) -----------
      // Stored chunked in family_photos / family_photo_chunks (see migration).
      // Same endpoints/semantics as before; only the storage backend changed.
      if (path === "/v1/photos" && req.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT name FROM family_photos WHERE family_key=? ORDER BY name").bind(fk).all();
        const names = (results || []).map((r) => r.name);
        return json(req, env, 200, { names: names.filter((n) => /\.jpg$/i.test(n)).sort() });
      }
      const pm = path.match(/^\/v1\/photos\/(.+)\.jpg$/);
      if (pm) {
        const id = decodeURIComponent(pm[1]);
        if (!PHOTO_ID_RE.test(id) || id.includes(".."))
          return json(req, env, 400, { error: "bad photo id" });
        const name = id + ".jpg";
        if (req.method === "PUT") {
          const buf = await req.arrayBuffer();
          if (buf.byteLength === 0) return json(req, env, 400, { error: "empty photo" });
          if (buf.byteLength > MAX_PHOTO_BYTES) return json(req, env, 413, { error: "photo too large" });
          const bytes = new Uint8Array(buf);
          // Trust the bytes, not the client's Content-Type: every synced photo is a
          // JPEG, and a JPEG starts with FF D8 FF.
          if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
            return json(req, env, 415, { error: "photo must be a JPEG" });
          const chunks = [];
          for (let i = 0; i < bytes.length; i += PHOTO_CHUNK_BYTES)
            chunks.push(bytes.slice(i, i + PHOTO_CHUNK_BYTES));
          const stmts = [
            env.DB.prepare(
              `INSERT INTO family_photos (family_key, name, content_type, size, chunks) VALUES (?,?,?,?,?)
               ON CONFLICT(family_key, name) DO UPDATE SET content_type=excluded.content_type, size=excluded.size, chunks=excluded.chunks`)
              .bind(fk, name, "image/jpeg", bytes.length, chunks.length),
            env.DB.prepare("DELETE FROM family_photo_chunks WHERE family_key=? AND name=?").bind(fk, name),
            ...chunks.map((c, i) => env.DB.prepare(
              "INSERT INTO family_photo_chunks (family_key, name, idx, data) VALUES (?,?,?,?)").bind(fk, name, i, c)),
          ];
          await env.DB.batch(stmts);
          return json(req, env, 200, { ok: true, bytes: buf.byteLength });
        }
        if (req.method === "GET") {
          const meta = await env.DB.prepare(
            "SELECT size, chunks FROM family_photos WHERE family_key=? AND name=?")
            .bind(fk, name).first();
          if (!meta) return json(req, env, 404, { error: "no such photo" });
          const { results } = await env.DB.prepare(
            "SELECT idx, data FROM family_photo_chunks WHERE family_key=? AND name=? ORDER BY idx")
            .bind(fk, name).all();
          if (!results || results.length !== meta.chunks)
            return json(req, env, 500, { error: "photo incomplete" });
          const out = new Uint8Array(meta.size);
          let off = 0;
          for (const r of results) {
            const part = r.data instanceof Uint8Array ? r.data
              : r.data instanceof ArrayBuffer ? new Uint8Array(r.data)
              : Array.isArray(r.data) ? Uint8Array.from(r.data) : new Uint8Array(r.data || []);
            out.set(part.subarray(0, Math.min(part.length, meta.size - off)), off);
            off += part.length;
          }
          // Every synced photo is a JPEG. Always advertise image/jpeg and
          // nosniff so an uploaded Content-Type (e.g. text/html) is never echoed.
          return new Response(out.buffer, {
            headers: {
              ...corsHeaders(req, env),
              "Content-Type": "image/jpeg",
              "X-Content-Type-Options": "nosniff",
            },
          });
        }
        if (req.method === "DELETE") {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM family_photos WHERE family_key=? AND name=?").bind(fk, name),
            env.DB.prepare("DELETE FROM family_photo_chunks WHERE family_key=? AND name=?").bind(fk, name),
          ]);
          return json(req, env, 200, { ok: true });
        }
      }
      // Bulk delete, matching the live bucketDelete(names) call shape.
      if (path === "/v1/photos" && req.method === "DELETE") {
        let payload; try { payload = await req.json(); } catch { payload = {}; }
        const names = Array.isArray(payload.names) ? payload.names.slice(0, 1000) : [];
        const valid = names.filter((n) => typeof n === "string" && /^[A-Za-z0-9._-]+\.jpg$/.test(n) && !n.includes(".."));
        if (valid.length) {
          const stmts = [];
          for (const n of valid) {
            stmts.push(env.DB.prepare("DELETE FROM family_photos WHERE family_key=? AND name=?").bind(fk, n));
            stmts.push(env.DB.prepare("DELETE FROM family_photo_chunks WHERE family_key=? AND name=?").bind(fk, n));
          }
          await env.DB.batch(stmts);
        }
        return json(req, env, 200, { ok: true, deleted: valid.length });
      }

      return json(req, env, 404, { error: "not found" });
    } catch (e) {
      // Never echo data or internals back; nothing family-shaped is logged.
      return json(req, env, 500, { error: "server error" });
    }
  },
};
