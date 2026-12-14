// Creates creature icons in public/icons/.
//
//   npm run icons                                fill in missing icons with a placeholder
//   npm run icons -- --force                     regenerate every placeholder
//   npm run icons -- --names                     draw icons from the creatures' names, using
//                                                public/data/icon-features.json
//   npm run icons -- --names --from 1 --to 50    only creatures 1 to 50 (creatures.json order)
//   npm run icons -- --names --dry-run           show what each icon would be made of, write nothing
//
// --names overwrites the existing icons of the creatures in range, except creatures with their
// own "icon" field and ids listed in public/icons/KEEP. Icons of creatures that are no longer
// in creatures.json are never touched.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadTestData } from '../tests/helpers.js';
import { spriteSVG, iconPath } from '../public/js/sprite.js';
import { readIconFeatures, validateIconFeatures, iconRecipe, nameIconTargets, nameIconSVG, parseKeep } from './icon-features.js';

const args = process.argv.slice(2);
const dir = fileURLToPath(new URL('../public/', import.meta.url));

function fail(message) {
  console.error(message);
  process.exit(1);
}

function numberArg(flag, fallback) {
  const i = args.indexOf(flag);
  if (i < 0) return fallback;
  const v = Number(args[i + 1]);
  if (!Number.isInteger(v)) fail(`${flag} needs a whole number after it, for example "${flag} 1".`);
  return v;
}

let data;
try {
  data = loadTestData();
} catch (e) {
  fail(e.message);
}
mkdirSync(dir + 'icons', { recursive: true });
// public/icons/KEEP: icons that no command may overwrite (one creature id per line, # comments).
const keepFile = dir + 'icons/KEEP';
const keep = existsSync(keepFile) ? parseKeep(readFileSync(keepFile, 'utf8')) : new Set();

if (args.includes('--names')) {
  const count = data.creatures.length;
  const from = numberArg('--from', 1);
  const to = numberArg('--to', count);
  if (from < 1 || to > count || from > to) fail(`--from and --to must be between 1 and ${count} (there are ${count} creatures), with --from not above --to.`);

  let cfg;
  try {
    cfg = readIconFeatures();
  } catch (e) {
    fail(e.message);
  }
  const errors = validateIconFeatures(cfg, data.types.map((t) => t.id));
  if (errors.length) fail('icon-features.json has mistakes, no icons were written:\n- ' + errors.join('\n- '));

  const { targets, skipped } = nameIconTargets(data.creatures, { from, to, keep });
  for (const s of skipped) console.log(`skipped ${s.creature.name}: ${s.reason}`);

  const dryRun = args.includes('--dry-run');
  const describe = (c, r) => `${c.name}: ${r.body} body (from ${r.bodyFrom}), ` +
    `${r.features.length ? r.features.join(', ') : 'NO FEATURES'}  [parts: ${r.parts.join(', ') || 'none'}]`;
  if (dryRun) for (const c of targets) console.log(describe(c, iconRecipe(cfg, c)));

  const unmatched = targets.filter((c) => !iconRecipe(cfg, c).features.length);
  if (unmatched.length) {
    fail(`No icons were written. These creatures match no name part with a feature in icon-features.json:\n- ` +
      unmatched.map((c) => `${c.name} (${c.id})`).join('\n- ') +
      `\nAdd a part of each name to "parts", for example "${unmatched[0].name.toLowerCase().slice(0, 4)}": ["horn"].`);
  }

  if (!dryRun) {
    for (const c of targets) {
      writeFileSync(dir + iconPath(c), nameIconSVG(data, cfg, c) + '\n');
      console.log('wrote', iconPath(c), '-', describe(c, iconRecipe(cfg, c)));
    }
  }
  console.log(dryRun ? `${targets.length} icon(s) would be written.` : `${targets.length} icon(s) written.`);
} else {
  const force = args.includes('--force');
  let made = 0;
  for (const c of data.creatures) {
    if (c.icon) continue; // has its own custom file
    if (keep.has(c.id)) continue; // protected by public/icons/KEEP
    const file = dir + iconPath(c);
    if (existsSync(file) && !force) continue;
    writeFileSync(file, spriteSVG(data, c, 100) + '\n');
    made++;
    console.log('wrote', iconPath(c));
  }
  console.log(made ? `${made} icon(s) written.` : 'Every creature already has an icon.');
}
