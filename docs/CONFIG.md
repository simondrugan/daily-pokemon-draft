# Changing the game without code

Everything about the game's content lives in five files in `public/data/`. You can edit them
in GitHub's web editor (open the file, click the pencil, commit). The site redeploys on its own
a minute or two after a change reaches `main`.

If you make a mistake, the tests fail and the deploy is blocked, with a message saying what is
wrong (for example `creatures.json: creature "flopfin" movePool lists unknown move "tackel"`). The game itself
shows the same message if it is loaded with broken data.

## types.json

`types` is the list of types: an `id` (lower case, used by the other files), a display `name`
and a `color`.

`types` entry, as it appears in the file:

```json
{"id": "fire", "name": "Fire", "color": "#EE8130"},
```

`chart` has one row per **attacking** type. This is the real `fire` row:

```json
"fire": {"strong": ["grass", "ice", "bug", "steel"], "weak": ["fire", "water", "rock", "dragon"], "none": []},
```

- `strong` — defending types that take double damage.
- `weak` — defending types that take half damage.
- `none` — defending types that take no damage.

Anything not listed takes normal damage. To add a type, add it to `types` and give it a row in
`chart`, then mention it in other rows where it should be strong or weak.

The file also has a `defense` section (for example
`"fire": {"weakTo": ["water", "ground", "rock"], ...}`). The game does not read it: matchups in
battle and in the draft come only from `chart`. If you change `chart`, the `defense` section
does not need to match.

## moves.json

Each move is one line. This is the real `flamethrower` line:

```json
{"id": "flamethrower", "name": "Flamethrower", "type": "fire", "category": "special", "power": 90, "accuracy": 100, "pp": 15, "effects": [{"type": "status", "status": "burn", "chance": 10}], "description": "10% chance to burn the target.", "inLatestEdition": true},
```

And `slash`, which has a higher critical-hit chance:

```json
{"id": "slash", "name": "Slash", "type": "normal", "category": "physical", "power": 70, "accuracy": 100, "pp": 20, "effects": [{"type": "highCrit"}], "description": "High critical-hit ratio.", "inLatestEdition": true},
```

| Field | Meaning |
|---|---|
| `category` | `physical` (uses Attack vs Defense), `special` (Sp. Attack vs Sp. Defense) or `status` (no damage) |
| `power` | Damage strength. `0` for status moves. Every `physical` or `special` move must have a `power`: a number, or `null` (or `0`) if its damage works differently, see "Attacks with no power" below |
| `accuracy` | Percent chance to hit. `null` means it never misses |
| `priority` | Optional, `0` if left out. Higher numbers go first: a move with `1` goes before normal moves, `2` before `1`, and so on. Negative numbers go last: a move with `-5` goes after normal moves. Speed only decides the order between moves with the same priority |
| `effects` | Optional list, see below |
| `pp` | How many times the move can be used in one battle. Required on every move: a whole number of `1` or more. See "Limited uses (PP)" below |
| `description`, `inLatestEdition` | Kept for reference. The game does not read them; the move list in the game writes its own description from `effects` |

`highCrit: true` written on the move itself (outside `effects`) is also accepted and does the
same as the `highCrit` effect below. Use one or the other; the file uses the effect.

Effects:

| Effect | Example | What it does |
|---|---|---|
| `status` | `{"type": "status", "status": "burn", "chance": 10}` | Gives the foe `burn`, `poison`, `paralysis` or `sleep` |
| `stage` | `{"type": "stage", "target": "self", "stat": "atk", "stages": 2}` | Raises or lowers `atk`, `def`, `spa`, `spd` or `spe` on `self` or `foe` |
| `recoil` | `{"type": "recoil", "percent": 25}` | User takes that share of the damage dealt |
| `drain` | `{"type": "drain", "percent": 50}` | User heals that share of the damage dealt |
| `heal` | `{"type": "heal", "percent": 50}` | User heals that share of its max HP |
| `flinch` | `{"type": "flinch", "chance": 30}` | Foe loses its turn if it has not moved yet |
| `highCrit` | `{"type": "highCrit"}` | Higher critical-hit chance (`highCritChancePercent` in settings.json instead of `critChancePercent`) |
| `protect` | `{"type": "protect"}` | Shields the user from the foe's moves for the rest of the turn, see "Protect, two-turn and recharge moves" below |
| `twoTurn` | `{"type": "twoTurn"}` | Charges on the first turn and strikes on the second, see below |
| `recharge` | `{"type": "recharge"}` | After it hits, the user loses its next turn, see below |

