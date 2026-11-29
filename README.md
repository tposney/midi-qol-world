# Midi QOL World

World interactions for [Midi QOL](https://github.com/tposney/midi-qol) 15 and D&D 5e 6.1. Each interaction is one of
midi's: it is offered on the Token HUD and in midi's hub, held to midi's reach and sight rule (a row per interaction on
midi's Interactions tab), and costs its action in combat.

Built on midi's public API only (`MidiQOL.interactions`, `MidiQOL.services`), so it also shows what another module can
do.

## Loot

A creature can loot a defeated creature (dnd5e's Dead status, or an NPC at 0 hit points) or an Item Piles pile.

- **With Item Piles** (and Item Piles: D&D 5e): the body becomes a lootable pile the first time it is looted, and Item
  Piles' window opens for the looter. A player clicking a pile goes through the same Loot interaction, so the reach,
  sight and action rules hold however they loot. The GM's clicks are Item Piles' own.
- **Without Item Piles:** the module's own window lists what the body carries (containers with their contents) and its
  coins; what the looter takes is moved by the GM.
- **Another module** can provide looting: `MidiQOL.services.register("midi-qol-world.loot", "my-module.loot", { loot:
  async (subject, target, options) => true })`, chosen in the *Loot with* setting or by priority.

## Coming

Containers and items on the ground with locks and traps (midi's lock and trap model), traps and mechanisms as region
behaviours, pickpocketing.
