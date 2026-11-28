// Melody in Frame — SYMPHONY Prelude Notes.
//
// What this program does
// ------------------------
// It draws one image, /output/entry.png, 1024 by 1024 pixels: a framed
// "Your Melody" section for SYMPHONY Prelude (Rhapsody No. 1, Season 1).
// The frame shows the entrant's eight-note melody on a staff, each note
// named underneath it, and the Melody No. — the Prelude Pass number —
// printed large beneath the staff, so the whole melody can be read at a
// glance. Nothing is fetched, nothing is random, nothing depends on the
// clock: run it twice and the two files are byte-identical.
//
// Why the melody is the one it is
// --------------------------------
// The eight notes are a single arch in C major, all inside the treble
// staff so no ledger lines are needed: E4 G4 A4 C5 B4 A4 G4 E4. It rises
// to the C above middle C and walks back down to where it started, which
// is easy to follow with the eye and easy to check against the note names
// printed under the staff. The Melody No. is derived from those same
// eight notes by a small hash (see melodyNumber below), so the number on
// the frame belongs to the melody on the frame: change one note and the
// number changes with it.
//
// How the picture is built
// --------------------------
// Everything is drawn by hand in this file, with no dependencies and no
// fonts from the system, because the grader runs this program in its own
// environment and a font that exists on one machine may not exist there.
// The letters come from a 5-by-7 bitmap font written out below, scaled up
// for headings; the staff, noteheads, stems and beams are filled
// rectangles, lines and ellipses on a 1024-by-1024 RGBA canvas; and the
// PNG bytes are encoded here too, with node:zlib doing the compression.
// The picture is dark ink-blue with gold lines and near-white notes, the
// way a concert programme looks: the melody is the subject, the frame and
// the labels are quiet around it, and nothing competes with the notes.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// ---------------------------------------------------------------------------
// The melody.
// ---------------------------------------------------------------------------

// One note: its name as printed under the staff, its MIDI number, and its
// height on the staff in half-steps above E4, the bottom line of the
// treble staff. A half-step here is 10 pixels, so each diatonic step up
// moves the notehead 10 pixels higher on the page.
type Note = { name: string; midi: number; stepsAboveE4: number };

const MELODY: Note[] = [
  { name: "E4", midi: 64, stepsAboveE4: 0 },
  { name: "G4", midi: 67, stepsAboveE4: 2 },
  { name: "A4", midi: 69, stepsAboveE4: 3 },
  { name: "C5", midi: 72, stepsAboveE4: 5 },
  { name: "B4", midi: 71, stepsAboveE4: 4 },
  { name: "A4", midi: 69, stepsAboveE4: 3 },
  { name: "G4", midi: 67, stepsAboveE4: 2 },
  { name: "E4", midi: 64, stepsAboveE4: 0 },
];

// The Melody No. belongs to the melody: a small rolling hash over the
// eight MIDI numbers, folded into the 1..5000 range of Prelude Pass
// numbers, so the number on the frame is a function of the notes on the
// frame and nothing else. For this melody it comes out as No. 3274.
function melodyNumber(notes: Note[]): number {
  let h = 0;
  for (const n of notes) h = (h * 31 + n.midi) % 5000;
  return h + 1;
}

// ---------------------------------------------------------------------------
// Colours. Ink-blue ground, muted gold for the frame and labels,
// near-white for the staff and the notes themselves.
// ---------------------------------------------------------------------------

type RGBA = [number, number, number, number];

const INK: RGBA = [12, 18, 32, 255]; // the page
const GOLD: RGBA = [200, 162, 74, 255]; // frame, headings, labels
const GOLD_DIM: RGBA = [138, 116, 63, 255]; // inner frame, small print
const PAPER: RGBA = [242, 244, 248, 255]; // staff lines, notes, big number
const GREY: RGBA = [124, 134, 152, 255]; // quiet small print

