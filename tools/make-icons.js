// Creates creature icons in public/icons/.
//
//   npm run icons                                fill in missing icons with a placeholder
//   npm run icons -- --force                     redraw every placeholder icon (see below)
//   npm run icons -- --names                     draw icons from the creatures' names, using
//                                                public/data/icon-features.json
//   npm run icons -- --names --from 1 --to 50    only creatures 1 to 50 (creatures.json order);
//                                                "--from=1 --to=50" works too
//   npm run icons -- --names --dry-run           show what each icon would be made of, write nothing
//
// What each command may overwrite:
// - Nothing ever touches creatures with their own "icon" field, ids listed in public/icons/KEEP,
//   or icons of creatures that are no longer in creatures.json.
// - Plain `npm run icons` only creates icons that are missing.
// - --names overwrites the icons of the creatures in range.
// - --force (without --names) overwrites existing icons with placeholders, EXCEPT name-based
//   icons: a file is left alone when its <svg> tag carries data-icon="names" (every icon made by
//   --names does) or when it is exactly the creature's name-based icon. To protect hand-drawn
//   art, list it in public/icons/KEEP.
//
// --from, --to and --dry-run only work with --names; --force cannot be combined with --names.
// An unknown option or a mistake in the options stops the command before anything is written.
// Every icon is drawn first and files are only written when all of them could be drawn.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadTestData } from '../tests/helpers.js';
import { spriteSVG, iconPath } from '../public/js/sprite.js';
import {
  readIconFeatures, validateIconFeatures, iconRecipe, nameIconTargets, nameIconSVG, parseKeep,
  isNameIcon, NAME_ICON_MARK,
} from './icon-features.js';

const USAGE = `Usage:
  npm run icons
  npm run icons -- --force
  npm run icons -- --names [--from N] [--to N] [--dry-run]`;

// Reads the command-line options. Returns { names, force, dryRun, from, to } (from/to are
// null when not given) or { error } with a plain-language message.
export function parseArgs(argv) {
  const opts = { names: false, force: false, dryRun: false, from: null, to: null };
  const seen = new Set();
  const once = (flag) => {
    if (seen.has(flag)) throw new Error(`${flag} is given more than once.`);
    seen.add(flag);
  };
  const whole = (flag, text) => {
    if (text === undefined || !/^\d+$/.test(text)) {
      throw new Error(`${flag} needs a whole number, for example "${flag} 1" or "${flag}=1".`);
    }
    return Number(text);
  };
  try {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i];
      const eq = arg.indexOf('=');
      const flag = arg.startsWith('--') && eq > 0 ? arg.slice(0, eq) : arg;
      if (flag === '--from' || flag === '--to') {
        once(flag);
        const value = eq > 0 && arg.startsWith('--') ? arg.slice(eq + 1) : argv[++i];
        opts[flag.slice(2)] = whole(flag, value);
      } else if (['--names', '--force', '--dry-run'].includes(arg)) {
        once(arg);
        opts[{ '--names': 'names', '--force': 'force', '--dry-run': 'dryRun' }[arg]] = true;
      } else if (arg.startsWith('-')) {
        throw new Error(`Unknown option "${arg}". The options are --names, --force, --from, --to and --dry-run.`);
      } else {
        throw new Error(`Unexpected "${arg}". Options start with "--", for example --names.`);
      }
    }
    if (!opts.names) {
      const needNames = ['--from', '--to', '--dry-run'].filter((f) => seen.has(f));
      if (needNames.length) throw new Error(`${needNames.join(', ')} only work${needNames.length > 1 ? '' : 's'} together with --names.`);
    }
    if (opts.names && opts.force) throw new Error('--force cannot be used with --names (--names already redraws the icons in range).');
  } catch (e) {
    return { error: e.message };
  }
  return opts;
}

// Plans `--names`: which files would be written and what goes in them. Draws every icon before
// returning, so a drawing error stops the command before anything is written.
// Returns { writes: [{ creature, file, svg, recipe }], skipped, unmatched } or throws with a
// plain-language message when --from/--to are out of range.
export function planNames({ data, cfg, keep = new Set(), from = null, to = null }) {
  const count = data.creatures.length;
  const lo = from ?? 1;
  const hi = to ?? count;
  if (lo < 1 || hi > count || lo > hi) {
    throw new Error(`--from and --to must be between 1 and ${count} (there are ${count} creatures), with --from not above --to.`);
  }
  const { targets, skipped } = nameIconTargets(data.creatures, { from: lo, to: hi, keep });
  const writes = targets.map((c) => ({ creature: c, file: iconPath(c), recipe: iconRecipe(cfg, c), svg: nameIconSVG(data, cfg, c) + '\n' }));
  const unmatched = writes.filter((w) => !w.recipe.features.length).map((w) => w.creature);
  return { writes, skipped, unmatched };
}

