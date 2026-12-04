// ---------------------------------------------------------------------------
// The world of Little Trade Winds: the Lantern Reach.
// All lore lives here. Keep names consistent with docs/vision.md.
// ---------------------------------------------------------------------------
import type { FactionDef, GoodDef, GoodId, IslandDef, LText, PortDef, WaterDef, World } from './types';

export const WORLD_BOUNDS = { minX: -1080, maxX: 1080, minY: -740, maxY: 740 };

export const HOURS_PER_DAY = 24;
export const DAYS_PER_SEASON = 24;
export const SEASONS: { id: string; name: LText }[] = [
  { id: 'bloomtide', name: { en: 'Bloomtide', ko: '꽃물결철' } },
  { id: 'highsun', name: { en: 'Highsun', ko: '높은해철' } },
  { id: 'emberfall', name: { en: 'Emberfall', ko: '잿불철' } },
  { id: 'stillfrost', name: { en: 'Stillfrost', ko: '고요서리철' } },
];

export const GOODS: GoodDef[] = [
  { id: 'grain', name: { en: 'Grain', ko: '곡물' }, basePrice: 14, cls: 'staple', color: '#e3c66b', glyph: '🌾' },
  { id: 'fish', name: { en: 'Fish', ko: '생선' }, basePrice: 13, cls: 'staple', color: '#8fc3d8', glyph: '🐟' },
  { id: 'salt', name: { en: 'Salt', ko: '소금' }, basePrice: 16, cls: 'material', color: '#eef0f2', glyph: '🧂' },
  { id: 'timber', name: { en: 'Timber', ko: '목재' }, basePrice: 19, cls: 'material', color: '#a8794f', glyph: '🪵' },
  { id: 'ore', name: { en: 'Ore', ko: '광석' }, basePrice: 23, cls: 'material', color: '#8d93a8', glyph: '⛏' },
  { id: 'cloth', name: { en: 'Sailcloth', ko: '돛천' }, basePrice: 28, cls: 'material', color: '#d9c9e8', glyph: '🧵' },
  { id: 'tea', name: { en: 'Mistleaf Tea', ko: '안개잎차' }, basePrice: 31, cls: 'luxury', color: '#8fcf9a', glyph: '🍃' },
  { id: 'wine', name: { en: 'Stairwine', ko: '계단포도주' }, basePrice: 35, cls: 'luxury', color: '#b9577a', glyph: '🍷' },
  { id: 'spice', name: { en: 'Saffron Spice', ko: '사프란 향신료' }, basePrice: 45, cls: 'luxury', color: '#f0883e', glyph: '🌶' },
  { id: 'glass', name: { en: 'Lumenglass', ko: '등유리' }, basePrice: 58, cls: 'luxury', color: '#7fe3e0', glyph: '🔮' },
];
export const GOOD_IDS: GoodId[] = GOODS.map((g) => g.id);
export const GOOD: Record<GoodId, GoodDef> = Object.fromEntries(GOODS.map((g) => [g.id, g])) as Record<GoodId, GoodDef>;

// --- islands ---------------------------------------------------------------

export const ISLANDS: IslandDef[] = [
  { id: 'auremar', center: { x: 0, y: -40 }, radius: 150, height: 74, biome: 'golden', seed: 11, portId: 'auremar' },
  { id: 'tidewick', center: { x: -560, y: -330 }, radius: 120, height: 52, biome: 'verdant', seed: 23, portId: 'tidewick' },
  { id: 'saffron', center: { x: 620, y: 300 }, radius: 125, height: 58, biome: 'golden', seed: 37, portId: 'saffron' },
  { id: 'corran', center: { x: 520, y: -380 }, radius: 130, height: 118, biome: 'rocky', seed: 41, portId: 'corran' },
  { id: 'brinemoor', center: { x: -720, y: 110 }, radius: 85, height: 22, biome: 'pale', seed: 53, portId: 'brinemoor' },
  { id: 'mistral', center: { x: -270, y: 420 }, radius: 95, height: 66, biome: 'misty', seed: 67, portId: 'mistral' },
  { id: 'pellam', center: { x: 240, y: -480 }, radius: 90, height: 84, biome: 'verdant', seed: 71, portId: 'pellam' },
  { id: 'greywater', center: { x: -840, y: -430 }, radius: 95, height: 60, biome: 'misty', seed: 83, portId: 'greywater' },
  { id: 'ember', center: { x: 860, y: -70 }, radius: 60, height: 62, biome: 'ashen', seed: 97, portId: 'ember' },
  { id: 'lanthe', center: { x: -330, y: 90 }, radius: 55, height: 20, biome: 'verdant', seed: 101, portId: 'lanthe' },
  { id: 'wren', center: { x: 170, y: 500 }, radius: 55, height: 30, biome: 'verdant', seed: 113, portId: 'wren' },
  { id: 'hook', center: { x: 880, y: 540 }, radius: 70, height: 48, biome: 'ashen', seed: 127, portId: 'hook' },
  { id: 'bell', center: { x: -900, y: 560 }, radius: 50, height: 34, biome: 'misty', seed: 131, portId: 'bell' },
  // scenery: rocks & islets with no settlement
  { id: 'teeth1', center: { x: 310, y: 160 }, radius: 28, height: 46, biome: 'rocky', seed: 201 },
  { id: 'teeth2', center: { x: 372, y: 218 }, radius: 22, height: 38, biome: 'rocky', seed: 202 },
  { id: 'teeth3', center: { x: 262, y: 238 }, radius: 18, height: 30, biome: 'rocky', seed: 203 },
  // empty shores: nobody lives here when the chronicle opens, but each has room for a landing (see settle.ts)
  { id: 'northrock', center: { x: -150, y: -570 }, radius: 46, height: 38, biome: 'rocky', seed: 204, portId: 'cairn' },
  { id: 'gullrock', center: { x: 560, y: -30 }, radius: 42, height: 26, biome: 'pale', seed: 205, portId: 'gullrock' },
  { id: 'quietisle', center: { x: -520, y: 580 }, radius: 48, height: 24, biome: 'verdant', seed: 206, portId: 'stillmeadow' },
  { id: 'shoal', center: { x: -60, y: 290 }, radius: 38, height: 13, biome: 'pale', seed: 207, portId: 'lampwick' },
];
export const ISLAND: Record<string, IslandDef> = Object.fromEntries(ISLANDS.map((i) => [i.id, i]));

