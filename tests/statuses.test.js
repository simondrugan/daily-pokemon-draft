// Rule tests for ticket #9: freeze, badly poisoned, random status, and accuracy/evasion stages.
// All on the fixture data (tests/fixtures/) with test moves written here, so they do not depend
// on the shipped content. Every number comes from the fixture settings or an override below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadFixtureData } from './helpers.js';
import { createBattle, runTurn, activeOf, hitChance } from '../public/js/engine.js';
import { makeRng } from '../public/js/rng.js';

const data = loadFixtureData();
const b = data.settings.battle;

const withChampion = (d, teamSlots) => ({ ...d, champion: { ...d.champion, team: teamSlots } });
const withMoves = (d, ...moves) => ({ ...d, moveById: { ...d.moveById, ...Object.fromEntries(moves.map((m) => [m.id, m])) } });
const withBattle = (d, battle) => ({ ...d, settings: { ...d.settings, battle: { ...d.settings.battle, ...battle } } });
const withImmunity = (d, immunity) => ({ ...d, settings: { ...d.settings, statusImmunity: { ...d.settings.statusImmunity, ...immunity } } });
const msgs = (events) => events.filter((e) => e.t === 'msg').map((e) => e.text);
const statusMove = (id, status, extra = {}) =>
  ({ id, name: id, type: 'normal', category: 'status', power: 0, accuracy: null, effects: [{ type: 'status', status, ...extra }] });

const freezeMove = statusMove('test-freeze', 'freeze');
const toxicMove = statusMove('test-toxic', 'badly-poisoned');
const randomMove = statusMove('test-random', 'random', { options: ['burn', 'paralysis', 'freeze'] });
const stageMove = (id, target, stat, stages) =>
  ({ id, name: id, type: 'normal', category: 'status', power: 0, accuracy: null, effects: [{ type: 'stage', target, stat, stages }] });

// The foe only ever uses Mimic Dance, which does nothing and draws no random numbers.
const idleFoe = (creature = 'copyclay') => ({ creature, moves: ['mimic-dance'] });
// Frozen creatures never thaw in `base`, so a target frozen this turn is still frozen when checked
// (a slower target would otherwise get its own thaw roll in the same turn).
const base = withBattle(withMoves(data, freezeMove, toxicMove, randomMove), { freezeThawChancePercent: 0 });
const move0 = { type: 'move', index: 0 };

// The random number a battle with this seed draws after `n` earlier draws.
const draw = (seed, n) => {
  const rng = makeRng(seed);
  for (let i = 0; i < n; i++) rng.next();
  return rng.next();
};

// --- Freeze ---

test('a freezing move freezes the target, with a "status" event and a message', () => {
  const state = createBattle(withChampion(base, [idleFoe()]), [{ creature: 'sproutle', moves: ['test-freeze'] }], 1);
  const events = runTurn(state, move0, move0);
  assert.equal(activeOf(state, 'foe').status, 'freeze');
  assert.ok(events.some((e) => e.t === 'status' && e.side === 'foe' && e.idx === 0 && e.status === 'freeze'));
  assert.ok(msgs(events).includes("The foe's Copyclay was frozen solid!"));
});

test('a frozen creature cannot move unless it thaws; then it acts that turn', () => {
  // Never thaws.
  let d = withChampion(withBattle(data, { freezeThawChancePercent: 0 }), [idleFoe()]);
  let state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  const me = activeOf(state, 'player');
  me.status = 'freeze';
  for (let turn = 0; turn < 3; turn++) {
    const events = runTurn(state, move0, move0);
    assert.ok(msgs(events).includes('Your Sproutle is frozen solid!'));
    assert.ok(!events.some((e) => e.t === 'move' && e.side === 'player'));
    assert.equal(activeOf(state, 'foe').hp, activeOf(state, 'foe').maxHp);
  }
  assert.equal(me.status, 'freeze');

  // Always thaws.
  d = withChampion(withBattle(data, { freezeThawChancePercent: 100 }), [idleFoe()]);
  state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  activeOf(state, 'player').status = 'freeze';
  const events = runTurn(state, move0, move0);
  const text = msgs(events);
  const thawed = text.indexOf('Your Sproutle thawed out!');
  assert.ok(thawed >= 0, text.join(' / '));
  assert.equal(text[thawed + 1], 'Your Sproutle used Bonk!');
  assert.ok(events.some((e) => e.t === 'status' && e.side === 'player' && e.idx === 0 && e.status === null));
  assert.equal(activeOf(state, 'player').status, null);
});

