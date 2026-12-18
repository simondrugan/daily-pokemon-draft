import test from 'node:test';
import assert from 'node:assert/strict';
import { readRaw, loadTestData, readFixtureRaw, loadFixtureData } from './helpers.js';
import { validate, effectiveness, describeMove, UNSUPPORTED, isAttack, isSupportedEffect, hasHighCrit, DIFFICULTIES } from '../public/js/data.js';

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
    raw.moves.moves.push({ id: 'probe', name: 'Probe', type: 'normal', category: 'status', power: 0, accuracy: null, effects });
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
  assert.equal(describeMove(data.moveById['fog-veil']), 'Special effect (not in battle yet)');
  assert.equal(describeMove(data.moveById['rime-spray']), 'Special effect (not in battle yet)');
  assert.equal(describeMove(data.moveById['cinder-flick']), '10% chance to burn the foe');
  assert.equal(describeMove(data.moveById['mimic-dance']), '');
});

test('attacks with no power say their damage is not in battle yet', () => {
  assert.match(describeMove({ category: 'physical', power: null }), /Damage not in battle yet/);
  assert.doesNotMatch(describeMove({ category: 'physical', power: 50 }), /not in battle yet/);
});

// --- Validation of opponents.json ---

const opponentErrors = (change) => {
  const raw = readFixtureRaw();
  change(raw.opponents.opponents, raw);
  return validate(raw);
};

test('the fixture has two opponents with lookup by id, and no data.champion', () => {
  const data = loadFixtureData();
  assert.deepEqual(data.opponents.map((o) => o.id), ['test-champion', 'test-hiker']);
  assert.equal(data.opponentById['test-hiker'].name, 'Hiker Test');
  assert.equal('champion' in data, false);
});

test('opponents.json needs at least one opponent', () => {
  const msg = 'opponents.json: "opponents" needs at least one opponent';
  assert.deepEqual(opponentErrors((list) => list.splice(0)), [msg]);
  assert.deepEqual(opponentErrors((_l, raw) => { delete raw.opponents.opponents; }), [msg]);
});

test('opponent ids must be present and different', () => {
  assert.ok(opponentErrors((list) => { list[1].id = ''; }).includes('opponents.json: "Hiker Test" has no id'));
  assert.ok(opponentErrors((list) => { delete list[1].id; }).includes('opponents.json: "Hiker Test" has no id'));
  assert.ok(opponentErrors((list) => { list[1].id = 'test-champion'; })
    .includes('opponents.json: two opponents have the id "test-champion"; each id must be different'));
});

test('an opponent entry must be an object', () => {
  assert.deepEqual(opponentErrors((list) => { list[1] = 'hiker'; }),
    ['opponents.json: opponent 2 must be written in { } with id, name, intro, difficulty, statMultiplier and team']);
});

test('an opponent needs a name', () => {
  assert.ok(opponentErrors((list) => { list[1].name = ' '; }).includes('opponents.json: "test-hiker" has no name'));
});

test('an opponent difficulty must be easy, medium or hard', () => {
  for (const ok of DIFFICULTIES) assert.deepEqual(opponentErrors((list) => { list[1].difficulty = ok; }), []);
  assert.deepEqual(DIFFICULTIES, ['easy', 'medium', 'hard']);
  assert.ok(opponentErrors((list) => { list[1].difficulty = 'Hard'; })
    .includes('opponents.json: "Hiker Test" has difficulty "Hard", but it must be one of "easy", "medium", "hard"'));
  assert.ok(opponentErrors((list) => { delete list[1].difficulty; }).some((e) => e.startsWith('opponents.json: "Hiker Test" has difficulty undefined')));
});

test('an opponent statMultiplier must be a positive number', () => {
  for (const bad of [0, -1, '1.1', null]) {
    assert.ok(opponentErrors((list) => { list[1].statMultiplier = bad; })
      .includes(`opponents.json: "Hiker Test" has statMultiplier ${JSON.stringify(bad)}, but it must be a number above 0 (1.0 is an even fight)`), String(bad));
  }
  assert.deepEqual(opponentErrors((list) => { list[1].statMultiplier = 0.5; }), []);
});

test('an opponent team must be non-empty with known creatures and moves, and errors name the opponent', () => {
  assert.ok(opponentErrors((list) => { list[1].team = []; }).includes('opponents.json: "Hiker Test" team is empty'));
  assert.ok(opponentErrors((list) => { delete list[1].team; }).includes('opponents.json: "Hiker Test" team is empty'));
  assert.ok(opponentErrors((list) => { list[1].team[0].creature = 'nobody'; }).includes('opponents.json: "Hiker Test" has unknown creature "nobody"'));
  assert.ok(opponentErrors((list) => { list[1].team[0].moves.push('x'); }).includes('opponents.json: "Hiker Test" has unknown move "x"'));
  assert.ok(opponentErrors((list) => { list[1].team[0].moves = []; }).includes('opponents.json: "Hiker Test" creature "emberkit" has no moves'));
});

test('a missing opponents.json is reported by name', () => {
  const raw = readFixtureRaw();
  delete raw.opponents;
  assert.deepEqual(validate(raw), ['opponents.json is missing']);
});

test('an opponent intro, if given, must be text', () => {
  assert.deepEqual(opponentErrors((list) => { delete list[1].intro; }), []);
  assert.deepEqual(opponentErrors((list) => { list[1].intro = 42; }),
    ['opponents.json: "Hiker Test" has intro 42, but it must be text in quotes (or left out)']);
});

test('an opponent team slot must be an object, and its moves a list', () => {
  for (const bad of [null, 'emberkit', ['emberkit']]) {
    assert.deepEqual(opponentErrors((list) => { list[1].team[0] = bad; }),
      ['opponents.json: "Hiker Test" team slot 1 must be written in { } with "creature" and "moves"'], JSON.stringify(bad));
  }
  assert.deepEqual(opponentErrors((list) => { list[1].team[0].moves = 'bite'; }),
    ['opponents.json: "Hiker Test" creature "emberkit" moves must be a list in [ ], for example ["bite", "tackle"]']);
});

test('opponentById only finds real opponent ids', () => {
  const data = loadFixtureData();
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(data.opponentById[name], undefined, name);
  assert.equal(data.opponentById['test-hiker'], data.opponents[1]);
});
