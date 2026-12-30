// ---------------------------------------------------------------------------
// Idle Trade Wind — simulation types.
// Everything in `World` is plain JSON so the whole world can be saved/loaded.
// Static definitions (goods, ports, islands, factions, waters) live in ./data.
// ---------------------------------------------------------------------------
import type { Command } from './command';

export interface Vec2 {
  x: number;
  y: number;
}

/** Localised text. The sim never stores sentences, only keys + names like this. */
export interface LText {
  en: string;
  ko: string;
}

export type GoodId =
  | 'grain'
  | 'fish'
  | 'salt'
  | 'timber'
  | 'ore'
  | 'cloth'
  | 'tea'
  | 'wine'
  | 'spice'
  | 'glass';

export type GoodClass = 'staple' | 'material' | 'luxury';

export interface GoodDef {
  id: GoodId;
  name: LText;
  basePrice: number;
  cls: GoodClass;
  color: string;
  glyph: string;
}

export type Biome = 'verdant' | 'golden' | 'rocky' | 'misty' | 'ashen' | 'pale';

export interface IslandDef {
  id: string;
  center: Vec2;
  radius: number;
  /** peak height in world units (visual only) */
  height: number;
  biome: Biome;
  seed: number;
  portId?: string;
}

export type PortKind = 'capital' | 'major' | 'minor' | 'village' | 'haven' | 'lair';

export interface PortDef {
  id: string;
  name: LText;
  epithet: LText;
  blurb: LText;
  kind: PortKind;
  islandId: string;
  /** direction (radians) from island centre towards the harbour */
  facing: number;
  /** where ships moor (in open water just off the coast) */
  dock: Vec2;
  /** centre of the town on land */
  town: Vec2;
  pop: number;
  /** units produced per day at effort 1 */
  produces: Partial<Record<GoodId, number>>;
  /** relative appetite per good (multiplied by population) */
  wants: Partial<Record<GoodId, number>>;
  /** hidden from merchants (pirate lair) */
  hidden?: boolean;
  /** an empty shore at the world's birth, settled later from a crowded harbour nearby (see settle.ts) */
  frontier?: boolean;
  homeFaction?: string;
}

export interface WaterDef {
  id: string;
  name: LText;
  blurb: LText;
  center: Vec2;
}

export type FactionKind = 'merchant' | 'pirate' | 'warden';

export interface FactionDef {
  id: string;
  name: LText;
  motto: LText;
  blurb: LText;
  kind: FactionKind;
  homePortId: string;
  color: string;
  accent: string;
  sail: string;
  /** trait bias added to captains of this faction (-0.3..0.3) */
  bias: Partial<Traits>;
  crews: number;
  /** the player's own fleet: no ships until the player launches them, and no house politics of its own */
  player?: boolean;
}

export interface Traits {
  /** appetite for risk */
  bold: number;
  /** weight on profit above all */
  greed: number;
  /** quality of information / haggling / tactics */
  cunning: number;
  /** keeps word, loyal to home & house */
  honor: number;
  /** urge to try the unfamiliar */
  wander: number;
}

export interface Captain {
  name: LText;
  title: LText;
  portraitSeed: number;
  /** the face the player picked for the captain of one of their own ships: the portrait is drawn from this
   *  instead of portraitSeed. The simulation never reads it. */
  face?: number;
  age: number;
  /** the day this captain took the helm of the ship he has now (succession.ts). Absent in worlds from before captains kept it: the ship's launch day. */
  since?: number;
  traits: Traits;
}

/** a captain a ship had before the one she has now (succession.ts) */
export interface FormerCaptain {
  name: LText;
  title: LText;
  /** the days he took the helm and left it */
  from: number;
  to: number;
  /** his age when he left */
  age: number;
  how: 'retired' | 'mutiny';
  /** the harbour where he came ashore */
  port?: string;
}

export type ShipKind = 'merchant' | 'pirate' | 'warden';

export type ShipState =
  | 'docked'
  | 'sailing'
  | 'lurking'
  | 'hunting'
  | 'fleeing'
  | 'patrolling'
  | 'returning'
  | 'sunk';

