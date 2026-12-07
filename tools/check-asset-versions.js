#!/usr/bin/env node
/* Every reference to the same script/stylesheet must carry the same ?v= cache-buster.
   Why: the app has no build step, so ?v=llprev3eNNN is bumped by hand, in many files.
   When a shared file such as js/hoot-game-head.js is edited and only some of its
   <script> tags are bumped, devices keep serving the OLD copy to the games that
   were not bumped (stale iPad Safari / installed PWA). On main today
   js/hoot-game-head.js is referenced with 7 different ?v= values across the 29 games.
   Usage: node tools/check-asset-versions.js [--fix] [repoRoot]
     --fix  rewrites every reference of an asset to the highest ?v= already used for it. */
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
const fix = args.includes("--fix");
const rootArg = args.find((a) => !a.startsWith("--"));
const root = path.resolve(rootArg || path.join(__dirname, ".."));
const SCAN = ["index.html", "sw.js", "hw-ll-shell.css"];
for (const dir of ["games", "js"]) {
  if (!fs.existsSync(path.join(root, dir))) continue;
  for (const f of fs.readdirSync(path.join(root, dir))) {
    if (/\.(html|js|css)$/.test(f)) SCAN.push(dir + "/" + f);
  }
}
const REF = /((?:\.\.\/)?(?:js\/)?[A-Za-z0-9_.\-]+\.(?:js|css))\?v=([A-Za-z0-9._\-]+)/g;
const rank = (v) => { const m = /(\d+)$/.exec(v); return m ? parseInt(m[1], 10) : -1; };
const norm = (p) => p.replace(/^\.\.\//, "").replace(/^(?!js\/)/, "js/");
const uses = new Map(); /* asset -> Map(version -> Set(files)) */
for (const rel of SCAN) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  const src = fs.readFileSync(full, "utf8");
  let m;
  while ((m = REF.exec(src))) {
    let asset = norm(m[1]);
    if (asset === "js/hw-ll-shell.css" || asset === "js/sw.js") asset = asset.replace("js/", "");
    if (!uses.has(asset)) uses.set(asset, new Map());
    const byVer = uses.get(asset);
    if (!byVer.has(m[2])) byVer.set(m[2], new Set());
    byVer.get(m[2]).add(rel);
  }
}
const bad = [...uses].filter(([, byVer]) => byVer.size > 1);
if (!bad.length) { console.log("check-asset-versions: ok (" + uses.size + " versioned assets)"); process.exit(0); }
if (fix) {
  for (const rel of SCAN) {
    const full = path.join(root, rel);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, "utf8");
    const out = src.replace(REF, (all, p, v) => {
      let asset = norm(p);
      if (asset === "js/hw-ll-shell.css" || asset === "js/sw.js") asset = asset.replace("js/", "");
      const byVer = uses.get(asset);
      if (byVer.size < 2) return all;
      const best = [...byVer.keys()].sort((a, b) => rank(b) - rank(a))[0];
      return p + "?v=" + best;
    });
    if (out !== src) fs.writeFileSync(full, out);
  }
  console.log("check-asset-versions: aligned " + bad.length + " asset(s) to their highest ?v=. Review the diff, then bump to a NEW ?v= if the file's content changed.");
  process.exit(0);
}
for (const [asset, byVer] of bad) {
  console.error("MIXED ?v= for " + asset + ":");
  for (const [v, files] of [...byVer].sort((a, b) => rank(b[0]) - rank(a[0]))) {
    console.error("  ?v=" + v + "  in " + files.size + " file(s): " + [...files].slice(0, 4).join(", ") + (files.size > 4 ? ", ..." : ""));
  }
}
console.error("\ncheck-asset-versions: " + bad.length + " asset(s) are referenced with more than one ?v=.\n" +
  "Fix: when you edit a shared file, bump ?v= in EVERY file that loads it. To align them: node tools/check-asset-versions.js --fix");
process.exit(1);