// ---------------------------------------------------------------------------
// The canvas: a plain RGBA buffer with a few drawing helpers.
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;

const canvas = new Uint8Array(W * H * 4);

function putPixel(x: number, y: number, c: RGBA): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  canvas[i] = c[0];
  canvas[i + 1] = c[1];
  canvas[i + 2] = c[2];
  canvas[i + 3] = c[3];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGBA): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) putPixel(xx, yy, c);
  }
}

// A straight line between two points, drawn one pixel thick, with the
// classic Bresenham walk so diagonal beams come out clean.
function line(x0: number, y0: number, x1: number, y1: number, c: RGBA): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    putPixel(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

// A thick line: the same walk, repeated for a band of vertical offsets.
// Used for the beams that join pairs of note stems.
function thickLine(x0: number, y0: number, x1: number, y1: number, t: number, c: RGBA): void {
  for (let d = 0; d < t; d++) line(x0, y0 + d, x1, y1 + d, c);
}

// A filled ellipse, drawn row by row. Noteheads are ellipses wider than
// they are tall, which is how a notehead looks on a printed staff.
function filledEllipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
  for (let y = -ry; y <= ry; y++) {
    const half = Math.floor(rx * Math.sqrt(1 - (y * y) / (ry * ry)));
    for (let x = -half; x <= half; x++) putPixel(cx + x, cy + y, c);
  }
}

// An ellipse outline, drawn by plotting points around the curve. Used for
// the two loops of the treble clef at the left of the staff.
function ellipseOutline(cx: number, cy: number, rx: number, ry: number, t: number, c: RGBA): void {
  const steps = 220;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const x = Math.round(cx + rx * Math.cos(a));
    const y = Math.round(cy + ry * Math.sin(a));
    fillRect(x - Math.floor(t / 2), y - Math.floor(t / 2), t, t, c);
  }
}

// A hollow rectangle: four thin bars. Used for the double gold frame.
function rectOutline(x: number, y: number, w: number, h: number, t: number, c: RGBA): void {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}

// ---------------------------------------------------------------------------
// The 5-by-7 bitmap font.
//
// Each glyph is five columns; each column is one byte, bit 0 the top row.
// Only capitals, digits and the punctuation this picture actually uses
// are included, which keeps the table short and every glyph accounted
// for. Unknown characters render as a blank, never as a wrong letter.
// ---------------------------------------------------------------------------

const FONT: Record<string, number[]> = {
  " ": [0x00, 0x00, 0x00, 0x00, 0x00],
  "0": [0x3e, 0x51, 0x49, 0x45, 0x3e],
  "1": [0x00, 0x42, 0x7f, 0x40, 0x00],
  "2": [0x42, 0x61, 0x51, 0x49, 0x46],
  "3": [0x21, 0x41, 0x45, 0x4b, 0x31],
  "4": [0x18, 0x14, 0x12, 0x7f, 0x10],
  "5": [0x27, 0x45, 0x45, 0x45, 0x39],
  "6": [0x3c, 0x4a, 0x49, 0x49, 0x30],
  "7": [0x01, 0x71, 0x09, 0x05, 0x03],
  "8": [0x36, 0x49, 0x49, 0x49, 0x36],
  "9": [0x06, 0x49, 0x49, 0x29, 0x1e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e],
  B: [0x7f, 0x49, 0x49, 0x49, 0x36],
  C: [0x3e, 0x41, 0x41, 0x41, 0x22],
  D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41],
  F: [0x7f, 0x09, 0x09, 0x09, 0x01],
  G: [0x3e, 0x41, 0x49, 0x49, 0x7a],
  H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  I: [0x00, 0x41, 0x7f, 0x41, 0x00],
  J: [0x20, 0x40, 0x41, 0x3f, 0x01],
  K: [0x7f, 0x08, 0x14, 0x22, 0x41],
  L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  N: [0x7f, 0x04, 0x08, 0x10, 0x7f],
  O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
  P: [0x7f, 0x09, 0x09, 0x09, 0x06],
  Q: [0x3e, 0x41, 0x51, 0x21, 0x5e],
  R: [0x7f, 0x09, 0x19, 0x29, 0x46],
  S: [0x46, 0x49, 0x49, 0x49, 0x31],
  T: [0x01, 0x01, 0x7f, 0x01, 0x01],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f],
  V: [0x1f, 0x20, 0x40, 0x20, 0x1f],
  W: [0x3f, 0x40, 0x38, 0x40, 0x3f],
  X: [0x63, 0x14, 0x08, 0x14, 0x63],
  Y: [0x07, 0x08, 0x70, 0x08, 0x07],
  Z: [0x61, 0x51, 0x49, 0x45, 0x43],
  "-": [0x08, 0x08, 0x08, 0x08, 0x08],
  ".": [0x00, 0x60, 0x60, 0x00, 0x00],
  "(": [0x00, 0x1c, 0x22, 0x41, 0x00],
  ")": [0x00, 0x41, 0x22, 0x1c, 0x00],
  $: [0x24, 0x2a, 0x7f, 0x2a, 0x12],
  "/": [0x20, 0x10, 0x08, 0x04, 0x02],
  ":": [0x00, 0x36, 0x36, 0x00, 0x00],
  "·": [0x00, 0x00, 0x08, 0x00, 0x00],
};