/** One scored option an agent looked at. Rendered by the inspector. */
export interface DecisionOption {
  /** i18n key, e.g. 'opt.trade' */
  key: string;
  params: Record<string, string | number>;
  score: number;
  /** named components of the score, e.g. {profit: 210, risk: -40, habit: 1.2, days: 2.1} */
  parts: Record<string, number>;
  chosen: boolean;
}

export interface Reason {
  key: string;
  params?: Record<string, string | number>;
  /** -1..1 : how much this pushed for(+)/against(-) */
  weight?: number;
}

export interface Decision {
  t: number;
  /** i18n key for the one-line goal, e.g. 'goal.trade' */
  key: string;
  params: Record<string, string | number>;
  reasons: Reason[];
  options: DecisionOption[];
}

export interface PriceNote {
  /** day the price was observed */
  day: number;
  p: Partial<Record<GoodId, number>>;
}

export interface MerchantMemory {
  /** learned preference multiplier per destination route "from>to" (0.4..2) */
  routePref: Record<string, number>;
  /** believed danger per water (0..1) */
  danger: Record<string, number>;
  /** last known prices per port */
  prices: Record<string, PriceNote>;
  /** the trip currently under way */
  trip?: {
    from: string;
    to: string;
    startT: number;
    expected: number;
    spent: number;
    goods: Partial<Record<GoodId, number>>;
    incident: boolean;
    /** the harbour was named by the player (one of their own ships): the voyage is not the strategy's doing */
    bidden?: boolean;
    /** the bounty of a harbour's order the captain reckoned on as he loaded (orders.ts) */
    hoped?: number;
    /** … and the hour he last did so (an order cried at that harbour after this hour is not the one he sailed for) */
    hopedAt?: number;
  };
  /** last few finished trips, newest first */
  ledger: { from: string; to: string; day: number; profit: number; expected: number; good?: GoodId }[];
}

export interface PirateMemory {
  /** learned richness of each water (gold of loot per day spent there, EMA) */
  rich: Record<string, number>;
  /** learned heat (warden trouble) of each water (0..1) */
  heat: Record<string, number>;
  /** days spent in the current hunting ground this sortie */
  sortieStartT: number;
  sortieLoot: number;
  lastRaidT: number;
  /** when the lookout last scanned the horizon */
  lookT?: number;
  raids: { day: number; water: string; victim: string; loot: number; outcome: string }[];
  /** a price on the captain's head (infamy.ts — written and read there and nowhere else) */
  wanted?: Wanted;
  /** the raids this ship had won when her present captain took her from another (infamy.ts: his own count begins there) */
  helmRaids?: number;
}

/** a price the Harbour Wardens have put on a pirate captain's head (infamy.ts) */
export interface Wanted {
  /** the day it was cried */
  day: number;
  /** the gold set aside for it out of the wardens' chest */
  price: number;
  /** the name the sea gave him (lang: `byname.N`) — absent for a captain who had a name of his own before the price
   *  was cried ("Ossian the Widow"): he is known by that, and is given no second one */
  byname?: number;
  /** raids he had won when it was cried */
  raids: number;
}

export interface WardenMemory {
  /** belief of pirate activity per water (0..1) */
  alarm: Record<string, number>;
  captures: number;
}

/** how one of the player's captains weighs things: the same merchant reckoning, a different temperament */
export type OwnPreset = 'steady' | 'daring' | 'pathfinder' | 'provider';
/** a preset, or 'custom' once the player has turned a dial or flipped a switch away from every preset */
export type OwnStrategy = OwnPreset | 'custom';
/** the four dials of a captain's judgement the player may turn (skill, 'cunning', is the captain's own) */
export type OwnDial = 'bold' | 'greed' | 'honor' | 'wander';

/** the designs a shipyard builds for the player (see yard.ts): each is good at one thing and poor at another */
export type DesignId = 'trader' | 'hauler' | 'runner' | 'stout';

/** standing rules the player switches on and off for one of their ships. None of them can lay a ship up for good. */
export interface OwnRules {
  /** wait in harbour while a storm sits on it (off: sail anyway) */
  waitStorm: boolean;
  /** leave aside roads the captain believes dangerous, as long as a safer one is open */
  shunDanger: boolean;
  /** give weight to harbours that are short of bread and fish */
  feedHungry: boolean;
  /** hire guards after being attacked */
  hireGuards: boolean;
  /** spend the ship's own earnings on a bigger hold (off: the surplus goes to the fleet's purse) */
  refit: boolean;
}