// Plans the placeholder commands (no --names). readIcon(path) returns the current file text or
// null when there is none. cfg (icon-features.json) is only needed with force, to recognise
// name-based icons. Returns { writes: [{ creature, file, svg }], kept: [{ creature, reason }] }.
export function planPlaceholders({ data, keep = new Set(), force = false, cfg = null, readIcon }) {
  const writes = [];
  const kept = [];
  for (const c of data.creatures) {
    if (c.icon) continue; // has its own custom file
    if (keep.has(c.id)) continue; // protected by public/icons/KEEP
    const file = iconPath(c);
    const text = readIcon(file);
    if (text !== null && !force) continue;
    if (text !== null && force) {
      let nameIcon = isNameIcon(text);
      if (!nameIcon && cfg) {
        const fresh = nameIconSVG(data, cfg, c) + '\n';
        nameIcon = text === fresh || text === fresh.replace(` ${NAME_ICON_MARK}`, '');
      }
      if (nameIcon) {
        kept.push({ creature: c, reason: 'has a name-based icon (redraw it with --names instead)' });
        continue;
      }
    }
    writes.push({ creature: c, file, svg: spriteSVG(data, c, 100) + '\n' });
  }
  return { writes, kept };
}

function loadFeatures(data) {
  const cfg = readIconFeatures();
  const errors = validateIconFeatures(cfg, data.types.map((t) => t.id));
  if (errors.length) throw new Error('icon-features.json has mistakes, no icons were written:\n- ' + errors.join('\n- '));
  return cfg;
}

const describe = (c, r) => `${c.name}: ${r.body} body (from ${r.bodyFrom}), ` +
  `${r.features.length ? r.features.join(', ') : 'NO FEATURES'}  [parts: ${r.parts.join(', ') || 'none'}]`;

function main(argv) {
  const fail = (message) => {
    console.error(message);
    process.exit(1);
  };
  const opts = parseArgs(argv);
  if (opts.error) fail(`${opts.error}\nNo icons were written.\n\n${USAGE}`);

  const dir = fileURLToPath(new URL('../public/', import.meta.url));
  let data;
  try {
    data = loadTestData();
  } catch (e) {
    fail(e.message);
  }
  // public/icons/KEEP: icons that no command may overwrite (one creature id per line, # comments).
  const keepFile = dir + 'icons/KEEP';
  const keep = existsSync(keepFile) ? parseKeep(readFileSync(keepFile, 'utf8')) : new Set();
  const write = (writes, show) => {
    if (!writes.length) return;
    mkdirSync(dir + 'icons', { recursive: true });
    for (const w of writes) {
      writeFileSync(dir + w.file, w.svg);
      console.log('wrote', w.file + (show ? ' - ' + show(w) : ''));
    }
  };

  if (opts.names) {
    let plan;
    try {
      plan = planNames({ data, cfg: loadFeatures(data), keep, from: opts.from, to: opts.to });
    } catch (e) {
      fail(e.message);
    }
    for (const s of plan.skipped) console.log(`skipped ${s.creature.name}: ${s.reason}`);
    if (opts.dryRun) for (const w of plan.writes) console.log(describe(w.creature, w.recipe));
    if (plan.unmatched.length) {
      const example = plan.unmatched[0].name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 4);
      fail(`No icons were written. These creatures match no name part with a feature in icon-features.json:\n- ` +
        plan.unmatched.map((c) => `${c.name} (${c.id})`).join('\n- ') +
        `\nAdd a part of each name to "parts", for example "${example}": ["horn"].`);
    }
    if (!opts.dryRun) write(plan.writes, (w) => describe(w.creature, w.recipe));
    const n = plan.writes.length;
    console.log(opts.dryRun ? `${n} icon(s) would be written.` : `${n} icon(s) written.`);
  } else {
    let cfg = null;
    if (opts.force) {
      try {
        cfg = loadFeatures(data);
      } catch (e) {
        fail(`${e.message}\n(--force reads it to recognise name-based icons, which it must not replace.)`);
      }
    }
    const readIcon = (file) => (existsSync(dir + file) ? readFileSync(dir + file, 'utf8') : null);
    const plan = planPlaceholders({ data, keep, force: opts.force, cfg, readIcon });
    if (plan.kept.length) console.log(`left ${plan.kept.length} name-based icon(s) alone.`);
    write(plan.writes);
    const n = plan.writes.length;
    console.log(n ? `${n} icon(s) written.` : 'Every creature already has an icon.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
