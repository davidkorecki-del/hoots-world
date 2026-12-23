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
  function gcd(a, b) {
    a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
    while (b) { var t = a % b; a = b; b = t; }
    return a || 1;
  }
  function fmtFrac(num, den) {
    if (den < 0) { num = -num; den = -den; }
    var g = gcd(num, den);
    num = num / g; den = den / g;
    return den === 1 ? String(num) : (num + "/" + den);
  }
  function extractPctAndPrice(text) {
    var pctM = /\b(\d+(?:\.\d+)?)\s*%/.exec(text);
    if (!pctM) return null;
    var pct = +pctM[1];
    var rest = text.slice(0, pctM.index) + " " + text.slice(pctM.index + pctM[0].length);
    var dollarM = /\$\s*(\d+(?:\.\d+)?)/.exec(rest);
    if (dollarM) return { pct: pct, price: +dollarM[1] };
    var numM = /\b(\d+(?:\.\d+)?)\b/.exec(rest);
    if (numM) return { pct: pct, price: +numM[1] };
    return null;
  }
  function parseLinearSide(expr) {
    var s = String(expr || "").replace(/−/g, "-").replace(/\s+/g, "");
    if (!s) return null;
    s = s.replace(/([+-]?\d*(?:\.\d+)?)\(([^()]+)\)/g, function (_, kStr, inner) {
      var k = (kStr === "" || kStr === "+") ? 1 : (kStr === "-" ? -1 : +kStr);
      if (!isFinite(k)) return "BAD";
      var innerParsed = parseLinearSide(inner);
      if (!innerParsed) return "BAD";
      var out = "";
      if (innerParsed.x !== 0) out += (k * innerParsed.x >= 0 ? "+" : "") + (k * innerParsed.x) + "x";
      if (innerParsed.c !== 0) out += (k * innerParsed.c >= 0 ? "+" : "") + (k * innerParsed.c);
      return out || "+0";
    });
    if (s.indexOf("BAD") !== -1 || /[()]/.test(s)) return null;
    var tokens = s.match(/[+-]?[^+-]+/g);
    if (!tokens || tokens.join("") !== s) return null;
    var coefX = 0, constant = 0;
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      var xmFrac = /^([+-]?\d*(?:\.\d+)?)x\/(\d+(?:\.\d+)?)$/i.exec(tok);
      if (xmFrac) {
        var numC = (xmFrac[1] === "" || xmFrac[1] === "+") ? 1 : (xmFrac[1] === "-" ? -1 : +xmFrac[1]);
        var denC = +xmFrac[2];
        if (!denC) return null;
        coefX += numC / denC;
        continue;
      }
      var xm = /^([+-]?\d*(?:\.\d+)?)x$/i.exec(tok);
      if (xm) {
        var c = (xm[1] === "" || xm[1] === "+") ? 1 : (xm[1] === "-" ? -1 : +xm[1]);
        if (!isFinite(c)) return null;
        coefX += c;
        continue;
      }
      if (/^[+-]?\d+(?:\.\d+)?$/.test(tok)) {
        constant += +tok;
        continue;
      }
      return null;
    }
    return { x: coefX, c: constant };
  }
  function solveLinearEquation(text) {
    var cleaned = String(text || "")
      .replace(/−/g, "-")
      .replace(/^\s*(?:please\s+)?(?:solve|find\s+x\s*(?:in|for)?|what\s+is\s+x\s*(?:in|for)?)\s*:?\s*/i, "")
      .replace(/\s*(?:for\s+x)?\s*[?.!]*\s*$/i, "")
      .trim();
    var parts = cleaned.split("=");
    if (parts.length !== 2) return null;
    if (!/x/i.test(cleaned)) return null;
    var L = parseLinearSide(parts[0]);
    var R = parseLinearSide(parts[1]);
    if (!L || !R) return null;
    var coef = L.x - R.x;
    var rhs = R.c - L.c;
    if (Math.abs(coef) < 1e-9) return null;
    var x = Math.round((rhs / coef) * 1000) / 1000;
    var coefDisp = Math.round(coef * 1000) / 1000;
    var rhsDisp = Math.round(rhs * 1000) / 1000;
    var steps = [];
    if (L.c !== 0 || R.x !== 0) {
      steps.push("Collect x terms on one side and constants on the other: " + coefDisp + "x = " + rhsDisp);
    }
    steps.push("Divide both sides by " + coefDisp + ": x = " + rhsDisp + " ÷ " + coefDisp + " = " + x);
    steps.push("Answer: x = " + x);
    var kind = (L.c === 0 && R.x === 0) ? "one-step" : "two-step";
    var title = kind === "one-step" ? "One-step equation" : "Two-step equation";
    return done(kind, title, "7.EE.4", "m7-two-step", steps, x);
  }
  function evalArithExpr(rawExpr) {
    var s = String(rawExpr || "")
      .replace(/−/g, "-").replace(/×/g, "*").replace(/÷/g, "/")
      .replace(/^\s*(?:what\s+is|calculate|compute|evaluate|find)\s+/i, "")
      .replace(/[?.!\s]+$/g, "")
      .replace(/\s+/g, "");
    if (!s || !/^[\d.+\-*/()]+$/.test(s) || !/[+\-*/]/.test(s)) return null;
    var pos = 0;
    function peek() { return s[pos]; }
    function parseExpr() {
      var v = parseTerm();
      if (v === null) return null;
      while (peek() === "+" || peek() === "-") {
        var op = s[pos++];
        var r = parseTerm();
        if (r === null) return null;
        v = op === "+" ? v + r : v - r;
      }
      return v;
    }
    function parseTerm() {
      var v = parseFactor();
      if (v === null) return null;
      while (peek() === "*" || peek() === "/") {
        var op = s[pos++];
        var r = parseFactor();
        if (r === null) return null;
        if (op === "/") {
          if (r === 0) return null;
          v = v / r;
        } else {
          v = v * r;
        }
      }
      return v;
    }
    function parseFactor() {
      if (peek() === "+") { pos++; return parseFactor(); }
      if (peek() === "-") { pos++; var nv = parseFactor(); return nv === null ? null : -nv; }
      if (peek() === "(") {
        pos++;
        var inner = parseExpr();
        if (inner === null || peek() !== ")") return null;
        pos++;
        return inner;
      }
      var m = /^\d+(?:\.\d+)?/.exec(s.slice(pos));
      if (!m) return null;
      pos += m[0].length;
      return +m[0];
    }
    var val = parseExpr();
    if (val === null || pos !== s.length || !isFinite(val)) return null;
    return { expr: s, val: Math.round(val * 1000) / 1000 };
  }

  function solveHomework(raw) {
    var text = String(raw || "").trim();
    var low = text.toLowerCase();
    if (!text) return { ok: false, kind: "empty", title: "Type a problem", steps: ["Paste or type the homework problem, including the numbers."] };

    var guidedFirst = guideHomework(text, low);
    if (guidedFirst) return guidedFirst;

    // 1. Combined discount + tax (e.g. "20% off $50 with 8% tax")
    if (/\b(off|discount|markdown)\b/.test(low) && /\btax\b/.test(low)) {
      var pcts = [];
      var pm, rePct = /\b(\d+(?:\.\d+)?)\s*%/g;
      while ((pm = rePct.exec(text))) pcts.push({ val: +pm[1], idx: pm.index, len: pm[0].length });
      if (pcts.length >= 2) {
        var stripped = text.replace(/\b\d+(?:\.\d+)?\s*%/g, " ");
        var priceM = /\$\s*(\d+(?:\.\d+)?)/.exec(stripped) || /\b(\d+(?:\.\d+)?)\b/.exec(stripped);
        if (priceM) {
          var orig = +priceM[1];
          var discIdx = low.search(/\b(off|discount|markdown)\b/);
          var taxIdx = low.search(/\btax\b/);
          var dPct = Math.abs(pcts[0].idx - discIdx) <= Math.abs(pcts[1].idx - discIdx) ? pcts[0].val : pcts[1].val;
          var tPct = dPct === pcts[0].val ? pcts[1].val : pcts[0].val;
          if (taxIdx < discIdx && pcts[0].idx < taxIdx && pcts[1].idx > taxIdx) { tPct = pcts[0].val; dPct = pcts[1].val; }
          var discAmt = r2(orig * dPct / 100), saleAmt = r2(orig - discAmt);
          var taxAmt = r2(saleAmt * tPct / 100), finalTot = r2(saleAmt + taxAmt);
          return done("discount-tax", "Discount then tax", "7.RP.3", "m7-tax-tip-discount",
            ["Do the discount first. Tax is charged on the sale price.",
              "Subtract the discount from the original price: " + money(orig) + " − " + money(discAmt) + " = " + money(saleAmt),
              "Add the tax to the sale price: " + money(saleAmt) + " + " + money(taxAmt) + " = " + money(finalTot),
              "Final total: " + money(finalTot)],
            finalTot);
        }
      }
    }

    // 2. Percent of a number (word-boundary "of" so "off" never matches)
    var m = firstMatch(/(-?\d+(?:\.\d+)?)\s*%\s*\bof\b\s*\$?\s*(-?\d+(?:\.\d+)?)/i, text);
    if (m) {
      var p = +m[1], n = +m[2], ans = r2(p * n / 100);
      return done("percent-of", "Percent of a number", "7.RP.3", "m7-percent-of",
        [p + "% = " + (p / 100), (p / 100) + " × " + n + " = " + ans, "Answer: " + ans],
        ans);
    }

    // 3. Discount (explicit % token -> pct, remaining $/number -> price)
    if (/\b(off|discount|markdown)\b/.test(low)) {
      var dp = extractPctAndPrice(text);
      if (dp) {
        var off = r2(dp.price * dp.pct / 100), sale = r2(dp.price - off);
        return done("discount", "Discount", "7.RP.3", "m7-tax-tip-discount",
          [dp.pct + "% of " + money(dp.price) + " = " + money(off),
            "Subtract the discount from the original price: " + money(dp.price) + " − " + money(off) + " = " + money(sale),
            "Sale price: " + money(sale)],
          sale);
      }
    }

    // 4. Sales tax (explicit % token -> pct, remaining $/number -> price)
    if (/\btax\b/.test(low)) {
      var tp = extractPctAndPrice(text);
      if (tp) {
        var tax = r2(tp.price * tp.pct / 100), totT = r2(tp.price + tax);
        return done("tax", "Sales tax", "7.RP.3", "m7-tax-tip-discount",
          [tp.pct + "% of " + money(tp.price) + " = " + money(tax),
            money(tp.price) + " + " + money(tax) + " = " + money(totT),
            "Total: " + money(totT)],
          totT);
      }
    }

    // 5. Tip (explicit % token -> pct, remaining $/number -> price)
    if (/\b(tip|gratuity)\b/.test(low)) {
      var tipP = extractPctAndPrice(text);
      if (tipP) {
        var tip = r2(tipP.price * tipP.pct / 100), totP = r2(tipP.price + tip);
        return done("tip", "Tip", "7.RP.3", "m7-tax-tip-discount",
          [tipP.pct + "% of " + money(tipP.price) + " = " + money(tip),
            money(tipP.price) + " + " + money(tip) + " = " + money(totP),
            "Total with tip: " + money(totP)],
          totP);
      }
    }

    // 6. Percent change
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

    // 7. Multi-part trip unit rate (e.g. "120 miles in 2 hours and 180 miles in 3 hours")
    var legs = [];
    var legRe = /(\d+(?:\.\d+)?)\s*(?:miles|mi|km|kilometers)\s*(?:in|for)?\s*(\d+(?:\.\d+)?)\s*(?:hours|hrs|hour|hr)/gi;
    var lm;
    while ((lm = legRe.exec(text))) legs.push({ d: +lm[1], h: +lm[2] });
    if (legs.length >= 2) {
      var totD = legs.reduce(function (a, b) { return a + b.d; }, 0);
      var totH = legs.reduce(function (a, b) { return a + b.h; }, 0);
      if (totH > 0) {
        var avgRate = r2(totD / totH);
        return done("unit-rate", "Average speed (unit rate)", "7.RP.1", "m7-unit-rate",
          ["Add the miles from both parts of the trip: " + legs.map(function (x) { return x.d; }).join(" + ") + " = " + totD,
            "Add the hours from both parts of the trip: " + legs.map(function (x) { return x.h; }).join(" + ") + " = " + totH,
            "Divide the total miles by the total hours: " + totD + " ÷ " + totH + " = " + avgRate + " mph"],
          avgRate);
      }
    }

    // 8. Single-leg unit rate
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

    // 9. Unit price
    m = firstMatch(/(\d+(?:\.\d+)?)\s+\w+.{0,20}?(cost|for)\s*\$?\s*(\d+(?:\.\d+)?)/i, text);
    if (m && /each|one|unit|per/.test(low)) {
      var count = +m[1], total = +m[3], each = r2(total / count);
      return done("unit-price", "Unit price", "7.RP.1", "m7-unit-rate",
        ["Price of one = total ÷ number of items", total + " ÷ " + count + " = " + each, "Answer: " + money(each) + " each"],
        each);
    }

    // 10. Anchored linear equation solver
    var eqRes = solveLinearEquation(text);
    if (eqRes) return eqRes;

    // 11. Geometry: Rectangle & Triangle area BEFORE circle (Circle requires circle|circumference|radius|diameter, NEVER bare "area")
    if (/\brectangle\b/.test(low) && /\barea\b/.test(low) && nlist(text).length >= 2) {
      var rNums = nlist(text);
      var rArea = r2(rNums[0] * rNums[1]);
      return done("rectangle-area", "Rectangle area", "7.G.6", "m7-prism-volume",
        ["Area of a rectangle = length × width", rNums[0] + " × " + rNums[1] + " = " + rArea, "Answer: " + rArea + " square units"],
        rArea);
    }
    if (/\btriangle\b/.test(low) && /\barea\b/.test(low) && nlist(text).length >= 2) {
      var tNums = nlist(text);
      var tArea = r2(0.5 * tNums[0] * tNums[1]);
      return done("triangle-area", "Triangle area", "7.G.6", "m7-prism-volume",
        ["Area of a triangle = ½ × base × height", "0.5 × " + tNums[0] + " × " + tNums[1] + " = " + tArea, "Answer: " + tArea + " square units"],
        tArea);
    }
    if (/\b(circle|circumference|radius|diameter)\b/.test(low) && nlist(text).length) {
      var given = nlist(text)[0];
      var radius = /diameter/.test(low) ? given / 2 : given;
      var wantArea = /\barea\b/.test(low) && !/circumference/.test(low);
      var val = wantArea ? r1(3.14 * radius * radius) : r1(2 * 3.14 * radius);
      var stepsC = [];
      if (/diameter/.test(low)) stepsC.push("Radius = diameter ÷ 2 = " + given + " ÷ 2 = " + radius);
      else stepsC.push("Radius = " + radius);
      stepsC.push(wantArea ? "Area = 3.14 × " + radius + " × " + radius + " = " + r2(3.14 * radius * radius) : "Circumference = 2 × 3.14 × " + radius + " = " + r2(2 * 3.14 * radius));
      stepsC.push("Nearest tenth: " + val);
      return done("circle", wantArea ? "Circle area" : "Circumference", "7.G.4", "m7-circles", stepsC, val);
    }

    // 12. Scale drawing
    m = firstMatch(/1\s*cm\s*=\s*(\d+(?:\.\d+)?)\s*km.{0,40}?(\d+(?:\.\d+)?)\s*cm/i, text);
    if (m) {
      var real = r2(+m[2] * +m[1]);
      return done("scale", "Scale drawing", "7.G.1", "m7-scale",
        ["Real distance = map distance × scale", m[2] + " × " + m[1] + " = " + real, "Answer: " + real + " km"],
        real);
    }

    // 13. Angle pairs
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

    // 14. Fraction operations (anchored so trailing terms are never silently dropped)
    var fracCleaned = text.replace(/−/g, "-")
      .replace(/^\s*(?:what\s+is|calculate|compute|evaluate|simplify|find)\s+/i, "")
      .replace(/[?.!\s]+$/g, "");
    var fm = /^(-?\d+)\s*\/\s*(\d+)\s*([+\-*×x÷/])\s*(-?\d+)\s*\/\s*(\d+)$/i.exec(fracCleaned);
    if (fm) {
      var n1 = +fm[1], d1 = +fm[2], fop = fm[3], n2 = +fm[4], d2 = +fm[5];
      if (d1 !== 0 && d2 !== 0) {
        var rNum, rDen, step1;
        if (fop === "+" || fop === "-") {
          var cd = (d1 * d2) / gcd(d1, d2);
          var a1 = n1 * (cd / d1), a2 = n2 * (cd / d2);
          rNum = fop === "+" ? a1 + a2 : a1 - a2;
          rDen = cd;
          step1 = "Common denominator is " + cd + ": " + a1 + "/" + cd + " " + fop + " " + a2 + "/" + cd + " = " + rNum + "/" + cd;
        } else if (fop === "*" || fop === "×" || fop === "x" || fop === "X") {
          rNum = n1 * n2; rDen = d1 * d2;
          step1 = "Multiply across: (" + n1 + " × " + n2 + ") / (" + d1 + " × " + d2 + ") = " + rNum + "/" + rDen;
        } else if (n2 !== 0) {
          rNum = n1 * d2; rDen = d1 * n2;
          step1 = "Keep, change, flip: " + n1 + "/" + d1 + " × " + d2 + "/" + n2 + " = " + rNum + "/" + rDen;
        }
        if (rNum != null && rDen) {
          var red = fmtFrac(rNum, rDen);
          var dec = Math.round((rNum / rDen) * 1000) / 1000;
          return done("fraction", "Fraction operation", "7.NS.1", "m7-rationals",
            [step1, "Simplify: " + red + " (decimal: " + dec + ")", "Answer: " + red + " (" + dec + ")"],
            dec);
        }
      }
    }

    // 15. Anchored arithmetic expression (safe recursive-descent PEMDAS, never drops trailing terms)
    var arith = evalArithExpr(text);
    if (arith) {
      return done("integer", "Integer or decimal operation", "7.NS.1", "m7-int-add",
        ["Compute " + arith.expr, "Follow order of operations and watch the signs.", "Answer: " + arith.val],
        arith.val);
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

  /* Muse Studio Voice Pack 2026-12-23: exact Lily voice clip map for Homework hints, steps, check & review */
  var PC_HW_LINE_CLIP = {"type your homework question your tutor will give you a hint first then walk through the steps with you math reading science and history all belong here":"pc-hw-intro.mp3","here is the problem one step at a time check each step before you move on":"pc-hw-solved.mp3","i matched this to a lesson open that lesson and i will teach it then check what you understood":"pc-hw-topic.mp3","type the question including the numbers or the sentence your tutor will help you work it out step by step":"pc-hw-limit.mp3","check yourself try one short question before the worked example a miss just means we look again":"pc-check.mp3","these are the topics that were hard let s review them so they stick":"pc-struggle.mp3","miss a quiz question or bring a homework problem and your tutor will remember it here":"pc-review-empty.mp3","your tutor remembers topics that were hard so you can come back to them":"pc-review-hard.mp3","read what the question asks you to find before you calculate":"pc-hw-hint-read.mp3","write the first step":"pc-hw-hint-first.mp3","check the answer by working backward":"pc-hw-hint-back.mp3","do the discount first tax is charged on the sale price not the original price":"pc-hw-discount-first.mp3","add the miles first then add the hours":"pc-hw-miles-first.mp3","a unit rate is total miles divided by total hours":"pc-hw-unit-hours.mp3","do not average the two speeds unless the times are equal":"pc-hw-no-average.mp3","say what the question is asking before you choose an answer":"pc-hw-line-01.mp3","open the matching lesson if you want the full explanation":"pc-hw-line-02.mp3","write the numbers and what you need to find":"pc-hw-line-03.mp3","if it is a reading question paste the sentence with the hard word":"pc-hw-line-04.mp3","if it is science or history name the topic such as cells or the constitution":"pc-hw-line-05.mp3","cover the hard word and read the rest of the sentence":"pc-hw-line-06.mp3","they ate every crumb so how did they feel":"pc-hw-line-07.mp3","the clue is the result they ate everything":"pc-hw-line-08.mp3","a detail covers one sentence the central idea covers the whole passage":"pc-hw-line-09.mp3","ask what is this mostly about and why does it matter":"pc-hw-line-10.mp3","cross out choices that are true but too small":"pc-hw-line-11.mp3","think of the cell as a factory who holds the instructions":"pc-hw-line-12.mp3","dna is the cell s instructions":"pc-hw-line-13.mp3","the nucleus holds dna and controls the cell":"pc-hw-line-14.mp3","photosynthesis builds sugar respiration releases energy from sugar":"pc-hw-line-15.mp3","plants need light water and carbon dioxide":"pc-hw-line-16.mp3","the products are sugar and oxygen":"pc-hw-line-17.mp3","the dutch colony was new netherland":"pc-hw-line-18.mp3","its capital was on manhattan":"pc-hw-line-19.mp3","the english renamed it new york in 1664":"pc-hw-line-20.mp3","the three sisters were crops grown together":"pc-hw-line-21.mp3","they were corn beans and squash":"pc-hw-line-22.mp3","haudenosaunee families lived in longhouses":"pc-hw-line-23.mp3","britain taxed the colonies after the french and indian war":"pc-hw-line-24.mp3","colonists had no representatives in parliament":"pc-hw-line-25.mp3","the stamp act taxed printed paper":"pc-hw-line-26.mp3","find the discount amount then subtract it from the original price":"pc-hw-line-30.mp3","then find the tax on the sale price and add it":"pc-hw-line-31.mp3","paste or type the homework problem including the numbers":"pc-hw-line-37.mp3","read the question once and underline what it asks you to find":"pc-hw-line-38.mp3","try your answer then check it against the lesson idea i will not skip the thinking for you":"pc-hw-line-39.mp3","i can walk you through grade 7 math including word problems with more than one step":"pc-hw-line-40.mp3","i can also guide reading science and history questions with hints then the steps":"pc-hw-line-41.mp3","type the question and i will help you work through it step by step":"pc-hw-line-42.mp3","find the clue words around famished":"pc-hw-line-43.mp3","they ate every crumb after a long trek":"pc-hw-line-44.mp3","famished means extremely hungry":"pc-hw-line-45.mp3","read the whole passage not just the first sentence":"pc-hw-line-46.mp3","name what every part supports":"pc-hw-line-47.mp3","choose the idea the details prove not one detail":"pc-hw-line-48.mp3","name the job in the question":"pc-hw-line-49.mp3","match that job to one organelle":"pc-hw-line-50.mp3","the nucleus holds the cell s dna":"pc-hw-line-51.mp3","decide whether the question is about making food or using food":"pc-hw-line-52.mp3","photosynthesis happens in chloroplasts":"pc-hw-line-53.mp3","plants take in carbon dioxide and water and make sugar and oxygen":"pc-hw-line-54.mp3","name the country that first built the colony":"pc-hw-line-55.mp3","the dutch capital on manhattan was new amsterdam":"pc-hw-line-56.mp3","new amsterdam later became new york city":"pc-hw-line-57.mp3","connect the clue to the people or the crop":"pc-hw-line-58.mp3","corn beans and squash were planted together":"pc-hw-line-59.mp3","those three crops are the three sisters":"pc-hw-line-60.mp3","put the cause first war debt led to new taxes":"pc-hw-line-61.mp3","colonists protested taxation without representation":"pc-hw-line-62.mp3","the stamp act of 1765 taxed printed paper":"pc-hw-line-63.mp3","what clue in the sentence tells you the meaning":"pc-hw-line-69.mp3","does every sentence support your choice":"pc-hw-line-70.mp3","which organelle holds dna":"pc-hw-line-71.mp3","what does photosynthesis produce":"pc-hw-line-72.mp3","what was new york city called under the dutch":"pc-hw-line-73.mp3","what were the three sisters":"pc-hw-line-74.mp3","what did the stamp act tax":"pc-hw-line-75.mp3","subtract the discount from the original price that gives the sale price":"pc-hw-discount-sale.mp3","add the tax to the sale price that gives the total":"pc-hw-discount-total.mp3","add the miles from both parts of the trip":"pc-hw-trip-miles.mp3","add the hours from both parts of the trip":"pc-hw-trip-hours.mp3","divide the total miles by the total hours that gives the unit rate":"pc-hw-trip-rate.mp3"};
  function normHwClipKey(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
  function clipForHwLine(text, fallback) {
    var k = normHwClipKey(text);
    if (PC_HW_LINE_CLIP[k]) return PC_HW_LINE_CLIP[k];
    var keys = Object.keys(PC_HW_LINE_CLIP);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].length >= 18 && k.indexOf(keys[i]) === 0) return PC_HW_LINE_CLIP[keys[i]];
    }
    return fallback || "";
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
      (result.check ? '<p class="tc-hw-check"><b>Check yourself.</b> ' + esc(result.check) + ' <button type="button" class="ll-btn sm" data-hw-hear="' + esc(clipForHwLine(result.check, 'pc-check.mp3')) + '" data-hw-fb="std-heres-how.mp3">Hear check</button></p>' : "") +
      '<div class="tc-hw-acts">' +
      '<button type="button" class="ll-btn" data-hw-hear="' + hear + '" data-hw-fb="' + hearFb + '">Hear your tutor</button>' +
      (result.lessonId ? '<button type="button" class="ll-btn pri" data-hw-lesson="' + esc(result.lessonId) + '">Open the matching lesson</button>' : "") +
      "</div></div>";
  }

  function struggleHtml() {
    var items = getStruggles();
    var vaultN = window.HootStudy && window.HootStudy.getVault ? window.HootStudy.getVault().length : 0;
    if (!items.length && !vaultN) {
      return '<section class="ll-card tc-struggle"><p class="tc-kicker">Review</p><h2>Nothing waiting for review</h2><p class="hoot-line">Miss a quiz question or bring a homework problem, and your tutor will remember it here.</p><button type="button" class="ll-btn" data-hw-hear="pc-review-empty.mp3" data-hw-fb="kidc-reteach.mp3">Hear your tutor</button></section>';
    }
    var rows = items.slice(0, 4).map(function (x) {
      return '<li><b>' + esc(x.title) + "</b><small>" + esc(x.std || "") + (x.count > 1 ? " · missed " + x.count + " times" : "") + "</small>" +
        (x.id ? '<button type="button" class="ll-btn sm" data-hw-lesson="' + esc(x.id) + '">Review</button>' : "") + "</li>";
    }).join("");
    return '<section class="ll-card tc-struggle"><p class="tc-kicker">Review</p><h2>What to practice next</h2>' +
      '<p class="hoot-line">Your tutor remembers topics that were hard, so you can come back to them.</p>' +
      (vaultN ? '<p><button type="button" class="ll-btn pri" data-teen-act="vault">Open Mistake Vault (' + vaultN + ")</button></p>" : "") +
      (rows ? "<ul class=\"tc-struggle-list\">" + rows + "</ul>" : "") +
      '<button type="button" class="ll-btn" data-hw-hear="pc-review-hard.mp3">Hear your tutor</button> ' +
      '<button type="button" class="ll-btn" data-hw-hear="pc-struggle.mp3" data-hw-fb="kidc-reteach.mp3">Review tips</button></section>';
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
      if (hidden) {
        hidden.hidden = false;
        var hText = hidden.textContent.replace(/^Hint\s*\d+\.\s*/i, "").trim();
        var hClip = clipForHwLine(hText, Number(hidden.getAttribute("data-hint-i")) >= 2 ? "pc-hw-hint-back.mp3" : "pc-hw-hint-first.mp3");
        if (hClip) playClip(hClip, "std-heres-how.mp3");
      }
      if (box && !box.querySelector(".tc-hw-hint[hidden]")) hintBtn.hidden = true;
      playTransitionChime("hint");
      return;
    }
    var stepSum = e.target && e.target.closest ? e.target.closest(".tc-hw-steps summary") : null;
    if (stepSum) {
      playTransitionChime("step");
      var det = stepSum.closest("details");
      if (det && !det.open) {
        var firstLi = det.querySelector("ol li");
        if (firstLi) {
          var sText = firstLi.textContent.replace(/^Step\s*\d+\.\s*/i, "").trim();
          var sClip = clipForHwLine(sText, "");
          if (sClip) playClip(sClip, "std-heres-how.mp3");
        }
      }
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
