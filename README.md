# Midi QOL World

World generic actions for [Midi QOL](https://github.com/tposney/midi-qol) (midi-next) and D&D 5e: looting, items on the
ground, containers, doors, locks, traps, attackable objects, objects with rules (levers, notes, floor traps), hidden
things, pickpocketing and sending items to other characters. It also gives ammunition back after a fight.

Every generic action is one of midi's. Midi decides where it is offered, how far it reaches, whether the creature must see
its target, and what it costs in combat. The module uses midi's public API only (`MidiQOL.genericActions`,
`MidiQOL.services`, `MidiQOL.entries`, `MidiQOL.items`), so it also shows what another module can do.

Documentation: the [Midi QOL wiki](https://github.com/tposney/midi-qol/wiki):
[Companion modules](https://github.com/tposney/midi-qol/wiki/midi-next-Companion-Modules), and objects' rules and actions in [Rules](https://github.com/tposney/midi-qol/wiki/midi-next-Rules) and
the [Action reference](https://github.com/tposney/midi-qol/wiki/midi-next-Action-Reference#5-midi-qol-worlds-object-actions-7). Developers: see [docs/Architecture-2026-12-11.md](docs/Architecture-2026-12-11.md).

## Requirements

- Foundry VTT 14, D&D 5e 6.1.0 or later.
- Midi QOL 14.20.0 or later (midi-next), socketlib, lib-wrapper.
- Recommended: Item Piles (with its D&D 5e support module). See [With and without Item Piles](#with-and-without-item-piles).
- Optional: Midi QOL Editor, to edit an object's rules in its item view.

Most of the module follows midi's generic actions switch: with midi's generic actions off, world targets, canvas controls,
attackable objects and the Midi QOL settings parts for objects are off too.

## Installing

In Foundry, *Install Module* and paste the manifest URL:

    https://github.com/tposney/midi-qol-world/releases/download/latest-next-beta/module.json

It is published on the same beta line as midi-qol 14.20 (`latest-next-beta`): Foundry offers its later releases to
those who installed from this URL.

## How generic actions work

### The creature that acts

A generic action is always done by a creature (a token). On the canvas, that is the user's controlled token, else their
assigned character's token on the scene. The GM acts with whatever token they control.

### Where a generic action is offered

- **Token HUD and midi's hub.** Midi lists the generic actions the acting creature has with its target: a creature or
  pile it targets, or its world target (below). Self generic actions (Drop shield) are listed for the creature itself.
- **Canvas controls.** On the token layer, a lever icon is drawn on each tile, region, light, sound, drawing and note
  that the acting creature has a generic action with. It is drawn only where the user can see. A click does the one thing
  that can be done now, or opens a list. The list shows what can't be done now with its reason, and has Target / Stop
  targeting. A right click makes the object the user's world target.
- **Door controls.** Core's door control stays. A player's left click on a locked door, and any right click on a door,
  opens the list of door generic actions. With *Door controls use the door generic actions* on, a player's left click on an
  unlocked door is the creature's Open or Close (see [Doors](#doors)).
- **World target.** Each user has at most one world target beside their token targets: a door or wall, a tile or a
  region. Press T over a door control, a tile or a region (the *Target a door, tile or region* keybinding), or right
  click an object's control. A reticle in the user's colour marks it for everyone. Targeting a token without Shift
  clears it, and the other way round; Shift keeps both. Midi's hub and turn model offer the world target's
  generic actions. An attack can hit a world-targeted object (see [Attackable objects](#attackable-objects)).
- **Item context menu.** *Send to…* on an item's right-click menu (see [Sending items](#sending-items)).

### Reach and sight

Each generic action has a default range and a sight rule (table below). The GM changes them per generic action on midi's
Generic Actions tab, one row each. The lock and trap generic actions share one row per action across doors, chests and
carried containers (for example *Pick a lock*, *Force open*). An object's own Access part (below) overrides the range
for everything done to that object, or makes it GM only.

### Costs in combat

In a running combat each generic action costs from the creature's turn, through midi's economy:

- **Action**: the Utilize action (pick, force, search for traps, disarm, spike, loot, pickpocket, drop a shield).
- **Object interaction**: the one free object interaction per turn (open, close, lock or unlock with a key, pick up,
  take from a container). A second one in the same turn costs the action, as midi decides it.
- An object's rules choose their own cost (`takes`, below).

Out of combat nothing is spent.

## What a creature can interact with

### Defeated creatures and piles (Loot)

A creature can loot a defeated creature (dnd5e's Dead status, or an NPC at 0 hit points), an unconscious one (a
character at 0 HP among them) or an Item Piles pile.

- With Item Piles: the body becomes a pile the first time it is looted (kept when empty, shown as the creature), and
  Item Piles' window opens for the looter. A player's click on a pile goes through the Loot generic action, so reach,
  sight and cost apply however they loot. The GM's clicks are Item Piles' own.
- Without Item Piles: the module's window lists the body's physical items (top level; a container goes with its
  contents; natural weapons and armour stay) and its coins. The looter ticks what to take and how many coins. The GM's
  client moves them and a chat message says what was taken.

With *Loot everything in sight* on, a creature is also offered *Loot in sight* on itself. It is the same looting with
the targets chosen for the looter: every pile and every defeated or unconscious creature that Loot reaches (its range
and sight: the Loot row of *Generic action reach* in this module's settings or on midi's Generic Actions tab; raise the range
there to loot a room). It is offered while one of them has something to take; one with nothing left is still listed,
after the others, with "Nothing to take."
Hidden tokens are left out. The module's window then has a part for each of them; Item Piles opens its window for each.
It is not offered to a creature in a combat that has started: there, Loot takes one body at a time.

In the module's window a looter that is a member of a group (dnd5e's group actors, the party among them) chooses who
gets it: itself, or one of its groups, whose inventory then gets the items and coins. The chat message names the group.

The *Loot with* setting chooses between the two; another module can add its own (see [For module authors](#for-module-authors)).

### Items on the ground

Without Item Piles handling drops, an item dragged onto the map (off any token) is put on the ground: a world item in
the Items folder *Midi QOL World: on the ground* and a tile on its square showing the item's image. From a character
it is moved; from the sidebar or a compendium it is a copy (GM only). Only physical items can be dropped.

- **Pick up** puts the item (a container with its contents) on the creature and removes the tile.
- Deleting the tile deletes its item and contents; deleting the item deletes its tile.
- The GM has a control on every ground item, with or without a token: drag it to move the item to another square;
  click it to open the item's sheet (with a token selected, *Edit* is listed beside the creature's generic actions).
- Midi's drag-and-drop targeting (midi's *Drag and Drop Targeting* setting) takes precedence: with it on, drops on the
  map are left to midi.

When midi's rules make a creature drop something (a `drop` action, such as Command), it lands on a free square beside
the creature (no token there, no ground item there, no wall between; the squares it faces first), else in its own
space. With no token on a scene the item is only unequipped.

### Containers and chests

A container item on the ground is a lock holder: it can have a lock and a trap, kept on the item so they travel with
it. It can be opened, closed, locked, picked, forced and searched for traps like a door. Once open, **Take from it**
lists its contents and coins.

A carried container keeps its lock. While it is locked, players can't see its contents, nor move anything in or out
(the GM can). Its sheet says it is locked and has a *Generic Actions* button for Unlock, Pick, Force and the trap
generic actions, done by the creature carrying it.

A container's rules, and its activities' and effects' rules, are the GM's: a player who owns the container can't
edit them.

### Doors

With *Doors, locks and traps* on, a door wall is a lock holder. Its state is the door's own (open, closed, locked).
Opening a door, however it is opened (a generic action, core's control, a macro), sets off its armed trap on the creature
that opened it (the token named by the generic action, else the user's nearest token within 10 ft).

With *Door controls use the door generic actions* on, a player's click on an unlocked door is the creature's Open or
Close: within reach, the object interaction in combat, its trap and rules going off for that creature. A player with
no creature on the scene, a paused game, or the GM, gets Foundry's own click.

A barred or spiked door doesn't open from its control, the GM's click included. The GM's Alt-click opens it and leaves
it barred or spiked.

### Locks

A lock has a Pick DC (thieves' tools), a Force DC (Strength (Athletics)) and any number of keys (see
[Keys and master keys](#keys-and-master-keys)).

- **Pick the lock**: thieves' tools against the Pick DC; a success unlocks it (still closed). Without thieves' tools, a
  creature proficient with them rolls with disadvantage; anyone else can't try. With *Failed picks jam locks*, a pick
  failing by 5 or more jams the lock: no picking until it is forced open or the GM repairs it. The key still works.
- **Force**: Athletics against the Force DC; a success opens it and breaks the lock (and removes a bar or spikes,
  clears a jam).
- **Unlock / Lock with the key**: needs one of the lock's keys, or a master key of where it is; a broken lock can't be
  locked. Locking forgets earlier pick and force attempts.
- **Barred or spiked shut** (doors only): the door is held shut from one side. Unlocking or picking it leaves it held
  shut; from the other side it has to be forced, against its Force DC + 5. From the side it is held from, **Remove the
  bar or spikes** (no roll) releases it, and Open says to do that first.
  - A creature **spikes** a door with iron spikes (dnd5e's *Spikes, Iron*, or an item named "Iron Spikes"): one is used
    up, and the side it stood on is recorded.
  - The GM **bars** a door in its lock settings: *Barred or spiked*, and *Barred or spiked from* with the door's two
    sides named by compass (the north side, the south-east side...). *Neither side*: nobody can release it, so it can
    only be forced.
- A lock that "can't be picked" is a very high Pick DC with its key set; a door that can't be opened from outside is
  one barred from the inside.
- With no DC of its own, *Default Pick DC* and *Default Force DC* apply (0: that action isn't offered).
- With *One attempt at each lock*, each character gets one try at picking, forcing, finding its trap and disarming
  it. Attempts are recorded on the lock; the GM can reset them.

### Keys and master keys

**What a key is.** An item with the **Key** property, which the module adds to dnd5e's item properties for loot, tools,
consumables, equipment and containers (a checkbox beside *Magical* on the item's sheet). Only items with it are listed
where the GM chooses keys.

**Choosing keys.** A lock's *Key* field, and each master key setting, is a multi-select of the world's key items (the
Items sidebar) by name, under their folders. A lock can have several keys: any one of them works.

**How a carried key is matched.** A chosen key is stored by the item's identifier (its name, when it has none). A
creature has the key when an item it carries has that identifier, or that name (case is ignored). So:

- A copy of a key works wherever the original does, as long as it keeps the identifier. Give two different keys
  different identifiers: items sharing one are the same key, and are listed once.
- Only the acting creature's own inventory counts: not a group actor's (the party's), not another member's.
- A key inside a container the creature carries counts. **A keyring is a container holding its keys**: whoever carries
  the ring can open whatever those keys open, and no lock has to name the ring.
- Quantity is not checked.
- A lock with no key, in a place with no master key, offers no Unlock or Lock: it is picked or forced.

**Master keys** open every lock of a place, whatever the lock's own keys, including a lock with none. They are set at
three scopes, and a lock takes all that apply to it:

| Scope | Opens | Where the GM sets it |
|---|---|---|
| World | every door and container in the world | the module's settings: *Master keys* › *Choose master keys* |
| Scene | every door and container on the scene | the scene's configuration: *Midi QOL Generic Actions* › *Master keys* tab, *Whole scene* |
| Level | those on one level of the scene | the same tab, the row named for the level (shown when the scene has more than one level) |

- A door on several levels takes the master keys of each of them; a door on no level in particular (Foundry's "all
  levels") takes every level's. A container on the map uses its token's level.
- A scene's and its levels' master keys are kept on the scene, so a copy of the scene keeps them.
- A master key is carried and matched as any key is. It doesn't release a barred or spiked door.

### Traps

A trap on a door or container has a Find DC, a Disarm DC (15 when not set), an effect item and its trigger.

- **Search for traps** is offered on every holder, trapped or not, until the creature's side finds a trap, so players
  can't tell. It rolls the better
  of Investigation and Perception (or thieves' tools, when the caller asks for them). The roll shows no DC; a miss
  reads the same as no trap. A find is recorded for the finder's side (token disposition) and whispered to the user
  and the GM.
- midi's Search also finds armed traps with a Find DC within its reach.
- **Disarm the trap** (found traps only, thieves' tools rule as for picking): a success disarms it; failing by 5 or more
  sets it off.
- It goes off when the holder is opened, by whoever opens it, however. With *Opened or tampered with*, a failed pick or
  force also sets it off.
- Going off: its effect item's activity is used on the creature (a midi TrapWorkflow by the traps actor), then the trap
  is disarmed unless it resets. With no item, a chat message says a trap went off. The GM's notes are whispered to the
  GM when it is found and when it goes off.
- **Level band**: a trap item has one activity per band, named "Trigger (1-4)", "Trigger (5-10)", "Trigger (11-16)",
  "Trigger (17-20)". Automatic uses the level (or CR) of whoever sets it off; a fixed band uses that one always.

On startup the active GM creates the actor *Midi-QOL: traps* if there isn't one. It holds dnd5e's 8 SRD 5.2 traps
(from `dnd5e.equipment24`) and the module's own: Arrow Trap, Scything Blade, Electric Shock, Lightning Bolt, Gas Cloud.
With Automated Animations active, each has an animation that plays on the creature it goes off on. Any other item used
as a trap is copied to this actor when it goes off; the copy is refreshed when the item changes and deleted with it.
An existing traps actor is left as the GM has it.

### Attackable objects

Walls, doors, tiles and containers are impervious unless they have Breakable settings or a default applies:

- A door with no Breakable settings of its own is a wooden door (AC 15) with *Door hit points* and *Door damage
  threshold*; at 0 HP it is destroyed, or unlocked (see *A door at 0 hit points*).
- A container with a lock and no Breakable settings is a wooden chest (AC 15) with *Chest hit points* and *Chest damage
  threshold*; at 0 HP it is broken open.

To attack one, make it the world target. With *Any attack may target an object* on, any attack (weapon or spell)
targets it too; off, only uses whose target includes objects do. The module adds a hidden stand-in token at the object
(an unlinked token of the actor *Midi-QOL: object stand-in*) carrying the object's AC, hit points, damage threshold,
damage reduction, immunities (poison and psychic when none are chosen), resistances and vulnerabilities, so midi's and
dnd5e's attack and damage rules work unchanged. Damage is written back to the object. At 0 HP the object breaks (broken
open, unlocked, destroyed or nothing) and the stand-in is removed. Broken open opens a spiked door too. An object left
standing at 0 HP (unlocked, or shut again) breaks again when it is next damaged. A stand-in stays while some user has
its object as world target.

### Objects with rules (levers, notes, regions)

Any wall, tile, region, light, sound, drawing or note can carry midi rules: the same entries items and effects use. A
rule on `object.used` is offered as its own generic action ("Pull the lever"), costing what its `takes` says. Objects
can have named states (off, on). Ready-made behaviours fill in the rules (see [Behaviour](#behaviour)).

A region with the behaviour *Run its rules* runs its rules when a creature enters or leaves it, or starts or ends its
turn in it. Movement pauses while they run.

Actions that change the scene (state, show or hide, doors, a tile's image, examine's results, traps) are made by the GM,
and only when the action is stored on the object.

### Hidden things and Search

Any placeable (token, tile, drawing, light, sound, note, region, wall) with a Find DC is a candidate for midi's Search.
Giving a tile, token, drawing, note, light or sound a Find DC also hides it. Search within its reach, with a skill the
object lists (Perception when none), meeting the DC finds it: hidden things are shown, a secret door becomes a door,
and the finder's side is recorded. Objects the creature's side hasn't found get no canvas control. The hook
`midi-qol-world.searchFound` lets a module do more.

A found item on the ground (a tile of the module's, given a find DC) is named in what the search found, and gets a
chat card of its own with its picture and description (an unidentified item's unidentified name and description).
Anything else found is "something hidden" or "a secret door".

#### Searching out of combat takes time

With *Searching out of combat takes time* on, a Search made out of combat rolls no check at once. The rules put about
10 minutes on searching a room and about a minute on each further attempt at something, so Search becomes a search
that goes on:

- The searcher gets the **Searching** status for *A search takes (minutes)*, 10 by default. It shows on the token and
  among the sheet's temporary effects with its time left.
- For each minute of it that passes, the searcher makes a check with each skill allowed for searching, and what a
  check finds within Search's reach, from where the searcher stands then, is found then. The checks are made unseen
  (no check message): a find is announced, a minute that finds nothing says nothing. Advancing the clock ten minutes
  at once makes the ten checks together.
- When the time is up a line says the searcher has finished searching.
- Over 10 minutes that is very likely to find anything a roll of 15 would (97%), likely for 18 (80%) and less than even
  for something needing a 20 (40%). The first check comes after the first minute, so searching again and again gains
  nothing over searching on.

**Search thoroughly** (take 20) is offered beside it, wherever generic actions are listed (the Token HUD's Generic Actions,
midi's hub Actions tab, other HUDs). The searcher is **Searching thoroughly** for *A thorough search takes (minutes)*,
20 by default, and makes no check: when the whole time has passed it finds everything a 20 on the die would find, 20
plus the skill's bonus (advantage and disadvantage change nothing). Twice the time, and certain.

For both:

- The searcher moving, or taking an action or a bonus action (an item's use or a generic action, starting the other kind
  of search included), ends the search at once, with no warning: it has gone off to do something else. Reactions
  don't.
- A fight starting, or the searcher being added to one, ends it too. Deleting the effect ends it too. What a search found before then
  stays found; a thorough search ended early finds nothing.
- Time passes as the world's clock is advanced (the GM, a calendar module, a rest). Several characters who start
  searching together finish together: the time passes once.

In combat Search is unchanged: the action, with a check, and no thorough search. Off: Search rolls a check every time.

Each search is an ordinary effect that says all of this itself: its duration, the special durations *Combat Starts*,
*Joins Combat*, *Turn Action*, *Bonus Action* and *Is Moved*, *Expiry Mode* Delete, and its own rules: for Searching
`{ on: "timePassed", if: "event.minutes > 0", do: [{ type: "search", rolls: "@event.minutes" }] }` with
`{ on: "ended", if: "event.expired", do: [{ type: "tell", to: "all", text: "Has finished searching." }] }`; for
Searching thoroughly `{ on: "ended", if: "event.expired", do: [{ type: "search", take: "20" }] }`. Any other activity
that takes time can be made the same way with other rules (see midi's rule recipes: *An activity that takes time*).

### Other creatures (pickpocketing)

**Pick their pocket** is offered on another creature with hit points above 0, in two forms: coins or an item. The
thief rolls Sleight of Hand (whispered to the GM) against the target's passive Perception; the DC isn't shown.

- Coins: a handful of one kind the target carries, chosen at random: 1d10, plus 1d10 for every 5 the check beat the DC
  by, no more than there is.
- An item: a random loose item of 1 lb or less, not equipped, attuned or in a container.
- Success: the thief's user and the GM are told what was lifted (or that there was nothing).
- Failure: nothing moves; the target catches the thief. The GM, the thief's user and the target's players are told,
  and the target is offered its reaction against the thief (midi's opportunity reaction).

The GM refuses the attempt if the user doesn't own the thief or it is farther from the target than Pick their pocket's range (midi's Generic Actions tab; 5 ft by default).

### Own shield

**Drop shield** (one offer per equipped shield, "Drop {name}") puts the shield on the ground beside the creature
(see [Items on the ground](#items-on-the-ground)) and out of its inventory. It costs the Utilize action, as doffing does;
with *Drop a shield as a free object interaction (house rule)*, the object interaction.

### Sending items

With *Send items to other characters* on, a physical item's right-click menu on its owner's sheet has **Send to…**: a
window chooses the recipient and how many. The recipients are your other characters (for a GM, characters a player
owns) and every member of the party (dnd5e's primary party) and of any group the sender is in, NPCs such as a mule or
a hireling too. The GM's client moves
it: a container with its contents, some or all of a stack, added to a matching loose stack the recipient has. The
sender's user, both characters' players and the GM are told by whisper. Needs a GM connected.

With *Dragging items between creatures moves them* on (a setting each player chooses; on by default), dragging an
inventory item from one creature's sheet onto another's moves it, as dnd5e does when you hold Shift: it is created on
the second creature (a container with its contents), then removed from the first. Ctrl or Alt (dnd5e's copy keys)
still copies. Only from a creature you own; spells and features are still copied.

## Ammunition recovered after a fight

With *Recover ammunition after a fight* on, a creature gets back part of the ammunition it fired in a combat when the
combat ends (2024 rules: half of what was used, rounded down). It is not a generic action: nothing has to be done.

**What is counted.** The pieces a creature's attacks spend while it is in a started combat, per ammunition item (midi's
count for each use, so an attack that spends one piece per target counts each). Shots outside a combat are not counted.
Each piece is counted by what became of it:

| The piece | Comes back as |
|---|---|
| Plain ammunition, hit or miss | itself |
| Magic ammunition that missed | itself, still magical |
| Magic ammunition that hit without using its magic (*Ammunition of Slaying* against a creature it isn't meant for) | itself, still magical |
| Magic ammunition that hit and used its magic: it has a magical bonus, or an activity of its own ran on a target it hit | plain ammunition of its kind (dnd5e's Arrows, Bolts, Needles, Bullets) |
| Ammunition with the **One-Off** property that hit | nothing: it is destroyed |

**One-Off** is an ammunition property the module adds (beside *Returning* on the item's sheet), for ammunition whose
text says a hit destroys it. *Returning* ammunition is never spent, so it is never counted.

**When it comes back.** When the combat is deleted (*End Combat*), the active GM's client gives each of its combatants
its share:

- The share (*Ammunition recovered*, half by default) of the pieces fired, rounded down, picked at random from the
  pieces that can be found. Destroyed pieces are among the lost ones first.
- Pieces go back onto the stack they came from. A stack that was used up and deleted (*Destroy on Empty*) is made
  again. Plain ammunition from magic pieces is added to the creature's stack of that kind, or a new stack is made, in
  the container the magic pieces were in.
- A defeated NPC (dead, or at 0 hit points) gets nothing back, so its spent ammunition isn't on its body to loot.
- With no GM connected when the combat ends, the count is kept, and comes back when a later combat the creature is in
  ends.
- With *Say what ammunition was recovered* on, a chat message to the GM and the creature's owners lists what was found.

dnd5e-scriptlets has its own ammunition tracker: turn it off, or ammunition comes back twice.

## Levels: a token's level follows its elevation

On a scene with levels, Foundry changes a token's level only in a Change Level region or from the GM's token HUD: a
creature that flies up past a rooftop keeps the level it left, and is seen, lit and blocked as a member of that level.
With *Offer a level change when a token's elevation leaves its level* on, a token that ends a move above or below its
own level, at a height another level covers, is offered that level, as a Change Level region offers it (*Move Up* /
*Move Down* / *Don't Move*). Whoever moved the token is asked; the token keeps the height it has.

- A level holds elevations from its bottom up to its top; the top itself belongs to the level above.
- Not offered through a floor: a surface of the other level that restricts movement (a Define Surface region
  behaviour), between the token's own level and where it is. A level with no such surfaces is open everywhere.
- Declined: not asked again until the token is back in its own level, or could go to a different level.
- Nothing is offered above, below or between every level, to a token pushed there, or while the token stands in a
  Change Level region (the region asks).

## Generic actions

Ids are `midi-qol-world.<…>`. *Holder* is `door`, `container` (a ground container) or `carriedContainer`. Range in
feet; "sight" is midi's default unless stated. All are open to any user acting with a creature they control; the
GM-only limits are an object's Access part and the GM's own controls.

| Id | Label | On | Range | Needs sight | Cost | Offered when |
|---|---|---|---|---|---|---|
| `loot` | Loot | a creature or a pile | 5 | yes | action | *Looting* on; the target is a pile, or defeated or unconscious |
| `lootInSight` | Loot in sight | the creature itself | Loot's | Loot's | action | *Looting* and *Loot everything in sight* on; not in a started combat; Loot reaches something with loot to take |
| `pickUp` | Pick up | an item on the ground | 5 | yes | object | it has its item |
| `take` | Take from it | a ground container | 5 | yes | object | the container is open |
| `<holder>.open` | Open the door / Open | holder | 5 | no | object | closed; refused while barred or spiked |
| `<holder>.close` | Close the door / Close | holder | 5 | no | object | open |
| `<holder>.unlock` | Unlock with the key | holder | 5 | no | object | locked, has a key or its place a master key; refused without one of them |
| `<holder>.lock` | Lock with the key | holder | 5 | no | object | closed, has a key or its place a master key, lock not broken |
| `<holder>.pick` | Pick the lock | holder | 5 | yes | action | locked, has a Pick DC (own or default); refused when jammed or without tools/proficiency |
| `<holder>.force` | Force the door / Force it open | holder | 5 | no | action | locked (or closed and barred or spiked), has a Force DC (own or default) |
| `door.spike` | Spike the door shut | door | 5 | yes | action | closed or locked, not barred or spiked; refused without iron spikes |
| `door.unspike` | Remove the bar or spikes | door | 5 | yes | action | barred or spiked, from the side it is held from |
| `<holder>.findTrap` | Search the door for traps / Search it for traps | holder | 5 | yes | action | the creature's side hasn't found a trap |
| `<holder>.disarm` | Disarm the trap | holder | 5 | yes | action | armed and found; refused without tools/proficiency |
| `object.use` | Use, or the rule's label | wall, door, tile, other placeables | 5 | yes | the rule's `takes` (default object) | the object has a rule on `object.used` |
| `pickpocket` | Pick their pocket: coins / an item | a creature | 5 | yes | action | not itself; target above 0 HP |
| `dropShield` | Drop shield / Drop {name} | self | – | – | action (object with the house rule) | an equipped shield |

With *Doors, locks and traps* off, no door generic actions are offered. With *One attempt at each lock*, pick, force,
find trap and disarm are refused ("Already tried") for a character who has tried. The reach rows on midi's
Generic Actions tab for lock and trap actions are: *Open or close (doors, chests)*, *Lock or unlock with a key*,
*Pick a lock*, *Force open*, *Search for traps (doors, chests)*, *Disarm a trap*, *Spike shut, or remove a bar or spikes*.

## Settings

All are world settings, in the module's settings.

| Setting | Default | What it does |
|---|---|---|
| Looting | on | Offers Loot on a defeated or unconscious creature or an Item Piles pile. Off: no Loot; Item Piles' clicks are its own. |
| Loot everything in sight | off | Also offers Loot in sight on the creature itself: everything Loot reaches (its range and sight) is looted at once, with no targeting. |
| Generic action reach | – | A window with the range and sight of each of this module's generic actions (lock actions one row per action, whatever holds the lock). The same rows as on midi's Generic Actions tab. |
| Loot with | Midi QOL World's loot window | The module's window, or Item Piles. Automatic: Item Piles when it is active, else the module's window. |
| Doors, locks and traps | on | The door generic actions, door locks and traps, door defaults. Off: none of these are offered; door traps don't go off. |
| Door controls use the door generic actions | on | A player's click on an unlocked door's control is the creature's Open or Close (reach, cost, trap, rules). Off: Foundry's click for every door (its trap and rules still go off). |
| Any attack may target an object | on | Any attack against the user's world target attacks the object. Off: only uses whose target includes objects. |
| One attempt at each lock | off | Each character gets one try at picking or forcing a lock, and at finding or disarming its trap. |
| Failed picks jam locks | off | A pick failing by 5 or more jams the lock until it is forced open or repaired. |
| Default Force DC | 15 | Force DC for a lock without its own. A barred or spiked door adds 5. 0: only locks with their own Force DC can be forced. |
| Master keys | none | A window choosing the world's master keys: key items that unlock and lock every door and container in the world. A scene's and a level's are set in the scene's settings. |
| Default Pick DC | 15 | Pick DC for a lock without its own. 0: only locks with their own can be picked. |
| Door hit points | 15 | Hit points of a door without its own Breakable settings (wood, AC 15). 0: such doors can't be attacked. |
| Door damage threshold | 5 | A hit dealing less does no damage to such a door. 0: none. |
| A door at 0 hit points | Destroyed | Such a door at 0 HP: Destroyed (the door is deleted), or Unlocked (lock broken, the bar or spikes removed, still shut). |
| Chest hit points | 15 | Hit points of a container with a lock and no Breakable settings (wood, AC 15). 0: such containers can't be attacked. |
| Chest damage threshold | 5 | A hit dealing less does no damage to such a container. 0: none. |
| Drop a shield as a free object interaction (house rule) | off | Drop shield costs the object interaction instead of the Utilize action. |
| Send items to other characters | on | Adds *Send to…* to a physical item's right-click menu on its owner's sheet. |
| Searching out of combat takes time | on | Out of combat, Search gives the Searching status in place of a check: a check for each minute that passes, finds shown as they are made. Search thoroughly (take 20) is offered too. Off: a check every time. |
| A search takes (minutes) | 10 | How long Searching lasts. |
| A thorough search takes (minutes) | 20 | How long Searching thoroughly lasts; at its end, what a 20 on the die finds. 0: not offered. |
| Recover ammunition after a fight | on | Counts the ammunition each creature fires in a combat and gives part of it back when the combat is deleted. |
| Ammunition recovered | 0.5 | The share of the ammunition fired that is found, rounded down (0 to 1). |
| Say what ammunition was recovered | on | A chat message to the GM and the creature's owners listing what was found. |
| Dragging items between creatures moves them (each player's) | on | Dragging an inventory item from one creature's sheet to another's moves it instead of copying it (Ctrl/Alt copies). |
| Offer a level change when a token's elevation leaves its level | on | A token that ends a move outside its level's elevations, at a height another level covers, is offered that level (see Levels). |

## Object settings (GM)

A placeable's config (a wall, tile, region, light, sound, drawing, note, token) has a *Midi QOL Generic Actions* section
with a *Settings* button; a container item has it in its Midi rules tab. It opens midi's settings window for that
document. Each part is a tab with a *Use*
checkbox; turning a part off clears its data when saved. Only the GM sees these parts. All data is kept at
`flags.midi-qol-world.interactable` (see the architecture doc).

| Part (tab) | On | Fields |
|---|---|---|
| Hidden | any placeable | Find DC; Found with (skills from midi's allowed search skills; none: Perception). Shows the sides that found it. |
| Access | any placeable except tokens | GM only; a range in feet that replaces each generic action's range for this object. |
| Lock | door walls, container items (also from a ground container's tile, saved to its item) | State (containers only: closed, open, locked); DC Pick, Force; Key (the key items that open it, chosen by name); Barred or spiked, and (doors) Barred or spiked from: the side. Status lines: lock broken (Repair), jammed (Repair), barred or spiked (Release), attempted by (Reset). |
| Master keys | scenes | Whole scene, and each level when there are several: the key items that open every door and container there. |
| Trap | as Lock | DC Find, Disarm; Resets; Effect (drop an item: a feature with a save, damage or attack activity; none: a message only; an effect with an area, such as an emanation, is placed centred on the door or chest for a few seconds and catches every creature in it); Goes off when (Opened / Opened or tampered with); Level band (Automatic or Levels 1–4, 5–10, 11–16, 17–20); GM notes. Status: found by N sides, disarmed (Reset). |
| Breakable | walls, tiles, container items (a ground container's tile saves to its item) | Material (Cloth, paper, rope AC 11; Crystal, glass, ice 13; Wood, bone 15; Stone 17; Iron, steel 19; Mithral 21; Adamantine 23; or Custom AC and hit points); Size (Tiny/Small/Medium/Large, fragile or resilient: 2–27 HP); under *More*: damage Threshold and Reduction, Reduced damage types (All or chosen), Immunities (none: poison and psychic), Resistances, Vulnerabilities, At 0 hit points (Broken open / Unlocked / Destroyed / Nothing). Status: Damaged x/y HP (Repair). |
| Behaviour | walls, tiles, regions, lights, sounds, drawings, notes | A ready-made behaviour to add (*Add to its rules*); States (comma list) and Current state (not on doors); the rules' limits used on this object (Reset). |
| Rules (midi's) | the same | The object's rules in midi's entries form (with Midi QOL Editor active, in its item view). |

### Behaviour

Ready-made rules, named for what they do. They can be combined; after one is added, the rules editor opens to fill in
what it can't know (which door, which lights, the texts). With Midi QOL Editor they are also offered as rule templates
(*Add from a rule template*) for an object's rules.

| Behaviour | For | What it adds |
|---|---|---|
| Toggle | any object but a door | States off/on; using it ("Use {name}") steps the state. |
| A door follows its state | any object but a door | On: the door opens; off: it closes (locked if the state is "locked"). Pick the door. |
| Shown or hidden with its state | any object but a door | On: listed lights, tiles or sounds shown; off: hidden. |
| Examine | any object | "Examine {name}", no cost: the better of Investigation and Perception; every result whose DC the roll meets is revealed. |
| Read | any object | "Read {name}", no cost: shows its text to the reader. |
| Trap when entered | regions | Adds *Run its rules* to the region and a rule setting off the traps actor's Poisoned Darts on a creature entering. |

### Rule events and actions for objects

Events an object's rules can use (`on`): `object.used`, `object.state` (any object); `object.opened`, `object.closed`,
`object.locked`, `object.unlocked`, `object.picked`, `object.forced`, `object.trapFound`, `object.trapTriggered`,
`object.trapDisarmed`, `object.broken` (doors and other lock holders; broken for any attacked object); midi's
`attacked`, `hit`, `missed`, `damaged` (doors, walls, tiles, through the stand-in); `object.entered`, `object.left`,
`object.turnStart`, `object.turnEnd` (regions with *Run its rules*). The creature that acted is the rule's actor.

Actions the module adds: Set the object's state (`objectState`: set a named state or step next/previous), Set a door
(`door`: open, closed, locked, toggle, follow), Change a tile's image (`texture`), Examine (`examine`), Set off a trap
(`trap`: an item and an optional band), Play a sound (`sound`: volume, everyone or only the user). It extends midi's
Show or hide (`show`): an object's rule can hide, show or toggle the scene's documents, or have them follow its state.
To say something, use midi's Tell (`tell`: a text and/or a journal page to the creature, the GM or everyone); an
object's rule speaks as the object.

A use rule's `takes`: `action`, `bonus`, `reaction`, `none`; unset, the object interaction. A rule whose condition
doesn't hold isn't done and costs nothing. Rule limits are counted on the object, not the creature.

## Keybindings

| Keybinding | Default | What it does |
|---|---|---|
| Target a door, tile or region | T | Over a door control, a tile or a region (token layer): make it your world target, or release it. Shift keeps your token targets. Over a token, core's targeting; without Shift it clears the world target. |

## Sheet and menu additions

- Item context menu on an actor sheet: *Send to…* (physical items, owner only, not in a compendium).
- A locked carried container's sheet: a "{container} is locked." notice, with a *Generic Actions* button for players.
- Wall, tile, region and other placeable configs, scene configs, container item sheets: midi's *Midi QOL Generic Actions*
  settings window gets this module's parts.
- Item sheets: the **Key** property on loot, tools, consumables, equipment and containers; the **One-Off** property on
  ammunition.
- Regions: the behaviour type *Run its rules (Midi QOL World)*.

## GM-only controls

- All object settings parts above, with their Repair, Release and Reset buttons.
- The control on each item on the ground: drag to move, click to open its sheet.
- Alt-click on a barred or spiked door's control opens it, leaving it barred or spiked.
- An object's Access part can make it GM only.
- Dropping a sidebar or compendium item on the map (a player can drop only items they own).
- Item Piles: the GM's clicks on a pile are Item Piles' own.

Documents the module creates: the actors *Midi-QOL: traps* and *Midi-QOL: object stand-in*, the Items folder
*Midi QOL World: on the ground*, a world item and tile per item on the ground, and hidden stand-in tokens while an
object is targeted.

## With and without Item Piles

| | Item Piles active | Without Item Piles |
|---|---|---|
| Loot (Automatic) | Item Piles' window; the body becomes a pile | The module's window; the GM moves what is taken |
| A player clicking a pile | The Loot generic action (reach, sight, cost) | – |
| Piles as targets | A pile is its own target kind: Loot only, no creature generic actions | – |
| Items dropped on the map | Item Piles makes piles (its *Enable dropping items* on) | The module's ground items, with Pick up |
| Drop shield, rule drops | An Item Piles pile beside the creature | A ground item beside the creature |
| Containers on the ground with locks and traps | Only the module's own ground items have them | Yes |

With Item Piles active but its *Enable dropping items* off, drops behave as without Item Piles. Doors, traps, objects,
pickpocketing and sending items are the same either way.

## For module authors

Another module can provide looting:

```js
MidiQOL.services.register("midi-qol-world.loot", "my-module.loot", {
  loot: async (subject, targets, options) => true
});
```

`subject` is a token document and `targets` an array of them (one for Loot, all in reach for Loot in sight); return `false` when nothing was done. The provider is chosen in the
*Loot with* setting or by priority. The module's own api is at `game.modules.get("midi-qol-world").api`: lock holders
(`locks.register`), object defaults (`objects.registerDefaults`), world targets (`targets.world`), object rules
(`behaviour`), and more. See [docs/Architecture-2026-12-11.md](docs/Architecture-2026-12-11.md).


## Releasing

As midi-qol: raise `version` in `package.json` (and `module.json`'s), add the changelog entry, then
`npm run release` (writes `package/module.json` and `package/midi-qol-world-v<version>.zip`), commit `package/`, and
`npm run tag`. The tag starts `.github/workflows/release.yml`: the GitHub release for the version and the
`latest-next-beta` manifest. A line that isn't a beta is also published to foundryvtt.com (the `foundry`
environment's `FOUNDRY_API_TOKEN`).

## Licence

MIT: see [LICENSE](LICENSE).
