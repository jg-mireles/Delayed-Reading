/* ==========================================================================
   MODULE 6: js/generator.js
   Zero-dependency, modular procedural generator for cello sight-reading.
   Outputs the exact same `measures` format as parseMusicXMLScore() so it
   plugs directly into clock.js, audio.js, and notation.js.

   Easy to extend later:
   - Add keys in KEY_SCALES
   - Add chord progressions in PROGRESSIONS
   - Add rhythmic cells in RHYTHM_TEMPLATES
   - Add melodic shapes in PATTERN_REGISTRY
   ========================================================================== */

export const KEY_SCALES = {
  C:  ["C", "D", "E", "F", "G", "A", "B"],
  G:  ["G", "A", "B", "C", "D", "E", "F#"],
  D:  ["D", "E", "F#", "G", "A", "B", "C#"],
  A:  ["A", "B", "C#", "D", "E", "F#", "G#"],
  F:  ["F", "G", "A", "Bb", "C", "D", "E"],
  Bb: ["Bb", "C", "D", "Eb", "F", "G", "A"],
  Eb: ["Eb", "F", "G", "Ab", "Bb", "C", "D"]
};

const NOTE_TO_SEMITONE = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4,
  F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9,
  "A#": 10, Bb: 10, B: 11
};

// Diatonic triad degrees (0-indexed scale degrees) for tonal anchoring
const PROGRESSIONS = [
  [0, 3, 4, 0], // I - IV - V - I
  [0, 5, 1, 4, 0], // I - vi - ii - V - I
  [0, 4, 5, 3, 0], // I - V - vi - IV - I
  [0, 1, 4, 0], // I - ii - V - I
  [0, 3, 1, 4]  // I - IV - ii - V
];

/**
 * Rhythm cell definitions.
 * `requires` ensures syncopations only appear when the user's selected
 * rhythm checkboxes support them.
 */
const RHYTHM_TEMPLATES = [
  { id: "h",      cost: 2, requires: ["h"],      events: [{ vex: "h", dur: 2 }, ] },
  { id: "q",      cost: 1, requires: ["q"],      events: [{ vex: "q", dur: 1 }] },
  { id: "8_pair", cost: 1, requires: ["8"],      events: [{ vex: "8", dur: 0.5 }, { vex: "8", dur: 0.5 }] },
  { id: "qd8",    cost: 2, requires: ["qd8"],    events: [{ vex: "qd", dur: 1.5 }, { vex: "8", dur: 0.5 }] },
  { id: "qr",     cost: 1, requires: ["qr"],     events: [{ vex: "qr", dur: 1, rest: true }] },

  // Syncopations (automatically unlocked when matching base rhythms + syncopation are checked)
  { id: "sync_8q8", cost: 2, requires: ["sync", "8"],     events: [{ vex: "8", dur: 0.5 }, { vex: "q", dur: 1 }, { vex: "8", dur: 0.5 }] },
  { id: "sync_qhq", cost: 4, requires: ["sync", "q", "h"], events: [{ vex: "q", dur: 1 }, { vex: "h", dur: 2 }, { vex: "q", dur: 1 }] }
];

/**
 * Melodic pattern registry.
 * Each function takes `(anchorIdx, count, poolLength)` and returns an array
 * of scale-pool indices representing a classical idiomatic shape.
 * To add a new pattern later, just add another key here.
 */