`chance` is a percent and can be left out for "always".

These examples are taken from real moves: `blade-waltz` (stage), `body-ram` (recoil), `absorb`
(drain), `dawn-glow` (heal), `bite` (flinch), `protect` (protect), `dig` (twoTurn),
`colossal-ram` (recharge). A stage effect on `foe` with a negative number,
like `growl`'s `{"type": "stage", "target": "foe", "stat": "atk", "stages": -1}`, lowers the
foe's stat.

### Limited uses (PP)

Each move can be used `pp` times per battle; every creature starts the battle with its moves
full.

- Every attempted move costs 1 PP, even if it misses or nothing happens.
- A two-turn move costs 1 PP on its charge turn and nothing on the turn it strikes.
- A turn lost to sleep, paralysis or flinching costs nothing, and neither does a recharge turn.
- PP stays with the creature when it switches out and back in.

When a creature has no PP left on any of its moves, it uses the fallback attack instead. Its
name comes from `battle.fallbackName` (currently **Desperate Strike**). It has no type, is
physical, never misses and uses the normal damage formula with `battle.fallbackPower` as its
power. Afterwards the user loses `battle.fallbackSelfDamagePercent` of its max HP (at least 1 HP,
unless the percent is `0`) and can faint from it. The name and both numbers are in settings.json.

### Protect, two-turn and recharge moves

These three effects change when a move does its work. This is the real `protect` line:

```json
{"id": "protect", "name": "Protect", "type": "normal", "category": "status", "power": 0, "accuracy": null, "pp": 10, "priority": 4, "effects": [{"type": "protect"}], "description": "Protects the user from most moves this turn; may fail if used repeatedly. Priority +4.", "inLatestEdition": true},
```

All three are written without a `chance`: they always happen, and the checker reports a
`chance` on them as a mistake. `protect` must be on a `status` move; `twoTurn` and `recharge`
must be on an attack (`physical` or `special`).

**`protect`** shields the user for the rest of the turn. While shielded, the foe's attacks,
the foe's status moves aimed at it (such as `growl`) and the fallback attack do nothing; the
battle says "... protected itself!". The foe's moves that only affect the foe itself (such as a
self-heal or a stat raise on `self`) still work.

- It only works if the user moves first that turn. If the foe has already moved, it fails
  ("But it failed!"). That is why `protect` and `detect` have `"priority": 4`. If both sides
  use Protect in the same turn, the slower one fails, because it moved second.
- Used again right after it worked, it is less likely to work. The chance is
  `protectRepeatChancePercent` (settings.json, `battle` section) to the power of the number of
  Protects in a row that worked. With `33`: the second in a row works 33% of the time, the
  third about 11%, the fourth about 4%.
- The row ends on any turn without a working Protect: another move, a failed Protect, a lost
  turn, or leaving battle.

**`twoTurn`** moves, like `dig`, spend the first turn charging ("... is gathering power!") and
strike on the second.

- The charge turn costs 1 PP and never misses. The strike costs no PP and rolls for accuracy as
  usual, so it can miss or be blocked by Protect.
- On the strike turn the creature must use that move: it cannot pick another move or switch out.
- If the creature is asleep, paralysed or flinches on the strike turn, the charge is lost (the PP
  spent on the charge is not given back). Fainting or leaving battle also loses it.

**`recharge`** moves, like `colossal-ram`, cost the user its next turn ("... must recharge!")
if they hit. The user cannot move or switch out on that turn.

- This also happens when the hit knocked the foe out: the recharge turn is then spent against
  the next creature the foe sends in.
