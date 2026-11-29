// Midi QOL World test suite (Quench). Runs on "test scene" of the quench test world (actor1 on the party side, Orc2 an
// unlinked hostile NPC); each test makes its own bodies and removes what it made.
import { registerLootTests } from './batches/01-loot.mjs';
import { registerGroundTests } from './batches/02-ground.mjs';

Hooks.on('quenchReady', (quench) => {
    registerLootTests(quench);
    registerGroundTests(quench);
});