// --- ports -----------------------------------------------------------------

type PortSeed = Omit<PortDef, 'dock' | 'town' | 'islandId'> & { islandId?: string };

function mkPort(p: PortSeed): PortDef {
  const isl = ISLAND[p.islandId ?? p.id];
  const dx = Math.cos(p.facing);
  const dy = Math.sin(p.facing);
  return {
    ...p,
    islandId: isl.id,
    dock: { x: isl.center.x + dx * (isl.radius + 22), y: isl.center.y + dy * (isl.radius + 22) },
    town: { x: isl.center.x + dx * (isl.radius * 0.62), y: isl.center.y + dy * (isl.radius * 0.62) },
  };
}

export const PORTS: PortDef[] = [
  mkPort({
    id: 'auremar',
    name: { en: 'Auremar', ko: '아우레마르' },
    epithet: { en: 'The Gilded Harbour', ko: '금빛 항구' },
    blurb: {
      en: 'Capital of the Reach. Its glassworks turn ore and salt into lumenglass, and its markets want a little of everything.',
      ko: '등불 해역의 수도. 유리 공방이 광석과 소금으로 등유리를 빚어내고, 시장은 무엇이든 조금씩 원한다.',
    },
    kind: 'capital',
    facing: 1.75,
    pop: 90,
    produces: { glass: 14, cloth: 9, wine: 3 },
    wants: { grain: 1.2, fish: 1.1, salt: 1.2, timber: 0.9, ore: 1.6, tea: 1.3, wine: 1.2, spice: 1.4, cloth: 0.4, glass: 0.5 },
    homeFaction: 'compact',
  }),
  mkPort({
    id: 'tidewick',
    name: { en: 'Tidewick', ko: '타이드윅' },
    epithet: { en: 'Where Keels Are Born', ko: '용골이 태어나는 곳' },
    blurb: {
      en: 'A shipwrights’ town that eats timber and breathes sailcloth. Its captains bow to no charter.',
      ko: '목재를 먹고 돛천을 내쉬는 조선공의 도시. 이곳 선장들은 어떤 헌장에도 고개 숙이지 않는다.',
    },
    kind: 'major',
    facing: 0.62,
    pop: 55,
    produces: { cloth: 17, fish: 13, timber: 3 },
    wants: { grain: 1.1, fish: 0.7, salt: 1, timber: 2.4, ore: 1.2, tea: 1, wine: 0.9, spice: 0.7, glass: 0.9 },
    homeFaction: 'freesails',
  }),
  mkPort({
    id: 'saffron',
    name: { en: 'Saffron Quay', ko: '사프란 부두' },
    epithet: { en: 'The Scented Shore', ko: '향기로운 물가' },
    blurb: {
      en: 'Terraced spice gardens and a counting-house on every corner. Rich, hungry for grain and fine glass.',
      ko: '계단식 향신료 정원과 모퉁이마다 들어선 회계소. 부유하지만 곡물과 고운 유리에 늘 목마르다.',
    },
    kind: 'major',
    facing: 3.62,
    pop: 55,
    produces: { spice: 20, tea: 5, wine: 5 },
    wants: { grain: 1.4, fish: 1.2, salt: 0.9, timber: 0.8, cloth: 1.3, glass: 1.5, ore: 0.5, tea: 0.5, wine: 0.8, spice: 0.3 },
    homeFaction: 'saffron',
  }),
  mkPort({
    id: 'corran',
    name: { en: 'Corran Hollow', ko: '코란 분지' },
    epithet: { en: 'The Ringing Mountain', ko: '울리는 산' },
    blurb: {
      en: 'Miners’ lamps climb the cliffs at dusk. Ore goes out by the shipload; everything else must come in.',
      ko: '해 질 녘이면 광부들의 등불이 절벽을 오른다. 광석은 배마다 가득 나가고, 나머지는 전부 들여와야 한다.',
    },
    kind: 'major',
    facing: 2.45,
    pop: 50,
    produces: { ore: 30, salt: 5 },
    wants: { grain: 1.5, fish: 1.3, salt: 0.4, timber: 1.4, cloth: 1.1, tea: 1.1, wine: 1.4, spice: 0.9, glass: 0.7 },
  }),
  mkPort({
    id: 'brinemoor',
    name: { en: 'Brinemoor', ko: '브라인무어' },
    epithet: { en: 'The White Flats', ko: '하얀 갯벌' },
    blurb: {
      en: 'Salt pans shine like mirrors under a low sky. Plain folk, honest scales.',
      ko: '낮은 하늘 아래 염전이 거울처럼 빛난다. 소박한 사람들, 정직한 저울.',
    },
    kind: 'minor',
    facing: 0.2,
    pop: 26,
    produces: { salt: 24, fish: 15 },
    wants: { grain: 1.3, fish: 0.5, timber: 1.1, cloth: 1, wine: 0.9, tea: 0.8, ore: 0.5, spice: 0.5 },
    homeFaction: 'lowwater',
  }),
  mkPort({
    id: 'mistral',
    name: { en: "Mistral's Rest", ko: '미스트랄의 쉼터' },
    epithet: { en: 'The Tea Terraces', ko: '차밭 언덕' },
    blurb: {
      en: 'Cloud-wrapped terraces of mistleaf. The old wind is said to sleep in its hills.',
      ko: '구름에 감싸인 안개잎 차밭. 늙은 바람이 이 언덕에서 잠든다고들 한다.',
    },
    kind: 'minor',
    facing: -0.95,
    pop: 28,
    produces: { tea: 20, grain: 9, timber: 7 },
    wants: { grain: 0.7, fish: 1.2, salt: 1.1, cloth: 0.9, glass: 1, ore: 0.6, wine: 0.7, timber: 0.7, spice: 0.6 },
    homeFaction: 'lowwater',
  }),
  mkPort({
    id: 'pellam',
    name: { en: 'Pellam Stair', ko: '펠람 계단' },
    epithet: { en: 'The Green Steps', ko: '초록 층계' },
    blurb: {
      en: 'Vineyards and grain steps cut into a single great hill. Feeds half the Reach in a good year.',
      ko: '커다란 언덕 하나를 깎아 만든 포도밭과 곡물 층계. 풍년이면 해역의 절반을 먹여 살린다.',
    },
    kind: 'minor',
    facing: 1.4,
    pop: 30,
    produces: { grain: 34, wine: 16 },
    wants: { grain: 0.5, fish: 1.3, salt: 1.2, timber: 0.9, cloth: 0.9, ore: 0.8, tea: 0.8, spice: 0.7, glass: 0.5 },
  }),
  mkPort({
    id: 'greywater',
    name: { en: 'Greywater', ko: '그레이워터' },
    epithet: { en: 'The Pinewall', ko: '소나무 장벽' },
    blurb: {
      en: 'Dark pines down to the tideline, and the steady sound of saws.',
      ko: '물가까지 내려온 검은 소나무 숲, 그리고 끊이지 않는 톱질 소리.',
    },
    kind: 'minor',
    facing: 0.95,
    pop: 24,
    produces: { timber: 34, fish: 6 },
    wants: { grain: 1.3, fish: 0.8, salt: 1.1, ore: 1.1, cloth: 0.8, tea: 0.9, wine: 0.8, spice: 0.4 },
  }),
  mkPort({
    id: 'ember',
    name: { en: 'Ember Shoal', ko: '잿불 여울' },
    epithet: { en: 'The Warm Stones', ko: '따뜻한 돌밭' },
    blurb: {
      en: 'A village on a sleeping fire-mountain. Black sand, hot springs and stubborn miners.',
      ko: '잠든 불산 위의 마을. 검은 모래, 온천, 그리고 고집 센 광부들.',
    },
    kind: 'village',
    facing: 3.3,
    pop: 12,
    produces: { ore: 8, glass: 3, fish: 7 },
    wants: { grain: 1.3, fish: 0.6, timber: 1.2, cloth: 0.9, wine: 1, salt: 0.9, tea: 0.6 },
  }),
  mkPort({
    id: 'lanthe',
    name: { en: 'Low Lanthe', ko: '낮은 란테' },
    epithet: { en: 'The Net-Menders', ko: '그물 깁는 이들' },
    blurb: {
      en: 'A fishing hamlet so low the spring tides knock at its doors.',
      ko: '봄 사리 때면 바닷물이 문을 두드리는 낮은 어촌.',
    },
    kind: 'village',
    facing: 0.5,
    pop: 14,
    produces: { fish: 22, grain: 11 },
    wants: { grain: 0.6, fish: 0.4, salt: 1.5, timber: 1, cloth: 1, tea: 0.5, wine: 0.5 },
    homeFaction: 'lowwater',
  }),
  mkPort({
    id: 'wren',
    name: { en: "Wren's Nook", ko: '굴뚝새 둥지' },
    epithet: { en: 'The Honeyed Cove', ko: '꿀 내음 포구' },
    blurb: {
      en: 'Bee-meadows, barley and a single crooked pier.',
      ko: '벌 치는 풀밭과 보리밭, 그리고 비뚤어진 부두 하나.',
    },
    kind: 'village',
    facing: -1.6,
    pop: 11,
    produces: { grain: 14, wine: 5, tea: 4, timber: 5 },
    wants: { grain: 0.5, fish: 1.2, salt: 1.2, ore: 0.6, cloth: 0.9, timber: 0.7 },
  }),
  mkPort({
    id: 'hook',
    name: { en: 'Skerry Hook', ko: '암초 갈고리' },
    epithet: { en: 'The Free Anchorage', ko: '자유 정박지' },
    blurb: {
      en: 'No flag, no tariff, no questions. Stolen cargo is cheap here — if you dare the Ashen Run.',
      ko: '깃발도, 관세도, 질문도 없다. 잿빛 물길을 건널 배짱만 있다면 장물은 헐값이다.',
    },
    kind: 'haven',
    facing: 3.9,
    pop: 18,
    produces: { fish: 8 },
    wants: { grain: 1.4, fish: 0.6, wine: 2.2, spice: 0.8, cloth: 1, timber: 1, ore: 0.6, tea: 0.5, salt: 0.6 },
    homeFaction: 'gulls',
  }),
  mkPort({
    id: 'bell',
    name: { en: 'The Sunken Bell', ko: '가라앉은 종' },
    epithet: { en: 'A Lair in the Mist', ko: '안개 속 소굴' },
    blurb: {
      en: 'A drowned chapel whose bell still tolls under the tide. Only the Drowned Lanterns know the way in.',
      ko: '물에 잠긴 예배당. 밀물 아래에서 아직도 종이 운다. 들어가는 길은 가라앉은 등불단만이 안다.',
    },
    kind: 'lair',
    facing: -0.6,
    pop: 3,
    produces: {},
    wants: {},
    hidden: true,
    homeFaction: 'lanterns',
  }),
  // --- empty shores, settled as the years go by ---------------------------------
  mkPort({
    id: 'cairn',
    islandId: 'northrock',
    name: { en: 'Cairn Light', ko: '돌무지 등대' },
    epithet: { en: 'The Cold Landing', ko: '찬 바람 나루' },
    blurb: {
      en: 'A rock in the Northwind Passage where passing crews once only piled stones for luck. Now there are huts, a smokehouse and a tin lamp.',
      ko: '북풍 항로 한가운데의 바위섬. 지나던 뱃사람들이 행운을 빌며 돌만 쌓던 곳에 오두막과 훈제장, 양철 등불이 들어섰다.',
    },
    kind: 'village',
    frontier: true,
    facing: 1.25,
    pop: 8,
    produces: { ore: 7, fish: 9 },
    wants: { grain: 1.3, fish: 0.4, salt: 1, timber: 1.2, cloth: 0.9, wine: 0.8, tea: 0.7 },
  }),
  mkPort({
    id: 'gullrock',
    name: { en: 'Gullrock Pans', ko: '갈매기바위 염전' },
    epithet: { en: 'The White Rock', ko: '하얀 바위' },
    blurb: {
      en: 'A pale rock halfway between the mountain and the spice shore. Salt pans, drying racks and more gulls than people.',
      ko: '울리는 산과 향신료 해안 사이의 하얀 바위. 염전과 건조대, 그리고 사람보다 많은 갈매기.',
    },
    kind: 'village',
    frontier: true,
    facing: 3.0,
    pop: 8,
    produces: { salt: 11, fish: 8 },
    wants: { grain: 1.3, fish: 0.4, timber: 1.1, cloth: 0.9, wine: 1, tea: 0.7, ore: 0.4 },
  }),
  mkPort({
    id: 'stillmeadow',
    islandId: 'quietisle',
    name: { en: 'Stillmeadow', ko: '고요풀밭' },
    epithet: { en: 'The Far Field', ko: '먼 들판' },
    blurb: {
      en: 'Good black soil at the edge of Bell Sound, left alone for a hundred years because of what tolls there at night.',
      ko: '종소리 만 가장자리의 기름진 검은 흙. 밤마다 울리는 그 소리 때문에 백 년 동안 아무도 손대지 않았다.',
    },
    kind: 'village',
    frontier: true,
    facing: -0.75,
    pop: 8,
    produces: { grain: 13, timber: 6 },
    wants: { grain: 0.4, fish: 1.2, salt: 1.2, cloth: 0.9, ore: 0.6, wine: 0.7, tea: 0.6 },
  }),
  mkPort({
    id: 'lampwick',
    islandId: 'shoal',
    name: { en: 'Lampwick Bar', ko: '등심지 모래톱' },
    epithet: { en: 'The Night Fishery', ko: '밤 고기잡이터' },
    blurb: {
      en: 'A sandbar in the Lantern Shoals where the night fishers used to beach their boats. Somebody stayed.',
      ko: '등불 여울의 모래톱. 밤 고기잡이 배들이 잠시 올려 두던 곳에 누군가 눌러앉았다.',
    },
    kind: 'village',
    frontier: true,
    facing: -1.2,
    pop: 8,
    produces: { fish: 14, tea: 3 },
    wants: { grain: 1.3, fish: 0.3, salt: 1.4, timber: 1.1, cloth: 1, wine: 0.8 },
  }),
];
export const PORT: Record<string, PortDef> = Object.fromEntries(PORTS.map((p) => [p.id, p]));
/** the harbours that take part in the open economy from the first day */
export const MARKET_PORTS = PORTS.filter((p) => !p.hidden && !p.frontier);
/** empty shores that may be settled later */
export const FRONTIER_PORTS = PORTS.filter((p) => p.frontier);