- After a miss, or when blocked by Protect, there is no recharge turn.
- A turn spent recharging does not count down sleep: a creature that falls asleep before its
  recharge turn still sleeps for its full number of turns afterwards.

Not done yet (ticket #14): creatures are not hidden from attacks while charging (`dig`, `fly`,
`dive`, `bounce`), charge-turn stat raises (`cranium-charge`, `starfall-ray`) do not happen,
sunlight does not skip the charge (`sunlight-lance`, `sunlight-sabre`), and no move breaks
through Protect yet (`vanishing-strike` is blocked like any other). The move descriptions
already mention these; the game's move list describes only what the battle does.

### Attacks with no power

Some attacks have `"power": null` because their damage works differently, for example:

```json
{"id": "counter", "name": "Counter", "type": "fighting", "category": "physical", "power": null, "accuracy": 100, "pp": 20, "priority": -5, "description": "Deals back double the physical damage the user took this turn. Priority -5.", "inLatestEdition": true},
```

These are allowed, but the `power` must be written out as `null`: leaving it out is reported as
a mistake, so a forgotten number is caught. For now they deal no damage in battle, but any
effects they have from the table above still happen. If they have none, the battle says "But
nothing happened!" (after checking whether the move hit). Like any attack, they do nothing to a
type that is immune to them ("It doesn't affect ..."). They do not count as an attack for the
draft (see creatures.json below).

### Effects that are not in battle yet

The move list also uses some effect names that the battle does not run yet. The checker
accepts them so the game still loads, but in a battle they are simply skipped. If a status
move has only these effects (or no effects at all), the battle says "But nothing happened!".
In the move list they are shown as "Special effect (not in battle yet)".

| Kind | Names accepted but not in battle yet |
|---|---|
| Effect `type` | `ohko`, `trap`, `weather`, `terrain`, `multiHit`, `confuse`, `switchOut`, `selfFaint`, `hazard`, `screen`, `forceSwitch`, `alwaysCrit` |
| `status` | `freeze`, `badly-poisoned`, `random` |
| `stage` stat | `accuracy`, `evasion` |

These are being added one by one in later updates (tickets #9 to #14). Any other name that is
not in either table is still reported as a mistake, so a typo such as `"burnn"` is caught.

## creatures.json

Each creature is one line. This is the real `flopfin` line:

```json
{"id": "flopfin", "dex": 129, "name": "Flopfin", "types": ["water"], "stats": {"hp": 20, "atk": 10, "def": 55, "spa": 15, "spd": 20, "spe": 80}, "movePoolGame": "Edition 9", "movePool": ["flail", "splash", "tackle"]},
```

One or two types. `dex` and `movePoolGame` are kept for reference; the game does not read them. `movePool` is the list the draft rolls move sets from. It needs at least one
move.

- If a creature has fewer moves than `movesPerCreature` (in settings.json), it simply gets its
  whole move pool when drafted.
- A creature needs at least one attack (a physical or special move with power above 0) to be
  offered in the draft. A creature without one is still allowed in the file and can be used by
  the champion, but players never see it in the draft. The checker counts only creatures that
  have an attack when it checks there are enough for the draft.

## Creature icons

Each creature's picture is a file in `public/icons/`, named after the creature's `id`
(`public/icons/flopfin.svg`). To change one, replace that file with your own artwork.

- SVG is the default. To use a PNG, GIF or WebP instead, add the file and point the creature at
  it in `creatures.json`: `"icon": "icons/flopfin.png"`.
- Square images work best. They are shown from 40 to 120 pixels wide, so 256×256 is plenty.
- Draw the creature facing left. The game mirrors it for the player's side of the battle.
- When you add a new creature, run `npm run icons` to create a placeholder picture for it. That
  command never overwrites an existing file.
- `npm run icons -- --force` redraws every placeholder picture. It does not replace pictures
  drawn from names (see below): it leaves a file alone when its `<svg>` tag has
  `data-icon="names"` (every picture made by `--names` has it) or when the file is exactly the
  creature's name-based picture. It does replace any other picture, so protect hand-drawn art
  with `KEEP`.
- To protect a picture from every icon command, add the creature's `id` on its own line in
  `public/icons/KEEP` (lines starting with `#` are comments).

### Icons drawn from names (icon-features.json)

`npm run icons -- --names` draws each creature from the parts of its name: "Cindermane" gets
embers (from `cind`) and a mane (from `mane`). The list that decides this is
`public/data/icon-features.json`. The game itself does not read it; only the icon command does.

```json
"parts": {
  "cind":   ["embers"],
  "mane":   ["mane"],
  "coil":   ["body:serpent"],
  "moth":   ["gauzewings", "antennae"]
}
```

- `features` lists every feature that can be drawn, with what it looks like. `bodies` lists the
  body shapes. Only these names can be used in `parts`; adding a new name also needs a drawing
  in `tools/icon-art.js`.
- `parts` maps a piece of a name (lower case letters) to features. `"body:serpent"` picks the
  body shape instead of adding a feature.
- A name is matched against every part, longest part first, and each letter is used only once:
  in "thornrake", `thorn` wins over `horn`.
- The body comes from the first part (reading the name left to right) that names one. If none
  does, it comes from `typeBodies` for the creature's first type listed there (for example every
  bug-type is drawn on the `bug` body), and otherwise it is `defaultBody`.
