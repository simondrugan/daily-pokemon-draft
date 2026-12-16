// Reads and checks public/data/icon-features.json and turns a creature name into icon features.
// Used by tools/make-icons.js (npm run icons -- --names) and by tests/icons.test.js.
// The game does not load this file at runtime.
//
// How a name becomes an icon:
//   1. The name is lower-cased and searched for every key in "parts". Longer parts are tried
//      first and a letter is only used once, so in "thornrake" the part "thorn" wins over "horn".
//   2. The matches are read left to right. Every feature they list is added (no duplicates).
//   3. The body comes from the first match (left to right) that lists "body:<name>". If none
//      does, it is "typeBodies" of the creature's first type that is listed there, and if no
//      type is listed, "defaultBody".
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { composeIcon, iconColors, BODIES, FEATURES } from './icon-art.js';

const FILE = 'icon-features.json';
export const ICON_FEATURES_PATH = fileURLToPath(new URL('../public/data/icon-features.json', import.meta.url));

export function readIconFeatures(path = ICON_FEATURES_PATH) {
  const text = readFileSync(path, 'utf8');
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${FILE} is not valid JSON: ${e.message}`);
  }
}

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const NAME = /^[a-z][a-z0-9-]*$/;
const PART = /^[a-z]+$/;

// The top-level keys the file may have. "about" is a free-text note for the owner.
export const ICON_FEATURES_KEYS = ['about', 'features', 'bodies', 'defaultBody', 'typeBodies', 'parts'];

// Marks an SVG as a name-based icon, so `npm run icons -- --force` knows not to replace it
// with a placeholder. Added to the <svg> tag by nameIconSVG.
export const NAME_ICON_MARK = 'data-icon="names"';

// Returns a list of plain-language mistakes (empty when the file is fine).
// typeIds (optional) is the list of type ids from types.json, to check "typeBodies".
// drawings lists the bodies and features tools/icon-art.js can draw; every body and feature in
// the file must be one of them.
export function validateIconFeatures(cfg, typeIds = null, drawings = { bodies: BODIES, features: FEATURES }) {
  const errors = [];
  if (!isObject(cfg)) return [`${FILE}: the file must be an object with "features", "bodies" and "parts"`];
  for (const key of Object.keys(cfg)) {
    if (!ICON_FEATURES_KEYS.includes(key)) {
      errors.push(`${FILE}: unknown key "${key}" at the top of the file (allowed keys: ${ICON_FEATURES_KEYS.join(', ')})`);
    }
  }
  for (const key of ['features', 'bodies', 'parts']) {
    if (!isObject(cfg[key])) errors.push(`${FILE}: "${key}" is missing or is not a { "name": ... } list`);
  }
  if (cfg.about !== undefined && typeof cfg.about !== 'string') errors.push(`${FILE}: "about" must be text in quotes`);
  if (errors.length) return errors;

  for (const name of Object.keys(cfg.features)) {
    if (!drawings.features.includes(name)) errors.push(`${FILE}: feature '${name}' has no drawing in tools/icon-art.js`);
  }
  for (const name of Object.keys(cfg.bodies)) {
    if (!drawings.bodies.includes(name)) errors.push(`${FILE}: body '${name}' has no drawing in tools/icon-art.js`);
  }

  for (const [section, label] of [['features', 'feature'], ['bodies', 'body']]) {
    for (const [name, meaning] of Object.entries(cfg[section])) {
      if (!NAME.test(name)) errors.push(`${FILE}: ${label} name "${name}" should be lower case letters, digits or "-"`);
      if (typeof meaning !== 'string' || !meaning.trim()) errors.push(`${FILE}: ${label} "${name}" needs a short description of what it looks like`);
    }
  }
  for (const name of Object.keys(cfg.features)) {
    if (cfg.bodies[name] !== undefined) errors.push(`${FILE}: "${name}" is both a feature and a body; give them different names`);
  }
  if (!Object.keys(cfg.bodies).length) errors.push(`${FILE}: "bodies" needs at least one body shape`);

  const body = (b) => typeof b === 'string' && cfg.bodies[b] !== undefined;
  if (!body(cfg.defaultBody)) errors.push(`${FILE}: "defaultBody" is "${cfg.defaultBody}", which is not one of the bodies (${Object.keys(cfg.bodies).join(', ')})`);
  if (cfg.typeBodies !== undefined) {
    if (!isObject(cfg.typeBodies)) errors.push(`${FILE}: "typeBodies" must be a { "type": "body" } list`);
    else {
      for (const [type, b] of Object.entries(cfg.typeBodies)) {
        if (typeIds && !typeIds.includes(type)) errors.push(`${FILE}: typeBodies lists unknown type "${type}"`);
        if (!body(b)) errors.push(`${FILE}: typeBodies gives type "${type}" unknown body "${b}"`);
      }
    }
  }

  for (const [part, list] of Object.entries(cfg.parts)) {
    if (!PART.test(part)) {
      errors.push(`${FILE}: name part "${part}" should be lower case letters only (it is matched against the lower-cased name)`);
    }
    if (!Array.isArray(list) || !list.length) {
      errors.push(`${FILE}: name part "${part}" needs a list with at least one feature, for example ["mane"]`);
      continue;
    }
    let bodies = 0;
    const seen = new Set();
    for (const item of list) {
      if (typeof item !== 'string') {
        errors.push(`${FILE}: name part "${part}" lists ${JSON.stringify(item)}, which is not a feature name in quotes`);
      } else if (item.startsWith('body:')) {
        bodies++;
        if (!body(item.slice(5))) errors.push(`${FILE}: unknown body '${item.slice(5)}' for name part '${part}' (bodies are: ${Object.keys(cfg.bodies).join(', ')})`);
      } else if (cfg.features[item] === undefined) {
        errors.push(`${FILE}: unknown feature '${item}' for name part '${part}'`);
      }
      if (seen.has(item)) errors.push(`${FILE}: name part "${part}" lists "${item}" twice`);
      seen.add(item);
    }
    if (bodies > 1) errors.push(`${FILE}: name part "${part}" lists more than one body; a part can set at most one`);
  }
  return errors;
}

// Finds the known parts in a name. Returns them left to right as [{ part, at }].
export function findParts(cfg, name) {
  const lower = name.toLowerCase();
  const keys = Object.keys(cfg.parts).sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
  const used = new Array(lower.length).fill(false);
  const found = [];
  for (const part of keys) {
    let from = 0;
    for (;;) {
      const at = lower.indexOf(part, from);
      if (at < 0) break;
      let free = true;
      for (let i = at; i < at + part.length; i++) if (used[i]) free = false;
      if (free) {
        for (let i = at; i < at + part.length; i++) used[i] = true;
        found.push({ part, at });
        from = at + part.length;
      } else {
        from = at + 1;
      }
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

// What a creature's icon is made of: { parts, features, body, bodyFrom }.
// bodyFrom says where the body came from: 'part', 'type' or 'default'.
export function iconRecipe(cfg, creature) {
  const parts = findParts(cfg, creature.name);
  const features = [];
  let body = null;
  for (const { part } of parts) {
    for (const item of cfg.parts[part]) {
      if (item.startsWith('body:')) {
        if (!body) body = item.slice(5);
      } else if (!features.includes(item)) {
        features.push(item);
      }
    }
  }
  let bodyFrom = 'part';
  if (!body) {
    const type = (creature.types || []).find((t) => cfg.typeBodies && cfg.typeBodies[t]);
    body = type ? cfg.typeBodies[type] : cfg.defaultBody;
    bodyFrom = type ? 'type' : 'default';
  }
  return { parts: parts.map((p) => p.part), features, body, bodyFrom };
}

// Reads public/icons/KEEP: one creature id per line; blank lines and "#" comments are ignored.
export function parseKeep(text) {
  const ids = new Set();
  for (const line of (text || '').split(/\r?\n/)) {
    const id = line.replace(/#.*/, '').trim();
    if (id) ids.add(id.replace(/\.svg$/, ''));
  }
  return ids;
}

// Which creatures --names may write an icon for. from/to are 1-based positions in
// creatures.json, both included. Leaves out creatures with their own "icon" field and ids in
// KEEP. Only creatures in creatures.json are ever listed, so icons of removed creatures are
// never touched. Returns { targets, skipped: [{ creature, reason }] }.
export function nameIconTargets(creatures, { from = 1, to = creatures.length, keep = new Set() } = {}) {
  const targets = [];
  const skipped = [];
  creatures.slice(from - 1, to).forEach((c) => {
    if (c.icon) skipped.push({ creature: c, reason: `has its own picture (${c.icon})` });
    else if (keep.has(c.id)) skipped.push({ creature: c, reason: 'is listed in public/icons/KEEP' });
    else targets.push(c);
  });
  return { targets, skipped };
}

// The full SVG for a creature's name-based icon. data is the loaded game data (buildData).
export function nameIconSVG(data, cfg, creature, size = 100) {
  const { features, body } = iconRecipe(cfg, creature);
  const colors = iconColors(creature.types.map((t) => data.typeById[t].color));
  return composeIcon({ name: creature.name, body, features, colors, size }).replace(/^<svg /, `<svg ${NAME_ICON_MARK} `);
}

// True when an icon file's text is a name-based icon (made by --names).
export const isNameIcon = (text) => typeof text === 'string' && text.startsWith('<svg ') &&
  text.slice(0, text.indexOf('>')).includes(NAME_ICON_MARK);
