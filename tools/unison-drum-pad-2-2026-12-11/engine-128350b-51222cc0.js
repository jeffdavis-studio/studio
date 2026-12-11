/* ===== src/core/prng.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// prng.js — Unison determinism core: ONE PRNG stream per song, seeded from the
// token hash, consumed in canonical draw order (Technical Architecture v1.2).
//
// Discipline: every module draws from the same stream, in a documented, fixed
// order. Never draw conditionally in a way that changes how many draws happen
// for the same hash (draw first, discard if unused). Reordering draws is a
// breaking change to every existing output.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  // sfc32 — small fast counter PRNG, 128-bit state, well-tested for this use.
  // Seeded from the last 32 hex chars (four 32-bit words) of the token hash.
  // XOR constants keep degenerate hashes (all zeros) from collapsing the state.
  U.makePrng = function (hash) {
    let h = String(hash).replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]*$/.test(h)) throw new Error("makePrng: non-hex hash");
    h = h.padStart(32, "0");
    const word = (i) => parseInt(h.slice(h.length - 8 * (i + 1), h.length - 8 * i), 16) >>> 0;
    let a = (word(3) ^ 0x9e3779b9) >>> 0;
    let b = (word(2) ^ 0x243f6a88) >>> 0;
    let c = (word(1) ^ 0xb7e15162) >>> 0;
    let d = (word(0) ^ 0x8aed2a6b) >>> 0;

    function r() {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      const t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      const out = (t + d) | 0;
      c = (c + out) | 0;
      return (out >>> 0) / 4294967296;
    }
    for (let i = 0; i < 15; i++) r(); // warm-up: decorrelate from raw seed words

    return {
      // the hash the stream was seeded from, as given (0x stripped, lower
      // case), so tier 1 can take a fork of the same hash (U.forkPrng) without
      // its callers passing the hash twice. Not a draw; never read by r().
      hash: String(hash).replace(/^0x/i, "").toLowerCase(),
      r,                                                        // [0,1)
      ri: (lo, hi) => lo + Math.floor(r() * (hi - lo + 1)),     // int, inclusive
      pick: (arr) => arr[Math.floor(r() * arr.length)],
      chance: (p) => r() < p,
    };
  };

  // FORKED STREAMS (added 2026-10-01 for the bass guitar's session player).
  // A module that needs its own randomness WITHOUT moving the song's draw
  // order takes a fork: a separate sfc32 stream seeded from (hash, label)
  // through FNV-1a + murmur3's fmix32, four words, one per lane of the seed.
  // It never reads or advances the song stream, so adding or removing a
  // fork's draws cannot shift any canonical draw (session.js header) — the
  // same discipline the architecture reserves for the visual layer. Distinct
  // labels give independent streams; same (hash, label) = same stream.
  U.forkPrng = function (hash, label) {
    const s = String(hash).replace(/^0x/i, "").toLowerCase() + ":" + String(label);
    let hex = "";
    for (let k = 0; k < 4; k++) {
      let x = (0x811c9dc5 ^ Math.imul(k + 1, 0x9e3779b9)) >>> 0;
      for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
      x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b) >>> 0;
      x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35) >>> 0;
      x ^= x >>> 16;
      hex += (x >>> 0).toString(16).padStart(8, "0");
    }
    return U.makePrng(hex);
  };
  // (effects modular, 2026-12-09) weighted pick from a {id: w} table with one uniform u (ids in key order)
  U.pickW = function (u, W) {
    const ids = Object.keys(W).filter((k) => W[k] > 0);
    let tot = 0; for (const k of ids) tot += W[k];
    let x = u * tot;
    for (const k of ids) { if (x < W[k]) return k; x -= W[k]; }
    return ids[ids.length - 1];
  };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/core/mix.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// mix.js — the fan-in ≤2 summing rule, as a primitive.
//
// Bake-off finding (2026-07-21, decision brief in Drive): Chrome's offline
// audio renders are NOT bit-reproducible wherever a node sums 3+ inputs —
// float addition isn't associative and the browser doesn't fix the summation
// order. Chain-mixing every summing point at fan-in ≤2 makes renders
// bit-identical (SHA-256-equal) across pages and loads. Tone.js cannot adopt
// this fix; it is why the engine is raw Web Audio.
//
// RULE: no AudioNode in this engine may ever receive more than two .connect()s.
// Anywhere three or more signals meet, they meet through U.chainMixer.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  // Serial chain of 2-input gains. add() splices a fresh gain between the
  // accumulator and `out`, so every summing node sums exactly two signals in a
  // fixed order. Order of add() calls is part of the deterministic contract.
  U.chainMixer = function (ctx, out) {
    if (ctx.__jit) return jitMixer(ctx, out);
    let acc = null;
    let count = 0;
    return {
      add(node) {
        count++;
        if (!acc) { acc = ctx.createGain(); node.connect(acc); acc.connect(out); return; }
        const link = ctx.createGain();
        acc.disconnect(out);
        acc.connect(link);
        node.connect(link);
        link.connect(out);
        acc = link;
      },
      get count() { return count; },
    };
  };

  // ---- the offline renders' just-in-time chain (2026-10-30, Asana 1220079964641124) ----
  // A chain link never finishes, so the offline renderer pulls and sums every
  // link every 128-sample quantum, notes long over and notes not yet started
  // alike. A song's Juno notes and drum hits each add a link, so render work
  // went as (notes x quanta), the square of song length: an 8-minute song
  // took 90 minutes (files/unison/render-time-2026-10-30, work/probe.log:
  // 20,000 dead links cost +458 s on an 82 s song; the same nodes flat, +9.5 s).
  //
  // On an offline context that U.jitAttach marked, add(node, tOn, tOff) takes
  // the window in which `node` can be non-silent, and the chain holds only the
  // links whose window is near: U.jitRender re-splices it at quantum-aligned
  // suspend points. The sum stays a left fold in add() order over the same
  // nodes; a link that left was adding exact silence (x + 0 = x), and a node
  // joins before its start. Measured, not argued: suspend/resume, dropping
  // finished links and late-joining drum hits leave every SHA unchanged. A
  // Juno note's chain joining late does not, unless its filter was pulled
  // from the top (U.jitPrime below; pass 2, files/unison/render-time-2026-10-30
  // RESULT.md). An add() with no window is permanent. Every link is still
  // created at add() time, in the same order.
  function jitMixer(ctx, out) {
    const J = ctx.__jit, entries = [];
    const m = {
      add(node, tOn, tOff) {
        const link = ctx.createGain();
        const timed = typeof tOn === "number";
        entries.push({ node, link, tOn: timed ? tOn : -Infinity, tOff: timed ? tOff : Infinity, timed, prev: null, inNode: false, toOut: false, on: false });
        J.dirty = true;
      },
      get count() { return entries.length; },
      // re-splice for the window around `now` (seconds)
      sync(now) {
        const lo = now - J.margin, hi = now + J.lead;
        const want = [];
        let anyTimed = false;
        for (const e of entries) {
          if (!e.timed || (e.tOn < hi && e.tOff > lo)) { want.push(e); if (e.timed) anyTimed = true; }
        }
        // never let a chain with notes go empty of them: keep the nearest
        // one (the last begun, else the first), silent, as the full chain was
        if (!anyTimed) {
          let keep = null;
          for (const e of entries) if (e.timed && (!keep || e.tOn <= now)) keep = e;
          if (keep) { const w = entries.filter((e) => e === keep || !e.timed); want.length = 0; want.push(...w); }
        }
        const prevOf = new Map();
        for (let i = 0; i < want.length; i++) prevOf.set(want[i], i ? want[i - 1] : null);
        const tail = want.length ? want[want.length - 1] : null;
        // Connect first, then disconnect: a node that loses its last input
        // is disabled at once (Chrome), and the re-enable is not free of side
        // effects downstream, so no node in the live graph is ever left
        // without an input, even inside one sync.
        for (const e of want) {
          const p = prevOf.get(e);
          if (e.prev !== p) { if (p) p.link.connect(e.link); e.oldPrev = e.prev; e.prev = p; }
          if (!e.inNode) { e.node.connect(e.link); e.inNode = true; }
          if (e === tail && !e.toOut) { e.link.connect(out); e.toOut = true; }
        }
        for (const e of entries) {
          if (e.oldPrev) { e.oldPrev.link.disconnect(e.link); e.oldPrev = null; }
          if (!e.on && !prevOf.has(e)) continue;
          if (!prevOf.has(e)) {
            if (e.prev) { e.prev.link.disconnect(e.link); e.prev = null; }
            if (e.inNode) { e.node.disconnect(e.link); e.inNode = false; }
            e.on = false;
          } else e.on = true;
          if (e.toOut && e !== tail) { e.link.disconnect(out); e.toOut = false; }
        }
      },
    };
    J.mixers.push(m);
    return m;
  }

  // Prime: connect `node` to a silent sink (a gain into an AnalyserNode with
  // no output, which the renderer pulls on its own and which feeds nothing,
  // so its fan-in is outside the summing rule) for the render's first
  // `prime` seconds (released at the first re-splice past it). Measured: a
  // Juno note's biquad first pulled mid-render shifts the plate's predelay output by ~1e-6 although
  // its input is identical (Chromium-internal; cause not pinned); one pulled
  // at the start, even briefly, leaves every bit as the full chain did.
  U.jitPrime = function (ctx, node) {
    const J = ctx.__jit;
    if (!J || !J.prime) return;
    if (!J.sink) { J.sink = ctx.createGain(); J.sink.connect(ctx.createAnalyser()); }
    node.connect(J.sink);
    J.primed.push(node);
  };

  // Hold: like a prime that is never released (a node the full chain pulled
  // every quantum of the render through nodes the JIT chain lets go).
  U.jitHold = function (ctx, node) {
    const J = ctx.__jit;
    if (!J) return;
    if (!J.sink) { J.sink = ctx.createGain(); J.sink.connect(ctx.createAnalyser()); }
    node.connect(J.sink);
  };

  // Mark an OfflineAudioContext for just-in-time chains. Call before the song
  // is built (U.chainMixer reads the mark when the mixer is made).
  // step: seconds between re-splices; lead: how far ahead a note joins;
  // margin: how long after its window a note stays (filter and delay tails).
  // prime: seconds a primed node stays on the sink (0 = no priming, a probe:
  // moves bits). junoLate false: Juno notes in the chain from the top (probe).
  U.RENDER_JIT = { on: true, step: 1, lead: 2, margin: 1, prime: 1, junoLate: true };
  U.jitAttach = function (ctx) {
    // Firefox has no OfflineAudioContext.suspend (2026-10-31): there the
    // song renders on the full chain, as before.
    if (!U.RENDER_JIT.on || typeof ctx.suspend !== "function") return ctx;
    ctx.__jit = { prime: U.RENDER_JIT.prime, primed: [], sink: null, mixers: [], step: U.RENDER_JIT.step, lead: U.RENDER_JIT.lead, margin: U.RENDER_JIT.margin, dirty: true };
    return ctx;
  };
  // startRendering() with the re-splices scheduled. A context without the
  // mark renders exactly as before.
  U.jitRender = function (ctx) {
    const J = ctx.__jit;
    if (!J) return ctx.startRendering();
    const sync = (now) => {
      for (const m of J.mixers) m.sync(now);
      // primed nodes leave the sink at the first re-splice past J.prime
      if (J.primed.length && now >= J.prime) { for (const n of J.primed) n.disconnect(J.sink); J.primed.length = 0; }
      if (U.RENDER_JIT.hook) U.RENDER_JIT.hook(ctx, now);
    };
    sync(0);
    const end = ctx.length / ctx.sampleRate;
    for (let T = J.step; T < end; T += J.step) {
      ctx.suspend(T).then(() => { sync(ctx.currentTime); ctx.resume(); });
    }
    return ctx.startRendering();
  };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/tr808.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// tr808.js — THE MACHINE. A TR-808-lineage core voice: bass drum, snare,
// closed hat, open hat, each with a front panel the token actually turns.
//
// Homage, not trademark (founding brief): the circuits below are modelled on
// the early-80s Japanese analogue rhythm machine that defines the electro /
// early hip-hop lane — close, deliberately not slavish. Nothing user-facing
// names a model number.
//
// WHY THIS EXISTS BESIDE drums.js AND NOT INSIDE IT. drums.js is the generic
// kit: twelve voices, two flavour presets, every constant hardcoded. It still
// owns clap, rim, toms, cowbell and congas, and it still supplies the whole
// `studio` (Linn-lineage) kit, which is a different machine and its own later
// task. What this file adds is the thing drums.js structurally could not be: a
// real machine with a real panel, whose four core voices are SYNTHESISED FROM A
// DRAWN PARAMETER SET rather than from constants. Extending drums.js in place
// would have entangled the 808 panel with the Linn voicing that has to stay put
// until its own build. So: new module, four voices, drums.js untouched except
// for the four-line hand-off that lets a machine-flavour kit take its kick,
// snare and hats from here.
//
// THE CIRCUITS, in the order they appear below.
//
//   BASS DRUM — a bridged-T network rung by the trigger pulse. It is close to a
//   pure decaying sine that starts sharply above its resting pitch and falls to
//   it in about 20ms; DECAY is feedback into the network (a longer ring, not a
//   different pitch); TONE mixes in the raw trigger click ahead of the ring.
//   Modelled here as: sine + fast pitch envelope + a small fast-dying second
//   harmonic (the network's asymmetry) + a high-passed click + gentle
//   saturation, which is what the machine's output stage does when the drum is
//   loud.
//
//   SNARE — two tuned bridged-T oscillators (a low body and a partial roughly a
//   twelfth above it) plus a separate noise generator through a bandpass. TUNE
//   moves both oscillators. SNAPPY is the noise level against the drum body —
//   the one knob everyone actually turns. TONE here drives the noise brightness
//   and how long the noise rings, which is the audible half of the machine's
//   own tone control.
//
//   HATS — six square-wave oscillators at fixed inharmonic frequencies, summed,
//   high-passed, and gated by a VCA. Closed and open hat share ONE oscillator
//   bank and differ only in their envelope and filter setting, exactly as the
//   machine does — which is also why they share a VCA, and why a closed hat
//   cuts an open one off. That choke is implemented in the kit (drums.js
//   `fire`), because it is a scheduling behaviour, not a waveform.
//
//   TOMS (low / mid / high) — the same bridged-T ring as the bass drum, damped
//   harder and tuned up, with the trigger pulse itself audible as a short
//   noise thud in front of it. One knob each, TUNING, exactly as the machine
//   has. The DECAY is a property of each circuit, not a knob: measured across
//   the corpus's five TUNING cells per family it barely moves (LT 89.9→86.1 ms,
//   MT 57.9→55.1, HT 44.5→41.5), while the pitch moves 1.22x. So decay is a
//   constant per family with a small tuning-dependent shortening, and TUNING
//   is a frequency knob and nothing else.
//
//   HAND CLAP — ONE noise source through ONE bandpass, gated by a VCA that is
//   opened three times in fast succession and then held open onto a long
//   decay. Not "three noise bursts plus a tail" as a generic clap is written:
//   the bursts and the tail are the same noise through the same filter, which
//   is why an 808 clap sounds like one event and not like four. No knob — the
//   machine gives the clap a LEVEL and nothing else.
//
//   RIM SHOT — a bridged-T rung once and damped hard. Two resonances and a
//   trigger click, over in about 13 ms. Also no knob.
//
// THE THREE FAMILIES ABOVE WERE MEASURED BEFORE THEY WERE WRITTEN
// (analysis/measure-extra-808.mjs), the order the Juno pass established. The
// numbers below are that measurement, not an approximation of the idea of an
// 808 — clap burst spacing off a 0.5 ms envelope, rim resonances off a window
// sized to a 13 ms hit, tom fundamentals off an interpolated FFT peak.
//
// DETERMINISM. Two separate stories, both deliberate:
//   - The PANEL comes from the song's PRNG stream, as a fixed block of 15 draws
//     appended at the END of tier 1 (see session.js's canonical draw order).
//     Fixed count, drawn for every song whether or not the 808 is the kit, so
//     the count can never drift with the lane.
//   - The NOISE inside the snare comes from a FIXED seed, never the song
//     stream, so the waveform build consumes no draws.
// The Math.sin / Math.exp exposure noted in drums.js applies here identically.
//
// LOUDNESS. Every voice is normalised to a fixed peak target before its LEVEL
// knob rides it, and the level ranges are narrow (about ±1.3 dB). This is
// mixdown guarantee 2 (Brief 2 §The Mixdown): a random panel draw is allowed to
// change the character of the kit, and is not allowed to change the balance of
// the record.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  const SR = 44100;
  const NOISE_SEED = "808808808808808808808808808808ff";
  // A SECOND fixed seed, for the hat oscillators' frequency jitter (see hats()).
  // Separate from NOISE_SEED on purpose: the hats are built BEFORE the kick and
  // snare in build808, so sharing one stream would make every future change to
  // the hat bank silently re-roll the snare's noise. Fixed seed, never the song
  // stream — same determinism story as NOISE_SEED.
  const HAT_SEED = "80811a7808ba7808ca7808da7808ea7f";

  // ---- panel ranges --------------------------------------------------------
  // The archetype-plus-range model (Brief 1 §Patch book): each knob has a
  // musically-safe span, and the draw lands anywhere in it with a soft pull
  // toward the middle. These are the build-time dials — this table IS the
  // machine's personality, and it is the thing to retune by ear.
  //
  // RE-CENTRED 2026-08-12 by analysis/apply-fit.mjs against the verified
  // reference pack (each knob's centre now sits on the fitted value; spans are
  // the originals unless a physical bound forced a shrink). Three entries below
  // are marked INERT: the DSP reads only `p.pos.<knob>` for those, so editing
  // the numbers moves the panel readout and nothing audible. Their fit lives in
  // the DSP coefficients instead. See analysis/apply-fit.mjs.
  const RANGE = {
    bdTune:   [38.906, 60.906], // Hz — where the ring settles
    bdDecay:  [0.0158, 0.4959, 0.70], // sec — geometric; machine spans 16.9–535.6 ms, we spanned 128–319
    bdTone:   [0.05, 0.55],     // click into the ring
    bdLevel:  [0.86, 1.14],
    sdTune:   [141.5, 207.5],   // Hz — lower of the two body oscillators
    sdSnappy: [0.02, 1.30],     // noise against body — see the tonality ladder below
    sdTone:   [0.15, 0.90],     // INERT — position-driven (noise brightness + ring length)
    sdLevel:  [0.84, 1.16],
    chDecay:  [0.00572, 0.02672], // sec — ≈23–119ms of hat
    chTone:   [0.15, 0.85],     // INERT — position-driven (high-pass corner + bank detune)
    chLevel:  [0.82, 1.18],
    ohDecay:  [0.0215, 0.2440, 0.20], // sec — geometric; machine spans 21.5–241.0 ms (defaded), we spanned 92–243
    ohTone:   [0.15, 0.85],     // INERT — position-driven (high-pass corner + bank detune)
    ohLevel:  [0.80, 1.15],
    accent:   [0.15, 0.95],     // the machine's one global knob
    // ---- the extended voices, 2026-08-17 --------------------------------
    // TOM TUNING, one knob per family, spanning exactly what the corpus's five
    // TUNING cells measure (interpolated FFT fundamental at 20 ms):
    //   LT  81.55 → 99.76 Hz     MT  124.71 → 154.05     HT  170.24 → 212.34
    // These are not "a range we chose" — they are the machine's, endpoint to
    // endpoint, and the whole knob is 1.22-1.25x, which is much narrower than
    // a generic tom would give you.
    ltTune:   [81.55, 99.76],
    mtTune:   [124.71, 154.05],
    htTune:   [170.24, 212.34],
    // No TONE or DECAY knobs here, because the machine has none: the tom, clap
    // and rim circuits expose LEVEL and (for the toms) TUNING. Modelling a knob
    // the machine does not have would be a different instrument.
    cpLevel:  [0.84, 1.16],
    rsLevel:  [0.82, 1.18],
    tomLevel: [0.84, 1.16],
  };
  U.PANEL_808_RANGES = RANGE;

  // sdSnappy, the knob both the 08-12 fitter and Jeff's ear railed at its 1.00
  // ceiling. Tail tonality is the axis it moves, and the machine sweeps a whole
  // drum-to-crack range on it that we only covered the top half of. Laddered
  // against the machine's five SNAPPY cells (tail tonality, RMS):
  //
  //   RANGE.sdSnappy      p0     p25     p50     p75    p100      RMS
  //   machine          0.982   0.669   0.246   0.138   0.126
  //   [0.70, 1.00]     0.262   0.214   0.183   0.154   0.137   0.3820
  //   [0.02, 1.00]     0.994   0.783   0.437   0.231   0.137   0.1081
  //   [0.02, 1.30]     0.994   0.666   0.289   0.141   0.103   0.0225
  //
  // A curve exponent was tried too and lost to the plain linear map every time.
  // The 1.30 top is deliberate headroom: 1.00 was where both fits ran out.
  //
  // 2026-10-16, RE-MEASURED LIVE (analysis/snappy-ladder.mjs, the machine's row
  // read from the pack and matching the one above to three decimals): at
  // 8f8e12c [0.02, 1.30] read 0.0647, not 0.0225; after the snare's body and
  // noise-band change (sdF2Ratio, see CIRCUIT) it reads 0.0547 (0.998 0.564
  // 0.211 0.110 0.085). The range was not touched. Re-fitted 10/16 on the new
  // circuit, the snare's knobs sit off every rail: sdTune 0.664, sdSnappy
  // 0.656, sdTone 0.320 (canon 0.1342 -> 0.0647 at the fit).

  // Centre-biased position: era-typical settings are likely, the ends of every
  // range stay genuinely reachable. Same shape as every other weighted draw in
  // the engine (Brief 1 §Design language).
  //
  // The exponent must be BELOW 1 — that is what pulls a uniform draw toward the
  // middle. Above 1 does the exact opposite and stacks the panel at the ends of
  // every range; the first demo render caught it doing precisely that (a single
  // draw with the kick's click at 98%, the snare's snappy at 100% and the hats
  // wide open, which is not a machine anybody would leave set that way).
  const K = 0.62;
  function centred(t) {
    return t < 0.5 ? 0.5 * Math.pow(2 * t, K) : 1 - 0.5 * Math.pow(2 - 2 * t, K);
  }
  // Two-element ranges are linear, which is right for a knob whose useful span
  // is narrow. The DECAY knobs are not that: measured across the corpus's own
  // grid, the machine's kick decay runs 16.9 -> 535.6 ms (31.8x) and its open
  // hat 21.5 -> 241.0 ms (11.2x, after cutting the sample editor's fade), and
  // both are steep at the bottom and saturating at the top. A linear map cannot
  // be both, so a third element makes the range geometric with the position
  // warped by `pos ** curve`. Fitted against the machine's five cells per knob,
  // log-RMS error:
  //
  //   kick     linear 0.3262   warped-geometric @0.70  0.1417
  //   openhat  linear 0.7869   warped-geometric @0.20  0.1710
  const span = (r, pos) =>
    r.length < 3 ? r[0] + (r[1] - r[0]) * pos
                 : r[0] * Math.pow(r[1] / r[0], Math.pow(pos, r[2]));

  // THE ONE PLACE positions become panel values. The bench rig used to carry its
  // own copy of this map (analysis/render-voice.mjs), which was harmless while
  // every range was linear and silently wrong the moment one was not — the
  // fitter would have been measuring a panel the song path never produces.
  // Everything now goes through here.
  U.panel808FromPos = function (pos) {
    const v = {}, at = {};
    for (const k in RANGE) {
      const t = pos[k] === undefined ? 0.5 : Math.max(0, Math.min(1, pos[k]));
      at[k] = t;
      v[k] = span(RANGE[k], t);
    }
    v.pos = at;                        // 0..1 knob positions, for the readout
    return v;
  };

  // EXACTLY 21 draws, in this order, always. Appended at the end of tier 1.
  //
  // WAS 15 UNTIL 2026-08-17, and the count going up is a deliberate breaking
  // change, made while nothing is published. The six new draws are APPENDED, so
  // the original fifteen keep their values for a given hash — what shifts is
  // everything drawn after the block. Adding them anywhere but the end would
  // have re-rolled the kick and snare of every hash for a tom knob, which is a
  // worse trade than a clean break. The count is fixed and drawn for every song
  // whether or not the 808 is the kit, exactly as before, so it can never drift
  // with the lane.
  U.draw808Panel = function (R) {
    const pos = {};
    for (const k of ["bdTune", "bdDecay", "bdTone", "bdLevel",
      "sdTune", "sdSnappy", "sdTone", "sdLevel",
      "chDecay", "chTone", "chLevel",
      "ohDecay", "ohTone", "ohLevel", "accent",
      "ltTune", "mtTune", "htTune", "cpLevel", "rsLevel", "tomLevel"]) {
      pos[k] = centred(R.r());
    }
    return U.panel808FromPos(pos);
  };

  // A one-line human readout of what the token turned. This is what you read
  // while listening, and what lands in the render manifest.
  U.describe808 = function (p) {
    const pct = (x) => Math.round(x * 100);
    return "BD " + p.bdTune.toFixed(0) + "Hz d" + pct(p.pos.bdDecay) + " t" + pct(p.pos.bdTone) +
      " | SD " + p.sdTune.toFixed(0) + "Hz snap" + pct(p.pos.sdSnappy) + " t" + pct(p.pos.sdTone) +
      " | CH d" + pct(p.pos.chDecay) + " t" + pct(p.pos.chTone) +
      " | OH d" + pct(p.pos.ohDecay) + " t" + pct(p.pos.ohTone) +
      " | ACC " + pct(p.pos.accent);
  };

  // ---- DSP helpers ---------------------------------------------------------
  // Deliberately a private copy of the same four primitives drums.js keeps
  // private. Roughly 30 lines duplicated in the concatenated on-chain payload;
  // hoisting them into core/ is a cheap later cleanup and is on the README's
  // open list rather than folded into this task.

  const alloc = (sec) => new Float32Array(Math.max(1, Math.round(sec * SR)));

  function onePoleHP(x, hz) {
    const a = Math.exp((-2 * Math.PI * hz) / SR);
    let yPrev = 0, xPrev = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const y = a * (yPrev + xi - xPrev);
      x[i] = y; yPrev = y; xPrev = xi;
    }
    return x;
  }

  function onePoleLP(x, hz) {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / SR);
    let y = 0;
    for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
    return x;
  }

  // The same RC pole, bilinear-transformed, so it keeps falling to a zero at
  // Nyquist the way the analogue pole does. onePoleLP's impulse-invariant form
  // flattens out up there: placed at 13 kHz it reaches only -2.7 dB at 22 kHz.
  function rcPoleLP(x, hz) {
    const k = Math.tan((Math.PI * hz) / SR), b = k / (1 + k), a = (1 - k) / (1 + k);
    let y = 0, xPrev = 0;
    for (let i = 0; i < x.length; i++) { const xi = x[i]; y = b * (xi + xPrev) + a * y; xPrev = xi; x[i] = y; }
    return x;
  }

  // Second-order high-pass with a Q: the Sallen-Key stage after the hat VCA.
  // RBJ biquad, so a Q of 0.5 is two coincident real poles (what two cascaded
  // onePoleHP calls approximate) and 0.707 is the Butterworth knee.
  function biquadHP(x, hz, q) {
    const w = (2 * Math.PI * hz) / SR, alpha = Math.sin(w) / (2 * q), cw = Math.cos(w);
    const a0 = 1 + alpha, b0 = (1 + cw) / 2 / a0, b1 = -(1 + cw) / a0, b2 = b0, a1 = (-2 * cw) / a0, a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = y;
      x[i] = y;
    }
    return x;
  }

  function bandpass(x, hz, q) {
    const w = (2 * Math.PI * hz) / SR;
    const alpha = Math.sin(w) / (2 * q);
    const cw = Math.cos(w);
    const b0 = alpha, b2 = -alpha;
    const a0 = 1 + alpha, a1 = -2 * cw, a2 = 1 - alpha;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const y = (b0 * xi + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = xi; y2 = y1; y1 = y;
      x[i] = y;
    }
    return x;
  }

  function normalize(x, target) {
    let peak = 0;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
    if (peak < 1e-9) return x;
    const k = target / peak;
    for (let i = 0; i < x.length; i++) x[i] *= k;
    return x;
  }

  // De-click only: 0.3ms in, 2ms out. A buffered one-shot must not click at
  // either end, but the fade-in is a tax on the attack and these are percussion
  // — the whole identity of a hat is in its first few milliseconds. 0.3ms (13
  // samples) is enough to kill a start-of-buffer step and short enough to be
  // inaudible as a fade.
  //
  // ORDER MATTERS: shape() runs BEFORE normalize(), never after. Written the
  // other way round first, and it cost the hats 11dB — their absolute peak
  // lands inside the fade-in window (that is what a transient IS), so fading
  // after normalizing silently undid the normalization on exactly the voices
  // with the fastest attack. Measured: closed hat came out at 0.166 against a
  // 0.62 target. normalize() must be the last thing to touch amplitude, or the
  // patch-loudness guarantee is a comment rather than a fact.
  function shape(x) {
    const inN = Math.min(x.length, Math.round(0.0003 * SR));
    for (let i = 0; i < inN; i++) x[i] *= i / inN;
    const outN = Math.min(x.length, Math.round(0.002 * SR));
    for (let i = 0; i < outN; i++) x[x.length - 1 - i] *= i / outN;
    return x;
  }

  // ---- onset bloom ---------------------------------------------------------
  // The OPEN HAT does not arrive at full amplitude on its first millisecond.
  // Its VCA opens onto a bank that is already running, but the filter after it
  // has to charge, so the front of the hit holds level for ~12 ms instead of
  // decaying from the first sample. Modelled as a small swell, not a ramp:
  //
  //   bloom(t) = 1 - depth * exp(-t / rise)
  //
  // THE KICK DELIBERATELY DOES NOT GET ONE, and that is the finding of the
  // 2026-08-14 pass rather than an omission. The brief was to give kick and
  // open hat an attack rise, on the rig's `rise 10-90` probe reading 13.97 ms
  // for the machine's kick against 0 ms for ours — an apparent 14 ms ring-up.
  // It is not one. `rise10to90Ms` comes off a 5 ms RMS envelope, and a 5 ms
  // window over a 55 Hz waveform does not average a whole cycle; it ripples at
  // twice the fundamental. Measured instead cycle by cycle — the peak of each
  // half-cycle, which no window can smear — the machine's kick is at its
  // MAXIMUM on its first positive half-cycle, 1.0 ms in:
  //
  //   ref-kick, positive half-cycles only   1.0ms 1.00   10.1ms 0.83
  //                                        26.6ms 0.88   44.3ms 0.81
  //
  // There is no ring-up to model. What the raw half-cycle series does show —
  // 0.87 / 0.91 / 0.72 / 1.00 / 0.77 / 0.84 taking both signs — is half-cycle
  // ASYMMETRY: the machine's positive and negative excursions differ by 10-25%
  // early on and converge as the hit decays. That is a real and much larger
  // difference from our symmetric sine, it is what makes the RMS probe ripple
  // in the first place, and this file does not model it. It is the honest next
  // kick task, and it is not an envelope.
  //
  // Laddering confirmed the trap. analysis/onset-ladder.mjs will happily hand
  // the kick a bloom — depth 0.44 / rise 14 ms scores 0.2249 against 0.2735 for
  // none — and the whole of that gain is the artefact. At that cell `rise 10-90`
  // goes 0 -> 14.97 ms, landing on the machine's 13.97, while `attack peak`
  // moves 23.46 -> 30.44 ms AWAY from a reference whose peak is its first
  // positive half-cycle at 1.0 ms. The objective bought a probe and sold the
  // sound. Note also that BOTH of the ladder's criteria are computed off 5 ms
  // RMS windows, so on a 55 Hz waveform neither one is independent of the
  // ripple — which is why the cycle-by-cycle series above, and not the ladder,
  // is the authority here. Fitting it would have shipped a kick that fades in
  // from silence over 14 ms.
  //
  // The open hat is the opposite case and gets the bloom: it is broadband, so
  // its RMS envelope has no ripple artefact and the ladder's criteria mean what
  // they say. Reference envelope over the first 12 ms holds 0.88-0.92 and peaks
  // at 12 ms; ours fell from 1.00 at 4 ms to 0.77 by 9 ms. Depth 0.44 / rise
  // 5.5 ms is not either criterion's argmin and is not meant to be — the shape
  // error floor is broad and flat (0.1125 at no bloom -> 0.0483 here, against a
  // best of 0.0464) and the objective's step down happens right here (0.2911 ->
  // 0.1973, against a best of 0.1835). What settles it is the third number both
  // argmins get wrong: `attack peak` lands on 13.48 ms against the reference's
  // 13.48. Past 0.56 the shape error turns back up.
  //
  // The kick keeps the TERM at depth zero rather than losing it. `1 - 0*exp(x)`
  // is exactly 1.0 in IEEE754, so the drum is bit-identical to one without it —
  // but the ladder can still sweep the kick and reproduce the finding above
  // instead of taking a comment's word for it. An absence nobody can re-measure
  // is how this gets chased a third time.
  //
  // Exposed on U for the same reason PANEL_808_RANGES is: the ladder sweeps the
  // REAL voice rather than a second copy of it that can drift out of agreement
  // with this file.
  const ONSET = {
    bdDepth: 0, bdRise: 0.0090,      // bass drum: deliberately none — see above
    ohDepth: 0.44, ohRise: 0.0055,   // open hat:  laddered 2026-08-14
  };
  U.ONSET_808 = ONSET;

  // ---- circuit constants ---------------------------------------------------
  // The parts of these voices that are NOT knobs on the machine — filter
  // corners, burst spacing, damping. Gathered here and exposed on U for the
  // same reason ONSET and PANEL_808_RANGES are: analysis/fit-circuit.mjs fits
  // them against the reference by perturbing THE REAL VOICE, so there is no
  // second copy of the synthesis to drift out of agreement with this file.
  // Every number below carries where it came from.
  const CIRCUIT = {
    // BASS DRUM half-cycle asymmetry — the 2026-08-14 pass's named next gap,
    // picked up 2026-08-17. The machine's kick is not a symmetric sine: its
    // positive and negative excursions differ 10-25% early in the hit and
    // converge as it decays. Modelled as a quadratic term, y = x + d*x², which
    // is the shape that behaves that way for free — at amplitude A the peak
    // ratio is (1+dA)/(1−dA), so the asymmetry is largest when the drum is
    // loudest and vanishes as A falls, with no envelope to schedule. It also
    // adds the even harmonic a real bridged-T asymmetry adds. The DC the
    // quadratic leaves behind is removed by a 12 Hz high-pass, which is the
    // output stage's AC coupling doing what it actually does.
    bdAsym: 0.0,          // fitted below; 0 is bit-identical to no term at all

    // HAND CLAP. Bursts read off a 0.5 ms envelope of CP.WAV — a 5 ms window
    // smears 10 ms bursts into each other, the same artefact that cost the
    // onset pass a scope item. Measured burst peaks: 2.24, 12.22, 25.19 ms,
    // i.e. gaps of 10.0 and 13.0 ms. Everything after 25 ms is the tail's own
    // noise ripple, not a fourth pulse. Band peaks put the filter at 960-1.92k
    // (40.3 dB) with 480-960 next (34.1), and the tail's strongest partial is
    // 964 Hz — so one bandpass near 1 kHz, moderate Q, not a bright clap.
    cpBandHz: 1000, cpQ: 1.4, cpHpHz: 620,
    cpGap1: 0.0100, cpGap2: 0.0130,   // sec, between burst 1-2 and 2-3
    cpBurstTau: 0.0020,               // sec, each pulse's own damping (10/16, see cpTailLevel)
    cpTailTau: 0.0200,                // sec, the VCA's long open after burst 3
    // BURSTS AGAINST THE TAIL, 2026-10-16. The 10/14 kit judge flagged the
    // attack, 40.75 ms against the machine's 12.2. Read segment by segment on
    // both sides (analysis/clap-peak-probe.mjs, sample peak and 0.5/1/2/5 ms
    // RMS), CP.WAV peaks in the TAIL too, at 36.4 ms on every window — the 12.2
    // is the kit judge's 90% line crossing on burst 2, which on the machine
    // reaches -0.6 dB of the tail peak. Ours reached -7. So the peak's placement
    // was never the defect; the bursts' LEVEL against the tail was: b1 ~-8.5 vs
    // ~-4 dB, b2 ~-7 vs ~-1. Longer pulse damping (1.1 -> 2.0 ms) carries the
    // bursts up through the bandpass, and a lower tail (0.92 -> 0.70) sets the
    // ratio: both bursts land within 0.6 dB of the machine's, averaged over the
    // four windows, and the peak stays in the tail on all of them. Pushing the
    // bursts past the tail (or shortening cpTailGate to move the peak the
    // remaining ~4 ms earlier) costs the objective, so neither was taken.
    cpTailLevel: 0.70,
    // THE TAIL DISCHARGES AT TWO RATES, 2026-08-23. Measured, not assumed:
    // clap-tail.mjs walks CP.WAV's own RMS envelope (the fitter's 5 ms window,
    // 1 ms hop) from its peak and reads the LOCAL tau at each 5 dB step:
    //     -3   -6   -10  -15  -20  -25  -30  -35  -40  -45  -50 dB
    //     11.6 5.8  30.3 15.6 31.2 57.2 34.7 95.3 152  260  151 ms
    // The rate does not hold — it grows by an order of magnitude across the
    // hit. Fitted over every frame from -1 dB down to 8 dB above the file's own
    // floor (which is at -71.6 dB, so none of this is dither: the deepest frame
    // fitted still sits 21 dB clear of it), two exponentials land at 22.5 ms /
    // 300 ms with 97% of the level in the fast one, rms error 2.24 dB. ONE
    // exponential over the same frames is 13.46 dB — six times worse. That gap
    // is the whole of the t20/t40 defect: with a single 90 ms tail we arrived at
    // -40 dB on schedule (251 vs 242 ms) and took two and a half times too long
    // to reach -20 (117 vs 47 ms), which is exactly what a one-rate decay
    // fitted through a two-rate one has to do.
    // THE CIRCUIT REASON. The tail cap does not discharge into a resistor
    // alone — it discharges into the VCA's control junction. While the control
    // voltage is well above the junction's knee the junction conducts and loads
    // the network hard (fast rate); once it falls below, the junction stops
    // conducting and only the bleed resistor is left (slow rate). A
    // junction-loaded discharge is two-rate by construction, and the sum of two
    // exponentials is its small-signal form.
    // The slow stage is load-bearing, not a rounding term: held at 150 ms the
    // best two-exponential fit is 8.66 dB rms, barely better than one rate at
    // 13.46. It wants 250-300 ms. cpTailSlow = 0 reduces this to the old
    // single-stage tail exactly, which is the null case the ladder started from.
    cpTailSlow: 0.100,                // fraction of the tail on the slow rate
    cpTailTau2: 0.400,                // sec, the slow rate once the junction stops conducting
    cpTailRise: 0.0060,               // sec, the tail cap's CHARGE time — see below
    // THE TAIL DOES NOT START AT ITS MAXIMUM; IT CHARGES INTO IT, 2026-08-30.
    // The clap's two largest canonical rows were both in the attack and neither
    // had ever been named: attack peak 25.45 ms against the machine's 38.42
    // (dist 0.4119) and rise 10-90 3.99 ms against 16.96 (dist 1.1522, the
    // largest single row on either voice in this task).
    // MEASURED FIRST, OFF CP.WAV, AT FIVE WINDOW LENGTHS — because a 38 ms peak
    // on a hit whose last burst is at 25 ms is surprising enough that the 5 ms
    // analysis window is the first suspect:
    //     window        1ms    2ms    3ms    5ms    8ms
    //     REF  peak    36.42  39.91  35.92  38.42  37.43 ms   <- flat
    //     REF  rise    13.47  13.47  13.47  16.46  30.43 ms   <- flat to 3 ms
    //     OURS peak    23.95  23.95  24.44  25.45  26.95 ms
    //     OURS rise     1.00   1.50   2.00   3.99   5.99 ms   <- IS the window
    // Ours has no rise at all: the number tracks the window length dead on, so
    // the 3.99 in the objective is the probe measuring itself. The machine's
    // 13.5 ms does not move across a 3x window change, so it is signal.
    // The tail is what rises, and it rises BROADBAND. Per-band envelope peaks in
    // the reference land at 34.8-37.7 ms in eight of ten bands and each gains
    // 2.5-6.3 dB between 25 ms and its own peak; ours peak at 23-32 and gain
    // 0-3.7. And the reference's spectrum at 36 ms is the same shape as at
    // 12 ms — within 3 dB across every band above 240 Hz, peaking in the same
    // 960-1.92k band — so this is one noise source through one filter arriving
    // late, not a second event in the recording. It is also not a pack fade-in:
    // a fade long enough to put the peak at 38 ms would bury burst 1, and
    // burst 1 reads -5.3 dB.
    // This does NOT reopen the fourth-pulse question the comment above closes.
    // At a 1 ms window the reference's inter-burst troughs read -33 / -32 dB at
    // 9 and 22 ms and only -16.6 dB at 30 ms: the floor UNDER the ripple lifts,
    // which is an envelope rising beneath the bursts, not another burst on top
    // of them. "Everything after 25 ms is the tail" stands; what is new is that
    // the tail is not yet at full level when it starts.
    // THE CIRCUIT. The same tail cap the two-rate discharge above is about has
    // to be CHARGED before it can discharge, and it charges through the gate's
    // own series resistance. So the tail's control voltage is
    // (1 - e^{-d/cpTailRise}) on the way up and the two-rate discharge on the
    // way down, and the envelope peaks where those cross — at
    // cpTailRise * ln(1 + cpTailTau/cpTailRise) after burst 3, which for the
    // fitted constants is 13 ms and puts the peak at 36 ms. Nothing here is a
    // shaped envelope; it is one more RC on the same node.
    // TWO-SIDED BEFORE FITTING: injecting a known rise into our own clap
    // recovers monotonically — a = 0/2/4/8/12 ms reads peak 25.4/29.4/32.4/
    // 38.4/38.4 and rise 3.99/6.98/8.98/10.98/15.96 — so the probe can see a
    // rise when one is put there, and it is not reporting one that is absent.
    // cpTailRise = 0 returns the pre-2026-08-30 circuit bit-for-bit, which is
    // the null the ladder started from. The buffer-length solver above is
    // deliberately left on the discharge-only form: a rise can only make the
    // tail quieter and therefore shorter, never longer, so the existing length
    // still covers it and the shared PRNG stream is untouched by construction.
    // THE GATE HAS A WIDTH, 2026-09-13 — and it is what fixes decay t20.
    // cc77b57 shipped the charge stage above and disclosed a regression with
    // it: decay t20 went 55.9 -> 64.9 ms against the machine's 46.9, the
    // largest row left on the voice. The cause is structural, not a bad fit.
    // With the charge and the discharge MULTIPLIED, the tail is still charging
    // through its own peak, so the first milliseconds after the peak are held
    // up by a rising term. The envelope has no corner; it cannot have one.
    // MEASURED FIRST, TWO-SIDED, AT SIX WINDOW LENGTHS — this thread has three
    // cases of a statistic that turned out to be its own probe:
    //     window (ms)      1      2      3      5      8     12
    //     REF  t20      25.9   43.9   47.9   46.4   55.9   57.9
    //     OURS t20      43.9   61.4   61.4   63.4   67.8   70.3
    // The number drifts with the window on BOTH sides, so no absolute value
    // here is quotable — but the gap is 15-20 ms at every window from 2 ms up
    // and never reverses. Read as a shape at a 10 ms window: the machine falls
    // ~20 dB in ~47 ms after its peak (tau ~25 ms) then flattens to tau ~85 ms;
    // ours took 65 ms for the first 20 dB (tau ~35 ms) then ran at tau ~46.
    // Too slow early and too fast late. The machine's knee is SHARPER than
    // ours. Our tail already had two rates; what it did not have was a corner.
    // AND THE EXISTING CONSTANTS COULD NOT BUY ONE. A full two-round ladder on
    // all four tail axes moved nothing (FITTED = {}, 0.1375 unchanged), and the
    // 42-cell cpTailRise x cpTailTau grid — they are coupled, so a coordinate
    // ladder cannot see the diagonal — shows why: t20 IS reachable there, 48.9
    // ms at rise 0.008 / tau 0.018, and it costs the attack, peak 34.43 instead
    // of 38.42 and rise 10-90 collapsing to 4.99 ms. TOTAL 0.1870. One RC
    // cannot both hold the peak out to 38 ms and drop 20 dB by 85 ms.
    // THE CIRCUIT. The gate is a pulse, and a pulse has a width. The cap
    // charges through the series resistance only while the gate is OPEN, and
    // the discharge starts from the instant it closes — so the envelope peaks
    // at the gate's trailing edge and turns a corner there. One constant, and
    // it is the one physical fact the product form leaves out.
    // cpTailGate = 0 selects the product form and returns the cc77b57 circuit
    // BIT-FOR-BIT (asserted: 93,829 samples, sample-for-sample identical).
    // WHAT IT BOUGHT, and what it cost. t20 44.9 ms vs 46.9 (0.3248 -> 0.0436),
    // rise 10-90 exactly on the machine at 16.96 (0.1716 -> 0.0000), peak held
    // at 38.42, centroid @80ms 0.1322 -> 0.0246. Against: per-band tau 0.2652
    // -> 0.3411, which is an artefact of the aggregate and worth reading before
    // treating as a loss — btau averages |log(ours/ref)| over the bands both
    // sides can measure, and on the nine the old circuit could measure the new
    // one is BETTER (0.2554 vs 0.2647). The row rises because 30-60 Hz is newly
    // measurable at 12.2 ms against the machine's 36.8, so a tenth and badly
    // matched term joins the mean. We gained low end and were charged for it.
    // NEITHER HALF WORKS ALONE, which is the evidence this is a circuit change
    // and not a fit: the gate with cpLpTau held at 0.035 scores 0.1573 and
    // cpLpTau 0.045 with no gate scores 0.1462 — both WORSE than the 0.1375
    // baseline. Only the pair is better. The buffer-length solver above DOES
    // have to know about this one (unlike cpTailRise, a width delays the
    // discharge rather than shortening it), so the gate is added there.
    cpTailGate: 0.0160,               // sec, how long the gate stays open
    // THE CLAP DARKENS AS IT DECAYS — 2026-08-18, and this is the whole defect
    // the 8/18 pass was chasing under the wrong name. Per-band tau on CP.WAV
    // falls monotonically with frequency: 110.1 ms at 120-240 Hz, 89.6, 73.9,
    // 57.7, then 26.1 / 21.0 / 19.5 above 1.92 kHz — a 5.6x tilt. One VCA on
    // already-filtered noise can only produce a FLAT tilt, and ours measured
    // flat at 33-38 ms in every band. Said the other way round, the machine's
    // centroid runs 1992 -> 2708 (20ms) -> 1647 (80ms) -> 1163 (160ms) while
    // ours sat flat and slightly RISING, which is the shape DICTIONARY.md
    // indexes as metallic. Modelled as a low-pass whose corner sweeps down
    // through the hit — one filter, three constants, and it grades the
    // per-band decay for free instead of one corner flattening it again.
    // cpLpStages is how many poles that sweep is. One pole could not make the
    // tilt steep enough: fitted at one stage the low bands still came back
    // 43/58/49/42 ms against the machine's 110/90/74/58, and pushing the tail
    // envelope out to fix them dragged the high bands out with it. Two poles
    // roll off 12 dB/oct instead of 6, which lets the tail envelope be long
    // enough for the bottom while the top still dies on schedule.
    // THE LOW END IS AUDIBLE AND THE OBJECTIVE CANNOT SEE IT — 2026-09-13,
    // ANSWERED, AND DELIBERATELY NOT FIXED. Kept here rather than in a thread
    // because the mechanism has now been built and thrown away twice.
    // THE DEFICIT, re-measured on this tree without a filter at all — a
    // whole-signal FFT, so no group delay and no window to argue about, which
    // is what the 08-30 reading got wrong with a causal 4-pole low-pass:
    //     band        0-30   30-60  60-120  120-240  240-480   480+   (dB re
    //     CP.WAV     -37.0   -46.8   -43.9    -39.3    -26.8   -0.0    total)
    //     ours       -59.2   -58.9   -56.0    -46.2    -28.5   -0.0
    // The headline "16.8 dB below 120 Hz" was hiding its own shape: the
    // machine's sub-120 energy is dominated by 0-30 Hz, most of which is below
    // hearing. In the band an ear actually has, 30-120 Hz, the deficit is
    // 12.1 dB, not 16.8.
    // THE MECHANISM TESTED. VCA control-voltage feedthrough: the tail gate's
    // own curve added back after BOTH output high-passes, so no filter change
    // can reach it. Raw, it is a near-DC blob and the objective hates it at
    // every level (0.1195 -> 0.1373 at the first step, monotone up from there)
    // — which is what 08-30 found and reported as "no level at which this
    // helps". THAT CLAIM NEEDS ONE CORRECTION: the tail CV is unipolar, so the
    // raw bleed puts its energy at literal DC, which no coupling cap passes and
    // no speaker reproduces. AC-couple it at 20 Hz, as any real output stage
    // does, and the objective stops getting worse.
    // BUT IT STILL CANNOT SEE IT. AC-coupled, the total reads 0.1177 / 0.1181 /
    // 0.1179 / 0.1178 / 0.1181 / 0.1182 across levels 0.0001 to 0.0015 — a
    // 15x change of level moving the fourth decimal non-monotonically — and the
    // whole surface over six corners x six levels lies between 0.118 and 0.126.
    // That is a STEP at zero followed by a plateau, not a fitted optimum: any
    // nonzero low-frequency floor changes which bands the per-band statistics
    // can measure, and that discretisation is the entire 0.0014. A constant
    // fitted to it would be fitted to the objective's own gate.
    // AND IT IS AUDIBLE, which is the answer the question was actually asked
    // for. At the level that closes the 30-120 Hz deficit to the machine
    // (0.004, AC-coupled) audibility.mjs reads peak NMR 28.08 dB, lit frac
    // 0.0054 — over the gate on both criteria, and still over it at half that
    // level (22.07 dB, 0.0030). So of the two branches 08-30 left open, it is
    // (b): the deficit is real, it is audible, and the canonical objective has
    // no row that can see it. Closing it will never show up as a number, and
    // nothing in this lane should be fitted to it.
    // ONE SHAPE MISMATCH, for whoever does fix it: the bleed over-delivers at
    // 30-60 Hz and under-delivers at 60-120 relative to the machine, at every
    // corner tried. Feedthrough of this envelope is the wrong spectral slope,
    // so the mechanism is probably not exactly right even though the band is.
    // The working stage is a 64-line patch in
    // files/unison/clap-t20-2026-09-13/clap-cv-bleed.patch in the studio
    // workspace; it adds no samples and does not re-roll the shared PRNG.
    cpLpStart: 22000, cpLpEnd: 850, cpLpTau: 0.045, cpLpStages: 2,
    // Second high-pass pass. Peak band balance had us +14.4 dB at 120-240 and
    // +9.2 at 240-480 against the machine, and within 3 dB everywhere above
    // 480 — one pole at 620 Hz is not steep enough to keep the thump out.
    cpHp2Hz: 1600,

    // RIM SHOT. Two resonances off a 1024-point window sized to the 13 ms hit:
    // 476.1 Hz at 0 dB and 1711.6 Hz at −5.7 dB. Damping from the band decays
    // (240-960 Hz t20 = 8.7 ms, 960-1.92k t20 = 5.8 ms — the high resonance
    // dies first, which is why the hit reads as a click and not a tone).
    rsF1: 476.1, rsF2: 1711.6, rsA2: 0.38,
    rsTau1: 0.0040, rsTau2: 0.0028, rsClick: 1.80,
    // The third mode, 2026-08-18. The 8/17 window found it (934.6 Hz at
    // -10.2 dB, and 732.3 at -13.1) and only the top two were modelled, which
    // left a 15.7 dB hole in the 960 Hz-1.92 kHz band against the machine.
    // MORE MODES, measured 2026-08-18. The 8/17 pass took two peaks off a
    // 1024-point window and stopped. Reading RS.WAV's top twelve gives a whole
    // comb — 476 / 732 / 935 / 1255 / 1475 / 1712 / 2153 / 2551 / 2974 / 3874
    // Hz at 0 / -13.1 / -10.2 / -19.7 / -20.7 / -5.7 / -17.9 / -19.2 / -18.0 /
    // -22.7 dB — and the two-mode model left a 15.7 dB hole at 960 Hz-1.92 kHz
    // and a 31.1 dB hole at 1.92-3.84 kHz. Five modes cover the comb's spine.
    rsF3: 934.6, rsA3: 0.55, rsTau3: 0.0038,
    rsF4: 2153, rsA4: 0.2, rsTau4: 0.0038,
    rsF5: 2974, rsA5: 0.13, rsTau5: 0.0030,
    // MODE AMPLITUDES REALIGNED TO THE PEAKS THEY WERE MEASURED FROM,
    // 2026-08-22. The frequencies above came off RS.WAV's top-twelve peaks, but
    // the AMPLITUDES did not — they were left to the 08-18 fitter, which was
    // still trying to make a bandlimited-free click's missing colour out of
    // sine level and pushed three of them far past what the spectrum says:
    //   mode      measured   was     inflation
    //   rsA2      0.519      1.05      2.02x     (1712 Hz, -5.7 dB)
    //   rsA3      0.309      0.65      2.10x     ( 935 Hz, -10.2 dB)
    //   rsA4      0.127      0.45      3.53x     (2153 Hz, -17.9 dB)
    //   rsA5      0.126      0.13      1.03x     (2974 Hz, -18.0 dB)
    // rsA2 at 1.05 made the 1712 Hz mode LOUDER than the 476 Hz fundamental,
    // which no reading of the reference supports. rsA5 — the one mode the
    // fitter happened to leave alone — was already dead on, which is the tell.
    // Re-laddered on the full objective they land at 0.38 / 0.55 / 0.2 / 0.13:
    // near the measured values, all interior to their ladders, none at a bound.
    // WHICH MODE LEADS. Windowed at 128 points over the first 2.9 ms the
    // machine's strongest peak is 1728 Hz, not 476 — the high mode leads the
    // hit and the low one takes over from 3 ms (479 Hz at 0 dB, 1726 still at
    // -3.9). That is why the machine reads as a click with a pitch in it. Ours
    // had it the other way round: energy(0-3ms)/energy(3-13ms) was 6.18 against
    // the machine's 1.33, i.e. our hit was five times too front-loaded.
    // The excitation, named for what it is rather than left as three literals.
    rsClickHz: 300, rsClickTau: 0.0020, rsClickLen: 0.0080,
    // THE CLICK IS BANDLIMITED, 2026-08-22. It was white noise, one-pole
    // high-passed at 300 Hz and nothing else, so it ran flat to Nyquist and put
    // us +10.0 dB at 7.68-15.36k and +21.8 at 15.36-20k against the machine —
    // "splatter", and the largest single term inside the rim's largest
    // canonical row. The machine's click leaves through a lossy network and a
    // bandlimited output stage: RS.WAV falls -8.5 dB from band 7 to band 8 and
    // -12.3 dB more into band 9 (~-17 dB/octave up there, band 9 being only 0.7
    // octaves wide). ONE POLE CANNOT DO THAT — 1.7 octaves of 6 dB/oct buys
    // -10 dB where -22 is asked — so this is two cascaded poles.
    //
    // Checked FIRST that the machine's top bands are signal and not the WAV's
    // own dither, because the last thing in this task that looked like a target
    // turned out to be a noise floor. Within-band against RS.WAV's own per-band
    // floor (analysis/band-floor.mjs), band 8 sits 40.1 dB clear of its floor
    // and band 9 sits 27.5 dB clear. Real machine, so a real target.
    // Order matters as much as corner, and the two trade against each other.
    // A GENTLE filter placed LOW does close bands 8 and 9, but it takes band 7
    // with it — 2 poles at 4 kHz measures -7.2 dB at 3.84-7.68k where we were
    // already right, and the full objective rejects it (0.1557 against 0.1228).
    // The machine's shape is the opposite: flat through band 7, then a cliff.
    // That is what an output stage's anti-alias filter looks like, so the model
    // is a STEEP filter placed HIGH rather than a gentle one placed low.
    //
    // THE CLIFF WAS NEVER STEEP, AND THE CLICK HELD TOO LONG, 2026-10-16. The
    // 10/14 kit judge still read +11.6 dB at 7.68-15.36k and +19.9 at 15.36-20k.
    // Read five ways on both sides (analysis/rim-top-probe.mjs) the excess is
    // real on every read, and the ring alone has nothing up there. Two causes:
    //   1. onePoleLP is the impulse-invariant pole, which flattens out near
    //      Nyquist — at 13 kHz it reaches only -2.7 dB at 22 kHz, so three of
    //      them cut 8 dB where the 08-22 note assumed a cliff. The click's poles
    //      are now rcPoleLP, the bilinear form, which falls to a zero at Nyquist
    //      as the RC does. Constants unchanged, that alone takes 15.36-20k
    //      +19.9 -> +10.0.
    //   2. TIME. The machine's top (>7.68k, 64- and 256-pt windows agree) starts
    //      ~-16 dB re the hit's peak and falls smoothly, ~1.7 ms tau, into the
    //      dither by 10 ms. Ours started 5 dB brighter, held flat for 5 ms on a
    //      5 ms tau, and was then CUT at rsClickLen — a step at -9 dB. So the
    //      click is shorter (2 ms tau), louder to keep its body (1.8), and long
    //      enough to end in its own decay (8 ms = 4 tau) rather than a cut.
    // With a real pole the corner comes DOWN: two poles at 8 kHz. Kit judge top
    // bands +11.6/+19.9 -> +3.4/-1.3, top-band envelope off the machine's by
    // 2.5 dB mean against 5.9. Full numbers in RESULT.md of the 10/16 pass.
    rsClickLp: 8000, rsClickLpPoles: 2,
    // THE DAMPER, 2026-08-30 — the rim's decay has a KNEE, and the knee is why
    // three passes of tau laddering could not reach t40.
    //
    // WHAT THE REFERENCE DOES. RS.WAV's decay is not one rate and not a smooth
    // acceleration. It is two straight segments in dB with a corner between
    // them. Fitted separately over -2..-16 dB and -18..-50 dB, read at FIVE
    // window lengths so the corner cannot be an artefact of the analysis
    // window (1 / 2 / 3 / 5 / 8 ms):
    //   REF   seg1 tau  6.78 / 5.15 / 4.79 / 4.52 / 4.33 ms
    //         seg2 tau  1.10 / 1.21 / 1.20 / 1.21 / 1.21 ms   <- flat
    //   OURS  seg1 tau  4.34 / 3.65 / 3.61 / 3.60 / 3.62 ms
    //         seg2 tau  4.17 / 3.98 / 3.96 / 3.96 / 3.95 ms   <- one rate
    // The machine's second segment reads 1.2 ms at every window from 1 to 8 ms.
    // A statistic that does not move as the window changes by 8x is not a
    // window effect. The corner sits at the -16 dB crossing, 10.0 ms in on the
    // least-smeared (1 ms) read.
    //
    // WHY THIS IS NOT THE CLOSED QUESTION. d4cae29 proved no ADDITIVE decay
    // stage can reach this: a sum of exponentials is a log-sum-exp of affine
    // functions, so its dB envelope can only ever DEcelerate. That proof is
    // sound and it is not violated here, because this stage is MULTIPLICATIVE.
    // In dB a product is a sum, so exp(-t/tau) x exp(-(t-t0)/g) is piecewise
    // linear with a STEEPER second segment — an accelerating decay, reachable,
    // and reachable only this way. The circuit reading is a damper that lands
    // on the ringing network when the trigger one-shot's pulse ends, and it is
    // the exact mirror of the clap's cpTailSlow (e91ba61), where a junction
    // LEAVING the load made the decay slow down instead.
    //
    // NOR IS IT THE TRUNCATION THAT WAS DISPROVED. Truncation is an instant cut
    // to zero and reads tail tonality 0.000. This keeps ringing to -70 dB over
    // the following 5 ms; the tail frames still hold real signal.
    //
    // MEASURED FIRST, THEN LADDERED, AND THE TWO AGREE. rsGateAt 0.010 is the
    // measured corner. rsGateTau 0.0022 against the modes' own ~4 ms gives an
    // effective second-segment tau of 1.4 ms by hand and 1.58 ms measured, in
    // reach of the machine's 1.20 from 3.96. Both won a joint 8x7 grid, not a
    // coordinate descent — the neighbourhood reads 0.04-0.06 throughout, so
    // this is a plateau rather than a spike.
    //
    // STILL SHORT, DISCLOSED. Our seg2 reads 1.58 ms against the machine's
    // 1.20, so the damper is about 30% slow even at the objective's optimum,
    // and the per-frame bed measurement at 11.6 ms reads 0.886 tonal against
    // the machine's 0.704. There is a real broadband-in-the-tail remainder
    // underneath this; the damper is most of the answer, not all of it.
    rsGateAt: 0.010, rsGateTau: 0.0022,

    // TOMS. Decay per family from the corpus, taken at the middle of each
    // TUNING knob, with the small shortening the knob actually causes folded in
    // as `tomTauTilt` (LT 89.9→86.1 ms over the whole knob is −4.2%).
    ltTau: 0.0875, mtTau: 0.0579, htTau: 0.0418,
    tomTauTilt: -0.05,
    // The bridged-T's pitch drop. Small — a tom is nearly a steady sine by
    // 10 ms, unlike the kick, which sweeps 2.4x.
    tomDrop: 0.09, tomDropTau: 0.014,
    tomClick: 0.16, tomClickHp: 1800, tomClickTau: 0.0016,

    // HATS — THE BAND-PASS AHEAD OF THE VCA, AND THE HIGH-PASS AFTER IT.
    // 2026-10-16. The machine's hat path is six squares -> an active band-pass
    // (the high one of the two the metal section has) -> the VCA -> a
    // Sallen-Key high-pass. This file had the high-pass only, as two cascaded
    // one-poles, so the bank's fundamentals reached the output 12 dB/oct down;
    // a square's own 1/h spectrum gives 6 of that back, and the 10/14 kit judge
    // read both hats 17-37 dB hot from 240 Hz to 3.84 kHz (NMR 29.8 / 32.4).
    // band-floor.mjs said the machine's low-mid is real signal 23-45 dB over its
    // own floor, so the excess was ours, not the reference's absence.
    //
    // Laddered on both scales at once (analysis/hat-bp-probe.mjs; ~420 cells:
    // centre 7.1-10 kHz, Q 0.4-2, high-pass Q 0.5-1.4, corner x0.6-1.65).
    // Literature puts the band-pass near 7.1 kHz; against these references
    // 8-9 kHz is a plateau and 7.1 kHz costs the open hat ~0.04 canonical, so
    // the centre is the measured one. A Butterworth knee (0.707) beats two
    // coincident poles on the open hat; the corners moved up (x1.3 closed, x1.2
    // open, folded into the ranges in hats()) because the band-pass's upper
    // skirt darkens what the high-pass leaves. hhBpHz 0 removes the band-pass;
    // hhHpQ 0 returns the two one-pole high-passes.
    //   hatClosed  bands off 3 -> 1, band RMS 19.05 -> 2.77 dB, canon 0.1211 -> 0.1050
    //   hatOpen    bands off 4 -> 1, band RMS 19.55 -> 4.07 dB, canon 0.1893 -> 0.1363
    // (pre-VCA high-pass; the final order is measured in RESULT.md)
    hhBpHz: 8000, hhBpQ: 1.25, hhHpQ: 0.707,

    // SNARE — THE SECOND BODY OSCILLATOR, AND THE NOISE BAND. 2026-10-16.
    // The 10/14 kit judge read the snare +11.5 dB at 240-480 and 5-6 dB short
    // everywhere above 3.84 kHz (NMR 12.4). Read two-sided off ref-snare.wav
    // with a 2 Hz DFT before anything was laddered: the machine's two bridged-T
    // partials sit at 172 and 340 Hz (x1.98, not x1.83), the upper one 9.3 dB
    // under the lower in the first 46 ms and 15.9 dB under from 10 ms — it has
    // its OWN, faster decay. Ours was at x1.83, 4.1 dB under, decaying with
    // the lower one. So the upper partial gets its measured ratio, its level and
    // its own tau (sdF2TauK x the body's); the noise band-pass moves up x1.5
    // (858 + 4950 * TONE, was 572 + 3300) and widens (Q 0.85 -> 0.65).
    //
    // Laddered on canon-808 and the kit judge together (~460 cells), then
    // re-run through the sdSnappy grid ladder (analysis/snappy-ladder.mjs, the
    // machine's five SNAPPY cells read live from the pack). A noise GAIN was
    // the biggest single lever on the canon (0.3555 -> 0.0957 at x2) and was
    // REJECTED there: it is what SNAPPY scales, and x1.4 took the ladder from
    // 0.0647 to 0.1007. Noise gain stays 1. sdNzTau: 32 ms is the canon optimum
    // of 28.4 / 32 / 36 / 40 ms with this body (0.1706 / 0.1342 / 0.1445 /
    // 0.1896), so the noise decay floor is the sn100 row's and stays.
    //   canon 0.3555 -> 0.1342, kit-judge band RMS 5.45 -> 0.85 dB, bands off 4 -> 0,
    //   snappy ladder RMS 0.0647 -> 0.0547 (the 0.0225 on RANGE.sdSnappy is stale).
    // Prior circuit: sdF2Ratio 1.83, sdF2Amp 0.62, sdF2TauK 1, sdNzBpQ 0.85, centre x1.
    sdF2Ratio: 1.98, sdF2Amp: 0.30, sdF2TauK: 0.7, sdNzBpQ: 0.65, sdNzTau: 0.032,
  };
  U.CIRCUIT_808 = CIRCUIT;

  // ---- bass drum -----------------------------------------------------------

  function bassDrum(p, rnd) {
    const tau = p.bdDecay;
    const x = alloc(Math.min(2.6, tau * 8 + 0.06));
    const fEnd = p.bdTune;
    const fStart = fEnd * 2.4;
    // A higher-tuned drum sweeps down faster — the network's Q rises with pitch.
    const tauP = 0.03183 - 0.013 * p.pos.bdTune;
    let ph = 0, ph2 = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const f = fEnd + (fStart - fEnd) * Math.exp(-t / tauP);
      ph += (2 * Math.PI * f) / SR;
      ph2 += (2 * Math.PI * f * 2) / SR;
      // ONSET.bdDepth is ZERO on purpose — see ONSET above. The machine's kick
      // is at full amplitude on its first half-cycle; the 14 ms "rise" the rig
      // reports is its own window rippling against a 55 Hz waveform. The term
      // stays so analysis/onset-ladder.mjs can re-derive that, and multiplies
      // by exactly 1.0 while the depth is zero.
      const env = Math.exp(-t / tau) * (1 - ONSET.bdDepth * Math.exp(-t / ONSET.bdRise));
      x[i] = (Math.sin(ph) + 0.13 * Math.sin(ph2) * Math.exp(-t / 0.012)) * env;
    }
    // TONE: the trigger pulse itself, high-passed, sitting in front of the ring.
    const cn = Math.round(0.006 * SR);
    const click = new Float32Array(cn);
    for (let i = 0; i < cn; i++) {
      const t = i / SR;
      click[i] = ((rnd() * 2 - 1) * 0.5 + (i === 0 ? 1 : 0)) * Math.exp(-t / 0.0009);
    }
    onePoleHP(click, 1400);
    for (let i = 0; i < cn && i < x.length; i++) x[i] += click[i] * p.bdTone * 0.9;
    // HALF-CYCLE ASYMMETRY, 2026-08-17. See CIRCUIT.bdAsym. Applied BEFORE the
    // output-stage saturation, because on the machine it is the ringing network
    // that is asymmetric and the output stage that then rounds the result — the
    // other order would have the saturator flatten the asymmetry it is supposed
    // to pass on. At bdAsym = 0 this loop is `x + 0*x*x`, which is exactly x in
    // IEEE754, so the drum is bit-identical to one without the term.
    if (CIRCUIT.bdAsym !== 0) {
      for (let i = 0; i < x.length; i++) x[i] = x[i] + CIRCUIT.bdAsym * x[i] * x[i];
      onePoleHP(x, 12);   // the output stage's AC coupling: take the DC back out
    }
    // output-stage saturation: rounds the transient, thickens the fundamental
    const k = Math.tanh(1.25);
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * 1.25) / k;
    return normalize(shape(x), 0.98 * p.bdLevel);
  }

  // ---- snare ---------------------------------------------------------------

  // DECAY, read off the machine's own panel grid rather than fitted blind.
  //
  // The 08-11 rig's Finding 1 (snare decay far too long) and Finding 4 (our TONE
  // knob lengthens the hit; the machine's does not) are the same bug seen twice,
  // and measuring the corpus's 25 TONE x SNAPPY cells says what the shape should
  // be. Machine tauMs, rows TONE 0..100, cols SNAPPY 0..100:
  //
  //            sn0   sn25   sn50   sn75  sn100
  //    tn0    28.5   28.5   28.7   31.0   30.4
  //   tn25    28.5   28.6   28.4   29.8   30.6
  //   tn50    27.5   27.6   28.4   29.4   32.6
  //   tn75    22.3   22.4   26.8   30.6   31.8
  //  tn100    16.1   16.1   25.4   29.5   31.3
  //
  // Read the edges. At SNAPPY 0 the tail is the drum alone (the machine's tail
  // tonality there is 0.98-0.99 at every TONE), so that column IS the body decay:
  // 28.5 ms falling to 16.1 as TONE opens. At SNAPPY 100 the tail is the noise,
  // and it sits at ~31 ms no matter where TONE is. So the machine's TONE shortens
  // the BODY and leaves the NOISE alone — ours did the opposite, stretching the
  // noise from 32 to 137 ms while the drum barely moved. Hence:
  //
  //   tauBody  = 16.1 ms + 12.4 ms * (1 - TONE)     the sn0 column, endpoint to endpoint
  //   tauNoise = 32 ms, flat                         the sn100 row, which is flat
  //
  // Laddered over all 25 cells against the machine (mean |log ratio|, lower is
  // better) — the shaped model beats both today's and a fully flat pair:
  //
  //   candidate                       tau     t20     t40
  //   current                      1.0465  0.9851  1.0097
  //   flat 32/26 (no TONE term)    0.1091  0.2292  0.1037
  //   16.1+12.4 / 32 flat  <-      0.1004  0.1820  0.0892
  //
  // TONE now only moves the noise's bandpass, which is what a TONE knob is for.
  function snareDrum(p, rnd) {
    const tauBody = 0.01687 + 0.0124 * (1 - p.pos.sdTone);
    const tauNoise = CIRCUIT.sdNzTau;
    const x = alloc(Math.max(tauBody, tauNoise) * 7 + 0.03);
    const noise = new Float32Array(x.length);
    for (let i = 0; i < noise.length; i++) noise[i] = rnd() * 2 - 1;
    bandpass(noise, 858.15 + 4950 * p.pos.sdTone, CIRCUIT.sdNzBpQ);   // x1.5 on 2026-10-16
    onePoleHP(noise, 700);
    const f1 = p.sdTune, f2 = f1 * CIRCUIT.sdF2Ratio;
    const tau2 = tauBody * CIRCUIT.sdF2TauK;
    const snap = p.sdSnappy;
    let p1 = 0, p2 = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p1 += (2 * Math.PI * f1) / SR;
      p2 += (2 * Math.PI * f2) / SR;
      const body = Math.sin(p1) * Math.exp(-t / tauBody) + CIRCUIT.sdF2Amp * Math.sin(p2) * Math.exp(-t / tau2);
      const nz = noise[i] * Math.exp(-t / tauNoise);
      // The noise term used to be `0.30 + 0.95 * snap` — a floor of 0.30 that no
      // SNAPPY setting could remove, so our snare was never the tonal drum the
      // machine is at SNAPPY 0 (tail tonality 0.98-0.99 there, ours ~0.5). Same
      // value at snap = 1 (1.25), but the knob now actually reaches zero.
      x[i] = body * (1 - 0.60 * snap) + nz * (1.25 * snap);
    }
    return normalize(shape(x), 0.95 * p.sdLevel);
  }

  // ---- hats ----------------------------------------------------------------
  // The machine's six metallic oscillators. Fixed, inharmonic, and the reason
  // an 808 hat sounds like nothing else.
  const OSC = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];

  // FREQUENCY JITTER — the thing that makes this a bank of oscillators rather
  // than a chord. Added 2026-08-13, and it is the largest single change in this
  // file since it was written.
  //
  // The machine's six oscillators are free-running Schmitt triggers, and their
  // edge timing is genuinely noisy. Six IDEAL squares are not: they are a line
  // spectrum, and the measurement said so loudly — tonal fraction 0.64-0.71 at
  // 20-40 ms against the reference machine's 0.24-0.27, on both hats, at every
  // panel position. That gap is why the 08-12 fitter AND Jeff's ear, blind to
  // each other, both ran ohTone to its darkest, least-detuned rail: they were
  // both trying to buy noise with a tone control, which does not sell it.
  //
  // WHAT WAS MEASURED BEFORE THIS WAS WRITTEN (analysis/hat-variants.mjs, twelve
  // candidates over both hats and three panel cells):
  //   detune spread   ±3% / ±8% per oscillator: tonality 0.64 -> 0.68 / 0.66.
  //                   NOTHING. Moving partials around does not fill the space
  //                   between them, and this was the obvious first idea.
  //   noise blend     15% / 35% band-limited noise: tonality does fall (0.19 /
  //                   0.09) — and the centroid rises 12856 / 14228 Hz against
  //                   the machine's 11122. It buys the number by making a
  //                   different, brighter instrument. Rejected on the centroid.
  //   extra partials  six more inharmonic oscillators: 0.58. Half the distance,
  //                   twice the CPU, and the bank stops being six oscillators.
  //   jitter          ±6% at a 90 Hz wander: 0.22 / 0.17 / 0.22 against the
  //                   machine's 0.27 / 0.20 / 0.32, and the centroid error
  //                   IMPROVES (open hat -3.0% -> -0.2%). This one.
  //
  // The depth was laddered, not guessed: mean |Δtonality| across both hats and
  // three cells reads 0.422 at zero, 0.097 at ±4%, 0.046 at ±6%, 0.052 at ±7%,
  // 0.071 at ±10%. ±6% is the floor of that curve, not the end of it.
  //
  // It is NOT a panel knob. A machine's oscillators do not have a jitter
  // control; this is a property of the circuit, so it is a constant here.
  const HAT_JITTER = 0.06;      // ±6% instantaneous frequency
  const HAT_JITTER_HZ = 90;     // how fast it wanders

  // Smooth random walk in [-1, 1], one value per sample: white noise through a
  // one-pole, renormalised. Deterministic from HAT_SEED — the same walk on
  // every render, forever, which is what keeps a token's song a fixed thing.
  function jitterWalk(n, rateHz, rnd) {
    const w = new Float32Array(n);
    const a = 1 - Math.exp((-2 * Math.PI * rateHz) / SR);
    let y = 0, peak = 1e-9;
    for (let i = 0; i < n; i++) {
      y += a * ((rnd() * 2 - 1) - y);
      w[i] = y;
      const m = Math.abs(y); if (m > peak) peak = m;
    }
    for (let i = 0; i < n; i++) w[i] /= peak;
    return w;
  }

  // Band-limited square bank: odd harmonics summed up to just under Nyquist.
  // Naive squares fold audibly here — the hat's whole signal lives ABOVE 6 kHz,
  // which is exactly where the aliased partials land, so band-limiting is not
  // fussiness, it is the difference between a hat and a ring modulator.
  //
  // Every harmonic rides the SAME accumulated phase (h * phi). That is what
  // makes this one jittering oscillator instead of a pile of unrelated detuned
  // sines — the whole square wobbles, the way an actual oscillator does.
  // The jitter walk is always generated at BANK_MAX and then used up to `n`, so
  // that a given seed produces ONE realization regardless of how long the bank
  // is asked for. It used to be generated at `n` — and since `n` follows the OPEN
  // hat's decay while the CLOSED hat is cut from the same bank, turning the open
  // hat's knob silently re-rolled the closed hat's noise. The extra cost is the
  // walk loop only; the expensive harmonic sum still runs over `n` alone.
  const BANK_MAX = Math.round(1.35 * SR);
  // The bank is a pure function of (n, detune) — its only other input is the
  // FIXED `HAT_SEED` prng, handed in fresh on every call — and `hats()` only
  // ever COPIES out of it (`ch.set(bank.subarray(…))`, `oh.set(bank)`), never
  // writes into it. So a cache here is bit-identical by construction, not
  // approximately identical.
  //
  // Why it exists: this loop is ~13.7M `Math.sin` calls (6 oscillators x ~40 odd
  // harmonics x up to 1.35 s), which is essentially all of build808's ~1.1 s.
  // A live panel — a knob you turn and hear — cannot pay that on every move.
  // With the cache, turning any knob that is not a HAT knob costs ~100 ms.
  // Small and keyed, not unbounded: only two knobs feed it, so the working set
  // is tiny, and the cap keeps a long session from holding megabytes of stale
  // banks.
  const BANK_CACHE = new Map();
  const BANK_CACHE_MAX = 24;
  function oscBank(n, detune, rnd) {
    const key = n + ":" + detune;
    const hit = BANK_CACHE.get(key);
    if (hit) return hit;
    const x = oscBankBuild(n, detune, rnd);
    if (BANK_CACHE.size >= BANK_CACHE_MAX) BANK_CACHE.delete(BANK_CACHE.keys().next().value);
    BANK_CACHE.set(key, x);
    return x;
  }

  function oscBankBuild(n, detune, rnd) {
    const x = new Float32Array(n);
    const ceiling = (SR / 2) * 0.92;
    const phi = new Float64Array(n);
    for (const f0 of OSC) {
      const f = f0 * detune;
      const hMax = Math.floor(ceiling / f);
      if (hMax < 1) continue;
      const jw = jitterWalk(BANK_MAX, HAT_JITTER_HZ, rnd);
      const base = (2 * Math.PI * f) / SR;
      let ph = 0;
      for (let i = 0; i < n; i++) { phi[i] = ph; ph += base * (1 + HAT_JITTER * jw[i]); }
      for (let h = 1; h <= hMax; h += 2) {
        const amp = 1 / h;
        for (let i = 0; i < n; i++) x[i] += Math.sin(h * phi[i]) * amp;
      }
    }
    return x;
  }

  // The Sallen-Key stage after the hat VCA — see hhHpQ.
  function hatHP(x, hz) {
    if (CIRCUIT.hhHpQ > 0) return biquadHP(x, hz, CIRCUIT.hhHpQ);
    onePoleHP(x, hz); return onePoleHP(x, hz);
  }

  function hats(p) {
    // ONE bank, both voices — the shared oscillator section of the real thing.
    const ohLen = Math.min(1.35, p.ohDecay * 7 + 0.04);
    const chLen = Math.min(ohLen, p.chDecay * 7 + 0.02);
    const detune = 0.89125 + 0.13 * p.pos.ohTone;      // homage drift, one bank
    const bank = oscBank(Math.round(ohLen * SR), detune, U.makePrng(HAT_SEED).r);

    // closed: short slice of the bank, its own high-pass, hard VCA decay
    const ch = new Float32Array(Math.round(chLen * SR));
    ch.set(bank.subarray(0, ch.length));
    // 9117..16917 (x1.3 on 2026-10-16, see hhBpHz). It was 7013..13013: the
    // old top was 10800 before that, and the machine's own closed hat measures
    // 11122 Hz at 20 ms — ABOVE it. That is the rail both the 08-12 fitter and
    // Jeff's ear hit from opposite directions.
    const chHz = 9116.6 + 7800 * p.pos.chTone;
    if (CIRCUIT.hhBpHz > 0) bandpass(ch, CIRCUIT.hhBpHz, CIRCUIT.hhBpQ);
    onePoleLP(ch, 15500);
    for (let i = 0; i < ch.length; i++) ch[i] *= Math.exp(-(i / SR) / p.chDecay);
    hatHP(ch, chHz);

    // open: the full bank, a slightly lower corner, and a two-stage envelope —
    // the machine's open hat drops fast off the transient and then rings.
    const oh = new Float32Array(bank.length);
    oh.set(bank);
    const ohHz = 4230 + 4080 * p.pos.ohTone;   // x1.2 on 2026-10-16 (was 3525 + 3400)
    if (CIRCUIT.hhBpHz > 0) bandpass(oh, CIRCUIT.hhBpHz, CIRCUIT.hhBpQ);
    onePoleLP(oh, 15500);
    for (let i = 0; i < oh.length; i++) {
      const t = i / SR;
      oh[i] *= (0.34 * Math.exp(-t / (p.ohDecay * 0.16)) + 0.72 * Math.exp(-t / p.ohDecay)) *
        (1 - ONSET.ohDepth * Math.exp(-t / ONSET.ohRise));
    }
    hatHP(oh, ohHz);
    return {
      hatClosed: normalize(shape(ch), 0.62 * p.chLevel),
      hatOpen: normalize(shape(oh), 0.66 * p.ohLevel),
    };
  }

  // ---- toms ----------------------------------------------------------------
  // Same ring as the bass drum, damped harder, plus the trigger pulse as an
  // audible thud. `fEnd` is the TUNING knob; `tau` is the circuit's, not a
  // knob's, and tilts slightly with tuning because the machine's does.
  function tomVoice(fEnd, tau, pos, level, rnd) {
    const t7 = tau * (1 + CIRCUIT.tomTauTilt * pos);
    const x = alloc(t7 * 8 + 0.04);
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const f = fEnd * (1 + CIRCUIT.tomDrop * Math.exp(-t / CIRCUIT.tomDropTau));
      ph += (2 * Math.PI * f) / SR;
      x[i] = Math.sin(ph) * Math.exp(-t / t7);
    }
    const cn = Math.round(0.008 * SR);
    const click = new Float32Array(cn);
    for (let i = 0; i < cn; i++) click[i] = (rnd() * 2 - 1) * Math.exp(-(i / SR) / CIRCUIT.tomClickTau);
    onePoleHP(click, CIRCUIT.tomClickHp);
    for (let i = 0; i < cn && i < x.length; i++) x[i] += click[i] * CIRCUIT.tomClick;
    return normalize(shape(x), 0.92 * level);
  }

  // ---- hand clap -----------------------------------------------------------
  // ONE noise source, ONE bandpass, a VCA opened four times. The order matters:
  // the gate is applied to the FILTERED noise, so every burst and the tail are
  // the same filter ringing — which is the difference between an 808 clap and
  // four separate noise events glued together.
  function handClap(p, rnd) {
    // How long the buffer has to be is set by the SLOW rate, not by cpTailTau,
    // so it is solved rather than written as a multiple of one constant. The
    // cut level is the level the old single-stage tail was cut at
    // (cpTailLevel * e^-8), so at cpTailSlow = 0 this returns exactly
    // cpTailTau * 8 and the buffer — and therefore every rnd() draw after the
    // clap — is bit-identical to before the two-stage tail existed.
    const tailSec = (() => {
      const cut = Math.exp(-8), s = CIRCUIT.cpTailSlow;
      // The gate holds the discharge off for cpTailGate seconds, so the buffer
      // has to be that much longer or the tail is truncated mid-decay.
      const w = CIRCUIT.cpTailGate > 0 ? CIRCUIT.cpTailGate : 0;
      if (s <= 0) return w + CIRCUIT.cpTailTau * 8;
      const g = (t) => (1 - s) * Math.exp(-t / CIRCUIT.cpTailTau) + s * Math.exp(-t / CIRCUIT.cpTailTau2);
      let lo = 0, hi = Math.max(CIRCUIT.cpTailTau, CIRCUIT.cpTailTau2) * 24;
      for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (g(mid) > cut) lo = mid; else hi = mid; }
      return w + hi;
    })();
    const len = CIRCUIT.cpGap1 + CIRCUIT.cpGap2 + tailSec + 0.03;
    const x = alloc(len);
    for (let i = 0; i < x.length; i++) x[i] = rnd() * 2 - 1;
    bandpass(x, CIRCUIT.cpBandHz, CIRCUIT.cpQ);
    onePoleHP(x, CIRCUIT.cpHpHz);
    const t1 = 0, t2 = CIRCUIT.cpGap1, t3 = CIRCUIT.cpGap1 + CIRCUIT.cpGap2;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      let g = 0;
      if (t >= t1) g += Math.exp(-(t - t1) / CIRCUIT.cpBurstTau);
      if (t >= t2) g += Math.exp(-(t - t2) / CIRCUIT.cpBurstTau);
      if (t >= t3) {
        g += Math.exp(-(t - t3) / CIRCUIT.cpBurstTau);
        const d = t - t3, s = CIRCUIT.cpTailSlow;
        // The cap charges through the gate's series resistance on the way up
        // and discharges two-rate on the way down — see cpTailRise.
        const w = CIRCUIT.cpTailGate;
        // Two forms of the same node, selected by whether the gate has a WIDTH.
        // w = 0: charge and discharge run together and MULTIPLY, which is what
        // cc77b57 shipped. w > 0: the gate holds open for w seconds — the cap
        // only charges while it is open, and the discharge starts from the
        // instant it closes. The second form has a CORNER; the product form
        // rounds it off by construction. See cpTailGate.
        const chg = CIRCUIT.cpTailRise > 0 ? 1 - Math.exp(-d / CIRCUIT.cpTailRise) : 1;
        if (w > 0) {
          const held = CIRCUIT.cpTailRise > 0 ? 1 - Math.exp(-w / CIRCUIT.cpTailRise) : 1;
          g += CIRCUIT.cpTailLevel * (d <= w ? chg
            : held * ((1 - s) * Math.exp(-(d - w) / CIRCUIT.cpTailTau) +
                      s * Math.exp(-(d - w) / CIRCUIT.cpTailTau2)));
        } else {
          g += CIRCUIT.cpTailLevel * chg * ((1 - s) * Math.exp(-d / CIRCUIT.cpTailTau) +
                                            s * Math.exp(-d / CIRCUIT.cpTailTau2));
        }
      }
      x[i] *= g;
    }
    // The decay tilt. A one-pole low-pass whose corner falls from cpLpStart to
    // cpLpEnd with time constant cpLpTau: early in the hit it is effectively
    // open, so the bursts keep their top; by the tail it has closed onto the
    // band, so the high bands die while the low ones ring on. This is what
    // produces a graded per-band tau instead of a flat one — see CIRCUIT above.
    {
      const dLo = CIRCUIT.cpLpEnd, dSpan = CIRCUIT.cpLpStart - CIRCUIT.cpLpEnd;
      const k = -2 * Math.PI / SR;
      for (let s = 0; s < CIRCUIT.cpLpStages; s++) {
        let y = 0;
        for (let i = 0; i < x.length; i++) {
          const hz = dLo + dSpan * Math.exp(-(i / SR) / CIRCUIT.cpLpTau);
          const a = 1 - Math.exp(k * hz);
          y += a * (x[i] - y);
          x[i] = y;
        }
      }
    }
    onePoleHP(x, CIRCUIT.cpHp2Hz);
    return normalize(shape(x), 0.90 * p.cpLevel);
  }

  // ---- rim shot ------------------------------------------------------------
  // A resonator rung once and damped hard. Two modes and the trigger click,
  // over in about 13 ms — which is why it cuts through a mix at a level that
  // would be inaudible on any other voice.
  function rimShot(p, rnd) {
    const x = alloc(0.06);
    let p1 = 0, p2 = 0, p3 = 0, p4 = 0, p5 = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p1 += (2 * Math.PI * CIRCUIT.rsF1) / SR;
      p2 += (2 * Math.PI * CIRCUIT.rsF2) / SR;
      p3 += (2 * Math.PI * CIRCUIT.rsF3) / SR;
      p4 += (2 * Math.PI * CIRCUIT.rsF4) / SR;
      p5 += (2 * Math.PI * CIRCUIT.rsF5) / SR;
      x[i] = Math.sin(p1) * Math.exp(-t / CIRCUIT.rsTau1) +
        CIRCUIT.rsA2 * Math.sin(p2) * Math.exp(-t / CIRCUIT.rsTau2) +
        CIRCUIT.rsA3 * Math.sin(p3) * Math.exp(-t / CIRCUIT.rsTau3) +
        CIRCUIT.rsA4 * Math.sin(p4) * Math.exp(-t / CIRCUIT.rsTau4) +
        CIRCUIT.rsA5 * Math.sin(p5) * Math.exp(-t / CIRCUIT.rsTau5);
    }
    const cn = Math.round(CIRCUIT.rsClickLen * SR);
    const click = new Float32Array(cn);
    for (let i = 0; i < cn; i++) click[i] = (rnd() * 2 - 1) * Math.exp(-(i / SR) / CIRCUIT.rsClickTau);
    onePoleHP(click, CIRCUIT.rsClickHz);
    // Bilinear poles, so the top keeps falling to Nyquist. See rsClickLp.
    if (CIRCUIT.rsClickLp > 0 && CIRCUIT.rsClickLp < SR / 2) {
      for (let k = 0; k < CIRCUIT.rsClickLpPoles; k++) rcPoleLP(click, CIRCUIT.rsClickLp);
    }
    for (let i = 0; i < cn && i < x.length; i++) x[i] += click[i] * CIRCUIT.rsClick;
    // THE DAMPER. Applied to the summed ring, MULTIPLICATIVELY — see rsGateAt.
    if (CIRCUIT.rsGateAt > 0) {
      const g0 = Math.round(CIRCUIT.rsGateAt * SR);
      for (let i = g0; i < x.length; i++) x[i] *= Math.exp(-((i - g0) / SR) / CIRCUIT.rsGateTau);
    }
    return normalize(shape(x), 0.88 * p.rsLevel);
  }

  // ---- build ---------------------------------------------------------------

  // panel -> the four core voices as Float32Arrays at 44.1k. drums.js resamples
  // if the context runs at another rate.
  // ORDER IS PART OF THE CONTRACT: every voice below draws from ONE fixed-seed
  // noise stream, so inserting a voice in the middle would re-roll the noise of
  // everything after it. New voices go on the END, after the snare.
  U.build808 = function (panel) {
    const rnd = U.makePrng(NOISE_SEED).r;
    const h = hats(panel);
    return {
      kick: bassDrum(panel, rnd),
      snare: snareDrum(panel, rnd),
      hatClosed: h.hatClosed,
      hatOpen: h.hatOpen,
      clap: handClap(panel, rnd),
      rim: rimShot(panel, rnd),
      tomLo: tomVoice(panel.ltTune, CIRCUIT.ltTau, panel.pos.ltTune, panel.tomLevel, rnd),
      tomMid: tomVoice(panel.mtTune, CIRCUIT.mtTau, panel.pos.mtTune, panel.tomLevel, rnd),
      tomHi: tomVoice(panel.htTune, CIRCUIT.htTau, panel.pos.htTune, panel.tomLevel, rnd),
    };
  };

  // ACCENT is the machine's one global knob: an accented step is louder, and on
  // the real thing everything else drops slightly to make room. Gain only —
  // the analogue accent also stiffens the bass drum's attack, which this does
  // not model. Roughly loudness-neutral across the knob's range on purpose, so
  // the accent draw changes the groove's shape and not the song's level.
  U.accent808 = function (panel) {
    const a = panel.accent;
    return { hit: 1 + 0.42 * a, rest: 1 - 0.13 * a };
  };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/linn.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// linn.js — THE STUDIO MACHINE. A Linn-family (LM-1 / LinnDrum lineage)
// drum computer: the new wave / synth-pop / 80s R&B kit.
//
// Homage, not trademark: nothing user-facing names a model number.
//
// WHAT IS DIFFERENT ABOUT THIS MACHINE. The 808 synthesises its drums from
// circuits. This machine PLAYED BACK short recordings of acoustic drums from
// EPROMs. Unison ships no samples, ever, so the "recordings" here are
// synthesised at build time from math (an acoustic-ish source per voice) and
// then run through the machine's own DATA PATH, which is where its character
// lives. That path is this file's circuit model, in the order a hit takes it:
//
//   1. THE EPROM. The source is resampled to the machine's native sample clock
//      (the converter's epromHz) behind a gentle anti-alias pole, then quantised to 8 bits
//      through a mu-law COMPANDER: coarse steps at the top of the range, fine
//      ones near zero, so the body of a hit is gritty and the tail is clean
//      until it falls into the last few codes. The EPROM also has a LENGTH
//      (CAP per voice): a sample that is still ringing when its chip runs out
//      simply stops. The machine's open hat is exactly that.
//   2. THE CLOCK. Each voice has its own playback clock and TUNE is that
//      clock's rate. A tape-speed control, not a pitch-shifter: pitch and
//      length move together, and the whole spectrum (noise included) moves.
//   3. THE DAC. Zero-order hold at the clock rate — the stepped output a
//      sample-and-hold DAC gives — so the images of the clock sit above the
//      band and move with TUNE.
//   4. THE OUTPUT FILTER. A fixed two-pole reconstruction low-pass (the converter's reconHz),
//      fixed while the clock moves, so a voice tuned up gets brighter images
//      and a voice tuned down gets duller — the machine's own tuning colour.
//   5. THE HAT VCA. The hats are ONE sample; closed and open differ only in a
//      VCA decay after the DAC, which is the machine's hat DECAY trim. So the
//      closed hat is the open hat choked by its own envelope, and any hat cuts
//      a ringing open hat (the kit's choke group, drums.js `fire`).
//   6. THE LEVEL TRIMS, per voice, on the mixer.
//
// The SOURCES, the "acoustic drums" the chips hold, are fitted by measurement
// against a verified reference pack (analysis/fit-linn.mjs,
// analysis/fits/linn-*.json). Since 2026-09-30 (revision 3) that is the
// lossless LinnDrum pack (~/unison-ref/lm2, 29 files, the 1996 hyperreal
// originals): every voice has a target there except the clave, which the
// LinnDrum does not have and which stays fitted to the one non-LinnDrum file
// in the older "LM-1" pack (~/unison-ref/linn). The middle tom is the tom
// chip at a lower clock, as on the machine (the pack's tom set is one sample
// at five clock settings). Crash and ride added the same day.
//
// DETERMINISM. One fixed-seed noise stream (NOISE_SEED), consumed in a fixed
// voice order — new voices go on the END. No Math.random, no song draws
// consumed by construction; the panel is the only per-song input.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  const SR = 44100;
  const NOISE_SEED = "11a911a911a911a911a911a911a911a9";
  const SLAP_SEED = "51a951a951a951a951a951a951a951a9";   // the congas' slap (2026-09-30)
  const BODY_SEED = "b0d7b0d7b0d7b0d7b0d7b0d7b0d7b0d7";   // the hat's body (2026-09-30)
  const RATTLE_SEED = "5715c45715c45715c45715c45715c457";  // the side stick's rattle (2026-09-30)
  const KICK_AIR_SEED = "a1a7a1a7a1a7a1a7a1a7a1a7a1a7a1a7"; // the kick's air (2026-10-01)

  // ---- the panel ------------------------------------------------------------
  // TUNE is a clock-rate ratio (1 = the EPROM's own pitch); LEVEL is a gain
  // trim. hatDecay is the hat VCA's open-hat time constant in seconds
  // (geometric). Centres are where the page opens and where a drawn panel is
  // pulled; fitted centres come from analysis/fits/linn-*.json.
  //
  // TUNE RANGES FROM THE MACHINE (2026-09-30, revision 3). The lossless
  // reference pack holds four voices as TUNE SETS: one sample recorded at
  // several clock settings (pitch up by the same factor the length shrinks).
  // Their end points are the span of each chip's tune trimmer, so the knobs
  // span them: the tom chip 67-267 Hz, the conga chip 68-500 Hz, the snare
  // 100-246 Hz, the side stick 527-2017 Hz, each range expressed against the
  // voice's own fitted pitch (so 1 sits inside it, not at its middle; the
  // knob opens at 1). The unit sampled carries ALTERNATE factory EPROMs for
  // the tom (#6) and the conga (#2), not the stock chips (archive note,
  // LinnDrum.txt, 1996); the ranges are the trimmers', whatever chip is in.
  // The kick and hat sets in the pack are different samples, not tunings, so
  // their spans stay as reasoned (+-4 semitones).
  const TOM = [67, 267], CONGA = [68, 500];
  const RANGE = {
    kickTune:  [0.80, 1.25],  kickLevel:  [0.86, 1.14],
    snareTune: [100 / 154, 246 / 154],  snareLevel: [0.86, 1.14],
    rimLevel:  [0.80, 1.20],  clapLevel:  [0.84, 1.16],
    hatTune:   [0.84, 1.19],  hatDecay:   [0.06, 0.60],  hatLevel: [0.82, 1.18],
    tomHiTune: [TOM[0] / 161, TOM[1] / 161],  tomMidTune: [TOM[0] / 132, TOM[1] / 132],  tomLoTune: [TOM[0] / 109, TOM[1] / 109],
    tomLevel:  [0.84, 1.16],
    congaTune: [CONGA[0] / 154, CONGA[1] / 232],  percLevel:  [0.80, 1.20],
    // appended 2026-09-30 (revision 3): the side stick's clock (and the
    // cymbals' level until they were removed 2026-10-27). PAGE KNOBS: a song does not draw them (the song draw is
    // the first fifteen keys, see drawLinnPanel), it holds them at centre.
    rimTune:   [527 / 1233, 2017 / 1233],
  };
  const GEOMETRIC = { kickTune: 1, snareTune: 1, hatTune: 1, hatDecay: 1, tomHiTune: 1, tomMidTune: 1, tomLoTune: 1, congaTune: 1, rimTune: 1 };
  U.PANEL_LINN_RANGES = RANGE;
  U.PANEL_LINN_KEYS = Object.keys(RANGE);
  // The keys a song draws (draws 70-84, session.js). Fixed at fifteen: the
  // knobs added later are page knobs, so the song stream does not move.
  U.PANEL_LINN_DRAWN = U.PANEL_LINN_KEYS.slice(0, 15);

  const span = (k, t) => {
    const r = RANGE[k];
    return GEOMETRIC[k] ? r[0] * Math.pow(r[1] / r[0], t) : r[0] + (r[1] - r[0]) * t;
  };
  // Position that lands a geometric knob on value v (the page and the fitter
  // use it to open at a fitted centre).
  U.linnPosFor = function (k, v) {
    const r = RANGE[k];
    return GEOMETRIC[k] ? Math.log(v / r[0]) / Math.log(r[1] / r[0]) : (v - r[0]) / (r[1] - r[0]);
  };

  // Fitted panel centres, as positions. A knob not listed sits at 0.5. The
  // tune knobs whose range is the machine's trimmer span open at the chip's
  // own pitch (1).
  const CENTRE = {};
  for (const k of ["snareTune", "tomHiTune", "tomMidTune", "tomLoTune", "congaTune", "rimTune"]) CENTRE[k] = U.linnPosFor(k, 1);
  // hatDecay (revision 3): with the hat chip at its lossless length the
  // decay knob is visible to the fit, which puts the open hat's VCA at
  // 0.43 s against hihat-open.wav (0-300 ms); the page opens there.
  CENTRE.hatDecay = U.linnPosFor("hatDecay", 0.4319);
  U.LINN_CENTRE = CENTRE;

  U.panelLinnFromPos = function (pos) {
    const v = {}, at = {};
    for (const k in RANGE) {
      const d = CENTRE[k] === undefined ? 0.5 : CENTRE[k];
      const t = pos && pos[k] !== undefined ? Math.max(0, Math.min(1, pos[k])) : d;
      at[k] = t;
      v[k] = span(k, t);
    }
    v.pos = at;
    v.machine = "linn";   // how drums.js createDrumKit tells this panel from an 808's
    // The converter dial (slice 2): carried through when given, never drawn
    // and never set by a song; absent = the Linn's own position.
    if (pos && pos.conv !== undefined) v.conv = pos.conv;
    return v;
  };

  // Same centre-biased shape as the 808's panel draw (exponent below 1 pulls a
  // uniform draw toward the middle), around the fitted centre: the lower half
  // of the unit maps to [0, centre], the upper to [centre, 1].
  const K = 0.62;
  function centred(t, c) {
    const u = t < 0.5 ? 0.5 * Math.pow(2 * t, K) : 1 - 0.5 * Math.pow(2 - 2 * t, K);
    return u < 0.5 ? 2 * u * c : c + (2 * u - 1) * (1 - c);
  }
  // A song's tune draw stays inside +-4 semitones of the chip's pitch even
  // where the knob spans the whole trimmer: three toms drawn independently
  // over a 4x span would cross over each other (a "high" tom under the low
  // one), which no programmer sets. The page knob still reaches the ends.
  const DRAW_WINDOW = [0.80, 1.25];
  // EXACTLY 15 draws (one per drawn key, in RANGE order), always.
  U.drawLinnPanel = function (R) {
    const pos = {};
    for (const k of U.PANEL_LINN_DRAWN) {
      const c = CENTRE[k] === undefined ? 0.5 : CENTRE[k], t = centred(R.r(), c);
      if (k.endsWith("Tune") && RANGE[k][1] / RANGE[k][0] > 1.6) {
        const lo = U.linnPosFor(k, DRAW_WINDOW[0]), hi = U.linnPosFor(k, DRAW_WINDOW[1]);
        pos[k] = t < c ? lo + (c - lo) * (t / c) : c + (hi - c) * ((t - c) / (1 - c));
      } else pos[k] = t;
    }
    return U.panelLinnFromPos(pos);
  };

  U.describeLinn = function (p) {
    const st = (r) => (12 * Math.log2(r) >= 0 ? "+" : "") + (12 * Math.log2(r)).toFixed(1);
    return "BD " + st(p.kickTune) + "st | SD " + st(p.snareTune) + "st | HH " + st(p.hatTune) +
      "st d" + Math.round(p.hatDecay * 1000) + "ms | TOM " + st(p.tomHiTune) + "/" + st(p.tomMidTune) + "/" + st(p.tomLoTune);
  };

  // ---- DSP helpers (private, same primitives as drums.js / tr808.js) -------
  const alloc = (sec) => new Float32Array(Math.max(1, Math.round(sec * SR)));
  function onePoleHP(x, hz, rate) {
    const a = Math.exp((-2 * Math.PI * hz) / rate);
    let y = 0, xp = 0;
    for (let i = 0; i < x.length; i++) { const xi = x[i]; y = a * (y + xi - xp); x[i] = y; xp = xi; }
    return x;
  }
  function onePoleLP(x, hz, rate) {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
    let y = 0;
    for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
    return x;
  }
  function biquad(x, type, hz, q, rate) {
    const w = (2 * Math.PI * hz) / rate, al = Math.sin(w) / (2 * q), cw = Math.cos(w);
    let b0, b1, b2;
    if (type === "bp") { b0 = al; b1 = 0; b2 = -al; }
    else if (type === "lp") { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
    else { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
    const a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i], y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
  }
  function normalize(x, target) {
    let pk = 0; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    if (pk < 1e-9) return x;
    const k = target / pk; for (let i = 0; i < x.length; i++) x[i] *= k;
    return x;
  }
  // `rnd.take` (slice 2): a stream that hands out whole noise calls (the
  // recorder and the replay below); a plain stream draws one at a time.
  function noise(n, rnd) { if (rnd.take) return rnd.take(n); const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = rnd() * 2 - 1; return x; }

  // ---- 1-4: the data path ---------------------------------------------------
  // THE CONVERTER RECORD `C` (2026-11-02 slice 1; a dial since 2026-11-03,
  // drum engine slice 2): the sampled family's converter, read off ONE curve,
  // U.drumConverterAt(pos) in drumengine.js, from 8-bit crunch (LM-1 / DMX)
  // to 12-bit clean (the 1984 machines). Fields: compand, bits, mu (the
  // compander), epromHz (the native sample clock), reconHz (the output
  // reconstruction corner), antiAlias, fade, zoh, recon, dacOS, vcf, plus
  // pos, capScale (every chip's length) and level (unity at the Linn's
  // position). burn, play, mulawQ and the VCF take the record as an argument
  // and read nothing else; a build resolves it once from panel.conv (absent =
  // the Linn's own position, U.LINN_CONVERTER_POS, today's converter
  // exactly). The records are frozen: the fitters pass an off-curve record to
  // U.buildLinn(panel, record) to switch stages off, never mutate one.
  const converterOf = function (p) {
    if (!U.drumConverterAt) throw new Error("linn.js: the converter curve needs instruments/drumengine.js loaded");
    return U.drumConverterAt(p && p.conv !== undefined ? p.conv : U.LINN_CONVERTER_POS);
  };
  // A burned buffer carries the record it went through, non-enumerable (the
  // drum engine's lock reads it; the bytes are untouched).
  const mark = (y, c) => (c ? Object.defineProperty(y, "converter", { value: c, configurable: true }) : y);

  function mulawQ(v, C) {
    const L = (1 << (C.bits - 1)) - 1;
    if (!C.compand) return Math.round(v * L) / L;
    const MU = C.mu, s = v < 0 ? -1 : 1, a = Math.min(1, Math.abs(v));
    const y = Math.round((Math.log(1 + MU * a) / Math.log(1 + MU)) * L) / L;
    return s * (Math.pow(1 + MU, y) - 1) / MU;
  }
  // source (Float32 at SR, peak ~0.95) -> EPROM contents (Float32 at the clock)
  // `hz` (revision 4): the chip's own sample clock where it is not C.epromHz
  function burn(src, capSec, hz, C) {
    const H = hz || C.epromHz;
    const x = Float32Array.from(src);
    if (C.antiAlias) { onePoleLP(x, Math.min(H * 0.45, 0.45 * SR), SR); }
    const n = Math.min(Math.round(capSec * H), Math.floor((x.length - 1) * H / SR));
    const rom = new Float32Array(Math.max(1, n));
    // THE FADE: a sample longer than its chip was faded out over the last
    // `fade` of the chip before burning (the fade is in the data, so it is
    // quantised like everything else). Found 2026-09-29: the LM-1 snare and
    // kick reach -20 dB on time and then fall to -40 dB far faster than any
    // single decay can, which is what a faded chip does.
    const f0 = Math.round(rom.length * (1 - C.fade));
    for (let i = 0; i < rom.length; i++) {
      const s = i * SR / H, i0 = Math.floor(s), f = s - i0;
      const g = i < f0 ? 1 : 1 - (i - f0) / (rom.length - f0);
      rom[i] = mulawQ((x[i0] + (x[i0 + 1] - x[i0]) * f) * g, C);
    }
    return mark(rom, C);
  }
  // EPROM played at clock epromHz*tune -> output at SR
  // `recon` (revision 4): the voice's own output-filter corner where it has
  // one (the hats and cymbals); every other voice uses C.reconHz.
  // The output carries the ROM's converter mark (a ROM that was not burned
  // plays unmarked).
  function playC(rom, tune, recon, hz, C) {
    if (C.dacOS > 1) return mark(playOS(rom, tune, C.dacOS, recon, hz, C), rom.converter);
    const step = ((hz || C.epromHz) * tune) / SR;
    const n = Math.max(1, Math.floor(rom.length / step));
    const y = new Float32Array(n + Math.round(0.004 * SR));
    for (let i = 0; i < n; i++) {
      const s = i * step;
      if (C.zoh) y[i] = rom[Math.floor(s)];
      else { const i0 = Math.floor(s), f = s - i0; y[i] = rom[i0] + ((rom[i0 + 1] || 0) - rom[i0]) * f; }
    }
    if (C.recon) { biquad(y, "lp", Math.min(recon || C.reconHz, 0.45 * SR), 0.707, SR); }
    return mark(y, rom.converter);
  }

  // The DAC and output filter are ANALOG: the staircase and its images exist
  // at every frequency, and the output filter works on them before anything
  // is sampled. So the staircase is built at dacOS x the output rate, the
  // reconstruction filter runs there, and the result reaches 44.1 kHz through
  // a steep anti-alias decimator (the recording chain's converter). Stepping a
  // 28 kHz staircase straight at 44.1 kHz instead lands each step edge on the
  // nearest output sample: the clock images fold back into the band as an
  // inharmonic hiss that rides every hit (measured 2026-09-30).
  const decimCache = {};
  function decimKernel(os) {
    if (decimCache[os]) return decimCache[os];
    const taps = 16 * os + 1, c = (taps - 1) / 2, fc = 0.46 / os, h = new Float64Array(taps);
    let sum = 0;
    for (let k = 0; k < taps; k++) {
      const m = k - c, sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * k) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * k) / (taps - 1));
      h[k] = sinc * w; sum += h[k];
    }
    for (let k = 0; k < taps; k++) h[k] /= sum;
    return (decimCache[os] = h);
  }
  function playOS(rom, tune, os, recon, hz, C) {
    const R = SR * os, step = ((hz || C.epromHz) * tune) / R;
    const nh = Math.max(1, Math.floor(rom.length / step)), pad = Math.round(0.004 * R);
    const hi = new Float32Array(nh + pad);
    for (let i = 0; i < nh; i++) hi[i] = rom[Math.floor(i * step)];
    if (C.recon) biquad(hi, "lp", recon || C.reconHz, 0.707, R);
    const h = decimKernel(os), c = (h.length - 1) >> 1, n = Math.floor(hi.length / os);
    const y = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const at = j * os; let s = 0;
      const k0 = Math.max(0, at + c - (hi.length - 1)), k1 = Math.min(h.length - 1, at + c);
      for (let k = k0; k <= k1; k++) s += h[k] * hi[at + c - k];
      y[j] = s;
    }
    return y;
  }

  // ---- the sources: the "recordings" the chips hold -------------------------
  // Every constant below is either FITTED (named in analysis/fits/linn-fit.json
  // with the reference it came from) or VOICED (reasoning in the comment).
  const V = {
    // kick: sine at f with a fast downward sweep from f*sweep, amplitude decay
    // tau, a beater click. BLOOM is the body's rise time: the recorded drum
    // reaches its loudest ~15 ms in (the head's first excursions build the
    // shell resonance), where a synthesised kick peaks at once. Added
    // 2026-09-29 when the first fit found attack a term no knob moved.
    // Fitted to the LM-1 kick (61 Hz, t40 72 ms); bloom and click are voiced
    // (the probe check could not see them).
    // SHAPE, TAIL and AIR (revision 4, 2026-10-01): the lossless kick holds
    // within ~3 dB of its peak for ~50 ms, drops ~20 dB in 15 ms, then rings
    // on ~30 dB down for another 100 ms (the shell under the damped head),
    // and carries a trace of noise (tonal 0.992, not 1.000). One exponential
    // does none of that: it falls steadily from the start, so the fit traded
    // the -40 dB time against the -20 dB time and the centroid, and the grit
    // trend sat 8 dB/100 ms off with no knob that moved it. `shape` bends the
    // body's decay (exp(-(t/tau)^shape); 1 = the old exponential), `tail` and
    // `tailTau` are the shell's slower ring at the same pitch, `air` (airLP, airTau) the
    // noise riding the body (own fixed seed: the main stream does not move).
    // 1 / 0 / 0 = the revision-3 model.
    // M2 and HPOUT (revision 4, from the groove comparison): inside a groove
    // the kit read 4-15 dB hot from 31.5 to 63 Hz and 7 dB short at 100 Hz
    // against the pack on the same hits. Soloed, both are the kick: the
    // recording falls ~14 dB further below 50 Hz than ours (the output
    // stage's coupling: a high-pass the machine has and ours did not,
    // `hpOut` Hz, two-pole, after the VCF) and carries the head's second
    // mode at 1.59 f (~97 Hz) within 2 dB of the fundamental, where ours had
    // a lone sine (`m2`, its weight). That second mode is the centroid the
    // fitter flagged as circuit error two revisions running. 0 / 0 = off.
    // REVISION 5 (2026-10-04, Jeff: "kick could use a little more umph"), a
    // departure by taste that lands nearer the recording: the lossless kick
    // holds within ~2 dB of its peak for ~30 ms and its two modes beat
    // (dips near 32 and 56 ms, back near the peak between), where revision
    // 4's was 16 dB down by 44 ms. shape 1 -> 2 and tau 0.015 -> 0.045 hold
    // the body; m2 0.139 -> 0.8 puts the head's second mode at the
    // recording's weight, and m2PHASE (rad, new; 0 = revision 4) sets where
    // the two modes first reinforce, so the beat's first lobe stays on the
    // body's peak (at phase 0 a strong m2 cancels the first 15 ms and the
    // peak jumps to 23 ms). 80-160 Hz -10.1 -> -7.1 dB of the hit (the
    // recording -7.4), loudness at equal peak -16.5 -> -15.05, t40 78 -> 90
    // ms; pitch 61.0 Hz, time to peak 14.5 ms.
    kick:    { f: 61, sweep: 1.92, sweepTau: 0.003, tau: 0.045, shape: 2, tail: 0.01, tailTau: 0.06325, air: 0.256, airLP: 500, airTau: 0.015, bloom: 0.0096, click: 0.62982, m2: 0.8, m2Phase: 3.8, hpOut: 40, cap: 0.203, vcf: { f0: 16000, f1: 5253.75, tau: 0.1024 } },
    // snare: shell tone (f and 1.62f, the drum's first two modes) + wire noise
    // (band-limited, its own decay). Fitted to the LM-1 snare.
    // BLOOM (revision 4, 2026-10-01): the lossless snare's body dies about
    // twice as fast as revision 3's (its low band falls ~6 dB per 20 ms) and
    // its top end outlasts it, so the grit gap RISES through the hit (+9.5
    // dB/100 ms); ours rang on and the trend fell. Not the compander (an
    // 8-bit linear or 16-bit chip reads the same trend): a body decay the fit
    // never scored. A faster body alone peaks at 2.5 ms where the recording
    // peaks at 9.5 ms (the shell building under the stick), so the body gets
    // the same rise time the kick and toms have. 0 = revision 3.
    // MODES (revision 4): `m2` the second mode's weight, `mHi` the membrane's
    // upper modes' (2.14-2.92 f, decaying 0.6 x as long). Tried after the
    // groove comparison read the kit hot at 250 Hz and short at 315-800 Hz;
    // measured over the whole hit the shell's mode balance already sits
    // within 1.5 dB of the recording's (fit-linn modeBands), so it stays at
    // revision 3's two modes (0.5 / 0) and the groove gap lives elsewhere.
    // REVISION 5 (2026-10-04, Jeff: "snare could be snappier"), a departure
    // by taste: more wire against the body in the first 20 ms (-6.6 -> -3.4
    // dB; the recording -14.0), wires and body both shorter, the body's rise
    // 3 -> 1.5 ms. wire 0.4902 -> 0.62, tauWire 0.04275 -> 0.03, tauBody
    // 0.03164 -> 0.028, bloom 0.003 -> 0.0015; t20 69.8 -> 59.9 ms. Time to
    // peak stays 9.49 ms: it sits on the body's second cycle in ours and in
    // the recording alike, and no knob moved it.
    snare:   { f: 154, tauBody: 0.028, tauWire: 0.03, wire: 0.62, wireHP: 1422.23, wireLP: 9000, bloom: 0.0015, m2: 0.3125, mHi: 0, cap: 0.140 },
    // clap: n bursts of one band-passed noise, then a tail. Fitted to the LM-1
    // clap (6 bursts in 40 ms, centroid 1359 Hz).
    // REVISION 5 (2026-10-04, Jeff: "clap could be brighter"): bp 700 ->
    // 1300 Hz, a departure by taste. Centroid 1630 -> 2292 Hz (the recording
    // reads 1359: we were already past it), energy above 4 kHz -13.2 -> -10.2
    // dB of the hit; the flam (n, gap) untouched.
    clap:    { n: 4.275, gap: 0.004, bp: 1300, q: 0.7113, tau: 0.03163, cap: 0.191 },
    // clave: one damped mode. Fitted to the LM-1 clave (2449 Hz, 16 ms file).
    clave:   { f: 2449, tau: 0.01295, cap: 0.0163 },
    // sidestick (the rim role): a stick across the rim, a hard click into the
    // shell's upper modes: noise transient plus two damped modes, woody not
    // metallic. Voiced on 9/29; fitted 2026-09-30 to the LinnDrum sidestick
    // (stick-m, 1233 Hz), its tune range from stick-l/h. RATTLE added the same
    // day: the recorded stick is only ~28% tonal over its whole hit where two
    // modes and a 1.5 ms click are ~100%, and no knob on that model could move
    // it (fit-linn probe check: the click was invisible). The shell and the
    // snare wires rattle under the stick: band-passed noise riding the hit
    // (rattleF, its length rattleLen x tau).
    rim:     { f1: 1233, f2: 1650, tau: 0.01539, click: 0.6, clickTau: 0.0015, rattle: 1.619, rattleF: 1125, rattleLen: 1.5, cap: 0.108 },
    // hat: ONE sample. Metallic noise (inharmonic square bank + white noise)
    // through a high-pass with a resonance where the LM-1 hat peaks (5 kHz).
    // Its chip runs out at `cap`; the VCA (hatDecay) shapes it after the DAC.
    // cap (revision 3): 0.613 s, the lossless recording's length. The 0.318
    // it had was the LM-1 pack's MP3 preview length, not the chip's: the
    // lossless open hat is still ringing at -22 dB at 300 ms (the sampler's
    // pedal closes it at ~310 ms), so the old chip's fade was cutting a hat
    // the machine lets ring, and the decay knob had nothing left to shape.
    // modeTau (revision 3): the plate modes ring modeTau x longer than the
    // noise (a struck plate's modes outlast its wash; the lossless open hat is
    // more tonal over its whole hit than over its first 40 ms). 1 = the
    // 9/30 model, where both shared one decay.
    // body (revision 3): the stick's low-mid on the plate, under the
    // high-pass. The hat had 8-10 dB less energy under 1.5 kHz against its
    // top than the reference, and lowering the high-pass only bought it by
    // dulling the top (revision 2's named leftover): a circuit question, so
    // a stage, not a knob turned further. 0 = the 9/30 model.
    // recon and bodyHP/bodyLP (revision 4, 2026-10-01): revision 3's body
    // cost the hats their top (centroid ~1.2 kHz low) and that was not the
    // body's doing: the body is summed in parallel, under the high-pass. Third-
    // octave spectra against the lossless hats put the loss above 10 kHz
    // (12.5 kHz 4.6 dB, 16 kHz 3.7 dB under), where the shared 11.5 kHz output
    // filter sits; the recorded hat has as much at 12.5 kHz as at 5 kHz, and
    // energy at 16 kHz, past a 28 kHz chip's own Nyquist: the clock's images,
    // which only a voice whose output filter sits higher lets through. So the
    // hat (and the cymbals) leave through their own output filter (`recon`,
    // Hz). The body sat too low as well (a broad 300-1500 Hz band where the
    // recording's low-mid is a band from ~400 Hz with almost nothing at 250):
    // its corners are bodyHP/bodyLP. 11500 / 300 / 1500 = revision 3.
    // REVISION 5 (2026-10-04, Jeff: "the hats and cymbals are all way too
    // metallic"): a departure from the LM-2 pack by taste, measured
    // (analysis/fits/linn-r5-2026-10-04.md). The strongest partials in the
    // closed hat's tail were this plate bank at 5.0 and 6.1 kHz, 15-18 dB over
    // the tail's floor; ring 0.7102 -> 0.35 and modeTau 4 -> 1.5 take the
    // tail's tonal fraction 0.495 -> 0.15 (the reference reads 0.61: his ear
    // over the recording), and tau 0.2855 -> 0.34 gives the open hat back the
    // sustain the shorter modes carried (drops at 100/200/280 ms held).
    hat:     { hp: 4160, res: 5000, resQ: 3, resAmt: 0.5848, ring: 0.35, tau: 0.34, modeTau: 1.5, body: 2.126, bodyHP: 150, bodyLP: 400, bloom: 0.00192, cap: 0.613, closedTau: 0.03328, recon: 17000, clock: 35000 },
    // toms: sine with a small downward pitch settle + a stick transient + skin
    // noise, then the VCF. Fitted to the LinnDrum tom-m (161 Hz) and tom-l
    // (109 Hz); refitted 9/30 with the whole-hit tonal and grit probes (skin
    // and the VCF), and again on the lossless pack (revision 3). The MIDDLE
    // TOM has no chip of its own: it is the high tom's chip played at a lower
    // clock (TOM_MID_CLOCK), which is how the machine makes its toms (the
    // pack's tom set is one sample at five clock settings, pitch and length
    // moving together). Alternate factory tom chip (#6) in the sampled unit.
    tomHi:   { f: 161, drop: 0.0464, tau: 0.09486, bloom: 0.02241, stick: 1.401, skin: 0.2052, cap: 0.408, vcf: { f0: 16000, f1: 5050, tau: 0.08997 } },
    tomLo:   { f: 109, drop: 0.1016, tau: 0.105, bloom: 0.04, stick: 1.024, skin: 0.3036, cap: 0.620, vcf: { f0: 16000, f1: 5335, tau: 0.02376 } },
    // congas: a tighter membrane, a slap transient, then the VCF. Fitted to
    // the LinnDrum conga-m (232 Hz) and conga-l (154 Hz). Alternate factory
    // conga chip (#2) in the sampled unit.
    congaHi: { f: 232, drop: 0.04209, tau: 0.07488, bloom: 0.00087, stick: 0.07901, skin: 0.76001, skinLP: 625, cap: 0.275, slap: 0.41, slapTau: 0.01012, slapF: 6921.98, strike: 0.625, strikeTau: 0.01083, vcf: { f0: 16000, f1: 6000, tau: 0.01562 } },
    congaLo: { f: 154, drop: 0.02, tau: 0.1082, bloom: 0.00657, stick: 0.56, skin: 1.075, skinLP: 1000, cap: 0.456, slap: 0.1482, slapTau: 0.008, slapF: 2704, strike: 0.9375, strikeTau: 0.015, vcf: { f0: 16000, f1: 3750, tau: 0.01184 } },
    // cowbell: two partials at the LM-1's measured 506 + 1087 Hz (ratio 2.15),
    // a fast strike decay into a slower ring. Fitted.
    cowbell: { f1: 506, f2: 1087, a2: 0.35, tauFast: 0.010, tauSlow: 0.02224, mixSlow: 0.896, attack: 0.003, cap: 0.175 },
    // tambourine: jingles — noise through a bank of narrow high resonances
    // (the jingle discs) plus a broadband shake. Fitted to the LM-1 tamb.
    tamb:    { res: [3580, 5400, 7300, 9100], resScale: 0.7, q: 14, ring: 0.95, tau: 0.03163, attack: 0.00297, cap: 0.156 },
    // cabasa: beads on a steel sleeve: high-passed noise, a soft front (the
    // beads scrape, they do not strike). Voiced 9/29, fitted 2026-09-30 to
    // the LinnDrum cabasa (79 ms, 10% tonal).
    cabasa:  { hp: 2889, tau: 0.01778, attack: 0.02424, cap: 0.079 },
    // CRASH and RIDE (2026-09-30, revision 3): a sampled cymbal through the
    // same 8-bit data path, its chip's length and fade, no VCA (the cymbals
    // are not on the hat's VCA). The crash is the longest chip in the machine
    // and ends while it is still sounding, as the reference does (1234 ms).
    // Source: a bank of inharmonic plate partials (CYM_PARTIALS x scale), each
    // decaying faster the higher it sits (hfDamp: the top end dies first),
    // over high-passed wash noise; `ring` is the partials' share (the tonal
    // fraction), `modeLen` how much longer the partials ring than the wash
    // (the reference grows more tonal as it dies: 37% over its first 40 ms,
    // 48% over the whole hit), `bloom` the swell (a crash builds for ~150 ms), and the
    // ride's BELL a struck partial at bellF. Fitted to crash.wav / ride.wav.
    // recon and clock (revision 4, 2026-10-01): the top end above 10 kHz,
    // which revision 3's fit flagged as circuit error on both cymbals (no
    // knob moved it), is the chip and its output filter, not the synthesis:
    // each cymbal leaves through its own output filter (`recon`, Hz) from its
    // own chip clock (`clock`, Hz). The ride's top was being cut by the
    // shared 11.5 kHz filter (fitted: 20 kHz, top end -13.1 -> -10.5 dB vs
    // -9.5). The crash had the opposite error, too much at 10-12.5 kHz with a
    // notch at 12.5 and energy back at 16 kHz in the recording: a slow chip
    // (the longest sample on the machine) whose images sit above its band.
    // Fitted at 18 kHz (the search's lower bound) through a 10.2 kHz filter:
    // top end -13.5 -> -16.1 dB vs -16.0. Left open: the crash's -20 dB time
    // (872 vs 683 ms; no knob moves it). In the recording the band under
    // 2 kHz carries the stick's strike and dies FIRST (8 dB in 300 ms while
    // 2-6 kHz holds); here every partial's decay shortens with frequency
    // (hfDamp), so the low band can only outlast the top. The missing stage is
    // a separate strike on the bow, low-mid and fast, under the plate.
    // REVISION 5 (2026-10-04, "way too metallic"; a departure by taste): the
    // crash's tail read 0.81 tonal against the recording's 0.54 and the ride's
    // 0.97 against 0.65 (the bell 39 dB over the tail's floor). Crash: ring
    // 0.5 -> 0.3, modeLen 3.79 -> 2.5, hfDamp 1.14 -> 1.4, tau 0.6057 -> 0.53
    // (tail 0.52; t20 872 -> 771 ms, toward the recording's 683). Ride: bell
    // 0.45 -> 0.2, ring 0.6 -> 0.5, hfDamp 0.079 -> 1.2 (its top partials now
    // die faster than the bow), tau 0.338 -> 0.55 to hold its length (tail
    // 0.54; hf10 -10.5 -> -9.5 dB).
    // REMOVED 2026-10-27 (Jeff: "Crash and ride are terrible though, let's
    // remove."; Asana 1219959319108097): the crash and ride voicings, their
    // chips and the plate model. The notes above are their history.
  };
  const TOM_MID_CLOCK = 132 / 161;  // the middle tom: the high tom's chip, slowed
  U.LINN_VOICING = V;

  function kickSrc(p, rnd) {
    const x = alloc(p.cap + 0.02);
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, f = p.f * (1 + (p.sweep - 1) * Math.exp(-t / p.sweepTau));
      ph += (2 * Math.PI * f) / SR;
      const body = (p.shape === 1 ? Math.exp(-t / p.tau) : Math.exp(-Math.pow(t / p.tau, p.shape))) + p.tail * Math.exp(-t / p.tailTau);
      x[i] = (Math.sin(ph) + p.m2 * Math.sin(1.59 * ph + (p.m2Phase || 0))) * body * (1 - Math.exp(-t / p.bloom));
    }
    if (p.air > 0) {
      const a = noise(x.length, U.makePrng(KICK_AIR_SEED).r); onePoleLP(a, p.airLP, SR); onePoleLP(a, p.airLP, SR); onePoleHP(a, 80, SR); normalize(a, 1);
      for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] += p.air * a[i] * Math.exp(-t / p.airTau) * (1 - Math.exp(-t / p.bloom)); }
    }
    const c = noise(Math.round(0.006 * SR), rnd); onePoleHP(c, 1200, SR);
    for (let i = 0; i < c.length; i++) x[i] += c[i] * p.click * Math.exp(-i / (0.0012 * SR));
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(1.4 * x[i]);
    return normalize(x, 0.95);
  }
  function snareSrc(p, rnd) {
    const x = alloc(p.cap + 0.02), w = noise(x.length, rnd);
    onePoleHP(w, p.wireHP, SR); onePoleHP(w, p.wireHP, SR); onePoleLP(w, p.wireLP, SR);
    normalize(w, 1);
    let p1 = 0, p2 = 0;
    const HI = [2.136, 2.296, 2.653, 2.918], ph = HI.map(() => 0);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p1 += (2 * Math.PI * p.f) / SR; p2 += (2 * Math.PI * p.f * 1.62) / SR;
      let hi = 0;
      if (p.mHi > 0) for (let k = 0; k < HI.length; k++) { ph[k] += (2 * Math.PI * p.f * HI[k]) / SR; hi += Math.sin(ph[k]); }
      const body = (Math.sin(p1) + p.m2 * Math.sin(p2) + p.mHi * hi * Math.exp(-t / (0.6 * p.tauBody)) / Math.exp(-t / p.tauBody)) * Math.exp(-t / p.tauBody) * (p.bloom > 0 ? 1 - Math.exp(-t / p.bloom) : 1);
      x[i] = body * (1 - p.wire) + w[i] * p.wire * Math.exp(-t / p.tauWire);
    }
    return normalize(x, 0.95);
  }
  function clapSrc(p, rnd) {
    const x = alloc(p.cap + 0.02), nz = noise(x.length, rnd);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, k = Math.floor(t / p.gap);
      let e;
      if (k < p.n - 1) e = Math.exp(-(t - k * p.gap) / 0.0018);
      else e = Math.exp(-(t - (p.n - 1) * p.gap) / p.tau);
      x[i] = nz[i] * e;
    }
    biquad(x, "bp", p.bp, p.q, SR);
    return normalize(x, 0.95);
  }
  function modeSrc(f, tau, cap) {
    const x = alloc(cap);
    for (let i = 0; i < x.length; i++) x[i] = Math.sin((2 * Math.PI * f * i) / SR) * Math.exp(-i / SR / tau);
    return x;
  }
  function claveSrc(p) { return normalize(modeSrc(p.f, p.tau, p.cap), 0.95); }
  function rimSrc(p, rnd) {
    const a = modeSrc(p.f1, p.tau, p.cap), b = modeSrc(p.f2, p.tau * 0.6, p.cap);
    const c = noise(a.length, rnd); onePoleHP(c, 2500, SR);
    // the rattle's noise has its own fixed seed, so adding it moved no other
    // voice's noise (the main stream's order is the contract)
    const r = noise(a.length, U.makePrng(RATTLE_SEED).r); biquad(r, "bp", p.rattleF, 0.9, SR); normalize(r, 1);
    for (let i = 0; i < a.length; i++) a[i] = 0.6 * a[i] + 0.5 * b[i] + p.click * c[i] * Math.exp(-i / (p.clickTau * SR)) + p.rattle * r[i] * Math.exp(-i / SR / (p.tau * p.rattleLen));
    return normalize(a, 0.95);
  }
  const HAT_OSC = [317, 452, 571, 689, 823, 1043];
  // Plate modes: narrow partials where a recorded hat rings (the LM-1's
  // strongest is 5.0 kHz; the rest inharmonic above it). `ring` is their level
  // against the noise — what the tonal-fraction probe reads (0.30 on the LM-1).
  const HAT_MODES = [4999, 6127, 7392, 8231, 9564, 11210];
  function hatSrc(p, rnd) {
    const x = alloc(p.cap + 0.02), nz = noise(x.length, rnd), ph = HAT_OSC.map(() => 0);
    for (let i = 0; i < x.length; i++) {
      let s = 0;
      for (let k = 0; k < HAT_OSC.length; k++) { ph[k] += HAT_OSC[k] / SR; s += (ph[k] % 1) < 0.5 ? 1 : -1; }
      // BLOOM: the recorded cymbal reaches its loudest ~7 ms in (the stick,
      // then the plate's modes building), 2026-09-29 fit.
      x[i] = (0.5 * s / HAT_OSC.length + 0.8 * nz[i]) * Math.exp(-i / SR / p.tau) * (1 - Math.exp(-i / SR / p.bloom));
    }
    for (let i = 0; i < x.length; i++) {
      const t = i / SR; let m = 0;
      for (let k = 0; k < HAT_MODES.length; k++) m += Math.sin(2 * Math.PI * HAT_MODES[k] * t) / (1 + 0.3 * k);
      x[i] += p.ring * m * 0.25 * Math.exp(-t / (p.tau * p.modeTau)) * (1 - Math.exp(-t / p.bloom));
    }
    onePoleHP(x, p.hp, SR); onePoleHP(x, p.hp, SR);
    const r = Float32Array.from(x); biquad(r, "bp", p.res, p.resQ, SR);
    for (let i = 0; i < x.length; i++) x[i] += p.resAmt * r[i];
    if (p.body > 0) {
      // own fixed seed: the main noise stream is untouched
      const b = noise(x.length, U.makePrng(BODY_SEED).r); onePoleLP(b, p.bodyLP, SR); onePoleHP(b, p.bodyHP, SR); normalize(b, 1);
      for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] += p.body * 0.1 * b[i] * Math.exp(-t / p.tau) * (1 - Math.exp(-t / p.bloom)); }
    }
    return normalize(x, 0.95);
  }
  function drumSrc(p, rnd) {
    const x = alloc(p.cap + 0.02);
    let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, f = p.f * (1 + p.drop * Math.exp(-t / 0.03));
      ph += (2 * Math.PI * f) / SR;
      x[i] = Math.sin(ph) * Math.exp(-t / p.tau) * (1 + (p.strike || 0) * Math.exp(-t / (p.strikeTau || 0.015))) * (1 - Math.exp(-t / p.bloom));
    }
    // STRIKE (revision 4, the congas, from the groove comparison): inside a
    // groove the congas sat 2.3-3.3 dB louder against the kick than the
    // pack's on the same hits (equal peak). The recorded conga falls ~8 dB in
    // its first 20-40 ms and then rings on (the hand damping the head after
    // the strike); ours held within 3 dB for 70 ms, so at equal peak it
    // carried more body. `strike` is the extra level of that first fast
    // decay (strikeTau) over the ring. Absent = revision 3.
    // SKIN: the head's own noise riding the body envelope (low-passed, not a
    // transient): a recorded tom is 90-95% tonal over its first 40 ms, a pure
    // sine is 100%. Added 2026-09-29 when the fit found tonal fraction a term
    // no knob moved.
    // skinLP (revision 3, the congas): where set, the skin noise is held
    // under a two-pole low-pass at skinLP instead of one pole at 2.5 kHz. The
    // reference conga's noise sits in the drum's own band; one pole let ours
    // leak into the top end, so every way of making the conga less tonal also
    // made it hissier (fit-linn: skin x1.6 cut the tonal term and quadrupled
    // the top-end gap term), and the fit could do neither.
    const sk = noise(x.length, rnd); onePoleLP(sk, p.skinLP || 2500, SR); if (p.skinLP) onePoleLP(sk, p.skinLP, SR); onePoleHP(sk, 200, SR); normalize(sk, 1);
    for (let i = 0; i < x.length; i++) x[i] += p.skin * sk[i] * Math.exp(-i / SR / (p.tau * 0.6));
    const c = noise(Math.round(0.01 * SR), rnd); onePoleHP(c, 800, SR);
    for (let i = 0; i < c.length; i++) x[i] += p.stick * c[i] * Math.exp(-i / (0.002 * SR));
    // SLAP (revision 3, the congas): a hand on a conga head is a noise burst
    // of 5-30 ms, not the 2 ms stick click, and it is where the reference's
    // first 40 ms get their noise (5% of the hit's energy against our 1%).
    // The conga stayed too tonal through two fits because the 2 ms click is
    // invisible to every probe (probe check: stick "sees" 0.001): a missing
    // stage, not a knob. Own fixed seed, so no other voice's noise moves.
    if (p.slap) {
      const sl = noise(Math.round(6 * p.slapTau * SR), U.makePrng(SLAP_SEED).r); biquad(sl, "bp", p.slapF, 0.8, SR); normalize(sl, 1);
      for (let i = 0; i < sl.length && i < x.length; i++) x[i] += p.slap * sl[i] * Math.exp(-i / (p.slapTau * SR));
    }
    return normalize(x, 0.95);
  }
  function cowbellSrc(p) {
    const x = alloc(p.cap);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const s = Math.sin(2 * Math.PI * p.f1 * t) + p.a2 * Math.sin(2 * Math.PI * p.f2 * t);
      x[i] = s * ((1 - p.mixSlow) * Math.exp(-t / p.tauFast) + p.mixSlow * Math.exp(-t / p.tauSlow)) * (1 - Math.exp(-t / p.attack));
    }
    return normalize(x, 0.95);
  }
  function tambSrc(p, rnd) {
    const x = alloc(p.cap + 0.02), nz = noise(x.length, rnd);
    for (let i = 0; i < x.length; i++) { const t = i / SR; nz[i] *= Math.min(1, t / p.attack) * Math.exp(-t / p.tau); }
    const y = Float32Array.from(nz); onePoleHP(y, 4000, SR);
    for (const f of p.res) { const r = Float32Array.from(nz); biquad(r, "bp", Math.min(0.45 * SR, f * p.resScale), p.q, SR); for (let i = 0; i < x.length; i++) x[i] += p.ring * r[i]; }
    for (let i = 0; i < x.length; i++) x[i] += (1 - p.ring) * y[i];
    return normalize(x, 0.95);
  }
  function cabasaSrc(p, rnd) {
    const x = noise(Math.round((p.cap + 0.02) * SR), rnd);
    onePoleHP(x, p.hp, SR); onePoleHP(x, p.hp, SR);
    for (let i = 0; i < x.length; i++) { const t = i / SR; x[i] *= Math.min(1, t / p.attack) * Math.exp(-t / p.tau); }
    return normalize(x, 0.95);
  }

  // The chips: every source burned once per voicing and converter. Cached by
  // the voicing table's JSON and the record's, a few converters deep, so a
  // song, the fitter and the page never burn twice.
  // ORDER IS PART OF THE CONTRACT: one noise stream, voices in this order.
  // THE CHIP LENGTH moves with the dial: each voice's chip is burned at cap
  // x C.capScale (x 1 at the Linn position: the cap itself, every value as
  // before). The hat chip's own clock keeps its ratio to the family clock
  // (35 kHz at the Linn's 28).
  // THE RECORDING STAYS THE SAME DRUM ALONG THE DIAL. The sources are
  // synthesized once at the voiced caps from the one noise stream, exactly as
  // they always were (that IS the Linn), and every noise call each voice makes
  // is recorded. A shorter chip burns the same recording and holds less of it.
  // A longer chip needs a longer recording: the voice is synthesized again at
  // cap x capScale with its own recorded noise calls replayed (each call's
  // first draws are the Linn's, the rest from the voice's own fixed seed), so
  // the attack, its peak and every other voice's noise are untouched and the
  // chip only adds the tail. Without this a longer chip drew more of the one
  // stream and moved every later voice's noise and peak normalization (the
  // first dial measurement read a 2 dB level scatter that was the stream).
  const SRC = {
    kick: (p, r) => kickSrc(p, r), snare: (p, r) => snareSrc(p, r), clap: (p, r) => clapSrc(p, r), clave: (p) => claveSrc(p),
    rim: (p, r) => rimSrc(p, r), hat: (p, r) => hatSrc(p, r), tomHi: (p, r) => drumSrc(p, r), tomLo: (p, r) => drumSrc(p, r),
    congaHi: (p, r) => drumSrc(p, r), congaLo: (p, r) => drumSrc(p, r), cowbell: (p) => cowbellSrc(p),
    tamb: (p, r) => tambSrc(p, r), cabasa: (p, r) => cabasaSrc(p, r),
  };
  const CHIPS = Object.keys(SRC);   // the burn order: the noise stream's order
  let srcCache = null, srcKey = "";
  function sources() {
    const key = JSON.stringify(V, (k, v) => (k === "vcf" ? undefined : v));
    if (srcCache && srcKey === key) return srcCache;
    const main = U.makePrng(NOISE_SEED).r, out = {};
    for (const c of CHIPS) {
      const calls = [], rec = () => main();
      rec.take = (n) => { const raw = new Float64Array(n), x = new Float32Array(n); for (let i = 0; i < n; i++) { raw[i] = main(); x[i] = raw[i] * 2 - 1; } calls.push(raw); return x; };
      out[c] = { src: SRC[c](V[c], rec), calls };
    }
    srcKey = key;
    return (srcCache = out);
  }
  const EXT_SEED = (i) => "e47e" + "0123456789abcdef"[i] + "e47e47e47e47e47e47e47e47e47e47e4";
  function longer(c, q) {
    const S = sources()[c], side = U.makePrng(EXT_SEED(CHIPS.indexOf(c))).r;
    let j = 0;
    const rep = () => side();
    rep.take = (n) => { const raw = S.calls[j++] || new Float64Array(0), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = (i < raw.length ? raw[i] : side()) * 2 - 1; return x; };
    return SRC[c](q, rep);
  }
  const romCache = new Map();
  function roms(C) {
    const key = JSON.stringify(V, (k, v) => (k === "vcf" ? undefined : v)) + JSON.stringify(C);  // the VCF is after the chip
    if (romCache.has(key)) return romCache.get(key);
    const S = sources(), R = {};
    for (const c of CHIPS) {
      const q = Object.assign({}, V[c], { cap: V[c].cap * C.capScale });
      R[c] = burn(C.capScale > 1 ? longer(c, q) : S[c].src, q.cap, c === "hat" ? hatClock(C) : undefined, C);
    }
    romCache.set(key, R);
    if (romCache.size > 6) romCache.delete(romCache.keys().next().value);
    return R;
  }
  // The hat's own clock and output filter, as ratios to the family's (exactly
  // 1 at the Linn's position, where they are 35 kHz and 17 kHz as voiced).
  const LINN_HZ = 28000, LINN_RECON = 11500;
  const hatClock = (C) => V.hat.clock * (C.epromHz / LINN_HZ);
  const hatRecon = (C) => V.hat.recon * (C.reconHz / LINN_RECON);

  // 4b: THE VCF. The kick, toms and congas leave the DAC through a voltage-
  // controlled low-pass (a CEM3320 on both the LM-1 and the LinnDrum, wired
  // 4-pole with no resonance, trimmed per voice), its CV shaped so the
  // transient passes and the filter then closes on the tail. Found 2026-09-30 from Jeff's "noisy/staticy": our tom
  // tails carried the 8-bit quantiser's grit at a constant ~40 dB under the
  // drum all the way down, where the reference toms lose their top end 8-16 dB
  // per 100 ms faster than their body, which a fixed filter cannot do and a
  // closing one does. (The "LM-1" pack turned out to be LinnDrum recordings,
  // 11 of 12 files; the lossless LinnDrum originals show the same signature,
  // so it is the machine's and not the pack's MP3 decode.) Four poles, no resonance; cutoff f1 + (f0 - f1)e^(-t/tau),
  // fixed while TUNE moves the clock (the filter is after the DAC).
  function vcfC(y, p, C) {
    if (!C.vcf || !p) return y;
    const s = [0, 0, 0, 0], k = Math.PI / SR, top = 0.45 * SR;
    for (let i = 0; i < y.length; i++) {
      const fc = Math.min(top, p.f1 + (p.f0 - p.f1) * Math.exp(-i / SR / p.tau));
      const g = Math.tan(k * fc), G = g / (1 + g);
      let x = y[i];
      for (let j = 0; j < 4; j++) { const v = (x - s[j]) * G, o = v + s[j]; s[j] = o + v; x = o; }
      y[i] = x;
    }
    return y;
  }

  // 5: the hat VCA, after the DAC
  function vca(y, tau) {
    const out = Float32Array.from(y);
    for (let i = 0; i < out.length; i++) out[i] *= Math.exp(-i / SR / tau);
    const tail = Math.round(0.002 * SR);
    for (let i = 0; i < tail && i < out.length; i++) out[out.length - 1 - i] *= i / tail;
    return mark(out, y.converter);
  }
  const scale = (y, g) => { for (let i = 0; i < y.length; i++) y[i] *= g; return y; };

  // THE KIT: panel -> { voice: Float32Array at 44.1 kHz }. Voice names are the
  // generic kit's (drums.js), so the Linn fires wherever that kit fires, plus
  // clave, tamb and cabasa. 6: level trims applied here.
  // The converter is read once per build from panel.conv (absent = the Linn's
  // position). `record` (analysis only, no song path passes it): build
  // through that converter record instead, on the curve or off it (the
  // fitters switch single stages off this way).
  U.buildLinn = function (panel, record) {
    const p = panel || U.panelLinnFromPos({}), out = {}, C = record || converterOf(p);
    for (const v of U.LINN_VOICES) out[v] = voice(p, v, C);
    return out;
  };
  // One voice alone (the fitter renders one voice thousands of times).
  U.buildLinnVoice = function (panel, v, record) { const p = panel || U.panelLinnFromPos({}); return voice(p, v, record || converterOf(p)); };
  // THE PERCUSSION GROUP'S LEVEL against the main voices (kick, snare, clap,
  // hats, toms). Jeff, first listen (2026-09-29 page): percussion "a touch
  // loud in comparison". The machine's own mix balance is NOT recoverable
  // from the reference pack: every hit in it is normalised to full scale (as
  // an EPROM chip's contents are), so the pack gives each voice's loudness at
  // equal peak, not the machine's mixer. Revision 2 sized Jeff's ear by that
  // equal-peak comparison against the MP3 pack (-3.5 dB). Revision 3
  // (2026-09-30) re-measured it on the lossless LinnDrum pack, the side stick
  // and cabasa now in the group (analysis/linn/pad-levels.mjs): with the
  // refitted voices the group sits at the pack's equal-peak relation at
  // -2.2 dB. It is still his ear sized by an equal-peak comparison, not a
  // measured machine balance. Congas, cowbell, clave, tambourine, cabasa and
  // the side stick move together; within the group each voice keeps its own
  // level (each has its own slider on the machine).
  const PERC_GROUP = Math.pow(10, -2.2 / 20);
  function voice(p, v, C) {
    const R = roms(C), L = C.level;
    const play = (rom, tune, recon, hz) => playC(rom, tune, recon, hz, C);
    const vcf = (y, q) => vcfC(y, q, C);
    switch (v) {
      // 0.84 -> 0.75 (revision 5): the held body comes out of the output
      // high-pass with ~12% more peak, which crossed full scale at the top of
      // the level knob; the strip trims are re-measured over it.
      case "kick": { const y = vcf(play(R.kick, p.kickTune), V.kick.vcf); if (V.kick.hpOut > 0) biquad(y, "hp", V.kick.hpOut, 0.707, SR); return scale(y, 0.75 * p.kickLevel * L); }
      case "snare": return scale(play(R.snare, p.snareTune), 0.82 * p.snareLevel * L);
      case "clap": return scale(play(R.clap, 1), 0.80 * p.clapLevel * L);
      case "rim": return scale(play(R.rim, p.rimTune), 0.72 * PERC_GROUP * p.rimLevel * L);
      case "hatClosed": return scale(vca(play(R.hat, p.hatTune, hatRecon(C), hatClock(C)), V.hat.closedTau), 0.60 * p.hatLevel * L);
      case "hatOpen": return scale(vca(play(R.hat, p.hatTune, hatRecon(C), hatClock(C)), p.hatDecay), 0.60 * p.hatLevel * L);
      case "tomHi": return scale(vcf(play(R.tomHi, p.tomHiTune), V.tomHi.vcf), 0.80 * p.tomLevel * L);
      case "tomMid": return scale(vcf(play(R.tomHi, TOM_MID_CLOCK * p.tomMidTune), V.tomHi.vcf), 0.80 * p.tomLevel * L);
      case "tomLo": return scale(vcf(play(R.tomLo, p.tomLoTune), V.tomLo.vcf), 0.80 * p.tomLevel * L);
      case "congaHi": return scale(vcf(play(R.congaHi, p.congaTune), V.congaHi.vcf), 0.76 * PERC_GROUP * p.percLevel * L);
      case "congaLo": return scale(vcf(play(R.congaLo, p.congaTune), V.congaLo.vcf), 0.76 * PERC_GROUP * p.percLevel * L);
      case "cowbell": return scale(play(R.cowbell, 1), 0.64 * PERC_GROUP * p.percLevel * L);
      case "clave": return scale(play(R.clave, 1), 0.64 * PERC_GROUP * p.percLevel * L);
      case "tamb": return scale(play(R.tamb, 1), 0.56 * PERC_GROUP * p.percLevel * L);
      case "cabasa": return scale(play(R.cabasa, 1), 0.50 * PERC_GROUP * p.percLevel * L);
    }
    throw new Error("linn: no voice " + v);
  }
  U.LINN_VOICES = ["kick", "snare", "clap", "rim", "hatClosed", "hatOpen", "tomHi", "tomMid", "tomLo",
    "congaHi", "congaLo", "cowbell", "clave", "tamb", "cabasa"];

  // Internal hooks for the fitter/selftest (burn/play one source directly).
  U._linn = { burn, play: playC, vca, roms, V, SR, TOM_MID_CLOCK,
    get EPROM_HZ() { return U.CIRCUIT_LINN.epromHz; }, get RECON_HZ() { return U.CIRCUIT_LINN.reconHz; } };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/romkits.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// romkits.js — THE OTHER SAMPLED MACHINE: the DMX (Oberheim lineage, 1981),
// drum engine slice 3, 2026-11-03, Asana 1219959495948201.
//
// Homage, not trademark: nothing user-facing names a model number.
//
// THE SAMPLED FAMILY'S CONVERTER IS SHARED; THE CHIPS ARE NOT. The DMX
// played short recordings of acoustic drums from EPROMs, like the Linn, so
// its voices go through the family's data path (linn.js burn + play: the
// compander, the bits, the clock, the zero-order-hold DAC, the output
// filter) at ONE position on the converter curve (drumengine.js
// U.DMX_CONVERTER_POS; the lock holds it there). What the chips HOLD is the
// box's own: its own drums, recorded its own way, so a DMX snare is not the Linn's snare at another bit depth. Unison ships no
// samples, so each "recording" is synthesised from math at build time to the
// box's published character (sources and estimates: RESULT.md, slice 3,
// Design) and then burned.
//
// What else differs from the Linn, per box, is in its voice path below: the
// DMX has no voltage-controlled filter closing on its tails (the LinnDrum's
// CEM3320 is the Linn's), so its 8-bit grit rides the tom and kick tails to
// the end; its chips are short (4 KB) and its two-sound cards shorter; its
// cards run at their own clocks (per-voice ratios to the family clock,
// exactly as the Linn's hat chip).
//
// DETERMINISM. One fixed-seed noise stream per machine, consumed in a fixed
// chip order; no Math.random, no song draws.
// Load order: after linn.js (the family's data path), before drumengine.js.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});
  const SR = 44100;

  // ---- private DSP helpers (the same primitives as linn.js) -----------------
  const alloc = (sec) => new Float32Array(Math.max(1, Math.round(sec * SR)));
  function onePoleHP(x, hz) {
    const a = Math.exp((-2 * Math.PI * hz) / SR);
    let y = 0, xp = 0;
    for (let i = 0; i < x.length; i++) { const xi = x[i]; y = a * (y + xi - xp); x[i] = y; xp = xi; }
    return x;
  }
  function onePoleLP(x, hz) {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / SR);
    let y = 0;
    for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
    return x;
  }
  function biquad(x, type, hz, q) {
    const w = (2 * Math.PI * hz) / SR, al = Math.sin(w) / (2 * q), cw = Math.cos(w);
    let b0, b1, b2;
    if (type === "bp") { b0 = al; b1 = 0; b2 = -al; }
    else if (type === "lp") { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
    else { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
    const a0 = 1 + al, a1 = -2 * cw, a2 = 1 - al;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i], y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
    }
    return x;
  }
  function normalize(x, target) {
    let pk = 0; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    if (pk < 1e-9) return x;
    const k = target / pk; for (let i = 0; i < x.length; i++) x[i] *= k;
    return x;
  }
  function noise(n, rnd) { const x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = rnd() * 2 - 1; return x; }
  const scale = (y, k) => { for (let i = 0; i < y.length; i++) y[i] *= k; return y; };
  const dB = (d) => Math.pow(10, d / 20);

  // ---- the source models: what a recorded drum is made of -------------------
  // A membrane: modes at f x ratios[k] with weights w[k], each decaying at
  // tau x td[k] (higher modes die first); the pitch falls from f x (1 + drop)
  // over dropTau (the head's tension relaxing); a rise (bloom); a beater or
  // stick strike (noise burst, its own band, strikeTau); skin noise riding
  // the body (low-passed, skinTau). Every drum here is this shape with its
  // own numbers; the DMX's are not the Linn's.
  function membrane(p, rnd) {
    const x = alloc(p.len);
    const ph = p.ratios.map(() => 0);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, f = p.f * (1 + p.drop * Math.exp(-t / p.dropTau));
      let s = 0;
      for (let k = 0; k < p.ratios.length; k++) {
        ph[k] += (2 * Math.PI * f * p.ratios[k]) / SR;
        s += p.w[k] * Math.sin(ph[k]) * Math.exp(-t / (p.tau * p.td[k]));
      }
      x[i] = s * (1 - Math.exp(-t / p.bloom));
    }
    if (p.skin > 0) {
      const sk = noise(x.length, rnd); onePoleLP(sk, p.skinLP); onePoleLP(sk, p.skinLP); onePoleHP(sk, 120); normalize(sk, 1);
      for (let i = 0; i < x.length; i++) x[i] += p.skin * sk[i] * Math.exp(-i / SR / p.skinTau);
    }
    const n = Math.round(Math.min(p.len, 8 * p.strikeTau + 0.002) * SR);
    const c = noise(n, rnd); biquad(c, "bp", p.strikeF, p.strikeQ);
    normalize(c, 1);
    for (let i = 0; i < n; i++) x[i] += p.strike * c[i] * Math.exp(-i / SR / p.strikeTau);
    if (p.drive) for (let i = 0; i < x.length; i++) x[i] = Math.tanh(p.drive * x[i]) / Math.tanh(p.drive);
    return normalize(x, 0.95);
  }
  // A snare: a membrane for the shell plus the wires: noise band-passed at
  // wireF (Q wireQ) with its own decay, and a rim crack (crack, crackF).
  function snareSrc(p, rnd) {
    const shell = membrane(p, rnd);
    const w = noise(shell.length, rnd); onePoleHP(w, p.wireHP); onePoleHP(w, p.wireHP); biquad(w, "bp", p.wireF, p.wireQ); normalize(w, 1);
    const x = new Float32Array(shell.length);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      x[i] = (1 - p.wire) * shell[i] + p.wire * w[i] * Math.exp(-t / p.wireTau) * (1 - Math.exp(-t / 0.0008));
    }
    return normalize(x, 0.95);
  }
  // A cymbal plate (the hats): inharmonic partials (freqs) over high-passed
  // noise, the partials ringing modeLen x the wash; `bloom` the stick's rise.
  function plateSrc(p, rnd) {
    const x = alloc(p.len), nz = noise(x.length, rnd), ph = p.freqs.map(() => 0);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      let m = 0;
      for (let k = 0; k < p.freqs.length; k++) { ph[k] += (2 * Math.PI * p.freqs[k]) / SR; m += Math.sin(ph[k]) / (1 + 0.4 * k); }
      const rise = 1 - Math.exp(-t / p.bloom);
      x[i] = (p.ring * m * Math.exp(-t / (p.tau * p.modeLen)) / p.freqs.length * 3 + (1 - p.ring) * nz[i] * Math.exp(-t / p.tau)) * rise;
    }
    onePoleHP(x, p.hp); onePoleHP(x, p.hp);
    const r = Float32Array.from(x); biquad(r, "bp", p.peak, p.peakQ);
    for (let i = 0; i < x.length; i++) x[i] += p.peakAmt * r[i];
    return normalize(x, 0.95);
  }
  // Hands clapping: `n` claps at irregular offsets (ms, the people are not in
  // time), each a short noise burst, then the room's tail; band-passed.
  function clapSrc(p, rnd) {
    const x = alloc(p.len), nz = noise(x.length, rnd);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      let e = 0;
      for (let k = 0; k < p.at.length; k++) { const d = t - p.at[k] / 1000; if (d >= 0) e = Math.max(e, p.amp[k] * Math.exp(-d / p.burstTau)); }
      const last = p.at[p.at.length - 1] / 1000;
      if (t >= last) e = Math.max(e, p.room * Math.exp(-(t - last) / p.tau));
      x[i] = nz[i] * e;
    }
    biquad(x, "bp", p.bp, p.q); onePoleHP(x, p.hp);
    return normalize(x, 0.95);
  }
  // Jingles (the tambourine): noise through narrow resonances (the discs)
  // plus a shake, a soft front; `back` (s) and `backAmt` a second shake
  // (the hand bringing the tambourine back), absent = one.
  function jingleSrc(p, rnd) {
    const x = alloc(p.len), nz = noise(x.length, rnd);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const b = p.back && t > p.back ? p.backAmt * Math.min(1, (t - p.back) / p.attack) * Math.exp(-(t - p.back) / p.tau) : 0;
      nz[i] *= Math.min(1, t / p.attack) * Math.exp(-t / p.tau) + b;
    }
    for (const f of p.res) { const r = Float32Array.from(nz); biquad(r, "bp", f, p.q); for (let i = 0; i < x.length; i++) x[i] += p.ring * r[i]; }
    const y = Float32Array.from(nz); onePoleHP(y, p.hp);
    for (let i = 0; i < x.length; i++) x[i] += (1 - p.ring) * y[i];
    return normalize(x, 0.95);
  }
  // Beads or seeds in a shell (the shaker): high-passed noise, a scrape in
  // and a scrape back (two humps), no strike.
  function shakeSrc(p, rnd) {
    const x = noise(Math.round(p.len * SR), rnd);
    onePoleHP(x, p.hp); onePoleHP(x, p.hp); onePoleLP(x, p.lp);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const a = Math.min(1, t / p.attack) * Math.exp(-t / p.tau);
      const b = t > p.back ? p.backAmt * Math.min(1, (t - p.back) / p.attack) * Math.exp(-(t - p.back) / p.tau) : 0;
      x[i] *= a + b;
    }
    return normalize(x, 0.95);
  }
  // A struck metal or wood bar (the cowbell, the claves): partials f1, f2
  // (and f3 at a3, absent = none), the upper ones dying td2 x as fast, and a
  // stick strike: a noise burst band-passed at strikeF (strike, 1 ms).
  function bellSrc(p, rnd) {
    const x = alloc(p.len);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const s = Math.sin(2 * Math.PI * p.f1 * t) + (p.a2 * Math.sin(2 * Math.PI * p.f2 * t) + (p.a3 || 0) * Math.sin(2 * Math.PI * (p.f3 || 0) * t)) * Math.exp(-t / (p.tau * p.td2));
      x[i] = s * Math.exp(-t / p.tau) * (1 - Math.exp(-t / p.attack));
    }
    if (p.strike) {
      const n = Math.round(0.008 * SR), c = noise(n, rnd); biquad(c, "bp", p.strikeF, 1); normalize(c, 1);
      for (let i = 0; i < n; i++) x[i] += p.strike * c[i] * Math.exp(-i / (0.001 * SR));
    }
    return normalize(x, 0.95);
  }
  const MODEL = { membrane, snare: snareSrc, plate: plateSrc, clap: clapSrc, jingle: jingleSrc, shake: shakeSrc, bell: bellSrc };

  // ---- a machine: its voicing table, its chips, its voice path --------------
  // A machine record: `seed` its noise stream, `chips` in burn order { name: { model, cap (s, at the
  // Linn's chip scale), clock (ratio to the family clock), src: {...} } },
  // `voices` { generic name: { chip, tune (panel key or a number), decay
  // (panel key: a VCA after the DAC, or null), recon (ratio to the family's
  // output corner, or 1), gain, level (panel key), trimDb (the measured trim
  // to the Linn's loudness for the same role; data, drum-machines.mjs) } }.
  function makeMachine(M, TRIM_DB) {
    const romCache = new Map();
    function roms(C) {
      const key = JSON.stringify(C);
      if (romCache.has(key)) return romCache.get(key);
      const rnd = U.makePrng(M.seed).r, R = {};
      for (const c of Object.keys(M.chips)) {
        const q = M.chips[c], cap = q.cap * C.capScale;
        const src = MODEL[q.model](Object.assign({ len: cap + 0.02 }, q.src), rnd);
        R[c] = U._linn.burn(src, cap, C.epromHz * q.clock, C);
      }
      romCache.set(key, R);
      if (romCache.size > 4) romCache.delete(romCache.keys().next().value);
      return R;
    }
    function voice(p, v, C) {
      const d = M.voices[v], q = M.chips[d.chip], R = roms(C);
      const tune = typeof d.tune === "string" ? p[d.tune] : d.tune || 1;
      let y = U._linn.play(R[d.chip], tune, C.reconHz * (d.recon || 1), C.epromHz * q.clock, C);
      if (d.decay) y = U._linn.vca(y, typeof d.decay === "string" ? p[d.decay] : d.decay);
      return scale(y, d.gain * (d.level ? p[d.level] : 1) * dB(TRIM_DB[v] || 0) * C.level);
    }
    return { roms, voice };
  }

  // A panel helper set for a machine, the same shape as the Linn's: RANGE,
  // GEOMETRIC keys, CENTRE (positions; a key not listed opens at 0.5).
  function makePanel(name, RANGE, GEOMETRIC, CENTRE) {
    const span = (k, t) => { const r = RANGE[k]; return GEOMETRIC[k] ? r[0] * Math.pow(r[1] / r[0], t) : r[0] + (r[1] - r[0]) * t; };
    const fromPos = function (pos) {
      const v = {}, at = {};
      for (const k in RANGE) {
        const d = CENTRE[k] === undefined ? 0.5 : CENTRE[k];
        const t = pos && pos[k] !== undefined ? Math.max(0, Math.min(1, pos[k])) : d;
        at[k] = t;
        v[k] = span(k, t);
      }
      v.pos = at;
      v.machine = name;
      return v;
    };
    return fromPos;
  }
  const posFor = (RANGE, GEOMETRIC, k, v) => { const r = RANGE[k]; return GEOMETRIC[k] ? Math.log(v / r[0]) / Math.log(r[1] / r[0]) : (v - r[0]) / (r[1] - r[0]); };
  const st = (r) => (12 * Math.log2(r) >= 0 ? "+" : "") + (12 * Math.log2(r)).toFixed(1);

  // ======================== THE DMX =========================================
  // Eight voice cards, one 8-bit mu-law chip each (a 2732, 4 KB) behind the
  // card's companding DAC (an AM6070, which is also the card's VCA), its
  // envelope and a fixed output low-pass; most cards clocked near 24 kHz,
  // each trimmable 16-32 kHz (electrongate, DMX voice cards and DMX Files
  // FAQ). The stock cards: bass, snare, hi-hat, tom 1, tom 2, tambourine /
  // rimshot, shaker / handclaps, cowbell / claves: 11 recordings behind the
  // 24 sounds (loud / medium / soft and closed / accent / open are the card's
  // envelope and level on one recording; Wikipedia, Oberheim DMX). No cymbal
  // card in the stock eight, and the kits have no cymbals (stage 0.3).
  // ESTIMATES (nothing published): a two-sound card splits its 4 KB chip, 2
  // KB a sound, and runs at the slow end of its trim (16 kHz, so 128 ms a
  // sound); each card's output low-pass sits at the same share of its clock;
  // the synthesized recordings' numbers are voiced to the box's character,
  // not measured from it (no measured pitch or decay of the stock sounds is
  // published). Chip length: cap x the converter's capScale (0.7 at the
  // DMX's position) is the chip: 4096 / 24000 = 171 ms, 2048 / 16000 = 128.
  const K4 = 4096 / 24000 / 0.7, K2 = 2048 / 16000 / 0.7, SLOW = 2 / 3;
  const DMX = {
    seed: "d3a0d3a0d3a0d3a0d3a0d3a0d3a0d3a0",
    chips: {
      kick:  { model: "membrane", cap: K4, clock: 1,
        src: { f: 52, ratios: [1, 1.47, 2.1], w: [1, 0.35, 0.12], td: [1, 0.45, 0.25], tau: 0.11, drop: 0.55, dropTau: 0.012, bloom: 0.003,
          skin: 0.12, skinLP: 300, skinTau: 0.05, strike: 0.55, strikeF: 900, strikeQ: 0.7, strikeTau: 0.003, drive: 1.6 } },
      snare: { model: "snare", cap: K4, clock: 1,
        src: { f: 196, ratios: [1, 1.59, 2.14], w: [1, 0.6, 0.35], td: [1, 0.7, 0.5], tau: 0.07, drop: 0.08, dropTau: 0.01, bloom: 0.0012,
          skin: 0, skinLP: 1, skinTau: 1, strike: 0.9, strikeF: 3200, strikeQ: 0.9, strikeTau: 0.004, drive: 1.3,
          wire: 0.55, wireHP: 1800, wireF: 4200, wireQ: 0.55, wireTau: 0.085 } },
      hat:   { model: "plate", cap: K4, clock: 1,
        src: { freqs: [3410, 4870, 6250, 7810, 9330, 10870], ring: 0.2, tau: 0.16, modeLen: 1.4, bloom: 0.001, hp: 5600, peak: 7600, peakQ: 1.6, peakAmt: 0.7 } },
      tom1:  { model: "membrane", cap: K4, clock: 1,
        src: { f: 196, ratios: [1, 1.5, 1.98], w: [1, 0.3, 0.15], td: [1, 0.5, 0.35], tau: 0.12, drop: 0.3, dropTau: 0.05, bloom: 0.004,
          skin: 0.25, skinLP: 1600, skinTau: 0.08, strike: 0.7, strikeF: 2200, strikeQ: 0.8, strikeTau: 0.003, drive: 1.2 } },
      tom2:  { model: "membrane", cap: K4, clock: 1,
        src: { f: 131, ratios: [1, 1.5, 1.98], w: [1, 0.3, 0.15], td: [1, 0.5, 0.35], tau: 0.14, drop: 0.34, dropTau: 0.06, bloom: 0.005,
          skin: 0.25, skinLP: 1400, skinTau: 0.09, strike: 0.65, strikeF: 1900, strikeQ: 0.8, strikeTau: 0.003, drive: 1.2 } },
      tamb:  { model: "jingle", cap: K2, clock: SLOW,
        src: { res: [2500, 3400, 4600, 5900], q: 9, ring: 0.85, tau: 0.03, attack: 0.008, hp: 2000, back: 0.05, backAmt: 0.8 } },
      rim:   { model: "membrane", cap: K2, clock: SLOW,
        src: { f: 420, ratios: [1, 2.31, 3.6], w: [0.7, 0.8, 0.45], td: [1, 0.6, 0.4], tau: 0.035, drop: 0.02, dropTau: 0.01, bloom: 0.0003,
          skin: 0, skinLP: 1, skinTau: 1, strike: 1.3, strikeF: 2900, strikeQ: 1.4, strikeTau: 0.0025, drive: 1.5 } },
      shake: { model: "shake", cap: K2, clock: SLOW,
        src: { hp: 3000, lp: 7500, attack: 0.016, tau: 0.026, back: 0.055, backAmt: 0.55 } },
      clap:  { model: "clap", cap: K2, clock: SLOW,
        src: { at: [0, 6.5, 11, 19, 24.5, 31], amp: [0.8, 1, 0.7, 0.9, 0.6, 0.75], burstTau: 0.0035, room: 0.55, tau: 0.045, bp: 1050, q: 0.55, hp: 450 } },
      cowbell: { model: "bell", cap: K2, clock: SLOW, src: { f1: 815, f2: 1210, a2: 0.8, f3: 1730, a3: 0.9, td2: 1, tau: 0.05, attack: 0.0008, strike: 0.8, strikeF: 3000 } },
      clave: { model: "bell", cap: K2, clock: SLOW, src: { f1: 2100, f2: 5300, a2: 0.15, td2: 0.4, tau: 0.018, attack: 0.0002 } },
    },
    // recon: the card's output low-pass as a share of the family's corner
    // (= its clock ratio, the estimate above). decay: a key read as the
    // card's VCA time constant after the DAC.
    voices: {
      kick:      { chip: "kick", tune: "kickTune", gain: 0.8, level: "kickLevel" },
      snare:     { chip: "snare", tune: "snareTune", gain: 0.8, level: "snareLevel" },
      clap:      { chip: "clap", tune: 1, gain: 0.78, level: "clapLevel", recon: SLOW },
      rim:       { chip: "rim", tune: 1, gain: 0.6, level: "percLevel", recon: SLOW },
      hatClosed: { chip: "hat", tune: "hatTune", decay: 0.028, gain: 0.6, level: "hatLevel" },
      hatOpen:   { chip: "hat", tune: "hatTune", decay: "hatDecay", gain: 0.6, level: "hatLevel" },
      tomHi:     { chip: "tom1", tune: "tomHiTune", decay: "tomDecay", gain: 0.8, level: "tomLevel" },
      tomMid:    { chip: "tom2", tune: "tomMidTune", decay: "tomDecay", gain: 0.8, level: "tomLevel" },
      tomLo:     { chip: "tom2", tune: "tomLoTune", decay: "tomDecay", gain: 0.8, level: "tomLevel" },
      cowbell:   { chip: "cowbell", tune: 1, gain: 0.5, level: "percLevel", recon: SLOW },
      clave:     { chip: "clave", tune: 1, gain: 0.5, level: "percLevel", recon: SLOW },
      tamb:      { chip: "tamb", tune: 1, gain: 0.5, level: "percLevel", recon: SLOW },
      cabasa:    { chip: "shake", tune: 1, gain: 0.45, level: "percLevel", recon: SLOW },
    },
  };
  // The tune keys are the cards' clock trims: 16-32 kHz around 24 (x2/3 to
  // x4/3), so a key's whole span is the trimmer's. The low tom is the tom 2
  // card trimmed down (opens at x0.75), as a card's pitch variants are.
  const TRIM = [2 / 3, 4 / 3];
  const DMX_RANGE = {
    kickTune: TRIM, kickLevel: [0.86, 1.14],
    snareTune: TRIM, snareLevel: [0.86, 1.14],
    hatTune: TRIM, hatDecay: [0.03, 0.4], hatLevel: [0.82, 1.18],
    tomHiTune: TRIM, tomMidTune: TRIM, tomLoTune: TRIM, tomDecay: [0.06, 0.5], tomLevel: [0.84, 1.16],
    clapLevel: [0.84, 1.16], percLevel: [0.8, 1.2],
  };
  const DMX_GEO = { kickTune: 1, snareTune: 1, hatTune: 1, hatDecay: 1, tomHiTune: 1, tomMidTune: 1, tomLoTune: 1, tomDecay: 1 };
  const DMX_CENTRE = {};
  for (const k of ["kickTune", "snareTune", "hatTune", "tomHiTune", "tomMidTune"]) DMX_CENTRE[k] = posFor(DMX_RANGE, DMX_GEO, k, 1);
  DMX_CENTRE.tomLoTune = posFor(DMX_RANGE, DMX_GEO, "tomLoTune", 0.75);
  DMX_CENTRE.hatDecay = posFor(DMX_RANGE, DMX_GEO, "hatDecay", 0.12);
  DMX_CENTRE.tomDecay = posFor(DMX_RANGE, DMX_GEO, "tomDecay", 0.2);
  U.PANEL_DMX_RANGES = DMX_RANGE;
  U.PANEL_DMX_KEYS = Object.keys(DMX_RANGE);
  U.DMX_CENTRE = DMX_CENTRE;
  U.panelDMXFromPos = makePanel("dmx", DMX_RANGE, DMX_GEO, DMX_CENTRE);
  U.describeDMX = (p) => "BD " + st(p.kickTune) + "st | SD " + st(p.snareTune) + "st | HH " + st(p.hatTune) + "st d" + Math.round(p.hatDecay * 1000) +
    "ms | TOM " + st(p.tomHiTune) + "/" + st(p.tomMidTune) + "/" + st(p.tomLoTune) + " d" + Math.round(p.tomDecay * 1000) + "ms";
  U.DMX_VOICING = DMX;
  U.DMX_VOICES = Object.keys(DMX.voices);
  // Level trims against the Linn's loudness for the same role (dB, data;
  // measured by analysis/drum-machines.mjs, the kit-judge loudness).
  // Measured 2026-11-03 at panel centre (RESULT.md slice 3, Measurement).
  U.DMX_TRIM_DB = Object.freeze({ kick: -3.4, snare: -4.9, clap: 1, rim: -6.4, hatClosed: 3.3, hatOpen: 7.1, tomHi: -3.3, tomMid: -2.4, tomLo: -1.8,
    cowbell: 0.6, clave: -1.1, tamb: -1.1, cabasa: -0.6 });
  const dmx = makeMachine(DMX, U.DMX_TRIM_DB);
  // panel -> { voice: Float32Array at 44.1 kHz }, generic names; `record`
  // (analysis only, as U.buildLinn's): build through that converter record.
  U.buildDMX = function (panel, record) {
    const p = panel || U.panelDMXFromPos({}), C = record || U.drumConverterAt(U.DMX_CONVERTER_POS), out = {};
    for (const v of U.DMX_VOICES) out[v] = dmx.voice(p, v, C);
    return out;
  };
  U._romkits = { dmx };

  // THE MCS (Movement Systems' Percussion Computer) IS NOT BUILT HERE, on the
  // record (RESULT.md slice 3): it was a hybrid, analog voices in the
  // Simmons manner beside up to five 8-bit sampled ones, about 30 made, no
  // published sample rate or voice split. A machine in two families is what
  // the lock refuses; the MCS is a kit drawn across families, which is slice 4.
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/simmons.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// simmons.js — THE ELECTRONIC FAMILY'S FIRST MACHINE: the Simmons toms
// (SDS-V lineage, 1981; SDS-7, 1983), drum engine slice 3, 2026-11-03,
// Asana 1219959495948201.
//
// Homage, not trademark: nothing user-facing names a model number.
//
// WHAT IS DIFFERENT ABOUT THIS MACHINE. The 808 is a circuit per hit too, but
// a quiet one: its toms are a bridged-T ringing at one pitch. The Simmons
// tom is a VCO, not a resonator, and its pitch is a control voltage: the pad
// hit fires an envelope that BENDS the oscillator down over the hit, so the
// drum falls in pitch from attack to tail (the "pew"). Beside the oscillator
// sit a NOISE generator through its own filter with its own decay (the
// head's skin), and a CLICK, a short pulse that is the stick. The module's
// knobs are those stages: pitch, bend (how far the sweep falls), decay,
// noise and its filter, click, and the balance between tone and noise. Every
// hit is computed straight into the buffer, as tr808.js does: no converter,
// no chip (the electronic family's lock).
//
// THE VALUES, from the period documentation where it says, labelled as
// estimates where it does not: files/unison/drum-engine-2026-11-02/RESULT.md,
// slice 3, Design.
//
// drums.js's fixed-sine `tom(hz, decay)` is not touched: these toms replace
// it only where a kit draws the electronic family, and that draw is slice 4.
//
// DETERMINISM. One fixed-seed noise stream (SIMMONS_SEED), consumed in a
// fixed voice order. No Math.random, no song draws; the panel is the only
// per-song input.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  const SR = 44100;
  const SIMMONS_SEED = "5d55d55d55d55d55d55d55d55d55d55d";

  // ---- the panel ------------------------------------------------------------
  // tune: the oscillator's resting pitch as a ratio of each tom's own; sweep:
  // the bend depth, the start pitch as a multiple of the end pitch (2 = the
  // drum starts an octave above where it settles); sweepTime: the bend's
  // time constant, s (on the module the bend rides the decay envelope, so it
  // opens at the decay's time constant); decay: the envelope's decay time,
  // s (the SDS-7's 8-600 ms; the VCA's time constant is a third of it, so
  // decay is about the -26 dB point); noise: the noise's share of the mix
  // (the balance knob); noiseHz: the noise filter's corner (the noise tone
  // knob); click: the stick pulse's level; level: the output trim.
  const RANGE = {
    tune:      [0.80, 1.25],
    sweep:     [1.25, 3.00],
    sweepTime: [0.04, 0.40],
    decay:     [0.08, 0.60],
    noise:     [0.00, 0.60],
    noiseHz:   [400, 8000],
    click:     [0.00, 1.00],
    level:     [0.84, 1.16],
  };
  const GEOMETRIC = { tune: 1, sweep: 1, sweepTime: 1, decay: 1, noiseHz: 1 };
  U.PANEL_SIMMONS_RANGES = RANGE;
  U.PANEL_SIMMONS_KEYS = Object.keys(RANGE);
  const span = (k, t) => { const r = RANGE[k]; return GEOMETRIC[k] ? r[0] * Math.pow(r[1] / r[0], t) : r[0] + (r[1] - r[0]) * t; };
  const posFor = (k, v) => { const r = RANGE[k]; return GEOMETRIC[k] ? Math.log(v / r[0]) / Math.log(r[1] / r[0]) : (v - r[0]) / (r[1] - r[0]); };

  // Where the panel opens: the voiced module (Design). A knob not listed
  // opens at 0.5.
  const CENTRE = { tune: posFor("tune", 1), sweep: posFor("sweep", 2), sweepTime: posFor("sweepTime", 0.15),
    decay: posFor("decay", 0.45), noise: posFor("noise", 0.25), noiseHz: posFor("noiseHz", 2000), click: 0.5 };
  U.SIMMONS_CENTRE = CENTRE;

  U.panelSimmonsFromPos = function (pos) {
    const v = {}, at = {};
    for (const k in RANGE) {
      const d = CENTRE[k] === undefined ? 0.5 : CENTRE[k];
      const t = pos && pos[k] !== undefined ? Math.max(0, Math.min(1, pos[k])) : d;
      at[k] = t;
      v[k] = span(k, t);
    }
    v.pos = at;
    v.machine = "simmons";
    return v;
  };

  U.describeSimmons = function (p) {
    const st = (r) => (12 * Math.log2(r) >= 0 ? "+" : "") + (12 * Math.log2(r)).toFixed(1);
    return "TOMS " + st(p.tune) + "st | bend " + st(p.sweep) + "st over " + Math.round(p.sweepTime * 1000) + "ms | decay " +
      Math.round(p.decay * 1000) + "ms | noise " + Math.round(p.noise * 100) + "% @" + Math.round(p.noiseHz) + "Hz | click " + Math.round(p.click * 100) + "%";
  };

  // ---- the three tom modules ------------------------------------------------
  // f: where the oscillator settles (Hz) at tune 1; the rest of each hit is
  // the panel's. The three share one panel, as a kit's tom modules were set
  // alike and tuned apart. Trims: the output level against the Linn's tom of
  // the same role (drum-machines.mjs, the auto-trim method), dB.
  const TOMS = { tomHi: { f: 196 }, tomMid: { f: 147 }, tomLo: { f: 98 } };
  U.SIMMONS_TOMS = TOMS;
  // Measured 2026-11-03 at panel centre (RESULT.md slice 3, Measurement).
  U.SIMMONS_TRIM_DB = Object.freeze({ tomHi: -3.7, tomMid: -3.5, tomLo: -3.4 });
  // a lower tom's envelope is a little longer (bigger pad, same module)
  const DECAY_BY = { tomHi: 0.85, tomMid: 1, tomLo: 1.2 };

  function onePoleLP(x, hz) {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / SR);
    let y = 0;
    for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
    return x;
  }
  function onePoleHP(x, hz) {
    const a = Math.exp((-2 * Math.PI * hz) / SR);
    let y = 0, xp = 0;
    for (let i = 0; i < x.length; i++) { const xi = x[i]; y = a * (y + xi - xp); x[i] = y; xp = xi; }
    return x;
  }
  function normalize(x, target) {
    let pk = 0; for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
    if (pk < 1e-9) return x;
    const k = target / pk; for (let i = 0; i < x.length; i++) x[i] *= k;
    return x;
  }

  // One hit of one module: the circuit, sample by sample.
  //   VCO     f(t) = f_end (1 + (sweep - 1) e^(-t / sweepTime)): the bend
  //           envelope discharging into the oscillator's CV, so the pitch
  //           falls fast and settles. A triangle core summed with its
  //           filtered copy (the SDS-V voice board takes both; the filtered
  //           triangle is near a sine, so the sine stands in for it).
  //   VCA     e^(-3t / decay) after a 1 ms rise.
  //   NOISE   white noise through a four-pole low-pass at noiseHz (the
  //           board's SSM2044), its own decay (0.35 x the tone's), mixed by
  //           `noise` (the board's balance VCAs).
  //   CLICK   a 1 ms pulse, high-passed at 1.5 kHz (the stick).
  function hit(f, p, decay, rnd) {
    const tau = decay / 3, len = Math.min(2.5, 2.4 * decay + 0.05);
    const x = new Float32Array(Math.round(len * SR));
    const nz = new Float32Array(x.length);
    for (let i = 0; i < nz.length; i++) nz[i] = rnd() * 2 - 1;
    for (let k = 0; k < 4; k++) onePoleLP(nz, p.noiseHz);
    normalize(nz, 1);
    const ck = new Float32Array(Math.round(0.006 * SR));
    for (let i = 0; i < ck.length; i++) ck[i] = i < Math.round(0.001 * SR) ? 1 : 0;
    onePoleHP(ck, 1500);
    let ph = 0;
    const nTau = 0.35 * tau;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, fi = f * (1 + (p.sweep - 1) * Math.exp(-t / p.sweepTime));
      ph += fi / SR;
      const u = ph % 1, tri = 4 * Math.abs(u - 0.5) - 1;
      const rise = 1 - Math.exp(-t / 0.001);
      const tone = (0.5 * tri + 0.5 * Math.cos(2 * Math.PI * ph)) * Math.exp(-t / tau) * rise;
      const skin = nz[i] * Math.exp(-t / nTau) * rise;
      x[i] = (1 - p.noise) * tone + p.noise * skin + (i < ck.length ? p.click * 0.8 * ck[i] : 0);
    }
    // the last 2 ms to zero: the buffer ends where the tail is long gone
    const n = Math.round(0.002 * SR);
    for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
    return normalize(x, 0.95);
  }

  // THE KIT: panel -> { tomHi, tomMid, tomLo } at 44.1 kHz, the generic kit's
  // tom names, so createDrumKit's "panel" merge puts them where the toms are.
  // No converter mark: a circuit voice carries none (the lock).
  U.buildSimmons = function (panel) {
    const p = panel || U.panelSimmonsFromPos({}), out = {}, rnd = U.makePrng(SIMMONS_SEED).r;
    for (const v of U.SIMMONS_VOICES) {
      const y = hit(TOMS[v].f * p.tune, p, p.decay * DECAY_BY[v], rnd);
      const g = 0.8 * p.level * Math.pow(10, U.SIMMONS_TRIM_DB[v] / 20);
      for (let i = 0; i < y.length; i++) y[i] *= g;
      out[v] = y;
    }
    return out;
  };
  U.SIMMONS_VOICES = ["tomHi", "tomMid", "tomLo"];
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/drumengine.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// drumengine.js — ONE DRUM ENGINE, THE MACHINES AS FAMILIES (2026-11-02,
// drum engine slice 1, Asana 1219959495948201; the rack and parts doc,
// 10/31).
//
// The kits already share their player: drums.js createDrumKit owns the strip
// buses, the chain mix, the hat choke and the accent at fire time; session.js
// owns the sequencer and swing, books.js the patterns. What differs between
// the machines is how a voice comes to exist, and that is the FAMILY:
//
//   analog      the 808 lineage. Every hit is a circuit, computed straight
//               into the buffer (tr808.js). No converter.
//   sampled     the Linn lineage. Every voice is a source burned to ROM
//               through the converter (compander, bits, EPROM clock, fade)
//               and played back through the DAC and its reconstruction
//               filter (linn.js burn + play). The converter is a DIAL
//               (slice 2): one position on one curve, U.drumConverterAt.
//   electronic  the Simmons toms (slice 3, simmons.js): an analog circuit
//               per hit, oscillator with a pitch sweep, noise and a stick
//               click. No converter.
//
// THE LOCK. A family's traits are fixed, not suggested (Jeff's worry from the
// doc: the July generalized synth that sounded like nothing). The table below
// is frozen; U.drumLockCheck enforces it on built voices, and
// analysis/drum-lock.mjs runs it over both machines at panel centre and both
// ends of every drawn key. It is NOT run at build time: the Linn fitters
// switch converter stages off on purpose (analysis/render-linn.mjs).
//
// Slice 1 moves no sample: createDrumKit's machine dispatch moved here
// (U.buildDrumVoices, U.drumAccent) and linn.js's converter constants moved
// into its record; every voice, kit and song renders bit-identically
// (analysis/drum-voice-shas.mjs). Slice 2 (2026-11-03) makes the converter a
// dial, below; the Linn sits at a named position on it and renders as before.
// Slice 3 (2026-11-03) adds the DMX to the sampled family (its own voicings
// in romkits.js, at its own fixed point on the curve) and
// the Simmons toms as the electronic family's first machine (simmons.js).
// Nothing draws them yet: slice 4 makes a kit a draw across families.
//
// Load order: after tr808.js and linn.js, before drums.js. Builders and the
// converter are looked up when called, so a page with one machine (the 808
// page has no linn.js) loads this file too.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  // THE CONVERTER DIAL (2026-11-03, drum engine slice 2; Jeff's rack and parts
  // doc, 10/31: "The converter stage becomes a dial, from 8-bit, short and
  // crunchy (LM-1, DMX) to 12-bit, cleaner and longer (the 1984 machines
  // inside the date line)"). ONE position moves the whole converter along ONE
  // curve: bits, clock, the anti-alias pole (0.45 x the clock, in burn), the
  // reconstruction corner, every chip's length and the fade move together,
  // because they only make sense together; a 12-bit converter at 28 kHz with
  // an 8-bit chip's length is a machine nobody built. Each anchor is a real
  // box from before 1985; between anchors every field is linear in pos and
  // bits rounds to a whole bit. Sources and estimates:
  // files/unison/drum-engine-2026-11-02/RESULT.md, slice 2, Design.
  //   pos 0    LM-1 / DMX: 8-bit mu-law, the DMX's ~24 kHz cards, 2732 chips
  //   pos 0.3  the LinnDrum: today's converter, field for field
  //   pos 1    the 1984 12-bit machines (RX11 / RX15): 12 bits, faster, longer
  // Held along the whole curve: the mu-255 compander, zoh, recon, antiAlias,
  // the VCF and the model's 4x DAC oversampling. `level` is unity everywhere
  // (measured: the dial changes character, not loudness; drum-dial.mjs).
  const HELD = { compand: true, mu: 255, zoh: true, recon: true, antiAlias: true, dacOS: 4, vcf: true };
  const MOVES = ["bits", "fade", "epromHz", "reconHz", "capScale", "level"];
  U.CONVERTER_CURVE = Object.freeze([
    Object.freeze({ pos: 0, is: "LM-1 / DMX", bits: 8, fade: 0.5, epromHz: 24000, reconHz: 9500, capScale: 0.7, level: 1 }),
    Object.freeze({ pos: 0.3, is: "LinnDrum", bits: 8, fade: 0.4, epromHz: 28000, reconHz: 11500, capScale: 1, level: 1 }),
    Object.freeze({ pos: 1, is: "1984 12-bit", bits: 12, fade: 0.25, epromHz: 32000, reconHz: 14000, capScale: 1.5, level: 1 }),
  ]);
  // Where the Linn sits: it shares the crunch end's converter (8-bit mu-law)
  // and differs only by clock and chip length, so a little under a third in.
  U.LINN_CONVERTER_POS = 0.3;
  // pos in [0, 1] -> a fresh frozen record, the same plain shape at every pos
  // (today's CIRCUIT_LINN fields, plus pos, capScale and level). At an
  // anchor's own pos the anchor's values come back as written (t = 0).
  U.drumConverterAt = function (pos) {
    if (typeof pos !== "number" || !(pos >= 0 && pos <= 1)) throw new Error("drumengine: converter position " + pos + " is outside [0, 1]");
    const A = U.CONVERTER_CURVE;
    let i = 0;
    while (i < A.length - 2 && pos >= A[i + 1].pos) i++;
    const a = A[i], b = A[i + 1], t = (pos - a.pos) / (b.pos - a.pos);
    const at = (k) => (t === 0 ? a[k] : t === 1 ? b[k] : a[k] + (b[k] - a[k]) * t);
    return Object.freeze({
      compand: HELD.compand, bits: Math.round(at("bits")), mu: HELD.mu, zoh: HELD.zoh, recon: HELD.recon,
      antiAlias: HELD.antiAlias, fade: at("fade"), dacOS: HELD.dacOS, vcf: HELD.vcf,
      epromHz: at("epromHz"), reconHz: at("reconHz"), pos, capScale: at("capScale"), level: at("level"),
    });
  };
  // The Linn's record, for readers (frozen; no build reads this object).
  U.CIRCUIT_LINN = U.drumConverterAt(U.LINN_CONVERTER_POS);

  // The sampled family's lock is the curve itself, tolerance 0: a record is
  // legal only if it equals U.drumConverterAt(record.pos) field for field.
  const SAMPLED_LOCK = Object.freeze({ curve: U.CONVERTER_CURVE, at: "drumConverterAt", tolerance: 0, moves: Object.freeze(MOVES.slice()) });

  // WHERE THE DMX SITS (2026-11-03, drum engine slice 3). Not a position a
  // song turns a knob to: the box has ONE converter, so it sits at its own
  // fixed point on the curve and its voices must carry exactly that record
  // (the lock). The Linn alone has the dial (panel.conv, slice 2). The DMX
  // is the crunch end's anchor itself (8-bit mu-law, ~24 kHz cards, 4 KB
  // chips). Sources: RESULT.md, slice 3, Design. (The MCS is not built: a
  // hybrid of analog and sampled voices, so a kit across families, slice 4.)
  U.DMX_CONVERTER_POS = 0;

  // `build`: each machine's builder on U; `file`: the file that defines it;
  // `replaces`: which of the generic kit's buffers the machine's voices
  // replace in createDrumKit ("panel" = drums.js PANEL_VOICES, "all" = every
  // voice the builder returns); `accent`: the accent model applied at fire
  // time; `fixedPos` (sampled): a machine whose converter is not a dial sits
  // at this one position and nowhere else.
  U.DRUM_FAMILIES = Object.freeze({
    analog: Object.freeze({
      machines: Object.freeze(["808"]), source: "circuit", converter: null, accent: "808",
      build: Object.freeze({ "808": "build808" }), file: Object.freeze({ "808": "tr808.js" }), replaces: "panel",
      is: "every hit a circuit, rendered straight to the buffer; no converter",
    }),
    sampled: Object.freeze({
      machines: Object.freeze(["linn", "dmx"]), source: "burned",
      get converter() { return U.CIRCUIT_LINN; },   // the record at the Linn's position
      lock: SAMPLED_LOCK, accent: "none",
      fixedPos: Object.freeze({ dmx: U.DMX_CONVERTER_POS }),
      build: Object.freeze({ linn: "buildLinn", dmx: "buildDMX" }),
      file: Object.freeze({ linn: "linn.js", dmx: "romkits.js" }), replaces: "all",
      is: "every voice a source burned to ROM through the converter and played back through the DAC",
    }),
    electronic: Object.freeze({
      machines: Object.freeze(["simmons"]), source: "circuit", converter: null, accent: "none",
      build: Object.freeze({ simmons: "buildSimmons" }), file: Object.freeze({ simmons: "simmons.js" }), replaces: "panel",
      is: "every hit an analog circuit (the Simmons toms: oscillator, pitch sweep, noise, click); no converter",
    }),
  });

  // Each machine's panel helpers and its drawn keys, for the lock book.
  const PANELS = {
    "808": { fromPos: "panel808FromPos", drawn: () => Object.keys(U.PANEL_808_RANGES) },   // draw808Panel draws all 21
    linn: { fromPos: "panelLinnFromPos", drawn: () => U.PANEL_LINN_DRAWN, conv: [0, 0.25, 0.3, 0.75, 1] },
    // slice 3: every panel key of the new machines (nothing draws them yet)
    dmx: { fromPos: "panelDMXFromPos", drawn: () => Object.keys(U.PANEL_DMX_RANGES) },
    simmons: { fromPos: "panelSimmonsFromPos", drawn: () => Object.keys(U.PANEL_SIMMONS_RANGES) },
  };

  const familiesOf = (machine) => Object.keys(U.DRUM_FAMILIES).filter((f) => U.DRUM_FAMILIES[f].machines.includes(machine));
  for (const f in U.DRUM_FAMILIES) for (const m of U.DRUM_FAMILIES[f].machines) {
    if (familiesOf(m).length !== 1) throw new Error("drumengine: machine " + m + " is in " + familiesOf(m).length + " families");
  }

  // A panel names its machine: a Linn panel carries machine "linn"
  // (panelLinnFromPos); an 808 panel carries none, as it always has.
  U.drumMachineOf = function (panel) { return (panel && panel.machine) || "808"; };

  U.drumFamilyOf = function (machine) {
    const fs = familiesOf(machine);
    if (fs.length !== 1) throw new Error("drumengine: no drum family for machine " + machine);
    return Object.assign({ key: fs[0] }, U.DRUM_FAMILIES[fs[0]]);
  };

  // machine + panel -> { voice: Float32Array at 44.1 kHz }, exactly what the
  // family's builder returns.
  U.buildDrumVoices = function (machine, panel) {
    const fam = U.DRUM_FAMILIES[U.drumFamilyOf(machine).key];
    const build = U[fam.build[machine]];
    if (!build) throw new Error("drumengine: the " + machine + " needs instruments/" + fam.file[machine] + " loaded");
    return build(panel);
  };

  // The accent model by family: the 808's knob, or none.
  U.drumAccent = function (machine, panel) {
    const fam = U.DRUM_FAMILIES[U.drumFamilyOf(machine).key];
    return fam.accent === "808" ? U.accent808(panel) : { hit: 1, rest: 1 };
  };

  // Every violation of the lock for one machine's built voices (empty = held).
  // A burned voice carries a non-enumerable `converter`: the record it was
  // played through (linn.js burn and play set it); a circuit voice has none.
  U.drumLockCheck = function (machine, panel, voices) {
    const out = [], fs = familiesOf(machine);
    if (fs.length !== 1) { out.push("machine " + machine + " is in " + fs.length + " families"); return out; }
    const fam = U.DRUM_FAMILIES[fs[0]];
    if (panel && U.drumMachineOf(panel) !== machine) out.push("panel is a " + U.drumMachineOf(panel) + " panel, not " + machine);
    const names = Object.keys(voices || {});
    if (!names.length) out.push(machine + ": no voices");
    for (const v of names) {
      const c = voices[v].converter;
      if (fam.source !== "burned") {
        if (c) out.push(fs[0] + " " + machine + " " + v + ": passed through a converter; the family is a circuit per hit");
        continue;
      }
      if (!c) { out.push(fs[0] + " " + machine + " " + v + ": not burned through the converter"); continue; }
      const who = fs[0] + " " + machine + " " + v + ": converter";
      if (typeof c.pos !== "number" || !(c.pos >= 0 && c.pos <= 1)) { out.push(who + " pos " + c.pos + " is outside the dial [0, 1]"); continue; }
      // slice 3: a machine with one converter sits at its own position only
      if (fam.fixedPos && machine in fam.fixedPos && c.pos !== fam.fixedPos[machine])
        out.push(who + " pos " + c.pos + " is not the " + machine + "'s own position (" + fam.fixedPos[machine] + ")");
      const on = U[fam.lock.at](c.pos);
      for (const k of new Set([...Object.keys(on), ...Object.keys(c)])) {
        if (!(k in on)) out.push(who + " " + k + " is not a stage the family has");
        else if (!(k in c)) out.push(who + " " + k + " missing");
        else if (Math.abs(c[k] - on[k]) > fam.lock.tolerance || (c[k] !== on[k] && typeof on[k] !== "number"))
          out.push(who + " " + k + " " + c[k] + " is off the curve (at pos " + c.pos + " the curve has " + on[k] + ")");
      }
    }
    return out;
  };

  // The lock over every machine: centre, and pos 0 / pos 1 of each drawn key
  // (one key at an end, the rest at centre); a machine with a converter dial,
  // all of that at each of its dial positions (0, 0.25, the Linn's, 0.75, 1).
  // Per family: machines, panels, voices checked, violations.
  U.drumLockBook = function () {
    const rep = {};
    for (const f in U.DRUM_FAMILIES) {
      const r = (rep[f] = { machines: 0, panels: 0, voices: 0, violations: [] });
      for (const m of U.DRUM_FAMILIES[f].machines) {
        r.machines++;
        const P = PANELS[m], fromPos = U[P.fromPos], panels = [];
        for (const cv of P.conv || [null]) {
          const c = cv === null ? {} : { conv: cv }, tag = cv === null ? "" : " conv " + cv;
          panels.push(["centre" + tag, fromPos(c)]);
          for (const k of P.drawn()) for (const e of [0, 1]) panels.push([k + "@" + e + tag, fromPos(Object.assign({ [k]: e }, c))]);
        }
        for (const [at, panel] of panels) {
          const voices = U.buildDrumVoices(m, panel);
          r.panels++; r.voices += Object.keys(voices).length;
          for (const v of U.drumLockCheck(m, panel, voices)) r.violations.push(m + " " + at + ": " + v);
        }
      }
    }
    return rep;
  };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/drumkits.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// drumkits.js — the drum engine, slice 4 (2026-11-06, Asana 1219959495948201):
// THE KIT BOOKS and THE KIT AS A DRAW ACROSS FAMILIES.
//
// The books: a handful of named kits per machine, the way a drum programmer
// kept a few tuned setups per box. Each kit is an archetype with ranges over
// the machine's EXISTING panel keys, in knob POSITION (0..1, the position
// every panel already takes through its machine's FromPos), so a kit can never
// leave the machine's own sourced range; a key a kit does not list sits at the
// machine's centre. No new keys, no new voices. Where inside the range a kit
// sits is an estimate (no period document names a kit setting); the ranges
// themselves are each machine file's (tr808.js, linn.js, romkits.js,
// simmons.js). Each kit carries `trim` (dB per kit strip), measured by
// analysis/drum-kits.mjs: one bar of the reference groove per strip at the
// kit's centre against the machine's centre, K-weighted.
//
// The draw: one fork, U.forkPrng(hash, "drumKit"), read by buildSong
// (renderer.js) after the sampler's fork; a flag, then a FIXED block (the same
// count whether the flag fires or not), so an untaken song's every draw and
// every sample stays where it was. Layout and the share's evidence:
// files/unison/drum-engine-2026-11-02/RESULT.md, Slice 4, Design.
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  // the strips, in createDrumKit's order
  U.DRUM_KIT_STRIPS = ["kick", "snare", "hats", "tomsFills", "ePerc", "percTime", "percAccent"];
  U.DRUM_KIT_AUX = { ePerc: 1, percTime: 1, percAccent: 1 };
  // the strips a machine can play on a taken kit (the Simmons is three toms)
  U.DRUM_KIT_MACHINE_STRIPS = { "808": U.DRUM_KIT_STRIPS, linn: U.DRUM_KIT_STRIPS, dmx: U.DRUM_KIT_STRIPS, simmons: ["tomsFills"] };

  // a machine's panel keys a kit may range over, in the order its uniforms are
  // read (the Linn: the fifteen drawn keys, then conv, the converter dial)
  U.drumKitKeys = function (machine) {
    if (machine === "808") return Object.keys(U.PANEL_808_RANGES);
    if (machine === "linn") return U.PANEL_LINN_DRAWN.concat(["conv"]);
    if (machine === "dmx") return U.PANEL_DMX_KEYS.slice();
    if (machine === "simmons") return U.PANEL_SIMMONS_KEYS.slice();
    throw new Error("drumkits: no panel for machine " + machine);
  };
  U.DRUM_KIT_PANEL_UNIFORMS = 21;   // the largest panel (the 808's 21 keys)
  U.DRUM_KIT_STRIP_UNIFORMS = 2 + U.DRUM_KIT_PANEL_UNIFORMS;
  U.DRUM_KIT_UNIFORMS = 2 + U.DRUM_KIT_STRIPS.length * U.DRUM_KIT_STRIP_UNIFORMS;   // 163

  const FROM_POS = { "808": "panel808FromPos", linn: "panelLinnFromPos", dmx: "panelDMXFromPos", simmons: "panelSimmonsFromPos" };
  // a kit's panel at positions `at` (key -> 0..1 inside the kit's range); a
  // key not listed sits at the machine's centre
  U.drumKitPanel = function (machine, kit, at) {
    const pos = {};
    for (const k in kit.ranges) {
      const r = kit.ranges[k], t = at && at[k] !== undefined ? at[k] : 0.5;
      pos[k] = r[0] + (r[1] - r[0]) * t;
    }
    return U[FROM_POS[machine]](pos);
  };
  U.drumKitCentre = (machine, kit) => U.drumKitPanel(machine, kit, null);
  // the draw: one panel from the kit and its uniforms (the kit's keys in the
  // machine's key order; uniforms past the kit's key count are dropped)
  U.drawDrumKitFromBook = function (machine, kit, uni) {
    const at = {};
    let i = 0;
    for (const k of U.drumKitKeys(machine)) if (kit.ranges[k]) at[k] = uni[i++];
    return U.drumKitPanel(machine, kit, at);
  };

  // ---- THE BOOKS ------------------------------------------------------------
  // trim: measured (analysis/drum-kits.mjs), dB per strip, at the kit's centre
  // against the machine's centre. Filled below from TRIMS.
  const k = (id, name, forWhat, ranges) => ({ id, name, for: forWhat, ranges });
  const BOOKS = {
    // 808 positions: the spans are the corpus's fitted cells (tr808.js RANGE);
    // bdDecay and ohDecay are warped-geometric, so 0.5 is not the middle value
    "808": [
      k("boom", "808 boom", "a long, low kick under low toms and a long open hat (the hip-hop boom)",
        { bdTune: [0.05, 0.35], bdDecay: [0.78, 1], bdTone: [0, 0.25], sdSnappy: [0.3, 0.55], ohDecay: [0.55, 0.85], ltTune: [0.1, 0.4], mtTune: [0.1, 0.4], htTune: [0.1, 0.4] }),
      k("tight", "808 tight", "a short clicky kick, a snappy snare and short hats (dance)",
        { bdTune: [0.55, 0.85], bdDecay: [0.08, 0.28], bdTone: [0.6, 0.9], sdSnappy: [0.6, 0.85], chDecay: [0, 0.25], ohDecay: [0.05, 0.3] }),
      k("electro", "808 electro", "a bright click on the kick, a bright snare and hats, the accent hard (electro)",
        { bdTone: [0.8, 1], bdDecay: [0.45, 0.7], sdTune: [0.6, 0.9], sdTone: [0.65, 0.95], chTone: [0.7, 1], ohTone: [0.7, 1], accent: [0.65, 0.95] }),
      k("soft", "808 soft", "a dark round kick and snare, dark hats, a light accent (ballad, slow jam)",
        { bdTone: [0, 0.2], bdDecay: [0.5, 0.75], sdSnappy: [0, 0.25], sdTone: [0, 0.3], chTone: [0, 0.3], ohTone: [0, 0.3], accent: [0, 0.3] }),
      k("crack", "808 crack", "the snare tuned up and all snap, a short kick, a long closed hat and a short open one (snare-forward)",
        { sdTune: [0.75, 1], sdSnappy: [0.82, 1], sdTone: [0.7, 1], bdDecay: [0.15, 0.3], bdTone: [0.35, 0.55], chDecay: [0.75, 1], ohDecay: [0.05, 0.2] }),
      k("deep", "808 deep", "toms and kick at the bottom of their tuning, long decays",
        { bdTune: [0, 0.25], bdDecay: [0.6, 0.85], ltTune: [0, 0.2], mtTune: [0, 0.2], htTune: [0, 0.2], ohDecay: [0.65, 0.95], chDecay: [0.6, 0.9] }),
      k("bright", "808 bright", "toms and kick at the top of their tuning, the hats open and bright",
        { bdTune: [0.7, 1], bdDecay: [0.3, 0.5], ltTune: [0.8, 1], mtTune: [0.8, 1], htTune: [0.8, 1], chTone: [0.6, 0.85], ohTone: [0.6, 0.85], ohDecay: [0.35, 0.6] }),
    ],
    // Linn positions: tunes geometric over the trimmer spans (the snare's
    // centre, tune 1, is pos 0.48; tomHi 0.635, tomMid 0.49, tomLo 0.352);
    // hatDecay 0.06-0.6 s geometric (centre 0.432 s = pos 0.857); conv is the
    // converter dial's own position (0 LM-1 / DMX, 0.3 the LinnDrum, 1 the
    // 1984 12-bit machines), drawn inside the kit's range
    linn: [
      k("stock", "LinnDrum stock", "the LinnDrum near its chips' own pitch (a dry machine kit)",
        { kickTune: [0.42, 0.58], snareTune: [0.42, 0.54], hatDecay: [0.78, 0.9], tomHiTune: [0.58, 0.68], tomMidTune: [0.44, 0.54], tomLoTune: [0.3, 0.4], conv: [0.25, 0.35] }),
      k("fat", "Linn fat", "kick and snare tuned down, low toms (the pitched-down Minneapolis snare)",
        { kickTune: [0.08, 0.32], snareTune: [0.15, 0.35], tomHiTune: [0.45, 0.58], tomMidTune: [0.3, 0.43], tomLoTune: [0.15, 0.28], hatDecay: [0.82, 0.95], conv: [0.2, 0.35] }),
      k("tight", "Linn tight", "snare and kick tuned up, hats short (a tight dance kit)",
        { kickTune: [0.62, 0.88], snareTune: [0.62, 0.82], hatTune: [0.6, 0.9], hatDecay: [0.4, 0.6], tomHiTune: [0.7, 0.8], tomMidTune: [0.57, 0.67], tomLoTune: [0.44, 0.54], conv: [0.3, 0.5] }),
      k("lm1", "LM-1 crunch", "the dial at the LM-1 end: 8 bit, slow clock, short chips (a crunchy 8-bit kit)",
        { kickTune: [0.35, 0.6], snareTune: [0.35, 0.55], hatDecay: [0.6, 0.8], conv: [0, 0.12] }),
      k("clean", "Linn clean 12-bit", "the dial at the 1984 end: 12 bit, fast clock, long chips (a clean kit)",
        { snareTune: [0.45, 0.6], hatDecay: [0.85, 0.97], conv: [0.75, 1] }),
      k("long", "Linn long tail", "the open hat long, toms spread low and ringing (a long-tail kit)",
        { hatDecay: [0.93, 1], tomHiTune: [0.48, 0.6], tomMidTune: [0.3, 0.42], tomLoTune: [0.12, 0.25], kickTune: [0.3, 0.45], conv: [0.3, 0.6] }),
      k("gated", "Linn gated", "toms tuned high and close, a short hat, the snare a touch up (an 80s gated kit)",
        { snareTune: [0.52, 0.65], kickTune: [0.5, 0.65], tomHiTune: [0.75, 0.88], tomMidTune: [0.66, 0.78], tomLoTune: [0.55, 0.68], hatDecay: [0.5, 0.68], conv: [0.25, 0.45] }),
    ],
    // DMX positions: tunes are the cards' clock trims, x2/3 to x4/3
    // geometric (x1 is pos 0.585; the low tom opens at x0.75, pos 0.17);
    // hatDecay 30-400 ms (centre 120 ms, pos 0.535), tomDecay 60-500 ms
    // (centre 200 ms, pos 0.568). No conv: the DMX sits at its own position 0.
    dmx: [
      k("stock", "DMX stock", "the cards at their own clock (the box as shipped)",
        { kickTune: [0.52, 0.65], snareTune: [0.52, 0.65], hatDecay: [0.48, 0.6], tomDecay: [0.5, 0.62] }),
      k("boom", "DMX boom", "kick, snare and toms trimmed down toward the slow end, toms long (hip-hop)",
        { kickTune: [0.05, 0.2], snareTune: [0.15, 0.3], tomHiTune: [0.2, 0.35], tomMidTune: [0.2, 0.35], tomLoTune: [0, 0.08], tomDecay: [0.85, 1], hatDecay: [0.7, 0.85] }),
      k("tight", "DMX tight", "kick, snare and hat trimmed to the fast end, the toms trimmed low and short (a tight kit with low gated toms)",
        { kickTune: [0.85, 1], snareTune: [0.88, 1], hatTune: [0.75, 0.9], hatDecay: [0.05, 0.2], tomHiTune: [0, 0.06], tomMidTune: [0, 0.06], tomLoTune: [0, 0.08], tomDecay: [0.05, 0.2] }),
      k("dark", "DMX dark", "every card at the slow end of its trimmer (dark, longer chips)",
        { kickTune: [0, 0.08], snareTune: [0, 0.08], hatTune: [0, 0.08], tomHiTune: [0, 0.08], tomMidTune: [0, 0.08], tomLoTune: [0, 0.05], hatDecay: [0.55, 0.7] }),
      k("bright", "DMX bright", "every card at the fast end of its trimmer (bright, short chips)",
        { kickTune: [0.88, 1], snareTune: [0.88, 1], hatTune: [0.9, 1], tomHiTune: [0.9, 1], tomMidTune: [0.9, 1], tomLoTune: [0.5, 0.65], hatDecay: [0.3, 0.45] }),
      k("fills", "DMX fills", "the tom cards trimmed up and spread, kick and snare down (a fill kit)",
        { tomHiTune: [0.9, 1], tomMidTune: [0.75, 0.85], tomLoTune: [0.4, 0.5], tomDecay: [0.92, 1], kickTune: [0.15, 0.3], snareTune: [0.2, 0.35] }),
    ],
    // Simmons positions (SDS-V / SDS-7 ranges, simmons.js): tune x0.8-1.25
    // (1 = pos 0.5), sweep x1.25-3 (2 = pos 0.537), sweepTime 40-400 ms
    // (150 ms = 0.574), decay 80-600 ms (450 ms = 0.858), noise 0-0.6 (0.25 =
    // 0.417), noiseHz 400-8000 (2 kHz = 0.537), click 0-1
    simmons: [
      k("sdsv", "SDS-V", "a big bend over a long decay (the SDS-V tom)",
        { sweep: [0.6, 0.8], sweepTime: [0.5, 0.7], decay: [0.82, 0.95] }),
      k("pew", "Simmons pew", "the deepest bend, fast, with a hard click (the fill's pew)",
        { sweep: [0.88, 1], sweepTime: [0.12, 0.32], decay: [0.6, 0.78], click: [0.65, 0.95] }),
      k("flat", "Simmons flat", "almost no bend, little noise (a tonal tom)",
        { sweep: [0, 0.12], noise: [0, 0.12], decay: [0.75, 0.92] }),
      k("noisy", "Simmons noisy", "the noise skin up and bright, a middling bend",
        { noise: [0.75, 1], noiseHz: [0.62, 0.85], sweep: [0.35, 0.55], decay: [0.55, 0.72] }),
      k("short", "Simmons short", "a short decay, a fast bend and the click up (a gated tom)",
        { decay: [0.15, 0.35], sweepTime: [0.08, 0.28], click: [0.7, 1], sweep: [0.4, 0.6] }),
      k("thunder", "Simmons thunder", "tuned low, long, dark noise (the low end of the kit)",
        { tune: [0, 0.2], sweep: [0.45, 0.65], decay: [0.92, 1], noise: [0.12, 0.3], noiseHz: [0.08, 0.28] }),
    ],
  };
  // MEASURED level trims, dB per strip (analysis/drum-kits.mjs, RESULT.md
  // slice 4 Measurement). Absent here = not yet measured: the lock refuses it.
  // MEASURED 2026-11-06 (analysis/drum-kits.mjs: one bar of the reference
  // groove per strip, K-weighted integrated loudness, the kit's centre against
  // the machine's centre; RESULT.md slice 4 Measurement). dB per strip.
  const TRIMS = {
    "808": {
      "boom": { kick: -1.4, snare: -0.1, hats: -0.2, tomsFills: -0.1, ePerc: 0, percTime: 0, percAccent: 0 },
      "tight": { kick: 2.2, snare: -0.2, hats: 1.5, tomsFills: 0, ePerc: 0, percTime: 0, percAccent: 0 },
      "electro": { kick: -0.3, snare: 0.1, hats: 0.3, tomsFills: 0, ePerc: 0, percTime: 0, percAccent: 0 },
      "soft": { kick: -0.5, snare: -2.0, hats: 0.2, tomsFills: 0, ePerc: 0, percTime: 0, percAccent: 0 },
      "crack": { kick: 1.7, snare: -1.1, hats: 0.3, tomsFills: 0, ePerc: 0, percTime: 0, percAccent: 0 },
      "deep": { kick: -0.2, snare: 0, hats: -0.6, tomsFills: 0.1, ePerc: 0, percTime: 0, percAccent: 0 },
      "bright": { kick: 0.3, snare: 0, hats: 1.0, tomsFills: 0, ePerc: 0, percTime: 0, percAccent: 0 },
    },
    "linn": {
      "stock": { kick: 0, snare: 0, hats: 0, tomsFills: -0.1, ePerc: 0, percTime: 0, percAccent: 0 },
      "fat": { kick: 0.2, snare: -0.6, hats: 0, tomsFills: -0.5, ePerc: 0, percTime: 0, percAccent: 0 },
      "tight": { kick: 0, snare: 0.5, hats: 0.8, tomsFills: 0.6, ePerc: 0, percTime: -0.1, percAccent: -0.1 },
      "lm1": { kick: 0, snare: 0.1, hats: 0.8, tomsFills: 0.1, ePerc: 0.1, percTime: 0.5, percAccent: 0.2 },
      "clean": { kick: 0, snare: -0.1, hats: -0.3, tomsFills: 0, ePerc: 0, percTime: -0.6, percAccent: -0.2 },
      "long": { kick: 0.1, snare: 0, hats: -0.2, tomsFills: -0.2, ePerc: 0, percTime: -0.3, percAccent: -0.1 },
      "gated": { kick: 0, snare: 0.2, hats: 0.6, tomsFills: 0.7, ePerc: 0, percTime: -0.2, percAccent: 0 },
    },
    "dmx": {
      "stock": { kick: 0, snare: 0, hats: 0, tomsFills: 0, ePerc: 0, percTime: 0, percAccent: 0 },
      "boom": { kick: 1.6, snare: -0.2, hats: -0.7, tomsFills: -1.1, ePerc: 0, percTime: 0, percAccent: 0 },
      "tight": { kick: -0.1, snare: 0.1, hats: 2.4, tomsFills: 2.7, ePerc: 0, percTime: 0, percAccent: 0 },
      "dark": { kick: 1.7, snare: -0.4, hats: -1.9, tomsFills: -0.2, ePerc: 0, percTime: 0, percAccent: 0 },
      "bright": { kick: -0.1, snare: 0.1, hats: 2.1, tomsFills: 0.4, ePerc: 0, percTime: 0, percAccent: 0 },
      "fills": { kick: 0.9, snare: -0.5, hats: 0, tomsFills: -0.7, ePerc: 0, percTime: 0, percAccent: 0 },
    },
    "simmons": {
      "sdsv": { tomsFills: -0.4 },
      "pew": { tomsFills: 1.4 },
      "flat": { tomsFills: -0.4 },
      "noisy": { tomsFills: 3.1 },
      "short": { tomsFills: 4.0 },
      "thunder": { tomsFills: -1.6 },
    },
    "mcs": {
      "linn": { kick: 0, snare: 0.3, hats: 0.8, tomsFills: 0.1, ePerc: 0.1, percTime: 0.6, percAccent: 0.3 },
      "simmons": { tomsFills: 0.4 },
    },
  };
  U.DRUM_KIT_TRIMS = TRIMS;

  // THE MCS (Movement Systems' Percussion Computer): one cross-family kit.
  // Kick, snare and hats on the Linn's voices burned at the dial's crunch
  // end (the sources call its sampled voices "LinnDrum style" 8-bit), the toms
  // on the Simmons (its analog voices "Simmons SDS-V style"). Lanes: synthPop
  // only (Thompson Twins, Eurythmics, Kajagoogoo, 1983).
  U.DRUM_KIT_MCS = {
    id: "mcs", name: "MCS", for: "Movement Percussion Computer: LinnDrum-style 8-bit kick, snare and hats over Simmons-style analog toms",
    machines: { kick: "linn", snare: "linn", hats: "linn", tomsFills: "simmons" },
    kits: {
      linn: k("mcs", "MCS 8-bit", "the MCS's sampled voices", { kickTune: [0.4, 0.6], snareTune: [0.4, 0.58], hatDecay: [0.55, 0.75], conv: [0, 0.1] }),
      simmons: k("mcs", "MCS analog", "the MCS's analog toms", { sweep: [0.5, 0.7], sweepTime: [0.45, 0.65], decay: [0.7, 0.88], noise: [0.3, 0.5] }),
    },
  };

  U.DRUM_KIT_BOOKS = BOOKS;
  U.applyDrumKitTrims = function () {
    for (const m in BOOKS) for (const kit of BOOKS[m]) if (TRIMS[m] && TRIMS[m][kit.id]) kit.trim = TRIMS[m][kit.id];
    for (const m in U.DRUM_KIT_MCS.kits) if (TRIMS.mcs && TRIMS.mcs[m]) U.DRUM_KIT_MCS.kits[m].trim = TRIMS.mcs[m];
  };
  U.applyDrumKitTrims();

  // ---- THE SHARE (estimate; RESULT.md slice 4 Design, the table) ----------
  U.DRUM_KIT_SHARE = { synthPop: 0.40, funk: 0.40, synthRnB: 0.30, newWave: 0.25, earlyHipHop: 0.25 };
  U.DRUM_KIT_SHARE_SCALE = 1;   // 0 forces the flag off (the identity run)
  U.DRUM_KIT_MCS_SHARE = { synthPop: 0.15, funk: 0, synthRnB: 0, newWave: 0, earlyHipHop: 0 };
  // per lane, per core strip: machine weights. The aux strips stay on the
  // song's own machine (draw 68): the aux rule, the cowbell's linnOnly mute
  // and the patterns' linnVoice are keyed to it.
  U.DRUM_KIT_STRIP_MACHINES = {
    newWave: { kick: { linn: 4, dmx: 3, "808": 3 }, snare: { linn: 5, dmx: 4, "808": 1 }, hats: { linn: 5, dmx: 5 }, tomsFills: { simmons: 5, linn: 3, dmx: 2 } },
    synthPop: { kick: { linn: 4, "808": 4, dmx: 2 }, snare: { linn: 5, dmx: 3, "808": 2 }, hats: { linn: 5, dmx: 3, "808": 2 }, tomsFills: { simmons: 5, linn: 3, dmx: 1, "808": 1 } },
    synthRnB: { kick: { linn: 4, "808": 4, dmx: 2 }, snare: { linn: 5, dmx: 3, "808": 2 }, hats: { linn: 6, dmx: 2, "808": 2 }, tomsFills: { simmons: 4, linn: 4, "808": 2 } },
    earlyHipHop: { kick: { "808": 7, dmx: 3 }, snare: { dmx: 5, "808": 5 }, hats: { "808": 5, dmx: 5 }, tomsFills: { "808": 5, dmx: 3, simmons: 2 } },
    funk: { kick: { "808": 5, linn: 4, dmx: 1 }, snare: { linn: 5, "808": 4, dmx: 1 }, hats: { linn: 5, "808": 4, dmx: 1 }, tomsFills: { "808": 4, linn: 3, simmons: 3 } },
  };

  // the cumulative weight walk (U.pickWeighted's shape, open)
  const walk = (wts, u) => {
    const ks = Object.keys(wts);
    let tot = 0; for (const x of ks) tot += wts[x];
    let x = u * tot;
    for (const key of ks) { if (x < wts[key]) return key; x -= wts[key]; }
    return ks[ks.length - 1];
  };

  // THE FORK: the flag and the fixed block, every song, whatever the flag.
  U.drawDrumKit = function (hash) {
    const G = U.forkPrng(hash, "drumKit"), u = [];
    for (let i = 0; i < U.DRUM_KIT_UNIFORMS; i++) u.push(G.r());
    return u;
  };

  // the reads -> sheet.drumKit. Reads the lane and draw 68's machine; never
  // writes another sheet field.
  U.resolveDrumKit = function (sheet, u) {
    const lane = sheet.lane;
    const share = (U.DRUM_KIT_SHARE[lane] || 0) * U.DRUM_KIT_SHARE_SCALE;
    if (!(u[0] < share) || !sheet.drumMachine) return { taken: false };
    const mcs = u[1] < (U.DRUM_KIT_MCS_SHARE[lane] || 0);
    const kits = {}, strips = {}, panels = {};
    U.DRUM_KIT_STRIPS.forEach((st, i) => {
      const b = 2 + i * U.DRUM_KIT_STRIP_UNIFORMS;
      const uni = u.slice(b + 2, b + 2 + U.DRUM_KIT_PANEL_UNIFORMS);
      let machine, kit;
      if (U.DRUM_KIT_AUX[st]) machine = sheet.drumMachine;
      else if (mcs && U.DRUM_KIT_MCS.machines[st]) machine = U.DRUM_KIT_MCS.machines[st];
      else machine = walk(U.DRUM_KIT_STRIP_MACHINES[lane][st], u[b]);
      if (!kits[machine]) {
        if (mcs && U.DRUM_KIT_MCS.kits[machine]) kit = U.DRUM_KIT_MCS.kits[machine];
        else { const book = BOOKS[machine]; kit = book[Math.min(book.length - 1, Math.floor(u[b + 1] * book.length))]; }
        kits[machine] = { id: kit.id, name: kit.name, mcs: kit === (U.DRUM_KIT_MCS.kits[machine] || null) };
        panels[machine] = U.drawDrumKitFromBook(machine, kit, uni);
      }
      strips[st] = { machine, kit: kits[machine].id };
    });
    const short = { "808": "808", linn: "Linn", dmx: "DMX", simmons: "Simmons" };
    const order = []; for (const st of U.DRUM_KIT_STRIPS) if (order.indexOf(strips[st].machine) < 0) order.push(strips[st].machine);
    const names = mcs ? "MCS" : order.map((m) => kits[m].name).join(" + ");
    const label = "kit: " + names + " · " + ["kick", "snare", "hats", "tomsFills"].map((st) => (st === "tomsFills" ? "toms" : st) + " " + short[strips[st].machine]).join(" / ");
    return { taken: true, mcs, kits, strips, panels, label };
  };

  // the trim (dB) a strip plays at on a taken kit: its machine's song trim
  // plus the kit's measured trim. `t`: { LINN_TRIM_DB, TRIM_LINN_PERC_DB,
  // TRIM_808_PERC_DB } (session.js's tables, read, never changed). The 808's
  // core strips have no song trim (null: the desk's own value stands).
  U.drumKitStripTrimDb = function (machine, kitRec, st, t) {
    const kt = (kitRec.trim && kitRec.trim[st]) || 0;
    if (machine === "808") return { base: t.TRIM_808_PERC_DB[st] !== undefined ? t.TRIM_808_PERC_DB[st] : null, kit: kt };
    return { base: (t.LINN_TRIM_DB[st] || 0) + (t.TRIM_LINN_PERC_DB[st] || 0), kit: kt };
  };
  U.drumKitRecord = function (machine, id, mcs) {
    if (mcs) return U.DRUM_KIT_MCS.kits[machine];
    return BOOKS[machine].find((x) => x.id === id);
  };

  // THE MIXED-KIT LOCK: a taken song's kit, strip by strip. Each strip's
  // machine may play that strip (the Simmons only the toms), and the voices of
  // the strip's panel pass the machine's own lock (U.drumLockCheck: a DMX
  // strip burned anywhere but its position 0, a Simmons strip carrying a
  // converter, a Linn strip off the curve at its drawn conv, are violations).
  // `voicesOf(machine, panel)`: the build (default U.buildDrumVoices; the
  // probes pass a tampered one). Returns { strips, voices, violations }.
  U.drumKitLockCheck = function (dk, voicesOf) {
    const out = [], built = new Map(), vo = voicesOf || ((m, p) => U.buildDrumVoices(m, p));
    let n = 0;
    if (!dk || !dk.taken) return { strips: 0, voices: 0, violations: out };
    for (const st of U.DRUM_KIT_STRIPS) {
      const s = dk.strips[st]; if (!s) { out.push(st + ": no machine"); continue; }
      const m = s.machine, panel = dk.panels[m];
      if ((U.DRUM_KIT_MACHINE_STRIPS[m] || []).indexOf(st) < 0) out.push(st + ": the " + m + " does not play this strip");
      if (!panel) { out.push(st + ": no panel for the " + m); continue; }
      if (!built.has(panel)) {
        const v = vo(m, panel); built.set(panel, v); n += Object.keys(v).length;
        for (const x of U.drumLockCheck(m, panel, v)) out.push(st + " (" + m + "): " + x);
      }
    }
    return { strips: U.DRUM_KIT_STRIPS.length, voices: n, violations: out };
  };
  // the book walk: every kit at its centre and at both ends of every key's
  // range (one key at an end, the rest at the kit's centre), built and run
  // through the machine's lock. Returns { panels, voices, violations }.
  U.drumKitLockBook = function () {
    const out = [], rep = { panels: 0, voices: 0, violations: out, byMachine: {} };
    const walk = (m, kit, tag) => {
      const r = (rep.byMachine[m] = rep.byMachine[m] || { kits: 0, panels: 0, voices: 0 });
      r.kits++;
      const ats = [["centre", null]];
      for (const key in kit.ranges) for (const e of [0, 1]) ats.push([key + "@" + e, { [key]: e }]);
      for (const [at, pos] of ats) {
        const panel = U.drumKitPanel(m, kit, pos), v = U.buildDrumVoices(m, panel);
        r.panels++; r.voices += Object.keys(v).length; rep.panels++; rep.voices += Object.keys(v).length;
        for (const x of U.drumLockCheck(m, panel, v)) out.push(tag + " " + at + ": " + x);
      }
    };
    for (const m in BOOKS) for (const kit of BOOKS[m]) walk(m, kit, m + " " + kit.id);
    for (const m in U.DRUM_KIT_MCS.kits) walk(m, U.DRUM_KIT_MCS.kits[m], "mcs " + m);
    for (const x of U.drumKitBookCheck()) out.push("book: " + x);
    return rep;
  };

  // THE BOOK LOCK: the records themselves. Returns violations.
  U.drumKitBookCheck = function (books, mcsKit) {
    const out = [], B = books || BOOKS, M = mcsKit || U.DRUM_KIT_MCS;
    const one = (m, kit, where) => {
      const keys = U.drumKitKeys(m);
      for (const key in kit.ranges) {
        const r = kit.ranges[key];
        if (key === "conv" && m !== "linn") out.push(where + ": a conv range on the " + m + " (the dial is the Linn's; the " + m + " is fixed)");
        else if (keys.indexOf(key) < 0) out.push(where + ": key " + key + " is not on the " + m + "'s panel");
        if (!Array.isArray(r) || r.length !== 2 || !(r[0] >= 0 && r[1] <= 1 && r[0] <= r[1])) out.push(where + ": range " + key + " " + JSON.stringify(r) + " is not inside [0, 1]");
      }
      const need = m === "simmons" ? ["tomsFills"] : U.DRUM_KIT_STRIPS;
      for (const st of need) if (!kit.trim || typeof kit.trim[st] !== "number") out.push(where + ": no trim for " + st);
    };
    for (const m in B) {
      if (!FROM_POS[m]) { out.push("book " + m + ": no such machine"); continue; }
      for (const kit of B[m]) one(m, kit, m + " " + kit.id);
    }
    for (const st in M.machines) { try { U.drumFamilyOf(M.machines[st]); } catch (e) { out.push("mcs " + st + ": " + e.message); } }
    for (const m in M.kits) one(m, M.kits[m], "mcs " + m);
    return out;
  };
})(typeof window !== "undefined" ? window : globalThis);

/* ===== src/instruments/drums.js @ 128350b, verbatim from jeffdavis-studio/unison-engine ===== */
// drums.js — the drum machine: 808/LM-1-flavor voices, synthesized at runtime
// into short AudioBuffers, played back as one-shots.
//
// WHY BUFFERS AND NOT OSCILLATOR GRAPHS. A 40-bar song asks for ~1,500 drum
// hits. Building each hit as an oscillator + filter + envelope graph is ~5
// AudioNodes per hit and puts every one of them through the fan-in ≤2 chain
// mixer, which is both slow to render and enormous in memory. Synthesizing each
// voice ONCE into a Float32Array and triggering it as an AudioBufferSourceNode
// is 2 nodes per hit and sounds the same — a drum machine playing back its own
// voices, which is literally what the 1982 desk in front of us is.
//
// This is still synthesis, not sampling: every buffer below is computed from
// math at load time, nothing is a recording, and no audio ships with the piece.
// The project's "no samples ever" rule is intact.
//
// DETERMINISM. Buffers are built from a FIXED seed (DRUM_SEED), never from the
// song's PRNG stream, so voice construction consumes no draws and can't shift
// the canonical draw order. Note the honest caveat: this code leans on Math.sin
// /Math.exp, whose last-bit results are engine-defined — the same class of
// exposure the engine already carries through Web Audio's own oscillators and
// filters. The verified contract is bit-identical renders across pages and
// loads in one browser; cross-browser is an open item (see README).
(function (g) {
  "use strict";
  const U = (g.U = g.U || {});

  const DRUM_SEED = "d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0";
  const SR = 44100; // buffers are built at this rate and resampled if ctx differs

  // ---- small DSP helpers (pure JS, operate on Float32Array in place) ----

  function onePoleHP(x, hz, rate) {
    const a = Math.exp((-2 * Math.PI * hz) / rate);
    let yPrev = 0, xPrev = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const y = a * (yPrev + xi - xPrev);
      x[i] = y; yPrev = y; xPrev = xi;
    }
    return x;
  }

  function onePoleLP(x, hz, rate) {
    const a = 1 - Math.exp((-2 * Math.PI * hz) / rate);
    let y = 0;
    for (let i = 0; i < x.length; i++) { y += a * (x[i] - y); x[i] = y; }
    return x;
  }

  // 2-pole resonant bandpass (transposed direct form), used for clap/cowbell body
  function bandpass(x, hz, q, rate) {
    const w = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const cw = Math.cos(w);
    const b0 = alpha, b1 = 0, b2 = -alpha;
    const a0 = 1 + alpha, a1 = -2 * cw, a2 = 1 - alpha;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = xi; y2 = y1; y1 = y;
      x[i] = y;
    }
    return x;
  }

  function normalize(x, target) {
    let peak = 0;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; }
    if (peak < 1e-9) return x;
    const k = target / peak;
    for (let i = 0; i < x.length; i++) x[i] *= k;
    return x;
  }

  // short fade-out on the last 2ms so a truncated buffer can't click
  function deClick(x, rate) {
    const n = Math.min(x.length, Math.round(0.002 * rate));
    for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
    return x;
  }

  const alloc = (sec) => new Float32Array(Math.max(1, Math.round(sec * SR)));

  // ---- the voices ----

  // 808-lineage kick: sine with a fast downward pitch sweep, long body.
  // `punch` shortens the decay and raises the start pitch toward an LM-1 feel.
  function kick(decay, startHz, endHz, clickAmt, rnd) {
    const x = alloc(decay + 0.05);
    let phase = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const f = endHz + (startHz - endHz) * Math.exp(-t / 0.024);
      phase += (2 * Math.PI * f) / SR;
      const env = Math.exp(-t / (decay / 4.2));
      x[i] = Math.sin(phase) * env;
    }
    if (clickAmt > 0) {
      const cn = Math.round(0.004 * SR);
      const click = new Float32Array(cn);
      for (let i = 0; i < cn; i++) click[i] = (rnd() * 2 - 1) * Math.exp(-i / (0.0006 * SR));
      onePoleHP(click, 900, SR);
      for (let i = 0; i < cn; i++) x[i] += click[i] * clickAmt;
    }
    return deClick(normalize(x, 0.98), SR);
  }

  // Snare: two detuned body tones + a noise layer, mixed.
  function snare(decay, toneHz, noiseAmt, rnd) {
    const x = alloc(decay + 0.05);
    const noise = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) noise[i] = rnd() * 2 - 1;
    onePoleHP(noise, 1400, SR);
    let p1 = 0, p2 = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p1 += (2 * Math.PI * toneHz) / SR;
      p2 += (2 * Math.PI * toneHz * 1.78) / SR;
      const tone = (Math.sin(p1) + 0.7 * Math.sin(p2)) * Math.exp(-t / (decay / 6));
      const nz = noise[i] * Math.exp(-t / (decay / 3.4));
      x[i] = tone * (1 - noiseAmt) + nz * noiseAmt;
    }
    return deClick(normalize(x, 0.95), SR);
  }

  // Machine clap: three tight noise bursts, then a bandpassed tail.
  function clap(rnd) {
    const x = alloc(0.22);
    const gaps = [0, 0.009, 0.018];
    for (const gTime of gaps) {
      const off = Math.round(gTime * SR);
      const bn = Math.round(0.008 * SR);
      for (let i = 0; i < bn && off + i < x.length; i++) {
        x[off + i] += (rnd() * 2 - 1) * Math.exp(-i / (0.0016 * SR));
      }
    }
    const tOff = Math.round(0.026 * SR);
    for (let i = 0; tOff + i < x.length; i++) {
      x[tOff + i] += (rnd() * 2 - 1) * Math.exp(-i / (0.028 * SR)) * 0.8;
    }
    bandpass(x, 1150, 1.1, SR);
    onePoleHP(x, 600, SR);
    return deClick(normalize(x, 0.9), SR);
  }

  // 808-lineage hat: six inharmonic squares through a highpass, enveloped.
  const HAT_PARTIALS = [263, 400, 421, 474, 587, 845];
  function hat(decay) {
    const x = alloc(decay + 0.03);
    const ph = HAT_PARTIALS.map(() => 0);
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      let s = 0;
      for (let k = 0; k < HAT_PARTIALS.length; k++) {
        ph[k] += (2 * Math.PI * HAT_PARTIALS[k]) / SR;
        s += Math.sin(ph[k]) >= 0 ? 1 : -1; // square
      }
      x[i] = (s / HAT_PARTIALS.length) * Math.exp(-t / (decay / 4));
    }
    onePoleHP(x, 6200, SR);
    onePoleHP(x, 6200, SR);
    return deClick(normalize(x, 0.62), SR);
  }

  // Tuned tom / conga: sine with a modest pitch drop.
  function tom(hz, decay) {
    const x = alloc(decay + 0.05);
    let phase = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      const f = hz * (1 + 0.28 * Math.exp(-t / 0.05));
      phase += (2 * Math.PI * f) / SR;
      x[i] = Math.sin(phase) * Math.exp(-t / (decay / 4));
    }
    return deClick(normalize(x, 0.9), SR);
  }

  // Rimshot/side-stick — the quiet backbeat alternative.
  function rim(rnd) {
    const x = alloc(0.09);
    let phase = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      phase += (2 * Math.PI * 1700) / SR;
      x[i] = (Math.sin(phase) * 0.6 + (rnd() * 2 - 1) * 0.4) * Math.exp(-t / 0.011);
    }
    bandpass(x, 1900, 1.4, SR);
    return deClick(normalize(x, 0.8), SR);
  }

  // ---- kit assembly ----

  // Two kit flavors. `machine` = 808 lineage (long sub kick, synthetic snare) for
  // the hip-hop / funk end; `studio` = LM-1 lineage (short punchy kick, fatter
  // snare) for the new wave / synth pop / R&B end. Same voice set, different tuning.
  function buildBuffers(flavor) {
    const R = U.makePrng(DRUM_SEED);
    const rnd = R.r;
    const machine = flavor === "machine";
    return {
      kick: machine ? kick(0.95, 118, 44, 0.10, rnd) : kick(0.34, 155, 52, 0.30, rnd),
      snare: machine ? snare(0.20, 190, 0.62, rnd) : snare(0.26, 205, 0.72, rnd),
      clap: clap(rnd),
      rim: rim(rnd),
      hatClosed: hat(machine ? 0.055 : 0.070),
      hatOpen: hat(machine ? 0.36 : 0.30),
      tomHi: tom(220, 0.34),
      tomMid: tom(165, 0.38),
      tomLo: tom(110, 0.44),
      congaHi: tom(310, 0.20),
      congaLo: tom(205, 0.24),
    };
  }

  function toAudioBuffer(ctx, data) {
    // Buffers are authored at 44.1k. If the context runs at another rate we
    // resample linearly here rather than letting playbackRate do it, so the
    // sound is identical to the authored voice.
    if (ctx.sampleRate === SR) {
      const b = ctx.createBuffer(1, data.length, SR);
      b.getChannelData(0).set(data);
      return b;
    }
    const ratio = ctx.sampleRate / SR;
    const n = Math.max(1, Math.round(data.length * ratio));
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const out = b.getChannelData(0);
    for (let i = 0; i < n; i++) {
      const s = i / ratio;
      const i0 = Math.floor(s), frac = s - i0;
      const a = data[i0] || 0, bb = data[i0 + 1] || 0;
      out[i] = a + (bb - a) * frac;
    }
    return b;
  }

  // strips: { kick, snare, hats, tomsFills, ePerc, percTime, percAccent } desk strips.
  // Each strip gets one voice bus; hits chain-mix into it (fan-in ≤2 preserved).
  //
  // `panel` (optional, 2026-08-10) is a drawn 808 front panel. When present the
  // machine's own voices come from instruments/tr808.js instead of the constants
  // above, and the kit gains the machine's two scheduling behaviours: ACCENT and
  // the hat CHOKE group. No panel = the generic kit exactly as it was, which is
  // what the `studio` / Linn-lineage flavour still uses and what the A/B
  // listening renders compare against.
  //
  // ALL NINE SINCE 2026-08-18. It was the four core voices only, which left a
  // machine-flavour song playing tr808's kick and snare over drums.js's generic
  // clap, rim and toms — half a TR-808 and half something else, and the exact
  // gap the 08-10 note named ("clap/rim/cowbell/congas/toms are still generic").
  // tr808.js now carries five more voices synthesised from the real circuits, so
  // the machine flavour takes them. THE CONGAS STAY GENERIC: the machine has
  // that circuit and we have not written it, and a named gap beats a silent
  // one. The generic COWBELL (the 808's) was removed 2026-10-27 (Jeff: "Remove
  // cowbell."); only the Linn has a cowbell now.
  const PANEL_VOICES = ["kick", "snare", "hatClosed", "hatOpen",
    "clap", "rim", "tomLo", "tomMid", "tomHi"];
  //
  // A LINN PANEL (2026-09-29, instruments/linn.js; `panel.machine === "linn"`)
  // swaps in the studio machine instead: every voice the generic kit has, plus
  // clave, tamb and cabasa, from the Linn's own data path, and the same hat
  // choke (its closed and open hats are one sample through one VCA). No
  // accent: the kit's per-step dynamics are not modelled, so an accented step
  // plays at the level the generic kit always gave it.
  //
  // THE DRUM ENGINE (2026-11-02, instruments/drumengine.js): which machine a
  // panel is, which family it belongs to, its builder and its accent model
  // are the engine's (U.buildDrumVoices, U.drumAccent, U.DRUM_FAMILIES); this
  // player keeps the generic buffers as the fallback, the buses, the mix and
  // the choke. A family's `replaces` says which generic buffers its voices
  // take over: the analog family PANEL_VOICES, the sampled family all of its
  // own. A panel without the engine loaded is an error, never a quiet
  // generic kit.
  // THE TOMS ACROSS THE FIELD (effects slice 1, 2026-11-17): on a strip the
  // desk gave per-voice positions (desk.applyPan, strips.tomsFills.voicePan),
  // each hit of a placed voice goes through its own equal-power pan
  // (StereoPanner, mono in, with √2 on the hit so a centred hit sums as
  // before: U.panGains' law), so a fill walks across. Any other hit is
  // returned as it was.
  function hitPanner(ctx, strips) {
    return function (stripId, voice, g) {
      const vp = strips[stripId] && strips[stripId].voicePan;
      if (!vp || typeof vp[voice] !== "number") return g;
      const p = ctx.createStereoPanner(); p.pan.value = vp[voice];
      g.gain.value *= Math.SQRT2;
      g.connect(p);
      return p;
    };
  }

  U.createDrumKit = function (ctx, strips, flavor, panel) {
    const panHit = hitPanner(ctx, strips);
    const raw = buildBuffers(flavor);
    if (panel && !U.buildDrumVoices) throw new Error("drums.js: a machine panel needs instruments/drumengine.js loaded");
    const machine = panel ? U.drumMachineOf(panel) : null;
    if (panel) {
      const v = U.buildDrumVoices(machine, panel);
      if (U.drumFamilyOf(machine).replaces === "all") { for (const k in v) raw[k] = v[k]; }
      else for (const k of PANEL_VOICES) if (v[k]) raw[k] = v[k];
    }
    const acc = panel ? U.drumAccent(machine, panel) : { hit: 1, rest: 1 };
    const bufs = {};
    for (const k in raw) bufs[k] = toAudioBuffer(ctx, raw[k]);

    const buses = {};
    for (const id in strips) {
      const bus = ctx.createGain();
      strips[id].input.add(bus);
      buses[id] = { node: bus, mix: U.chainMixer(ctx, bus) };
    }

    // See the matching note in juno.js: references to every created node are
    // held so Chrome never disposes a finished source mid-render. GC timing is
    // the one thing in this engine that isn't a function of the token hash.
    const held = [];

    // Hat choke, per strip. On the machine the closed and open hat share one
    // VCA, so any hat cuts a ringing open hat dead. Implemented as a 4ms ramp
    // to zero on the open hat's own gain node at the moment the next hat is
    // scheduled — the whole song is scheduled up front in bar order, so this
    // is a function of the schedule and never of wall clock. A hard stop()
    // would click; the ramp is the VCA closing.
    const openHat = {};   // stripId -> { g, gain, end }

    function fire(stripId, bufName, t, gain, accent) {
      const bus = buses[stripId];
      if (!bus) return;
      const src = ctx.createBufferSource();
      src.buffer = bufs[bufName];
      const g = ctx.createGain();
      const level = gain * (accent ? acc.hit : acc.rest);
      g.gain.value = level;
      if (panel && (bufName === "hatClosed" || bufName === "hatOpen")) {
        const pending = openHat[stripId];
        if (pending && t > pending.t && t < pending.end) {
          pending.g.gain.setValueAtTime(pending.gain, t);
          pending.g.gain.linearRampToValueAtTime(0, t + 0.004);
          openHat[stripId] = null;
        }
        if (bufName === "hatOpen") {
          openHat[stripId] = { g, gain: level, t, end: t + bufs.hatOpen.duration };
        }
      }
      src.connect(g);
      const out = panHit(stripId, bufName, g);
      bus.mix.add(out, t, t + src.buffer.duration);   // its window: the hit to the buffer's end (mix.js, the JIT chain)
      src.start(t);
      held.push(src, g, out);
    }

    return { fire, buffers: bufs, held, panel: panel || null };
  };

  // THE KIT ACROSS FAMILIES (2026-11-06, the drum engine slice 4,
  // instruments/drumkits.js): a taken song's kit, strip by strip. `panels`:
  // strip id -> the panel of the machine that strip drew (strips on one
  // machine share one panel object). Per strip the machine's voices
  // (U.buildDrumVoices) merged over the generic buffers by its family's rule,
  // the strip's accent by its machine (U.drumAccent), the hat choke within the
  // strip as createDrumKit's. createDrumKit itself is not touched: an untaken
  // song never comes here.
  U.createMixedDrumKit = function (ctx, strips, flavor, panels) {
    const panHit = hitPanner(ctx, strips);
    const byPanel = new Map(), bufsOf = {}, accOf = {};
    for (const id in strips) {
      const panel = panels[id];
      if (!panel) throw new Error("drums.js: a mixed kit needs a panel on every strip (" + id + ")");
      if (!byPanel.has(panel)) {
        const machine = U.drumMachineOf(panel), raw = buildBuffers(flavor), v = U.buildDrumVoices(machine, panel);
        if (U.drumFamilyOf(machine).replaces === "all") { for (const k in v) raw[k] = v[k]; }
        else for (const k of PANEL_VOICES) if (v[k]) raw[k] = v[k];
        const bufs = {};
        for (const k in raw) bufs[k] = toAudioBuffer(ctx, raw[k]);
        byPanel.set(panel, { bufs, acc: U.drumAccent(machine, panel) });
      }
      bufsOf[id] = byPanel.get(panel).bufs; accOf[id] = byPanel.get(panel).acc;
    }
    const buses = {};
    for (const id in strips) {
      const bus = ctx.createGain();
      strips[id].input.add(bus);
      buses[id] = { node: bus, mix: U.chainMixer(ctx, bus) };
    }
    const held = [], openHat = {};
    function fire(stripId, bufName, t, gain, accent) {
      const bus = buses[stripId];
      if (!bus) return;
      const bufs = bufsOf[stripId], acc = accOf[stripId];
      if (!bufs[bufName]) return;   // a voice the strip's machine does not have is silent, never another machine's
      const src = ctx.createBufferSource();
      src.buffer = bufs[bufName];
      const g = ctx.createGain();
      const level = gain * (accent ? acc.hit : acc.rest);
      g.gain.value = level;
      if (bufName === "hatClosed" || bufName === "hatOpen") {
        const pending = openHat[stripId];
        if (pending && t > pending.t && t < pending.end) {
          pending.g.gain.setValueAtTime(pending.gain, t);
          pending.g.gain.linearRampToValueAtTime(0, t + 0.004);
          openHat[stripId] = null;
        }
        if (bufName === "hatOpen") openHat[stripId] = { g, gain: level, t, end: t + bufs.hatOpen.duration };
      }
      src.connect(g);
      const out = panHit(stripId, bufName, g);
      bus.mix.add(out, t, t + src.buffer.duration);
      src.start(t);
      held.push(src, g, out);
    }
    return { fire, buffers: bufsOf, held, panels, mixed: true };
  };
})(typeof window !== "undefined" ? window : globalThis);


