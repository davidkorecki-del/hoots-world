/* Profile C Grade 7 tutor helpers.
   Works fully inside the app: no outside AI service and no secret key.
   Homework help solves the Grade 7 problem types listed below and says so
   when a problem is outside that set.
   Spoken tutor lines use Profile C's girl tutor voice only
   (avocado_v2:Lily, same as kidc-praise.mp3). Hoot clips and browser
   speech synthesis are never used here. */
(function () {
  "use strict";

  var STRUGGLE_KEY = "hootworld.hs.struggle.v1";
  var HW_KEY = "hootworld.hs.hw.v1";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function r2(x) { return Math.round(x * 100) / 100; }
  function r1(x) { return Math.round(x * 10) / 10; }
  function money(x) { return "$" + r2(x).toFixed(2); }
  function kid() {
    try { return (window.__llState && window.__llState()) || "kidc"; } catch (e) { return "kidc"; }
  }

  /* ---------- Recorded Lily tutor voice only. Missing files stay silent; text remains. ---------- */
  var voiceEl = null;
  function lilyClipOk(file) {
    var f = String(file || "").replace(/^assets\/voice\//, "");
    if (!f || /hoot-/i.test(f) || /^owl-/i.test(f) || f === "kidc-greet.mp3") return false;
    return /^(kidc-|std-|tut-|pc-|hello-greet-tutor)/.test(f);
  }
  /* Subtle warm transition / idle nudge chime (Web Audio) for Profile C lessons.
     Quiet (~-29 to -31 dBFS peak — well below Lily's -19 LUFS voice, clearly above -45 dB). */
  var chimeCtx = null;
  var idleTimer = null;
  var activeAudios = new Set();
  var lastAudioActivityAt = 0;
  var idleNudgeCount = 0;
  var MAX_IDLE_NUDGES = 2;
  var FIRST_IDLE_MS = 3400;
  var SECOND_IDLE_MS = 4000;

  function playTransitionChime(kind) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!chimeCtx) chimeCtx = new AC();
      if (chimeCtx.state === "suspended") chimeCtx.resume().catch(function () {});
      var now = chimeCtx.currentTime;
      var notes = kind === "step" ? [523.25, 659.25]
        : kind === "tab" ? [440, 554.37]
        : kind === "idle" ? [392.0, 523.25]
        : [493.88, 659.25];
      var peak = kind === "idle" ? 0.028 : 0.030;
      notes.forEach(function (freq, idx) {
        var osc = chimeCtx.createOscillator();
        var gain = chimeCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
        gain.gain.exponentialRampToValueAtTime(peak, now + idx * 0.09 + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.34);
        osc.connect(gain);
        gain.connect(chimeCtx.destination);
        osc.start(now + idx * 0.09);
        osc.stop(now + idx * 0.09 + 0.36);
      });
      lastAudioActivityAt = Date.now();
    } catch (e) {}
  }

  /* ---------- Gentle Profile C lessons-only idle nudge (hard cap: max 2 per idle stretch) ----------
     Runs ONLY inside an active open Profile C lesson (#ny-creator-wrap or HootStudy .hs
     inside #ll-overlay). Never arms or plays on Profile C home screen or non-lesson tabs.
     Plays at most 2 quiet nudges (~3.5s, then ~4.2s later, peak ~-30 dBFS) and then stops
     completely until the learner interacts or a new lesson voice clip plays. */

  function isProfileCLessonActive() {
    try {
      if (!document.body || !document.body.classList.contains("ll-teen")) return false;
      var gate = document.getElementById("profile-gate");
      if (gate && !gate.hidden) return false;
      if (!document.body.classList.contains("ll-overlay-open")) return false;
      var ov = document.getElementById("ll-overlay");
      if (!ov || ov.hidden) return false;
      var body = document.getElementById("ll-obody");
      if (!body) return false;
      return !!(body.querySelector("#ny-creator-wrap, .ny-lsn, .hs"));
    } catch (e) { return false; }
  }

  function hasActiveVoice() {
    var playing = false;
    activeAudios.forEach(function (el) {
      if (el && !el.paused && !el.ended) playing = true;
      else activeAudios.delete(el);
    });
    return playing;
  }

  function armIdleChime(delayMs, resetCount) {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (resetCount) idleNudgeCount = 0;
    if (!isProfileCLessonActive()) { idleNudgeCount = 0; return; }
    if (idleNudgeCount >= MAX_IDLE_NUDGES) return;
    var wait = typeof delayMs === "number" ? delayMs : (idleNudgeCount === 0 ? FIRST_IDLE_MS : SECOND_IDLE_MS);
    idleTimer = setTimeout(function () {
      idleTimer = null;
      if (!isProfileCLessonActive()) { idleNudgeCount = 0; return; }
      if (idleNudgeCount >= MAX_IDLE_NUDGES) return;
      if (hasActiveVoice()) {
        armIdleChime(1000, false);
        return;
      }
      var minQuiet = idleNudgeCount === 0 ? (FIRST_IDLE_MS - 150) : (SECOND_IDLE_MS - 150);
      var quietFor = Date.now() - lastAudioActivityAt;
      if (quietFor < minQuiet) {
        armIdleChime(Math.max(200, minQuiet - quietFor + 50), false);
        return;
      }
      idleNudgeCount++;
      playTransitionChime("idle");
      if (idleNudgeCount < MAX_IDLE_NUDGES) {
        armIdleChime(SECOND_IDLE_MS, false);
      }
    }, wait);
  }

  function stopIdleChime() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    idleNudgeCount = 0;
  }

  (function installProfileCAudioActivityTracker() {
    try {
      if (window.__pcIdleTrackerInstalled) return;
      window.__pcIdleTrackerInstalled = true;
      var origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        var el = this;
        try {
          if (isProfileCLessonActive()) {
            activeAudios.add(el);
            lastAudioActivityAt = Date.now();
            idleNudgeCount = 0;
            if (!el.__pcTracked) {
              el.__pcTracked = true;
              el.addEventListener("playing", function () {
                if (isProfileCLessonActive()) {
                  activeAudios.add(el);
                  lastAudioActivityAt = Date.now();
                  idleNudgeCount = 0;
                }
              });
              var onQuiet = function () {
                activeAudios.delete(el);
                lastAudioActivityAt = Date.now();
                if (!hasActiveVoice() && isProfileCLessonActive()) armIdleChime(FIRST_IDLE_MS, true);
              };
              el.addEventListener("ended", onQuiet);
              el.addEventListener("pause", onQuiet);
              el.addEventListener("error", onQuiet);
            }
            armIdleChime(FIRST_IDLE_MS, false);
          }
        } catch (e) {}
        var res = origPlay.apply(this, arguments);
        if (res && typeof res.then === "function") {
          res.then(null, function () {
            activeAudios.delete(el);
            if (!hasActiveVoice() && isProfileCLessonActive() && !idleTimer && idleNudgeCount < MAX_IDLE_NUDGES) {
              armIdleChime(FIRST_IDLE_MS, false);
            }
          });
        }
        return res;
      };
      ["pointerdown", "click", "keydown"].forEach(function (evName) {
        document.addEventListener(evName, function () {
          if (!isProfileCLessonActive()) { stopIdleChime(); return; }
          /* Learner interacted inside an active lesson: reset nudge cap for the next idle stretch,
             and re-arm if a previous 2-nudge cycle had already stopped. */
          idleNudgeCount = 0;
          if (!hasActiveVoice() && !idleTimer) armIdleChime(FIRST_IDLE_MS, false);
        }, true);
      });
    } catch (e) {}
  })();

  function hasRecordedClip(file) {
    var f = String(file || "").replace(/^assets\/voice\//, "");
    if (!f) return false;
    if (/^pc-/.test(f)) {
      var base = f.replace(/\.mp3$/i, "");
      return !!(window.HOOT_HAVE && window.HOOT_HAVE[base]);
    }
    return true;
  }
  function playClip(file, fallback) {
    if (!lilyClipOk(file) || !hasRecordedClip(file)) {
      if (fallback) playClip(fallback);
      return;
    }
    try {
      if (!voiceEl) voiceEl = new Audio();
      voiceEl.onended = voiceEl.onerror = null;
      try { voiceEl.pause(); } catch (e) {}
      voiceEl.src = "assets/voice/" + file;
      try { (window.__pcVoiceLog = window.__pcVoiceLog || []).push(file); } catch (e) {}
      voiceEl.onerror = function () { if (fallback) playClip(fallback); };
      var p = voiceEl.play();
      if (p && p.catch) p.catch(function () { if (fallback) playClip(fallback); });
    } catch (e) { if (fallback) playClip(fallback); }
  }
  function stopClip() {
    if (!voiceEl) return;
    try { voiceEl.pause(); } catch (e) {}
  }

  function greetWord(hr) {
    if (hr == null) {
      try {
        hr = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date()));
      } catch (e) {
        hr = new Date().getHours();
      }
    }
    if (hr < 5 || hr >= 22) return "Hello";
    if (hr < 12) return "Good morning";
    if (hr < 17) return "Good afternoon";
    return "Good evening";
  }

  /* ---------- Struggle memory ---------- */
  function loadStruggles() {
    try { return JSON.parse(localStorage.getItem(STRUGGLE_KEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function saveStruggles(d) {
    try { localStorage.setItem(STRUGGLE_KEY, JSON.stringify(d)); } catch (e) {}
  }
  function noteStruggle(lesson, detail) {
    if (!lesson) return;
    var k = kid(), d = loadStruggles(), arr = Array.isArray(d[k]) ? d[k] : [];
    var id = lesson.id || lesson.lessonId || "";
    var title = lesson.title || lesson.lessonTitle || "Review";
    var found = null;
    arr.forEach(function (x) { if (x.id === id) found = x; });
    if (found) {
      found.count = (found.count || 1) + 1;
      found.at = Date.now();
      if (detail) found.detail = detail;
    } else {
      arr.unshift({
        id: id,
        title: title,
        course: lesson.course || "",
        std: lesson.std || "",
        detail: detail || "",
        count: 1,
        at: Date.now()
      });
    }
    d[k] = arr.slice(0, 16);
    saveStruggles(d);
  }
  function getStruggles() {
    var d = loadStruggles();
    return Array.isArray(d[kid()]) ? d[kid()] : [];
  }
  function clearStruggle(id) {
    var k = kid(), d = loadStruggles(), arr = Array.isArray(d[k]) ? d[k] : [];
    d[k] = arr.filter(function (x) { return x.id !== id; });
    saveStruggles(d);
  }

  /* ---------- Deeper teaching notes. Original learn sentences stay so existing std-*-learn clips still match. ---------- */
  var TEACH = {
    "m7-unit-rate": [
      "A unit rate answers one question: how much for exactly one? If 6 tickets cost $42, the unit rate is the price of 1 ticket.",
      "Worked example: 6 tickets cost $42. Divide the total cost by the number of tickets: 42 ÷ 6 = 7. The unit rate is $7 per ticket.",
      "Check: 7 × 6 = 42, so the unit rate rebuilds the original total. If you multiplied 42 × 6, you went the wrong direction.",
      "Same idea for speed: 180 miles in 3 hours is 180 ÷ 3 = 60 miles per hour."
    ],
    "m7-proportional": [
      "A relationship is proportional when every y is the same multiple of its x. That multiple is k, and the equation is y = kx.",
      "Worked example: (2, 6), (4, 12), (5, 15). 6 ÷ 2 = 3, 12 ÷ 4 = 3, 15 ÷ 5 = 3. Every ratio is 3, so it is proportional and k = 3.",
      "If even one pair gives a different quotient, the table is not proportional. A graph of a proportional relationship is a straight line through the origin."
    ],
    "m7-percent-of": [
      "Percent means per hundred. 25% = 25/100 = 0.25. To find a percent of a number, change the percent to a decimal and multiply.",
      "Worked example: 25% of 80. 0.25 × 80 = 20. Another path: 10% of 80 is 8, so 25% is two tens and a half of a ten: 8 + 8 + 4 = 20.",
      "Common mix-up: multiplying by 25 instead of 0.25. Always divide the percent by 100 first."
    ],
    "m7-tax-tip-discount": [
      "A discount takes a percent off the price. Tax and tip add a percent on. First find the percent of the price, then subtract or add.",
      "Worked example: a $40 jacket is 25% off. 0.25 × 40 = 10, so $10 comes off. Sale price = 40 − 10 = $30.",
      "Worked example: a $40 meal with 8% tax. 0.08 × 40 = 3.20. Total = 40 + 3.20 = $43.20.",
      "If you stop after finding the discount or tax amount, you answered the first step, not the final price."
    ],
    "m7-percent-change": [
      "Percent change = (amount of change ÷ original amount) × 100. The original amount is where you started.",
      "Worked example: a price goes from $50 to $40. Change = 10. 10 ÷ 50 = 0.20. 0.20 × 100 = 20% decrease.",
      "Do not divide by the new price. 10 ÷ 40 = 25%, which answers a different question."
    ],
    "m7-int-add": [
      "On a number line, adding a positive moves right and adding a negative moves left. Subtracting means adding the opposite.",
      "Worked example: 3 − (−5). Subtracting −5 is the same as adding 5, so 3 + 5 = 8.",
      "Worked example: −4 + (−3). Start at −4 and move 3 left: −7. Same signs keep the sign and add the sizes."
    ],
    "m7-int-mul": [
      "Multiply or divide the sizes first, then decide the sign. Same signs make a positive. Different signs make a negative.",
      "Worked example: (−6) × 4 = −24, because the signs are different. (−6) × (−4) = 24, because the signs are the same.",
      "Check division by multiplying back: if −24 ÷ 4 = −6, then −6 × 4 should return −24."
    ],
    "m7-rationals": [
      "Rational numbers include signed fractions and decimals. The integer sign rules still apply.",
      "Worked example: −1.5 + 0.7. Different signs: subtract the sizes, 1.5 − 0.7 = 0.8, and keep the sign of the larger size: −0.8.",
      "Worked example: −3/8 + 5/8. Same denominator, so add numerators: −3 + 5 = 2, answer 2/8 = 1/4."
    ],
    "m7-like-terms": [
      "Like terms have the same variable part. 3x and 5x are like terms. 3x and 5 are not.",
      "Worked example: 4x + 7 − 2x + 3. Combine x-terms: 4x − 2x = 2x. Combine numbers: 7 + 3 = 10. Result: 2x + 10.",
      "You cannot add 2x and 10 into one term. They stay side by side."
    ],
    "m7-distribute": [
      "a(x + b) means a groups of (x + b). Multiply a by every term inside the parentheses.",
      "Worked example: 3(x + 4) = 3·x + 3·4 = 3x + 12.",
      "Worked example: −2(x − 5) = −2·x + (−2)·(−5) = −2x + 10. A negative times a negative is positive."
    ],
    "m7-two-step": [
      "Undo operations in reverse order. First undo addition or subtraction, then undo multiplication or division. Keep both sides balanced.",
      "Worked example: 3x + 5 = 20. Subtract 5: 3x = 15. Divide by 3: x = 5. Check: 3·5 + 5 = 20.",
      "If you stop at 3x = 15, you found the first step. Divide both sides by 3 to finish."
    ],
    "m7-inequality": [
      "Solve an inequality like an equation, with one extra rule: multiplying or dividing by a negative flips the inequality sign.",
      "Worked example: −2x + 3 > 9. Subtract 3: −2x > 6. Divide by −2 and flip: x < −3.",
      "The flip happens only when you multiply or divide by a negative, not when you add or subtract."
    ],
    "m7-circles": [
      "Circumference is the distance around: C = 2πr. Area is the space inside: A = πr². Use π ≈ 3.14 and round to the nearest tenth when asked.",
      "The radius goes from the center to the edge. The diameter goes all the way across and is twice the radius.",
      "Worked example: radius 5 cm. C = 2 × 3.14 × 5 = 31.4 cm. A = 3.14 × 5 × 5 = 78.5 cm².",
      "If the problem gives a diameter of 10 cm, the radius is 5 cm. Using 10 as r makes the answer too large."
    ],
    "m7-scale": [
      "A scale tells how a map length stands for a real length. If 1 cm = 5 km, every centimeter on the map is 5 km in real life.",
      "Worked example: towns are 3.5 cm apart on a map where 1 cm = 5 km. Real distance = 3.5 × 5 = 17.5 km.",
      "Multiply map distance by the scale number. Dividing would shrink the real world, which is the wrong direction."
    ],
    "m7-angles": [
      "Complementary angles add to 90°. Supplementary angles add to 180°. Vertical angles, across from each other where two lines cross, are equal.",
      "Worked example: complementary to 35° is 90 − 35 = 55°. Supplementary to 35° is 180 − 35 = 145°.",
      "If the angles are vertical, do not subtract. The other angle is the same measure."
    ],
    "m7-prism-volume": [
      "Volume fills the inside of a rectangular prism: V = length × width × height, in cubic units.",
      "Surface area wraps the outside: add the areas of all 6 faces, or use SA = 2(lw + lh + wh), in square units.",
      "Worked example: 4 cm by 3 cm by 2 cm. Volume = 4 × 3 × 2 = 24 cm³. Surface area = 2(12 + 8 + 6) = 52 cm².",
      "Adding the three edges finds neither volume nor surface area."
    ],
    "m7-probability": [
      "Probability = favorable outcomes ÷ total outcomes. It is between 0 (impossible) and 1 (certain).",
      "Worked example: a bag has 3 red, 2 blue, and 5 green marbles. Total = 10. P(red) = 3/10.",
      "You can write 3/10 as 0.3 or 30%. The fraction, decimal, and percent name the same chance."
    ],
    "m7-compound-prob": [
      "A compound event combines two events, such as flipping a coin and rolling a die. If the events are independent, multiply the probabilities.",
      "Worked example: P(heads and a 6) = 1/2 × 1/6 = 1/12.",
      "A tree diagram lists every pair. Count the matching branches, then divide by the total number of branches."
    ],
    "m7-data-stats": [
      "Mean is the average: sum ÷ count. Median is the middle value after you sort. MAD is the average distance from the mean.",
      "Worked example: 4, 7, 7, 9, 13. Mean = 40 ÷ 5 = 8. Median = 7, the third value after sorting.",
      "For MAD, find each distance from the mean, add those distances, then divide by how many values there are. Distances are never negative."
    ],
    "e7-clauses": [
      "A clause has a subject and a verb. A phrase is missing one of them. An independent clause can stand alone. A dependent clause cannot, often because it starts with because, when, if, although, or until.",
      "Worked example: \"because the bus was late\" is a dependent clause. \"Bus\" is the subject and \"was\" is the verb, but \"because\" makes the thought unfinished.",
      "\"After the long game\" is a phrase: no subject-verb pair."
    ],
    "e7-sentence-types": [
      "Simple: one independent clause. Compound: two independent clauses joined by a comma plus and, but, or, so, or by a semicolon. Complex: one independent clause and at least one dependent clause. Compound-complex: two independent clauses plus a dependent clause.",
      "Worked example: \"Although the rain stopped, the field was still muddy.\" The first part is dependent; the second can stand alone. That is complex.",
      "Count subject-verb pairs first, then ask which clauses can stand alone."
    ],
    "e7-modifiers": [
      "A modifier should sit next to the word it describes. A misplaced modifier describes the wrong word. A dangling modifier has no clear word to describe.",
      "Worked example: \"Driving down the road, a deer appeared\" sounds as if the deer was driving. Better: \"While we were driving down the road, we saw a deer.\"",
      "Ask who is doing the action in the opening phrase, then put that person right after the comma."
    ],
    "e7-commas": [
      "Use a comma between coordinate adjectives: adjectives that can switch places and still sound right, or that can take \"and\" between them.",
      "Worked example: \"a calm, clear evening\" works because \"a calm and clear evening\" and \"a clear, calm evening\" both sound right.",
      "Do not put a comma between a number and an adjective: \"three old castles,\" not \"three, old castles.\""
    ],
    "e7-context": [
      "When a word is new, use the nearby words. Writers leave definition clues, example clues, cause-and-effect clues, and contrast clues.",
      "Worked example: \"Unlike his gregarious sister, who loved parties, Malik preferred to stay home.\" \"Unlike\" signals contrast, so gregarious means sociable.",
      "Plug each possible meaning back into the sentence. The right meaning should make the whole sentence sensible."
    ],
    "e7-roots": [
      "Many English words are built from Greek and Latin parts. A root carries the core meaning.",
      "Worked example: bio means life and logy means study of, so biology is the study of living things.",
      "Split the word, name each part, then rebuild the meaning."
    ],
    "e7-figurative": [
      "A simile compares with like or as. A metaphor compares without like or as. Personification gives a human action to something not human. Hyperbole is an extreme exaggeration.",
      "Worked example: \"The classroom was a zoo\" is a metaphor. \"The classroom was like a zoo\" is a simile.",
      "Ask: is there like or as? Is something nonhuman acting human? Is the statement literally impossible on purpose?"
    ],
    "e7-connotation": [
      "Denotation is the dictionary meaning. Connotation is the feeling a word carries: positive, negative, or neutral.",
      "Worked example: \"relaxed\" and \"lazy\" can describe little activity, but relaxed sounds calm while lazy sounds critical.",
      "Choose the word whose feeling matches the writer's attitude."
    ],
    "e7-central-idea": [
      "The central idea is what the whole passage is mostly about, plus why it matters. A detail is only one supporting fact.",
      "Worked example: a passage about bees pollinating crops is mostly about why bees matter for food, not about one fact such as bees carrying pollen.",
      "Test a choice: do the other sentences support it? If a choice is true but covers only one sentence, it is a detail."
    ],
    "e7-evidence": [
      "An inference is a conclusion built from text clues plus what you already know. Evidence is the exact detail that supports it.",
      "Worked example: if a character packs a coat, gloves, and a thermos, you can infer it is cold. The clothing details are the evidence.",
      "The best evidence is specific and comes from the passage, not from a guess the text never supports."
    ],
    "e7-pov": [
      "First person uses I or we. Third person limited stays inside one character's thoughts. Third person omniscient can enter more than one character's mind.",
      "Worked example: \"I opened the letter\" is first person. \"Maya opened the letter and wondered who sent it\" is third person limited if we only know Maya's thoughts.",
      "Look at the pronouns and ask whose thoughts the reader can see."
    ],
    "e7-claims": [
      "A claim is an arguable position. Evidence is a fact, example, or quotation. Reasoning explains how the evidence supports the claim.",
      "Worked example: Claim: later school start times help students. Evidence: a study found 43 more minutes of sleep. Reasoning: extra sleep improves attendance and focus.",
      "A feeling is not evidence. A checkable fact is."
    ],
    "e7-cer-coach": [
      "CER means Claim, Evidence, Reasoning. Answer the question, cite a specific detail from the passage, then explain how that detail proves the claim.",
      "Use bridge words such as because, this shows, or therefore so the reader can see the connection.",
      "A complete Grade 7 CER has all three parts in complete sentences."
    ],
    "s7-cells": [
      "The cell is the smallest unit of life. Organelles are cell parts with jobs: the nucleus holds DNA, mitochondria release energy, and the cell membrane controls what enters and leaves.",
      "Plant cells also have a cell wall, chloroplasts, and a large vacuole. Animal cells do not have those three.",
      "Cell theory: all living things are made of cells, and new cells come from existing cells."
    ],
    "s7-body": [
      "Organ systems work together. The circulatory system moves blood, the respiratory system brings in oxygen, the digestive system breaks down food, and the nervous system sends signals.",
      "Worked example: when you run, nerves signal muscles, lungs breathe faster, and the heart pumps faster to deliver oxygen.",
      "Name the job in the question, then pick the system that does that job."
    ],
    "s7-photo": [
      "Photosynthesis uses light, carbon dioxide, and water to make sugar and oxygen. It happens in chloroplasts.",
      "Cellular respiration happens in plants and animals. Cells use oxygen to break down sugar and release usable energy, carbon dioxide, and water.",
      "The products of one process are the starting materials of the other."
    ],
    "s7-ecosystems": [
      "Producers make food, consumers eat other organisms, and decomposers recycle nutrients. Food-web arrows show energy moving from what is eaten to what eats it.",
      "Only about 10% of energy passes to the next level, so there are fewer organisms at the top.",
      "If one population changes, the rest of the web can change too."
    ],
    "s7-matter": [
      "Atoms join to make molecules. An element has one kind of atom. A compound has two or more elements chemically joined.",
      "A physical change keeps the same substance, such as ice melting. A chemical change makes a new substance, such as wood burning.",
      "In a closed system, mass stays the same because atoms are rearranged, not created or destroyed."
    ],
    "s7-earth": [
      "Earth's outer layer is broken into tectonic plates. Earthquakes, volcanoes, and mountains are common where plates meet.",
      "Igneous rock forms from cooled melted rock. Sedimentary rock forms from pressed layers of sediment. Metamorphic rock forms under heat and pressure.",
      "Weathering breaks rock down. Erosion moves the broken pieces."
    ],
    "s7-weather": [
      "The water cycle moves water through evaporation, condensation, precipitation, and collection. The sun supplies the energy.",
      "Weather is day-to-day conditions. Climate is the long-term pattern. Air pressure, fronts, and moisture shape storms.",
      "A barometer measures air pressure. Cumulonimbus clouds often bring thunderstorms."
    ],
    "s7-experiments": [
      "A fair test changes one independent variable and keeps other conditions the same. The dependent variable is what you measure.",
      "A control group gives you something to compare against. Repeating trials makes results less likely to be due to chance.",
      "A hypothesis is a testable prediction, not a guess you refuse to check."
    ],
    "s7-heredity": [
      "Genes are segments of DNA that help determine traits. Offspring inherit genes from their parents.",
      "A Punnett square shows possible gene combinations. Some traits are dominant, some recessive.",
      "Mutations can change DNA. Over many generations, helpful traits can become more common in a population."
    ],
    "s7-forces": [
      "A force is a push or pull. Balanced forces do not change motion. Unbalanced forces change speed or direction.",
      "Newton's first law: an object stays at rest or in constant motion unless an unbalanced force acts. Friction opposes sliding. Gravity pulls objects toward Earth.",
      "Speed = distance ÷ time. Acceleration is a change in speed or direction."
    ],
    "s7-energy": [
      "Kinetic energy is energy of motion. Potential energy is stored energy, such as a raised object or stretched spring.",
      "Thermal energy moves from warmer objects to cooler ones by conduction, convection, or radiation.",
      "Insulators such as wool slow heat flow. Conductors such as metals let heat move quickly."
    ],
    "s7-space": [
      "Earth rotates once a day, which causes day and night, and revolves around the sun once a year. The tilt of Earth's axis causes the seasons.",
      "Moon phases happen because we see different amounts of the Moon's sunlit half. A solar eclipse happens when the Moon blocks the sun. A lunar eclipse happens when Earth's shadow falls on the Moon.",
      "Gravity holds planets in orbit and, with the Moon's pull, causes ocean tides. Seasons are not caused by Earth's distance from the sun."
    ],
    "ss7-native": [
      "The Haudenosaunee united the Mohawk, Oneida, Onondaga, Cayuga, and Seneca. The Tuscarora joined later, making six nations.",
      "They lived in longhouses, grew the Three Sisters (corn, beans, and squash), and governed under the Great Law of Peace. Clan mothers chose leaders.",
      "Algonquian peoples such as the Lenape lived along the lower Hudson and on Long Island. Geography shaped food, travel, and homes."
    ],
    "ss7-colonies": [
      "Jamestown was founded in 1607. The Pilgrims reached Plymouth in 1620. The Dutch founded New Netherland, with New Amsterdam on Manhattan.",
      "In 1664 the English took New Netherland and renamed it New York. Colonial regions had different economies.",
      "The Southern plantation economy came to depend on the labor of enslaved Africans. Early self-government included the House of Burgesses and the Mayflower Compact."
    ],
    "ss7-road-rev": [
      "After the French and Indian War, Britain taxed the colonies. Colonists protested taxation without representation.",
      "Order to remember: Stamp Act (1765), Boston Massacre (1770), Boston Tea Party (1773), Lexington and Concord (1775), Declaration of Independence (1776).",
      "The Declaration, written mainly by Thomas Jefferson, said people have rights to life, liberty, and the pursuit of happiness."
    ],
    "ss7-rev-war": [
      "Patriots supported independence. Loyalists stayed loyal to the king. George Washington commanded the Continental Army.",
      "Saratoga in New York (1777) was the turning point because it convinced France to join the American side. Valley Forge was a hard winter, not a battle.",
      "The British surrendered at Yorktown in 1781. The Treaty of Paris in 1783 recognized American independence."
    ],
    "ss7-constitution": [
      "The Articles of Confederation left Congress too weak to tax, with no president and no national courts. Shays' Rebellion showed the danger.",
      "In 1787 delegates wrote the Constitution in Philadelphia. The Great Compromise created a Senate with equal votes and a House based on population.",
      "Anti-Federalists wanted a Bill of Rights, added as the first ten amendments in 1791. New York ratified in 1788."
    ],
    "ss7-government": [
      "Congress makes laws, the President carries them out, and the courts interpret them. Checks and balances keep any one branch from holding all the power.",
      "The President can veto a bill. Congress can override a veto with two-thirds of each house. Courts can rule a law unconstitutional.",
      "Federalism splits power between the national government and the states. Each state has two senators."
    ],
    "ss7-expansion": [
      "The Louisiana Purchase (1803) doubled the nation's size. The Erie Canal opened in 1825 and made shipping across New York faster and cheaper.",
      "Westward expansion brought conflict, including forced removal of Native nations on the Trail of Tears.",
      "Reform movements included abolition and the Seneca Falls Convention of 1848, organized by Elizabeth Cady Stanton and Lucretia Mott."
    ],
    "ss7-civil-war": [
      "The central cause was slavery and whether it could spread west. After Lincoln's election, Southern states seceded. Fighting began at Fort Sumter in 1861.",
      "The Emancipation Proclamation (1863) declared enslaved people in rebelling states free. Gettysburg (1863) was a turning point.",
      "Lee surrendered at Appomattox in 1865. The 13th Amendment abolished slavery. New York City saw deadly draft riots in 1863."
    ]
  };

  var NY_DUPES = {
    "Main idea & citing evidence": 1,
    "Argument writing: claim, evidence, reasoning": 1,
    "Unit rates: the price of ONE": 1,
    "Negative numbers on the number line": 1,
    "Two-step equations: unwrap x": 1,
    "Photosynthesis: matter & energy in plants": 1,
    "Ecosystems: the Hudson River food web": 1,
    "From the Articles to the Constitution": 1,
    "Percents: tax, tip & discounts": 1,
    "Circles: around & inside": 1,
    "Context clues & word roots": 1,
    "The water cycle": 1,
    "Cells: building blocks of life": 1,
    "The American Revolution": 1,
    "The Erie Canal & a growing New York": 1
  };

  function teachFor(lesson) {
    if (!lesson) return [];
    if (lesson.teach && lesson.teach.length) return lesson.teach;
    return TEACH[lesson.id] || [];
  }
  function teachClip(lesson) {
    return lesson && lesson.id ? "std-" + lesson.id + "-learn1.mp3" : "";
  }
  function teachClips(lesson) {
    if (!lesson || !lesson.id) return [];
    return ["std-" + lesson.id + "-learn1.mp3", "std-" + lesson.id + "-learn2.mp3", "std-" + lesson.id + "-vocab.mp3"];
  }
  function isNyDuplicate(title) { return !!NY_DUPES[title]; }
  function displayTag(tag) {
    if (tag === "Maths") return "Math";
    return tag;
  }
  function blurbFor(lesson, fallback) {
    if (!lesson) return fallback || "";
    var teach = teachFor(lesson);
    if (teach[0]) return teach[0];
    if (lesson.vocab) return lesson.vocab;
    if (lesson.learn && lesson.learn[0]) return lesson.learn[0];
    return fallback || "";
  }

  /* ---------- Homework solver: Grade 7 patterns only ---------- */
  function firstMatch(re, text) { return re.exec(text); }
  function nlist(text) {
    return (String(text).match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
  }

  function solveHomework(raw) {
    var text = String(raw || "").trim();
    var low = text.toLowerCase();
    if (!text) return { ok: false, kind: "empty", title: "Type a problem", steps: ["Paste or type the homework problem, including the numbers."] };

    var guidedFirst = guideHomework(text, low);
    if (guidedFirst) return guidedFirst;

    var m = firstMatch(/(-?\d+(?:\.\d+)?)\s*%\s*of\s*(-?\d+(?:\.\d+)?)/i, text);
    if (m) {
      var p = +m[1], n = +m[2], ans = r2(p * n / 100);
      return done("percent-of", "Percent of a number", "7.RP.3", "m7-percent-of",
        [p + "% = " + (p / 100), (p / 100) + " × " + n + " = " + ans, "Answer: " + ans],
        ans);
    }

    m = firstMatch(/\$?\s*(\d+(?:\.\d+)?).{0,48}?(\d+(?:\.\d+)?)\s*%\s*(off|discount)/i, text)
      || firstMatch(/(\d+(?:\.\d+)?)\s*%\s*(off|discount).{0,48}?\$?\s*(\d+(?:\.\d+)?)/i, text);
    if (m && /off|discount/.test(low)) {
      var price, pct;
      if (m[3] && /off|discount/.test(m[2])) { pct = +m[1]; price = +m[3]; }
      else { price = +m[1]; pct = +m[2]; }
      var off = r2(price * pct / 100), sale = r2(price - off);
      return done("discount", "Discount", "7.RP.3", "m7-tax-tip-discount",
        [pct + "% of " + money(price) + " = " + money(off), money(price) + " − " + money(off) + " = " + money(sale), "Sale price: " + money(sale)],
        sale);
    }

    if (/tax/.test(low) && nlist(text).length >= 2) {
      var taxNums = nlist(text);
      var priceT = taxNums[0], pctT = taxNums[1];
      if (/%/.test(text) && taxNums[0] <= 30 && taxNums[1] > 30) { pctT = taxNums[0]; priceT = taxNums[1]; }
      if (!isFinite(priceT) || !isFinite(pctT)) { priceT = taxNums[0]; pctT = taxNums[1]; }
      var tax = r2(priceT * pctT / 100), totT = r2(priceT + tax);
      return done("tax", "Sales tax", "7.RP.3", "m7-tax-tip-discount",
        [pctT + "% of " + money(priceT) + " = " + money(tax), money(priceT) + " + " + money(tax) + " = " + money(totT), "Total: " + money(totT)],
        totT);
    }

    m = firstMatch(/\$?\s*(\d+(?:\.\d+)?).{0,48}?(\d+(?:\.\d+)?)\s*%\s*tip/i, text);
    if (m && /tip/.test(low)) {
      var priceP = +m[1], pctP = +m[2], tip = r2(priceP * pctP / 100), totP = r2(priceP + tip);
      return done("tip", "Tip", "7.RP.3", "m7-tax-tip-discount",
        [pctP + "% of " + money(priceP) + " = " + money(tip), money(priceP) + " + " + money(tip) + " = " + money(totP), "Total with tip: " + money(totP)],
        totP);
    }

    if (/from\s*\$?\d/.test(low) && /to\s*\$?\d/.test(low) && /percent|%|increase|decrease/.test(low)) {
      var ns = nlist(text);
      if (ns.length >= 2 && ns[0] !== 0) {
        var a0 = ns[0], b0 = ns[1], diff = r2(Math.abs(b0 - a0)), pctC = r2(diff / Math.abs(a0) * 100);
        var dir = b0 >= a0 ? "increase" : "decrease";
        return done("percent-change", "Percent change", "7.RP.3", "m7-percent-change",
          ["Change = " + diff, diff + " ÷ " + a0 + " = " + r2(diff / a0), "Percent " + dir + ": " + pctC + "%"],
          pctC);
      }
    }

    m = firstMatch(/(-?\d+(?:\.\d+)?)\s*(miles|km|kilometers).{0,24}?(-?\d+(?:\.\d+)?)\s*(hours|hrs|hour)/i, text)
      || firstMatch(/(-?\d+(?:\.\d+)?)\s*(hours|hrs).{0,24}?(-?\d+(?:\.\d+)?)\s*(miles|km)/i, text);
    if (m || (/per hour|mph|unit rate|miles per/.test(low) && nlist(text).length >= 2)) {
      var dist, hrs;
      if (m && /hour/.test(m[2])) { hrs = +m[1]; dist = +m[3]; }
      else if (m) { dist = +m[1]; hrs = +m[3]; }
      else { dist = nlist(text)[0]; hrs = nlist(text)[1]; }
      if (hrs) {
        var rate = r2(dist / hrs);
        return done("unit-rate", "Unit rate", "7.RP.1", "m7-unit-rate",
          ["Unit rate = total ÷ how many", dist + " ÷ " + hrs + " = " + rate, "Answer: " + rate + " per 1"],
          rate);
      }
    }

    m = firstMatch(/(\d+(?:\.\d+)?)\s+\w+.{0,20}?(cost|for)\s*\$?\s*(\d+(?:\.\d+)?)/i, text);
    if (m && /each|one|unit|per/.test(low)) {
      var count = +m[1], total = +m[3], each = r2(total / count);
      return done("unit-price", "Unit price", "7.RP.1", "m7-unit-rate",
        ["Price of one = total ÷ number of items", total + " ÷ " + count + " = " + each, "Answer: " + money(each) + " each"],
        each);
    }

    m = firstMatch(/(-?\d*)\s*x\s*([+-]\s*\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)/i, text.replace(/−/g, "-"));
    if (m) {
      var coef = m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : +m[1];
      var add = +String(m[2]).replace(/\s/g, "");
      var right = +m[3];
      if (coef !== 0) {
        var after = r2(right - add), x = r2(after / coef);
        return done("two-step", "Two-step equation", "7.EE.4", "m7-two-step",
          ["Undo the " + (add >= 0 ? "+" : "−") + " first: " + coef + "x = " + after, "Divide both sides by " + coef + ": x = " + x, "Check: " + coef + "·" + x + (add >= 0 ? " + " : " − ") + Math.abs(add) + " = " + right],
          x);
      }
    }

    m = firstMatch(/(-?\d+(?:\.\d+)?)\s*x\s*=\s*(-?\d+(?:\.\d+)?)/i, text);
    if (m && +m[1] !== 0) {
      var x1 = r2(+m[2] / +m[1]);
      return done("one-step", "One-step equation", "7.EE.4", "m7-two-step",
        ["Divide both sides by " + m[1], "x = " + m[2] + " ÷ " + m[1] + " = " + x1, "Answer: x = " + x1],
        x1);
    }

    if (/circle|circumference|area|radius|diameter/.test(low) && nlist(text).length) {
      var given = nlist(text)[0];
      var radius = /diameter/.test(low) ? given / 2 : given;
      var wantArea = /area/.test(low) && !/circumference/.test(low);
      var val = wantArea ? r1(3.14 * radius * radius) : r1(2 * 3.14 * radius);
      var stepsC = [];
      if (/diameter/.test(low)) stepsC.push("Radius = diameter ÷ 2 = " + given + " ÷ 2 = " + radius);
      else stepsC.push("Radius = " + radius);
      stepsC.push(wantArea ? "Area = 3.14 × " + radius + " × " + radius + " = " + r2(3.14 * radius * radius) : "Circumference = 2 × 3.14 × " + radius + " = " + r2(2 * 3.14 * radius));
      stepsC.push("Nearest tenth: " + val);
      return done("circle", wantArea ? "Circle area" : "Circumference", "7.G.4", "m7-circles", stepsC, val);
    }

    m = firstMatch(/1\s*cm\s*=\s*(\d+(?:\.\d+)?)\s*km.{0,40}?(\d+(?:\.\d+)?)\s*cm/i, text);
    if (m) {
      var real = r2(+m[2] * +m[1]);
      return done("scale", "Scale drawing", "7.G.1", "m7-scale",
        ["Real distance = map distance × scale", m[2] + " × " + m[1] + " = " + real, "Answer: " + real + " km"],
        real);
    }

    m = firstMatch(/(complementary|supplementary|vertical).{0,40}?(\d+(?:\.\d+)?)/i, text);
    if (m) {
      var ang = +m[2], kind = m[1].toLowerCase();
      var other = kind === "vertical" ? ang : kind === "complementary" ? 90 - ang : 180 - ang;
      return done("angle", "Angle pairs", "7.G.5", "m7-angles",
        [kind === "vertical" ? "Vertical angles are equal" : kind + " angles add to " + (kind === "complementary" ? 90 : 180),
          kind === "vertical" ? "Other angle = " + ang + "°" : (kind === "complementary" ? 90 : 180) + " − " + ang + " = " + other,
          "Answer: " + other + "°"],
        other);
    }

    m = firstMatch(/(-?\d+(?:\.\d+)?)\s*([+\-−×x*÷/])\s*\(?\s*(-?\d+(?:\.\d+)?)\s*\)?/, text.replace(/−/g, "-"));
    if (m && !/x/.test(low.replace(/×/g, ""))) {
      var A = +m[1], B = +m[3], op = m[2], V;
      if (op === "+") V = A + B;
      else if (op === "-" ) V = A - B;
      else if (op === "×" || op === "x" || op === "*") V = A * B;
      else if (B !== 0) V = A / B;
      if (V != null && isFinite(V)) {
        V = Math.round(V * 1000) / 1000;
        return done("integer", "Integer or decimal operation", "7.NS.1", "m7-int-add",
          ["Compute " + A + " " + op + " " + B, "Watch the signs.", "Answer: " + V],
          V);
      }
    }

    var guided = guideHomework(text, low);
    if (guided) return guided;

    var topic = matchTopic(low);
    if (topic) {
      return {
        ok: true,
        kind: "guided",
        title: topic.title,
        std: topic.std,
        lessonId: topic.id,
        hints: [topic.method, "Say what the question is asking before you choose an answer.", "Open the matching lesson if you want the full explanation."],
        steps: [
          "Read the question once and underline what it asks you to find.",
          topic.method,
          "Try your answer, then check it against the lesson idea. I will not skip the thinking for you."
        ],
        limit: ""
      };
    }

    return {
      ok: false,
      kind: "limit",
      title: "Let's make the question clearer",
      hints: ["Write the numbers and what you need to find.", "If it is a reading question, paste the sentence with the hard word.", "If it is science or history, name the topic, such as cells or the Constitution."],
      steps: [
        "I can walk you through Grade 7 math, including word problems with more than one step.",
        "I can also guide reading, science, and history questions with hints, then the steps.",
        "Type the question, and I will help you work through it step by step."
      ],
      limit: ""
    };
  }

  function guideHomework(text, low) {
    var bank = [
      { re: /famished|extremely hungry|long trek/, title: "Context clues", std: "7L4a", lessonId: "e7-context", hints: ["Cover the hard word and read the rest of the sentence.", "They ate every crumb, so how did they feel?", "The clue is the result: they ate everything."], steps: ["Find the clue words around famished.", "They ate every crumb after a long trek.", "Famished means extremely hungry."], check: "What clue in the sentence tells you the meaning?" },
      { re: /central idea|main idea|mostly about/, title: "Central idea", std: "7R2", lessonId: "e7-central-idea", hints: ["A detail covers one sentence. The central idea covers the whole passage.", "Ask: what is this mostly about, and why does it matter?", "Cross out choices that are true but too small."], steps: ["Read the whole passage, not just the first sentence.", "Name what every part supports.", "Choose the idea the details prove, not one detail."], check: "Does every sentence support your choice?" },
      { re: /nucleus|organelle|holds the cell.?s dna|dna/, title: "Cells", std: "MS-LS1-1", lessonId: "s7-cells", hints: ["Think of the cell as a factory. Who holds the instructions?", "DNA is the cell's instructions.", "The nucleus holds DNA and controls the cell."], steps: ["Name the job in the question.", "Match that job to one organelle.", "The nucleus holds the cell's DNA."], check: "Which organelle holds DNA?" },
      { re: /photosynth|chloroplast|plants make food/, title: "Photosynthesis", std: "MS-LS1-6", lessonId: "s7-photo", hints: ["Photosynthesis builds sugar. Respiration releases energy from sugar.", "Plants need light, water, and carbon dioxide.", "The products are sugar and oxygen."], steps: ["Decide whether the question is about making food or using food.", "Photosynthesis happens in chloroplasts.", "Plants take in carbon dioxide and water and make sugar and oxygen."], check: "What does photosynthesis produce?" },
      { re: /new amsterdam|dutch colony|new netherland/, title: "Colonial New York", std: "7.2", lessonId: "ss7-colonies", hints: ["The Dutch colony was New Netherland.", "Its capital was on Manhattan.", "The English renamed it New York in 1664."], steps: ["Name the country that first built the colony.", "The Dutch capital on Manhattan was New Amsterdam.", "New Amsterdam later became New York City."], check: "What was New York City called under the Dutch?" },
      { re: /three sisters|haudenosaunee|longhouse/, title: "Native Americans of New York", std: "7.1", lessonId: "ss7-native", hints: ["The Three Sisters were crops grown together.", "They were corn, beans, and squash.", "Haudenosaunee families lived in longhouses."], steps: ["Connect the clue to the people or the crop.", "Corn, beans, and squash were planted together.", "Those three crops are the Three Sisters."], check: "What were the Three Sisters?" },
      { re: /stamp act|no taxation without representation/, title: "Road to revolution", std: "7.3", lessonId: "ss7-road-rev", hints: ["Britain taxed the colonies after the French and Indian War.", "Colonists had no representatives in Parliament.", "The Stamp Act taxed printed paper."], steps: ["Put the cause first: war debt led to new taxes.", "Colonists protested taxation without representation.", "The Stamp Act of 1765 taxed printed paper."], check: "What did the Stamp Act tax?" }
    ];
    for (var i = 0; i < bank.length; i++) {
      if (bank[i].re.test(low)) {
        return { ok: true, kind: "guided", title: bank[i].title, std: bank[i].std, lessonId: bank[i].lessonId, hints: bank[i].hints, steps: bank[i].steps, check: bank[i].check, limit: "" };
      }
    }
    if (/off|discount/.test(low) && /tax/.test(low) && nlist(text).length >= 3) {
      var nums = nlist(text);
      var price = nums[0], offPct = nums[1], taxPct = nums[2];
      if (price < offPct) { price = nums[2]; offPct = nums[0]; taxPct = nums[1]; }
      var off = r2(price * offPct / 100), sale = r2(price - off), tax = r2(sale * taxPct / 100), total = r2(sale + tax);
      return { ok: true, kind: "multistep", title: "Discount, then tax", std: "7.RP.3", lessonId: "m7-tax-tip-discount", ans: total,
        hints: ["Do the discount first. Tax is charged on the sale price, not the original price.", "Find the discount amount, then subtract it from the original price.", "Then find the tax on the sale price and add it."],
        steps: ["The discount is " + offPct + " percent of " + money(price) + ", which is " + money(off) + ".", "Subtract the discount from the original price. The sale price is " + money(sale) + ".", "The tax is " + taxPct + " percent of " + money(sale) + ", which is " + money(tax) + ".", "Add the tax to the sale price. The total is " + money(total) + "."],
        limit: "" };
    }
    if (/whole trip|both parts|altogether/.test(low) && /mile/.test(low) && nlist(text).length >= 4) {
      var n = nlist(text);
      var miles = n[0] + n[2], hours = n[1] + n[3];
      if (hours) {
        var rate = r2(miles / hours);
        return { ok: true, kind: "multistep", title: "Unit rate for the whole trip", std: "7.RP.1", lessonId: "m7-unit-rate", ans: rate,
          hints: ["Add the miles first, then add the hours.", "A unit rate is total miles divided by total hours.", "Do not average the two speeds unless the times are equal."],
          steps: ["Add the miles from both parts of the trip. The total is " + miles + " miles.", "Add the hours from both parts of the trip. The total is " + hours + " hours.", "Divide total miles by total hours. The unit rate is " + rate + " miles per hour."],
          limit: "" };
      }
    }
    return null;
  }

  function done(kind, title, std, lessonId, steps, ans) {
    return {
      ok: true, kind: kind, title: title, std: std, lessonId: lessonId, steps: steps, ans: ans, limit: "",
      hints: [
        "Read what the question asks you to find before you calculate.",
        steps[0] || "Write the first step.",
        "Check the answer by working backward."
      ]
    };
  }

  var TOPICS = [
    { id: "m7-unit-rate", title: "Unit rates", std: "7.RP.1", re: /rate|per |speed|unit price|ticket/, method: "Divide the total by how many to find the amount for one." },
    { id: "m7-circles", title: "Circles", std: "7.G.4", re: /circle|circumference|radius|diameter/, method: "Halve a diameter first. Circumference is 2πr. Area is πr²." },
    { id: "m7-tax-tip-discount", title: "Tax, tip and discount", std: "7.RP.3", re: /tax|tip|discount|sale/, method: "Find the percent of the price, then subtract a discount or add tax or tip." },
    { id: "e7-context", title: "Context clues", std: "7L4a", re: /context|unknown word|vocab/, method: "Use definition, example, cause, or contrast clues around the word." },
    { id: "e7-central-idea", title: "Central idea", std: "7R2", re: /central idea|main idea|summar/, method: "Choose the point the whole passage supports, not one detail." },
    { id: "e7-cer-coach", title: "Argument writing", std: "7W1", re: /cer|claim|argument|evidence/, method: "Write a claim, cite evidence, then explain how the evidence proves the claim." },
    { id: "s7-cells", title: "Cells", std: "MS-LS1-1", re: /cell|organelle|nucleus/, method: "Match the job in the question to the organelle that does it." },
    { id: "s7-photo", title: "Photosynthesis", std: "MS-LS1-6", re: /photosynth|chlorophyll|glucose/, method: "Ask whether the process builds sugar with light or breaks sugar down for energy." },
    { id: "s7-ecosystems", title: "Ecosystems", std: "MS-LS2-1", re: /ecosystem|food web|producer/, method: "Name each organism's role, then follow the energy arrows." },
    { id: "ss7-constitution", title: "Constitution", std: "7.4", re: /constitution|articles|bill of rights/, method: "Match each problem under the Articles to the Constitutional solution." },
    { id: "ss7-road-rev", title: "Road to revolution", std: "7.3", re: /stamp act|tea party|declaration|revolution/, method: "Put the events in cause-and-effect order." },
    { id: "ss7-native", title: "Native Americans of New York", std: "7.1", re: /haudenosaunee|iroquois|lenape|longhouse/, method: "Connect the clue to the nation, home, crop, or government it describes." }
  ];
  function matchTopic(low) {
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].re.test(low)) return TOPICS[i];
    return null;
  }

  function saveHomework(text, result) {
    try {
      var d = JSON.parse(localStorage.getItem(HW_KEY) || "{}") || {};
      var arr = Array.isArray(d[kid()]) ? d[kid()] : [];
      arr.unshift({ text: text, kind: result.kind, title: result.title, at: Date.now(), ok: !!result.ok });
      d[kid()] = arr.slice(0, 12);
      localStorage.setItem(HW_KEY, JSON.stringify(d));
    } catch (e) {}
    if (result.lessonId) noteStruggle({ id: result.lessonId, title: result.title, std: result.std }, "homework");
  }

  function homeworkHtml() {
    return '<section class="ll-card tc-hw" id="tc-hw">' +
      '<p class="tc-kicker">Homework help</p>' +
      "<h2>Stuck on a problem?</h2>" +
      '<p class="hoot-line">Type your homework question. Your tutor will give you a hint first, then walk through the steps with you. Math, reading, science, and history all belong here.</p>' +
      '<form class="tc-hw-form" data-hw="1">' +
      '<label class="cb-lab" for="tc-hw-in">Your problem</label>' +
      '<textarea id="tc-hw-in" name="hw" rows="3" maxlength="400" placeholder="Example: 6 tickets cost $42. What is the price of one ticket?"></textarea>' +
      '<div class="tc-hw-acts"><button type="submit" class="ll-btn pri">Explain it step by step</button>' +
      '<button type="button" class="ll-btn" data-hw-hear="pc-hw-intro.mp3">Hear your tutor</button></div>' +
      "</form>" +
      '<div class="tc-hw-out" id="tc-hw-out" hidden></div>' +
      '<p class="tc-hw-limit">Type the question, including the numbers or the sentence. Your tutor will help you work it out step by step.</p>' +
      "</section>";
  }

  function homeworkResultHtml(result) {
    var steps = (result.steps || []).map(function (s, i) {
      return '<li><b>Step ' + (i + 1) + ".</b> " + esc(s) + "</li>";
    }).join("");
    var hints = (result.hints || []).map(function (h, i) {
      return '<p class="tc-hw-hint" data-hint-i="' + i + '"' + (i ? " hidden" : "") + "><b>Hint " + (i + 1) + ".</b> " + esc(h) + "</p>";
    }).join("");
    var hear = result.ok ? (result.kind === "guided" ? "pc-hw-topic.mp3" : "pc-hw-solved.mp3") : "pc-hw-limit.mp3";
    var hearFb = result.ok ? "std-heres-how.mp3" : "kidc-reteach.mp3";
    return '<div class="tc-hw-card' + (result.ok ? " ok" : "") + '">' +
      "<h3>" + esc(result.title) + (result.std ? ' <small>' + esc(result.std) + "</small>" : "") + "</h3>" +
      (hints ? '<div class="tc-hw-hints">' + hints + '<button type="button" class="ll-btn sm" data-hw-hint="1">Another hint</button></div>' : "") +
      '<details class="tc-hw-steps"><summary>Show the steps</summary><ol>' + steps + "</ol></details>" +
      (result.check ? '<p class="tc-hw-check"><b>Check yourself.</b> ' + esc(result.check) + "</p>" : "") +
      '<div class="tc-hw-acts">' +
      '<button type="button" class="ll-btn" data-hw-hear="' + hear + '" data-hw-fb="' + hearFb + '">Hear your tutor</button>' +
      (result.lessonId ? '<button type="button" class="ll-btn pri" data-hw-lesson="' + esc(result.lessonId) + '">Open the matching lesson</button>' : "") +
      "</div></div>";
  }

  function struggleHtml() {
    var items = getStruggles();
    var vaultN = window.HootStudy && window.HootStudy.getVault ? window.HootStudy.getVault().length : 0;
    if (!items.length && !vaultN) {
      return '<section class="ll-card tc-struggle"><p class="tc-kicker">Review</p><h2>Nothing waiting for review</h2><p class="hoot-line">Miss a quiz question or bring a homework problem, and your tutor will remember it here.</p></section>';
    }
    var rows = items.slice(0, 4).map(function (x) {
      return '<li><b>' + esc(x.title) + "</b><small>" + esc(x.std || "") + (x.count > 1 ? " · missed " + x.count + " times" : "") + "</small>" +
        (x.id ? '<button type="button" class="ll-btn sm" data-hw-lesson="' + esc(x.id) + '">Review</button>' : "") + "</li>";
    }).join("");
    return '<section class="ll-card tc-struggle"><p class="tc-kicker">Review</p><h2>What to practice next</h2>' +
      '<p class="hoot-line">Your tutor remembers topics that were hard, so you can come back to them.</p>' +
      (vaultN ? '<p><button type="button" class="ll-btn pri" data-teen-act="vault">Open Mistake Vault (' + vaultN + ")</button></p>" : "") +
      (rows ? "<ul class=\"tc-struggle-list\">" + rows + "</ul>" : "") +
      '<button type="button" class="ll-btn" data-hw-hear="pc-review-hard.mp3">Hear your tutor</button></section>';
  }

  function progressHtml(paths, lessonDone, lessonsFor) {
    var rows = (paths || []).map(function (p) {
      var ls = lessonsFor(p.id) || [];
      var dn = ls.filter(function (l) { return lessonDone(l.title); }).length;
      var pc = Math.round(100 * dn / Math.max(1, ls.length));
      return '<div class="pp-row"><span class="pp-t">' + esc(p.title) + '</span><span class="pp-bar" role="progressbar" aria-valuenow="' + pc + '" aria-valuemin="0" aria-valuemax="100"><i style="width:' + pc + '%"></i></span><span class="pp-n">' + dn + " / " + ls.length + "</span></div>";
    }).join("");
    return '<section class="ll-card ll-progress"><p class="tc-kicker">Progress</p><h2>Grade 7 subjects</h2>' + rows + "</section>";
  }

  function bindHomework(root) {
    root = root || document;
    var form = root.querySelector("[data-hw='1']");
    if (!form || form._tcBound) return;
    form._tcBound = true;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = (form.querySelector("[name=hw]").value || "").trim();
      var result = solveHomework(text);
      saveHomework(text, result);
      var out = document.getElementById("tc-hw-out");
      if (out) {
        out.hidden = false;
        out.innerHTML = homeworkResultHtml(result);
        try { out.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (err) {}
      }
      var hwClip = result.ok ? (result.kind === "guided" ? "pc-hw-topic.mp3" : "pc-hw-solved.mp3") : "pc-hw-limit.mp3";
      var hwFb = result.ok ? "std-heres-how.mp3" : "kidc-reteach.mp3";
      playClip(hwClip, hwFb);
    });
  }

  document.addEventListener("click", function (e) {
    var hintBtn = e.target && e.target.closest ? e.target.closest("[data-hw-hint]") : null;
    if (hintBtn) {
      var box = hintBtn.closest(".tc-hw-hints");
      var hidden = box ? box.querySelector(".tc-hw-hint[hidden]") : null;
      if (hidden) hidden.hidden = false;
      if (box && !box.querySelector(".tc-hw-hint[hidden]")) hintBtn.hidden = true;
      playTransitionChime("hint");
      return;
    }
    var stepSum = e.target && e.target.closest ? e.target.closest(".tc-hw-steps summary") : null;
    if (stepSum) {
      playTransitionChime("step");
      return;
    }
    var hear = e.target && e.target.closest ? e.target.closest("[data-hw-hear]") : null;
    if (hear) {
      var want = hear.getAttribute("data-hw-hear");
      var fb = hear.getAttribute("data-hw-fb") || (want === "pc-hw-intro.mp3" || want === "pc-review-hard.mp3" ? "kidc-reteach.mp3" : "");
      playClip(want, fb);
      return;
    }
    var les = e.target && e.target.closest ? e.target.closest("[data-hw-lesson]") : null;
    if (les && window.__llOpenHlLesson) {
      var id = les.getAttribute("data-hw-lesson");
      window.__llOpenHlLesson(id);
    }
  });

  window.HootTutorC = {
    greetWord: greetWord,
    playClip: playClip,
    stopClip: stopClip,
    playTransitionChime: playTransitionChime,
    armIdleChime: armIdleChime,
    stopIdleChime: stopIdleChime,
    teachFor: teachFor,
    teachClip: teachClip,
    teachClips: teachClips,
    blurbFor: blurbFor,
    isNyDuplicate: isNyDuplicate,
    displayTag: displayTag,
    solveHomework: solveHomework,
    homeworkHtml: homeworkHtml,
    homeworkResultHtml: homeworkResultHtml,
    bindHomework: bindHomework,
    noteStruggle: noteStruggle,
    getStruggles: getStruggles,
    clearStruggle: clearStruggle,
    struggleHtml: struggleHtml,
    progressHtml: progressHtml
  };
})();
