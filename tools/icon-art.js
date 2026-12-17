// Drawing code for name-based creature icons (npm run icons -- --names).
//
// API (keep these signatures stable; the drawings themselves can be replaced freely):
//
//   iconColors(typeColors)                 -> colors
//       typeColors: the creature's type colours in order, e.g. ['#7AC74C', '#A33EA1'].
//       colors: { main, accent, light, dark, ink, eye }
//         main   first type's colour (the body)
//         accent second type's colour, or main darkened when there is one type
//         light  main lightened (belly, highlights)
//         dark   main darkened (feet, outlines, shading)
//         ink    near-black for pupils and mouths
//         eye    white of the eye
//
//   drawBody(body, colors)                 -> { svg, anchors }
//       body: one of BODIES. svg is the body fragment. anchors are the points features attach to,
//       all in the 100x100 viewBox, creature facing left:
//         head  {x, y, r}  centre and radius of the head
//         top   {x, y}     top of the head (horns, ears, crowns, caps, crests)
//         brow  {x, y}     forehead, above the eye (marks)
//         eye   {x, y, r}  the eye nearest the viewer
//         mouth {x, y}     front of the face (beaks, fangs, tusks)
//         back  {x, y}     highest point of the back (shells, spikes, wings, flowers)
//         tail  {x, y}     rear end of the body (tails, stingers)
//         feet  {x, y}     front foot (claws)
//
//   drawFeature(name, colors, anchors)     -> { back, front }
//       name: one of FEATURES. back is drawn behind the body, front on top of body and face.
//       Either may be ''.
//
//   drawFace(colors, anchors, features)    -> svg
//       Eye and mouth. features is the creature's feature list (a beak replaces the mouth).
//
//   composeIcon({ name, body, features, colors, size }) -> complete <svg> string
//       Layer order: every feature's back, body, face, every feature's front.
//       Keeps class="sprite", viewBox 0 0 100 100, role="img" and aria-label=<name>.
//
// Everything is deterministic: the same input gives the same bytes. No randomness.

export const BODIES = ['round', 'beast', 'serpent', 'bird', 'bug'];
export const FEATURES = [
  'embers', 'flametail', 'mane', 'bud', 'bloom', 'spikes', 'shell', 'fins', 'crest', 'wings',
  'gauzewings', 'batwings', 'antennae', 'stinger', 'beak', 'fangs', 'bolt', 'claws', 'horn',
  'tusks', 'crown', 'crescent', 'ears', 'longears', 'cap',
];

// Rounds to one decimal so output stays short and identical across runs.
const n = (v) => String(Math.round(v * 10) / 10);