- Colours come from the creature's types in types.json: the body is the first type's colour, the
  details are the second type's colour (or a darker shade with one type).

Commands:

- `npm run icons -- --names --dry-run` shows what every icon would be made of, and writes nothing.
- `npm run icons -- --names --from 1 --to 50` redraws creatures 1 to 50 (their order in
  creatures.json). `--from=1 --to=50` works too. Leave out `--from`/`--to` to redraw all of them.

`--from`, `--to` and `--dry-run` only work with `--names`, and `--force` cannot be combined with
`--names`. A misspelt or unknown option, or a number that is missing or out of range, stops the
command with a message before anything is written. Every picture is drawn before any file is
written, so a problem never leaves half of the pictures redrawn.

`--names` replaces the existing pictures of the creatures in range, except creatures with their
own `icon` field and those listed in `public/icons/KEEP`. Pictures of creatures that are no longer
in creatures.json are never touched. If a creature in range matches no part with a feature, the
command lists it and writes nothing; add a part of its name to `parts` and run it again.
Mistakes in the file are reported in plain words, for example
`icon-features.json: unknown feature 'wings2' for name part 'gossa'`. The file may only have the
keys `about` (a note for you), `features`, `bodies`, `defaultBody`, `typeBodies` and `parts`, and
every feature and body it lists needs a drawing in `tools/icon-art.js`
(`icon-features.json: feature 'sparkles' has no drawing in tools/icon-art.js`).

## champion.json

The opponent's name, intro line and team (each with a fixed move set). `statMultiplier` scales
all of the champion's stats: `1.0` is an even fight, `1.1` is hard.

## settings.json

- `draft` — number of rounds, options per round, moves per creature, and whether every drafted
  creature is guaranteed an attack of its own type.
- `battle` — the damage formula's constants, critical-hit chances, and status effect strength.
  Three settings, all required, control the fallback attack used when a creature has no PP left
  (see "Limited uses (PP)" above):
  - `fallbackName` — the name shown in battle: non-empty text (currently `"Desperate Strike"`).
  - `fallbackPower` — its power: a number above `0` (currently `40`).
  - `fallbackSelfDamagePercent` — the share of its max HP the user loses after using it: a
    number from `0` to `100` (currently `25`).

  One more, also required, controls Protect (see "Protect, two-turn and recharge moves" above):
  - `protectRepeatChancePercent` — the percent chance that Protect works again when used right
    after it worked: a whole number from `0` to `100` (currently `33`). `0` means it never works
    twice in a row; `100` means it always does. Each further Protect in a row multiplies the
    chance again.
- `ai` — when the champion switches out of a bad matchup, see below.
- `statusImmunity` — which types cannot be given which status.