const openCache = new WeakMap<World, PortDef[]>();
/** every harbour trading today: the founding ones plus the shores settled since */
export function openPorts(w: World): PortDef[] {
  let n = MARKET_PORTS.length;
  for (const p of FRONTIER_PORTS) if (w.ports[p.id] && !w.ports[p.id].vacant) n++;
  let c = openCache.get(w);
  if (!c || c.length !== n) {
    c = MARKET_PORTS.concat(FRONTIER_PORTS.filter((p) => w.ports[p.id] && !w.ports[p.id].vacant));
    openCache.set(w, c);
  }
  return c;
}

// --- waters ----------------------------------------------------------------

export const WATERS: WaterDef[] = [
  {
    id: 'glasswater',
    name: { en: 'The Glasswater', ko: '유리바다' },
    blurb: { en: 'Calm, bright and well patrolled — the heart of the Reach.', ko: '잔잔하고 밝으며 순찰이 잦은, 해역의 심장부.' },
    center: { x: 30, y: 170 },
  },
  {
    id: 'narrows',
    name: { en: 'Tidewick Narrows', ko: '타이드윅 해협' },
    blurb: { en: 'Timber barges and sailcloth luggers crowd this channel.', ko: '목재 바지선과 돛천 운반선이 붐비는 물길.' },
    center: { x: -640, y: -250 },
  },
  {
    id: 'northwind',
    name: { en: 'Northwind Passage', ko: '북풍 항로' },
    blurb: { en: 'A cold, fast road between the grain steps and the shipyards.', ko: '곡물 층계와 조선소를 잇는 차고 빠른 길.' },
    center: { x: -170, y: -430 },
  },
  {
    id: 'deeps',
    name: { en: 'Corran Deeps', ko: '코란 심해' },
    blurb: { en: 'Dark water under the Ringing Mountain. Ore ships ride low here.', ko: '울리는 산 아래의 검은 물. 광석선이 깊이 잠겨 지난다.' },
    center: { x: 420, y: -210 },
  },
  {
    id: 'teeth',
    name: { en: "Widow's Teeth", ko: '과부의 이빨' },
    blurb: { en: 'Rocks, cross-currents and good places to hide.', ko: '암초와 엇갈리는 물살, 숨기 좋은 곳투성이.' },
    center: { x: 330, y: 250 },
  },
  {
    id: 'straits',
    name: { en: 'Saffron Straits', ko: '사프란 해협' },
    blurb: { en: 'The richest cargoes in the Reach pass through here.', ko: '해역에서 가장 값진 화물이 지나는 곳.' },
    center: { x: 720, y: 120 },
  },
  {
    id: 'ashen',
    name: { en: 'The Ashen Run', ko: '잿빛 물길' },
    blurb: { en: 'The approach to Skerry Hook. Honest ships hurry.', ko: '암초 갈고리로 가는 길목. 정직한 배들은 서둘러 지난다.' },
    center: { x: 760, y: 500 },
  },
  {
    id: 'shoals',
    name: { en: 'Lantern Shoals', ko: '등불 여울' },
    blurb: { en: 'Shallow, glittering water where fishing lamps drift at night.', ko: '밤이면 고기잡이 등불이 떠다니는 얕고 반짝이는 바다.' },
    center: { x: -270, y: 240 },
  },
  {
    id: 'quiet',
    name: { en: 'The Long Quiet', ko: '긴 고요' },
    blurb: { en: 'Wide, empty and slow. Fog gathers here before anywhere else.', ko: '넓고 텅 비고 느린 바다. 안개는 늘 이곳에 먼저 모인다.' },
    center: { x: -700, y: 360 },
  },
  {
    id: 'bellsound',
    name: { en: 'Bell Sound', ko: '종소리 만' },
    blurb: { en: 'Some nights a bell tolls under the water. Few stay to listen.', ko: '어떤 밤에는 물 밑에서 종이 운다. 끝까지 듣는 이는 드물다.' },
    center: { x: -470, y: 640 },
  },
  {
    id: 'honeyreach',
    name: { en: 'Honey Reach', ko: '꿀 물목' },
    blurb: { en: 'Warm southern water between the Nook and the spice shore.', ko: '둥지와 향신료 해안 사이의 따뜻한 남쪽 바다.' },
    center: { x: 250, y: 600 },
  },
];
export const WATER: Record<string, WaterDef> = Object.fromEntries(WATERS.map((w) => [w.id, w]));

