/* ==========================================================================
   MODULE 6: js/generator.js
   Zero-dependency, modular procedural generator for cello sight-reading.
   Includes:
   - Fixed octave wrapping for non-C keys (e.g., D Major C#3 instead of C#2)
   - Fixed clef-aware reference scale & arpeggio generator (no clamping)
   - Harmonic progression anchoring + classical pattern registry
   - 16th-note groups and structured slur modes ("none", "16ths", "1beat", "2beats", "3beats")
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

const PROGRESSIONS = [
  [0, 3, 4, 0],     // I - IV - V - I
  [0, 5, 1, 4, 0],  // I - vi - ii - V - I
  [0, 4, 5, 3, 0],  // I - V - vi - IV - I
  [0, 1, 4, 0],     // I - ii - V - I
  [0, 3, 1, 4]      // I - IV - ii - V
];

const RHYTHM_TEMPLATES = [
  { id: "h",        cost: 2, requires: ["h"],       events: [{ vex: "h", dur: 2 }] },
  { id: "q",        cost: 1, requires: ["q"],       events: [{ vex: "q", dur: 1 }] },
  { id: "8_pair",   cost: 1, requires: ["8"],       events: [{ vex: "8", dur: 0.5 }, { vex: "8", dur: 0.5 }] },
  { id: "16_grp",   cost: 1, requires: ["16"],      is16thGroup: true, events: [
    { vex: "16", dur: 0.25 }, { vex: "16", dur: 0.25 }, { vex: "16", dur: 0.25 }, { vex: "16", dur: 0.25 }
  ]},
  { id: "qd8",      cost: 2, requires: ["qd8"],     events: [{ vex: "qd", dur: 1.5 }, { vex: "8", dur: 0.5 }] },
  { id: "qr",       cost: 1, requires: ["qr"],      events: [{ vex: "qr", dur: 1, rest: true }] },
  { id: "sync_8q8", cost: 2, requires: ["sync", "8"],     events: [{ vex: "8", dur: 0.5 }, { vex: "q", dur: 1 }, { vex: "8", dur: 0.5 }] },
  { id: "sync_qhq", cost: 4, requires: ["sync", "q", "h"], events: [{ vex: "q", dur: 1 }, { vex: "h", dur: 2 }, { vex: "q", dur: 1 }] }
];

const PATTERN_REGISTRY = {
  scale(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    return Array.from({ length: count }, (_, i) => anchor + i * dir);
  },
  neighbor(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const offsets = [0, dir, 0, -dir];
    return Array.from({ length: count }, (_, i) => anchor + offsets[i % offsets.length]);
  },
  thirds(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const seq = [];
    for (let i = 0; i < count; i++) {
      const step = Math.floor(i / 2);
      seq.push(anchor + dir * (step + (i % 2 === 1 ? 2 : 0)));
    }
    return seq;
  },
  leap_step(anchor, count) {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const leap = [3, 4, 5][Math.floor(Math.random() * 3)];
    const seq = [anchor];
    for (let i = 1; i < count; i++) {
      seq.push(anchor + dir * (leap - (i - 1)));
    }
    return seq;
  },
  arpeggio(anchor, count) {
    const shapes = [
      [0, 2, 4, 2],
      [0, 2, 4, 7, 4, 2],
      [0, 4, 2, 4]
    ];
    const shape = shapes[Math.floor(Math.random() * shapes.length)];
    return Array.from({ length: count }, (_, i) => anchor + shape[i % shape.length]);
  },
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

  for (let oct = 0; oct <= 6; oct++) {
    let prevSemitone = -1;
    let currentOct = oct;

    scale.forEach((noteName, degree) => {
      const semitone = NOTE_TO_SEMITONE[noteName];
      // Wrap octave up when crossing B -> C (e.g., D Major: B2 -> C#3)
      if (semitone < prevSemitone) {
        currentOct++;
      }
      prevSemitone = semitone;

      const midi = (currentOct + 1) * 12 + semitone;
      if (midi >= lowMidi && midi <= highMidi) {
        const step = noteName[0];
        const acc = noteName.length > 1 ? noteName[1] : null;
        pool.push({
          pitch: `${noteName}${currentOct}`,
          vexKey: `${step.toLowerCase()}${acc || ""}/${currentOct}`,
          accidental: acc,
          degree,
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

    chosen.events.forEach((ev, idx) => {
      if (offset + ev.dur > beatsPerBar + 0.01) return;
      events.push({
        ...ev,
        beatOffset: offset,
        in16thGroup: Boolean(chosen.is16thGroup),
        is16thStart: Boolean(chosen.is16thGroup && idx === 0),
        is16thEnd: Boolean(chosen.is16thGroup && idx === chosen.events.length - 1)
      });
      offset += ev.dur;
    });
  }
  return events;
}

/**
 * Applies structured slurs (never random pairs).
 * Modes: "none" | "16ths" | "1beat" | "2beats" | "3beats"
 */
