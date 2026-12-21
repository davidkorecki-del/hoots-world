#!/usr/bin/env node
/* Runs every repo check in one command, so none of them is forgotten.
   Why: tools/check-asset-versions.js, tools/check-shared-helpers.js and
   tests/family-sync-proof.js existed but nothing ran them, so a regression
   only showed up if someone remembered to run each one by hand.
   Add new checks to CHECKS below.
   Usage: node tools/run-checks.js   (exit 0 = all passed, 1 = at least one failed) */
const { spawnSync } = require("child_process");
const path = require("path");
const root = path.join(__dirname, "..");
const CHECKS = [
  "tools/check-asset-versions.js",
  "tools/check-shared-helpers.js",
  "tests/family-sync-proof.js",
];
const failed = [];
for (const check of CHECKS) {
  console.log("\n=== " + check);
  const r = spawnSync(process.execPath, [path.join(root, check)], { cwd: root, stdio: "inherit" });
  if (r.error || r.status !== 0) failed.push(check);
}
if (failed.length) {
  console.error("\nrun-checks: " + failed.length + " of " + CHECKS.length + " failed: " + failed.join(", "));
  process.exit(1);
}
console.log("\nrun-checks: all " + CHECKS.length + " checks passed");