test('the thaw chance is freezeThawChancePercent, rolled once before each of the frozen creature\'s turns', () => {
  const d = withChampion(data, [idleFoe()]);
  let thaws = 0;
  const N = 400;
  for (let seed = 0; seed < N; seed++) {
    const state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }], seed);
    activeOf(state, 'player').status = 'freeze';
    const events = runTurn(state, move0, move0);
    // Two speed-tie draws, then the thaw roll (the foe's Mimic Dance draws nothing).
    const expectThaw = draw(seed, 2) * 100 < b.freezeThawChancePercent;
    assert.equal(msgs(events).includes('Your Sproutle thawed out!'), expectThaw, `seed ${seed}`);
    assert.equal(msgs(events).includes('Your Sproutle is frozen solid!'), !expectThaw, `seed ${seed}`);
    if (expectThaw) thaws++;
  }
  const expected = (N * b.freezeThawChancePercent) / 100;
  assert.ok(Math.abs(thaws - expected) < expected * 0.4, `${thaws} thaws`);
});

test('types listed in statusImmunity.freeze cannot be frozen (ice in the shipped settings)', () => {
  // The fixture has no ice type; its settings make water immune instead.
  let state = createBattle(withChampion(base, [idleFoe('puddlefin')]), [{ creature: 'sproutle', moves: ['test-freeze'] }], 1);
  let events = runTurn(state, move0, move0);
  assert.equal(activeOf(state, 'foe').status, null);
  assert.ok(msgs(events).includes("It doesn't affect the foe's Puddlefin."), msgs(events).join(' / '));
  assert.ok(!events.some((e) => e.t === 'status'));

  // The list is read from settings: an ice-type creature is immune when freeze lists "ice"...
  const iceImmune = withImmunity(withChampion(base, [idleFoe()]), { freeze: ['ice'] });
  state = createBattle(iceImmune, [{ creature: 'sproutle', moves: ['test-freeze'] }], 1);
  activeOf(state, 'foe').types = ['ice'];
  events = runTurn(state, move0, move0);
  assert.equal(activeOf(state, 'foe').status, null);
  assert.ok(msgs(events).includes("It doesn't affect the foe's Copyclay."));

  // ...and a water type can be frozen once water is no longer listed.
  state = createBattle(withImmunity(withChampion(base, [idleFoe('puddlefin')]), { freeze: [] }), [{ creature: 'sproutle', moves: ['test-freeze'] }], 1);
  runTurn(state, move0, move0);
  assert.equal(activeOf(state, 'foe').status, 'freeze');
});

// --- Badly poisoned ---

test('badly poisoned damage rises by badlyPoisonedStepPercent each turn and resets when the creature switches out', () => {
  const d = withChampion(base, [idleFoe('duoduck'), idleFoe('copyclay')]);
  const state = createBattle(d, [{ creature: 'sproutle', moves: ['test-toxic', 'mimic-dance'] }], 5);
  const duck = state.sides.foe.team[0];
  const loss = (n) => Math.floor((duck.maxHp * b.badlyPoisonedStepPercent * n) / 100);
  const rest = { type: 'move', index: 1 };

  let events = runTurn(state, move0, move0);
  assert.equal(duck.status, 'badly-poisoned');
  assert.ok(events.some((e) => e.t === 'status' && e.side === 'foe' && e.status === 'badly-poisoned'));
  assert.ok(msgs(events).includes("The foe's Duoduck was badly poisoned!"));
  assert.ok(msgs(events).includes("The foe's Duoduck was hurt by its poison!"));
  let hp = duck.maxHp - loss(1);
  assert.equal(duck.hp, hp);

  for (const n of [2, 3]) {
    events = runTurn(state, rest, move0);
    hp -= loss(n);
    assert.equal(duck.hp, hp, `turn ${n}`);
    assert.ok(events.some((e) => e.t === 'hp' && e.side === 'foe' && e.hp === hp));
  }

  // Switch out (no damage while benched) and back in: the count starts again at 1.
  runTurn(state, rest, { type: 'switch', index: 1 });
  assert.equal(duck.hp, hp);
  assert.equal(duck.status, 'badly-poisoned', 'the status stays on the benched creature');
  runTurn(state, rest, { type: 'switch', index: 0 });
  hp -= loss(1);
  assert.equal(duck.hp, hp);
  runTurn(state, rest, move0);
  hp -= loss(2);
  assert.equal(duck.hp, hp);
});