### ai

The champion can pull its active creature out when it is losing the type matchup. It only
considers this when all of these hold: its creature is weak to your creature's type, it has no
attack that is strong against yours, it has been in for at least `switchCooldownTurns` turns,
and it has another creature still standing whose matchup is clearly better. Your own creatures
never switch on their own.

```json
"ai": {
  "switchEagerness": 60,
  "switchMinMargin": 1,
  "switchCooldownTurns": 2,
  "twoTurnScoreFactor": 0.5,
  "rechargeScoreFactor": 0.55,
  "protectVsChargeScore": 0.6,
  "protectBaseScore": 0.05
},
```

| Field | Allowed | What it does |
|---|---|---|
| `switchEagerness` | number from 0 to 100 | Percent chance the champion actually switches once a switch is worth it. Higher makes the champion switch more reliably and play a little harder. `0` turns switching off completely (battles then play out exactly as before switching existed). |
| `switchMinMargin` | number, 0 or more | How much better a benched creature's matchup must be than the active one's before switching is considered. Lower means it switches for small gains; higher means only for clear-cut ones, so switches become rarer. |
| `switchCooldownTurns` | whole number, 0 or more | Full turns a creature must stay in before the champion can pull it, including the creature it leads with. Lower makes the champion more slippery (and harder); `0` lets it switch on the first turn. Higher makes switches rarer. |

The last four fields set how much the champion likes Protect, two-turn and recharge moves (see
"Protect, two-turn and recharge moves" above). All are required. The champion scores each move
by roughly how much damage it would do, then picks the best one; these fields change that
score. The computer drafters in `npm run balance` choose their moves the same way, so these
fields affect their moves too.

| Field | Allowed | What it does |
|---|---|---|
| `twoTurnScoreFactor` | number from 0 to 1 | Multiplies the score of a two-turn move, because its hit lands a turn late. `0.5` counts it as half as good as an attack that hits at once; `1` ignores the wait. Lower makes the champion use these moves less. |
| `rechargeScoreFactor` | number from 0 to 1 | Multiplies the score of a recharge move, but only when the hit will not knock your creature out (a knockout is always worth it). `1` ignores the lost turn; lower makes the champion use these moves less. |
| `protectVsChargeScore` | number, 0 or more | The score for Protect, as a share of your creature's max HP, when your creature is about to strike with a charged two-turn move. With `0.6`, Protect usually beats any attack that would do less than about 60% of your creature's max HP (each score gets a small random nudge, so it is not exact). |
| `protectBaseScore` | number, 0 or more | The score for Protect at other times, as a share of your creature's max HP. `0` means it only uses Protect when it has nothing better; higher means it Protects more often. |

Protect always scores `0` right after a Protect that worked, since a repeat is likely to fail.

How `switchCooldownTurns` counts: the turn a creature comes in on does not count, whether it
came in by a switch or after a faint. With `2`, a creature switched in on turn 3, or sent in
when another fainted at the end of turn 3, stays in for turns 4 and 5 and can leave from turn 6
at the earliest. The lead counts from the start of the battle, so it can leave from turn 3.

How the matchup is scored, for `switchMinMargin`: take the creature's best attack against your
creature (2 for double damage, 1 for normal, 0.5 for half, 0 for no effect; 4 or 0.25 when
both of a two-type target's types count), subtract how hard your creature's types hit it (the
worst one, same scale), and add half its remaining HP share. A
full-HP creature with a double-damage attack that takes half damage scores 2 − 0.5 + 0.5 = 2; a
full-HP creature that takes double damage and only has half-damage attacks scores
0.5 − 2 + 0.5 = −1. So a margin of `1` means "at least one step better".

With the shipped values (60, 1, 2) the champion switches in about half of all battles, usually
once. Each value only moves `npm run balance` by a few points, so it is a feel setting more than
a difficulty dial; use `statMultiplier` in champion.json for difficulty.

## Checking balance

After a change, `npm run balance` prints how often three simple computer drafters beat the
champion. Use it to see whether a change made the game easier or harder.