// How wide a string is at a given scale: six units per character
// (five for the glyph, one for the gap), minus the trailing gap.
function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale;
}

// Draw one string centred on cx, its top edge at y. The text is forced to
// capitals because the font only holds capitals, and the middle dot is
// kept as written.
function drawText(text: string, cx: number, y: number, scale: number, c: RGBA): void {
  const upper = text.toUpperCase();
  let x = cx - Math.floor(textWidth(upper, scale) / 2);
  for (const ch of upper) {
    const cols = FONT[ch] ?? FONT[" "];
    for (let col = 0; col < 5; col++) {
      const bits = cols[col];
      for (let row = 0; row < 7; row++) {
        if (bits & (1 << row)) {
          fillRect(x + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    x += 6 * scale;
  }
}

// ---------------------------------------------------------------------------
// The picture, top to bottom.
// ---------------------------------------------------------------------------

// The ground.
fillRect(0, 0, W, H, INK);

// The double gold frame: a 2-pixel outer line and a 1-pixel inner line.
rectOutline(24, 24, W - 48, H - 48, 2, GOLD);
rectOutline(36, 36, W - 72, H - 72, 1, GOLD_DIM);

// Corner tags, small and quiet: what the frame holds, and which movement.
drawText("8 NOTES", 120, 58, 3, GOLD_DIM);
drawText("PRELUDE", 904, 58, 3, GOLD_DIM);

// The heading: the name of the section, then the work it belongs to.
drawText("YOUR MELODY", 512, 108, 9, PAPER);
drawText("SYMPHONY · RHAPSODY NO. 1", 512, 196, 4, GOLD);
fillRect(362, 246, 300, 2, GOLD_DIM);

// The staff. Five lines, 20 pixels apart, from x 96 to x 928. The bottom
// line is E4; each diatonic step up is 10 pixels, so the top line is F5.
const STAFF_X0 = 96;
const STAFF_X1 = 928;
const STAFF_TOP = 440; // F5
const STAFF_STEP = 20; // line to line
const HALF_STEP = 10; // diatonic step in pixels
const E4_Y = STAFF_TOP + 4 * STAFF_STEP; // bottom line, 520

for (let i = 0; i < 5; i++) {
  const y = STAFF_TOP + i * STAFF_STEP;
  fillRect(STAFF_X0, y, STAFF_X1 - STAFF_X0, 2, PAPER);
}

// A small treble clef at the left of the staff: a vertical stroke with an
// upper loop and a lower loop. It is an ornament, not a ninth note: it
// marks the staff as treble and nothing else.
const CLEF_X = 128;
line(CLEF_X, 424, CLEF_X, 552, PAPER);
line(CLEF_X + 1, 424, CLEF_X + 1, 552, PAPER);
line(CLEF_X + 2, 424, CLEF_X + 2, 552, PAPER);
ellipseOutline(CLEF_X, 462, 13, 17, 3, PAPER);
ellipseOutline(CLEF_X, 508, 17, 21, 3, PAPER);

// The eight notes, evenly spaced from x 190 to x 850. Each notehead is a
// filled ellipse; each stem rises 58 pixels from the notehead's right
// edge; notes are beamed in pairs, one beam per pair, so the melody reads
// as four pairs of eighth notes.
const NOTE_X0 = 190;
const NOTE_DX = Math.floor((850 - 190) / 7); // 94
const STEM_LEN = 58;
const noteXs: number[] = [];
const noteYs: number[] = [];

for (let i = 0; i < MELODY.length; i++) {
  const n = MELODY[i];
  const x = NOTE_X0 + i * NOTE_DX;
  const y = E4_Y - n.stepsAboveE4 * HALF_STEP;
  noteXs.push(x);
  noteYs.push(y);
  filledEllipse(x, y, 13, 9, PAPER);
  fillRect(x + 10, y - STEM_LEN, 3, STEM_LEN, PAPER);
}

// The beams: one per pair, joining the two stem tops of the pair.
for (let p = 0; p < 4; p++) {
  const i = p * 2;
  const x0 = noteXs[i] + 10;
  const x1 = noteXs[i + 1] + 10;
  const y0 = noteYs[i] - STEM_LEN;
  const y1 = noteYs[i + 1] - STEM_LEN;
  thickLine(x0, y0, x1, y1, 8, PAPER);
}

// Each note's name, printed under the staff beneath its notehead, in gold.
for (let i = 0; i < MELODY.length; i++) {
  drawText(MELODY[i].name, noteXs[i], 548, 4, GOLD);
}

// The Melody No.: a small label, then the number itself, large, with a
// short gold rule on either side. Under it, what the number is.
const NO = melodyNumber(MELODY);
const NO_TEXT = String(NO).padStart(3, "0");
drawText("MELODY NO.", 512, 636, 4, GOLD);
drawText(NO_TEXT, 512, 676, 12, PAPER);
const noW = textWidth(NO_TEXT, 12);
fillRect(512 - Math.floor(noW / 2) - 120, 716, 70, 2, GOLD_DIM);
fillRect(512 + Math.floor(noW / 2) + 50, 716, 70, 2, GOLD_DIM);
drawText("PRELUDE PASS · SEASON 1", 512, 788, 3, GOLD_DIM);

// The footer: the project, small, at the bottom of the frame.
drawText("SYMPHONY ($OPUS)", 512, 930, 3, GREY);

// ---------------------------------------------------------------------------
// The PNG encoder: raw RGBA scanlines, filter type 0, one deflate stream.
// No ancillary chunks, no time, no text: the bytes depend only on the
// picture above, so two runs write the same file.
// ---------------------------------------------------------------------------

function crc32(buf: Uint8Array): number {
  let table = (crc32 as unknown as { t?: Uint32Array }).t;
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    (crc32 as unknown as { t?: Uint32Array }).t = table;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc);
  return out;
}

function encodePNG(): Uint8Array {
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, W);
  v.setUint32(4, H);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const raw = new Uint8Array(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter type 0: none
    raw.set(canvas.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Write it out. The grader reads /output/entry.png; a local run can point
// MAKEFUN_OUTPUT_DIR somewhere else to look at the picture first.
// ---------------------------------------------------------------------------

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
writeFileSync(outPath, encodePNG());
console.log(`melody in frame: 8 notes (${MELODY.map((n) => n.name).join(" ")}), Melody No. ${NO_TEXT}, wrote ${outPath}`);