test('types listed in statusImmunity["badly-poisoned"] cannot be badly poisoned', () => {
  const state = createBattle(withChampion(base, [idleFoe('pebblet')]), [{ creature: 'sproutle', moves: ['test-toxic'] }], 1);
  const events = runTurn(state, move0, move0);
  assert.equal(activeOf(state, 'foe').status, null);
  assert.ok(msgs(events).includes("It doesn't affect the foe's Pebblet."));
});

// --- Random status ---

test('a random status picks one of its options with the battle\'s random numbers', () => {
  const d = withChampion(base, [idleFoe()]);
  const seen = new Set();
  for (let seed = 0; seed < 60; seed++) {
    const state = createBattle(d, [{ creature: 'sproutle', moves: ['test-random'] }], seed);
    const events = runTurn(state, move0, move0);
    // Two speed-tie draws, then the pick (the move never misses and has no chance roll).
    const expected = randomMove.effects[0].options[Math.floor(draw(seed, 2) * 3)];
    const foe = activeOf(state, 'foe');
    assert.equal(foe.status, expected, `seed ${seed}`);
    assert.ok(events.some((e) => e.t === 'status' && e.status === expected));
    assert.ok(!events.some((e) => e.t === 'status' && e.status === 'random'));
    seen.add(foe.status);
  }
  assert.deepEqual([...seen].sort(), ['burn', 'freeze', 'paralysis']);
});

test('a random status checks the picked status\'s immunity as usual', () => {
  // Emberkit is a fire type, immune to burn but not to paralysis or freeze.
  const d = withChampion(base, [idleFoe('emberkit')]);
  let immune = 0;
  for (let seed = 0; seed < 60; seed++) {
    const state = createBattle(d, [{ creature: 'sproutle', moves: ['test-random'] }], seed);
    const events = runTurn(state, move0, move0);
    const picked = randomMove.effects[0].options[Math.floor(draw(seed, 2) * 3)];
    const foe = activeOf(state, 'foe');
    if (picked === 'burn') {
      immune++;
      assert.equal(foe.status, null);
      assert.ok(msgs(events).includes("It doesn't affect the foe's Emberkit."));
    } else assert.equal(foe.status, picked);
  }
  assert.ok(immune > 0);
});

test('battles with the fixture\'s random-status attack are deterministic', () => {
  const run = () => {
    const d = withChampion(data, [idleFoe('duoduck')]);
    const state = createBattle(d, [{ creature: 'sparkit', moves: ['prism-arc'] }], 42);
    const log = [];
    for (let i = 0; i < 6 && state.phase === 'choose'; i++) log.push(runTurn(state, move0, move0));
    return JSON.stringify(log);
  };
  assert.equal(run(), run());
});

// --- Accuracy and evasion ---

test('hit chance follows accuracy minus evasion stages with base accuracyStageBase', () => {
  const state = createBattle(withChampion(data, [idleFoe()]), [{ creature: 'sproutle', moves: ['bonk'] }], 1);
  const me = activeOf(state, 'player');
  const foe = activeOf(state, 'foe');
  const move = { accuracy: 90 };
  const at = (acc, eva) => {
    me.stages.accuracy = acc;
    foe.stages.evasion = eva;
    return hitChance(state, me, foe, move);
  };
  const base = b.accuracyStageBase;
  const close = (actual, expected, why) => assert.ok(Math.abs(actual - expected) < 1e-9, `${why || ''} ${actual} vs ${expected}`);
  assert.equal(at(0, 0), 90);
  close(at(1, 0), (90 * (base + 1)) / base);
  close(at(0, 1), (90 * base) / (base + 1));
  close(at(2, 2), 90);
  close(at(-2, 0), (90 * base) / (base + 2));
  close(at(6, -6), (90 * (base + 6)) / base, 'the difference is capped at 6');
  close(at(-6, 6), (90 * base) / (base + 6), 'the difference is capped at -6');
  // Moves with accuracy null never miss, whatever the stages.
  at(-6, 6);
  assert.equal(hitChance(state, me, foe, { accuracy: null }), 100);
  // The base comes from settings.
  const s2 = createBattle(withBattle(withChampion(data, [idleFoe()]), { accuracyStageBase: 2 }), [{ creature: 'sproutle', moves: ['bonk'] }], 1);
  activeOf(s2, 'foe').stages.evasion = 1;
  close(hitChance(s2, activeOf(s2, 'player'), activeOf(s2, 'foe'), move), (90 * 2) / 3);
});

