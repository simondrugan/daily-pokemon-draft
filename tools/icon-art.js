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

// --- Bodies ---

const BODY_ART = {
  round(c) {
    return {
      svg: `<ellipse cx="38" cy="84" rx="9" ry="5" fill="${c.dark}"/><ellipse cx="64" cy="84" rx="9" ry="5" fill="${c.dark}"/>` +
        `<ellipse cx="50" cy="60" rx="29" ry="26" fill="${c.main}"/><ellipse cx="46" cy="69" rx="17" ry="12" fill="${c.light}" opacity=".7"/>`,
      anchors: { head: { x: 42, y: 52, r: 22 }, top: { x: 46, y: 34 }, brow: { x: 36, y: 42 }, eye: { x: 36, y: 50, r: 5 },
        mouth: { x: 26, y: 60 }, back: { x: 60, y: 36 }, tail: { x: 78, y: 66 }, feet: { x: 34, y: 86 } },
    };
  },
  beast(c) {
    const legs = [30, 42, 64, 76].map((x) => `<rect x="${x - 4}" y="66" width="8" height="20" rx="4" fill="${c.dark}"/>`).join('');
    return {
      svg: legs + `<ellipse cx="56" cy="62" rx="28" ry="16" fill="${c.main}"/><ellipse cx="54" cy="69" rx="18" ry="7" fill="${c.light}" opacity=".7"/>` +
        `<circle cx="30" cy="44" r="16" fill="${c.main}"/>`,
      anchors: { head: { x: 30, y: 44, r: 16 }, top: { x: 32, y: 29 }, brow: { x: 24, y: 36 }, eye: { x: 24, y: 42, r: 4 },
        mouth: { x: 16, y: 50 }, back: { x: 60, y: 47 }, tail: { x: 83, y: 58 }, feet: { x: 26, y: 87 } },
    };
  },
  serpent(c) {
    return {
      svg: `<ellipse cx="58" cy="76" rx="30" ry="13" fill="${c.dark}"/><ellipse cx="56" cy="72" rx="28" ry="11" fill="${c.main}"/>` +
        `<path d="M70 70 Q74 52 54 54 Q36 56 32 40" stroke="${c.main}" stroke-width="16" fill="none" stroke-linecap="round"/>` +
        `<path d="M84 76 q10 -2 10 -12" stroke="${c.main}" stroke-width="6" fill="none" stroke-linecap="round"/>` +
        `<circle cx="32" cy="36" r="14" fill="${c.main}"/><ellipse cx="54" cy="76" rx="18" ry="4" fill="${c.light}" opacity=".7"/>`,
      anchors: { head: { x: 32, y: 36, r: 14 }, top: { x: 34, y: 23 }, brow: { x: 27, y: 29 }, eye: { x: 27, y: 34, r: 4 },
        mouth: { x: 19, y: 41 }, back: { x: 62, y: 52 }, tail: { x: 94, y: 64 }, feet: { x: 34, y: 84 } },
    };
  },
  bird(c) {
    return {
      svg: `<path d="M68 68 l20 10 l-4 -12 z" fill="${c.dark}"/>` +
        `<path d="M48 80 v8 m10 -8 v8" stroke="${c.dark}" stroke-width="3" stroke-linecap="round"/>` +
        `<ellipse cx="54" cy="60" rx="20" ry="23" fill="${c.main}"/><ellipse cx="50" cy="66" rx="12" ry="14" fill="${c.light}" opacity=".7"/>` +
        `<circle cx="40" cy="34" r="14" fill="${c.main}"/>`,
      anchors: { head: { x: 40, y: 34, r: 14 }, top: { x: 42, y: 21 }, brow: { x: 35, y: 27 }, eye: { x: 35, y: 32, r: 4 },
        mouth: { x: 27, y: 37 }, back: { x: 64, y: 44 }, tail: { x: 86, y: 74 }, feet: { x: 48, y: 88 } },
    };
  },
  bug(c) {
    const legs = [36, 46, 56].map((x) => `<path d="M${x} 62 l-6 16" stroke="${c.dark}" stroke-width="3" stroke-linecap="round"/>`).join('');
    return {
      svg: legs + `<ellipse cx="68" cy="60" rx="21" ry="15" fill="${c.main}"/>` +
        `<path d="M62 47 v26 M72 46 v28" stroke="${c.dark}" stroke-width="2" opacity=".5"/>` +
        `<circle cx="46" cy="58" r="11" fill="${c.main}"/><circle cx="27" cy="52" r="13" fill="${c.main}"/>`,
      anchors: { head: { x: 27, y: 52, r: 13 }, top: { x: 29, y: 40 }, brow: { x: 22, y: 45 }, eye: { x: 22, y: 50, r: 4 },
        mouth: { x: 14, y: 56 }, back: { x: 50, y: 46 }, tail: { x: 89, y: 62 }, feet: { x: 30, y: 78 } },
    };
  },
};

