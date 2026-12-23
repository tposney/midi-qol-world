# Exploration turns in Midi QOL World (plan, 2026-12-22)

Decided (Tim, 2026-12-22): Exploration Budget's replacement for midi-next is a part of Midi QOL World, public. This plan
reviews each Exploration Budget (EB) feature against midi-next, Midi QOL World and the 2024 rules, and says what the
new part does. Nothing is built.

Sources read: `modulesrc/exploration-budget` (README, `scripts/`, 1,801 lines), this module's README and TODO,
midi-next `services/economy/`, `services/interactions/defaults.ts`, `lib/entries/hideSearchActions.ts`,
`apps/hub/outOfCombat.ts`, and the 2024 rules in midi's SRD folder (`content24`: PHB Travel Pace, DMG Travel Terrain).

## What it is for now

Running time outside combat at a table: the party acts in turns of a set length, each creature's movement and
actions spend that turn's time, and when everyone has ended the turn, world time moves on and what depends on time
follows (lights, durations, encounter checks). Everything a creature *does* in a turn is already midi's or World's
(Search, Hide, Help, doors, locks, traps, objects); the new part owns only the clock, the budget and what time passing
does.

It is off by default, has its own switch (not gated by midi's interactions switch), and is dormant on a scene while a
combat runs there.

## Feature review

Verdicts: **keep** (move into World), **change** (keep the idea, do it differently), **gone** (covered by midi or
World already), **drop** (not carried over).

### The turn

| EB feature | Verdict | Now |
|---|---|---|
| Turn length (multiplier in rounds, or minutes) | keep | One setting: the turn's length in minutes (default 1, i.e. 10 rounds). EB's "multiplier" in actions becomes derived: a turn of N minutes holds N × 10 rounds' worth of actions. |
| Time budget in actions, spent by actions and movement | keep | The same model, checked against the 2024 table: at Normal pace a minute covers 300 ft, which is a speed-30 creature moving every round. So a round's movement at speed is one round of time, as EB has it. |
| Participants (player-owned tokens by default) | keep | |
| End turn per token; advance when all have; GM advances any time | keep | In midi's hub (turn area), not a separate panel. |
| Advancing moves world time on | keep | Durations then end through core and DAE as for any time advance; World does nothing extra for effects. |
| Turn log card | keep | Shorter: time passed, who did what, lights running low or out, the encounter check. |
| Dormant during combat | keep | Combat start on the scene ends the running exploration turn (time already spent is not refunded); combat end starts a fresh one. |
| Active setting | keep | As the part's switch. |

### Pace

EB's paces were its own: *careful* (1.5× time, can stay hidden while moving), *normal*, *dash* (½ time, passive
Perception notices nothing, can't stay hidden). The 2024 rules define three travel paces with different effects
(PHB, Travel Pace):

| Pace | Per minute | Effect |
|---|---|---|
| Fast | 400 ft | Disadvantage on Wisdom (Perception or Survival) and Dexterity (Stealth) checks |
| Normal | 300 ft | Disadvantage on Dexterity (Stealth) checks |
| Slow | 200 ft | Advantage on Wisdom (Perception or Survival) checks |

**Change**: use the 2024 paces. Movement costs time × 3/4 (Fast), × 1 (Normal), × 3/2 (Slow). Each pace is a status
effect on the token with midi's advantage / disadvantage flags for those skills, so rolls, midi's roll tooltips and
passive scores (−5 / +5) follow from midi without code of World's. EB's "can stay hidden only when careful" and
"passive Perception notices nothing at dash" are dropped: the rules give modifiers, not bans.

Open point: the pace is the party's in the rules (a group travels at one pace); EB made it per token. Proposed: per
token, defaulting to the party's, since dungeon turns split the party.

### Movement

| EB feature | Verdict | Now |
|---|---|---|
| Ruler shows movement left, red past the budget | change | midi's movement budget and its ruler display, given an out-of-combat budget (below). |
| Over budget: stop at the line / refuse / allow with warning | change | midi's movement enforcement, the same three behaviours if midi's don't already cover them. |
| Its own `preMoveToken` clamp | drop | midi already has three `preMoveToken` handlers (budget, opportunity attacks, grapple). A fourth that clamps the same move is the overlap the release plan flagged. |
| GM moves free; config, HUD, paste and forced moves never charged | change | midi's forced-move test (`isForcedAction`) and a GM-moves-free setting. |
| Undo refunds the last move | change | midi refunds from core's movement history, which core keeps only during combat, so outside combat World records the moves itself and refunds from that record. |

**The engine question.** midi's `movementState` returns nothing outside combat (`services/economy/movement.ts:51`):
spent movement is core's movement history, kept only while a combat runs. For World to reuse midi's budget, ruler and
enforcement, midi needs one extension point: an out-of-combat movement provider (spent and allowed for a token), which
World registers while an exploration turn runs. (Built 2026-12-22 as the `movement` service in midi's services
framework: stage 1.) Size: a provider slot in `movement.ts`, `movementState` asking it
when there is no combat, and the enforcement/ruler paths already going through `movementState`; tens of lines in midi,
plus World's provider. The alternative, with no midi change, is World keeping EB's own clamp and ruler label (EB's
`movement.mjs`, `ruler.mjs`, `logic.mjs` `clampPath`: ~300 lines ported), which duplicates midi's. This is an engine
change, so it needs your go-ahead.

### Actions

The 2024 exploration actions are Search (Insight, Medicine, Perception, Survival), Study (Arcana, History,
Investigation, Nature, Religion), Influence and Hide; midi's hub already offers them out of combat as skill buttons,
at no cost (`apps/hub/outOfCombat.ts`).

| EB action | Verdict | Now |
|---|---|---|
| Search (secret doors within a radius, sight from the searcher's client) | gone | midi's `search` action finds World's hidden things: anything with a Find DC, secret doors included, within Search's reach on midi's Interactions tab, with its sight rule. |
| Listen | gone | Search with Perception. |
| Track | gone | Search with Survival. |
| Hide (DC 15, Hiding status, total kept for the GM) | gone | midi's `hide` action. EB's "exploration ends hiding" setting is dropped (2024 Hide ends on noise, an attack, a verbal spell or being found, not on moving). |
| Help (advantage on an ally's next exploration check) | gone | midi's Help interaction (`services/interactions/defaults.ts`). |
| Pick a Lock, Force, Spike, Check for Traps, Disarm | gone | World's lock and trap interactions, which do more (keys, jams, one attempt, trap items, level bands). |
| Light a Torch | keep | See Light. |
| Forage, Navigate | drop for now | In the 2024 DMG these are journey activities with DCs per terrain (Travel Terrain table), resolved per journey stage, not per dungeon turn. They belong to an overland travel mode, if one is wanted (decision below). On Ember worlds overland travel is Ember's hex travel. |
| Costs per action (*Configure Actions*) | change | Each exploration action costs time from the turn: a cost per action (rounds), set on midi's hub row or World's settings. Search, Study, Influence and Hide: 1 round by default (they are actions); door and trap interactions: their midi cost (action = 1 round, object interaction = free). |

The one new piece here is charging time for a use outside combat. midi's economy spends nothing outside combat
(`cost.ts`: the action is charged only `inCombat && isTurn`), so World charges the turn's time itself when an
exploration action, or one of its interactions, completes during an exploration turn. Proposed through midi's public
use points (a `use.completed` listener), no midi change.

### Light

| EB feature | Verdict | Now |
|---|---|---|
| Light a torch (1 h), lantern (6 h), candle (1 h), *Light* (1 h) | change | Torch, lantern and candle: an interaction on the carried item that uses one up (Oil for a lantern) and applies an effect with that duration setting the token's light. *Light* is a spell: left to the spell's own automation. |
| Burn down each turn | gone | An effect with a duration ends as world time advances (DAE/core), restoring the light. midi's hub already shows light effects with their time left. |
| Turn log warns of a light running out | keep | From the light effects' remaining time. |

Check first: whether midi-qol-content or dnd5e already automate Torch, Lamp, Lantern and Candle (Continual Flame and
Prestidigitation are in Content; a torch item was not found by name).

### Random encounters

| EB feature | Verdict | Now |
|---|---|---|
| Every N turns, roll a die (1d6), encounter at or under the target, draw a table | keep | |
| Noise (forcing a door, failing a lock by 5+) rolls a check at once | change | World raises its own door/lock events; the encounter check listens to them, so it works for World's locks and chests too. |

### Doors in the wall configuration

EB and midi both added door fields; on 2026-11-29 the schema chosen was midi's `flags.midi-qol.search/door/object`.
With EB's door features gone, nothing reads EB's fields; a one-off conversion (macro or the part's first start) moves
any EB DCs and spiked state to World's lock data.

## Gaps this review found outside the exploration turn

- **Passive noticing as tokens move** (EB's `passiveSearch`): World has no passive Perception check against Find DCs
  when a creature moves. It is useful in and out of exploration turns. Proposed: a World setting, checked on a
  player's token move against hidden things within Search's reach, using midi's passive score (so pace and other
  modifiers apply).
- **Noise events** from doors and locks (above).

## What midi already gives, and what it lacks (checked 2026-12-22)

- **Movement check** `checkMovement` (`services/economy/movement.ts:136`): free for GM moves, undo, paste, config,
  `ignoreCost`, forced actions; otherwise ok / warn / refuse against `movementState`. The budget check has no "stop at
  the line" (a move past the budget is warned or refused whole), but midi already stops moves partway: opportunity
  attacks refuse a move in `preMoveToken` and make it again in parts up to the crossing, where a rule can halt it
  (`opportunity.ts` `onPreMove` / `splitMove`, using `getCompleteMovementPath`); grapple remakes the grappler's move
  with its dragged creatures. It recomputes `allowed` from speed and dashes itself (line 160), so a provider
  must be asked there too, not only in `movementState`.
- **Ruler**: midi draws no movement-left label or past-budget colour on the ruler (only the opportunity-attack and
  grapple code touch moves). EB has both (`ruler.mjs`).
- **Hub**: shows `remaining/allowed` movement from `economy.movement` (`apps/hub/midiSections.ts:630`), so a provider's
  numbers appear there with no hub change. Sections are public: `MidiQOL.hub.sections.register` (`apps/hub/setup.ts:137`).
- **Use points**: `use.completed` is an entry event (`lib/entries/useEvents.ts:859`); World already registers rule
  homes and events through `MidiQOL.entries`.
- **Search, Hide, Help**: `lib/entries/hideSearchActions.ts`, `services/interactions/defaults.ts`; World's hidden things
  are a Search contributor (`src/interactions/hidden.ts:130`).
- **World's patterns** to follow: settings in `src/settings.ts`, GM work through `src/socket.ts` (`registerGMHandler`,
  `asGM`), pure rules in `src/logic.ts` (node unit tests), setup order in `src/midi-qol-world.ts`.

## Implementation

### Stage 1: midi, the movement service (decided 2026-12-22: a service in midi's framework)

The movement budget is a service in midi's services framework (`api/services.ts`), as forced movement, reach and the
rest are; no separate registration API.

- [x] `movement` (single) service, `services/economy/movement.ts`: `MovementProvider.state(token, action, extras)`
  returns the `MovementState` (`spent`, `speed`, `dashes`, `allowed`, `remaining`, `action`, `units`, and `history`:
  spent is core's movement history, so a planned move's own history cost counts), or undefined where nothing limits
  the token. midi registers its combat turn as the provider (`midiMovement`: none outside the token's combat).
- [x] Extra movement is the economy's, not the provider's: midi reads the Dashes taken from the turn window's counter
  (whatever paid for them: an action, Cunning Action's or Step of the Wind's bonus action; the Dashing status set by
  hand counts as one) and passes them as `extras`; the provider decides what they add (midi's: the speed again per
  Dash). The ledger works outside combat (a window effect, ended when time passes), so a Dash taken in an
  exploration turn reaches World's provider the same way.
- [x] `movementState(ref, action?)` (`MidiQOL.economy.movement`) and `checkMovement` read through the service;
  `checkMovement` takes `allowed` from the state and `spent` from it unless it is history-based.
- [x] Test 160.8: a provider wrapping midi's gives a budget outside combat; the check passes within it and refuses past
  it; a Dash taken reaches it. Batches 160, 161, 162, 164, 168, 171 pass (50, 1 pending as before).
- [ ] World (stage 3): `MidiQOL.services.wrap("movement", "midi-qol-world.exploration", next => ({ state: (t, a, x) =>
  next?.state(t, a, x) ?? explorationState(t, a, x) }))`, recording spent movement itself after each move
  (`moveToken`; core keeps no history outside combat) and refunding on undo from its own record.
- [ ] Opportunity attacks and grapple drag need no change (combat only).
- [ ] *Optional, general*: "stop at the line" as a third value of Enforce movement, in combat and out, built on the
  opportunity attacks' refuse-and-remake: find where the complete path (`getCompleteMovementPath`) passes the budget
  (EB's `clampPath` does the arithmetic, including a point inside a segment), refuse the move and make it again to that
  point. Share the "make the move again up to a path index" part of `splitMove` rather than writing a second one.
  The remade move goes through `preMoveToken` again, so opportunity attacks and grapple see the shortened move; the
  budget handler must come first (a `preMoveToken` handler returning false stops the later ones), or two handlers
  would each remake the same move. ~60–80 lines with the shared part.
- [ ] *Optional*: a movement-left label on the ruler (EB `ruler.mjs`, ~50 lines); midi has none (checked by search only).

### Stage 2: World, the exploration turn

New `src/exploration/` (World's first folder for a part not about objects):

- [ ] `settings.ts`: `exploration` (on/off, default off), `explorationMinutes` (turn length, default 1),
  `explorationParticipants` (player-owned / all with a player owner / chosen), `explorationTurnLog` (on),
  encounter settings (stage 5). The turn state `explorationState` (world, not shown in the config).
- [ ] `state.ts` (from EB `state.mjs`): `{ turn, startedAt (world time), scene, entries: { [tokenUuid]: { moved,
  moves: [{cost, time}] (last 20, for undo), rounds (time used by actions), ended } }, log }`. GM-only writes through a
  queue on the latest state (EB's `mutate`); players ask through `asGM`.
- [ ] `logic.ts` additions (unit tested): rounds in a turn (`minutes × 10`), time used (`rounds + movement time`),
  movement time for a distance (`distance ÷ speed × paceFactor`), movement left
  (`speed ÷ paceFactor × rounds left`), the turn summary text.
- [ ] `turn.ts` (from EB `turn.mjs`): `endTurn(token)`, `advance()` (GM): `game.time.advance(minutes × 60)`, reset the
  entries, post the turn log, run the encounter check; when every participant has ended, the GM's client advances.
- [ ] Dormant in combat: `combatStart` on the scene ends the running turn without advancing time (the combat takes
  over the clock); `deleteCombat` / combat end starts turn `n + 1` from the current world time. No budget while
  `combatOfToken(token)` (midi's combat budget answers instead).
- [ ] Scene: the turn belongs to the scene the participants are on; a token on another scene has no budget. (EB kept
  one world-wide state; one active exploration scene at a time is proposed.)
- [ ] Hub section (`MidiQOL.hub.sections.register`, `when`: exploration on, no combat): the turn number and time
  left, End turn for the hub's token, and for the GM Advance and a list of participants with ended / time left. Hub
  actions `exploration.endTurn`, `exploration.advance`.
- [ ] Turn log card (from EB `templates/turn-log.hbs`): time passed, per creature what it did (moves, actions), lights
  running low or out (stage 5), the encounter roll; a GM-only part for encounter results.
- [ ] Lang keys under `midi-qol-world.Exploration.*`; README section.

### Stage 3: World, pace and movement

- [ ] Three statuses `midi-qol-world.paceFast`, `paceNormal` (shown only when not the default), `paceSlow`, added to
  `CONFIG.statusEffects` at init, each with dnd5e's own roll mode changes, not midi's flags: Fast
  `system.skills.prc / sur / ste.roll.mode` −1, Normal `system.skills.ste.roll.mode` −1, Slow
  `system.skills.prc / sur.roll.mode` +1. Checked 2026-12-22: dnd5e 6.1's passive score adds ±5 from those fields
  (`dnd5e.mjs` ~86432, `AdvantageModeField.combineFields` over the skill's and ability's `roll.mode`), and midi reads
  the same fields on every skill roll (`patching.ts:1840` `systemRollModeFields`) and names their sources
  (`RollModifierTracker.ts`). midi's `flags.midi-qol.advantage/disadvantage.skill.*` are applied only when a check is
  rolled: they never reach passive scores (midi has no passive code; `lib/hiding.ts:74` reads dnd5e's `passive`).
- [ ] Choosing the pace: a hub row (three buttons) for the token, and for the GM the party's pace; a token's pace is
  its status, else the party's (decision 2). Exploration off or a combat started: the statuses are left alone, but
  their flags apply only during an exploration turn (a `when` on the status effects isn't available, so the statuses
  are removed when the turn ends for combat and put back after, or the pace is kept in the state and the effect is
  applied only while the turn runs; the second is proposed).
- [ ] Pace factor: Fast 3/4, Normal 1, Slow 3/2 of the time per foot (from 400/300/200 ft per minute).
- [ ] `movement.ts`: World's wrapper of midi's `movement` service (stage 1). The turn's budget is time: a
  `moveToken` handler charges each move the time it took at the pace in force then (cost × the pace factor) and adds
  its distance to the entry; `state(token, action, extras)` = spent from the entry, allowed = spent + time left × the
  current pace's rate for the token's speed (midi's `speedFor`, so conditions and movement types are dnd5e's). A pace
  changed partway through the turn changes only the rest of it.
- [ ] Dash: the rules define it per turn of combat (extra movement equal to your Speed for the current turn) and tie
  it to no travel pace, so the exploration provider ignores `extras.dashes` (decided 2026-12-22). A house-rule setting
  `explorationDashAddsSpeed` (off) adds the speed's worth of distance per Dash, as in combat. EB's *dash* pace (half
  the time, no penalties) was EB's own and is not carried over.
- [ ] Undo: World's own `preMoveToken` / `moveToken` with `method: "undo"` pops the last recorded move and refunds it
  (EB `undoMovement`); setting `explorationUndoRefunds` (on).
- [ ] GM moves free (midi's rule); a setting to charge them is not carried over.

### Stage 4: World, time for actions

- [ ] A table of costs in rounds, World settings with defaults: Search, Study, Influence, Hide 1 round; Help 1;
  World's interactions by their midi cost (action 1 round, object interaction 0); light a torch 1 round. Per-action
  overrides in one settings menu (replacing EB's *Configure Actions*), not a field per action.
- [ ] Charging: on `use.completed` of a use by a participant during an exploration turn, the use's activation
  (action / bonus action → 1 round, minutes / hours → that time) is added to the entry; for midi's hub exploration
  buttons (skill checks with no activity) and World's interactions, the interaction's completion adds its cost. Find
  where the hub's `exploreSkill` action and midi's interaction runner raise a completion World can listen to; if
  neither does, a `midi-qol.interactionCompleted` hook in midi is a small engine addition (to ask).
- [ ] A use costing more time than is left: allowed, with the turn's time going negative and the log saying so
  (refusing a skill check at the table is unhelpful); or refused, as a setting. Proposed: allowed, shown in red.
- [ ] Help's advantage lapses when the turn advances: midi's Help effect ends on the helper's next turn
  (`specialDuration`); outside combat check what ends it, and end it on `advance()` if nothing does.

### Stage 5: World, light, encounters, noticing

- [ ] Check first: dnd5e 6.1's Torch, Lamp, Lantern (Bullseye, Hooded), Candle and Oil items and whether dnd5e or
  midi-qol-content already give them a light effect.
- [ ] Light interaction (self, `midi-qol-world.light`): offered for a carried light item (by identifier: `torch`,
  `lamp`, `bullseye-lantern`, `hooded-lantern`, `candle`); uses one torch or candle, or one flask of oil for a lamp or
  lantern; applies an effect with the item's duration (torch 1 h, lamp and lantern 6 h per flask, candle 1 h) and a
  `ATL.light` / token light change (DAE), so the light goes out when the effect ends as world time passes. Extinguish:
  delete the effect. Works with or without exploration turns.
- [ ] Turn log: light effects ending within the next turn, and those that ended (from their remaining time at
  `advance()`).
- [ ] Encounter check (from EB `logic.mjs`): every N turns (0 = off) roll the formula (1d6) as a GM whisper; at or
  under the target, an encounter; draw the chosen table for the GM. Settings: every, formula, target, table.
- [ ] Noise: World raises `midi-qol-world.noise` with the creature and the cause from `locks.ts` (a forced lock or
  door, a pick failed by 5 or more); the encounter check rolls at once when `explorationNoiseCheck` is on.
- [ ] Passive noticing (setting `passiveNoticing`, off): on a player token's `moveToken`, the GM compares the token's
  passive Perception (dnd5e's, with midi's advantage flags) with the Find DC of hidden things within Search's reach
  that its side hasn't found, and finds them as Search would (`hidden.ts`'s finding code, called with `passive: true`);
  each thing is checked once per token until it changes (EB's `noticedBy`). Works with or without exploration turns.

### Stage 6: tests

World's Quench module `dev/midi-qol-world-tests`, new batch 10 `quench.midi-qol-world.exploration`:

- [ ] Turn: starting, ending per token, advancing when all have (world time moved by the turn length), GM advance,
  combat start ending it and combat end starting the next (from EB batches 1 and 6).
- [ ] Budget: movement spends time at each pace; a move past the budget refused under Enforce (and stopped at the
  line, if built); undo refunds; GM moves free; a token in combat gets midi's combat budget, not the exploration one.
- [ ] Pace: each status's advantage / disadvantage on Perception, Survival and Stealth checks and passive scores.
- [ ] Actions: a Search, a Hide, a lock pick charged their rounds; Help lapsing on advance (from EB batch 2).
- [ ] Permissions: a player ends their own token's turn, can't end another's or advance (from EB batch 7).
- [ ] Off switch: exploration off charges nothing and shows nothing (from EB batch 8).
- [ ] Light: lighting uses up the item and sets the light; the light goes out after its time; the log warns.
- [ ] Encounters: the check every N turns with a fixed roll; noise checks.
- [ ] Passive noticing: a secret door found by passive Perception, once.
- [ ] EB batches 3–5 (search, doors, hiding): compare their cases with World's batches 3 and 6 and midi's search/hide
  tests; add any missing case (search beyond reach, a door seen only in the dark, a spiked door forced from the far
  side, a found trap reported to the party) to those batches.
- [ ] Unit tests (`tests/logic.test.ts`): time and movement arithmetic, pace factors, the encounter check; EB's
  `clampPath` tests move to midi's tests if stop-at-the-line is built there.

### Stage 7: migration and docs

- [ ] EB door data: a GM menu button (World settings) converting EB's wall flags (DCs, spiked, trap) to World's lock
  record on every scene, reporting what it changed; dry run first.
- [ ] EB settings with a counterpart (turn length, encounter settings, search radius as Search's reach) shown in the
  conversion report for the GM to copy; not converted silently.
- [ ] World README: an Exploration turns section (how a turn works, pace, budget, actions' time, light, encounters,
  settings table); midi wiki Companion Modules page; World CHANGELOG at release.
- [ ] EB README: midi-next users go to Midi QOL World (decision 5 decides the rest).

## Size

| Stage | Where | New lines (rough) | Server runs |
|---|---|---|---|
| 1 movement service (+ optional stop-at-the-line, ruler label) | midi-next | done, ~60 (+ ~60–80, + ~50) | movement batches |
| 2 turn | World | ~400 | — |
| 3 pace and movement | World | ~200 (+ ~300 without stage 1) | — |
| 4 time for actions | World (+ maybe a midi hook) | ~120 | — |
| 5 light, encounters, noticing | World | ~300 | — |
| 6 tests | World tests | ~500 (batch 10) | World batches 3, 6, 10 on quench-test |
| 7 migration and docs | World | ~150 + docs | one tp-game-v5 session |

## Decisions

1. ~~**The movement provider in midi** (engine change) or World's own clamp and ruler label.~~ Decided 2026-12-22: a
   `movement` service in midi's services framework (built, stage 1).
2. **Pace per token or per party.**
3. **Overland travel** (Forage, Navigate, journey stages with the Travel Terrain DCs and exhaustion past 8 hours): a
   later World mode, or not at all. Ember worlds travel by Ember's hex map.
4. **14.20.0 or after.** It is new code in World, which releases with midi 14.20.0; it could follow in a World point
   release.
5. **Exploration Budget itself**: frozen as it is (it still serves dnd5e worlds without midi-next, v13–v14), or retired.
   It is supporter-only; World is public.
6. **Stop at the line and a ruler label in midi** (stage 1, optional): general movement features for combat and
   exploration (engine change), or out-of-combat moves only warned or refused as in combat today.
7. **A completion hook for hub skill buttons and interactions** (stage 4), if neither raises one World can listen to:
   a small midi addition.
8. **One exploration scene at a time** (stage 2), not EB's world-wide state.
9. **A use costing more time than is left**: allowed and shown (proposed), or refused.
