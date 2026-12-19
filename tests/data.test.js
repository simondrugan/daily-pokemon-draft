import test from 'node:test';
import assert from 'node:assert/strict';
import { readRaw, loadTestData, readFixtureRaw, loadFixtureData } from './helpers.js';
import { validate, effectiveness, describeMove, UNSUPPORTED, isAttack, isSupportedEffect, hasHighCrit } from '../public/js/data.js';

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

test('validation accepts every not-yet-supported name but still rejects made-up ones', () => {
  const withEffects = (effects) => {
    const raw = readFixtureRaw();
    raw.moves.moves.push({ id: 'probe', name: 'Probe', type: 'normal', category: 'status', power: 0, accuracy: null, pp: 10, effects });
    return validate(raw);
  };
  for (const type of UNSUPPORTED.effects) assert.deepEqual(withEffects([{ type }]), [], `effect "${type}"`);
  for (const status of UNSUPPORTED.statuses) assert.deepEqual(withEffects([{ type: 'status', status }]), [], `status "${status}"`);
  for (const stat of UNSUPPORTED.stats) {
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
  assert.equal(describeMove(data.moveById['wail']), 'High critical-hit chance. Special effect (not in battle yet)');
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
  // Fog Veil's protect runs in battle (ticket #11); its evasion raise does not yet.
  assert.equal(describeMove(data.moveById['fog-veil']), 'Shields the user this turn; less likely to work if used in a row. Special effect (not in battle yet)');
  assert.equal(describeMove(data.moveById['rime-spray']), 'Special effect (not in battle yet)');
  assert.equal(describeMove(data.moveById['cinder-flick']), '10% chance to burn the foe');
  assert.equal(describeMove(data.moveById['mimic-dance']), '');
});

test('attacks with no power say their damage is not in battle yet', () => {
  assert.match(describeMove({ category: 'physical', power: null }), /Damage not in battle yet/);
  assert.doesNotMatch(describeMove({ category: 'physical', power: 50 }), /not in battle yet/);
});

// --- PP and the fallback attack (ticket #2) ---

test('every move needs a pp of 1 or more, as a whole number', () => {
  for (const bad of [0, -3, 2.5, '10', null, undefined]) {
    const raw = readFixtureRaw();
    const bonk = raw.moves.moves.find((m) => m.id === 'bonk');
    if (bad === undefined) delete bonk.pp;
    else bonk.pp = bad;
    assert.deepEqual(validate(raw), ['moves.json: move "bonk" pp must be a whole number of 1 or more (how many times it can be used in one battle)'], `pp ${bad}`);
  }
  for (const ok of [1, 5, 40, 64]) {
    const raw = readFixtureRaw();
    raw.moves.moves.find((m) => m.id === 'bonk').pp = ok;
    assert.deepEqual(validate(raw), [], `pp ${ok}`);
  }
});

test('the fallback attack settings are checked', () => {
  const nameError = 'settings.json: battle.fallbackName must be a name in quotes, not empty (what the attack used when every move is out of PP is called)';
  const powerError = 'settings.json: battle.fallbackPower must be a number above 0 (the power of the attack used when every move is out of PP)';
  const selfError = 'settings.json: battle.fallbackSelfDamagePercent must be a number from 0 to 100 (the share of its max HP a creature loses when it uses the fallback attack)';
  const check = (key, value) => {
    const raw = readFixtureRaw();
    if (value === undefined) delete raw.settings.battle[key];
    else raw.settings.battle[key] = value;
    return validate(raw);
  };
  for (const bad of ['', '   ', 40, null, undefined, ['Desperate Strike']]) assert.deepEqual(check('fallbackName', bad), [nameError], `fallbackName ${JSON.stringify(bad)}`);
  for (const ok of ['Desperate Strike', 'Struggle']) assert.deepEqual(check('fallbackName', ok), [], `fallbackName ${ok}`);
  for (const bad of [0, -10, '40', null, undefined, NaN, Infinity]) assert.deepEqual(check('fallbackPower', bad), [powerError], `fallbackPower ${bad}`);
  for (const ok of [1, 40, 12.5]) assert.deepEqual(check('fallbackPower', ok), [], `fallbackPower ${ok}`);
  for (const bad of [-1, 101, '25', null, undefined, NaN]) assert.deepEqual(check('fallbackSelfDamagePercent', bad), [selfError], `fallbackSelfDamagePercent ${bad}`);
  for (const ok of [0, 25, 33.3, 100]) assert.deepEqual(check('fallbackSelfDamagePercent', ok), [], `fallbackSelfDamagePercent ${ok}`);
  // A settings file with no "battle" section reports all three, without crashing.
  const raw = readFixtureRaw();
  delete raw.settings.battle;
  for (const e of [nameError, powerError, selfError]) assert.ok(validate(raw).includes(e), e);
});

test('the shipped moves all have a valid pp and the shipped settings have all fallback values', () => {
  const raw = readRaw();
  for (const m of raw.moves.moves) assert.ok(Number.isInteger(m.pp) && m.pp >= 1, m.id);
  assert.ok(typeof raw.settings.battle.fallbackName === 'string' && raw.settings.battle.fallbackName.trim() !== '');
  assert.ok(raw.settings.battle.fallbackPower > 0);
  assert.ok(raw.settings.battle.fallbackSelfDamagePercent >= 0 && raw.settings.battle.fallbackSelfDamagePercent <= 100);
  assert.doesNotThrow(() => loadTestData());
});

test('protect, twoTurn and recharge are supported in battle and described in plain words (#11)', () => {
  for (const type of ['protect', 'twoTurn', 'recharge']) {
    assert.ok(!UNSUPPORTED.effects.includes(type), type);
    assert.equal(isSupportedEffect({ type }), true, type);
  }
  const status = { category: 'status', power: 0 };
  const attack = { category: 'physical', power: 90 };
  assert.equal(describeMove({ ...status, effects: [{ type: 'protect' }] }), 'Shields the user this turn; less likely to work if used in a row');
  assert.equal(describeMove({ ...attack, effects: [{ type: 'twoTurn' }] }), 'Charges on the first turn, strikes on the second');
  assert.equal(describeMove({ ...attack, effects: [{ type: 'recharge' }] }), 'User must rest next turn');
  // Shipped moves that only have these effects no longer say "not in battle yet".
  const shipped = loadTestData().moveById;
  for (const id of ['protect', 'detect', 'dig', 'fly', 'colossal-ram', 'overload-ray']) {
    assert.doesNotMatch(describeMove(shipped[id]), /not in battle yet/, id);
  }
});

test('battle.protectRepeatChancePercent must be a whole number from 0 to 100', () => {
  const withRepeat = (value) => {
    const raw = readFixtureRaw();
    if (value === undefined) delete raw.settings.battle.protectRepeatChancePercent;
    else raw.settings.battle.protectRepeatChancePercent = value;
    return validate(raw);
  };
  for (const ok of [0, 33, 100]) assert.deepEqual(withRepeat(ok), [], String(ok));
  for (const bad of [undefined, -1, 101, 33.5, '33', null]) {
    const errors = withRepeat(bad);
    assert.equal(errors.length, 1, `${bad}: ${errors.join('\n')}`);
    assert.match(errors[0], /^settings\.json: battle\.protectRepeatChancePercent is .+, but it must be a whole number from 0 to 100 \(/);
  }
  assert.match(withRepeat(undefined)[0], /is missing/);
  assert.equal(loadTestData().settings.battle.protectRepeatChancePercent, 33);
});

test('protect, twoTurn and recharge effects are checked against the move they are on', () => {
  assert.deepEqual(validate(readRaw()), [], 'the shipped moves.json passes');
  const withMove = (move) => {
    const raw = readFixtureRaw();
    raw.moves.moves.push({ id: 'probe', name: 'Probe', type: 'normal', power: 80, accuracy: 100, pp: 10, ...move });
    return validate(raw);
  };
  // Valid combinations.
  assert.deepEqual(withMove({ category: 'status', power: 0, accuracy: null, effects: [{ type: 'protect' }] }), []);
  assert.deepEqual(withMove({ category: 'physical', effects: [{ type: 'twoTurn' }] }), []);
  assert.deepEqual(withMove({ category: 'special', effects: [{ type: 'recharge' }] }), []);
  // A chance on any of them.
  for (const [category, type] of [['status', 'protect'], ['physical', 'twoTurn'], ['special', 'recharge']]) {
    assert.deepEqual(withMove({ category, effects: [{ type, chance: 50 }] }),
      [`moves.json: move "probe" ${type} effect cannot have a "chance": it always happens, so remove "chance"`]);
  }
  // Protect on an attack.
  assert.deepEqual(withMove({ category: 'physical', effects: [{ type: 'protect' }] }),
    ['moves.json: move "probe" has a protect effect, so its category must be "status" (Protect is not an attack)']);
  // Two-turn or recharge on a status move.
  for (const type of ['twoTurn', 'recharge']) {
    assert.deepEqual(withMove({ category: 'status', power: 0, effects: [{ type }] }),
      [`moves.json: move "probe" has a ${type} effect, so it must be an attack ("physical" or "special"), not "status"`]);
  }
});

test('the AI weights for timing moves must be numbers in range, with a plain error', () => {
  const withAi = (field, value) => {
    const raw = readFixtureRaw();
    raw.settings.ai[field] = value;
    return validate(raw);
  };
  const cases = {
    twoTurnScoreFactor: { ok: [0, 0.5, 1], bad: [-0.1, 1.5, '0.5', null], need: 'a number from 0 to 1' },
    rechargeScoreFactor: { ok: [0, 0.55, 1], bad: [-1, 2, '1', null], need: 'a number from 0 to 1' },
    protectVsChargeScore: { ok: [0, 0.6, 3], bad: [-0.6, 'high', null], need: 'a number of 0 or more' },
    protectBaseScore: { ok: [0, 0.05, 1], bad: [-0.05, '0.05', null], need: 'a number of 0 or more' },
  };
  for (const [field, { ok, bad, need }] of Object.entries(cases)) {
    for (const v of ok) assert.deepEqual(withAi(field, v), [], `${field} = ${v}`);
    for (const v of bad) {
      const errors = withAi(field, v);
      assert.equal(errors.length, 1, `${field} = ${v}`);
      assert.ok(errors[0].startsWith(`settings.json: ai.${field} is ${JSON.stringify(v)}, but it must be ${need} (`), errors[0]);
    }
  }
  const shipped = loadTestData().settings.ai;
  assert.deepEqual([shipped.twoTurnScoreFactor, shipped.rechargeScoreFactor, shipped.protectVsChargeScore, shipped.protectBaseScore], [0.5, 0.55, 0.6, 0.05]);
});
