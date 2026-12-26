// Rules a check tool may be asked to run without, by the environment — imported for its effect by every tool that
// makes a world.   CALAMITY='{"daily":0}' npx tsx scripts/<tool>.ts …   = a sea with no great fire, as before 2026-12-26
// (the figures quoted in AGENTS.md from before that day were measured on such seas).
// SUCCESSION='{"year":0}' = a sea whose captains neither age nor retire, as before the third turn of 2026-12-26.
// INFAMY='{"raids":0}' = a sea in which no price is ever put on a pirate's head, as before 2026-12-27.
import { CALAMITY } from '../src/sim/calamity';
import { INFAMY } from '../src/sim/infamy';
import { SUCCESSION } from '../src/sim/succession';

if (process.env.CALAMITY) Object.assign(CALAMITY, JSON.parse(process.env.CALAMITY));
if (process.env.SUCCESSION) Object.assign(SUCCESSION, JSON.parse(process.env.SUCCESSION));
if (process.env.INFAMY) Object.assign(INFAMY, JSON.parse(process.env.INFAMY));