export function waterAt(x: number, y: number): string {
  let best = WATERS[0].id;
  let bd = Infinity;
  for (const w of WATERS) {
    const dx = w.center.x - x;
    const dy = w.center.y - y;
    const d = dx * dx + dy * dy;
    if (d < bd) {
      bd = d;
      best = w.id;
    }
  }
  return best;
}

// --- factions --------------------------------------------------------------

export const FACTIONS: FactionDef[] = [
  {
    id: 'compact',
    name: { en: 'The Gilded Compact', ko: '금빛 맹약' },
    motto: { en: 'Slow coin is sure coin.', ko: '느린 돈이 확실한 돈이다.' },
    blurb: {
      en: 'Auremar’s old merchant league. Wealthy, careful, fond of safe water and written contracts.',
      ko: '아우레마르의 유서 깊은 상인 동맹. 부유하고 신중하며, 안전한 바다와 문서로 된 계약을 좋아한다.',
    },
    kind: 'merchant',
    homePortId: 'auremar',
    color: '#e8b84a',
    accent: '#fff3c9',
    sail: '#f4e3b0',
    bias: { bold: -0.18, greed: 0.05, cunning: 0.08, honor: 0.12, wander: -0.12 },
    crews: 5,
  },
  {
    id: 'freesails',
    name: { en: 'Tidewick Free Sails', ko: '타이드윅 자유돛' },
    motto: { en: 'The wind signs no charter.', ko: '바람은 헌장에 서명하지 않는다.' },
    blurb: {
      en: 'Independent captains out of Tidewick. Bold, restless, quick to try a new course.',
      ko: '타이드윅 출신의 독립 선장들. 대담하고 들떠 있으며 새 항로에 선뜻 뛰어든다.',
    },
    kind: 'merchant',
    homePortId: 'tidewick',
    color: '#3fb8a9',
    accent: '#c9fff4',
    sail: '#bfe9e2',
    bias: { bold: 0.18, wander: 0.2, honor: -0.02, greed: 0 },
    crews: 5,
  },
  {
    id: 'saffron',
    name: { en: 'The Saffron Circle', ko: '사프란 회' },
    motto: { en: 'Everything has a price. Find it first.', ko: '모든 것엔 값이 있다. 먼저 찾아내라.' },
    blurb: {
      en: 'A spice consortium with sharp ledgers and sharper rumours.',
      ko: '날카로운 장부와 그보다 더 날카로운 소문을 가진 향신료 조합.',
    },
    kind: 'merchant',
    homePortId: 'saffron',
    color: '#e2703a',
    accent: '#ffd9b8',
    sail: '#f6c79a',
    bias: { greed: 0.2, cunning: 0.18, honor: -0.15, bold: 0.05 },
    crews: 4,
  },
  {
    id: 'lowwater',
    name: { en: 'Lowwater Kin', ko: '낮은물 일가' },
    motto: { en: 'Small boats, long memories.', ko: '작은 배, 긴 기억.' },
    blurb: {
      en: 'Village families who pool their catch and their luck. Short hauls, fair dealing.',
      ko: '잡은 고기도 운도 함께 나누는 마을 일가들. 짧은 항해, 공정한 거래.',
    },
    kind: 'merchant',
    homePortId: 'lanthe',
    color: '#7fa8d9',
    accent: '#e2efff',
    sail: '#cfe0f4',
    bias: { honor: 0.22, greed: -0.18, bold: -0.05, wander: -0.08 },
    crews: 4,
  },
  {
    id: 'gulls',
    name: { en: 'The Ember Gulls', ko: '잿불 갈매기단' },
    motto: { en: 'Take what floats.', ko: '떠 있는 건 다 챙겨라.' },
    blurb: {
      en: 'Raiders out of Skerry Hook. Loud, greedy, and usually willing to take a bribe instead of a fight.',
      ko: '암초 갈고리에서 나오는 약탈자들. 시끄럽고 탐욕스럽지만, 대개 싸움보다 뇌물을 택한다.',
    },
    kind: 'pirate',
    homePortId: 'hook',
    color: '#c4423a',
    accent: '#ffb199',
    sail: '#5a2a2a',
    bias: { bold: 0.15, greed: 0.2, honor: -0.1, wander: 0.1 },
    crews: 4,
  },
  {
    id: 'lanterns',
    name: { en: 'The Drowned Lanterns', ko: '가라앉은 등불단' },
    motto: { en: 'We were never here.', ko: '우리는 여기 없었다.' },
    blurb: {
      en: 'Night-and-fog ambushers who vanish toward Bell Sound. Patient, cunning and merciless.',
      ko: '밤과 안개 속에서 덮치고 종소리 만으로 사라지는 매복자들. 참을성 많고 교활하며 자비가 없다.',
    },
    kind: 'pirate',
    homePortId: 'bell',
    color: '#5fd4b0',
    accent: '#d2fff0',
    sail: '#1f2f33',
    bias: { cunning: 0.25, honor: -0.25, bold: 0, greed: 0.05, wander: -0.1 },
    crews: 3,
  },
  {
    id: 'wardens',
    name: { en: 'The Harbour Wardens', ko: '항만 수호대' },
    motto: { en: 'A lit lamp on every water.', ko: '모든 바다에 켜진 등불 하나.' },
    blurb: {
      en: 'Auremar’s patrol cutters. Too few for so much sea, so they go where the alarm is loudest.',
      ko: '아우레마르의 순찰선들. 바다는 넓고 배는 적어, 경보가 가장 크게 울리는 곳으로 향한다.',
    },
    kind: 'warden',
    homePortId: 'auremar',
    color: '#dde8f5',
    accent: '#8fb8ff',
    sail: '#ffffff',
    bias: { honor: 0.3, bold: 0.1, greed: -0.3 },
    crews: 3,
  },
  {
    // the player's own ships (at most three). It starts with none: see fleet.ts.
    id: 'keeper',
    name: { en: 'The Keeper’s Own', ko: '바람지기 선단' },
    motto: { en: 'Where the little winds lead.', ko: '작은 바람이 이끄는 곳으로.' },
    blurb: {
      en: 'Your own ships, under lilac sails. Each captain trades by the temperament you choose, and will sail wherever you send them.',
      ko: '연보라 돛을 단 당신의 배들. 선장들은 당신이 골라 준 기질대로 장사하고, 가라는 곳이면 어디든 갑니다.',
    },
    kind: 'merchant',
    homePortId: 'auremar',
    color: '#c79bff',
    accent: '#f4e6ff',
    sail: '#eadcff',
    bias: {},
    crews: 0,
    player: true,
  },
];
export const FACTION: Record<string, FactionDef> = Object.fromEntries(FACTIONS.map((f) => [f.id, f]));
/** the player's fleet */
export const OWN_FACTION = 'keeper';
/** every house, band and guard that runs itself (everything but the player's fleet) */
export const HOUSES: FactionDef[] = FACTIONS.filter((f) => !f.player);