const PATTERN_REGISTRY = {
  // Straight ascending or descending scale run
  scale(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    return Array.from({ length: count }, (_, i) => anchor + i * dir);
  },

  // Upper or lower neighbor figure (e.g., 1-2-1-7-1...)
  neighbor(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const offsets = [0, dir, 0, -dir];
    return Array.from({ length: count }, (_, i) => anchor + offsets[i % offsets.length]);
  },

  // Broken thirds (e.g., 1-3-2-4-3-5...)
  thirds(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const seq = [];
    for (let i = 0; i < count; i++) {
      const step = Math.floor(i / 2);
      seq.push(anchor + dir * (step + (i % 2 === 1 ? 2 : 0)));
    }
    return seq;
  },

  // Leap up a 4th/5th/6th, then step back down (or inverted)
  leap_step(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const leap = [3, 4, 5][Math.floor(Math.random() * 3)]; // 4th, 5th, or 6th in scale steps
    const seq = [anchor];
    for (let i = 1; i < count; i++) {
      seq.push(anchor + dir * (leap - (i - 1)));
    }
    return seq;
  },

  // Root-position triad arpeggio outline (1-3-5-3 or 1-3-5-8)
  arpeggio(anchor, count) {
    const shapes = [
      [0, 2, 4, 2],
      [0, 2, 4, 7, 4, 2],
      [0, 4, 2, 4]
    ];
    const shape = shapes[Math.floor(Math.random() * shapes.length)];
    return Array.from({ length: count }, (_, i) => anchor + shape[i % shape.length]);
  },

  // Pedal / bariolage style (anchor note alternating with moving line)
  pedal(anchor, count) {
    const moves = [2, 3, 4, 5, 4, 3];
    const seq = [];
    for (let i = 0; i < count; i++) {
      seq.push(i % 2 === 0 ? anchor : anchor + moves[Math.floor(i / 2) % moves.length]);
    }
    return seq;
  }
};

function pitchToMidi(pitchStr) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(pitchStr);
  if (!m) return 48;
  return (parseInt(m[2], 10) + 1) * 12 + NOTE_TO_SEMITONE[m[1]];
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function buildScalePool(key, lowPitch, highPitch) {
  const scale = KEY_SCALES[key] || KEY_SCALES.C;
  const lowMidi = pitchToMidi(lowPitch);
  const highMidi = pitchToMidi(highPitch);
  const pool = [];

  for (let oct = 1; oct <= 5; oct++) {
    scale.forEach((noteName, degree) => {
      const midi = (oct + 1) * 12 + NOTE_TO_SEMITONE[noteName];
      if (midi >= lowMidi && midi <= highMidi) {
        const step = noteName[0];
        const acc = noteName.length > 1 ? noteName[1] : null;
        pool.push({
          pitch: `${noteName}${oct}`,
          vexKey: `${step.toLowerCase()}${acc || ""}/${oct}`,
          accidental: acc,
          degree, // 0..6
          midi
        });
      }
    });
  }
  return pool.length ? pool : [{ pitch: "C3", vexKey: "c/3", accidental: null, degree: 0, midi: 48 }];
}

function findChordAnchorIndex(pool, targetDegree, fallbackIdx) {
  const matches = pool
    .map((note, idx) => ({ note, idx }))
    .filter(item => item.note.degree === targetDegree);
  if (matches.length === 0) return fallbackIdx;

  // Prefer the match closest to the middle/previous register
  matches.sort((a, b) => Math.abs(a.idx - fallbackIdx) - Math.abs(b.idx - fallbackIdx));
  return matches[0].idx;
}

function getActiveRhythmTemplates(allowedRhythms) {
  const allowedSet = new Set(allowedRhythms);
  const active = RHYTHM_TEMPLATES.filter(t => t.requires.every(r => allowedSet.has(r)));
  return active.length > 0 ? active : [RHYTHM_TEMPLATES.find(t => t.id === "q")];
}

function buildBarRhythm(beatsPerBar, templates) {
  const events = [];
  let offset = 0;

  while (offset < beatsPerBar - 0.01) {
    const remaining = beatsPerBar - offset;
    const fitting = templates.filter(t => t.cost <= remaining + 0.01);
    const chosen = fitting[Math.floor(Math.random() * fitting.length)] || templates[0];

    for (const ev of chosen.events) {
      if (offset + ev.dur > beatsPerBar + 0.01) break;
      events.push({ ...ev, beatOffset: offset });
      offset += ev.dur;
    }
  }
  return events;
}

/**
 * Generates the optional 2-bar fixed warm-up reference strip:
 * - Bar 1: One-octave ascending scale in the selected key
 * - Bar 2: Tonic triad arpeggio (1-3-5-8-5-3-1)
 */
