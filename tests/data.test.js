import test from 'node:test';
import assert from 'node:assert/strict';
import { readRaw, loadTestData, readFixtureRaw, loadFixtureData } from './helpers.js';
import { validate, effectiveness, describeMove, UNSUPPORTED, isAttack, isSupportedEffect, hasHighCrit, STATUSES, STAGE_KEYS } from '../public/js/data.js';

// --- Checks on the shipped game data (public/data/) ---

test('the shipped config files are valid', () => {
  assert.deepEqual(validate(readRaw()), []);
});

// A type may be strong against nothing (the owner's chart has "normal" like that),
// but every type must have at least one weakness so no creature is unbeatable.
test('every type in the shipped data has at least one weakness', () => {
  const data = loadTestData();
  for (const t of data.types) {
    assert.ok(data.types.some((a) => effectiveness(data, a.id, [t.id]) > 1), `${t.id} has no weakness`);
  }
});

test('every shipped move can be described without "undefined"', () => {
  const data = loadTestData();
  for (const m of data.moves) {
    const text = describeMove(m);
    assert.equal(typeof text, 'string');
    assert.ok(!text.includes('undefined'), `${m.id}: "${text}"`);
  }
});

test('every shipped creature has an icon file', async () => {
  const { existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { iconPath } = await import('../public/js/sprite.js');
  const data = loadTestData();
  for (const c of data.creatures) {
    const file = fileURLToPath(new URL('../public/' + iconPath(c), import.meta.url));
    assert.ok(existsSync(file), `${c.name} has no icon: expected public/${iconPath(c)} (run "npm run icons" to create a placeholder)`);
  }
});

// --- Rules, checked on the fixture data (tests/fixtures/) ---

test('the fixture data is valid', () => {
  assert.deepEqual(validate(readFixtureRaw()), []);
});

test('validation reports mistakes in plain language', () => {
  const raw = readFixtureRaw();
  raw.creatures.creatures[0].movePool.push('not-a-move');
  raw.moves.moves[0].type = 'banana';
  const errors = validate(raw);
  assert.ok(errors.some((e) => e.includes('not-a-move')));
  assert.ok(errors.some((e) => e.includes('banana')));
});

const withEffects = (effects) => {
  const raw = readFixtureRaw();
  raw.moves.moves.push({ id: 'probe', name: 'Probe', type: 'normal', category: 'status', power: 0, accuracy: null, effects });
  return validate(raw);
};

test('validation accepts every not-yet-supported name but still rejects made-up ones', () => {
  for (const type of UNSUPPORTED.effects) assert.deepEqual(withEffects([{ type }]), [], `effect "${type}"`);
  // Every status and every stage stat is supported now (#9), so only effect types remain unsupported.
  assert.deepEqual(Object.keys(UNSUPPORTED), ['effects']);
  for (const status of STATUSES) assert.deepEqual(withEffects([{ type: 'status', status }]), [], `status "${status}"`);
  for (const stat of STAGE_KEYS) {
    assert.deepEqual(withEffects([{ type: 'stage', target: 'foe', stat, stages: -1 }]), [], `stat "${stat}"`);
  }
  assert.ok(withEffects([{ type: 'wobble' }]).some((e) => e.includes('unknown effect type "wobble"')));
  assert.ok(withEffects([{ type: 'status', status: 'itchy' }]).some((e) => e.includes('unknown status "itchy"')));
  assert.ok(withEffects([{ type: 'stage', target: 'self', stat: 'luck', stages: 1 }]).some((e) => e.includes('unknown stat "luck"')));
});

test('an attack must have a "power" key, but it may be null or 0', () => {
  const raw = readFixtureRaw();
  const bonk = raw.moves.moves.find((m) => m.id === 'bonk');
  bonk.power = null;
  assert.deepEqual(validate(raw), []);
  bonk.power = 0;
  assert.deepEqual(validate(raw), []);
  delete bonk.power;
  assert.ok(validate(raw).includes('moves.json: move "bonk" is an attack but has no "power" (use null if its damage works differently)'), validate(raw).join('\n'));
  // Status moves may leave power out.
  const raw2 = readFixtureRaw();
  delete raw2.moves.moves.find((m) => m.id === 'scowl').power;
  assert.deepEqual(validate(raw2), []);
});

test('high critical-hit chance is supported as an effect or as a flag, and is described once', () => {
  assert.ok(!UNSUPPORTED.effects.includes('highCrit'));
  assert.ok(UNSUPPORTED.effects.includes('alwaysCrit'));
  assert.equal(isSupportedEffect({ type: 'highCrit' }), true);
  assert.equal(isSupportedEffect({ type: 'alwaysCrit' }), false);
  const base = { category: 'physical', power: 70 };
  assert.equal(describeMove({ ...base, effects: [{ type: 'highCrit' }] }), 'High critical-hit chance');
  assert.equal(describeMove({ ...base, highCrit: true }), 'High critical-hit chance');
  assert.equal(describeMove({ ...base, highCrit: true, effects: [{ type: 'highCrit' }] }), 'High critical-hit chance');
  assert.equal(hasHighCrit({ ...base, effects: [{ type: 'highCrit' }] }), true);
  assert.equal(hasHighCrit(base), false);
  const data = loadFixtureData();
  assert.equal(describeMove(data.moveById['wail']), "High critical-hit chance. 30% chance to lower foe's Accuracy");
  // Every shipped move written with the highCrit effect is described as such.
  for (const m of loadTestData().moves.filter((x) => (x.effects || []).some((e) => e.type === 'highCrit'))) {
    assert.match(describeMove(m), /^High critical-hit chance|\. High critical-hit chance/, m.id);
    assert.equal(describeMove(m).split('High critical-hit chance').length, 2, m.id);
  }
});

test('attacks with no power are valid but are not counted as attacks', () => {
  const data = loadFixtureData();
  assert.equal(data.moveById['echo-back'].power, null);
  assert.equal(isAttack(data.moveById['echo-back']), false);
  assert.equal(isAttack(data.moveById['bonk']), true);
  assert.equal(isAttack(data.moveById['patch-up']), false);
  const raw = readFixtureRaw();
  raw.moves.moves.find((m) => m.id === 'bonk').power = 0;
  assert.deepEqual(validate(raw), []);
  raw.moves.moves.find((m) => m.id === 'bonk').power = -5;
  assert.ok(validate(raw).some((e) => e.includes('"bonk" power')));
});

test('move pools need at least one move, and creatures without attacks are allowed', () => {
  const raw = readFixtureRaw();
  assert.ok(raw.creatures.creatures.some((c) => c.movePool.length < raw.settings.draft.movesPerCreature));
  raw.creatures.creatures[0].movePool = [];
  assert.ok(validate(raw).some((e) => e.includes('"emberkit" movePool needs at least 1 move')));
});

test('the draft size check counts only creatures that have an attack', () => {
  const raw = readFixtureRaw();
  // 10 of the 11 fixture creatures have an attack; copyclay does not.
  raw.settings.draft.rounds = 5;
  raw.settings.draft.optionsPerRound = 2;
  assert.deepEqual(validate(raw), []);
  raw.settings.draft.optionsPerRound = 3;
  assert.ok(validate(raw).some((e) => e.includes('needs 15 creatures with at least one attack, but creatures.json only has 10')));
});

test('effectiveness multiplies across two types and respects immunity', () => {
  const data = loadFixtureData();
  assert.equal(effectiveness(data, 'water', ['fire', 'rock']), 4);
  assert.equal(effectiveness(data, 'water', ['fire', 'water']), 1);
  assert.equal(effectiveness(data, 'normal', ['ghost', 'psychic']), 0);
});

test('every fixture move can be described, and unsupported effects are flagged briefly', () => {
  const data = loadFixtureData();
  for (const m of data.moves) {
    const text = describeMove(m);
    assert.equal(typeof text, 'string');
    assert.ok(!text.includes('undefined'), `${m.id}: "${text}"`);
  }
  assert.equal(describeMove(data.moveById['fog-veil']), 'Raise own Evasion. Special effect (not in battle yet)');
  assert.equal(describeMove(data.moveById['rime-spray']), '10% chance to freeze the foe');
  assert.equal(describeMove(data.moveById['prism-arc']), '20% chance to burn, paralyse or freeze the foe');
  assert.equal(describeMove({ category: 'status', effects: [{ type: 'status', status: 'badly-poisoned' }] }), 'Badly poison the foe');
  assert.equal(describeMove({ category: 'status', effects: [{ type: 'stage', target: 'self', stat: 'evasion', stages: 2 }] }), 'Raise own Evasion sharply');
  assert.equal(describeMove(data.moveById['cinder-flick']), '10% chance to burn the foe');
  assert.equal(describeMove(data.moveById['mimic-dance']), '');
});

test('attacks with no power say their damage is not in battle yet', () => {
  assert.match(describeMove({ category: 'physical', power: null }), /Damage not in battle yet/);
  assert.doesNotMatch(describeMove({ category: 'physical', power: 50 }), /not in battle yet/);
});

// --- Ticket #9: freeze, badly poisoned, random status, accuracy and evasion ---

test('freeze, badly-poisoned, random, accuracy and evasion are supported in battle', () => {
  assert.ok(isSupportedEffect({ type: 'status', status: 'freeze' }));
  assert.ok(isSupportedEffect({ type: 'status', status: 'badly-poisoned' }));
  assert.ok(isSupportedEffect({ type: 'status', status: 'random', options: ['burn'] }));
  assert.ok(isSupportedEffect({ type: 'stage', target: 'foe', stat: 'accuracy', stages: -1 }));
  assert.ok(isSupportedEffect({ type: 'stage', target: 'self', stat: 'evasion', stages: 1 }));
  assert.ok(!STATUSES.includes('random'), '"random" is not a status a creature can have');
});

// Reads moves.json directly, so it does not depend on settings.json.
test('no shipped move has a status or stage effect that the battle skips', () => {
  const skipped = [];
  for (const m of readRaw().moves.moves) {
    for (const e of m.effects || []) {
      if (['status', 'stage'].includes(e.type) && !isSupportedEffect(e)) skipped.push(`${m.id}: ${JSON.stringify(e)}`);
    }
  }
  assert.deepEqual(skipped, []);
  // And the moves this ticket is about are described without "not in battle yet".
  const byId = Object.fromEntries(readRaw().moves.moves.map((m) => [m.id, m]));
  for (const id of ['toxic', 'blizzard', 'trinity-bolt', 'smokescreen', 'minimize', 'coil', 'defog']) {
    assert.ok(byId[id], id);
    assert.doesNotMatch(describeMove(byId[id]), /not in battle yet/, id);
  }
});

test('a random status effect needs a non-empty list of real statuses as its options', () => {
  const random = (extra) => withEffects([{ type: 'status', status: 'random', ...extra }]);
  assert.deepEqual(random({ options: ['burn', 'paralysis', 'freeze'] }), []);
  assert.deepEqual(random({ options: ['badly-poisoned', 'sleep'] }), []);
  const needs = 'moves.json: move "probe" has a "random" status effect, so it needs "options": a list of the statuses it can pick from, such as ["burn", "paralysis", "freeze"]';
  assert.deepEqual(random({}), [needs]);
  assert.deepEqual(random({ options: [] }), [needs]);
  assert.deepEqual(random({ options: 'burn' }), [needs]);
  assert.ok(random({ options: ['burn', 'itchy'] }).some((e) => e.startsWith('moves.json: move "probe" random status "options" lists "itchy", which is not a status a creature can have')));
  assert.ok(random({ options: ['burn', 'random'] }).some((e) => e.includes('lists "random", which is not a status a creature can have')));
  assert.ok(random({ options: ['burn', 'burn'] }).some((e) => e.includes('lists a status twice')));
  // "options" on any other status would be silently ignored, so it is reported.
  assert.deepEqual(withEffects([{ type: 'status', status: 'burn', options: ['burn', 'freeze'] }]), [
    'moves.json: move "probe" has a "burn" status effect with "options", but options only work with status "random" (remove "options", or set "status": "random" to pick one of them)',
  ]);
});

test('the new battle settings are required numbers in sensible ranges', () => {
  const check = (battle) => {
    const raw = readFixtureRaw();
    Object.assign(raw.settings.battle, battle);
    for (const [k, v] of Object.entries(battle)) if (v === undefined) delete raw.settings.battle[k];
    return validate(raw);
  };
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ freezeThawChancePercent: 100, badlyPoisonedStepPercent: 0.5, accuracyStageBase: 2 }), []);
  for (const field of ['freezeThawChancePercent', 'badlyPoisonedStepPercent', 'accuracyStageBase']) {
    const errors = check({ [field]: undefined });
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], new RegExp(`^settings\\.json: battle\\.${field} is missing; it must be `));
  }
  const bad = [
    ['freezeThawChancePercent', 0], ['freezeThawChancePercent', 101], ['freezeThawChancePercent', '20'],
    ['badlyPoisonedStepPercent', 0], ['badlyPoisonedStepPercent', -6], ['badlyPoisonedStepPercent', null],
    ['accuracyStageBase', 0], ['accuracyStageBase', -3], ['accuracyStageBase', Infinity],
  ];
  for (const [field, value] of bad) {
    const errors = check({ [field]: value });
    assert.equal(errors.length, 1, `${field}=${value}: ${errors.join('\n')}`);
    assert.ok(errors[0].startsWith(`settings.json: battle.${field} is ${JSON.stringify(value)}, but it must be `), errors[0]);
  }
  const raw = readFixtureRaw();
  delete raw.settings.battle;
  assert.ok(validate(raw).some((e) => e.startsWith('settings.json: the "battle" section is missing')));
});

test('statusImmunity accepts freeze and badly-poisoned, but not "random" or made-up statuses', () => {
  const immunity = (extra) => {
    const raw = readFixtureRaw();
    Object.assign(raw.settings.statusImmunity, extra);
    return validate(raw);
  };
  assert.deepEqual(immunity({ freeze: ['water'], 'badly-poisoned': ['rock', 'fire'] }), []);
  assert.ok(immunity({ random: ['fire'] }).some((e) => e.startsWith('settings.json: statusImmunity cannot list "random"')));
  assert.ok(immunity({ frozen: ['water'] }).some((e) => e.startsWith('settings.json: statusImmunity has unknown status "frozen"')));
  assert.ok(immunity({ freeze: ['ice'] }).some((e) => e === 'settings.json: statusImmunity.freeze lists unknown type "ice"'));
  assert.ok(immunity({ freeze: 'water' }).some((e) => e.startsWith('settings.json: statusImmunity.freeze must be a list of types')));
});