// --- names -----------------------------------------------------------------

export const GIVEN_NAMES: LText[] = [
  { en: 'Maren', ko: '마렌' }, { en: 'Ossian', ko: '오시안' }, { en: 'Lirael', ko: '리라엘' }, { en: 'Tobben', ko: '토벤' },
  { en: 'Yselle', ko: '이셀' }, { en: 'Corvin', ko: '코빈' }, { en: 'Ansa', ko: '안사' }, { en: 'Brannoch', ko: '브라녹' },
  { en: 'Sefa', ko: '세파' }, { en: 'Dunmer', ko: '던머' }, { en: 'Ilka', ko: '일카' }, { en: 'Rook', ko: '루크' },
  { en: 'Thessaly', ko: '테살리' }, { en: 'Garrow', ko: '개로' }, { en: 'Nimue', ko: '니무에' }, { en: 'Aldous', ko: '올더스' },
  { en: 'Petra', ko: '페트라' }, { en: 'Jorvik', ko: '요르빅' }, { en: 'Elowen', ko: '엘로웬' }, { en: 'Hale', ko: '헤일' },
  { en: 'Oriel', ko: '오리엘' }, { en: 'Kessa', ko: '케사' }, { en: 'Wystan', ko: '위스턴' }, { en: 'Mirela', ko: '미렐라' },
  { en: 'Fenn', ko: '펜' }, { en: 'Sorrel', ko: '소렐' }, { en: 'Ludo', ko: '루도' }, { en: 'Aveline', ko: '아벨린' },
  { en: 'Cask', ko: '캐스크' }, { en: 'Tamsin', ko: '탬신' }, { en: 'Odhran', ko: '오란' }, { en: 'Vesper', ko: '베스퍼' },
  { en: 'Linnet', ko: '리넷' }, { en: 'Harrow', ko: '해로' }, { en: 'Isolde', ko: '이졸데' }, { en: 'Bram', ko: '브람' },
];