/** a word from the Keeper to one of their own ships */
export interface OwnOrder {
  kind: 'sail' | 'hold';
  /** sail: the harbour to make for */
  port?: string;
  /** sail: fill the hold with whatever should sell best there before leaving */
  load?: boolean;
  /** when the order was given (hour) */
  t: number;
  /** hold: until when (hour) */
  until?: number;
}

/** present only on the player's own ships */
export interface OwnShip {
  strategy: OwnStrategy;
  /** true: sails by its strategy. false: waits in harbour for the Keeper's word, but never longer than a few days */
  auto: boolean;
  order: OwnOrder | null;
  /** when it began waiting for orders in harbour (hour); 0 = not waiting */
  waitT: number;
  /** harbours in a row it has left without orders (each makes the next wait shorter); an order clears it */
  unbidden: number;
  /** everything it has paid into the fleet's purse */
  paid: number;
  /** the switches the player has set (see fleet.ts) */
  rules: OwnRules;
  /** when it began sitting in harbour because nothing seemed worth the voyage (hour); 0 = not sitting.
   *  After a few days it sails anyway: a ship is never left idle for good, whatever the dials say. */
  idleT: number;
  /** the design it was built to (see yard.ts). The ship's own hold, speed and sturdiness differ a little from the design's. */
  design: DesignId;
  /** 0..1: how often of late the hold was full when the ship put to sea. The captain widens the hold only when it is. */
  packed: number;
  /** what this ship has done and met with since its book was opened (shipbook.ts): figures that only ever grow */
  tally: ShipTally;
  /** when the book was opened (hour): at the launch — or, for a ship older than these books, when its world was next opened */
  bookT: number;
  /**
   * The stretches of its life, each under one setting of its strategy, oldest first; the last is the one it sails
   * by now. Only the last few are kept. What a stretch came to is the count at its end less the count at its
   * beginning — so a change of strategy can be judged by what the ship did before it and after.
   */
  stretches: Stretch[];
  /** the strategy was changed while a voyage was under way (hour; 0: no): that voyage was chosen by the old
   *  setting and is counted to it, and the new stretch begins when it ends */
  turned: number;
  /** the harbours it has come into to trade of late, oldest first (regular.ts: a harbour knows a ship that keeps coming back) */
  calls: { p: string; t: number }[];
  /** what the regular's price has come to for this ship, in gold (regular.ts) */
  regularGain: number;
  /** when it last came into each harbour to trade (hour; roam.ts: a harbour makes much of a sail long unseen) */
  seen: Record<string, number>;
  /** the harbour it lies in as a sail long unseen, for the stay it came in on, and the price it is given (roam.ts) */
  guest?: { p: string; rate: number };
  /** under way: the harbour it put to sea for, what the dial stood for then, and whether its captain could count
   *  on a welcome there (roam.ts) */
  bound?: { p: string; rate: number; due: boolean };
  /** how often it has been welcomed so, and what that welcome's price has come to in gold (roam.ts) */
  roamCalls: number;
  roamGain: number;
  /** lying in its home harbour as the harbour's own ship, for the stay it came home on, and the price it is given (home.ts) */
  athome?: { rate: number };
  /** under way for its home harbour: what the 'honor' dial stood for when it put to sea (home.ts) */
  homing?: { rate: number };
  /** when it last came home to trade, or left home (hour; home.ts: the pull of home grows with the days away) */
  homeT?: number;
  /** how often it has come home as its harbour's own, and what the home harbour's price has come to in gold (home.ts) */
  homeCalls: number;
  homeGain: number;
  /** its last voyages, one by one, newest first (logbook.ts) */
  logbook: Voyage[];
  /** what is noted of the voyage under way for the line it will leave in the logbook: the reasons the captain gave
   *  as he put to sea, and what has befallen since (logbook.ts) */
  setOut?: { why?: Reason[]; raid?: boolean; storm?: boolean };
}

