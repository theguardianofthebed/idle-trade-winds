// Rules a check tool may be asked to run without, by the environment — imported for its effect by every tool that
// makes a world.   CALAMITY='{"daily":0}' npx tsx scripts/<tool>.ts …   = a sea with no great fire, as before 2026-12-26
// (the figures quoted in AGENTS.md from before that day were measured on such seas).
import { CALAMITY } from '../src/sim/calamity';

if (process.env.CALAMITY) Object.assign(CALAMITY, JSON.parse(process.env.CALAMITY));