export const FAMILY_NAMES: LText[] = [
  { en: 'Quillon', ko: '퀼런' }, { en: 'Saltmere', ko: '솔트미어' }, { en: 'Ashgrove', ko: '애시그로브' }, { en: 'Tallow', ko: '탤로' },
  { en: 'Windlass', ko: '윈들라스' }, { en: 'Marrow', ko: '매로' }, { en: 'Dusk', ko: '더스크' }, { en: 'Hollin', ko: '홀린' },
  { en: 'Farrowgate', ko: '패로게이트' }, { en: 'Lowe', ko: '로우' }, { en: 'Brightwater', ko: '브라이트워터' }, { en: 'Corrigan', ko: '코리건' },
  { en: 'Thorne', ko: '손' }, { en: 'Vane', ko: '베인' }, { en: 'Emberly', ko: '엠벌리' }, { en: 'Skerry', ko: '스케리' },
  { en: 'Mossop', ko: '모솝' }, { en: 'Gannet', ko: '개닛' }, { en: 'Wickham', ko: '위컴' }, { en: 'Rime', ko: '라임' },
  { en: 'Pellow', ko: '펠로' }, { en: 'Starling', ko: '스탈링' }, { en: 'Oakhand', ko: '오크핸드' }, { en: 'Leeward', ko: '리워드' },
];