/** a voyage of one of the player's ships as its logbook tells it (logbook.ts) */
export interface Voyage {
  from: string;
  /** the harbour where it ended */
  to: string;
  /** the harbour it had set out for, when it came in somewhere else */
  meant?: string;
  /** when it ended (hour) */
  t: number;
  /** how long it took (days) */
  days: number;
  /** what was in the hold when it put to sea (units) */
  goods: Partial<Record<GoodId, number>>;
  /** units sold at the end */
  sold: number;
  /** paid for the cargo, taken for it after the harbour's dues, and the difference */
  spent: number;
  got: number;
  profit: number;
  /** what the captain reckoned the voyage would make as he put to sea */
  expected: number;
  /** why he chose this road: the foremost reasons he gave (none for a harbour the player named) */
  why?: Reason[];
  /** the harbour was named by the player */
  bidden?: boolean;
  /** pirates fell on it on the way */
  raid?: boolean;
  /** a storm hurt it on the way */
  storm?: boolean;
  /** gold paid on top of the price by a harbour that had put up a bounty for the goods (orders.ts) */
  bounty?: number;
  /** it sailed for such a bounty and came in after others had filled the order (or after its day) */
  late?: boolean;
  /** it came in as a sail long unseen: the gold the harbour's welcome added to what it sold for (roam.ts) */
  welcome?: number;
  /** it came home as its harbour's own ship: the gold the home harbour's price added to what it sold for (home.ts) */
  home?: number;
}

/** a setting of a ship's strategy: the four dials and the five switches */
export interface Setting {
  strategy: OwnStrategy;
  dials: Pick<Traits, OwnDial>;
  rules: OwnRules;
}

/** a stretch of the life of one of the player's ships, sailed under one setting of its strategy */
export interface Stretch extends Setting {
  /** when it began (hour) */
  t: number;
  /** the ship's count as it stood then */
  at: ShipTally;
  /** the most and the least that one voyage of this stretch made, of those the captain chose (absent: none has
   *  ended yet). A strategy is known by these as much as by what it makes in a day: nerve.ts */
  best?: number;
  worst?: number;
  /** voyages of this stretch ended before ships kept those two figures (a world older than them): what those
   *  made is not made up afterwards — the two figures tell of the voyages since, and the report says so */
  blind?: boolean;
}

export interface Ship {
  id: string;
  kind: ShipKind;
  name: LText;
  factionId: string;
  captain: Captain;
  /** those who commanded her before, oldest first (succession.ts: written by `handOver`, read by the screen only) */
  former?: FormerCaptain[];
  /** the house she was bought from, with the charter she sails under, and the day (master.ts: read by the screen only) */
  boughtFrom?: { house: string; day: number };
  homePortId: string;
  alive: boolean;
  bornT: number;

  pos: Vec2;
  heading: number;
  /** current speed in world units per hour (for wake / animation) */
  speed: number;
  baseSpeed: number;

  hull: number; // 0..100
  /** how well the timbers take a blow: damage to the hull is divided by this. Absent = 1 (every ship but the player's). */
  sturdy?: number;
  crew: number;
  maxCrew: number;
  /** fighting strength per crew member (arms, guards, training) */
  arms: number;
  morale: number; // 0..1
  gold: number;
  debt: number;
  capacity: number;
  cargo: Partial<Record<GoodId, number>>;

  state: ShipState;
  portId: string | null;
  destPortId: string | null;
  destWaterId: string | null;
  targetShipId: string | null;
  /** ship id that is currently chasing this one */
  pursuerId: string | null;
  path: Vec2[];
  pathIdx: number;
  /** time until which the ship stays docked / busy */
  busyUntil: number;
  /** generic cooldown (pirates: after raid; merchants: after fleeing) */
  cooldownUntil: number;

  decision: Decision | null;
  merchant?: MerchantMemory;
  pirate?: PirateMemory;
  warden?: WardenMemory;
  /** set on the player's own ships (see fleet.ts) */
  own?: OwnShip;

  /** under a blessing until then: most sudden misfortunes pass the ship by (boon.ts) */
  blessedUntil: number;
  omenUntil: number;
  /** told the prices until then: the captain knows every market as it stands (boon.ts) */
  insightUntil: number;
  /** how many misfortunes blessings have turned aside from this ship, and when it last said so in the chronicle */
  spared: number;
  sparedT: number;
  /** grudges, debts of gratitude — things this crew remembers about others */
  ties: { ship: string; kind: 'grudge' | 'thanks' | 'fear'; day: number }[];
  /** when a chase / patrol / lurk phase began */
  phaseT: number;
  /** cumulative storm damage taken in the current storm (for one event per storm) */
  stormHurt: number;

