// Name-based creature icons (npm run icons -- --names). See tools/icon-features.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTestData } from './helpers.js';
import { iconHTML } from '../public/js/sprite.js';
import {
  readIconFeatures, validateIconFeatures, findParts, iconRecipe, parseKeep, nameIconTargets, nameIconSVG,
} from '../tools/icon-features.js';
import { BODIES, FEATURES, composeIcon, iconColors } from '../tools/icon-art.js';

// Creatures (1-based, creatures.json order) whose icons are drawn from their names so far.
// Ticket #16 is done in three parts; widen this as each part lands.
const RANGE = { from: 1, to: 50 };

const data = loadTestData();
const cfg = readIconFeatures();
const inRange = data.creatures.slice(RANGE.from - 1, RANGE.to);

const tiny = (parts, extra = {}) => ({
  features: { mane: 'fur', horn: 'horn', wings: 'wings' },
  bodies: { round: 'ball', serpent: 'snake', bird: 'bird' },
  defaultBody: 'round',
  typeBodies: { flying: 'bird' },
  parts,
  ...extra,
});

// --- The data file ---

test('icon-features.json is valid', () => {
  assert.deepEqual(validateIconFeatures(cfg, data.types.map((t) => t.id)), []);
});

test('icon-features.json mistakes are reported in plain language', () => {
  const errors = validateIconFeatures(
    tiny({ gossa: ['wings2'], coil: ['body:noodle'], Bad: ['mane'], empty: [], two: ['body:round', 'body:bird'] }, { typeBodies: { banana: 'round' } }),
    ['normal', 'flying'],
  );
  const has = (text) => assert.ok(errors.some((e) => e.includes(text)), `expected an error mentioning ${text}, got:\n${errors.join('\n')}`);
  has("icon-features.json: unknown feature 'wings2' for name part 'gossa'");
  has("unknown body 'noodle' for name part 'coil'");
  has('name part "Bad" should be lower case');
  has('name part "empty" needs a list');
  has('more than one body');
  has('unknown type "banana"');
  assert.ok(validateIconFeatures(tiny({}, { defaultBody: 'blob' })).some((e) => e.includes('"defaultBody" is "blob"')));
});

test('every feature and body in icon-features.json has a drawing, and every drawing is listed', () => {
  assert.deepEqual(Object.keys(cfg.features).sort(), [...FEATURES].sort());
  assert.deepEqual(Object.keys(cfg.bodies).sort(), [...BODIES].sort());
  const colors = iconColors(['#7AC74C', '#A33EA1']);
  for (const body of BODIES) {
    for (const f of FEATURES) {
      const svg = composeIcon({ name: 'Probe', body, features: [f], colors });
      assert.ok(!/undefined|NaN/.test(svg), `${body} + ${f} draws "undefined" or "NaN"`);
    }
  }
});

// --- Matching names ---

test('longer name parts win and a letter is used only once', () => {
  const c = tiny({ thorn: ['mane'], horn: ['horn'], rake: ['wings'] });
  assert.deepEqual(findParts(c, 'Thornrake').map((p) => p.part), ['thorn', 'rake']);
  assert.deepEqual(findParts(c, 'Hornick').map((p) => p.part), ['horn']);
  assert.deepEqual(iconRecipe(c, { name: 'Thornrake', types: ['grass'] }).features, ['mane', 'wings']);
});

test('the body comes from a name part, then the first listed type, then the default', () => {
  const c = tiny({ coil: ['body:serpent'], mane: ['mane'] });
  assert.equal(iconRecipe(c, { name: 'Coilmane', types: ['flying'] }).body, 'serpent');
  assert.equal(iconRecipe(c, { name: 'Skymane', types: ['normal', 'flying'] }).body, 'bird');
  assert.equal(iconRecipe(c, { name: 'Mane', types: ['normal'] }).body, 'round');
});

// --- The creatures in range (these need the full name-part list in icon-features.json) ---

test(`every creature ${RANGE.from}-${RANGE.to} gets at least one feature from its name`, () => {
  const missing = inRange.filter((c) => !iconRecipe(cfg, c).features.length).map((c) => c.name);
  assert.deepEqual(missing, [], `no name part with a feature matches: ${missing.join(', ')}`);
});

test(`no two creatures ${RANGE.from}-${RANGE.to} of the same type look the same`, () => {
  const signature = (c) => {
    const r = iconRecipe(cfg, c);
    const col = iconColors(c.types.map((t) => data.typeById[t].color));
    return [r.body, [...r.features].sort().join('+'), col.main, col.accent].join(' / ');
  };
  const clashes = [];
  for (const type of data.types) {
    const seen = new Map();
    for (const c of inRange.filter((x) => x.types.includes(type.id))) {
      const s = signature(c);
      if (seen.has(s)) clashes.push(`${type.id}: ${seen.get(s)} and ${c.name} are both "${s}"`);
      else seen.set(s, c.name);
    }
  }
  assert.deepEqual(clashes, []);
});

// --- Which files the generator may write ---

test('the generator never targets icons of creatures that are no longer in creatures.json', () => {
  const ids = new Set(data.creatures.map((c) => c.id));
  const dir = fileURLToPath(new URL('../public/icons/', import.meta.url));
  const orphans = readdirSync(dir).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).filter((id) => !ids.has(id));
  const { targets } = nameIconTargets(data.creatures);
  for (const c of targets) assert.ok(!orphans.includes(c.id), `${c.id} is an orphan icon`);
  assert.ok(targets.every((c) => ids.has(c.id)));
});

test('the generator skips creatures listed in KEEP and creatures with their own icon', () => {
  const keep = parseKeep('# hand-drawn, do not replace\nbudrake\n\n  shellip.svg   # with a comment\n');
  assert.deepEqual([...keep], ['budrake', 'shellip']);
  const creatures = data.creatures.slice(0, 10).map((c) => (c.id === 'cindrel' ? { ...c, icon: 'icons/cindrel.png' } : c));
  const { targets, skipped } = nameIconTargets(creatures, { from: 1, to: 10, keep });
  const ids = targets.map((c) => c.id);
  for (const id of ['budrake', 'shellip', 'cindrel']) assert.ok(!ids.includes(id), `${id} should be skipped`);
  assert.equal(skipped.length, 3);
  assert.equal(targets.length, 7);
  assert.deepEqual(nameIconTargets(creatures, { from: 2, to: 3 }).targets.map((c) => c.id), [creatures[1].id, creatures[2].id]);
});

// --- The pictures ---

test('icons keep the creature name as alt text and aria-label', () => {
  for (const c of inRange) {
    assert.ok(iconHTML(c, 48).includes(`alt="${c.name}"`));
    const svg = nameIconSVG(data, cfg, c);
    assert.ok(svg.includes('role="img"'));
    assert.ok(svg.includes(`aria-label="${c.name}"`));
  }
});

test('the same creature always gets the same icon, byte for byte', () => {
  for (const c of inRange) assert.equal(nameIconSVG(data, cfg, c), nameIconSVG(data, cfg, { ...c }));
  const args = { name: 'A & B', body: 'beast', features: ['mane', 'horn'], colors: iconColors(['#EE8130']) };
  assert.equal(composeIcon(args), composeIcon({ ...args }));
  assert.ok(composeIcon(args).includes('aria-label="A &amp; B"'));
});