export function shade(hex, amt) {
  const v = parseInt(hex.slice(1), 16);
  const c = (x) => Math.max(0, Math.min(255, x + amt));
  return '#' + [c(v >> 16), c((v >> 8) & 255), c(v & 255)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function iconColors(typeColors) {
  const main = typeColors[0].toLowerCase();
  const accent = typeColors.length > 1 ? typeColors[typeColors.length - 1].toLowerCase() : shade(main, -35);
  return { main, accent, light: shade(main, 45), dark: shade(main, -30), ink: '#1c1c28', eye: '#ffffff' };
}

// --- Drawing helpers ---
//
// The style is a bold cartoon sticker: flat fills, one thick ink outline around each silhouette and
// very few details, so a creature still reads at 48px.

const INK = '#1c1c28';
// Flames are red with a yellow and white heart, so they stand out on orange fire-type bodies too.
const FLAME = '#e0301e';
const FLAME_CORE = '#ffd84a';
const FLAME_HEART = '#fffbe6';
const GOLD = '#f2c94c';
const GOLD_DARK = '#d99a1e';
const IVORY = '#fff6dc';
const LEAF = '#4caf50';
const PETAL = '#ff7eb6';
const GAUZE = '#e4f6ff';
const STING = '#2b2b3a';

// Distance between two #rrggbb colours (plain RGB, enough to tell "close" from "clearly different").
function colourDist(a, b) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
// The candidate farthest from every colour in avoid (ties go to the earlier candidate).
function pick(candidates, avoid) {
  let best = candidates[0], bestD = -1;
  for (const cand of candidates) {
    const d = Math.min(...avoid.map((a) => colourDist(cand, a)));
    if (d > bestD) { best = cand; bestD = d; }
  }
  return best;
}
// Crest colour: the second type's colour when it differs clearly from the body, otherwise a bold
// contrasting colour (single-type creatures would get a darkened body colour that blends in).
const crestColour = (c) => (colourDist(c.accent, c.main) > 90 ? c.accent : pick(['#e53935', '#2f6fdb', GOLD, '#8e44ad'], [c.main]));
// Mane colour: a dark shaggy ring that differs from both the body and the crest.
const maneColour = (c) => pick(['#7a3e12', '#3b2a5c', '#1f4d3a', '#c0392b'], [c.main, c.light, crestColour(c)]);

// A stroke attribute set for a single outlined shape.
const ol = (w = 2.5) => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;

// Draws a group of shapes as one silhouette: a thick ink pass under the fill pass, so overlapping
// parts share a single outer outline. Each shape is [tag, attrs, fill] or ['line', d, colour, width]
// for a thick stroked path (necks, tails, plumes).
function silhouette(shapes, w = 6) {
  const under = shapes.map(([tag, a, fill, sw]) => (tag === 'line'
    ? `<path d="${a}" fill="none" stroke="${INK}" stroke-width="${n(sw + w)}" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<${tag} ${a} fill="${INK}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`)).join('');
  const over = shapes.map(([tag, a, fill, sw]) => (tag === 'line'
    ? `<path d="${a}" fill="none" stroke="${fill}" stroke-width="${n(sw)}" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<${tag} ${a} fill="${fill}"/>`)).join('');
  return under + over;
}

const circle = (x, y, r, fill) => ['circle', `cx="${n(x)}" cy="${n(y)}" r="${n(r)}"`, fill];
const ellipse = (x, y, rx, ry, fill, rot = 0) => ['ellipse', `cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}"` +
  (rot ? ` transform="rotate(${rot} ${n(x)} ${n(y)})"` : ''), fill];
const path = (d, fill) => ['path', `d="${d}"`, fill];
const line = (d, colour, width) => ['line', d, colour, width];
const svgOf = ([tag, a, fill, sw], extra = '') => (tag === 'line'
  ? `<path d="${a}" fill="none" stroke="${fill}" stroke-width="${n(sw)}" stroke-linecap="round" ${extra}/>`
  : `<${tag} ${a} fill="${fill}" ${extra}/>`);

// Builds a path string from a template of numbers: P`M${x} ${y}` rounds every number.
const P = (strings, ...vals) => strings.reduce((s, str, i) => s + str + (i < vals.length ? n(vals[i]) : ''), '');

// --- Bodies ---

const BODY_ART = {
  // A ball with two feet; the head is the body.
  round(c) {
    return {
      svg: silhouette([
        ellipse(36, 85, 10, 6, c.dark), ellipse(66, 85, 10, 6, c.dark),
        ellipse(52, 58, 31, 28, c.main),
      ]) + svgOf(ellipse(47, 70, 17, 11, c.light), 'opacity=".8"'),
      anchors: { head: { x: 46, y: 54, r: 26 }, top: { x: 48, y: 31 }, brow: { x: 41, y: 38 }, eye: { x: 36, y: 51, r: 6.5 },
        mouth: { x: 24, y: 63 }, back: { x: 66, y: 36 }, tail: { x: 82, y: 64 }, feet: { x: 36, y: 88 } },
    };
  },
  // Four legs, a long body, a big head with a snout and a short tail.
  beast(c) {
    const legs = [30, 44, 64, 78].map((x) => path(P`M${x - 4.5} 64 h9 v20 a4.5 4.5 0 0 1 -9 0 z`, c.dark));
    return {
      svg: silhouette([
        ...legs,
        line('M82 58 q9 -3 10 -12', c.main, 5),
        ellipse(58, 60, 27, 16, c.main),
        circle(30, 42, 17, c.main), ellipse(17, 50, 9, 7, c.main),
      ]) + svgOf(ellipse(57, 68, 17, 6, c.light), 'opacity=".8"'),
      anchors: { head: { x: 30, y: 42, r: 17 }, top: { x: 32, y: 26 }, brow: { x: 27, y: 27 }, eye: { x: 23, y: 39, r: 5.5 },
        mouth: { x: 11, y: 53 }, back: { x: 62, y: 45 }, tail: { x: 88, y: 52 }, feet: { x: 30, y: 88 } },
    };
  },
  // A coil on the ground, a raised neck and a round head.
  serpent(c) {
    return {
      svg: silhouette([
        line('M84 78 q11 -2 9 -15', c.main, 7),
        ellipse(58, 76, 30, 14, c.main),
        line('M72 72 Q76 52 54 54 Q38 56 34 40', c.main, 16),
        circle(32, 34, 15, c.main),
      ]) + svgOf(ellipse(54, 81, 19, 5, c.light), 'opacity=".8"') +
        `<path d="M42 80 q16 -8 34 -6" stroke="${c.dark}" stroke-width="2" fill="none" opacity=".6"/>`,
      anchors: { head: { x: 32, y: 34, r: 15 }, top: { x: 34, y: 20 }, brow: { x: 29, y: 24 }, eye: { x: 25, y: 32, r: 5.5 },
        mouth: { x: 17, y: 41 }, back: { x: 62, y: 56 }, tail: { x: 93, y: 63 }, feet: { x: 34, y: 88 } },
    };
  },
  // Upright egg body, round head, fan tail and stick legs.
  bird(c) {
    return {
      svg: `<path d="M48 80 v10 m-4 0 h8 M60 80 v10 m-4 0 h8" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>` +
        silhouette([
          path('M70 64 L94 68 L92 76 L94 82 L70 76 Z', c.dark),
          ellipse(56, 60, 22, 23, c.main),
          circle(38, 34, 15, c.main),
        ]) + svgOf(ellipse(50, 67, 12, 14, c.light), 'opacity=".8"'),
      anchors: { head: { x: 38, y: 34, r: 15 }, top: { x: 40, y: 20 }, brow: { x: 36, y: 24 }, eye: { x: 32, y: 32, r: 5.5 },
        mouth: { x: 24, y: 40 }, back: { x: 66, y: 42 }, tail: { x: 90, y: 72 }, feet: { x: 46, y: 90 } },
    };
  },
  // Head, thorax and a striped abdomen on six thin legs.
  bug(c) {
    const legs = ['M38 64 l-8 18', 'M48 66 l-4 18', 'M58 66 l2 18', 'M68 68 l6 16']
      .map((d) => `<path d="${d}" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>`).join('');
    return {
      svg: legs + silhouette([
        ellipse(72, 58, 21, 16, c.main),
        circle(50, 60, 11, c.main),
        circle(30, 52, 15, c.main),
      ]) + `<path d="M66 43 q-6 15 0 30 M78 44 q-5 14 0 28" stroke="${c.dark}" stroke-width="3" fill="none"/>`,
      anchors: { head: { x: 30, y: 52, r: 15 }, top: { x: 32, y: 38 }, brow: { x: 29, y: 38 }, eye: { x: 24, y: 50, r: 5.5 },
        mouth: { x: 16, y: 60 }, back: { x: 58, y: 44 }, tail: { x: 92, y: 60 }, feet: { x: 34, y: 82 } },
    };
  },
};

export function drawBody(body, colors) {
  const art = BODY_ART[body];
  if (!art) throw new Error(`icon-art: no drawing for body "${body}"`);
  return art(colors);
}

// --- Features ---

// A teardrop flame standing on (x, y), h tall, w wide, tip leaning right by lean.
function flamePath(x, y, h, w, lean) {
  const r = w / 2;
  return P`M${x + lean} ${y - h} Q${x - w * 0.8} ${y - h * 0.45} ${x - r} ${y - r} A${r} ${r} 0 0 0 ${x + r} ${y - r} Q${x + w * 0.8} ${y - h * 0.45} ${x + lean} ${y - h} Z`;
}
const flame = (x, y, h, w, lean = 3) => `<path d="${flamePath(x, y, h, w, lean)}" fill="${FLAME}" ${ol(3)}/>` +
  `<path d="${flamePath(x, y - 1, h * 0.7, w * 0.64, lean * 0.6)}" fill="${FLAME_CORE}"/>` +
  `<path d="${flamePath(x, y - 2, h * 0.36, w * 0.3, lean * 0.3)}" fill="${FLAME_HEART}"/>`;

// Head-top points can sit close to the top edge; features that grow upward start no higher than this.
const topOf = (a, min = 22) => ({ x: a.top.x, y: Math.max(a.top.y, min) });

const FEATURE_ART = {
  embers: (c, a) => {
    const t = topOf(a);
    // The head tuft stays behind (it would cover the eye); the back flames sit in front of the body
    // so their whole outline shows even when the body is fire-coloured.
    return { back: flame(t.x - 2, t.y + 7, 21, 14), front: flame(a.back.x - 2, a.back.y + 6, 23, 15) + flame(a.back.x + 12, a.back.y + 9, 17, 12) };
  },
  flametail: (c, a) => {
    const tx = Math.min(a.tail.x + 2, 84), ty = a.tail.y - 14;
    return {
      back: silhouette([line(P`M${a.tail.x - 10} ${a.tail.y + 2} Q${tx + 2} ${a.tail.y + 2} ${tx} ${ty + 2}`, c.main, 6)], 5) +
        flame(tx, ty + 5, 26, 17, 3),
      front: '',
    };
  },
  mane: (c, a) => {
    const pts = [];
    const { x, y, r } = a.head;
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2;
      const rr = i % 2 ? r + 4 : r + 12;
      pts.push(`${n(x + 3 + Math.cos(ang) * rr)},${n(y + Math.sin(ang) * rr)}`);
    }
    return { back: `<polygon points="${pts.join(' ')}" fill="${maneColour(c)}" ${ol(3)}/>`, front: '' };
  },
  bud: (c, a) => {
    const { x, y } = a.back;
    return {
      back: silhouette([
        path(P`M${x} ${y + 4} Q${x - 18} ${y - 2} ${x - 22} ${y + 8} Q${x - 10} ${y + 12} ${x} ${y + 4} Z`, LEAF),
        path(P`M${x} ${y + 4} Q${x + 18} ${y - 2} ${x + 22} ${y + 8} Q${x + 10} ${y + 12} ${x} ${y + 4} Z`, LEAF),
        path(P`M${x} ${y - 28} C${x + 17} ${y - 14} ${x + 13} ${y + 4} ${x} ${y + 4} C${x - 13} ${y + 4} ${x - 17} ${y - 14} ${x} ${y - 28} Z`, PETAL),
      ], 5) + `<path d="${P`M${x} ${y - 24} Q${x + 4} ${y - 10} ${x} ${y + 2}`}" stroke="${INK}" stroke-width="2" fill="none" opacity=".6"/>`,
      front: '',
    };
  },
  bloom: (c, a) => {
    const x = a.back.x, y = a.back.y - 10;
    const petals = [];
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI / 2 + (i / 6) * Math.PI * 2;
      petals.push(circle(x + Math.cos(ang) * 10, y + Math.sin(ang) * 10, 7.5, PETAL));
    }
    return { back: silhouette(petals, 5) + `<circle cx="${n(x)}" cy="${n(y)}" r="6" fill="${GOLD}" ${ol(2.5)}/>`, front: '' };
  },
  spikes: (c, a) => {
    const shapes = [];
    for (let i = -2; i <= 2; i++) {
      const x = a.back.x + i * 10, y = a.back.y + 5 + Math.abs(i) * 3, h = 25 - Math.abs(i) * 4;
      shapes.push(path(P`M${x - 7} ${y} L${x + 3} ${y - h} L${x + 7} ${y} Z`, c.accent));
    }
    return { back: silhouette(shapes, 5), front: '' };
  },
  shell: (c, a) => {
    const x = a.back.x + 4, y = a.back.y + 14;
    return {
      back: '',
      front: `<path d="${P`M${x - 22} ${y} A22 20 0 0 1 ${x + 22} ${y} Z`}" fill="${c.accent}" ${ol(3)}/>` +
        `<path d="${P`M${x - 9} ${y} L${x - 6} ${y - 11} L${x + 6} ${y - 11} L${x + 9} ${y} M${x - 6} ${y - 11} L${x - 12} ${y - 16} M${x + 6} ${y - 11} L${x + 12} ${y - 16} M${x} ${y - 11} V${y - 20}`}" stroke="${INK}" stroke-width="2" fill="none" opacity=".55"/>` +
        `<path d="${P`M${x - 24} ${y + 2} H${x + 24}`}" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`,
    };
  },
  fins: (c, a) => {
    const { x, y } = a.back;
    const tx = Math.min(a.tail.x, 84), ty = a.tail.y;
    return {
      back: silhouette([
        path(P`M${x - 12} ${y + 8} Q${x - 6} ${y - 18} ${x + 16} ${y - 20} Q${x + 6} ${y - 6} ${x + 12} ${y + 8} Z`, c.accent),
        path(P`M${tx - 8} ${ty} L${tx + 10} ${ty - 16} Q${tx + 6} ${ty} ${tx + 10} ${ty + 16} Z`, c.accent),
      ], 5),
      front: '',
    };
  },
  crest: (c, a) => {
    const t = topOf(a);
    const x = t.x, y = t.y + 5;
    const plume = (dx, dy, fat) => path(P`M${x - 3} ${y} Q${x + dx * 0.3 - fat} ${y + dy * 0.7} ${x + dx} ${y + dy} Q${x + dx * 0.6 + fat} ${y + dy * 0.4} ${x + 3} ${y} Z`, crestColour(c));
    return { back: silhouette([plume(28, -4, 6), plume(23, -16, 6), plume(8, -22, 6)], 5), front: '' };
  },
  wings: (c, a) => {
    const { x, y } = a.back;
    const d = P`M${x - 6} ${y + 8} C${x - 8} ${y - 14} ${x + 6} ${y - 26} ${x + 26} ${y - 28} Q${x + 30} ${y - 20} ${x + 22} ${y - 17} Q${x + 29} ${y - 10} ${x + 20} ${y - 6} Q${x + 25} ${y + 2} ${x + 12} ${y + 4} Z`;
    return {
      back: `<path d="${d}" fill="${c.light}" ${ol(3)}/>` +
        `<path d="${P`M${x + 2} ${y - 2} Q${x + 8} ${y - 14} ${x + 22} ${y - 22} M${x + 4} ${y + 2} Q${x + 12} ${y - 6} ${x + 18} ${y - 10}`}" stroke="${c.dark}" stroke-width="2" fill="none" stroke-linecap="round"/>`,
      front: '',
    };
  },
  gauzewings: (c, a) => {
    const x = Math.min(a.back.x, 62), y = a.back.y;
    const wing = (cx, cy, rx, ry, rot) => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${n(cx)} ${n(cy)})" fill="${GAUZE}" fill-opacity=".85" ${ol(2.5)}/>` +
      `<path d="M${n(cx - rx * 0.7)} ${n(cy)} H${n(cx + rx * 0.7)}" transform="rotate(${rot} ${n(cx)} ${n(cy)})" stroke="#7fb2d0" stroke-width="2"/>`;
    return { back: wing(x + 16, y - 4, 16, 7, -12) + wing(x + 6, y - 14, 19, 8.5, -42), front: '' };
  },
  batwings: (c, a) => {
    const { x, y } = a.back;
    const skin = shade(c.accent, -45);
    const d = P`M${x - 4} ${y + 6} L${x + 2} ${y - 26} L${x + 30} ${y - 20} Q${x + 22} ${y - 14} ${x + 26} ${y - 5} Q${x + 17} ${y - 8} ${x + 15} ${y + 2} Q${x + 8} ${y - 2} ${x + 5} ${y + 8} Z`;
    return {
      back: `<path d="${d}" fill="${skin}" ${ol(3)}/>` +
        `<path d="${P`M${x + 2} ${y - 26} L${x + 26} ${y - 5} M${x + 2} ${y - 26} L${x + 15} ${y + 2}`}" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
      front: '',
    };
  },
  antennae: (c, a) => {
    const t = topOf(a, 24);
    return {
      back: `<path d="${P`M${t.x - 4} ${t.y + 4} Q${t.x - 8} ${t.y - 8} ${t.x - 16} ${t.y - 13} M${t.x + 4} ${t.y + 4} Q${t.x + 4} ${t.y - 8} ${t.x + 11} ${t.y - 15}`}" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>` +
        `<circle cx="${n(t.x - 16)}" cy="${n(t.y - 13)}" r="5" fill="${c.accent}" ${ol()}/><circle cx="${n(t.x + 11)}" cy="${n(t.y - 15)}" r="5" fill="${c.accent}" ${ol()}/>`,
      front: '',
    };
  },
  // A big dark spike pointing down and back from the rear end, clear of the body outline.
  stinger: (c, a) => {
    const bx = Math.min(a.tail.x, 90), by = a.tail.y;
    const tx = Math.min(bx + 7, 96), ty = Math.min(by + 30, 94);
    return {
      back: '',
      front: `<path d="${P`M${bx - 14} ${by + 2} L${tx} ${ty} L${bx + 1} ${by - 6} Z`}" fill="${STING}" ${ol(3)}/>` +
        `<path d="${P`M${bx - 5} ${by + 2} L${tx - 2} ${ty - 6}`}" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>`,
    };
  },
  beak: (c, a) => {
    const { x, y } = a.mouth;
    // Long, deep and hooked so it reads as a beak at 48px.
    const tip = Math.max(x - 19, 3);
    return {
      back: '',
      front: `<path d="${P`M${x + 8} ${y + 1} L${tip + 7} ${y + 3} L${x + 8} ${y + 10} Z`}" fill="${GOLD_DARK}" ${ol(3)}/>` +
        `<path d="${P`M${x + 9} ${y - 10} Q${x - 4} ${y - 9} ${tip} ${y + 1} Q${tip + 2} ${y + 5} ${tip + 4} ${y + 4} L${x + 9} ${y + 2} Z`}" fill="${GOLD}" ${ol(3)}/>`,
    };
  },
  fangs: (c, a) => {
    const { x, y } = a.mouth;
    const fang = (fx, fy) => P`M${fx} ${fy} L${fx + 3} ${fy + 8} L${fx + 6} ${fy} Z`;
    return { back: '', front: `<path d="${fang(x, y + 1)} ${fang(x + 7, y + 2)}" fill="#ffffff" ${ol(2)}/>` };
  },
  bolt: (c, a) => {
    const x = Math.min(a.tail.x - 2, 72), y = a.tail.y - 2;
    const d = P`M${x} ${y} L${x + 9} ${y - 12} L${x + 4} ${y - 14} L${x + 14} ${y - 30} L${x + 24} ${y - 26} L${x + 16} ${y - 17} L${x + 22} ${y - 14} L${x + 6} ${y + 4} Z`;
    return { back: `<path d="${d}" fill="${GOLD}" ${ol(3)}/>`, front: '' };
  },
  claws: (c, a) => {
    const fx = a.feet.x, fy = Math.min(a.feet.y, 88);
    const claw = (x) => P`M${x} ${fy - 5} Q${x - 7} ${fy - 3} ${x - 6} ${fy + 7} Q${x + 1} ${fy + 1} ${x + 6} ${fy - 5} Z`;
    return { back: '', front: `<path d="${claw(fx - 12)} ${claw(fx - 3)} ${claw(fx + 6)}" fill="${IVORY}" ${ol(2.2)}/>` };
  },
  horn: (c, a) => {
    const t = topOf(a, 23);
    const d = P`M${t.x - 9} ${t.y + 6} Q${t.x - 12} ${t.y - 6} ${t.x - 14} ${t.y - 19} Q${t.x - 1} ${t.y - 8} ${t.x + 3} ${t.y + 5} Z`;
    return {
      back: '',
      front: `<path d="${d}" fill="${IVORY}" ${ol(3)}/>` +
        `<path d="${P`M${t.x - 10} ${t.y - 3} q4 1 7 -1`}" stroke="${INK}" stroke-width="1.8" fill="none" opacity=".5"/>`,
    };
  },
  tusks: (c, a) => {
    const { x, y } = a.mouth;
    return {
      back: '',
      front: silhouette([
        line(P`M${x + 11} ${y + 3} Q${x + 3} ${y + 7} ${x + 2} ${y - 3}`, IVORY, 4),
        line(P`M${x + 5} ${y + 2} Q${x - 6} ${y + 5} ${Math.max(x - 6, 4)} ${y - 8}`, IVORY, 5),
      ], 4),
    };
  },
  crown: (c, a) => {
    const t = topOf(a);
    const { x } = t, y = t.y + 4;
    return {
      back: '',
      front: `<path d="${P`M${x - 12} ${y} V${y - 12} L${x - 6} ${y - 5} L${x} ${y - 15} L${x + 6} ${y - 5} L${x + 12} ${y - 12} V${y} Z`}" fill="${GOLD}" ${ol()}/>` +
        `<circle cx="${n(x)}" cy="${n(y - 3.5)}" r="2.5" fill="#e53935"/>`,
    };
  },
  crescent: (c, a) => {
    const { x, y } = a.brow;
    return {
      back: '',
      front: `<path d="${P`M${x + 4.5} ${y - 7.8} A9 9 0 1 0 ${x + 4.5} ${y + 7.8} A7.8 7.8 0 0 1 ${x + 4.5} ${y - 7.8} Z`}" fill="#ffe066" ${ol(2.5)}/>`,
    };
  },
  ears: (c, a) => {
    const t = topOf(a);
    const { x, y } = t;
    const ear = (bx1, bx2, tx, ty) => P`M${bx1} ${y + 8} L${tx} ${ty} L${bx2} ${y + 6} Z`;
    const inner = (bx1, bx2, tx, ty) => P`M${bx1 + 2} ${y + 6} L${tx} ${ty + 6} L${bx2 - 2} ${y + 5} Z`;
    return {
      back: `<path d="${ear(x - 17, x - 2, x - 15, y - 16)} ${ear(x + 2, x + 17, x + 14, y - 15)}" fill="${c.main}" ${ol(3)}/>` +
        `<path d="${inner(x - 17, x - 2, x - 14, y - 16)} ${inner(x + 2, x + 17, x + 13, y - 15)}" fill="${c.light}"/>`,
      front: '',
    };
  },
  longears: (c, a) => {
    const t = topOf(a, 29);
    const ear = (cx, cy, rot) => `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="6.5" ry="15" transform="rotate(${rot} ${n(cx)} ${n(cy)})" fill="${c.main}" ${ol(3)}/>` +
      `<ellipse cx="${n(cx)}" cy="${n(cy + 1)}" rx="3" ry="10" transform="rotate(${rot} ${n(cx)} ${n(cy)})" fill="${c.light}"/>`;
    return { back: ear(t.x - 8, t.y - 11, -14) + ear(t.x + 8, t.y - 10, 18), front: '' };
  },
  cap: (c, a) => {
    const { x, r } = a.head;
    const base = Math.min(a.top.y + 9, a.eye.y - a.eye.r - 2);
    const half = r + 7, h = Math.min(r * 0.85, base - 4);
    return {
      back: '',
      front: `<path d="${P`M${x - half} ${base} A${half} ${h} 0 0 1 ${x + half} ${base} Z`}" fill="${c.accent}" ${ol(3)}/>` +
        `<circle cx="${n(x - half * 0.45)}" cy="${n(base - h * 0.4)}" r="3.5" fill="#ffffff"/>` +
        `<circle cx="${n(x + half * 0.05)}" cy="${n(base - h * 0.72)}" r="3.5" fill="#ffffff"/>` +
        `<circle cx="${n(x + half * 0.5)}" cy="${n(base - h * 0.35)}" r="3" fill="#ffffff"/>`,
    };
  },
};

export function drawFeature(name, colors, anchors) {
  const art = FEATURE_ART[name];
  if (!art) throw new Error(`icon-art: no drawing for feature "${name}"`);
  return art(colors, anchors);
}

export function drawFace(colors, anchors, features = []) {
  const { eye, mouth } = anchors;
  let s = `<circle cx="${n(eye.x)}" cy="${n(eye.y)}" r="${n(eye.r)}" fill="${colors.eye}" stroke="${colors.ink}" stroke-width="2"/>` +
    `<circle cx="${n(eye.x - 1.3)}" cy="${n(eye.y + 0.4)}" r="${n(eye.r * 0.58)}" fill="${colors.ink}"/>` +
    `<circle cx="${n(eye.x - 2.2)}" cy="${n(eye.y - 1.2)}" r="${n(eye.r * 0.2)}" fill="${colors.eye}"/>`;
  if (!features.includes('beak')) {
    s += `<path d="M${n(mouth.x)} ${n(mouth.y)} q4 3.5 8 0" stroke="${colors.ink}" stroke-width="2.5" fill="none" stroke-linecap="round"/>`;
  }
  return s;
}

const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function composeIcon({ name, body, features, colors, size = 100 }) {
  const { svg, anchors } = drawBody(body, colors);
  const drawn = features.map((f) => drawFeature(f, colors, anchors));
  const parts = [...drawn.map((d) => d.back), svg, drawFace(colors, anchors, features), ...drawn.map((d) => d.front)];
  return `<svg xmlns="http://www.w3.org/2000/svg" class="sprite" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${escapeAttr(name)}">${parts.join('')}</svg>`;
}