  stats: {
    profit: number;
    trips: number;
    raidsWon: number;
    raidsLost: number;
    loot: number;
    lost: number;
    attacked: number;
    escaped: number;
    captures: number;
    /** end-of-day net worth, last 40 days */
    worth: number[];
  };
  /** ids into world.chronicle, newest last (capped) */
  log: number[];
}

export interface PortState {
  id: string;
  /** true while nobody lives here yet (frontier shores only) */
  vacant?: boolean;
  /** 0..1: how near settlers are to setting out for this empty shore */
  settle?: number;
  /** the harbour whose people are (or were) the settlers */
  mother?: string;
  /** hour the settlement was founded */
  foundedT?: number;
  pop: number;
  prosperity: number; // 0..1
  unrest: number; // 0..1
  /** permanent investment level (player + natural growth) */
  works: number;
  /** standing among harbours: 0 landing · 1 village · 2 town · 3 city · 4 great city · 5 jewel (see growth.ts) */
  rank: number;
  /** the rank it began with */
  rank0: number;
  /** -1..1: progress toward rising (+) or sinking (-) a rank */
  rise: number;
  /** how kind the land and water are to this harbour in this particular world (0.7..1.35, fixed at the world's birth) */
  land: number;
  /** workshops opened as the town grew: extra goods made per day */
  crafts: Partial<Record<GoodId, number>>;
  stock: Record<GoodId, number>;
  price: Record<GoodId, number>;
  /** adaptive effort multiplier per produced good (0.5..1.6) */
  effort: Partial<Record<GoodId, number>>;
  /** adaptive appetite multiplier per good (0.6..1.5) */
  appetite: Record<GoodId, number>;
  /** how many days of needs are covered, per good (cached) */
  cover: Record<GoodId, number>;
  tariff: number;
  treasury: number;
  /** harbour talk: freshest prices heard from visiting ships + danger gossip */
  news: {
    prices: Record<string, PriceNote>;
    danger: Record<string, number>;
  };
  /** standing of each faction here (-100..100) */
  standing: Record<string, number>;
  /** patronage, by the house that gave (see patron.ts) */
  patron: Record<string, Patronage>;
  festivalUntil: number;
  /** the great fire this town has had (calamity.ts — nothing else reads it): the hour it burnt, the rank it held then,
   *  and the hour it won that rank back (not yet, while this is missing). Since 2026-12-26 (second turn) also the
   *  timber its rebuilding takes: `wood` crates still to be put in of `wood0`, whether it has cried its order for
   *  them, and the hour the last crate went in. A fire from before that has none of these, and nothing to put in.
   *  `gifts`: the patron's gifts it has been given while winning its rank back (they bring its people home sooner). */
  fire?: { t: number; rank: number; back?: number; wood?: number; wood0?: number; cried?: boolean; built?: number; gifts?: number };
  /** the hour before which this harbour puts up no new order (it has had one of late: orders.ts) */
  orderRestUntil?: number;
  /** the hour the festival this town has cried is to begin, while one is cried and not yet begun (feast.ts) */
  feastAt?: number;
  /** who last sold each good here (for undercutting rivalries) */
  lastSale?: Partial<Record<GoodId, { f: string; t: number }>>;
  /** false rumours planted about this port: good -> faction that lied */
  planted?: Partial<Record<GoodId, string>>;
  history: {
    price: Record<GoodId, number[]>;
    pop: number[];
    prosperity: number[];
    unrest: number[];
    /** value traded per day */
    trade: number[];
  };
  /** today's running trade value */
  tradeToday: number;
  visitsToday: number;
  log: number[];
}

/** a harbour's order: a bounty put up, out of its chest, for a good its shelves have long been bare of (orders.ts) */
export interface PortOrder {
  id: number;
  portId: string;
  good: GoodId;
  /** units asked for … */
  qty: number;
  /** … and how many of them have come in */
  filled: number;
  /** the gold set aside for the whole of it when it was cried (paid out by the unit as the goods come in) … */
  bounty: number;
  /** … and what is left of that */
  purse: number;
  startT: number;
  /** the hour it lapses (what is left of the purse goes back into the chest) */
  endT: number;
  /** why it was cried, if not for a shelf long bare: 'feast' = for the table of a festival the town has cried
   *  (feast.ts), 'fire' = timber for a town that is building again after a great fire (calamity.ts) */
  why?: 'feast' | 'fire';
}

