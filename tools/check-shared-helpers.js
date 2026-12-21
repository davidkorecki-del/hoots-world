#!/usr/bin/env node
/* Stops helpers from being copy-pasted into individual games/*.html files.
   Why: each game used to carry its own copy of hasHootClip() (23 copies, 7 different
   behaviours: some strip ".mp3", some also look at their own window.HOOT_HAVE, some
   neither), so a fix to one never reached the others. hubMuted()/hubQuiet() was the same
   mute check under two names, pasted into 17 games. The one canonical version now
   lives in js/hoot-game-head.js, which every game loads first.
   Rules:
     1. SHARED helpers must not be declared in a game at all.
     2. DEBT helpers are still duplicated; the count of games declaring each may only go
        DOWN. Move a helper into js/hoot-game-head.js, delete the copies, then drop it
        from DEBT and add it to SHARED.
   Usage: node tools/check-shared-helpers.js [repoRoot] */
const fs = require("fs");
const path = require("path");
const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const SHARED = ["hasHootClip", "hubMuted", "hubQuiet"];
const DEBT = { unlockAudioOnce: 24, armIdle: 22, pumpVoice: 20, clearVoice: 19, vNext: 12, clearIdle: 11, resolveClip: 10 };
const dir = path.join(root, "games");
const games = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".html")) : [];
const declaredIn = {};
for (const f of games) {
  const src = fs.readFileSync(path.join(dir, f), "utf8");
  const re = /\bfunction\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
  let m;
  const seen = new Set();
  while ((m = re.exec(src))) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    (declaredIn[m[1]] = declaredIn[m[1]] || []).push(f);
  }
}
const errors = [];
for (const name of SHARED) {
  for (const f of declaredIn[name] || []) {
    errors.push("games/" + f + " declares " + name + "(). It is defined once in js/hoot-game-head.js (window." + name + "). Delete this copy.");
  }
}
for (const [name, max] of Object.entries(DEBT)) {
  const n = (declaredIn[name] || []).length;
  if (n > max) {
    errors.push(name + "() is declared in " + n + " games (allowed " + max + "): a new copy was pasted. Put " + name + " in js/hoot-game-head.js and call it, instead of pasting it into the game.");
  } else if (n < max) {
    console.log("check-shared-helpers: " + name + " is down to " + n + " copies; lower DEBT." + name + " to " + n + " in tools/check-shared-helpers.js.");
  }
}
if (errors.length) {
  console.error(errors.join("\n") + "\n\ncheck-shared-helpers: " + errors.length + " problem(s).");
  process.exit(1);
}
console.log("check-shared-helpers: ok");
