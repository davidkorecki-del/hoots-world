#!/usr/bin/env node
/* Two rules for ?v= cache-busters (the app has no build step; ?v=llprev3eNNN is bumped by hand):
   1. Every reference to the same script/stylesheet must carry the same ?v=.
      If js/hoot-game-head.js is edited and only some <script> tags are bumped,
      devices keep serving the OLD copy to the games that were not bumped
      (stale iPad Safari / installed PWA).
   2. If a versioned shared file's contents changed vs a base ref (default origin/main),
      every ?v= for it must be a NEW tag — one that was not used for that file on the
      base. Otherwise phones that already cached the old URL keep the old file.
   Usage: node tools/check-asset-versions.js [--fix] [--base <ref>] [repoRoot]
     --fix   rewrites mixed references of an asset to the highest ?v= already used for it.
             It does not invent a new tag when contents changed; bump those by hand.
     --base  ref to compare contents and tags against (default: origin/main, then main). */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const REF_SRC = "((?:\\.\\./)?(?:js/)?[A-Za-z0-9_.\\-]+\\.(?:js|css))\\?v=([A-Za-z0-9._\\-]+)";
const rank = (v) => { const m = /(\d+)$/.exec(v); return m ? parseInt(m[1], 10) : -1; };
const norm = (p) => p.replace(/^\.\.\//, "").replace(/^(?!js\/)/, "js/");
const canonicalize = (p) => {
  let asset = norm(p);
  if (asset === "js/hw-ll-shell.css" || asset === "js/sw.js") asset = asset.replace("js/", "");
  return asset;
};
const newRefRe = () => new RegExp(REF_SRC, "g");

function parseArgs(argv) {
  let fix = false, baseArg = null, rootArg = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fix") fix = true;
    else if (a === "--base") {
      if (!argv[i + 1] || argv[i + 1].startsWith("--")) {
        console.error("check-asset-versions: --base requires a git ref");
        process.exit(2);
      }
      baseArg = argv[++i];
    } else if (a.startsWith("--base=")) {
      baseArg = a.slice(7);
      if (!baseArg) {
        console.error("check-asset-versions: --base requires a git ref");
        process.exit(2);
      }
    } else if (a.startsWith("--")) {
      console.error("check-asset-versions: unknown flag " + a);
      process.exit(2);
    } else if (rootArg == null) rootArg = a;
    else {
      console.error("check-asset-versions: unexpected extra argument " + a);
      process.exit(2);
    }
  }
  return { fix, baseArg, rootArg };
}

function git(root, args, encoding) {
  return spawnSync("git", ["-C", root, ...args], {
    encoding: encoding || "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}

function isGitWorkTree(root) {
  const r = git(root, ["rev-parse", "--is-inside-work-tree"]);
  return r.status === 0 && String(r.stdout).trim() === "true";
}

function resolveBase(root, baseArg) {
  const candidates = baseArg ? [baseArg] : ["origin/main", "main"];
  for (const ref of candidates) {
    const r = git(root, ["rev-parse", "--verify", ref]);
    if (r.status === 0) return { ref, sha: String(r.stdout).trim() };
  }
  return null;
}

function listScanFromFs(root) {
  const scan = ["index.html", "sw.js", "hw-ll-shell.css"];
  for (const dir of ["games", "js"]) {
    if (!fs.existsSync(path.join(root, dir))) continue;
    for (const f of fs.readdirSync(path.join(root, dir))) {
      if (/\.(html|js|css)$/.test(f)) scan.push(dir + "/" + f);
    }
  }
  return scan;
}

function listScanFromGit(root, ref) {
  const r = git(root, ["ls-tree", "-r", "--name-only", ref]);
  if (r.status !== 0) return [];
  return String(r.stdout).split("\n").filter((f) => {
    if (!f) return false;
    if (f === "index.html" || f === "sw.js" || f === "hw-ll-shell.css") return true;
    return (f.startsWith("games/") || f.startsWith("js/")) && /\.(html|js|css)$/.test(f);
  });
}

function collectUsesFromSource(uses, rel, src) {
  const re = newRefRe();
  let m;
  while ((m = re.exec(src))) {
    const asset = canonicalize(m[1]);
    if (!uses.has(asset)) uses.set(asset, new Map());
    const byVer = uses.get(asset);
    if (!byVer.has(m[2])) byVer.set(m[2], new Set());
    byVer.get(m[2]).add(rel);
  }
}

function collectUsesFromFs(root) {
  const uses = new Map();
  const scan = listScanFromFs(root);
  for (const rel of scan) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    collectUsesFromSource(uses, rel, fs.readFileSync(full, "utf8"));
  }
  return { uses, scan };
}

function collectUsesFromGit(root, ref) {
  const uses = new Map();
  for (const rel of listScanFromGit(root, ref)) {
    const r = git(root, ["show", ref + ":" + rel]);
    if (r.status !== 0) continue;
    collectUsesFromSource(uses, rel, r.stdout);
  }
  return uses;
}

function formatVerFiles(files) {
  const list = [...files];
  return list.slice(0, 4).join(", ") + (list.length > 4 ? ", ..." : "");
}

function reportMixed(bad) {
  for (const [asset, byVer] of bad) {
    console.error("MIXED ?v= for " + asset + ":");
    for (const [v, files] of [...byVer].sort((a, b) => rank(b[0]) - rank(a[0]))) {
      console.error("  ?v=" + v + "  in " + files.size + " file(s): " + formatVerFiles(files));
    }
  }
  console.error("\ncheck-asset-versions: " + bad.length + " asset(s) are referenced with more than one ?v=.\n" +
    "Fix: when you edit a shared file, bump ?v= in EVERY file that loads it. To align them: node tools/check-asset-versions.js --fix");
}

function applyFix(root, scan, uses) {
  const mixedAssets = new Set([...uses].filter(([, byVer]) => byVer.size > 1).map(([asset]) => asset));
  if (!mixedAssets.size) return 0;
  let changed = 0;
  for (const rel of scan) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, "utf8");
    const out = src.replace(newRefRe(), (all, p) => {
      const asset = canonicalize(p);
      const byVer = uses.get(asset);
      if (!byVer || byVer.size < 2) return all;
      const best = [...byVer.keys()].sort((a, b) => rank(b) - rank(a))[0];
      return p + "?v=" + best;
    });
    if (out !== src) {
      fs.writeFileSync(full, out);
      changed++;
    }
  }
  console.log("check-asset-versions: aligned " + mixedAssets.size + " asset(s) to their highest ?v=. Review the diff, then bump to a NEW ?v= if the file's content changed.");
  return changed;
}