/** what a harbour remembers of one patron */
export interface Patronage {
  /** the standing: gifts remembered (0 … PATRON.cap), which fades a little each day */
  pts: number;
  /** all the gold ever given */
  given: number;
  /** all the gold the patron's ships have saved or gained here by it (dues not asked, cheaper repairs, the patron's price) */
  gain: number;
  /** a pledge: the step the patron's purse keeps up by itself, giving again whenever the standing slips below it (absent or 0 = none) */
  keep?: number;
}

export interface WaterState {
  id: string;
  /** objective recent danger 0..1 (EMA of incidents) */
  danger: number;
  incidents: number;
  /** recent incidents per day, last 30 days */
  history: number[];
  incidentsToday: number;
  fairWindUntil: number;
  illWindUntil: number;
  wardUntil: number;
  log: number[];
}

export interface FactionState {
  id: string;
  /** shared treasury (commissions new crews, bails out) */
  treasury: number;
  /** relations to other factions -100..100 */
  relations: Record<string, number>;
  /** recent causes of relation change, newest first */
  relationNotes: { other: string; day: number; delta: number; key: string; params?: Record<string, string | number> }[];
  /** total wealth history (daily, last 40) */
  worth: number[];
  /** time when a replacement crew will be commissioned (0 = none) */
  respawnAt: number[];
  /** ships this house may keep beyond its founding fleet (earned as it and its home harbour grow) */
  charter: number;
  log: number[];
  /** who leads the house (master.ts — the merchant houses only; no other file of the simulation reads these five) */
  master?: Master;
  /** captains of the house come ashore, whom it keeps in mind for when a master is wanted (the last few) */
  elders?: Elder[];
  /** the masters before this one, oldest first (the last few) */
  past?: { name: LText; from: number; to: number; drive: number; shipId?: string; ashore?: number }[];
  /** charters sold to other houses, less those bought from them (absent = none either way) */
  sold?: number;
}

/** the master of a merchant house (master.ts) */
export interface Master {
  name: LText;
  /** the face: a portrait seed */
  seed: number;
  /** age on the day of taking the house (today's: `masterAge`) */
  age: number;
  /** the day the house was taken, and the day it will be handed on */
  since: number;
  until: number;
  /** 0..1: how keenly this master means the house to grow (buys charters off the less keen, sells to the keener) */
  drive: number;
  /** the ship commanded before coming ashore, when the master is an old captain of the house */
  ship?: LText;
  /** …her id, and the day he came ashore from her: the two together say which of her former captains he is (two
   *  captains may bear one name, years apart). Absent for a master of a world from before these were kept, unless
   *  the ship and her list could tell it for certain (save.ts) */
  shipId?: string;
  ashore?: number;
  /** how many masters the house had before this one */
  n: number;
}

/** a captain of a house come ashore (master.ts) */
export interface Elder { name: LText; seed: number; age: number; day: number; drive: number; ship: LText; /** her id (absent in worlds from before it was kept) */ shipId?: string }

export type WeatherKind = 'rain' | 'storm' | 'fog';

export interface WeatherCell {
  id: number;
  kind: WeatherKind;
  name?: LText;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  /** 0..1 */
  intensity: number;
  bornT: number;
  dieT: number;
}

export type Season = 0 | 1 | 2 | 3;

export type IncidentKind =
  | 'festival'
  | 'blight'
  | 'bounty'
  | 'unrest'
  | 'shortage'
  | 'rumor'
  | 'dispute'
  | 'feud'
  | 'alliance'
  | 'boom';

export interface Incident {
  id: number;
  kind: IncidentKind;
  portId?: string;
  waterId?: string;
  good?: GoodId;
  factionA?: string;
  factionB?: string;
  startT: number;
  endT: number;
  /** generic strength 0..1 */
  power: number;
  /** incidents born of the same sea-wide trouble share a group id */
  group?: number;
  /** rumor: is it actually true? */
  truth?: boolean;
}

export type EventTag =
  | 'trade'
  | 'piracy'
  | 'weather'
  | 'port'
  | 'crew'
  | 'faction'
  | 'player'
  | 'world';