export function generateKeyWarmupMeasures({ key = "C", clef = "bass", lowPitch = "C2", highPitch = "G3" } = {}) {
  const pool = buildScalePool(key, lowPitch, highPitch);
  const tonicIdx = findChordAnchorIndex(pool, 0, 0);

  const scaleIndices = Array.from({ length: 8 }, (_, i) => clamp(tonicIdx + i, 0, pool.length - 1));
  const arpOffsets = [0, 2, 4, 7, 4, 2, 0];
  const arpIndices = arpOffsets.map(off => clamp(tonicIdx + off, 0, pool.length - 1));

  const toMeasure = (indices, label, isArp) => {
    const visualNotes = [];
    const audioNotes = [];
    let offset = 0;

    indices.forEach((poolIdx, i) => {
      const note = pool[poolIdx];
      const dur = isArp && i === indices.length - 1 ? 1 : 0.5;
      const vex = isArp && i === indices.length - 1 ? "q" : "8";

      audioNotes.push({ pitch: note.pitch, beatOffset: offset, durationBeats: dur, isCello: false });
      visualNotes.push({ vexKey: note.vexKey, vexDuration: vex, accidental: null, isChord: false, isRest: false });
      offset += dur;
    });

    return {
      index: 0,
      numberLabel: label,
      isImplicit: false,
      meter: { beats: 4, beatType: 4 },
      actualQuarterBeats: 4,
      keySignature: key,
      clef,
      audioNotes,
      visualNotes
    };
  };

  return [
    toMeasure(scaleIndices, "Scale", false),
    toMeasure(arpIndices, "Arpeggio", true)
  ];
}

/**
 * Generates an array of sight-reading measures using a harmonic progression
 * and the selected classical pattern families.
 */
export function generateSightReadingScore(opts = {}) {
  const {
    key = "C",
    clef = "bass",
    lowPitch = "C2",
    highPitch = "G3",
    bars = 16,
    beatsPerBar = 4,
    allowedRhythms = ["h", "q", "8"],
    allowedPatterns = ["scale", "thirds", "leap_step", "arpeggio"]
  } = opts;

  const pool = buildScalePool(key, lowPitch, highPitch);
  const restKey = clef === "bass" ? "d/3" : clef === "tenor" ? "a/3" : "b/4";
  const templates = getActiveRhythmTemplates(allowedRhythms);
  const patternKeys = allowedPatterns.filter(p => PATTERN_REGISTRY[p]);
  const activePatterns = patternKeys.length > 0 ? patternKeys : ["scale"];
  const progression = PROGRESSIONS[Math.floor(Math.random() * PROGRESSIONS.length)];

  let lastIdx = findChordAnchorIndex(pool, 0, Math.floor(pool.length / 2));
  const measures = [];

  for (let b = 0; b < bars; b++) {
    const targetDegree = b === bars - 1
      ? 0 // Resolve final bar on tonic
      : progression[b % progression.length];

    const anchorIdx = findChordAnchorIndex(pool, targetDegree, lastIdx);
    const barEvents = buildBarRhythm(beatsPerBar, templates);
    const noteCount = barEvents.filter(e => !e.rest).length;

    // Pick a classical pattern shape for this measure
    const patternName = activePatterns[Math.floor(Math.random() * activePatterns.length)];
    const rawIndices = PATTERN_REGISTRY[patternName](anchorIdx, Math.max(1, noteCount), pool.length);

    const audioNotes = [];
    const visualNotes = [];
    let noteCursor = 0;

    for (const ev of barEvents) {
      if (ev.rest) {
        visualNotes.push({
          vexKey: restKey,
          vexDuration: ev.vex,
          accidental: null,
          isChord: false,
          isRest: true
        });
      } else {
        const poolIdx = clamp(rawIndices[noteCursor] ?? anchorIdx, 0, pool.length - 1);
        const note = pool[poolIdx];
        lastIdx = poolIdx;
        noteCursor++;

        audioNotes.push({
          pitch: note.pitch,
          beatOffset: ev.beatOffset,
          durationBeats: ev.dur,
          isCello: false
        });
        visualNotes.push({
          vexKey: note.vexKey,
          vexDuration: ev.vex,
          accidental: null,
          isChord: false,
          isRest: false
        });
      }
    }

    measures.push({
      index: b,
      numberLabel: String(b + 1),
      isImplicit: false,
      meter: { beats: beatsPerBar, beatType: 4 },
      actualQuarterBeats: beatsPerBar,
      keySignature: key,
      clef,
      audioNotes,
      visualNotes
    });
  }

  return measures;
}
