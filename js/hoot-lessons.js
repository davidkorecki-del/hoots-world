/* Hoot lessons engine (3e22)
   Data-driven lessons for the little ones. Every lesson is a list of items
   plus recorded clips — no speech synthesis, ever. One loop for all of them:
     1. Hoot shows each item and says its name (tap any item to hear it again)
     2. "Your turn" rounds: Hoot asks for one item among 3; positions shuffle
        every round so position can't be memorised; wrong taps get a hint
        and the same question again; right taps get praise and the next
        round starts by itself
     3. Recap + sticker, then Play again / Next lesson
   Results are saved per child (first-try right / wrong taps / when), which
   the mastery + review layer (3e24) builds on.
   Public API: window.HootLessons = { paths, lessons, byTitle, renderPath,
   play, stop, isDone, results }. */
(function () {
  "use strict";

  var VOICE = "assets/voice/";
  var STORE_KEY = "hootworld.hl.v1";

  /* ---------- item vocab (what each picture is + the clip that names it) ---------- */
  var LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");
  var LETTER_PIC = { a: ["🍎", "apple"], b: ["🎈", "balloon"], c: ["🐱", "cat"], d: ["🐶", "dog"], e: ["🥚", "egg"], f: ["🐟", "fish"], g: ["🐐", "goat"], h: ["🎩", "hat"], i: ["🧊", "igloo"], j: ["🧃", "juice"], k: ["🪁", "kite"], l: ["🦁", "lion"], m: ["🐵", "monkey"], n: ["🪺", "nest"], o: ["🐙", "octopus"], p: ["🐧", "penguin"], q: ["👑", "queen"], r: ["🌈", "rainbow"], s: ["☀️", "sun"], t: ["🐢", "turtle"], u: ["☂️", "umbrella"], v: ["🎻", "violin"], w: ["🐋", "whale"], x: ["🦊", "fox"], y: ["🪀", "yo-yo"], z: ["🦓", "zebra"] };
  var LETTER_SOUND = { a: "ah", b: "buh", c: "kuh", d: "duh", e: "eh", f: "fff", g: "guh", h: "huh", i: "ih", j: "juh", k: "kuh", l: "lll", m: "mmm", n: "nnn", o: "ah", p: "puh", q: "kwuh", r: "rrr", s: "sss", t: "tuh", u: "uh", v: "vvv", w: "wuh", x: "ks", y: "yuh", z: "zzz" };
  /* Clips whose current recording says the letter sound. Wrong or unrecorded sounds stay off. */
  var SOUND_OK = { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1, h: 1, i: 1, j: 1, k: 1, l: 1, m: 1, n: 1, o: 1, p: 1, q: 1, r: 1, s: 1, t: 1, u: 1, v: 1, w: 1, x: 1, y: 1, z: 1 }; /* Muse 2026-12-23 re-recorded a,e,i,l,o,q,u,v,x,z */
  var SAFE_NAME = { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1, h: 1, i: 1, j: 1, k: 1, l: 1, m: 1, n: 1, o: 1, p: 1, q: 1, r: 1, s: 1, t: 1, u: 1, v: 1, w: 1, x: 1, y: 1, z: 1 };
  function letterTeachText(key) {
    var pic = LETTER_PIC[key] || ["", ""];
    var sound = LETTER_SOUND[key] || "its sound";
    return "This is " + key.toUpperCase() + ". " + key.toUpperCase() + " says " + sound + ", like " + pic[1] + " " + pic[0] + ".";
  }
  var LETTER_COLORS = ["#C2410C", "#1D4ED8", "#1B7A34", "#6D28D9", "#B4231C", "#0E7490", "#BE185D"]; /* all >= 4.5:1 on white */
  var COLORS = {
    red: "#E03131", yellow: "#FFD43B", blue: "#1C7ED6", green: "#2F9E44", orange: "#FD7E14",
    purple: "#7048E8", pink: "#F783AC", brown: "#8B5A2B", black: "#1A1A1A", white: "#FFFFFF"
  };
  var SHAPES = ["circle", "square", "triangle", "star", "heart", "rectangle", "oval", "diamond"];
  var BODY = { eyes: "👀", ears: "👂", nose: "👃", mouth: "👄", hands: "🙌", feet: "🦶" };
  var PRAISE_BASE = ["hoot-great-job", "hoot-amazing", "hoot-star", "hoot-great-thinking"];
  var PRAISE_EXTRA = ["hoot-yay-2", "hoot-nice-2", "hoot-got-it", "hoot-super"];
  var NUDGE_BASE = ["hoot-try-again", "hoot-look-closely", "hoot-keep-going"];
  var NUDGE_EXTRA = ["hoot-almost", "hoot-close"];
  var WIN_EXTRA = ["hoot-win-yay", "hoot-win-star", "hoot-yay-2", "hoot-super"];
  function liveDeck(base, extra) {
    var H = window.HOOT_HAVE || {};
    return base.concat((extra || []).filter(function (k) { return !!H[k]; }));
  }
  var PRAISE = PRAISE_BASE;
  var NUDGE = NUDGE_BASE;

  var POS_SVG = function (k) {
    var box = '<rect x="18" y="52" width="64" height="38" rx="4" fill="#C2410C" stroke="#17263b" stroke-width="4"/>';
    var ball = { in: '<path d="M16 44 V88 H84 V44" fill="#FDE2CF" stroke="#17263b" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="70" r="14" fill="#1D4ED8" stroke="#17263b" stroke-width="3"/><path d="M16 88 H84" stroke="#C2410C" stroke-width="6"/><path d="M16 44 V88 M84 44 V88" stroke="#C2410C" stroke-width="5"/>',
      on: '<circle cx="50" cy="38" r="13" fill="#1D4ED8" stroke="#17263b" stroke-width="3"/>' + box,
      under: '<rect x="18" y="26" width="64" height="38" rx="4" fill="#C2410C" stroke="#17263b" stroke-width="4"/><path d="M24 64 V80 M76 64 V80" stroke="#17263b" stroke-width="5"/><circle cx="50" cy="80" r="11" fill="#1D4ED8" stroke="#17263b" stroke-width="3"/>' }[k];
    return '<svg viewBox="0 0 100 100" aria-hidden="true">' + ball + "</svg>";
  };
  var PIC = {
    home: { emo: "🏠", name: "Home", clip: "call-home", teach: "teach-home", text: "This is a HOME — where a family lives." },
    town: { emo: "🏘️", name: "Town", clip: "call-town", teach: "teach-town", text: "This is a TOWN — houses, shops and a library." },
    map: { emo: "🗺️", name: "Map", clip: "call-map", teach: "teach-map", text: "This is a MAP — it shows where things are." },
    flag: { emo: "🇺🇸", name: "Flag", clip: "call-flag", teach: "teach-flag", text: "This is the flag of the United States — stars and stripes!" },
    ct: { emo: "🌳", name: "Connecticut", clip: "teach-connecticut", teach: "teach-connecticut", text: "We live in CONNECTICUT! Connecticut is our state." },
    firefighter: { emo: "🧑‍🚒", name: "Firefighter", clip: "call-firefighter", teach: "teach-firefighter", text: "A FIREFIGHTER helps put out fires." },
    doctor: { emo: "🧑‍⚕️", name: "Doctor", clip: "call-doctor", teach: "teach-doctor", text: "A DOCTOR helps us when we are sick." },
    teacher: { emo: "🧑‍🏫", name: "Teacher", clip: "call-teacher", teach: "teach-teacher", text: "A TEACHER helps us learn." },
    police: { emo: "👮", name: "Police officer", clip: "call-police-officer", teach: "teach-police-officer", text: "A POLICE OFFICER helps keep us safe." },
    turns: { emo: "🔁", name: "Take turns", clip: "teach-take-turns", teach: "teach-take-turns", text: "We TAKE TURNS. That's a good rule!" },
    kind: { emo: "🤲", name: "Kind hands", clip: "teach-kind-hands", teach: "teach-kind-hands", text: "We use KIND HANDS. That's a good rule too!" },
    cow: { emo: "🐮", name: "Cow", clip: "ask-who-says-moo", teach: "word-cow", sound: "sound-moo", text: "This is a COW. The cow says moo!" },
    duck: { emo: "🦆", name: "Duck", clip: "ask-who-says-quack", teach: "word-duck", sound: "sound-quack", text: "This is a DUCK. The duck says quack!" },
    dog: { emo: "🐶", name: "Dog", clip: "ask-who-says-woof", teach: "word-dog", sound: "sound-woof", text: "This is a DOG. The dog says woof!" },
    big: { emo: "🐘", name: "Big", clip: "ask-which-big", teach: "teach-big", text: "This one is BIG — the elephant!" },
    small: { emo: "🐭", name: "Small", clip: "ask-which-small", teach: "teach-small", text: "This one is SMALL — the mouse!" },
    in: { svg: "in", name: "In", clip: "call-in", text: "The ball is IN the box." },
    on: { svg: "on", name: "On", clip: "call-on", text: "The ball is ON the box." },
    under: { svg: "under", name: "Under", clip: "call-under", text: "The ball is UNDER the box." }
  };
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  /* 3e37: the call-letter / call-color / call-shape / call-number clips are
     Hoot's QUESTIONS ("Find the letter A"), not names. They are only played
     to ask. To name something (teaching, praise, a wrong tap) Hoot uses a
     name clip when one exists (name-<kind>-<key>, listed in HOOT_NAMES), the
     letter's sound clip for letters, or nothing. */
  var HOOT_NAMES = window.HOOT_NAMES = window.HOOT_NAMES || {};
  /* 3e44: voice request 6 (Muse). Games inside the player look clips up here
     (window.parent.HOOT_HAVE) and only play a clip that is listed. */
  var HOOT_HAVE = window.HOOT_HAVE = window.HOOT_HAVE || {};
  /* 3e52: voice request 7 (32 lines), checked by speech recognition and levelled */
  ["ask-hear-with", "ask-how-many", "ask-how-many-altogether", "ask-how-many-animals", "ask-how-many-ducklings", "ask-how-many-stars", "ask-see-with", "ask-smell-with", "ask-stop-at-line", "ask-what-comes-after", "ask-what-shape-hiding", "ask-which-pile", "ask-who-lives-in", "ask-whos-in-hat", "band-watch-listen", "name-color-sky-blue", "say-your-turn", "word-and", "word-bells", "word-circles", "word-diamonds", "word-drum", "word-hearts", "word-make", "word-ovals", "word-plus", "word-rectangles", "word-shaker", "word-squares", "word-stars", "word-triangles", "word-xylophone"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* wave-2 (Muse): auto-flow + name clips recorded 2026-11-21, files on main in 89f9611/ccb7746 */
  ["hoot-tap-big-btn", "hoot-next-one", "hoot-clean-page", "hoot-turn-page", "hoot-try-this-one", "name-different", "name-doctor", "name-firefighter", "name-flag", "name-home", "name-in", "name-less", "name-map", "name-more", "name-on", "name-police-officer", "name-same", "name-teacher", "name-town", "name-under"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["fish-teach-a", "fish-teach-b", "fish-teach-c", "fish-teach-d", "fish-teach-e", "ask-which-small", "ask-which-big", "teach-big", "teach-small"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* wave-5c (Muse): praise/try-again/win/idle variants recorded + STT-gated 2026-11-21 for Gemini's rotation sets */
  ["hoot-yay-2", "hoot-nice-2", "hoot-got-it", "hoot-super", "hoot-almost", "hoot-close", "hoot-win-yay", "hoot-win-star", "hoot-idle-tap", "hoot-ready-go"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["word-snowman", "word-thunder", "word-snow", "word-wind", "word-sunshine", "hoot-weather-intro", "hoot-weather-idle", "hoot-weather-praise", "hoot-weather-wrong", "hoot-fireworks-intro", "hoot-fireworks-idle", "hoot-fireworks-praise", "hoot-fireworks-wrong", "hoot-rescue-intro", "hoot-rescue-idle", "hoot-rescue-praise", "hoot-rescue-wrong"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-disp-fire", "hoot-disp-doctor", "hoot-disp-police", "hoot-disp-bus", "hoot-fire-spray", "hoot-fire-refill", "hoot-fire-ladder", "hoot-fire-slide", "hoot-doc-ice", "hoot-doc-heart", "hoot-doc-xray", "hoot-doc-bandaid", "hoot-doc-medicine", "hoot-pol-stop", "hoot-pol-walk", "hoot-bus-brake", "hoot-bus-go", "hoot-bus-school"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-r3d-tap-stars", "hoot-r3d-press-launch", "hoot-r3d-blastoff", "hoot-r3d-landed"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-r3d-build-rocket", "hoot-r3d-how-many-counted", "hoot-r3d-moon-mission", "hoot-r3d-saturn-mission", "hoot-r3d-candy-mission", "hoot-r3d-volcano-mission", "hoot-r3d-mission-done", "hoot-r3d-galaxy-win"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-twk-welcome", "hoot-twk-shake-jar", "hoot-twk-constellation", "hoot-twk-heart", "hoot-twk-crown", "hoot-twk-butterfly", "hoot-twk-rocket", "std-m7-rationals-learn1", "std-m7-rationals-learn2", "std-m7-rationals-vocab", "std-m7-prism-volume-learn1", "std-m7-prism-volume-learn2", "std-m7-prism-volume-vocab", "std-m7-compound-prob-learn1", "std-m7-compound-prob-learn2", "std-m7-compound-prob-vocab", "std-m7-data-stats-learn1", "std-m7-data-stats-learn2", "std-m7-data-stats-vocab", "std-e7-cer-coach-learn1", "std-e7-cer-coach-learn2", "std-e7-cer-coach-vocab", "hoot-feed-apple-1", "hoot-feed-apple-2", "hoot-feed-apple-3", "hoot-feed-strawberry-1", "hoot-feed-strawberry-2", "hoot-feed-strawberry-3", "hoot-feed-watermelon-1", "hoot-feed-watermelon-2", "hoot-feed-watermelon-3", "hoot-feed-banana-1", "hoot-feed-banana-2", "hoot-feed-banana-3", "hoot-feed-cheese-1", "hoot-feed-cheese-2", "hoot-feed-cheese-3", "hoot-feed-corn-1", "hoot-feed-corn-2", "hoot-feed-corn-3", "hoot-feed-orange-1", "hoot-feed-orange-2", "hoot-feed-orange-3", "hoot-feed-carrot-1", "hoot-feed-carrot-2", "hoot-feed-carrot-3", "hoot-feed-pear-1", "hoot-feed-pear-2", "hoot-feed-pear-3", "hoot-feed-broccoli-1", "hoot-feed-broccoli-2", "hoot-feed-broccoli-3", "hoot-feed-grapes-1", "hoot-feed-grapes-2", "hoot-feed-grapes-3", "hoot-feed-egg-1", "hoot-feed-egg-2", "hoot-feed-egg-3", "hoot-feed-bite-1", "hoot-feed-bite-2", "hoot-feed-bite-3", "hoot-feed-color-red", "hoot-feed-color-yellow", "hoot-feed-color-orange", "hoot-feed-color-green", "hoot-feed-color-purple", "hoot-feed-blend-start", "hoot-feed-blend-go", "hoot-feed-smoothie-ready", "hoot-feed-smoothie-yum"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-piz-welcome", "hoot-piz-toss", "hoot-piz-sauce", "hoot-piz-cheese", "hoot-piz-toppings", "hoot-piz-bake", "hoot-piz-baking", "hoot-piz-slice", "hoot-piz-serve", "hoot-piz-yummy", "hoot-piz-next-order", "hoot-piz-master-chef"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-fish-find-a","hoot-fish-find-b","hoot-fish-find-c","hoot-fish-find-d","hoot-fish-find-e","hoot-fish-find-f","hoot-fish-find-g","hoot-fish-find-h","hoot-fish-find-i","hoot-fish-find-j","hoot-fish-find-k","hoot-fish-find-l","hoot-fish-find-m","hoot-fish-find-n","hoot-fish-find-o","hoot-fish-find-p","hoot-fish-find-q","hoot-fish-find-r","hoot-fish-find-s","hoot-fish-find-t","hoot-fish-find-u","hoot-fish-find-v","hoot-fish-find-w","hoot-fish-find-x","hoot-fish-find-y","hoot-fish-find-z"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-fish-says-a","hoot-fish-says-b","hoot-fish-says-c","hoot-fish-says-d","hoot-fish-says-e","hoot-fish-says-f","hoot-fish-says-g","hoot-fish-says-h","hoot-fish-says-i","hoot-fish-says-j","hoot-fish-says-k","hoot-fish-says-l","hoot-fish-says-m","hoot-fish-says-n","hoot-fish-says-o","hoot-fish-says-p","hoot-fish-says-q","hoot-fish-says-r","hoot-fish-says-s","hoot-fish-says-t","hoot-fish-says-u","hoot-fish-says-v","hoot-fish-says-w","hoot-fish-says-x","hoot-fish-says-y","hoot-fish-says-z"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-wea-welcome", "hoot-wea-sunny", "hoot-wea-rain", "hoot-wea-snow", "hoot-wea-rainbow", "hoot-wea-cheer", "hoot-wea-finale"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["ask-can-you-find", "ask-who-says-baa", "ask-who-says-meow", "ask-who-says-oink", "ask-who-says-ribbit", "feed-hungry-for", "food-apple", "food-apple-one", "food-banana", "food-banana-one", "food-broccoli", "food-broccoli-one", "food-carrot", "food-carrot-one", "food-cheese", "food-cheese-one", "food-corn", "food-corn-one", "food-egg", "food-egg-one", "food-grapes", "food-grapes-one", "food-orange", "food-orange-one", "food-pear", "food-pear-one", "food-strawberry", "food-strawberry-one", "food-watermelon", "food-watermelon-one", "homes-where-ant", "homes-where-bear", "homes-where-bee", "homes-where-bird", "homes-where-fish", "homes-where-fox", "homes-where-frog", "homes-where-penguin", "homes-where-rabbit", "homes-where-spider", "homes-where-squirrel", "homes-where-turtle", "name-letter-a", "name-letter-b", "name-letter-c", "name-letter-d", "name-letter-e", "name-letter-f", "name-letter-g", "name-letter-h", "name-letter-i", "name-letter-j", "name-letter-k", "name-letter-l", "name-letter-m", "name-letter-n", "name-letter-o", "name-letter-p", "name-letter-q", "name-letter-r", "name-letter-s", "name-letter-t", "name-letter-u", "name-letter-v", "name-letter-w", "name-letter-x", "name-letter-y", "name-letter-z", "peek-where-bear", "peek-where-bunny", "peek-where-fox", "peek-where-frog", "peek-where-hedgehog", "peek-where-squirrel", "sound-baa", "sound-meow", "sound-moo", "sound-oink", "sound-quack", "sound-ribbit", "sound-woof", "teach-eyes", "word-ant", "word-ball", "word-balloon", "word-bear", "word-bee", "word-bird", "word-bunny", "word-butterflies", "word-butterfly", "word-cat", "word-chef-outfit", "word-cow", "word-crown", "word-dino-costume", "word-dino-feet", "word-dog", "word-duck", "word-duckling", "word-fish", "word-flower", "word-flower-lei", "word-fox", "word-frog", "word-glasses", "word-gold-medal", "word-hat", "word-hedgehog", "word-home-anthill", "word-home-beehive", "word-home-burrow", "word-home-cave", "word-home-den", "word-home-icy-shore", "word-home-lily-pad", "word-home-nest", "word-home-pond", "word-home-shell", "word-home-tree-hollow", "word-home-web", "word-kite", "word-kitten", "word-lion", "word-moon", "word-outfit", "word-party-hat", "word-penguin", "word-pig", "word-pirate-hat", "word-present", "word-pumpkin", "word-rabbit", "word-rainbow-top", "word-red-boots", "word-rosy-cheeks", "word-sheep", "word-shoes", "word-sneakers", "word-sparkle-shoes", "word-spider", "word-squirrel", "word-star", "word-star-glasses", "word-star-wand", "word-sun-hat", "word-sunglasses", "word-super-mask", "word-super-suit", "word-teddy-bear", "word-treasure", "word-turtle", "ask-who-says-woof", "ask-who-says-moo", "ask-who-says-quack"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-home-bear", "hoot-home-frog", "hoot-home-bee", "hoot-home-bird", "hoot-home-rabbit", "hoot-home-fish", "hoot-home-penguin", "hoot-home-squirrel", "hoot-home-fox", "hoot-home-turtle", "hoot-home-spider", "hoot-home-ant", "hoot-home-knock-prompt", "hoot-home-explore"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["hoot-peek-bear", "hoot-peek-bunny", "hoot-peek-fox", "hoot-peek-frog", "hoot-peek-hedgehog", "hoot-peek-squirrel", "hoot-peek-night", "hoot-peek-surprise", "hoot-peek-empty", "hoot-peek-win"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* dino-dig (Muse): Dino Dig Museum clips recorded + STT-gated 2026-11-26 for Gemini spec issue #1 comment 7183754590 */
  ["hoot-dino-dig", "hoot-dino-skull", "hoot-dino-ribs", "hoot-dino-legs", "hoot-dino-tail", "hoot-dino-build", "hoot-dino-trex", "hoot-dino-brachio", "hoot-dino-tricera", "hoot-dino-stego", "hoot-dino-feed", "hoot-dino-museum"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  ["word-whale", "word-octopus", "word-starfish", "hoot-ice-cone", "hoot-ice-scoop", "hoot-ice-strawberry", "hoot-ice-vanilla", "hoot-ice-chocolate", "hoot-ice-rainbow", "hoot-ice-toppings", "hoot-ice-sprinkles", "hoot-ice-syrup", "hoot-ice-whip", "hoot-ice-cherry", "hoot-ice-serve", "hoot-ice-yummy", "hoot-ice-next"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* all-games-gold-pack (Muse): 65 Hoot Sample A clips across 19 games (1503af3 + 02ee032, Issue #1 comment 7199239607) */
  ["hoot-trn-welcome", "hoot-trn-build", "hoot-trn-loop", "hoot-trn-drive", "hoot-trn-cab", "hoot-trn-whistle", "hoot-trn-win", "hoot-doc-beat", "hoot-bus-pick", "hoot-real-win", "hoot-feed-welcome", "hoot-feed-idle", "hoot-fish-reel", "hoot-fish-free", "hoot-fish-win", "hoot-pia-start", "hoot-pia-song", "hoot-pia-inst", "hoot-pia-win", "hoot-bnd-start", "hoot-bnd-jam", "hoot-bnd-groove", "hoot-bnd-win", "hoot-dnc-start", "hoot-dnc-follow", "hoot-dnc-freeze", "hoot-dnc-win", "hoot-pnt-start", "hoot-pnt-colour", "hoot-pnt-trace", "hoot-pnt-save", "hoot-bal-welcome", "hoot-bal-rainbow", "hoot-bal-win", "hoot-bub-welcome", "hoot-bub-pearl", "hoot-bub-win", "hoot-shp-intro", "hoot-shp-finale", "hoot-shp-win", "hoot-spl-storm", "hoot-spl-wind", "hoot-spl-win", "hoot-ani-intro", "hoot-ani-idle", "hoot-ani-win", "hoot-frd-intro", "hoot-frd-bunny", "hoot-frd-idle", "hoot-peek-intro", "hoot-peek-idle", "hoot-fnd-intro", "hoot-fnd-idle", "hoot-fnd-win", "hoot-drs-welcome", "hoot-drs-idle", "hoot-drs-parade", "hoot-drs-shuffle", "hoot-mag-welcome", "hoot-mag-tap-hat", "hoot-mag-idle", "hoot-mag-win", "hoot-mem-welcome", "hoot-mem-idle", "hoot-mem-win"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* v159-megapack (Muse): 39 Hoot Sample A clips for Construction Yard, Car Wash, Safari & Treehouse (3070ce7, Issue #1 comment 7203348052) */
  ["hoot-con-welcome", "hoot-con-dig", "hoot-con-scoop", "hoot-con-dump", "hoot-con-roll", "hoot-con-smooth", "hoot-con-crane", "hoot-con-snap", "hoot-con-honk", "hoot-con-win", "hoot-cw-welcome", "hoot-cw-sponge", "hoot-cw-rinse", "hoot-cw-dry", "hoot-cw-firetruck", "hoot-cw-bus", "hoot-cw-icecream", "hoot-cw-tractor", "hoot-cw-honk", "hoot-cw-win", "hoot-saf-welcome", "hoot-saf-look", "hoot-saf-lion", "hoot-saf-elephant", "hoot-saf-giraffe", "hoot-saf-zebra", "hoot-saf-monkey", "hoot-saf-hippo", "hoot-saf-idle", "hoot-saf-win", "hoot-th-welcome", "hoot-th-bath", "hoot-th-bed", "hoot-th-snack", "hoot-th-doorbell", "hoot-th-yard", "hoot-th-slide", "hoot-th-garden", "hoot-th-idle"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* Muse Studio Voice Pack 2026-12-23: Hoot's Kitchen + Splash lines */
  ["hoot-kitchen-welcome", "hoot-kitchen-pizza-welcome", "hoot-kitchen-ice-welcome", "hoot-spl-tap-lever", "hoot-spl-cue-storm", "hoot-spl-cue-snow", "hoot-spl-cue-wind", "hoot-spl-cue-sun"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* Muse Studio Voice Pack 2026-12-23: 135 Profile C Lily lines (pc-*), registered so the pc-* gates play them */
  ["pc-check", "pc-greet", "pc-hw-discount-first", "pc-hw-discount-sale", "pc-hw-discount-total", "pc-hw-hint-back", "pc-hw-hint-first", "pc-hw-hint-read", "pc-hw-intro", "pc-hw-limit", "pc-hw-line-01", "pc-hw-line-02", "pc-hw-line-03", "pc-hw-line-04", "pc-hw-line-05", "pc-hw-line-06", "pc-hw-line-07", "pc-hw-line-08", "pc-hw-line-09", "pc-hw-line-10", "pc-hw-line-11", "pc-hw-line-12", "pc-hw-line-13", "pc-hw-line-14", "pc-hw-line-15", "pc-hw-line-16", "pc-hw-line-17", "pc-hw-line-18", "pc-hw-line-19", "pc-hw-line-20", "pc-hw-line-21", "pc-hw-line-22", "pc-hw-line-23", "pc-hw-line-24", "pc-hw-line-25", "pc-hw-line-26", "pc-hw-line-30", "pc-hw-line-31", "pc-hw-line-37", "pc-hw-line-38", "pc-hw-line-39", "pc-hw-line-40", "pc-hw-line-41", "pc-hw-line-42", "pc-hw-line-43", "pc-hw-line-44", "pc-hw-line-45", "pc-hw-line-46", "pc-hw-line-47", "pc-hw-line-48", "pc-hw-line-49", "pc-hw-line-50", "pc-hw-line-51", "pc-hw-line-52", "pc-hw-line-53", "pc-hw-line-54", "pc-hw-line-55", "pc-hw-line-56", "pc-hw-line-57", "pc-hw-line-58", "pc-hw-line-59", "pc-hw-line-60", "pc-hw-line-61", "pc-hw-line-62", "pc-hw-line-63", "pc-hw-line-69", "pc-hw-line-70", "pc-hw-line-71", "pc-hw-line-72", "pc-hw-line-73", "pc-hw-line-74", "pc-hw-line-75", "pc-hw-miles-first", "pc-hw-no-average", "pc-hw-solved", "pc-hw-topic", "pc-hw-trip-hours", "pc-hw-trip-miles", "pc-hw-trip-rate", "pc-hw-unit-hours", "pc-review-empty", "pc-review-hard", "pc-struggle", "pc-teach-e7-central-idea", "pc-teach-e7-cer-coach", "pc-teach-e7-claims", "pc-teach-e7-clauses", "pc-teach-e7-commas", "pc-teach-e7-connotation", "pc-teach-e7-context", "pc-teach-e7-evidence", "pc-teach-e7-figurative", "pc-teach-e7-modifiers", "pc-teach-e7-pov", "pc-teach-e7-roots", "pc-teach-e7-sentence-types", "pc-teach-m7-angles", "pc-teach-m7-circles", "pc-teach-m7-compound-prob", "pc-teach-m7-data-stats", "pc-teach-m7-distribute", "pc-teach-m7-inequality", "pc-teach-m7-int-add", "pc-teach-m7-int-mul", "pc-teach-m7-like-terms", "pc-teach-m7-percent-change", "pc-teach-m7-percent-of", "pc-teach-m7-prism-volume", "pc-teach-m7-probability", "pc-teach-m7-proportional", "pc-teach-m7-rationals", "pc-teach-m7-scale", "pc-teach-m7-tax-tip-discount", "pc-teach-m7-two-step", "pc-teach-m7-unit-rate", "pc-teach-s7-body", "pc-teach-s7-cells", "pc-teach-s7-earth", "pc-teach-s7-ecosystems", "pc-teach-s7-energy", "pc-teach-s7-experiments", "pc-teach-s7-forces", "pc-teach-s7-heredity", "pc-teach-s7-matter", "pc-teach-s7-photo", "pc-teach-s7-space", "pc-teach-s7-weather", "pc-teach-ss7-civil-war", "pc-teach-ss7-colonies", "pc-teach-ss7-constitution", "pc-teach-ss7-expansion", "pc-teach-ss7-government", "pc-teach-ss7-native", "pc-teach-ss7-rev-war", "pc-teach-ss7-road-rev"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* Muse Studio Voice Pack 2026-12-23: Profiles A/B new lines + F-Z teaching clips */
  ["celebrate-you-did-it", "play-opens-later", "teach-watch-listen", "toddler-look-listen", "toddler-animal-intro", "toddler-color-intro", "toddler-size-intro", "toddler-same-intro", "fish-teach-f", "fish-teach-g", "fish-teach-h", "fish-teach-i", "fish-teach-j", "fish-teach-k", "fish-teach-l", "fish-teach-m", "fish-teach-n", "fish-teach-o", "fish-teach-p", "fish-teach-q", "fish-teach-r", "fish-teach-s", "fish-teach-t", "fish-teach-u", "fish-teach-v", "fish-teach-w", "fish-teach-x", "fish-teach-y", "fish-teach-z"].forEach(function (k) { HOOT_HAVE[k] = 1; });
  /* 3e41: the names, cut from Hoot's own "Find the color blue" recordings
     (assets/voice/name-*.mp3). Each cut was checked by speech recognition to
     say only the name, and levelled to match Hoot's other lines. */
  ["black", "blue", "brown", "green", "orange", "pink", "purple", "red", "white", "yellow"].forEach(function (k) { HOOT_NAMES["color-" + k] = 1; });
  ["circle", "diamond", "heart", "oval", "rectangle", "square", "star", "triangle"].forEach(function (k) { HOOT_NAMES["shape-" + k] = 1; });
  for (var nn = 1; nn <= 10; nn++) HOOT_NAMES["number-" + nn] = 1;
  "abcdefghijklmnopqrstuvwxyz".split("").forEach(function (c) { HOOT_NAMES["letter-" + c] = 1; }); /* 3e44: letter names recorded (request 6) */
  function nameClip(it) {
    if (!it) return null;
    var k = (it.kind === "dots" || it.kind === "grp" ? "number" : it.kind) + "-" + it.key;
    return HOOT_NAMES[k] ? "name-" + k : null;
  }
  window.__hootNameClip = function (kind, key) { var k = kind + "-" + key; return HOOT_NAMES[k] ? "name-" + k : null; };
  function isAskClip(c) { return /^call-(letter|color|shape|number)-/.test(String(c || "")); }
  function sayName(it) { /* how Hoot NAMES an item; never a question clip */
    var n = nameClip(it); if (n) return [n];
    if (it.kind === "letter") return SAFE_NAME[it.key] ? ["name-letter-" + it.key] : [];
    return it.clip && !isAskClip(it.clip) ? [it.clip] : [];
  }
  function item(kind, key) {
    if (kind === "letter") return { kind: kind, key: key, name: key.toUpperCase(), clip: "call-letter-" + key, sound: "coach/phonics-" + key };
    if (kind === "color") return { kind: kind, key: key, name: cap(key), clip: "call-color-" + key };
    if (kind === "shape") return { kind: kind, key: key, name: cap(key), clip: "call-shape-" + key };
    if (kind === "number") return { kind: kind, key: key, name: String(key), clip: "call-number-" + key };
    if (kind === "dots") return { kind: kind, key: key, name: key + (key === 1 ? " dot" : " dots"), clip: "call-number-" + key };
    if (kind === "body") return { kind: kind, key: key, name: cap(key), clip: "teach-" + key };
    if (kind === "pic") { var p = PIC[key]; return { kind: kind, key: key, name: p.name, clip: p.clip, teach: p.teach || p.clip, text: p.text, emo: p.emo, svg: p.svg }; }
    if (kind === "grp") return { kind: kind, key: key, name: key + (key === 1 ? " dot" : " dots"), clip: "call-number-" + key };
    if (kind === "pair") { var sh = String(key).split("|"); return { kind: kind, key: key, name: sh[0] === sh[1] ? "the same" : "different", same: sh[0] === sh[1], shapes: sh }; }
    return null;
  }

  /* ---------- lesson data ---------- */
  var lessons = [];
  var paths = {
    letters: { id: "letters", title: "Letters A–Z", emo: "🔤", lessons: [] },
    basics: { id: "basics", title: "Colors, shapes & numbers", emo: "🎨", lessons: [] }
  };

  /* Letter of the week: teach name + sound, then rounds by name and by sound.
     Distractors come from letters already learned (spiral review); the last
     round asks for an earlier letter by name, so old letters keep coming back. */
  LETTERS.forEach(function (l, i) {
    var it = item("letter", l);
    var prev = LETTERS.slice(Math.max(0, i - 6), i);
    var pool = prev.length >= 2 ? prev : LETTERS.slice(i + 1, i + 4);
    var rounds = [
      { target: l, ask: "name", pool: pool },
      { target: l, ask: "sound", pool: pool },
      { target: l, ask: "name", pool: pool }
    ];
    if (prev.length) rounds[2] = { target: prev[prev.length - 1 - (i % Math.min(prev.length, 3))], ask: "name", pool: [l].concat(prev), review: true };
    var lesson = {
      id: "letter-" + l, path: "letters", title: "Letter " + l.toUpperCase(), emo: l.toUpperCase(),
      kind: "letter", teach: [l], rounds: rounds, color: LETTER_COLORS[i % LETTER_COLORS.length],
      intro: "Hoo hoo! Today's letter is " + l.toUpperCase() + "! Watch and listen.",
      introClips: ["teach-watch-listen"],
      teachClip: (l <= "e" ? "fish-teach-" + l : "fish-teach-" + l),
      recap: "You learned the letter " + l.toUpperCase() + " — its name AND its sound!"
    };
    lessons.push(lesson); paths.letters.lessons.push(lesson.id);
  });

  function addSet(id, title, emo, kind, teach, roundTargets, pool, recap, color) {
    var lesson = {
      id: id, path: "basics", title: title, emo: emo, kind: kind, teach: teach, color: color || "#2F6FD6",
      rounds: roundTargets.map(function (t) { return { target: t, ask: "name", pool: pool || teach }; }),
      intro: "Hoo hoo! Watch and listen — then it's your turn!", recap: recap
    };
    lessons.push(lesson); paths.basics.lessons.push(id);
  }
  /* 3e45: the first colour and shape lessons now teach like "My home, my town":
     one picture at a time, Hoot says its name, then ONE question per round.
     Same titles as the old Little Explorers cards, so those cards open these. */
  addSet("colors-first", "Color names", "🔴", "color", ["red", "yellow", "blue"], ["yellow", "blue", "red"], null,
    "RED like a strawberry, YELLOW like the sun, BLUE like the sky — colors have names!", "#D9480F");
  addSet("colors-more", "More colors: green, orange, purple", "🟢", "color", ["green", "orange", "purple"], ["orange", "purple", "green"], ["red", "yellow", "blue", "green", "orange", "purple"],
    "GREEN, ORANGE and PURPLE — three more color names!", "#2B8A3E");
  addSet("shapes-first", "Shape names", "🔺", "shape", ["circle", "square", "triangle"], ["square", "triangle", "circle"], null,
    "A CIRCLE is round, a SQUARE has four equal sides, a TRIANGLE has three!", "#1971C2");
  addSet("shapes-star-heart", "Star and heart shapes", "⭐", "shape", ["star", "heart"], ["heart", "star", "heart"], ["circle", "square", "triangle", "star", "heart"],
    "A STAR has five points and a HEART means love!", "#C2255C");
  addSet("colors-new", "Pink, brown, black & white", "🎨", "color", ["pink", "brown", "black", "white"], ["pink", "black", "brown", "white"], null,
    "PINK, BROWN, BLACK and WHITE — four new color names!", "#C2255C");
  addSet("colors-all", "Rainbow review", "🌈", "color", ["red", "orange", "yellow", "green", "blue", "purple"], ["green", "red", "purple", "yellow", "blue"],
    ["red", "orange", "yellow", "green", "blue", "purple", "pink", "brown", "black", "white"], "You know so many color names!", "#7048E8");
  addSet("shapes-new", "Rectangle, oval & diamond", "🔷", "shape", ["rectangle", "oval", "diamond"], ["oval", "diamond", "rectangle"], null,
    "A RECTANGLE is a long box, an OVAL is a stretched circle, and a DIAMOND is a tilted square!", "#0B7A8A");
  addSet("shapes-all", "Shape review", "⭐", "shape", ["circle", "square", "triangle", "star", "heart"], ["star", "circle", "heart", "triangle", "square"],
    SHAPES, "You can name all the shapes!", "#C2410C");
  addSet("numbers-1-5", "Numbers 1 to 5", "🔢", "number", [1, 2, 3, 4, 5], [3, 1, 5, 2, 4], null, "1, 2, 3, 4, 5 — you know their names!", "#1B7A34");
  addSet("numbers-6-10", "Numbers 6 to 10", "🔟", "number", [6, 7, 8, 9, 10], [8, 6, 10, 7, 9], null, "6, 7, 8, 9, 10 — big numbers!", "#2F6FD6");
  addSet("dots-count", "How many dots?", "⚫", "dots", [1, 2, 3, 4, 5], [2, 4, 3, 5, 1], [1, 2, 3, 4, 5], "You counted the dots — touch each one, say its number!", "#8A4FD0");
  addSet("body-more", "Hands, feet & mouth", "🙌", "body", ["hands", "feet", "mouth"], ["feet", "mouth", "hands", "eyes"], ["eyes", "ears", "nose", "mouth", "hands", "feet"],
    "HANDS to hold, FEET to walk, a MOUTH to talk and eat!", "#B4231C");

  /* 3e27 — lessons built on the 31 new Hoot clips */
  paths.world = { id: "world", title: "My world", emo: "🌍", lessons: [] };
  function addPic(path, id, title, emo, teachKeys, roundKeys, pool, recap, color, intro) {
    var lesson = { id: id, path: path, title: title, emo: emo, kind: "pic", teach: teachKeys, color: color,
      rounds: roundKeys.map(function (t) { return { target: t, ask: "name", pool: pool || roundKeys }; }),
      intro: intro || "Hoo hoo! Watch and listen — then it's your turn!", recap: recap };
    lessons.push(lesson); paths[path].lessons.push(id);
  }
  addPic("world", "world-home", "My home, my town & my country", "🏡", ["home", "town", "map", "flag", "ct"], ["town", "flag", "map", "home"], ["home", "town", "map", "flag"],
    "A HOME is where a family lives, a TOWN has houses and shops, a MAP shows where things are — and that's the flag of the United States!", "#1D4ED8");
  addPic("world", "world-helpers", "Community helpers", "🧑‍🚒", ["firefighter", "doctor", "teacher", "police", "turns", "kind"], ["doctor", "firefighter", "police", "teacher"], ["firefighter", "doctor", "teacher", "police"],
    "Firefighters, doctors, teachers and police officers help our town — and we help too, by taking turns and using kind hands!", "#B4231C");
  addPic("basics", "pos-in-on-under", "In, on & under", "📦", ["in", "on", "under"], ["on", "under", "in", "under"], ["in", "on", "under"],
    "IN the box, ON the box, UNDER the box — you know where things are!", "#0E7490");
  var cmpL = { id: "more-less", path: "basics", title: "More and less", emo: "⚖️", kind: "grp", color: "#6D28D9",
    teachItems: [{ kind: "grp", key: 5, say: ["call-more"], text: "This group has MORE dots — 5!" }, { kind: "grp", key: 2, say: ["call-less"], text: "This group has LESS — only 2." }],
    rounds: [{ ask: "more" }, { ask: "less" }, { ask: "more" }, { ask: "less" }],
    intro: "Hoo hoo! Some groups have MORE, some have LESS. Watch!", recap: "MORE means a bigger group, LESS means a smaller group!" };
  var pairL = { id: "same-different", path: "basics", title: "Same and different", emo: "🔍", kind: "pair", color: "#BE185D",
    teachItems: [{ kind: "pair", key: "circle|circle", say: ["call-same"], text: "Circle and circle — the SAME!" }, { kind: "pair", key: "circle|star", say: ["call-different"], text: "Circle and star — DIFFERENT!" }],
    rounds: [{ ask: "same" }, { ask: "different" }, { ask: "same" }, { ask: "different" }],
    intro: "Hoo hoo! Let's look closely — are they the same, or different?", recap: "SAME means they match. DIFFERENT means they don't!" };
  [cmpL, pairL].forEach(function (x) { lessons.push(x); paths.basics.lessons.push(x.id); });

  /* Profile B, about 2½: pictures, sounds, and simple actions before letters. */
  paths.toddler = { id: "toddler", title: "Look, listen, tap", emo: "👀", lessons: [] };
  function addToddler(id, title, emo, kind, teach, rounds, recap, color, intro, introClip) {
    var lesson = {
      id: id, path: "toddler", title: title, emo: emo, kind: kind, teach: teach, color: color,
      rounds: rounds, intro: intro, introClips: [introClip || "toddler-look-listen"], recap: recap
    };
    lessons.push(lesson); paths.toddler.lessons.push(id);
  }
  addToddler("toddler-animals", "Listen to animals", "🐮", "pic", ["cow", "duck", "dog"],
    [{ target: "cow", ask: "animal", pool: ["cow", "duck", "dog"] }, { target: "duck", ask: "animal", pool: ["cow", "duck", "dog"] }, { target: "dog", ask: "animal", pool: ["cow", "duck", "dog"] }],
    "The cow says moo, the duck says quack, and the dog says woof!", "#0B8A5F",
    "Animals make sounds. Listen, then tap the animal.", "toddler-animal-intro");
  addToddler("toddler-colors", "Color pictures", "🎨", "color", ["red", "yellow", "blue"],
    [{ target: "red", ask: "name", pool: ["red", "yellow", "blue"] }, { target: "yellow", ask: "name", pool: ["red", "yellow", "blue"] }, { target: "blue", ask: "name", pool: ["red", "yellow", "blue"] }],
    "Red, yellow, and blue — you found the colors!", "#E0457B",
    "Look at the colors. Tap the one Hoot names.", "toddler-color-intro");
  addToddler("toddler-size", "Big and small pictures", "🐘", "pic", ["big", "small"],
    [{ target: "big", ask: "size", pool: ["big", "small"] }, { target: "small", ask: "size", pool: ["big", "small"] }, { target: "big", ask: "size", pool: ["big", "small"] }],
    "The elephant is big. The mouse is small.", "#3A56D4",
    "Some things are big. Some things are small. Look with Hoot.", "toddler-size-intro");
  var toddlerSame = {
    id: "toddler-same", path: "toddler", title: "Same and different pictures", emo: "🔍", kind: "pair", color: "#BE185D",
    teachItems: [{ kind: "pair", key: "circle|circle", say: ["call-same"], text: "Circle and circle — the SAME!" }, { kind: "pair", key: "circle|star", say: ["call-different"], text: "Circle and star — DIFFERENT!" }],
    rounds: [{ ask: "same" }, { ask: "different" }, { ask: "same" }],
    intro: "Some pictures are the same. Some are different. Look closely.",
    introClips: ["toddler-same-intro"],
    recap: "Same means they match. Different means they do not."
  };
  lessons.push(toddlerSame); paths.toddler.lessons.push(toddlerSame.id);

  var byId = {}, byTitleMap = {};
  lessons.forEach(function (l) { byId[l.id] = l; byTitleMap[l.title] = l; });

  /* ---------- per-child results ---------- */
  function load() { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function save(d) { try { localStorage.setItem(STORE_KEY, JSON.stringify(d)); } catch (e) {} }
  function kidId() {
    try { return (window.__llState && window.__llState()) || document.body.getAttribute("data-profile") || "kida"; } catch (e) { return "kida"; }
  }
  /* Mastery: finished with at most 1 wrong tap = learned this time.
     Learned lessons come back for review after 1, 3, 7, then 21 days;
     a struggle (2+ wrong) resets to "needs another look" (review tomorrow). */
  var DAY = 864e5, GAPS = [1, 3, 7, 21];
  function record(lesson, wrong, rounds, ms) {
    var d = load(), k = kidId(), now = Date.now();
    d[k] = d[k] || {};
    var r = d[k][lesson.id] || { plays: 0, best: null, stage: 0 };
    r.plays += 1;
    r.lastWrong = wrong;
    r.rounds = rounds;
    r.done = true;
    r.best = r.best == null ? wrong : Math.min(r.best, wrong);
    if (wrong <= 1) {
      if (!r.due || now >= r.due || !r.mastered) r.stage = Math.min((r.stage || 0) + (r.mastered ? 1 : 0), GAPS.length - 1);
      r.mastered = true;
      r.struggle = false;
      r.due = now + GAPS[r.stage] * DAY;
    } else {
      r.struggle = true;
      r.stage = 0;
      r.due = now + DAY;
    }
    r.last = now;
    d[k][lesson.id] = r;
    save(d);
    try { document.dispatchEvent(new CustomEvent("hoot-lesson-done", { detail: { kid: k, id: lesson.id, title: lesson.title, wrong: wrong, rounds: rounds, ms: ms || 0, mastered: wrong <= 1 } })); } catch (e) {}
  }
  function dueReviews(kid) {
    var res = results(kid), now = Date.now(), out = [];
    Object.keys(res).forEach(function (id) { var r = res[id]; if (byId[id] && r.done && r.due && r.due <= now) out.push({ id: id, title: byId[id].title, struggle: !!r.struggle, due: r.due }); });
    out.sort(function (a, b) { return (b.struggle - a.struggle) || (a.due - b.due); });
    return out;
  }
  function isDone(title, kid) {
    var l = byTitleMap[title]; if (!l) return false;
    var d = load()[kid || kidId()] || {};
    return !!(d[l.id] && d[l.id].done);
  }
  function results(kid) { return load()[kid || kidId()] || {}; }

  /* ---------- audio: clips only, one queue, cancellable ---------- */
  var gen = 0, cur = null, voiceEl = null, lastSaid = {}, chimeCtx = null;
  function softChime(freqA, freqB) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!chimeCtx) chimeCtx = window.__hwAudioCtx ? window.__hwAudioCtx() : new AC();
      if (!chimeCtx) return;
      if (chimeCtx.state === "suspended") chimeCtx.resume();
      var t = chimeCtx.currentTime;
      var o = chimeCtx.createOscillator(), g = chimeCtx.createGain();
      o.type = "triangle";
      o.frequency.setValueAtTime(freqA || 523.25, t);
      o.frequency.exponentialRampToValueAtTime(freqB || 659.25, t + 0.14);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.085, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.27);
      o.connect(g); g.connect(chimeCtx.destination);
      o.start(t); o.stop(t + 0.29);
    } catch (e) {}
  }
  function stopAudio() { gen++; if (cur) { cur.__govWait = false; cur.__govNext = null; cur.onended = cur.onerror = cur.onloadedmetadata = null; try { cur.pause(); } catch (e) {} cur = null; } }
  function say(keys, done) {
    var my = ++gen, i = 0;
    if (cur) { cur.__govWait = false; cur.__govNext = null; cur.onended = cur.onerror = cur.onloadedmetadata = null; try { cur.pause(); } catch (e) {} }
    keys = (keys || []).filter(Boolean);
    (function next() {
      if (my !== gen) return;
      if (i >= keys.length) { if (done) done(); return; }
      var k = keys[i++];
      lastSaid[k] = Date.now();
      if (!voiceEl) voiceEl = new Audio();
      var a = voiceEl;
      a.__govWait = false; a.__govNext = null; a.onended = a.onerror = a.onloadedmetadata = null;
      try { a.pause(); } catch (e) {}
      a.src = VOICE + k + ".mp3";
      cur = a;
      var settled = false, safetyT = null;
      var fin = function () {
        if (settled) return;
        settled = true;
        if (safetyT) { clearTimeout(safetyT); safetyT = null; }
        a.onended = a.onerror = a.onloadedmetadata = null;
        if (my === gen) setTimeout(next, 140);
      };
      var armSafety = function (ms) {
        if (safetyT) clearTimeout(safetyT);
        safetyT = setTimeout(fin, ms);
      };
      a.onloadedmetadata = function () {
        if (settled || my !== gen) return;
        if (isFinite(a.duration) && a.duration > 0) {
          armSafety(Math.max(8000, Math.ceil(a.duration * 1000) + 1500));
        }
      };
      a.onended = fin; a.onerror = fin;
      var p = a.play();
      if (p && p.catch) p.catch(function () { setTimeout(fin, 700); });
      armSafety(8000);
    })();
  }
  /* rotate praise/nudge so no line repeats within 15 s */
  function pickFresh(list, avoid) {
    var now = Date.now();
    for (var i = 0; i < list.length; i++) {
      var k = list[(pickFresh.n = ((pickFresh.n || 0) + 1)) % list.length];
      if (k !== avoid && (!lastSaid[k] || now - lastSaid[k] > 15000)) return k;
    }
    return null; /* everything said recently: say nothing extra rather than repeat */
  }

  /* ---------- rendering ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function shapeSvg(k, fill) {
    var f = fill || "#2F6FD6", s = 'stroke="#17263b" stroke-width="4"';
    var body = {
      circle: '<circle cx="50" cy="50" r="38" fill="' + f + '" ' + s + "/>",
      square: '<rect x="14" y="14" width="72" height="72" rx="4" fill="' + f + '" ' + s + "/>",
      triangle: '<polygon points="50,10 90,86 10,86" fill="' + f + '" ' + s + ' stroke-linejoin="round"/>',
      star: '<polygon points="50,6 61,38 95,38 67,58 78,92 50,72 22,92 33,58 5,38 39,38" fill="' + f + '" ' + s + ' stroke-linejoin="round"/>',
      heart: '<path d="M50 88 C10 60 6 32 26 20 C38 13 48 20 50 30 C52 20 62 13 74 20 C94 32 90 60 50 88Z" fill="' + f + '" ' + s + "/>",
      rectangle: '<rect x="6" y="28" width="88" height="46" rx="4" fill="' + f + '" ' + s + "/>",
      oval: '<ellipse cx="50" cy="50" rx="44" ry="28" fill="' + f + '" ' + s + "/>",
      diamond: '<polygon points="50,6 90,50 50,94 10,50" fill="' + f + '" ' + s + ' stroke-linejoin="round"/>'
    }[k] || "";
    return '<svg viewBox="0 0 100 100" aria-hidden="true">' + body + "</svg>";
  }
  function dotsSvg(n) {
    var pos = { 1: [[50, 50]], 2: [[30, 50], [70, 50]], 3: [[25, 72], [50, 28], [75, 72]], 4: [[30, 30], [70, 30], [30, 70], [70, 70]], 5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]], 6: [[30, 24], [70, 24], [30, 50], [70, 50], [30, 76], [70, 76]] }[n] || [];
    return '<svg viewBox="0 0 100 100" aria-hidden="true">' + pos.map(function (p) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="11" fill="#17263b"/>'; }).join("") + "</svg>";
  }
  function face(it, lesson) {
    if (it.kind === "letter") {
      var pic = LETTER_PIC[it.key] || ["", ""];
      return '<span class="hl-glyph" style="color:' + lesson.color + '">' + it.key.toUpperCase() + '<small>' + it.key + '</small></span><span class="hl-letterpic" aria-hidden="true">' + pic[0] + '</span><b class="hl-lettername">' + pic[1] + "</b>";
    }
    if (it.kind === "color") return '<span class="hl-swatch" style="background:' + COLORS[it.key] + '"></span>';
    if (it.kind === "shape") return shapeSvg(it.key, ["#E03131", "#1C7ED6", "#2F9E44", "#FD7E14", "#7048E8", "#F783AC", "#0B7A8A", "#FAB005"][SHAPES.indexOf(it.key) % 8]);
    if (it.kind === "number") return '<span class="hl-num">' + it.key + "</span>";
    if (it.kind === "dots") return dotsSvg(it.key);
    if (it.kind === "body") return '<span class="hl-emoji">' + BODY[it.key] + "</span>";
    if (it.kind === "pic") return it.svg ? POS_SVG(it.svg) : '<span class="hl-emoji">' + it.emo + "</span>";
    if (it.kind === "grp") return dotsSvg(it.key);
    if (it.kind === "pair") return '<span class="hl-pair">' + shapeSvg(it.shapes[0], "#1D4ED8") + shapeSvg(it.shapes[1], "#1D4ED8") + "</span>";
    return "";
  }
  /* the dots lesson shows dots only — the label would give the answer away */
  /* labels would give the answer away for dots, letters, groups, pairs and in/on/under */
  function label(it) { return it.kind === "dots" || it.kind === "letter" || it.kind === "grp" || it.kind === "pair" || (it.kind === "pic" && it.svg) ? "" : '<b class="hl-lab">' + esc(it.name) + "</b>"; }
  function hootSvg() {
    var src = document.querySelector("#panel-little .lt-hoot svg, .lt-hoot svg");
    return src ? src.outerHTML : '<span style="font-size:52px">🦉</span>';
  }

  function renderPath(pathId, body) {
    var p = paths[pathId]; if (!p || !body) return false;
    var res = results();
    if (external[pathId]) {
      var COVERS = {
        math7: { img: "assets/teen/cover-math7.jpg", tag: "NY GRADE 7 · MATH", emo: "📐" },
        ela7: { img: "assets/teen/cover-ela7.jpg", tag: "NY GRADE 7 · ELA", emo: "📚" },
        sci7: { img: "assets/teen/cover-sci7.jpg", tag: "NY GRADE 7 · SCIENCE", emo: "🔬" },
        ss7: { img: "assets/teen/cover-ss7.jpg", tag: "NY GRADE 7 · HISTORY", emo: "🗽" }
      };
      var cov = COVERS[pathId] || { img: "assets/teen/hero-sanctuary.jpg", tag: "NY GRADE 7 COURSE", emo: "📘" };
      var doneN = 0, nextId = null, nextTitle = "";
      p.lessons.forEach(function (id) {
        var r = res[id] || {};
        if (r.mastered) doneN++;
        else if (!nextId) { nextId = id; nextTitle = (byId[id] && byId[id].title) || ""; }
      });
      var pct = Math.round(100 * doneN / Math.max(1, p.lessons.length));
      var hero = '<section class="hs-course-hero hs-subj-' + esc(pathId) + '">' +
        '<img class="hs-ch-bg" src="' + cov.img + '" alt="" aria-hidden="true">' +
        '<div class="hs-ch-scrim" aria-hidden="true"></div>' +
        '<div class="hs-ch-in">' +
          '<div class="hs-ch-top">' +
            '<span class="hs-ch-emo" aria-hidden="true">' + cov.emo + "</span>" +
            '<div class="hs-ch-txt"><span class="hs-ch-tag">' + esc(cov.tag) + '</span><h2>' + esc(p.title) + '</h2><p>' + doneN + " of " + p.lessons.length + " lessons mastered · Fresh problems every run (4/5 first try = mastered)</p></div>" +
            '<div class="hs-ch-ring" style="--p:' + pct + '" role="img" aria-label="' + pct + ' percent mastered"><b>' + pct + "%</b></div>" +
          "</div>" +
          '<div class="hs-ch-foot">' +
            '<div class="hs-ch-bar"><i style="width:' + pct + '%"></i></div>' +
            (nextId ? '<button type="button" class="hs-ch-cta" data-hl-open="' + esc(nextId) + '">▶ ' + (doneN ? "Continue: " : "Start: ") + esc(nextTitle) + "</button>" : '<span class="hs-ch-done">🏆 Course Complete!</span>') +
          "</div>" +
        "</div></section>";
      body.innerHTML = '<div class="hs hs-list hs-subj-' + esc(pathId) + '">' + hero +
        '<div class="hs-list-grid">' + p.lessons.map(function (id, i) {
          var x = byId[id], r = res[id] || {}, isNext = id === nextId;
          var cls = "hs-row" + (r.mastered ? " is-done" : r.struggle ? " is-retry" : isNext ? " is-next" : "");
          var st = r.struggle
            ? '<span class="hs-tag no">↻ Practice again</span>'
            : r.mastered
              ? '<span class="hs-tag ok">✓ Mastered</span>'
              : isNext
                ? '<span class="hs-tag next">▶ Up next</span>'
                : '<span class="hs-row-arr" aria-hidden="true">→</span>';
          return '<button type="button" class="' + cls + '" data-hl-open="' + id + '"><span class="hs-n">' + (r.mastered ? "✓" : (i + 1)) + '</span><span class="hs-t"><b>' + esc(x.title) + '</b><small><span class="hs-std-chip">' + esc(x.std || "Grade 7") + "</span></small></span>" + st + "</button>";
        }).join("") + "</div></div>";
      return true;
    }
    var firstTodo = -1;
    p.lessons.forEach(function (id, idx) { if (firstTodo < 0 && !(res[id] && res[id].done)) firstTodo = idx; });
    body.innerHTML = '<div class="hl hl-pathview"><p class="hl-pathlead">' + (pathId === "letters"
      ? "One letter at a time — Hoot says its name and its sound, then you find it. Earlier letters keep coming back so they stick."
      : pathId === "toddler" ? "Look, listen, and tap. Hoot shows each picture first, then it's your turn."
      : "Colors, shapes and numbers — Hoot shows each one, then it's your turn.") + "</p>" +
      '<div class="hl-tiles">' + p.lessons.map(function (id, idx) {
        var l = byId[id], done = res[id] && res[id].done, isNext = idx === firstTodo;
        return '<button type="button" class="hl-tile' + (done ? " done" : "") + (isNext ? " next" : "") + '" data-hl-open="' + id + '" style="--c:' + l.color + '">' +
          (isNext ? '<span class="hl-tile-go" aria-hidden="true">▶</span>' : "") +
          '<span class="hl-tile-emo">' + esc(l.emo) + "</span><span class=\"hl-tile-t\">" + esc(l.title) + "</span>" + (done ? '<span class="hl-tile-star" aria-label="done">⭐</span>' : "") + "</button>";
      }).join("") + "</div></div>";
    return true;
  }

  /* 3e31: a song goes with each set — ABC song for the Letters path, Counting
     song for the number lessons. The button shows on every lesson in the set;
     the first time a child finishes the WHOLE set, Hoot sings it by himself. */
  var NUM_SET = ["numbers-1-5", "numbers-6-10", "dots-count"];
  function songSet(lesson) {
    if (lesson.path === "letters") return { key: "song-abc", title: "ABC song", emo: "🔤", ids: paths.letters.lessons, all: "You know ALL 26 letters! Let's sing the ABC song!" };
    if (NUM_SET.indexOf(lesson.id) >= 0) return { key: "song-counting", title: "Counting song", emo: "🌷", ids: NUM_SET, all: "You finished all the number lessons! Let's sing the counting song!" };
    return null;
  }
  function setDone(set, kid) { var r = results(kid); return set.ids.every(function (id) { return r[id] && r[id].done; }); }
  function HG() { var g = window.HootGames; return g && g.songs && g.sing ? g : null; }

  var run = null;
  function clearRunTimers(r) {
    if (!r) return;
    if (r.idleT) { r.idleT.forEach(function (t) { clearTimeout(t); }); r.idleT = []; }
    if (r.idleI) { clearInterval(r.idleI); r.idleI = null; }
    if (r.autoT) { clearTimeout(r.autoT); r.autoT = null; }
    if (r.ceilT) { clearTimeout(r.ceilT); r.ceilT = null; }
  }
  function stop() { try { var g = HG(); if (g && !document.querySelector(".pg-singing.kh-bye")) g.stopSing(); } catch (e) {} stopAudio(); if (run) { clearRunTimers(run); run.dead = true; run = null; } try { if (window.HootStudy) window.HootStudy.stop(); } catch (e) {} }

  /* other engines (Grade 7 math) register their paths here so progress,
     mastery, reviews, Practice and the dashboard work the same everywhere */
  var external = {};
  function register(path, list, playFn) {
    paths[path.id] = { id: path.id, title: path.title, emo: path.emo, lessons: [] };
    list.forEach(function (x) { x.path = path.id; x.ext = true; lessons.push(x); byId[x.id] = x; byTitleMap[x.title] = x; paths[path.id].lessons.push(x.id); });
    external[path.id] = playFn;
  }
  /* Fix pass: a big bubbly illustration at the top of every lesson screen.
     The four moved lessons reuse their generic lesson art; every other
     native lesson has its own hl-<id>.svg (letters: hl-letter-<x>.svg). */
  var HL_ART = {
    "colors-first": "little-colour-names",
    "colors-more": "little-more-colours-green-orange-purple",
    "shapes-first": "little-shape-names",
    "shapes-star-heart": "little-star-and-heart-shapes",
    "toddler-animals": "little-animal-sounds",
    "toddler-colors": "little-colour-names",
    "toddler-size": "little-big-and-small",
    "toddler-same": "hl-same-different"
  };
  function hlArtFile(id) {
    return "assets/lesson-art/" + (HL_ART[id] || ("hl-" + id)) + ".svg";
  }
  function play(id, body) {
    var lesson = byId[id] || byTitleMap[id];
    if (!lesson || !body) return false;
    stop();
    if (lesson.ext && external[lesson.path]) { external[lesson.path](lesson, body); return true; }
    var R = run = { lesson: lesson, round: 0, wrong: 0, dead: false, body: body, t0: Date.now(), idleT: [], idleI: null, autoT: null, ceilT: null };
    function hasClip(k) { return !!(window.HOOT_HAVE && window.HOOT_HAVE[k]); }
    function clearIdle() { clearRunTimers(R); }
    function findTargetBtn(key) {
      var bs = choices.querySelectorAll(".hl-opt");
      for (var i = 0; i < bs.length; i++) if (bs[i].getAttribute("data-k") === String(key)) return bs[i];
      return null;
    }
    /* Wave 2+R3: keep every idle silence <= 3.0s (strictly < 4.0s) with gentle chimes + 2 voice nudges */
    function armIdle(rd, tgt) {
      clearIdle();
      R.idleT.push(setTimeout(function () {
        if (!alive() || !R.cur || R.cur.rd !== rd) return;
        softChime(587.33, 783.99);
        choices.querySelectorAll(".hl-opt:not(:disabled)").forEach(function (o) {
          o.classList.remove("hl-nudge"); void o.offsetWidth; o.classList.add("hl-nudge");
        });
      }, 2400));
      R.idleT.push(setTimeout(function () {
        if (!alive() || !R.cur || R.cur.rd !== rd) return;
        say(askClips(rd, tgt), function () {
          if (!alive() || !R.cur || R.cur.rd !== rd) return;
          R.idleT.push(setTimeout(function () {
            if (!alive() || !R.cur || R.cur.rd !== rd) return;
            softChime(587.33, 783.99);
          }, 2400));
          R.idleT.push(setTimeout(function () {
            if (!alive() || !R.cur || R.cur.rd !== rd) return;
            var tb = findTargetBtn(tgt.key);
            if (tb && !tb.disabled) tb.classList.add("hint");
            /* Wave 5B+5C: ONE short rotated nudge (hoot-idle-tap / hoot-try-this-one) and stop voice after 2 idle nudges. */
            var idlePool = ["hoot-idle-tap", "hoot-try-this-one"].filter(hasClip);
            say(idlePool.length ? [pickFresh(idlePool)] : askClips(rd, tgt), function () {
              if (!alive() || !R.cur || R.cur.rd !== rd) return;
              if (R.idleI) clearInterval(R.idleI);
              R.idleI = setInterval(function () {
                if (!alive() || !R.cur || R.cur.rd !== rd) { clearIdle(); return; }
                softChime(587.33, 783.99);
              }, 2400);
            });
          }, 5000));
        });
      }, 5000));
    }
    function armEndIdle() {
      clearIdle();
      R.idleI = setInterval(function () {
        if (!alive() || !end || end.hidden) { clearIdle(); return; }
        softChime(659.25, 880);
        var nb2 = end.querySelector(".hl-next");
        if (nb2 && !nb2.disabled) {
          nb2.classList.remove("hw-next-pulse"); void nb2.offsetWidth; nb2.classList.add("hw-next-pulse");
        }
      }, 2300);
    }
    var teach = lesson.teachItems ? lesson.teachItems.map(function (t) { var it = item(t.kind, t.key); it.say = t.say; it.text = t.text; return it; })
      : lesson.teach.map(function (k) { return item(lesson.kind, k); });
    /* teaching NAMES each item ("blue"), never asks ("Find the color blue").
       If an item has no name recording, Hoot shows it silently rather than
       play a question clip. */
    function teachClips(it) {
      if (it.say) return it.say;
      if (it.kind === "letter") {
        /* A-Z teaching clips (F-Z recorded by Muse 2026-12-23). */
        return ["fish-teach-" + it.key];
      }
      if (it.kind === "pic") {
        var clips = [it.teach];
        if (it.sound) clips.push(it.sound);
        return clips;
      }
      return sayName(it);
    }
    var set = songSet(lesson), g = HG(), sg = set && g && g.songs.filter(function (x) { return x.key === set.key; })[0];
    var songHtml = sg ? g.songBtn(sg, "hl-song") : "";
    body.innerHTML =
      '<div class="hl" data-hl="' + lesson.id + '">' +
        '<div class="hl-stage"><div class="hl-hoot">' + hootSvg() + "</div>" +
          '<p class="hl-bubble" aria-live="polite"></p></div>' +
        '<img class="hl-art" src="' + hlArtFile(lesson.id) + '" alt="" onerror="this.remove()">' +
        '<div class="hl-show">' + teach.map(function (it, i) {
          return '<button type="button" class="hl-item" data-i="' + i + '" aria-label="Hear ' + esc(it.name) + '">' + face(it, lesson) + label(it) + "</button>";
        }).join("") + "</div>" +
        '<button type="button" class="hl-replay" disabled>🔊 Hoot is teaching…</button>' +
        '<div class="hl-dots" aria-hidden="true"></div>' +
        '<div class="hl-choices"></div>' +
        '<div class="hl-end" hidden><button type="button" class="hl-endhero" aria-label="Hear again"></button><p class="hl-sticker" aria-hidden="true"></p><p class="hl-endrecap"></p><p class="hl-autonote" hidden></p>' +
          '<div class="hl-endbtns"><button type="button" class="hl-next" aria-label="Next lesson"><span class="hl-btn-ic" aria-hidden="true">➡️</span><span>Next</span></button><div class="hl-subbtns"><button type="button" class="hl-again" aria-label="Play Again"><span class="hl-btn-ic" aria-hidden="true">🔄</span><span>Play Again</span></button><button type="button" class="hl-home" aria-label="Home"><span class="hl-btn-ic" aria-hidden="true">🏠</span><span>Home</span></button>' + songHtml + "</div></div></div>" +
      "</div>";
    var root = body.querySelector(".hl"), bubble = root.querySelector(".hl-bubble"), show = root.querySelector(".hl-show"),
      art = root.querySelector(".hl-art"),
      replay = root.querySelector(".hl-replay"), choices = root.querySelector(".hl-choices"), dots = root.querySelector(".hl-dots"), end = root.querySelector(".hl-end");
    function alive() { return run === R && !R.dead; }
    function setBubble(t) { bubble.textContent = t; }

    /* tap any shown item to hear it again */
    show.addEventListener("click", function (e) {
      var b = e.target.closest(".hl-item"); if (!b || !alive() || R.teaching) return;
      var it = teach[+b.getAttribute("data-i")];
      say(teachClips(it));
    });

    function teachAll() {
      R.teaching = true;
      replay.hidden = false;
      replay.disabled = true; replay.textContent = "🔊 Hoot is teaching…";
      choices.innerHTML = ""; dots.innerHTML = ""; dots.hidden = true; end.hidden = true;
      show.hidden = false;
      if (art) art.hidden = false;
      setBubble(lesson.intro);
      softChime(523.25, 659.25);
      var startTeachItems = function () {
        var i = 0, items = show.querySelectorAll(".hl-item");
        (function step() {
          if (!alive()) return;
          items.forEach(function (x) { x.classList.remove("on"); });
          if (i >= teach.length) { R.teaching = false; startRound(); return; }
          var it = teach[i], el = items[i++];
          el.classList.add("on");
          setBubble(it.text || (it.kind === "letter" ? letterTeachText(it.key) : "This is " + it.name + "!"));
          say(teachClips(it), function () { setTimeout(step, 180); });
        })();
      };
      say(lesson.introClips && lesson.introClips.length ? lesson.introClips : ["teach-watch-listen"], startTeachItems);
    }
    function paintDots() {
      var n = lesson.rounds.length, h = "";
      for (var k = 0; k < n; k++) h += '<i class="' + (k < R.round ? "on" : k === R.round ? "now" : "") + '"></i>';
      if (R.round >= n) {
        var stars = "";
        for (var s = 0; s < n; s++) stars += "⭐";
        dots.setAttribute("aria-label", "All " + n + " done");
        dots.innerHTML = '<span class="hl-done-stars" aria-hidden="true">' + stars + "</span>";
      } else {
        dots.removeAttribute("aria-label");
        dots.innerHTML = h + "<span>" + (R.round + 1) + " / " + n + "</span>";
      }
    }
    function shuffle(a) { for (var k = a.length - 1; k > 0; k--) { var j = Math.floor(Math.random() * (k + 1)); var t = a[k]; a[k] = a[j]; a[j] = t; } return a; }
    function askText(rd, it) {
      if (rd.ask === "sound") return "Which letter makes this sound? Listen…";
      if (rd.ask === "animal") return "Who makes this sound? Listen…";
      if (rd.ask === "size") return "Tap the " + it.name.toUpperCase() + " one!";
      if (rd.ask === "more") return "Which group has MORE dots?";
      if (rd.ask === "less") return "Which group has LESS — fewer dots?";
      if (rd.ask === "same") return "Find the pair that is the SAME!";
      if (rd.ask === "different") return "Find the pair that is DIFFERENT!";
      if (it.kind === "pic" && it.svg) return "Where is the ball? Find " + it.name.toUpperCase() + "!";
      if (it.kind === "dots") return "Find the one with " + it.name + "!";
      if (it.kind === "letter") return (rd.review ? "Remember this one? " : "Your turn! ") + "Find the letter " + it.name + "!";
      if (it.kind === "body") return "Your turn! Find " + it.name.toUpperCase() + "!";
      return "Your turn! Tap " + it.name.toUpperCase() + "!";
    }
    function askClips(rd, it) {
      if (rd.ask === "sound") return SOUND_OK[it.key] ? [it.sound] : (SAFE_NAME[it.key] ? ["name-letter-" + it.key] : []);
      if (rd.ask === "animal") return [it.sound || it.clip];
      if (rd.ask === "size") return [it.clip];
      if (rd.ask === "more") return ["call-more"];
      if (rd.ask === "less") return ["call-less"];
      if (rd.ask === "same") return ["call-same"];
      if (rd.ask === "different") return ["call-different"];
      return [it.clip];
    }
    function genRound(rd) {
      if (rd.ask === "more" || rd.ask === "less") {
        var a = 1 + Math.floor(Math.random() * 6), b;
        do { b = 1 + Math.floor(Math.random() * 6); } while (Math.abs(a - b) < 2);
        var big = Math.max(a, b), small = Math.min(a, b);
        return { tgt: item("grp", rd.ask === "more" ? big : small), opts: shuffle([item("grp", a), item("grp", b)]) };
      }
      if (rd.ask === "same" || rd.ask === "different") {
        var S = shuffle(["circle", "square", "triangle", "star", "heart"].slice());
        var sameP = function (s) { return item("pair", s + "|" + s); }, diffP = function (s, t) { return item("pair", s + "|" + t); };
        var tg = rd.ask === "same" ? sameP(S[0]) : diffP(S[0], S[1]);
        var others = rd.ask === "same" ? [diffP(S[1], S[2]), diffP(S[3], S[4])] : [sameP(S[2]), sameP(S[3])];
        return { tgt: tg, opts: shuffle([tg].concat(others)) };
      }
      var t = item(lesson.kind, rd.target);
      var pool = (rd.pool || []).filter(function (k) { return k !== rd.target; });
      var oth = shuffle(pool.slice()).slice(0, Math.min(2, pool.length));
      return { tgt: t, opts: shuffle([rd.target].concat(oth)).map(function (k) { return item(lesson.kind, k); }) };
    }
    function startRound() {
      if (!alive()) return;
      clearIdle();
      var rd = lesson.rounds[R.round], g = genRound(rd), tgt = g.tgt, opts = g.opts;
      show.hidden = true;
      R.opts = opts;
      R.cur = { rd: rd, tgt: tgt, wrongHere: 0 };
      dots.hidden = false;
      paintDots();
      replay.disabled = false; replay.textContent = "🔊 Hear it again";
      choices.innerHTML = opts.map(function (it) {
        return '<button type="button" class="hl-opt hl-ready" data-k="' + esc(it.key) + '" aria-label="' + esc(it.name) + '">' + face(it, lesson) + label(it) + "</button>";
      }).join("");
      setBubble(askText(rd, tgt));
      softChime(523.25, 659.25);
      say(askClips(rd, tgt), function () { if (alive() && R.cur && R.cur.rd === rd) armIdle(rd, tgt); });
    }
    replay.addEventListener("click", function () {
      if (!alive()) return;
      clearIdle();
      if (R.cur && !R.teaching) {
        var rd0 = R.cur.rd, tgt0 = R.cur.tgt;
        say(askClips(rd0, tgt0), function () { if (alive() && R.cur && R.cur.rd === rd0) armIdle(rd0, tgt0); });
      }
      else if (end && !end.hidden) teachAll();
    });
    choices.addEventListener("click", function (e) {
      var b = e.target.closest(".hl-opt"); if (!b || b.disabled || !alive() || !R.cur) return;
      clearIdle();
      choices.querySelectorAll(".hl-opt").forEach(function (o) { o.classList.remove("hl-nudge"); });
      var key = b.getAttribute("data-k"), tgt = R.cur.tgt, rd = R.cur.rd;
      if (String(key) === String(tgt.key)) {
        b.classList.add("right");
        try { if (window.__oopsAnswer) window.__oopsAnswer({ pid: kidId(), lessonId: lesson.id, title: lesson.title, item: "r" + R.round, right: true }); } catch (e) {} /* Wave E2: Oops Garden */
        choices.querySelectorAll(".hl-opt").forEach(function (o) { o.disabled = true; });
        var pr = pickFresh(liveDeck(PRAISE_BASE, PRAISE_EXTRA));
        var yes = rd.ask === "sound" ? tgt.name + " makes that sound!" : rd.ask === "animal" ? "That's the " + tgt.name + "!" : rd.ask === "size" ? "That's the " + tgt.name + " one!" : rd.ask === "more" ? "That group has MORE!" : rd.ask === "less" ? "That group has LESS!" : rd.ask === "same" ? "Those two are the SAME!" : rd.ask === "different" ? "Those two are DIFFERENT!" : "That's " + tgt.name + "!";
        setBubble("⭐ YES! " + yes);
        softChime(659.25, 880);
        burst(b);
        R.cur = null;
        var isLastRound = (R.round + 1 >= lesson.rounds.length);
        if (isLastRound) {
          /* Wave 5B (Device Report #2 — Colour Names confirmed offender):
             Never gate the end screen behind multi-clip voice playback. Show the
             ready buttons within ~450ms (and skip straight on any tap), with ONE
             short Hoot cheer playing ALONGSIDE the ready buttons. */
          R.round += 1;
          var finDone = false;
          var goFin = function () {
            if (finDone || !alive()) return;
            finDone = true;
            root.removeEventListener("pointerdown", skipToFin, true);
            finish();
          };
          var skipToFin = function () { goFin(); };
          root.addEventListener("pointerdown", skipToFin, true);
          R.idleT.push(setTimeout(goFin, 320));
          return;
        }
        /* Mid-lesson right answer: ONE short rotated praise line, crisp 280ms breath into next round */
        say([pr], function () {
          if (!alive()) return;
          R.round += 1;
          setTimeout(function () { if (alive()) startRound(); }, 280);
        });
      } else {
        R.wrong += 1; R.cur.wrongHere += 1;
        try { if (window.__oopsAnswer) window.__oopsAnswer({ pid: kidId(), lessonId: lesson.id, title: lesson.title, item: "r" + R.round, right: false }); } catch (e) {} /* Wave E2: Oops Garden */
        b.classList.add("wrong"); b.disabled = true;
        var tapped = (R.opts || []).filter(function (o) { return String(o.key) === String(key); })[0] || item(lesson.kind, isNaN(+key) ? key : +key);
        var cmpT = rd.ask === "more" || rd.ask === "less" ? "That group has " + tapped.name + ". " + (rd.ask === "more" ? "Find the group with MORE!" : "Find the group with LESS!")
          : rd.ask === "same" || rd.ask === "different" ? "Those two are " + tapped.name + ". Find the pair that is " + (rd.ask === "same" ? "the SAME!" : "DIFFERENT!") : null;
        setBubble(cmpT || ("That one is " + tapped.name + ". " + (rd.ask === "sound" ? "Listen again — which letter makes this sound?" : "Look for " + tgt.name + "!")));
        var target = findTargetBtn(tgt.key);
        if (R.cur.wrongHere >= 2 && target) target.classList.add("hint");
        var nudge = pickFresh(liveDeck(NUDGE_BASE, NUDGE_EXTRA));
        /* Wave 5B: ONE short line per wrong tap (nudge on 1st miss, ask clip on 2nd+ miss — never 3 stacked clips) */
        var wrongClips = R.cur.wrongHere >= 2 ? askClips(rd, tgt) : [nudge];
        say(wrongClips, function () {
          if (alive() && R.cur && R.cur.rd === rd) armIdle(rd, tgt);
        });
      }
    });
    function finish() {
      clearIdle();
      paintDots();
      choices.innerHTML = "";
      replay.hidden = true;
      replay.disabled = false;
      var stickerEl = end.querySelector(".hl-sticker");
      var hero = end.querySelector(".hl-endhero");
      var letterKey = lesson.kind === "letter" && lesson.teach && lesson.teach[0];
      var letterPic = letterKey && LETTER_PIC[letterKey];
      if (letterPic) {
        if (hero) {
          hero.innerHTML = '<span class="hl-endletter" style="color:' + (lesson.color || "#17263b") + '">' + letterKey.toUpperCase() + '</span><span class="hl-endpic" aria-hidden="true">' + letterPic[0] + '</span><span class="hl-endword">' + letterPic[1] + ' 🔊</span>';
          hero.setAttribute("aria-label", "Hear " + letterKey.toUpperCase() + " like " + letterPic[1]);
        }
        if (stickerEl) { stickerEl.textContent = ""; stickerEl.hidden = true; }
      } else {
        if (stickerEl) { stickerEl.hidden = false; stickerEl.textContent = "⭐"; }
        if (hero) {
          hero.innerHTML = '<span class="hl-endpic" aria-hidden="true">' + esc(lesson.emo || "🌟") + '</span>';
          hero.setAttribute("aria-label", "Hear celebration");
        }
      }
      var recapEl = end.querySelector(".hl-endrecap");
      if (recapEl) {
        recapEl.textContent = letterPic
          ? ("⭐ " + letterKey.toUpperCase() + " — " + cap(letterPic[1]) + "!")
          : ("⭐ " + lesson.title + "!");
      }
      show.hidden = true;
      if (art) art.hidden = true;
      end.hidden = false;
      var fromToday = !!window.__hwFromTodayPath && typeof window.__llAdvanceTodayPath === "function";
      var nxt = nextLesson(lesson);
      var nb = end.querySelector(".hl-next");
      var note = end.querySelector(".hl-autonote");
      if (fromToday) {
        nb.disabled = false;
        nb.innerHTML = '<span class="hl-btn-ic" aria-hidden="true">➡️</span><span>Next</span>';
        nb.setAttribute("aria-label", "Next up");
        nb.classList.add("hw-next-pulse");
        if (note) { note.hidden = true; }
      } else if (nxt) {
        nb.disabled = false;
        nb.innerHTML = '<span class="hl-btn-ic" aria-hidden="true">➡️</span><span>Next</span>';
        nb.setAttribute("aria-label", "Next lesson");
        nb.classList.add("hw-next-pulse");
        if (note) note.hidden = true;
      } else {
        nb.innerHTML = '<span class="hl-btn-ic" aria-hidden="true">🏆</span><span>All Done!</span>';
        nb.disabled = true;
        nb.classList.remove("hw-next-pulse");
        if (note) note.hidden = true;
      }
      var wasAll = sg ? setDone(set) : true;
      record(lesson, R.wrong, lesson.rounds.length, Date.now() - R.t0);
      var bigDay = sg && !wasAll && setDone(set);
      setBubble("🦉 " + (bigDay ? "🏆 " + set.all : lesson.recap + " You earned a sticker!"));
      var nk = ""; try { nk = window.__llNameKey ? window.__llNameKey() || "" : ""; } catch (e) {}
      var advanced = false;
      function doTodayAdvance() {
        if (advanced || !alive()) return;
        advanced = true;
        clearIdle();
        stopAudio();
        if (typeof window.__llAdvanceTodayPath === "function") {
          window.__llAdvanceTodayPath();
        }
      }
      /* Endings celebrate and wait. The child taps Next. */
      var winPool = liveDeck(PRAISE_BASE, WIN_EXTRA);
      var cheerClip = hasClip("celebrate-you-did-it") ? "celebrate-you-did-it" : (nk && hasClip("great-job-" + nk) ? "great-job-" + nk : pickFresh(winPool));
      say([cheerClip], function () {
        if (!alive()) return;
        var sb = end.querySelector(".hl-song");
        if (bigDay && sb && !sb.classList.contains("pg-singing")) { g.sing(set.key, sb); return; }
        armEndIdle();
      });
      try {
        var sc = body; var r = end.getBoundingClientRect(), sr = sc.getBoundingClientRect();
        if (r.bottom > sr.bottom) sc.scrollTop += r.bottom - sr.bottom + 12;
      } catch (e) {}
    }
    var endHeroB = end.querySelector(".hl-endhero");
    if (endHeroB) endHeroB.addEventListener("click", function () {
      if (!alive()) return;
      clearIdle();
      if (teach && teach[0]) say(teachClips(teach[0]));
    });
    var homeB = end.querySelector(".hl-home");
    if (homeB) homeB.addEventListener("click", function () {
      clearIdle();
      stopAudio();
      if (songB && songB.classList.contains("pg-singing")) g.stopSing();
      var ob = document.querySelector("#ll-ohome");
      if (ob) { ob.click(); return; }
      var cl = document.querySelector("#ll-oclose");
      if (cl) cl.click();
    });
    var songB = end.querySelector(".hl-song");
    if (songB) songB.addEventListener("click", function () { if (!alive()) return; clearIdle(); stopAudio(); g.sing(set.key, songB); });
    end.querySelector(".hl-again").addEventListener("click", function () { if (!alive()) return; clearIdle(); stopAudio(); if (songB && songB.classList.contains("pg-singing")) g.stopSing(); R.round = 0; R.wrong = 0; R.t0 = Date.now(); end.hidden = true; teachAll(); });
    end.querySelector(".hl-next").addEventListener("click", function () {
      clearIdle();
      stopAudio();
      if (window.__hwFromTodayPath && typeof window.__llAdvanceTodayPath === "function") {
        softChime(523.25, 659.25);
        window.__llAdvanceTodayPath();
        return;
      }
      var nxt = nextLesson(lesson); if (!nxt) return;
      var ttl = document.querySelector("#ll-otitle"); if (ttl) ttl.textContent = nxt.title;
      play(nxt.id, body);
      try { body.scrollTop = 0; } catch (e) {}
    });
    /* Teach first: Hoot shows and says each picture, then Your turn. */
    teachAll();
    return true;
  }
  function nextLesson(lesson) {
    var list = paths[lesson.path].lessons, i = list.indexOf(lesson.id);
    return i >= 0 && i < list.length - 1 ? byId[list[i + 1]] : null;
  }
  function burst(el) {
    try {
      var s = document.createElement("span"); s.className = "hl-burst"; s.textContent = "⭐";
      el.appendChild(s); setTimeout(function () { s.remove(); }, 900);
    } catch (e) {}
  }

  /* path view: tap a tile to open that lesson */
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-hl-open]");
    if (!t) return;
    var body = t.closest("#ll-obody"); if (!body) return;
    var l = byId[t.getAttribute("data-hl-open")];
    if (!l) return;
    window.__hwFromTodayPath = false;
    if (typeof window.__llOpenHlLesson === "function") {
      window.__llOpenHlLesson(l.id, l.title);
      return;
    }
    var ttl = document.querySelector("#ll-otitle"); if (ttl) ttl.textContent = l.title;
    play(l.id, body);
    body.scrollTop = 0;
  });

  window.HootLessons = {
    paths: paths, lessons: lessons, byId: byId,
    byTitle: function (t) { return byTitleMap[t] || null; },
    renderPath: renderPath, play: play, stop: stop, isDone: isDone, results: results, dueReviews: dueReviews,
    register: register,
    recordResult: function (id, wrong, rounds, ms) { if (byId[id]) record(byId[id], wrong, rounds, ms); }
  };
})();
