// Midi QOL World test suite (Quench). Runs on "test scene" of the quench test world (actor1 on the party side, Orc2 an
// unlinked hostile NPC); each test makes its own bodies and removes what it made.
import { registerLootTests } from './batches/01-loot.js';
import { registerGroundTests } from './batches/02-ground.js';
import { registerDoorTests } from './batches/03-doors.js';
import { registerWorldTargetTests } from './batches/04-world-targets.js';
import { registerObjectAttackTests } from './batches/05-object-attacks.js';
import { registerHiddenTests } from './batches/06-hidden.js';
import { registerObjectRuleTests } from './batches/07-object-rules.js';
import { registerPickpocketTests } from './batches/08-pickpocket.js';
import { registerSendTests } from './batches/09-send.js';
import { registerGroupEncumbranceTests } from './batches/10-group-encumbrance.js';
import { registerAmmoRecoveryTests } from './batches/11-ammo-recovery.js';

Hooks.on('quenchReady' as never, ((quench: any) => {
    registerLootTests(quench);
    registerGroundTests(quench);
    registerDoorTests(quench);
    registerWorldTargetTests(quench);
    registerObjectAttackTests(quench);
    registerHiddenTests(quench);
    registerObjectRuleTests(quench);
    registerPickpocketTests(quench);
    registerSendTests(quench);
    registerGroupEncumbranceTests(quench);
    registerAmmoRecoveryTests(quench);
}) as never);