/* ===== drum pad worker (morgan files/unison/drum-pad-2026-12-01/scripts/build-drum-pad.mjs) ===== */
function __dpKit(U, k) {
  var fake = { sampleRate: 44100, createBuffer: function (c, n, sr) { var d = new Float32Array(n); return { duration: n / sr, getChannelData: function () { return d; } }; } };
  var C = []; for (var i = 0; i < 21; i++) C.push(0.5);
  var rec = k.src === "book" ? U.DRUM_KIT_BOOKS[k.m][k.i] : k.src === "mcs" ? U.DRUM_KIT_MCS.kits[k.m] : null;
  var panel = rec ? U.drawDrumKitFromBook(k.m, rec, C) : null;
  var own = panel ? Object.keys(U.buildDrumVoices(k.m, panel)) : null;
  var kit = U.createDrumKit(fake, {}, k.flavor || "studio", panel), out = {};
  for (var v in kit.buffers) out[v] = { data: kit.buffers[v].getChannelData(), own: !own || own.indexOf(v) > -1 };
  return out;
}
(function () {
  if (typeof importScripts !== "function") return;   // only inside the worker
  var queue = [], rate = 44100, busy = false, done = {};
  function resample(data) {   // drums.js toAudioBuffer's rule: linear, so the sound is the authored voice
    if (rate === 44100) return data;
    var ratio = rate / 44100, n = Math.max(1, Math.round(data.length * ratio)), out = new Float32Array(n);
    for (var i = 0; i < n; i++) { var s = i / ratio, i0 = Math.floor(s), f = s - i0, a = data[i0] || 0, b = data[i0 + 1] || 0; out[i] = a + (b - a) * f; }
    return out;
  }
  function step() {
    busy = false;
    var job = queue.shift(); if (!job) return;
    if (done[job.k.id]) { busy = true; setTimeout(step, 0); return; }
    var t0 = Date.now(), msg = { id: job.k.id, voices: {}, sums: {} }, xfer = [];
    try {
      var v = __dpKit(self.U, job.k);
      job.want.forEach(function (name) {
        var d = v[name].data, s = 0; for (var i = 0; i < d.length; i++) s += Math.abs(d[i]);
        var r = resample(d); if (r === d) r = new Float32Array(d);
        msg.voices[name] = r; msg.sums[name] = +s.toFixed(3); xfer.push(r.buffer);
      });
    } catch (e) { msg.error = String(e && e.message || e); }
    msg.ms = Date.now() - t0; done[job.k.id] = 1;
    self.postMessage(msg, xfer);
    busy = true; setTimeout(step, 0);
  }
  self.onmessage = function (e) {
    var m = e.data;
    if (m.rate) rate = m.rate;
    if (m.jobs) queue = queue.concat(m.jobs);
    if (m.first) { var front = queue.filter(function (j) { return j.k.id === m.first; }); queue = front.concat(queue.filter(function (j) { return j.k.id !== m.first; })); }
    if (!busy) { busy = true; setTimeout(step, 0); }
  };
})();
