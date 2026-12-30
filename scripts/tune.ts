// Rules a check tool may be asked to run without, by the environment — imported for its effect by every tool that
// makes a world.   CALAMITY='{"daily":0}' npx tsx scripts/<tool>.ts …   = a sea with no great fire, as before 2026-12-26
// (the figures quoted in AGENTS.md from before that day were measured on such seas).
// SUCCESSION='{"year":0}' = a sea whose captains neither age nor retire, as before the third turn of 2026-12-26.
// INFAMY='{"raids":0}' = a sea in which no price is ever put on a pirate's head, as before 2026-12-27.
// MASTER='{"year":0}' = a sea whose houses have no history (no master changes, no charter is sold), as before 2026-12-28.
// NAMES='{"apart":false}' = a sea whose people may share a full name, as before 2026-12-30 (the same sea die for die: only names differ).
import { CALAMITY } from '../src/sim/calamity';
import { INFAMY } from '../src/sim/infamy';
import { MASTER } from '../src/sim/master';
import { NAMES } from '../src/sim/names';
import { SUCCESSION } from '../src/sim/succession';

if (process.env.CALAMITY) Object.assign(CALAMITY, JSON.parse(process.env.CALAMITY));
if (process.env.SUCCESSION) Object.assign(SUCCESSION, JSON.parse(process.env.SUCCESSION));
if (process.env.INFAMY) Object.assign(INFAMY, JSON.parse(process.env.INFAMY));
if (process.env.MASTER) Object.assign(MASTER, JSON.parse(process.env.MASTER));
if (process.env.NAMES) Object.assign(NAMES, JSON.parse(process.env.NAMES));