export interface ChronicleEvent {
  id: number;
  t: number;
  /** i18n key: 'ev.<type>' */
  type: string;
  tag: EventTag;
  /** 1 = routine, 2 = notable, 3 = major */
  weight: 1 | 2 | 3;
  ships?: string[];
  portId?: string;
  waterId?: string;
  factions?: string[];
  pos?: Vec2;
  /** template parameters (names are resolved by the UI from ids) */
  data: Record<string, string | number>;
}

export type FxKind =
  | 'trade'
  | 'coins'
  | 'combat'
  | 'sink'
  | 'bless'
  | 'curse'
  | 'invest'
  | 'festival'
  | 'fire'
  | 'lightning'
  | 'spawn'
  | 'flee'
  | 'capture';

/** transient, not saved; drained by the renderer every frame */
export interface FxEvent {
  kind: FxKind;
  pos: Vec2;
  shipId?: string;
  portId?: string;
  power?: number;
}

export interface PetitionChoice {
  key: string;
  cost: number;
}

export interface Petition {
  id: number;
  /** i18n key: 'pet.<type>' */
  type: string;
  portId?: string;
  shipId?: string;
  waterId?: string;
  good?: GoodId;
  data: Record<string, string | number>;
  choices: PetitionChoice[];
  bornT: number;
  expiresT: number;
}

export interface LaneStat {
  /** "from>to" */
  key: string;
  from: string;
  to: string;
  /** exponentially decayed counts */
  trips: number;
  value: number;
  profit: number;
  raids: number;
  topGood?: GoodId;
  goods: Partial<Record<GoodId, number>>;
}

export interface DaySummary {
  day: number;
  trades: number;
  tradeValue: number;
  raids: number;
  raidLoot: number;
  sunk: number;
  storms: number;
  /** best single trip profit of the day */
  bestTrip?: { ship: string; profit: number; from: string; to: string; good?: GoodId };
  /** worst loss */
  worstLoss?: { ship: string; loss: number; water?: string };
  /** ids of the weight>=2 events of the day */
  headlines: number[];
  avgPrice: Partial<Record<GoodId, number>>;
  merchantWorth: number;
  pirateWorth: number;
  pop: number;
}

export interface Stats {
  lanes: Record<string, LaneStat>;
  days: DaySummary[];
  today: DaySummary;
  /** world average price per good, daily, last 60 */
  priceHistory: Record<GoodId, number[]>;
  totals: {
    trades: number;
    tradeValue: number;
    raids: number;
    sunk: number;
    captures: number;
  };
}

export interface Player {
  favor: number;
  favorMax: number;
  spent: number;
  deeds: number;
  /** ships of their own the player has launched so far */
  launched: number;
  /** whose flag the player's ships fly (see flag.ts) */
  flag: Flag;
  /** what the player's ships have done, day by day (see daybook.ts) */
  book: Daybook;
  /** what the player has done to the world: every command that was taken, in order (see command.ts) */
  journal: Journal;
}

/** one command of the player's that the world took, and the hour it was given at */
export interface JournalLine {
  t: number;
  cmd: Command;
  /** the ship a `launch` made */
  ship?: string;
  /** which command of all the player ever gave this is (counted from nothing). A dial turned again within the
   *  same hour takes the place of the line before it, and the number moves on with it. */
  i: number;
}

/**
 * The player's journal (command.ts): the commands the world took, oldest first. Only the last so many lines are
 * kept; `n` counts all the commands there ever were.
 */
export interface Journal {
  n: number;
  /** how many of the first commands are no longer told by any line kept (0 while every line is still here) */
  lost: number;
  lines: JournalLine[];
}

/**
 * The count of what the player's ships have done and met with (daybook.ts). Every figure only ever grows: what
 * happened over some days is the count at their end less the count at their beginning.
 */
