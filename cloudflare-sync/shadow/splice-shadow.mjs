// Splice the shadow-copy adapter into a copy of the app's index.html.
// Usage: node splice-shadow.mjs <input index.html> <output index.html>
// - Inserts shadow-adapter.js + shadow-wiring.js verbatim into the Family
//   Sync IIFE, immediately before the "card UI" section (by then pullRow,
//   bucketList, idbAll, photoMeta, tombSet, mergeFromCloud, flatten, canon,
//   stateHash, localHash are all defined in scope).
// - Verifies: anchor occurs exactly once; removing the inserted block from
//   the output reproduces the input byte-for-byte (Supabase code untouched);
//   the spliced sync script still parses.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";

const [inp, outp] = process.argv.slice(2);
if (!inp || !outp) { console.error("usage: node splice-shadow.mjs <in> <out>"); process.exit(2); }
const html = readFileSync(inp, "utf8");
const adapter = readFileSync(new URL("./shadow-adapter.js", import.meta.url), "utf8");
const wiring = readFileSync(new URL("./shadow-wiring.js", import.meta.url), "utf8");

const ANCHOR = "        /* ---------- card UI ---------- */";
const occurrences = html.split(ANCHOR).length - 1;
if (occurrences !== 1) { console.error(`anchor found ${occurrences} times, need exactly 1`); process.exit(1); }
if (html.includes("makeShadowSync") || html.includes("sync-shadow-status")) {
  console.error("input already contains the shadow adapter — refusing to double-splice");
  process.exit(1);
}

const block =
  "        /* ===== SHADOW ADAPTER BEGIN (Option B, branch-only; spliced by splice-shadow.mjs) ===== */\n" +
  adapter.replace(/\n$/, "").split("\n").map(l => l ? "        " + l : l).join("\n") + "\n" +
  wiring.replace(/\n$/, "") + "\n" +
  "        /* ===== SHADOW ADAPTER END ===== */\n";

const out = html.replace(ANCHOR, block + ANCHOR);
if (out.replace(block, "") !== html) { console.error("round-trip check FAILED: output minus block != input"); process.exit(1); }

// Parse-check the whole Family Sync inline script from the spliced file.
const start = out.indexOf("hootworld.familycode.v1");
const scriptStart = out.lastIndexOf("<script>", start);
const scriptEnd = out.indexOf("</script>", start);
const script = out.slice(scriptStart + "<script>".length, scriptEnd);
new vm.Script(script); // throws on syntax error
writeFileSync(outp, out);
console.log(JSON.stringify({
  ok: true,
  inputBytes: Buffer.byteLength(html),
  outputBytes: Buffer.byteLength(out),
  insertedBytes: Buffer.byteLength(block),
  roundTrip: "output minus inserted block == input, byte-for-byte",
  syncScriptParses: true,
}));