function readCurrentAsset(root, asset) {
  const full = path.join(root, asset);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, "utf8");
}

function findStale(root, uses, baseRef) {
  const baseUses = collectUsesFromGit(root, baseRef);
  const stale = [];
  for (const [asset, byVer] of uses) {
    const current = readCurrentAsset(root, asset);
    if (current == null) continue;
    const shown = git(root, ["show", baseRef + ":" + asset]);
    if (shown.status !== 0) continue;
    if (current === shown.stdout) continue;
    const baseByVer = baseUses.get(asset) || new Map();
    const baseTags = new Set(baseByVer.keys());
    if (!baseTags.size) continue;
    const reused = [...byVer].filter(([v]) => baseTags.has(v));
    if (!reused.length) continue;
    stale.push({ asset, reused, baseTags });
  }
  return stale;
}

function reportStale(stale, baseRef) {
  for (const { asset, reused, baseTags } of stale) {
    console.error("STALE ?v= for " + asset + ": contents changed vs " + baseRef +
      ", but these references still use a tag from the old file (" +
      [...baseTags].sort((a, b) => rank(b) - rank(a)).join(", ") + "):");
    for (const [v, files] of reused.sort((a, b) => rank(b[0]) - rank(a[0]))) {
      console.error("  ?v=" + v + "  in " + files.size + " file(s): " + formatVerFiles(files));
    }
  }
  console.error("\ncheck-asset-versions: " + stale.length + " asset(s) changed contents without a new ?v=.\n" +
    "Fix: bump ?v= to a NEW value (one not already used for that file on " + baseRef + ") in EVERY file that loads it.");
}

const { fix, baseArg, rootArg } = parseArgs(process.argv.slice(2));
const root = path.resolve(rootArg || path.join(__dirname, ".."));

let { uses, scan } = collectUsesFromFs(root);
let bad = [...uses].filter(([, byVer]) => byVer.size > 1);
if (fix && bad.length) {
  applyFix(root, scan, uses);
  ({ uses, scan } = collectUsesFromFs(root));
  bad = [...uses].filter(([, byVer]) => byVer.size > 1);
}

let stale = [];
let baseRef = null;
if (isGitWorkTree(root)) {
  const resolved = resolveBase(root, baseArg);
  if (!resolved) {
    const wanted = baseArg || "origin/main (or main)";
    console.error("check-asset-versions: cannot resolve base ref " + wanted + ". Fetch it, or pass --base <ref>.");
    process.exit(2);
  }
  baseRef = resolved.ref;
  stale = findStale(root, uses, baseRef);
} else if (baseArg) {
  console.error("check-asset-versions: --base was set, but " + root + " is not a git work tree.");
  process.exit(2);
} else {
  console.log("check-asset-versions: skipping stale-tag check (not a git work tree).");
}

if (bad.length) reportMixed(bad);
if (stale.length) reportStale(stale, baseRef);
if (bad.length || stale.length) process.exit(1);
console.log("check-asset-versions: ok (" + uses.size + " versioned assets" +
  (baseRef ? "; no stale tags vs " + baseRef : "") + ")");
process.exit(0);