export interface FleetTally {
  /** gold the ships have paid into the purse: a share of each voyage's profit, and whatever a ship had to spare */
  earned: number;
  /** gold the ships have paid back of what the purse once lent them to stay afloat */
  repaid: number;
  /** gold that came back to the purse when a ship was paid off */
  back: number;
  /** gold the purse has lent to ships that could not pay their way */
  bail: number;
  /** gold the purse has given to harbours */
  gifts: number;
  /** gold the purse has paid for hulls */
  hulls: number;
  /** gold a house has taken as its share (under a house's flag; never out of the purse: out of what would have reached it) */
  share: number;
  /** voyages brought to an end, those among them that lost money, and what all of them made */
  voyages: number;
  losing: number;
  profit: number;
  /** times pirates ran one of the ships down, the times the ship (or a neighbour) beat them off, and what was taken (gold and cargo) */
  raids: number;
  beaten: number;
  robbed: number;
  /** times a storm left one of the ships badly knocked about */
  storms: number;
  /** misfortunes a blessing turned aside */
  spared: number;
  /** times hands slipped away or the crew rose against its captain */
  crew: number;
  /** small strokes of luck met at sea */
  finds: number;
  /** ships put to sea, and ships lost (sunk, or their crews gone ashore for good; not those the player paid off) */
  launched: number;
  lost: number;
}

/**
 * The count of one ship of the player's (shipbook.ts): the part of the fleet's count that is a ship's own doing,
 * and how many of its voyages were made on the player's word (those say nothing about the strategy).
 */
export type ShipTally = Pick<FleetTally, 'earned' | 'repaid' | 'bail' | 'share' | 'voyages' | 'losing' | 'profit' | 'raids' | 'beaten' | 'robbed' | 'storms' | 'spared' | 'crew' | 'finds'> & {
  /** voyages to a harbour the player named */
  bidden: number;
  /** the profits of the voyages, each squared, added up: how widely they scatter — which is what tells a real
   *  difference between two stretches from the luck of the sea (shipbook.ts, scoreOf) */
  profit2: number;
};

/** one closed day of the daybook: the count as it stood at the end of that day, the purse and the ships afloat then */
export interface DaybookPage {
  day: number;
  purse: number;
  ships: number;
  tally: FleetTally;
  /** each ship's own count at the end of that day (the ships afloat then; absent on pages closed before ships kept one) */
  byShip?: Record<string, ShipTally>;
}

export interface Daybook {
  /** the count as it stands now */
  total: FleetTally;
  /** the last days' closing pages, oldest first (kept only once the player has put a ship to sea) */
  days: DaybookPage[];
}

/** The flag over the player's ships: a merchant house's, or their own once they have founded a fleet (flag.ts). */
export interface Flag {
  /** the merchant house whose flag the ships fly now (null: their own colours, or no flag chosen yet) */
  house: string | null;
  /** the player has founded a fleet of their own (it stays founded while they sail under a house again) */
  founded: boolean;
  /** the name the player gave that fleet (absent: the name it has always had) */
  name?: string;
  /** when the flag was last changed, in hours of the world (0: never yet) */
  since: number;
  /** everything the ships have paid to houses as the house's share */
  dues: number;
  /** what a house's flag has come to for the ships: harbour dues not asked, kin's price and cheaper repairs at its home harbours */
  gain: number;
}

export interface World {
  version: number;
  seed: number;
  rng: number;
  /** hours since the start of the chronicle */
  t: number;
  nextId: number;

  ports: Record<string, PortState>;
  ships: Ship[];
  /** ships that are gone (sunk / retired / captured) kept for history */
  graveyard: { id: string; name: LText; captain: LText; factionId: string; kind: ShipKind; day: number; fate: string }[];
  factions: Record<string, FactionState>;
  waters: Record<string, WaterState>;

  wind: { dir: number; speed: number; targetDir: number };
  cells: WeatherCell[];
  /** 0..1 general cloudiness of the whole sky */
  overcast: number;

  incidents: Incident[];
  /** the orders harbours have cried and that still stand (orders.ts) */
  orders: PortOrder[];
  chronicle: ChronicleEvent[];
  petitions: Petition[];
  stats: Stats;
  player: Player;
  /** the charters the houses buy off one another (master.ts): the next day one may change hands, and the house
   *  last known as the greatest ('' = none stood above the rest). Absent until the first such day. */
  charters?: { next: number; first?: string };

  /** transient */
  fx: FxEvent[];
}

/** Target the player has selected / is hovering. */
export type Selection =
  | { kind: 'ship'; id: string }
  | { kind: 'port'; id: string }
  | { kind: 'water'; id: string }
  | { kind: 'faction'; id: string }
  | null;
