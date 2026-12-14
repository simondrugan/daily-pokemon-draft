// Name-based creature icons (npm run icons -- --names). See tools/icon-features.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadTestData } from './helpers.js';
import { iconHTML } from '../public/js/sprite.js';
import {
  readIconFeatures, validateIconFeatures, findParts, iconRecipe, parseKeep, nameIconTargets, nameIconSVG, isNameIcon,
} from '../tools/icon-features.js';
import { parseArgs, planNames, planPlaceholders } from '../tools/make-icons.js';
import { BODIES, FEATURES, composeIcon, iconColors } from '../tools/icon-art.js';

// Creatures (1-based, creatures.json order) whose icons are drawn from their names so far.
// Ticket #16 is done in three parts; widen this as each part lands.
const RANGE = { from: 1, to: 50 };

const data = loadTestData();
const cfg = readIconFeatures();
const inRange = data.creatures.slice(RANGE.from - 1, RANGE.to);
const iconDir = fileURLToPath(new URL('../public/icons/', import.meta.url));
const svgFiles = () => readdirSync(iconDir).filter((f) => f.endsWith('.svg'));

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

test('icon-features.json may not have unknown top-level keys', () => {
  assert.deepEqual(validateIconFeatures(tiny({ mane: ['mane'] }, { about: 'a note' })), []);
  const errors = validateIconFeatures(tiny({ mane: ['mane'] }, { part: { horn: ['horn'] } }));
  assert.ok(errors.some((e) => e.includes('icon-features.json: unknown key "part"')), errors.join('\n'));
});