export const PIRATE_EPITHETS: LText[] = [
  { en: 'the Gull', ko: '갈매기' }, { en: 'Blackwake', ko: '검은 항적' }, { en: 'Nine-Knots', ko: '아홉 매듭' },
  { en: 'the Quiet', ko: '과묵한' }, { en: 'Red-Lantern', ko: '붉은 등불' }, { en: 'Saltblood', ko: '소금피' },
  { en: 'the Eel', ko: '뱀장어' }, { en: 'Half-Tide', ko: '반물때' }, { en: 'Cinder', ko: '불씨' },
  { en: 'the Widow', ko: '과부' }, { en: 'Fogborn', ko: '안개태생' }, { en: 'Bell-Ringer', ko: '종지기' },
];

export const SHIP_ADJ: Record<'merchant' | 'pirate' | 'warden', LText[]> = {
  merchant: [
    { en: 'Patient', ko: '참을성 있는' }, { en: 'Honeyed', ko: '달콤한' }, { en: 'Gilded', ko: '금빛' }, { en: 'Merry', ko: '명랑한' },
    { en: 'Thrifty', ko: '알뜰한' }, { en: 'Blue', ko: '푸른' }, { en: 'Quiet', ko: '고요한' }, { en: 'Lucky', ko: '운 좋은' },
    { en: 'Little', ko: '작은' }, { en: 'Morning', ko: '아침' }, { en: 'Saffron', ko: '사프란' }, { en: 'Silver', ko: '은빛' },
    { en: 'Wandering', ko: '떠도는' }, { en: 'Steadfast', ko: '굳건한' }, { en: 'Dancing', ko: '춤추는' }, { en: 'Old', ko: '오래된' },
    { en: 'Bright', ko: '환한' }, { en: 'Humble', ko: '겸손한' },
  ],
  pirate: [
    { en: 'Black', ko: '검은' }, { en: 'Hungry', ko: '굶주린' }, { en: 'Drowned', ko: '가라앉은' }, { en: 'Crooked', ko: '뒤틀린' },
    { en: 'Laughing', ko: '웃는' }, { en: 'Ashen', ko: '잿빛' }, { en: 'Midnight', ko: '한밤의' }, { en: 'Bitter', ko: '쓰디쓴' },
    { en: 'Hollow', ko: '텅 빈' }, { en: 'Red', ko: '붉은' },
  ],
  warden: [
    { en: 'Vigilant', ko: '깨어 있는' }, { en: 'Resolute', ko: '결연한' }, { en: 'Dawn', ko: '새벽' }, { en: 'Faithful', ko: '충직한' },
    { en: 'Steady', ko: '흔들림 없는' }, { en: 'Clear', ko: '맑은' },
  ],
};

