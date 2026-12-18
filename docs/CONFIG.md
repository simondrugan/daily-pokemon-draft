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
| `pp`, `description`, `inLatestEdition` | Kept for reference. The game does not read them; the move list in the game writes its own description from `effects` |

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

`chance` is a percent and can be left out for "always".

These examples are taken from real moves: `blade-waltz` (stage), `body-ram` (recoil), `absorb`
(drain), `dawn-glow` (heal), `bite` (flinch). A stage effect on `foe` with a negative number,
like `growl`'s `{"type": "stage", "target": "foe", "stat": "atk", "stages": -1}`, lowers the
foe's stat.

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
| Effect `type` | `ohko`, `trap`, `twoTurn`, `recharge`, `weather`, `terrain`, `multiHit`, `confuse`, `switchOut`, `protect`, `selfFaint`, `hazard`, `screen`, `forceSwitch`, `alwaysCrit` |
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
  the opponent, but players never see it in the draft. The checker counts only creatures that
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

## opponents.json

The opponents you can battle. `opponents` is a list with one entry per opponent, and each
creature on an opponent's team is one line with its fixed move set. This is the real entry:

```json
{
  "id": "sable",
  "name": "Champion Sable",
  "intro": "Sable has held the summit for years. Nobody has seen her lose.",
  "difficulty": "hard",
  "statMultiplier": 1.05,
  "team": [
    { "creature": "budrake",    "moves": ["assist-boost", "belly-flop", "blade-waltz", "blossom-waltz"] },
    { "creature": "cindrel",    "moves": ["alloy-talon", "assist-boost", "belly-flop", "bite"] }
  ]
}
```

(Sable's real team has six creatures; two are shown here.)

| Field | Allowed | What it does |
|---|---|---|
| `id` | text, different for every opponent (lower case, like creature ids) | Used by the game to tell opponents apart. Players never see it. |
| `name` | text | Shown in the game ("Challenge Champion Sable"). |
| `intro` | text | One line shown before the battle. Can be left out. |
| `difficulty` | `"easy"`, `"medium"` or `"hard"` | A label shown to the player. It does not change the battle by itself; `statMultiplier` and the team do. |
| `statMultiplier` | number above 0 | Scales all of this opponent's stats: `1.0` is an even fight, `1.1` is hard, `0.9` is gentler. |
| `team` | at least one creature | The creatures, in the order they are sent out. Each needs a `creature` id from creatures.json and a list of `moves` from moves.json. A creature with no attack is allowed here. |

Mistakes name the opponent, for example `opponents.json: "Hiker Moss" has unknown move "x"`.

### Today's opponent

Each day has an opponent, the same for everyone, like the daily draft. It is picked from the
date alone, by position in the list. This means **adding, removing or reordering opponents
changes which opponent each date gets**, including today, so make such changes knowing that
today's opponent may switch. Changing an opponent's team or numbers keeps the dates as they are.
The daily draft itself is not affected by the opponent list.

## settings.json

- `draft` — number of rounds, options per round, moves per creature, and whether every drafted
  creature is guaranteed an attack of its own type.
- `battle` — the damage formula's constants, critical-hit chances, and status effect strength.
- `ai` — when the opponent switches out of a bad matchup, see below.
- `statusImmunity` — which types cannot be given which status.

### ai

The opponent can pull its active creature out when it is losing the type matchup. It only
considers this when all of these hold: its creature is weak to your creature's type, it has no
attack that is strong against yours, it has been in for at least `switchCooldownTurns` turns,
and it has another creature still standing whose matchup is clearly better. Your own creatures
never switch on their own.

```json
"ai": {
  "switchEagerness": 60,
  "switchMinMargin": 1,
  "switchCooldownTurns": 2
},
```

| Field | Allowed | What it does |
|---|---|---|
| `switchEagerness` | number from 0 to 100 | Percent chance the opponent actually switches once a switch is worth it. Higher makes the opponent switch more reliably and play a little harder. `0` turns switching off completely (battles then play out exactly as before switching existed). |
| `switchMinMargin` | number, 0 or more | How much better a benched creature's matchup must be than the active one's before switching is considered. Lower means it switches for small gains; higher means only for clear-cut ones, so switches become rarer. |
| `switchCooldownTurns` | whole number, 0 or more | Full turns a creature must stay in before the opponent can pull it, including the creature it leads with. Lower makes the opponent more slippery (and harder); `0` lets it switch on the first turn. Higher makes switches rarer. |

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

With the shipped values (60, 1, 2) the opponent switches in about half of all battles, usually
once. Each value only moves `npm run balance` by a few points, so it is a feel setting more than
a difficulty dial; use `statMultiplier` in opponents.json for difficulty.

## Checking balance

After a change, `npm run balance` prints how often three simple computer drafters beat each
opponent, one block per opponent. Use it to see whether a change made the game easier or harder.