export function drawBody(body, colors) {
  const art = BODY_ART[body];
  if (!art) throw new Error(`icon-art: no drawing for body "${body}"`);
  return art(colors);
}

// --- Features ---

const FLAME = '#ffb347';
const GOLD = '#f2c94c';
const IVORY = '#fff8e1';
const flame = (x, y, h) => `<path d="M${n(x)} ${n(y)} q${n(-h * 0.45)} ${n(-h * 0.5)} 0 ${n(-h)} q${n(h * 0.45)} ${n(h * 0.5)} 0 ${n(h)} z" fill="${FLAME}" stroke="#e8642c" stroke-width="1.5"/>`;

const FEATURE_ART = {
  embers: (c, a) => ({ back: flame(a.back.x - 10, a.back.y + 4, 14) + flame(a.back.x, a.back.y + 2, 18) + flame(a.back.x + 10, a.back.y + 6, 12), front: '' }),
  flametail: (c, a) => ({
    back: `<path d="M${n(a.tail.x - 6)} ${n(a.tail.y)} q10 0 12 -14" stroke="${c.dark}" stroke-width="5" fill="none" stroke-linecap="round"/>` + flame(a.tail.x + 6, a.tail.y - 12, 16),
    front: '',
  }),
  mane: (c, a) => {
    const pts = [];
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const r = a.head.r * (i % 2 ? 1.2 : 1.5);
      pts.push(`${n(a.head.x + 3 + Math.cos(ang) * r)},${n(a.head.y + Math.sin(ang) * r)}`);
    }
    return { back: `<polygon points="${pts.join(' ')}" fill="${c.accent}"/>`, front: '' };
  },
  bud: (c, a) => ({
    back: `<ellipse cx="${n(a.back.x)}" cy="${n(a.back.y - 6)}" rx="10" ry="13" fill="${c.accent}"/><path d="M${n(a.back.x)} ${n(a.back.y - 19)} v12" stroke="${c.dark}" stroke-width="2"/>`,
    front: '',
  }),
  bloom: (c, a) => {
    let s = '';
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI / 2 + (i / 5) * Math.PI * 2;
      s += `<circle cx="${n(a.back.x + Math.cos(ang) * 9)}" cy="${n(a.back.y - 8 + Math.sin(ang) * 9)}" r="7" fill="${c.accent}"/>`;
    }
    return { back: s + `<circle cx="${n(a.back.x)}" cy="${n(a.back.y - 8)}" r="5" fill="${GOLD}"/>`, front: '' };
  },
  spikes: (c, a) => {
    let s = '';
    for (let i = -2; i <= 2; i++) {
      const x = a.back.x + i * 8, y = a.back.y + 4 + Math.abs(i) * 2, h = 13 - Math.abs(i) * 2;
      s += `<path d="M${n(x - 5)} ${n(y)} l5 ${n(-h)} l5 ${n(h)} z" fill="${c.accent}"/>`;
    }
    return { back: s, front: '' };
  },
  shell: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.back.x - 20)} ${n(a.back.y + 14)} a20 17 0 0 1 40 0 z" fill="${c.accent}" stroke="${c.dark}" stroke-width="2"/>` +
      `<path d="M${n(a.back.x)} ${n(a.back.y - 3)} v17 M${n(a.back.x - 10)} ${n(a.back.y + 1)} l4 13 M${n(a.back.x + 10)} ${n(a.back.y + 1)} l-4 13" stroke="${c.dark}" stroke-width="1.5"/>`,
  }),
  fins: (c, a) => ({
    back: `<path d="M${n(a.back.x - 8)} ${n(a.back.y + 4)} q6 -18 18 -14 q-6 6 -4 16 z" fill="${c.accent}"/>` +
      `<path d="M${n(a.tail.x - 4)} ${n(a.tail.y)} l14 -12 l-2 12 l2 12 z" fill="${c.accent}"/>`,
    front: '',
  }),
  crest: (c, a) => ({
    back: [0, 1, 2].map((i) => `<path d="M${n(a.top.x - 2 + i * 3)} ${n(a.top.y + 3)} q${4 + i * 4} -${10 + i * 2} ${12 + i * 4} -${8 - i}" stroke="${c.accent}" stroke-width="4" fill="none" stroke-linecap="round"/>`).join(''),
    front: '',
  }),
  wings: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.back.x - 14)} ${n(a.back.y + 8)} q18 -10 30 2 q-6 4 -4 8 q-6 2 -6 8 q-12 0 -20 -18 z" fill="${c.accent}" stroke="${c.dark}" stroke-width="1.5"/>`,
  }),
  gauzewings: (c, a) => ({
    back: `<ellipse cx="${n(a.back.x + 4)}" cy="${n(a.back.y - 12)}" rx="16" ry="9" transform="rotate(-30 ${n(a.back.x + 4)} ${n(a.back.y - 12)})" fill="#ffffff" fill-opacity=".6" stroke="${c.dark}" stroke-width="1.5"/>` +
      `<ellipse cx="${n(a.back.x + 14)}" cy="${n(a.back.y - 6)}" rx="13" ry="7" transform="rotate(-10 ${n(a.back.x + 14)} ${n(a.back.y - 6)})" fill="#ffffff" fill-opacity=".6" stroke="${c.dark}" stroke-width="1.5"/>`,
    front: '',
  }),
  batwings: (c, a) => ({
    back: `<path d="M${n(a.back.x - 6)} ${n(a.back.y + 6)} l8 -26 l24 8 q-6 4 -4 10 q-6 0 -6 8 q-6 -2 -8 6 z" fill="${c.dark}" stroke="${c.ink}" stroke-width="1"/>`,
    front: '',
  }),
  antennae: (c, a) => ({
    back: `<path d="M${n(a.top.x - 4)} ${n(a.top.y + 2)} q-6 -12 -12 -14 M${n(a.top.x + 2)} ${n(a.top.y + 2)} q0 -12 6 -16" stroke="${c.dark}" stroke-width="2.5" fill="none"/>` +
      `<circle cx="${n(a.top.x - 16)}" cy="${n(a.top.y - 12)}" r="3.5" fill="${c.accent}"/><circle cx="${n(a.top.x + 8)}" cy="${n(a.top.y - 14)}" r="3.5" fill="${c.accent}"/>`,
    front: '',
  }),
  stinger: (c, a) => ({ back: `<path d="M${n(a.tail.x - 8)} ${n(a.tail.y - 6)} l18 6 l-18 6 z" fill="${c.ink}"/>`, front: '' }),
  beak: (c, a) => ({ back: '', front: `<path d="M${n(a.mouth.x + 4)} ${n(a.mouth.y - 5)} l-14 5 l14 5 z" fill="${GOLD}" stroke="#b8860b" stroke-width="1"/>` }),
  fangs: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.mouth.x + 2)} ${n(a.mouth.y)} l2 6 l2 -6 z M${n(a.mouth.x + 8)} ${n(a.mouth.y + 1)} l2 6 l2 -6 z" fill="#ffffff" stroke="${c.ink}" stroke-width=".8"/>`,
  }),
  bolt: (c, a) => ({
    back: `<path d="M${n(a.tail.x - 8)} ${n(a.tail.y)} l10 -10 l-4 -2 l12 -12 l-6 12 l4 2 l-12 14 z" fill="${GOLD}" stroke="${c.dark}" stroke-width="1.5"/>`,
    front: '',
  }),
  claws: (c, a) => ({
    back: '',
    front: [0, 4, 8].map((d) => `<path d="M${n(a.feet.x - 8 + d)} ${n(a.feet.y - 2)} l-3 5 l4 -1 z" fill="${IVORY}" stroke="${c.ink}" stroke-width=".8"/>`).join(''),
  }),
  horn: (c, a) => ({ back: '', front: `<path d="M${n(a.top.x - 8)} ${n(a.top.y + 4)} l-2 -18 l10 16 z" fill="${IVORY}" stroke="${c.dark}" stroke-width="1.5"/>` }),
  tusks: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.mouth.x + 4)} ${n(a.mouth.y + 2)} q-8 2 -8 -8" stroke="${IVORY}" stroke-width="3.5" fill="none" stroke-linecap="round"/>` +
      `<path d="M${n(a.mouth.x + 10)} ${n(a.mouth.y + 3)} q-6 3 -7 -6" stroke="${IVORY}" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  }),
  crown: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.top.x - 9)} ${n(a.top.y + 3)} v-10 l4.5 5 l4.5 -8 l4.5 8 l4.5 -5 v10 z" fill="${GOLD}" stroke="#b8860b" stroke-width="1"/>`,
  }),
  crescent: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.brow.x + 2)} ${n(a.brow.y - 6)} a6 6 0 1 0 0 10 a4.5 4.5 0 1 1 0 -10 z" fill="#fff6c2" stroke="${c.dark}" stroke-width=".8"/>`,
  }),
  ears: (c, a) => ({
    back: `<path d="M${n(a.top.x - 12)} ${n(a.top.y + 6)} l-2 -18 l12 10 z M${n(a.top.x + 4)} ${n(a.top.y + 4)} l6 -16 l6 14 z" fill="${c.main}" stroke="${c.dark}" stroke-width="1.5"/>`,
    front: '',
  }),
  longears: (c, a) => ({
    back: `<ellipse cx="${n(a.top.x - 4)}" cy="${n(a.top.y - 10)}" rx="5" ry="16" transform="rotate(-20 ${n(a.top.x - 4)} ${n(a.top.y - 10)})" fill="${c.main}" stroke="${c.dark}" stroke-width="1.5"/>` +
      `<ellipse cx="${n(a.top.x + 8)}" cy="${n(a.top.y - 8)}" rx="5" ry="15" transform="rotate(15 ${n(a.top.x + 8)} ${n(a.top.y - 8)})" fill="${c.main}" stroke="${c.dark}" stroke-width="1.5"/>`,
    front: '',
  }),
  cap: (c, a) => ({
    back: '',
    front: `<path d="M${n(a.head.x - a.head.r - 6)} ${n(a.top.y + 8)} a${n(a.head.r + 6)} ${n(a.head.r * 0.8)} 0 0 1 ${n(2 * a.head.r + 12)} 0 z" fill="${c.accent}" stroke="${c.dark}" stroke-width="1.5"/>` +
      `<circle cx="${n(a.head.x - 6)}" cy="${n(a.top.y)}" r="3" fill="#ffffff"/><circle cx="${n(a.head.x + 6)}" cy="${n(a.top.y - 3)}" r="2.5" fill="#ffffff"/>`,
  }),
};

export function drawFeature(name, colors, anchors) {
  const art = FEATURE_ART[name];
  if (!art) throw new Error(`icon-art: no drawing for feature "${name}"`);
  return art(colors, anchors);
}

export function drawFace(colors, anchors, features = []) {
  const { eye, mouth } = anchors;
  let s = `<circle cx="${n(eye.x)}" cy="${n(eye.y)}" r="${n(eye.r)}" fill="${colors.eye}"/><circle cx="${n(eye.x - 1)}" cy="${n(eye.y)}" r="${n(eye.r * 0.55)}" fill="${colors.ink}"/>`;
  if (!features.includes('beak')) {
    s += `<path d="M${n(mouth.x)} ${n(mouth.y)} q4 3 8 0" stroke="${colors.ink}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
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