test('evasion and accuracy stages change whether a move hits, with the same random draws', () => {
  const shaky = { id: 'test-shaky', name: 'Shaky Bonk', type: 'normal', category: 'physical', power: 40, accuracy: 60 };
  const d = withChampion(withMoves(data, shaky), [idleFoe('duoduck')]);
  const hits = { plain: 0, evasive: 0, sharp: 0 };
  for (let seed = 0; seed < 300; seed++) {
    for (const [kind, set] of [['plain', () => {}], ['evasive', (s) => { activeOf(s, 'foe').stages.evasion = 3; }], ['sharp', (s) => { activeOf(s, 'player').stages.accuracy = 2; }]]) {
      const state = createBattle(d, [{ creature: 'sproutle', moves: ['test-shaky'] }], seed);
      set(state);
      const chance = hitChance(state, activeOf(state, 'player'), activeOf(state, 'foe'), shaky);
      const missed = msgs(runTurn(state, move0, move0)).includes('It missed!');
      // Two speed-tie draws, then the accuracy roll.
      assert.equal(!missed, draw(seed, 2) * 100 < chance, `${kind} seed ${seed}`);
      if (!missed) hits[kind]++;
    }
  }
  assert.equal(hitChance({ data: d }, { stages: { accuracy: 0 } }, { stages: { evasion: 3 } }, shaky), 30);
  assert.ok(hits.evasive < hits.plain && hits.plain < hits.sharp, JSON.stringify(hits));
  assert.equal(hits.sharp, 300, 'accuracy +2 lifts 60% to 100%');
});

test('moves that never miss still hit a very evasive target', () => {
  const sure = { id: 'test-sure', name: 'Sure Bonk', type: 'normal', category: 'physical', power: 40, accuracy: null };
  const d = withChampion(withMoves(data, sure), [idleFoe('duoduck')]);
  for (let seed = 0; seed < 50; seed++) {
    const state = createBattle(d, [{ creature: 'sproutle', moves: ['test-sure'] }], seed);
    activeOf(state, 'foe').stages.evasion = 6;
    runTurn(state, move0, move0);
    assert.ok(activeOf(state, 'foe').hp < activeOf(state, 'foe').maxHp, `seed ${seed}`);
  }
});

test('accuracy and evasion stage moves emit "stages" events with every stage, and a message', () => {
  const blur = stageMove('test-blur', 'self', 'evasion', 2);
  const sand = stageMove('test-sand', 'foe', 'accuracy', -1);
  const d = withChampion(withMoves(data, blur, sand), [idleFoe()]);
  const state = createBattle(d, [{ creature: 'sproutle', moves: ['test-blur', 'test-sand'] }], 1);
  let events = runTurn(state, move0, move0);
  const zero = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 };
  assert.deepEqual(events.find((e) => e.t === 'stages'), { t: 'stages', side: 'player', idx: 0, stages: { ...zero, evasion: 2 } });
  assert.ok(msgs(events).includes("Your Sproutle's Evasion rose sharply!"));
  events = runTurn(state, { type: 'move', index: 1 }, move0);
  assert.deepEqual(events.find((e) => e.t === 'stages'), { t: 'stages', side: 'foe', idx: 0, stages: { ...zero, accuracy: -1 } });
  assert.ok(msgs(events).includes("The foe's Copyclay's Accuracy fell!"));
  // Every creature starts with all seven stages at 0.
  assert.deepEqual(state.sides.foe.team[0].stages, { ...zero, accuracy: -1 });
  assert.deepEqual(state.sides.player.team[0].stages, { ...zero, evasion: 2 });

  // Capped at +6 with the usual message.
  activeOf(state, 'player').stages.evasion = 6;
  events = runTurn(state, move0, move0);
  assert.ok(msgs(events).includes("Your Sproutle's Evasion can't go any higher!"));
});

test('the fixture\'s Fog Veil now raises evasion (its protect part is still skipped)', () => {
  const state = createBattle(withChampion(data, [idleFoe()]), [{ creature: 'wispling', moves: ['fog-veil'] }], 2);
  const events = runTurn(state, move0, move0);
  assert.equal(activeOf(state, 'player').stages.evasion, 1);
  assert.ok(msgs(events).includes("Your Wispling's Evasion rose!"));
});

test('accuracy and evasion stages reset when the creature switches out', () => {
  const d = withChampion(data, [idleFoe()]);
  const state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }, { creature: 'duoduck', moves: ['bonk'] }], 1);
  const sprout = activeOf(state, 'player');
  Object.assign(sprout.stages, { accuracy: 2, evasion: -3, atk: 1 });
  runTurn(state, { type: 'switch', index: 1 }, move0);
  assert.deepEqual(sprout.stages, { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0 });
});