function applySlurs(visualNotes, barEvents, slurMode) {
  if (slurMode === "none") return;

  if (slurMode === "16ths") {
    barEvents.forEach((ev, i) => {
      if (ev.is16thStart) visualNotes[i].slur = "start";
      if (ev.is16thEnd) visualNotes[i].slur = "stop";
    });
    return;
  }

  const groupBeats = slurMode === "1beat" ? 1 : slurMode === "2beats" ? 2 : 3;
  let windowStart = 0;

  while (windowStart < 4 - 0.01) {
    const windowEnd = windowStart + groupBeats;
    const indices = [];

    barEvents.forEach((ev, i) => {
      if (ev.beatOffset >= windowStart - 0.01 && ev.beatOffset < windowEnd - 0.01) {
        indices.push(i);
      }
    });

    // Only slur contiguous non-rest groups containing at least 2 notes
    let run = [];
    const flushRun = () => {
      if (run.length >= 2) {
        visualNotes[run[0]].slur = "start";
        visualNotes[run[run.length - 1]].slur = "stop";
      }
      run = [];
    };

    indices.forEach(idx => {
      if (visualNotes[idx].isRest) flushRun();
      else run.push(idx);
    });
    flushRun();

    windowStart += groupBeats;
  }
}

/**
 * Generates the optional 2-bar fixed warm-up reference strip:
 * - Bar 1: Clean 1-octave ascending scale in the selected key & clef
 * - Bar 2: Clean tonic triad arpeggio (1-3-5-8-5-3-1)
 * Built directly from the clef's natural octave so it never gets clamped.
 */
export function generateKeyWarmupMeasures({ key = "C", clef = "bass" } = {}) {
  const scale = KEY_SCALES[key] || KEY_SCALES.C;

  // Natural starting octave per clef so the 1-octave scale sits comfortably on the staff
  const baseOctave = clef === "bass" ? 2 : clef === "tenor" ? 3 : 4;

  // Build 8 ascending scale notes with proper B -> C octave wrapping
  const octNotes = [];
  let currentOct = baseOctave;
  let prevSemitone = -1;

  for (let i = 0; i < 8; i++) {
    const noteName = scale[i % 7];
    const semitone = NOTE_TO_SEMITONE[noteName];
    if (semitone < prevSemitone) {
      currentOct++;
    }
    prevSemitone = semitone;

    const step = noteName[0];
    const acc = noteName.length > 1 ? noteName[1] : null;
    octNotes.push({
      pitch: `${noteName}${currentOct}`,
      vexKey: `${step.toLowerCase()}${acc || ""}/${currentOct}`,
      accidental: null // Key signature handles accidentals on the staff
    });
  }

  const arpIndices = [0, 2, 4, 7, 4, 2, 0];

  const toMeasure = (notesList, label, isArp) => {
    const visualNotes = [];
    const audioNotes = [];
    let offset = 0;

    notesList.forEach((note, i) => {
      const dur = isArp && i === notesList.length - 1 ? 1 : 0.5;
      const vex = isArp && i === notesList.length - 1 ? "q" : "8";

      audioNotes.push({ pitch: note.pitch, beatOffset: offset, durationBeats: dur, isCello: false });
      visualNotes.push({
        vexKey: note.vexKey,
        vexDuration: vex,
        accidental: note.accidental,
        isChord: false,
        isRest: false,
        slur: null
      });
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
    toMeasure(octNotes, "Scale", false),
    toMeasure(arpIndices.map(idx => octNotes[idx]), "Arpeggio", true)
  ];
}

export function generateSightReadingScore(opts = {}) {
  const {
    key = "C",
    clef = "bass",
    lowPitch = "C2",
    highPitch = "G3",
    bars = 16,
    beatsPerBar = 4,
    allowedRhythms = ["h", "q", "8"],
    allowedPatterns = ["scale", "thirds", "leap_step", "arpeggio"],
    slurMode = "none"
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
    const targetDegree = b === bars - 1 ? 0 : progression[b % progression.length];
    const anchorIdx = findChordAnchorIndex(pool, targetDegree, lastIdx);
    const barEvents = buildBarRhythm(beatsPerBar, templates);
    const noteCount = barEvents.filter(e => !e.rest).length;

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
          isRest: true,
          slur: null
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
          isRest: false,
          slur: null
        });
      }
    }

    applySlurs(visualNotes, barEvents, slurMode);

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