export const SHIP_NOUN: Record<'merchant' | 'pirate' | 'warden', LText[]> = {
  merchant: [
    { en: 'Heron', ko: '왜가리' }, { en: 'Lantern', ko: '등불' }, { en: 'Tern', ko: '제비갈매기' }, { en: 'Bargain', ko: '흥정' },
    { en: 'Otter', ko: '수달' }, { en: 'Kettle', ko: '주전자' }, { en: 'Petrel', ko: '바다제비' }, { en: 'Dowry', ko: '혼수' },
    { en: 'Sparrow', ko: '참새' }, { en: 'Compass', ko: '나침반' }, { en: 'Marigold', ko: '금잔화' }, { en: 'Ledger', ko: '장부' },
    { en: 'Wren', ko: '굴뚝새' }, { en: 'Tide', ko: '물때' }, { en: 'Plover', ko: '물떼새' }, { en: 'Promise', ko: '약속' },
    { en: 'Thimble', ko: '골무' }, { en: 'Swallow', ko: '제비' },
  ],
  pirate: [
    { en: 'Gull', ko: '갈매기' }, { en: 'Knife', ko: '칼날' }, { en: 'Bell', ko: '종' }, { en: 'Widow', ko: '과부' },
    { en: 'Cinder', ko: '불씨' }, { en: 'Eel', ko: '뱀장어' }, { en: 'Grin', ko: '웃음' }, { en: 'Wake', ko: '항적' },
    { en: 'Hook', ko: '갈고리' }, { en: 'Moth', ko: '나방' },
  ],
  warden: [
    { en: 'Lamp', ko: '등불' }, { en: 'Watch', ko: '파수' }, { en: 'Oath', ko: '맹세' }, { en: 'Bulwark', ko: '방벽' },
    { en: 'Beacon', ko: '봉화' }, { en: 'Herald', ko: '전령' },
  ],
};

export const STORM_NAMES: LText[] = [
  { en: 'the Grey Widow', ko: '잿빛 과부' }, { en: 'Old Hollow', ko: '늙은 허공' }, { en: 'the Bellbreaker', ko: '종깨기' },
  { en: 'Sister Squall', ko: '돌풍 자매' }, { en: 'the Long Howl', ko: '긴 울음' }, { en: 'Blind Maren', ko: '눈먼 마렌' },
  { en: 'the Black Loom', ko: '검은 베틀' }, { en: 'Thundercoat', ko: '천둥외투' }, { en: 'the Salt Wraith', ko: '소금 망령' },
  { en: 'Winter’s Elbow', ko: '겨울의 팔꿈치' },
];