test('every feature and body in icon-features.json must have a drawing in tools/icon-art.js', () => {
  const drawings = { bodies: ['round', 'bird'], features: ['mane', 'horn'] };
  const errors = validateIconFeatures(tiny({ mane: ['mane'] }), null, drawings);
  assert.ok(errors.includes("icon-features.json: feature 'wings' has no drawing in tools/icon-art.js"), errors.join('\n'));
  assert.ok(errors.includes("icon-features.json: body 'serpent' has no drawing in tools/icon-art.js"), errors.join('\n'));
  // Against the real drawings: a made-up feature is caught.
  const real = validateIconFeatures({ ...cfg, features: { ...cfg.features, sparkles: 'glitter' } });
  assert.ok(real.includes("icon-features.json: feature 'sparkles' has no drawing in tools/icon-art.js"), real.join('\n'));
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

// The 48px visual check is done by eye on a contact sheet and recorded in the pull request.
test(`no two creatures ${RANGE.from}-${RANGE.to} of the same type share a body, feature set and colours`, () => {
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

test('--names only plans files for in-range creatures.json ids, never orphans, KEEP or custom icons', () => {
  const ids = new Set(data.creatures.map((c) => c.id));
  // Real orphans: icon files with no creature.
  const orphans = svgFiles().map((f) => f.slice(0, -4)).filter((id) => !ids.has(id));
  // A made-up orphan: drop creature 3 from the data, as if it had been removed from creatures.json.
  const removed = data.creatures[2];
  const custom = data.creatures[4];
  const keepId = data.creatures[6].id;
  const creatures = data.creatures.filter((c) => c !== removed).map((c) => (c === custom ? { ...c, icon: `icons/${c.id}.png` } : c));
  const trimmed = { ...data, creatures };
  const plan = planNames({ data: trimmed, cfg, keep: new Set([keepId]), from: 1, to: 20 });
  const allowed = new Set(creatures.slice(0, 20).map((c) => `icons/${c.id}.svg`));
  const files = plan.writes.map((w) => w.file);
  for (const f of files) assert.ok(allowed.has(f), `${f} is not an in-range creature's icon`);
  for (const id of [...orphans, removed.id, custom.id, keepId]) {
    assert.ok(!files.includes(`icons/${id}.svg`), `${id} should not be written`);
  }
  assert.equal(files.length, 18); // 20 in range, minus the KEEP one and the custom one
  assert.ok(!files.includes(custom.icon));
  // The whole list, with no range: still only creatures.json ids.
  for (const w of planNames({ data, cfg }).writes) assert.ok(ids.has(w.creature.id) && w.file === `icons/${w.creature.id}.svg`);
  assert.throws(() => planNames({ data, cfg, from: 0 }), /between 1 and/);
  assert.throws(() => planNames({ data, cfg, from: 5, to: 4 }), /between 1 and/);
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

test(`committed icons ${RANGE.from}-${RANGE.to} are exactly what --names draws (rerun npm run icons -- --names --from ${RANGE.from} --to ${RANGE.to})`, () => {
  const keep = existsSync(iconDir + 'KEEP') ? parseKeep(readFileSync(iconDir + 'KEEP', 'utf8')) : new Set();
  const stale = [];
  for (const c of inRange) {
    if (c.icon || keep.has(c.id)) continue;
    const text = readFileSync(iconDir + `${c.id}.svg`, 'utf8');
    if (text !== nameIconSVG(data, cfg, c) + '\n') stale.push(c.id);
  }
  assert.deepEqual(stale, []);
});

// --- The icon command's options and what it may overwrite ---

test('icon command options are checked before anything is done', () => {
  assert.deepEqual(parseArgs([]), { names: false, force: false, dryRun: false, from: null, to: null });
  assert.deepEqual(parseArgs(['--names', '--from', '1', '--to=50', '--dry-run']), { names: true, force: false, dryRun: true, from: 1, to: 50 });
  assert.deepEqual(parseArgs(['--names', '--from=51']).from, 51);
  const error = (argv, text) => {
    const r = parseArgs(argv);
    assert.ok(r.error && r.error.includes(text), `${argv.join(' ')}: expected an error mentioning ${text}, got ${JSON.stringify(r)}`);
  };
  error(['--name'], 'Unknown option "--name"');
  error(['--names=yes'], 'Unknown option "--names=yes"');
  error(['names'], 'Unexpected "names"');
  error(['--from', '1'], '--from only works together with --names');
  error(['--to=5'], '--to only works together with --names');
  error(['--dry-run'], '--dry-run only works together with --names');
  error(['--force', '--from', '1', '--to', '2'], '--from, --to only work together with --names');
  error(['--names', '--force'], '--force cannot be used with --names');
  error(['--names', '--from'], '--from needs a whole number');
  error(['--names', '--from', 'x'], '--from needs a whole number');
  error(['--names', '--from=1.5'], '--from needs a whole number');
  error(['--names', '--to', '-3'], '--to needs a whole number');
  error(['--names', '--names'], '--names is given more than once');
  error(['--names', '--from', '1', '--from=2'], '--from is given more than once');
});

test('bad icon command options exit with an error and write nothing', () => {
  const script = fileURLToPath(new URL('../tools/make-icons.js', import.meta.url));
  const snapshot = () => readdirSync(iconDir).map((f) => `${f}:${statSync(iconDir + f).mtimeMs}`).join('|');
  const before = snapshot();
  for (const argv of [['--frobnicate'], ['--from', '1'], ['--dry-run'], ['--names', '--force'], ['--names', '--from', '0'], ['--names', '--to', '99999']]) {
    const r = spawnSync(process.execPath, [script, ...argv], { encoding: 'utf8' });
    assert.notEqual(r.status, 0, `${argv.join(' ')} should fail`);
    assert.ok(r.stderr.trim().length > 0, `${argv.join(' ')} should explain the mistake`);
    assert.ok(!r.stdout.includes('wrote'), `${argv.join(' ')} wrote something`);
  }
  assert.equal(snapshot(), before);
});

test('--force never replaces a name-based icon with a placeholder', () => {
  const c = inRange.find((x) => !x.icon);
  const other = data.creatures.find((x) => x !== c && !x.icon);
  const nameIcon = nameIconSVG(data, cfg, c) + '\n';
  assert.ok(isNameIcon(nameIcon));
  const oldPlaceholder = '<svg xmlns="http://www.w3.org/2000/svg" class="sprite" viewBox="0 0 100 100"></svg>\n';
  const files = { [`icons/${c.id}.svg`]: nameIcon, [`icons/${other.id}.svg`]: oldPlaceholder };
  const readIcon = (f) => files[f] ?? oldPlaceholder;
  const forced = planPlaceholders({ data, cfg, force: true, readIcon });
  const written = forced.writes.map((w) => w.creature.id);
  assert.ok(!written.includes(c.id), 'the name-based icon was replaced');
  assert.ok(written.includes(other.id), 'a placeholder should still be redrawn');
  assert.ok(forced.kept.some((k) => k.creature.id === c.id));
  // An icon drawn from the name without the mark (made before the mark existed) is also kept.
  files[`icons/${c.id}.svg`] = nameIcon.replace(' data-icon="names"', '');
  assert.ok(!planPlaceholders({ data, cfg, force: true, readIcon }).writes.some((w) => w.creature.id === c.id));
  // A name-based icon drawn with older art still carries the mark and is kept.
  files[`icons/${c.id}.svg`] = '<svg data-icon="names" xmlns="http://www.w3.org/2000/svg"><circle/></svg>\n';
  assert.ok(!planPlaceholders({ data, cfg, force: true, readIcon }).writes.some((w) => w.creature.id === c.id));
  // KEEP and custom icons are never planned.
  const keep = new Set([other.id]);
  assert.ok(!planPlaceholders({ data, cfg, force: true, keep, readIcon }).writes.some((w) => w.creature.id === other.id));
  // Without --force only missing files are made.
  const missing = planPlaceholders({ data, readIcon: (f) => (f === `icons/${other.id}.svg` ? null : 'x') });
  assert.deepEqual(missing.writes.map((w) => w.creature.id), [other.id]);
});
