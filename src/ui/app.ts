// The whole interface: time ribbon, chronicle feed, inspector, almanac,
// petitions, dawn ledger, tooltips, menu and intro.
import { GOOD, OWN_FACTION, PORT, WATER, openPorts, waterAt } from '../sim/data';
import { daylight, hourOf } from '../sim/chronicle';
import { portNeeds, seasonOf } from '../sim/economy';
import { DEEDS, canDeed, type DeedId } from '../sim/player';
import { issue, type Command, type Outcome } from '../sim/command';
import {
  canLaunch, canOrderSail, canSponsor, ownShips, strategyOdd,
  type Pay,
} from '../sim/fleet';
import { tradeOutlook } from '../sim/merchants';
import { FLAG, canFound, canJoin, flagHouse, hasFlag } from '../sim/flag';
import { patronStep } from '../sim/patron';
import { feastIn } from '../sim/feast';
import { reliefOpen, stillBuilding } from '../sim/calamity';
import { orderAt } from '../sim/orders';
import type { DesignId, OwnDial, OwnPreset, OwnRules } from '../sim/types';
import { foundingOpen } from './flag';
import { awayHtml, awayNextHtml, markNow, wasAway, type AwayMark } from './daybook';
import { NEWS_LATEST } from './news';
import { cardOnContinue, catchingHtml, catchingParts, newsCardHtml, seenAfter, seenAtFirst, takeOver, welcomeHtml, welcomeHullHtml, welcomeNowHtml, type Card } from './welcome';
import { FACE_PAGES, awaiting, faceChoices, fleetDockHtml, helpLines, liveDecision, newFleetUi, retireAsk, type FleetUi } from './fleet';
import type { ChronicleEvent, FxEvent, Petition, Selection, Vec2, World } from '../sim/types';
import { ALM_TABS, almanacHtml, filterChips, gazetteHtml, headlineRow, passes, type AlmTab, type ChronFilter } from './almanac';
import { tieCtx, tieHtml, tieOf } from './ties';
import { ICON } from './icons';
import { L, bindWorld, clock, dayOf, ent, esc, eventHtml, factionName, fmt, getLang, ownFounded, setLang, t, tx, type Lang } from './i18n';
import { dangerLevel, feastWhen, findEvent, inspectorHtml, portKind, portStatusChips, wantedChip } from './inspector';
import { PETS_FOLD_UNDER, bannerPlace, foldPetitions, petsSettling, holdAt, menuTabStop, scrollFor, type Block } from './anchor';
import type { Box, EdgeRoom } from '../render/pings';
import { Sound, type Sky } from './audio';
import { parseSeed, type SlotMeta } from '../saves';
import { petitionExpiry, syncPetitions } from './petitions';
import { BUILD } from '../version';
import { versionLine } from './newer';

/** the part of the 3D renderer the interface talks to */
export interface RendererLike {
  setSelection(sel: Selection): void;
  setEdgeRoom(room: number | EdgeRoom): void;
  setHover(sel: Selection): void;
  focusOn(target: Vec2 | Selection, opts?: { distance?: number; instant?: boolean }): void;
  follow(shipId: string | null): void;
  setOverlays(o: Partial<{ lanes: boolean; danger: boolean; weather: boolean; labels: boolean; mine: boolean }>): void;
  setLang(lang: Lang): void;
  setPortBadges(b: Record<string, { text: string; tone?: 'good' | 'warn' | 'bad' | 'info' }>): void;
  setQuality(q: 'low' | 'medium' | 'high'): void;
  /** where the camera is looking and from how far (world units) */
  view?(): { x: number; y: number; dist: number };
}

export interface Settings {
  lang: Lang;
  quality: 'low' | 'medium' | 'high';
  lanes: boolean;
  danger: boolean;
  labels: boolean;
  cinema: boolean;
  /** ping markers on the player's own ships */
  mine: boolean;
  feedOpen: boolean;
  seenIntro: boolean;
  /** the first-voyage guide: which steps are done (bits, in GUIDE_STEPS order) and whether it is put away */
  guide: number;
  guideOff: boolean;
  /** the Dawn Ledger pops up each morning */
  gazette: boolean;
  /** petitions arrive as open cards (off: only a small lantern with a count) */
  petCards: boolean;
  /** a player who comes back after leaving the game to itself is shown what their ships did meanwhile — and one who
   *  takes up a stored world again, where things stand (welcome.ts) */
  away: boolean;
  /** the highest number of "what is new" this player has been shown (news.ts; not set: has seen none of it) */
  newsSeen?: number;
  sound: boolean;
  /** 0..1 */
  musicVol: number;
  /** 0..1 */
  sfxVol: number;
}

export interface AppHost {
  world: World;
  /** hours the window is into the world's next step (src/pace.ts) — the clock in the ribbon is shown that far along */
  ahead?(): number;
  renderer: RendererLike | null;
  settings: Settings;
  /** day number of a stored chronicle, if this world was loaded from one */
  loadedDay: number | null;
  /** when that stored world was last saved (ms since 1970), if it is known */
  savedAt?: number | null;
  saveSettings(): void;
  /** the quick save */
  saveWorld(): void;
  /** sailing at once the days the game was shut (src/catchup.ts): begin, break off, and how far it has come (null: none under way) */
  catchUp?: {
    start(days: number): void;
    stop(): void;
    state(): { done: number; asked: number } | null;
  };
  /** the save slots (see src/saves.ts) */
  saves: {
    active(): number;
    list(): (SlotMeta | null)[];
    /** save this world in full */
    save(): Promise<boolean>;
    /** play another slot (saves, then reloads) */
    load(slot: number): Promise<void>;
    /** begin a new world in a slot (saves the current one, then reloads). seed null = any */
    fresh(slot: number, seed: number | null): Promise<void>;
    remove(slot: number): Promise<void>;
    rename(slot: number, name: string): void;
    exportText(): string;
    importText(text: string, name: string): Promise<number | 'bad' | 'full' | 'newer'>;
    /** save and close the window; resolves false when the window could not close itself */
    quit(): Promise<boolean>;
  };
}

export const SPEEDS = [1, 3, 8, 24];
/** how much of the right of the window the side panel takes while it is open (styles.css: .insp — its width and the gap beside it) */
const INSP_WIDE = 398;
/** what the cards and the petitions stand off from the right of the window while the side panel is open (styles.css: .has-insp .petitions) */
const BESIDE_PANEL = INSP_WIDE + 14;
/** game hours per real second at speed 1 (one day a minute) */
export const BASE_RATE = 0.4;

const $ = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;

function parseSel(v: string | null | undefined): Selection {
  if (!v) return null;
  const i = v.indexOf(':');
  const kind = v.slice(0, i);
  const id = v.slice(i + 1);
  if (kind === 'ship' || kind === 'port' || kind === 'water' || kind === 'faction') return { kind, id };
  return null;
}
/** the first-voyage guide: four small things to try, ticked off as the player does them */
/** how long "while you were away" must have been up before a click elsewhere counts as having put it by (ms of real time) */
const AWAY_READ_MS = 8000;
const GUIDE_STEPS = ['ship', 'almanac', 'mine', 'deed'] as const;
type GuideStep = (typeof GUIDE_STEPS)[number];
const GUIDE_ALL = (1 << GUIDE_STEPS.length) - 1;

const sameSel = (a: Selection, b: Selection) => (!a && !b) || (!!a && !!b && a.kind === b.kind && a.id === b.id);

/** the buttons in the panel of the player's ship that answer to the keyboard once they have the focus (Space or
 *  Enter presses, and the focus is kept when the panel is rebuilt): the strategy, reached with Tab from its dials,
 *  the fold of "what I have done" on the fleet's page, and the two boxes of Favour at the top. (The boxes cannot yet be REACHED with Tab from the sea — Tab opens the
 *  Almanac — so for now this serves screen readers and the like; see STATUS "알려진 문제".) */
const STRATEGY_CONTROLS = '[data-rule], [data-own="tune"], [data-own="journal"], [data-own="edges"], [data-own="strategy"], .boon[data-deed]';

export class App {
  paused = true;
  speedIdx = 0;
  /** the speed the game slowed itself down from when a ship began to wait for an order (null: it did not, or the player has set a speed since) */
  private slowedFrom: number | null = null;
  private petSize: ResizeObserver | null = null;
  private edgeSize: ResizeObserver | null = null;
  /** the pieces of the interface that lie over the sea are measured again: now (`soon`) and once they have slid into place (`late`); < 0: not due */
  private edgeDue = { soon: -1, late: -1 };
  /** the card under which the player unfolded the petitions in a short window (null: none): they stay unfolded
   *  while THAT card is up — another card, coming in its place, folds them again if it must */
  private petsUnfoldedUnder: object | null = null;
  /** the dawn ledger that is up (a new one each morning: this.petsUnfoldedUnder) */
  private ledgerUp: object = {};
  /** when the petitions last unfolded by themselves (anchor.ts: petsSettling) */
  private petsSettleAt: number | null = null;
  private lastCardUp: object | null = null;
  /** did the player do anything while the game stood slowed for a waiting ship? */
  private answered = false;
  /** the last such wait ended with no word from the player: the game does not slow itself again until they do something */
  private leftAlone = false;
  sel: Selection = null;
  following: string | null = null;

  private root: HTMLElement;
  private host: AppHost;
  private el!: Record<string, HTMLElement>;
  private almOpen = false;
  private almTab: AlmTab = 'glance';
  private menuOpen = false;
  private introOpen = true;
  private feedFilter: ChronFilter = { tags: new Set(), notable: false };
  private almFilter: ChronFilter = { tags: new Set(), notable: true };
  private pointerDown = false;
  private last: Record<string, string> = {};
  private timers = { insp: 0, alm: 0, slow: 0, cinema: 0, gazette: 0, banner: 0 };
  private lastFeedId = -1;
  private lastEvId = 0;
  private bannerQueue: ChronicleEvent[] = [];
  private bannerEv: ChronicleEvent | null = null;
  private lastDay = -1;
  private mouse = { x: 0, y: 0 };
  private hoverSel: Selection = null;
  private cinemaSeen = 0;
  private gazetteHover = false;
  /** petition cards are switched off, but the player has opened the lantern to read them */
  private petsPeek = false;
  private sound = new Sound();
  private listenOpen = false;
  /** when the player last moved the view with the wheel or keys (ms) */
  private inputAt = 0;
  /** the interface's own state for the player's fleet (which lists are open, what is being picked) */
  /** the dial in the ship's panel is being turned with the keyboard (so it keeps the focus when the panel is rebuilt) */
  private dialByKey = false;
  /** a button of the ship's strategy was just pressed with the keyboard */
  private ruleByKey = false;
  private fleetUi: FleetUi = newFleetUi();
  /** how the player's ships stood when the player was last seen at the game (what "while you were away" is told from) */
  private seen: AwayMark | null = null;
  /** when the player was last seen, and when the mark above was last taken (ms of real time) */
  private seenAt = performance.now();
  private markAt = 0;
  /** the window has been hidden or out of focus since the player was last seen */
  private unseen = false;
  /** "while you were away" is open: the two marks it tells of. The same card, in the same place, also meets a
   *  player who takes up a stored world again ('welcome': where things stand and what is new) and shows the whole
   *  list of what is new from the menu ('news'). Which card, when, and what closing it means: welcome.ts. */
  private awayCard: Card | null = null;
  /** …and the player has since gone on to something else (clicked elsewhere, pressed a key): the next morning's Dawn Ledger may take its place */
  private awayMovedOn = false;
  /** a line of the card has been pressed: clicks in the panel it led to do not put the card by */
  private awayWorking = false;
  /** when the card was put up (ms of real time) */
  private awayShownAt = 0;
  /** the days the game was shut are being sailed (src/catchup.ts): how the ships stood when it began, and what the
   *  card that offered it listed as new */
  private catching: { from: AwayMark; news?: Card['news']; moreNews?: number; shown: number } | null = null;

  constructor(root: HTMLElement, host: AppHost) {
    this.root = root;
    this.host = host;
    setLang(host.settings.lang);
    this.sound.enabled = host.settings.sound;
    this.sound.setVolumes(host.settings.musicVol, host.settings.sfxVol);
    bindWorld(host.world);
    // (somebody who starts the game for the very first time has nothing to be told is "new")
    host.settings.newsSeen = seenAtFirst(host.settings);
    this.lastDay = Math.floor(host.world.t / 24);
    this.lastEvId = host.world.chronicle.length ? host.world.chronicle[host.world.chronicle.length - 1].id : 0;
    this.build();
    this.bind();
    this.applyOverlays();
    this.refreshAll();
  }

  get w(): World {
    return this.host.world;
  }
  timeScale(): number {
    return this.paused || this.introOpen ? 0 : SPEEDS[this.speedIdx] * BASE_RATE;
  }

  // --- skeleton --------------------------------------------------------------
  private build() {
    const s = this.host.settings;
    const pv = this.sound.getPreview();
    this.root.innerHTML = `
    <div class="ltw-ui ${this.introOpen ? 'intro-on' : ''} ${s.quality === 'low' ? 'q-low' : ''}">
      <div class="vignette"></div>
      <header class="topbar">
        <div class="brand panel">
          <button class="icon-btn" data-act="menu" title="${t('ui.menu')}">${ICON.menu}</button>
          <div class="brand-txt"><b>${t('app.title')}</b><small>${t('app.reach')}</small></div>
        </div>
        <div class="ribbon panel">
          <div class="dial"><div class="dial-sky"></div><div class="dial-orbit"><span class="sun">${ICON.sun}</span><span class="moon">${ICON.moon}</span></div><div class="dial-sea"></div></div>
          <div class="when"><b class="r-day"></b><small class="r-season"></small></div>
          <div class="clock"><b class="r-clock"></b><small class="r-tod"></small></div>
          <div class="sky"><span class="r-sky-ico"></span><small class="r-sky"></small></div>
          <div class="speeds">
            <button class="spd pause" data-act="pause" title="${t('ui.pause')} (Space)"></button>
            ${SPEEDS.map((v, i) => `<button class="spd" data-speed="${i}" title="${t('ui.speed')} ×${v} (${i + 1})">×${v}</button>`).join('')}
          </div>
        </div>
        <div class="tools">
          <div class="favor panel" title="${esc(t('ui.favor.tip'))}"><span class="favor-ico">${ICON.spark}</span><div><small>${t('ui.favor')}</small><div class="favor-bar"><i></i></div></div><b class="favor-n"></b></div>
          <button class="big-btn panel" data-act="almanac" title="Tab">${ICON.book}<span>${t('ui.almanac')}</span></button>
        </div>
      </header>
      <div class="toggles">
        <button class="tgl" data-act="tgl-lanes" title="${esc(t('ui.winds.tip'))} (L)">${ICON.wind}<span>${t('ui.winds')}</span></button>
        <button class="tgl" data-act="tgl-danger" title="${esc(t('ui.peril.tip'))} (P)">${ICON.skull}<span>${t('ui.peril')}</span></button>
        <button class="tgl" data-act="tgl-labels" title="${esc(t('ui.labels.tip'))}">${ICON.tag}<span>${t('ui.labels')}</span></button>
        <button class="tgl" data-act="tgl-cinema" title="${esc(t('ui.cinema.tip'))}">${ICON.film}<span>${t('ui.cinema')}</span></button>
        <button class="tgl tgl-mine" data-act="tgl-mine" title="${esc(t('ui.mine.tip'))} (M)">${ICON.ship}<span>${t('ui.mine')}</span></button>
        <div class="fleet-dock"></div>
      </div>
      <div class="pickbar"></div>
      <div class="guide panel"></div>
      <div class="banner"></div>
      <aside class="feed panel ${s.feedOpen ? '' : 'shut'}">
        <header><button class="feed-head" data-act="feed-toggle">${ICON.book}<b>${t('ui.chronicle')}</b><span class="caret">${ICON.down}</span></button></header>
        <div class="feed-chips"></div>
        <div class="feed-list"></div>
      </aside>
      <aside class="insp panel"><button class="x" data-act="insp-close" title="${t('ui.close')} (Esc)">${ICON.close}</button><div class="insp-body"></div></aside>
      <div class="petitions"></div>
      <div class="gazette panel"></div>
      <div class="gazette awaycard panel"></div>
      <div class="toasts"></div>
      <div class="tip"></div>
      <section class="almanac panel">
        <header><div class="alm-title">${ICON.book}<b>${t('ui.almanac')}</b><small>${t('app.reach')}</small></div><nav class="tabs">${ALM_TABS.map((k) => `<button class="tab" data-tab="${k}">${t('alm.' + k)}</button>`).join('')}</nav><button class="x" data-act="almanac" title="${t('ui.close')} (Esc)">${ICON.close}</button></header>
        <div class="alm-body"></div>
      </section>
      <div class="overlay menu"><div class="sheet panel">
        <button class="x" data-act="menu" title="${t('ui.close')}">${ICON.close}</button>
        <h2>${t('app.title')}</h2><p class="sub">${t('app.subtitle')}</p>
        <p class="menu-ver">${esc(versionLine(BUILD))} <button class="link menu-news" data-act="news">${t('news.title')} →</button></p>
        <div class="menu-row"><span>Language · 언어</span><div class="seg"><button data-lang="ko" class="${getLang() === 'ko' ? 'on' : ''}">한국어</button><button data-lang="en" class="${getLang() === 'en' ? 'on' : ''}">English</button></div></div>
        <div class="menu-row"><span>${t('ui.quality')}</span><div class="seg">${(['low', 'medium', 'high'] as const).map((q) => `<button data-quality="${q}" class="${s.quality === q ? 'on' : ''}">${t('ui.quality.' + q)}</button>`).join('')}</div></div>
        <div class="menu-row"><span>${t('ui.sound')}</span><div class="seg"><button data-act="sound-on" class="${s.sound ? 'on' : ''}">${t('ui.on')}</button><button data-act="sound-off" class="${s.sound ? '' : 'on'}">${t('ui.off')}</button></div></div>
        <div class="menu-row vol ${s.sound ? '' : 'dim'}"><span>${t('ui.music')}</span><input type="range" min="0" max="100" step="5" value="${Math.round(s.musicVol * 100)}" data-vol="music" aria-label="${t('ui.music')}"><output>${Math.round(s.musicVol * 100)}</output></div>
        <div class="menu-row vol ${s.sound ? '' : 'dim'}"><span>${t('ui.sfx')}</span><input type="range" min="0" max="100" step="5" value="${Math.round(s.sfxVol * 100)}" data-vol="sfx" aria-label="${t('ui.sfx')}"><output>${Math.round(s.sfxVol * 100)}</output></div>
        <h3>${t('notify.title')}</h3>
        ${(['gazette', 'away', 'petCards'] as const).map((k) => `<div class="menu-row"><span>${t('notify.' + k)}<small class="hint">${t('notify.' + k + '.hint')}</small></span><div class="seg"><button data-notify="${k}" data-on="1" class="${s[k] ? 'on' : ''}">${t('ui.on')}</button><button data-notify="${k}" data-on="0" class="${s[k] ? '' : 'on'}">${t('ui.off')}</button></div></div>`).join('')}
        <h3>${t('save.title')}</h3>
        <p class="muted">${t('save.hint')}</p>
        <ul class="slots"></ul>
        <div class="menu-row seed-row"><label for="ltw-seed">${t('save.seed')}</label><input id="ltw-seed" type="text" maxlength="24" data-seed placeholder="${esc(t('save.seed.any'))}" autocomplete="off" spellcheck="false"><small>${t('save.seed.now', { seed: this.w.seed })}</small></div>
        <div class="menu-row"><div class="row-btns"><button class="btn" data-act="export">${t('save.export')}</button><button class="btn" data-act="import">${t('save.import')}</button><input type="file" accept=".json,application/json" data-import hidden></div><button class="btn primary" data-act="quit">${t('save.quit')}</button></div>
        <details class="listen" ${this.listenOpen ? 'open' : ''}><summary>${t('ui.listen')}</summary>
          <p class="muted">${t('ui.listen.hint')}</p>
          <div class="menu-row"><div class="seg">${[0, 1, 2, 3].map((i) => `<button data-listen-season="${i}" class="${pv?.season === i ? 'on' : ''}">${t('season.' + i)}</button>`).join('')}</div></div>
          <div class="menu-row"><div class="seg">${(['clear', 'rain', 'fog', 'storm'] as const).map((k) => `<button data-listen-sky="${k}" class="${pv?.sky === k ? 'on' : ''}">${t('ui.sky.' + k)}</button>`).join('')}</div><button class="btn ${pv ? '' : 'on'}" data-act="listen-auto">${t('ui.listen.auto')}</button></div>
        </details>
        <h3>${t('help.title')}</h3>
        <ul class="help">${helpLines().map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <div class="menu-row"><span class="muted">${t('guide.again.hint')}</span><button class="btn" data-act="guide-again">${t('guide.again')}</button></div>
      </div></div>
      <div class="overlay intro ${this.introOpen ? 'open' : ''}"><div class="intro-card">
        <div class="intro-mark">${ICON.wind}</div>
        <h1>${t('app.title')}</h1><p class="sub">${t('app.subtitle')}</p>
        <p>${t('intro.line1')}</p><p>${t('intro.line2')}</p><p>${t('intro.line3')}</p>
        <div class="intro-btns">
          ${this.host.loadedDay != null ? `<button class="btn primary" data-act="begin">${t('intro.continue', { n: this.host.loadedDay + 1 })}</button>` : `<button class="btn primary" data-act="begin">${t('intro.begin')}</button>`}
          ${this.host.loadedDay != null || this.host.saves.list().some(Boolean) ? `<button class="btn" data-act="saves">${t('intro.saves')}</button>` : ''}
        </div>
        <div class="intro-lang"><button data-lang="ko" class="${getLang() === 'ko' ? 'on' : ''}">한국어</button> · <button data-lang="en" class="${getLang() === 'en' ? 'on' : ''}">English</button></div>
        <div class="intro-ver">${esc(versionLine(BUILD))}</div>
      </div></div>
      ${this.host.renderer ? '' : `<div class="nogl panel">${t('ui.webglFail')}</div>`}
    </div>`;
    const q = (s2: string) => $(this.root, s2);
    this.el = {
      ui: q('.ltw-ui'), day: q('.r-day'), season: q('.r-season'), clock: q('.r-clock'), tod: q('.r-tod'), sky: q('.r-sky'), skyIco: q('.r-sky-ico'),
      orbit: q('.dial-orbit'), dialSky: q('.dial-sky'), favorBar: q('.favor-bar i'), favorN: q('.favor-n'), favor: q('.favor'),
      feed: q('.feed'), feedChips: q('.feed-chips'), feedList: q('.feed-list'), insp: q('.insp'), inspBody: q('.insp-body'),
      petitions: q('.petitions'), gazette: q('.gazette'), away: q('.awaycard'), toasts: q('.toasts'), tip: q('.tip'), almanac: q('.almanac'), almBody: q('.alm-body'),
      menu: q('.overlay.menu'), intro: q('.overlay.intro'), banner: q('.banner'), speeds: q('.speeds'), toggles: q('.toggles'),
      dock: q('.fleet-dock'), top: q('.topbar'), pickbar: q('.pickbar'), slots: q('.slots'), guide: q('.guide'),
    };
    this.last = {};
    this.lastFeedId = -1;
    // the ✕ of the side panel floats over its text: once the panel is scrolled the words run under it, so it stands
    // back (styles.css: .insp.scrolled) until the pointer or the keyboard comes to it
    this.el.inspBody.addEventListener('scroll', () => this.el.insp.classList.toggle('scrolled', this.el.inspBody.scrollTop > 12), { passive: true });
    // how tall the stack of petitions stands just now: the ledger and the cards above it end where it begins, and a
    // notice said beside an open panel is lifted over it (styles.css: --pet-h)
    this.petSize?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      const pets = this.el.petitions, ui = this.el.ui;
      this.petSize = new ResizeObserver(() => ui.style.setProperty('--pet-h', `${pets.offsetHeight}px`));
      this.petSize.observe(pets);
      // (and what lies over the sea is measured again when any of it changes its size: this.seaRoom)
      this.edgeSize?.disconnect();
      this.edgeSize = new ResizeObserver(() => this.edgesSoon());
      for (const k of ['toggles', 'dock', 'feed', 'petitions', 'gazette', 'away'] as const) this.edgeSize.observe(this.el[k]);
    }
  }

  // --- events ----------------------------------------------------------------
  private bind() {
    const root = this.root;
    root.addEventListener('pointerdown', () => { this.pointerDown = true; this.dialByKey = false; });
    window.addEventListener('pointerup', () => (this.pointerDown = false));
    window.addEventListener('resize', () => this.edgesSoon(), { passive: true });
    window.addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      if (this.hoverSel) this.placeTip();
    });
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset?.slotName != null) { this.host.saves.rename(+el.dataset.slotName, el.value); return; }
      if (el.dataset?.ownDial) {
        // a dial of one of the player's ships: the ship takes the new value at once, the panel is rebuilt on release
        if (this.issue({ do: 'dial', ship: el.dataset.ship ?? '', dial: el.dataset.ownDial as OwnDial, value: +el.value / 100 }).ok) {
          const out = el.parentElement?.querySelector('output');
          if (out) out.textContent = String(Math.round(+el.value));
        }
        return;
      }
      const which = el.dataset?.vol;
      if (!which) return;
      const v = Math.min(1, Math.max(0, +el.value / 100));
      if (which === 'music') this.host.settings.musicVol = v;
      else this.host.settings.sfxVol = v;
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = String(Math.round(v * 100));
      this.sound.setVolumes(this.host.settings.musicVol, this.host.settings.sfxVol);
      this.host.saveSettings();
    });
    root.addEventListener('mouseover', (e) => {
      const a = (e.target as HTMLElement).closest?.('[data-sel]') as HTMLElement | null;
      if (a) this.host.renderer?.setHover(parseSel(a.dataset.sel));
    });
    root.addEventListener('mouseout', (e) => {
      const a = (e.target as HTMLElement).closest?.('[data-sel]') as HTMLElement | null;
      if (a) this.host.renderer?.setHover(null);
    });
    this.root.addEventListener('mouseenter', (e) => { if ((e.target as HTMLElement).classList?.contains('gazette')) this.gazetteHover = true; }, true);
    this.root.addEventListener('mouseleave', (e) => { if ((e.target as HTMLElement).classList?.contains('gazette')) this.gazetteHover = false; }, true);
    root.addEventListener('change', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset?.import != null && el.files?.[0]) void this.importFile(el.files[0]).then(() => (el.value = ''));
      // a dial let go: show what the strategy now amounts to (also while the sea is paused).
      // Let go with the mouse, it gives the keyboard back to the game.
      if (el.dataset?.ownDial) {
        if (!this.dialByKey) el.blur();
        this.afterOwn();
      }
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
    // any sign of the player: they are here (and if they have been away, they are told what they missed)
    const here = () => this.present();
    // (who clicks elsewhere or takes to the keys with the card open has read it, or does not mean to — noted before
    //  the touch is counted, so that the touch which brings the card up is not taken for one that puts it by)
    //  (nor is a click in the first moments: the player who clicks the window to come back to it has not read anything yet)
    const read = () => !!this.awayCard && performance.now() - this.awayShownAt > AWAY_READ_MS;
    //  (nor a click in the panel a line of the card has just led to: the player is seeing to the card's list, and the
    //  card stays for the next line — a click anywhere else is going on to something else, as before)
    window.addEventListener('pointerdown', (e) => {
      const at = e.target as HTMLElement | null;
      if (read() && !at?.closest?.('.awaycard') && !(this.awayWorking && at?.closest?.('.insp'))) this.awayMovedOn = true;
    }, { passive: true });
    window.addEventListener('keydown', () => { if (read()) this.awayMovedOn = true; }, { passive: true });
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'focus'] as const) window.addEventListener(ev, here, { passive: true });
    // (a pointer that merely crosses the window on its way elsewhere is nobody come back: the window must have the keyboard)
    window.addEventListener('pointermove', () => { if (document.hasFocus()) here(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) here(); });
    const touch = () => (this.inputAt = performance.now());
    window.addEventListener('wheel', touch, { passive: true });
    window.addEventListener('keydown', (e) => { if ('wasdqeWASDQE'.includes(e.key) || e.key.startsWith('Arrow')) touch(); });
  }

  private onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const field = e.target as HTMLElement | null;
    // a dial keeps the keys that turn it; every other key still reaches the game (pause, speed, close the panel)
    const dialKey = (field as HTMLInputElement | null)?.type === 'range';
    if (dialKey) this.dialByKey = true;
    const turns = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Tab'].includes(e.key);
    // Reached with the Tab key, a control of the player's ship answers to the keyboard like any button:
    // Space or Enter presses it (and does not pause the sea), Tab moves on (and does not open the Almanac)
    if (field?.closest?.(STRATEGY_CONTROLS) && [' ', 'Enter', 'Tab'].includes(e.key)) return;
    if (field && (field.tagName === 'INPUT' || field.tagName === 'TEXTAREA') && !(dialKey && !turns)) {
      // typing a name must not pause the sea or change its speed
      if (field.hasAttribute('data-own-name')) {
        if (e.key === 'Enter') { e.preventDefault(); this.own('rename-ok', field); }
        else if (e.key === 'Escape') { e.preventDefault(); this.own('rename-no', field); }
      } else if (field.hasAttribute('data-own-captain')) {
        if (e.key === 'Enter') { e.preventDefault(); this.own('captain-ok', field); }
        else if (e.key === 'Escape') { e.preventDefault(); this.own('captain-no', field); }
      } else if (field.hasAttribute('data-own-fleet')) {
        if (e.key === 'Enter') { e.preventDefault(); this.own('found-ok', field); }
        else if (e.key === 'Escape') { e.preventDefault(); this.own('found-no', field); }
      }
      return;
    }
    if (this.introOpen) {
      if (this.menuOpen) { if (e.key === 'Escape') this.toggleMenu(); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.begin(); }
      return;
    }
    // the menu is a sheet over the game: while it is open the keys are its own (Tab walks its buttons, Esc shuts it).
    // They used to reach the game behind it — Tab opened the almanac under the dimmed sheet, Space paused the sea.
    if (this.menuOpen) {
      // (the ☰ button keeps the keyboard after the click that opened the sheet: Space or Enter would press it again and
      //  shut the menu — a key that lands outside the sheet does nothing while it is open. Found in play, 2026-12-27.)
      if ((e.key === ' ' || e.key === 'Enter') && !this.el.menu.contains(document.activeElement)) { e.preventDefault(); return; }
      if (e.key === 'Escape') this.toggleMenu();
      // (Tab goes round the sheet's own controls and never out to the buttons of the game under it)
      else if (e.key === 'Tab') {
        const stops = [...this.el.menu.querySelectorAll<HTMLElement>('button, input, select, a[href]')].filter((x) => !(x as HTMLButtonElement).disabled && x.offsetParent !== null);
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const to = menuTabStop(stops.length, at, e.shiftKey);
        if (to !== null) { e.preventDefault(); stops[to]?.focus(); }
      }
      return;
    }
    const k = e.key;
    // (a fold of the card that has the keyboard opens and shuts at Space, as a fold does: it is not the pause)
    if (k === ' ' && (e.target as HTMLElement | null)?.closest?.('summary')) return;
    if (k === ' ') { e.preventDefault(); this.togglePause(); }
    else if (k >= '1' && k <= '4') this.setSpeed(+k - 1);
    else if (k === 'Tab') { e.preventDefault(); this.toggleAlmanac(); }
    else if (k === 'Escape') {
      if (this.fleetUi.picking) this.setPicking(null);
      else if (this.menuOpen) this.toggleMenu();
      // (the almanac lies over the card that meets a returning player: what is on top shuts first)
      else if (this.almOpen) this.toggleAlmanac();
      // (a card folded beside a side panel says "close the side panel to see the rest": Esc then shuts the panel —
      //  the card's news was not in view, and putting the card by would count it as read)
      // (while days are sailed at once: a side panel that is open shuts first; only then does Esc break them off)
      else if (this.catching) { if (this.sel) this.select(null); else this.endCatchUp(true); }
      // (and beside an unfolded card too: the panel was opened from the card and after it — one who presses Esc to get
      //  back to the story must not lose the story. Found in play, 2026-12-27.)
      else if (this.awayCard && this.sel) this.select(null);
      else if (this.awayCard) this.closeAway(true);
      else if (this.sel) this.select(null);
      // (the dawn ledger is a card as well, and its cross says "(Esc)" like the others)
      else if (this.el.gazette.classList.contains('open')) { this.timers.gazette = 0; this.el.gazette.classList.remove('open'); }
    } else if (k === 'f' || k === 'F') this.toggleFollow();
    else if (k === 'l' || k === 'L') this.toggleSetting('lanes');
    else if (k === 'p' || k === 'P') this.toggleSetting('danger');
    else if (k === 'm' || k === 'M') this.toggleSetting('mine');
  }

  private onClick(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const hit = (attr: string) => target.closest?.(`[${attr}]`) as HTMLElement | null;
    let n: HTMLElement | null;
    if (target.closest?.('button')) this.sound.click();
    // (a click made with the keyboard: remember it, so that a switch keeps the focus when the panel is rebuilt)
    this.ruleByKey = e.detail === 0 && !!target.closest?.(STRATEGY_CONTROLS);
    // (pressed with the mouse, such a control lets go of the focus, so that Space pauses the sea again)
    if (e.detail > 0) (target.closest?.(STRATEGY_CONTROLS) as HTMLElement | null)?.blur();
    if ((n = hit('data-deed'))) { this.deed(n.dataset.deed as DeedId, n.dataset.target!); return; }
    if ((n = hit('data-pet'))) { this.petition(+n.dataset.pet!, n.dataset.choice!); return; }
    if ((n = hit('data-notify'))) { this.setNotify(n.dataset.notify as 'gazette' | 'petCards' | 'away', n.dataset.on === '1'); return; }
    if ((n = hit('data-filter'))) { this.setFilter(n.closest('[data-scope]')?.getAttribute('data-scope') === 'alm' ? this.almFilter : this.feedFilter, n.dataset.filter!); return; }
    if ((n = hit('data-tab'))) { this.almTab = n.dataset.tab as AlmTab; this.el.almBody.scrollTop = 0; this.renderAlmanac(true); return; }
    if ((n = hit('data-speed'))) { this.setSpeed(+n.dataset.speed!); return; }
    if ((n = hit('data-lang'))) { this.setLanguage(n.dataset.lang as Lang); return; }
    if ((n = hit('data-quality'))) { this.host.settings.quality = n.dataset.quality as Settings['quality']; this.host.renderer?.setQuality(this.host.settings.quality); this.host.saveSettings(); this.rebuild(); return; }
    if ((n = hit('data-listen-season')) || (n = hit('data-listen-sky'))) {
      const cur = this.sound.getPreview() ?? { season: seasonOf(this.w.t), sky: 'clear' as Sky };
      const next = { season: n.dataset.listenSeason != null ? +n.dataset.listenSeason : cur.season, sky: (n.dataset.listenSky as Sky | undefined) ?? cur.sky };
      this.sound.start();
      this.sound.setPreview(next);
      this.listenOpen = true;
      this.rebuild();
      return;
    }
    if ((n = hit('data-slot-act'))) { void this.slotAct(n.dataset.slotAct!, +n.dataset.slot!); return; }
    if ((n = hit('data-nudge'))) { this.nudge(n); return; }
    if ((n = hit('data-own'))) { if (!(n as HTMLButtonElement).disabled) this.own(n.dataset.own!, n); return; }
    if ((n = hit('data-sel'))) { this.select(parseSel(n.dataset.sel), true); return; }
    if ((n = hit('data-act'))) { this.act(n.dataset.act!); return; }
    if ((n = hit('data-ev'))) { this.focusEvent(+n.dataset.ev!); return; }
    if (target.classList.contains('overlay') && target.classList.contains('menu')) this.toggleMenu();
  }

  private act(a: string) {
    switch (a) {
      case 'pause': this.togglePause(); break;
      case 'almanac': this.toggleAlmanac(); break;
      case 'menu': this.toggleMenu(); break;
      case 'insp-close': this.select(null); break;
      case 'follow': this.toggleFollow(); break;
      case 'locate': if (this.sel) this.focus(this.sel); break;
      case 'feed-toggle': this.host.settings.feedOpen = !this.host.settings.feedOpen; this.el.feed.classList.toggle('shut', !this.host.settings.feedOpen); this.host.saveSettings(); break;
      case 'tgl-lanes': this.toggleSetting('lanes'); break;
      case 'tgl-danger': this.toggleSetting('danger'); break;
      case 'tgl-labels': this.toggleSetting('labels'); break;
      case 'tgl-cinema': this.toggleSetting('cinema'); break;
      case 'tgl-mine': this.toggleSetting('mine'); break;
      case 'gazette-close': this.timers.gazette = 0; this.el.gazette.classList.remove('open'); break;
      case 'gazette-off': this.setNotify('gazette', false); this.toast(t('gazette.off.done'), ''); break;
      case 'away-close': this.closeAway(true); break;
      case 'catch-go': this.beginCatchUp(); break;
      case 'catch-stop': this.endCatchUp(true); break;
      case 'news': this.showNews(); break;
      case 'news-jump': this.el.away.querySelector('.nw-h')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); break;
      case 'away-off': this.setNotify('away', false); this.toast(t('away.off.done'), ''); break;
      case 'away-fleet': this.closeAway(true); this.select({ kind: 'faction', id: OWN_FACTION }, true); break;
      case 'pets-unfold': this.unfoldPets(); break;
      case 'pets-peek': this.petsPeek = !this.petsPeek; this.renderPetitions(); break;
      case 'banner': if (this.bannerEv) this.focusEvent(this.bannerEv.id); break;
      case 'saves': if (!this.menuOpen) this.toggleMenu(); this.el.slots.scrollIntoView({ block: 'center' }); break;
      case 'export': this.exportFile(); break;
      case 'import': (this.el.menu.querySelector('[data-import]') as HTMLInputElement | null)?.click(); break;
      case 'quit': void this.quit(); break;
      case 'begin': this.begin(); break;
      case 'guide-skip': this.host.settings.guideOff = true; this.host.saveSettings(); this.renderGuide(); break;
      case 'guide-again': this.host.settings.guide = 0; this.host.settings.guideOff = false; this.host.saveSettings(); if (this.menuOpen) this.toggleMenu(); this.renderGuide(); break;
      case 'listen-auto': this.sound.setPreview(null); this.listenOpen = true; this.rebuild(); break;
      case 'sound-on': case 'sound-off': this.host.settings.sound = a === 'sound-on'; this.sound.setEnabled(this.host.settings.sound); this.host.saveSettings(); this.rebuild(); break;
    }
  }

  // --- actions ---------------------------------------------------------------
  private begin() {
    this.sound.start();
    this.introOpen = false;
    this.paused = false;
    this.host.settings.seenIntro = true;
    this.host.saveSettings();
    this.el.intro.classList.remove('open');
    this.el.ui.classList.remove('intro-on');
    this.renderSpeeds();
    this.renderGuide();
    // (the player is here now: what they are told on coming back is reckoned from this moment)
    this.seen = markNow(this.w);
    this.seenAt = this.markAt = performance.now();
    this.unseen = false;
    this.welcome();
  }
  /**
   * A stored world is taken up again: the player is met with where things stand — the sea does not run while the
   * game is closed, so there are no days gone by to tell of — and with what is new in the game since they last
   * looked. (Not in a world just begun, and not with the summaries switched off: the menu keeps the list of what
   * is new either way.)
   */
  private welcome() {
    const s = this.host.settings;
    const card = cardOnContinue(this.w, { stored: this.host.loadedDay != null, summaries: s.away, newsSeen: s.newsSeen, savedAt: this.host.savedAt, now: Date.now(), canCatchUp: !!this.host.catchUp });
    if (card) this.openCard(card);
  }
  /**
   * "Let the sea run": the days the game was shut are sailed now, at once (src/catchup.ts). The card gives way to a
   * line that counts the days; when they are done (or broken off) "while you were away" tells of them.
   */
  private beginCatchUp() {
    const c = this.awayCard;
    const days = c?.kind === 'welcome' ? c.owed ?? 0 : 0;
    if (!c || days <= 0 || !this.host.catchUp || this.catching) return;
    this.catching = { from: markNow(this.w), news: c.news, moreNews: c.moreNews, shown: -1 };
    this.el.gazette.classList.remove('open');
    this.host.catchUp.start(days);
    this.renderCatching();
  }
  /** the days are sailed, or the player broke them off (`byHand`): tell of them, and keep them */
  private endCatchUp(byHand = false) {
    const c = this.catching;
    if (!c) return;
    if (byHand) this.host.catchUp?.stop();
    this.catching = null;
    const back = markNow(this.w);
    this.lastDay = Math.floor(this.w.t / 24);
    // (the player was here all the while: they are not met a second time for the same days)
    this.seen = back;
    this.seenAt = this.markAt = performance.now();
    this.unseen = false;
    for (const s of ownShips(this.w)) this.fleetSeen[s.id] = awaiting(s) ? 'wait' : 'ok';
    // (broken off before one morning came: there are no days to tell of — "day 28 → day 28 · 1 day" would be a slip)
    if (Math.floor(back.t / 24) > Math.floor(c.from.t / 24)) this.openCard({ from: c.from, back, news: c.news, moreNews: c.moreNews });
    else { this.awayCard = null; this.renderAway(); }
    this.bannerQueue.length = 0;
    void this.host.saves.save();
  }
  private renderCatching() {
    const st = this.host.catchUp?.state();
    const c = this.catching;
    if (!c) return;
    if (!st) { this.endCatchUp(); return; }
    // (the day under the title is the clock's own day: counted on with the days done it stood one behind the ribbon
    //  from every midnight until the next day was done)
    const day = dayOf(this.w.t) + 1;
    const head = this.el.away.querySelector<HTMLElement>('.wb-run-day');
    if (head) { const d = t('back.sub', { n: day }); if (head.textContent !== d) head.textContent = d; }
    if (st.done === c.shown) return;
    c.shown = st.done;
    // (written once and then only counted on: a button made anew each day would slip from under the finger pressing it)
    const txt = this.el.away.querySelector<HTMLElement>('.wb-run-txt');
    if (!txt) {
      this.el.away.innerHTML = catchingHtml(st.done, st.asked, day);
      this.el.away.scrollTop = 0;
    } else {
      const now = catchingParts(st.done, st.asked, day);
      txt.textContent = now.text;
      const bar = this.el.away.querySelector<HTMLElement>('.wb-bar > i');
      if (bar) bar.style.width = now.pct + '%';
      const sub = this.el.away.querySelector<HTMLElement>('.wb-run-day');
      if (sub) sub.textContent = now.day;
    }
    this.el.away.classList.add('open');
  }
  /** from the menu: everything that is new, on the card (asked for, and all of it there: it has been seen) */
  private showNews() {
    if (this.introOpen || this.catching) return;
    if (this.menuOpen) this.toggleMenu();
    const mark = markNow(this.w);
    this.openCard({ from: mark, back: mark, kind: 'news' });
    this.sawNews(NEWS_LATEST);
  }
  private sawNews(seen: number | undefined) {
    if (seen === this.host.settings.newsSeen) return;
    this.host.settings.newsSeen = seen;
    this.host.saveSettings();
  }
  /** has "continue" (or "begin") been pressed? Until then the world stands as it was loaded. */
  get begun(): boolean {
    return !this.introOpen;
  }
  private openCard(card: Card) {
    this.awayCard = card;
    this.awayMovedOn = false;
    this.awayWorking = false;
    this.awayShownAt = performance.now();
    this.renderAway();
  }
  togglePause() {
    // (the days being sailed at once heed neither the pause nor the speed: neither is changed behind the player's back)
    if (this.catching) return;
    this.paused = !this.paused;
    this.renderSpeeds();
  }
  setSpeed(i: number) {
    if (this.catching) return;
    this.slowedFrom = null; // (a speed the player chose is theirs: nothing puts an older one back)
    this.leftAlone = false;
    this.speedIdx = Math.max(0, Math.min(SPEEDS.length - 1, i));
    this.paused = false;
    this.renderSpeeds();
  }
  private toggleAlmanac() {
    this.almOpen = !this.almOpen;
    if (!this.almOpen) this.last.almShown = '';
    this.el.almanac.classList.toggle('open', this.almOpen);
    if (this.almOpen) { this.renderAlmanac(true); this.mark('almanac'); }
    this.renderGuide();
  }
  private toggleMenu() {
    this.menuOpen = !this.menuOpen;
    this.el.menu.classList.toggle('open', this.menuOpen);
    this.renderGuide();
    if (this.menuOpen) this.renderSlots();
  }

  // --- save slots --------------------------------------------------------------------
  private renderSlots() {
    const saves = this.host.saves;
    const active = saves.active();
    const list = saves.list();
    const when = (ms: number) => new Date(ms).toLocaleString(getLang() === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    this.el.slots.innerHTML = list.map((m, i) => {
      const cur = i === active;
      // the slot in play always shows the world as it is now
      const day = cur ? Math.floor(this.w.t / 24) : m?.day ?? 0;
      const seed = cur ? this.w.seed : m?.seed ?? 0;
      const mine = cur ? this.w.ships.filter((s) => s.alive && s.own).length : m?.mine ?? 0;
      const has = cur || !!m;
      const info = has ? `${t('ui.day', { n: day + 1 })} · ${t('save.seedOf', { seed })}${mine ? ' · ' + t('save.mine', { n: mine }) : ''}${m ? ' · ' + t('save.at', { when: when(m.savedAt) }) : ''}` : t('save.empty');
      const name = m?.name || '';
      return `<li class="slot ${cur ? 'cur' : ''} ${has ? '' : 'empty'}"><span class="slot-n">${i + 1}</span><div class="slot-main">${has ? `<input type="text" class="slot-name" maxlength="24" data-slot-name="${i}" value="${esc(name)}" placeholder="${esc(t('save.name', { n: i + 1 }))}" aria-label="${esc(t('save.name', { n: i + 1 }))}">` : `<b>${t('save.name', { n: i + 1 })}</b>`}<small>${cur ? `<em>${t('save.playing')}</em> · ` : ''}${info}</small></div><div class="slot-btns">${cur ? `<button class="btn" data-slot-act="save" data-slot="${i}">${t('ui.save')}</button>` : m ? `<button class="btn primary" data-slot-act="load" data-slot="${i}">${t('save.load')}</button>` : ''}<button class="btn" data-slot-act="new" data-slot="${i}">${t('ui.newWorld')}</button>${!cur && m ? `<button class="btn ghost danger" data-slot-act="delete" data-slot="${i}" title="${esc(t('save.delete'))}">${ICON.close}</button>` : ''}</div></li>`;
    }).join('');
  }
  private busy = false;
  private async slotAct(act: string, slot: number) {
    if (this.busy) return;
    const saves = this.host.saves;
    const m = saves.list()[slot];
    const cur = slot === saves.active();
    try {
      this.busy = true;
      if (act === 'save') {
        const ok = await saves.save();
        this.toast(t(ok ? 'ui.saved' : 'save.failed'), ok ? 'good' : 'bad');
        this.renderSlots();
      } else if (act === 'load') {
        this.toast(t('save.switching'), '');
        await saves.load(slot);
      } else if (act === 'new') {
        if ((cur || m) && !window.confirm(t(cur ? 'ui.newWorld.confirm' : 'save.overwrite.confirm', { n: slot + 1 }))) return;
        const field = this.el.menu.querySelector('[data-seed]') as HTMLInputElement | null;
        this.toast(t('save.switching'), '');
        await saves.fresh(slot, parseSeed(field?.value ?? ''));
      } else if (act === 'delete') {
        if (!window.confirm(t('save.delete.confirm', { n: slot + 1 }))) return;
        await saves.remove(slot);
        this.renderSlots();
      }
    } finally {
      this.busy = false;
    }
  }
  private exportFile() {
    const blob = new Blob([this.host.saves.exportText()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `idle-trade-wind-day${Math.floor(this.w.t / 24) + 1}-seed${this.w.seed}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    this.toast(t('save.exported'), 'good');
  }
  private async importFile(file: File) {
    let res: number | 'bad' | 'full' | 'newer' = 'bad';
    try {
      if (file.size < 40 * 1024 * 1024) res = await this.host.saves.importText(await file.text(), file.name.replace(/\.json$/i, '').slice(0, 24));
    } catch {
      res = 'bad';
    }
    if (res === 'bad') this.toast(t('save.import.bad'), 'bad');
    else if (res === 'full') this.toast(t('save.import.full'), 'bad');
    else if (res === 'newer') this.toast(t('save.import.newer'), 'bad');
    else this.toast(t('save.import.ok', { n: res + 1 }), 'good');
    this.renderSlots();
  }
  private async quit() {
    if (this.busy) return;
    this.busy = true;
    this.toast(t('save.quitting'), 'good');
    try {
      const closed = await this.host.saves.quit();
      if (!closed) this.toast(t('save.quit.browser'), 'good');
    } finally {
      this.busy = false;
    }
    this.renderSlots();
  }
  private toggleSetting(k: 'lanes' | 'danger' | 'labels' | 'cinema' | 'mine') {
    const s = this.host.settings;
    s[k] = !s[k];
    if (k === 'cinema') {
      this.timers.cinema = 0;
      if (!s.cinema) this.setFollow(null);
    }
    this.applyOverlays();
    this.host.saveSettings();
  }
  /** switch one kind of notice on or off (the menu's "Notices", or "stop showing this" on the Dawn Ledger itself) */
  private setNotify(k: 'gazette' | 'petCards' | 'away', on: boolean) {
    this.host.settings[k] = on;
    this.host.saveSettings();
    this.el.menu.querySelectorAll<HTMLElement>(`[data-notify="${k}"]`).forEach((b) => b.classList.toggle('on', (b.dataset.on === '1') === on));
    if (k === 'gazette' && !on) { this.timers.gazette = 0; this.el.gazette.classList.remove('open'); }
    if (k === 'petCards') { this.petsPeek = false; this.renderPetitions(); }
    if (k === 'away' && !on) this.closeAway();
  }
  private applyOverlays() {
    const s = this.host.settings;
    this.host.renderer?.setOverlays({ lanes: s.lanes, danger: s.danger, labels: s.labels, weather: true, mine: s.mine });
    const btns = this.el.toggles.querySelectorAll('.tgl');
    (['lanes', 'danger', 'labels', 'cinema', 'mine'] as const).forEach((k, i) => btns[i]?.classList.toggle('on', s[k]));
  }
  private setLanguage(lang: Lang) {
    this.host.settings.lang = lang;
    setLang(lang);
    this.host.renderer?.setLang(lang);
    this.host.saveSettings();
    this.rebuild();
  }
  private rebuild() {
    this.build();
    this.el.menu.classList.toggle('open', this.menuOpen);
    if (this.menuOpen) this.renderSlots();
    this.el.almanac.classList.toggle('open', this.almOpen);
    this.el.ui.classList.toggle('has-insp', !!this.sel);
    this.el.insp.classList.toggle('open', !!this.sel);
    this.applyOverlays();
    this.refreshAll();
    this.renderAway();
  }
  private setFilter(f: ChronFilter, v: string) {
    if (v === 'all') f.tags.clear();
    else if (v === 'notable') f.notable = !f.notable;
    else if (v === 'grand') f.grand = !f.grand;
    else if (f.tags.has(v)) f.tags.delete(v);
    else f.tags.add(v);
    if (f === this.feedFilter) { this.lastFeedId = -1; this.renderFeed(); }
    else this.renderAlmanac(true);
  }

  select(sel: Selection, focus = false) {
    if (sel && sel.kind === 'ship') {
      const id = sel.id;
      if (!this.w.ships.some((s) => s.id === id) && !this.w.graveyard.some((g) => g.id === id)) sel = null;
    }
    if (!sameSel(sel, this.sel)) {
      // a different panel: nothing half-typed or half-picked carries over
      this.fleetUi.renaming = this.fleetUi.naming = this.fleetUi.faces = null;
      this.fleetUi.founding = this.fleetUi.flags = false;
      this.fleetUi.destOrder = null; // (the list of harbours is put in the captain's order afresh)
      // the shipyard folds away when the panel leaves the harbours (it stays open from one harbour to the next: looking round the yards)
      if (!sel || sel.kind !== 'port') this.fleetUi.yard = false;
      if (this.fleetUi.picking && !(sel && sel.kind === 'ship' && sel.id === this.fleetUi.picking)) this.setPicking(null);
    }
    this.sel = sel;
    this.host.renderer?.setSelection(sel);
    // (the side panel covers the right of the window while something is chosen: a ship out of view that way is
    //  pointed to from the panel's edge, not from under it)
    //  (told of below, once the window knows of the panel: the cards and the petitions step aside for it)
    if (this.following && (!sel || sel.kind !== 'ship' || sel.id !== this.following)) this.setFollow(null);
    this.el.ui.classList.toggle('has-insp', !!sel);
    this.sendEdges();
    this.el.insp.classList.toggle('open', !!sel);
    if (sel) {
      this.el.inspBody.scrollTop = 0;
      this.renderInspector(true);
      if (focus) this.focus(sel);
      if (sel.kind === 'ship' && !this.introOpen) this.mark('ship');
    }
  }
  /** a click on the 3D world */
  pick(sel: Selection) {
    if (this.introOpen) return;
    // choosing the next harbour for one of the player's ships
    const picking = this.fleetUi.picking;
    if (picking) {
      if (sel && sel.kind === 'port') {
        this.sendShip(picking, sel.id);
        this.setPicking(null);
        return;
      }
      // a click on one of the player's other ships just changes who is being sent
      if (sel && sel.kind === 'ship' && this.w.ships.some((s) => s.id === sel.id && s.alive && s.own)) { this.select(sel); this.setPicking(sel.id); return; }
      if (!sel || sel.kind !== 'water') this.setPicking(null);
      return;
    }
    if (this.host.settings.cinema && sel) this.toggleSetting('cinema');
    this.select(sel);
  }
  hover(sel: Selection) {
    if (sameSel(sel, this.hoverSel)) return;
    this.hoverSel = sel;
    if (!sel || this.introOpen) { this.el.tip.classList.remove('open'); return; }
    this.el.tip.innerHTML = this.tipHtml(sel);
    this.el.tip.classList.add('open');
    this.placeTip();
  }
  private placeTip() {
    const tip = this.el.tip;
    const x = Math.min(window.innerWidth - tip.offsetWidth - 12, this.mouse.x + 18);
    const y = Math.min(window.innerHeight - tip.offsetHeight - 12, this.mouse.y + 18);
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  private tipHtml(sel: NonNullable<Selection>): string {
    const w = this.w;
    if (sel.kind === 'ship') {
      const s = w.ships.find((x) => x.id === sel.id);
      if (!s) return '';
      const d = s.own ? liveDecision(w, s) : s.decision;
      return `<b>${esc(L(s.name))}</b><small>${t('kind.' + s.kind)} · ${esc(L(s.captain.name))}</small>${wantedChip(s) ? `<p class="tip-flags">${wantedChip(s)}</p>` : ''}<p>${tx(d?.key ?? 'goal.none', d?.params ?? {})}</p>`;
    }
    if (sel.kind === 'port') {
      const p = PORT[sel.id];
      if (!p) return '';
      const needs = p.hidden ? null : portNeeds(w.ports[sel.id]);
      let send = '';
      const ps = this.fleetUi.picking ? w.ships.find((x) => x.id === this.fleetUi.picking && x.alive) : undefined;
      if (ps) {
        const can = canOrderSail(w, ps.id, sel.id);
        const o = can.ok ? tradeOutlook(w, ps).find((x) => x.port === sel.id) : undefined;
        send = `<p class="tip-send">${can.ok ? t('own.tip.send', { ship: L(ps.name) }) + (o ? ` · ${o.days.toFixed(1)}${t('ui.daysShort')}` + (o.profit != null && o.qty > 0 && this.fleetUi.load ? ` · ${o.profit >= 0 ? '+' : ''}${fmt(Math.round(o.profit))}` : '') : '') : t(can.why ?? 'own.badPort')}</p>`;
      }
      return `<b>${esc(L(p.name))}</b><small>${portKind(w, sel.id)} · ${esc(L(p.epithet))}</small>${send}${needs ? `<p class="tip-flags">${portStatusChips(w, sel.id)}</p>` + (needs.scarce.length ? `<p>${t('alm.col.needs')}: ${needs.scarce.slice(0, 3).map((g) => esc(L(GOOD[g].name))).join(', ')}</p>` : '') : ''}`;
    }
    if (sel.kind === 'water') {
      const wd = WATER[sel.id];
      if (!wd) return '';
      return `<b>${esc(L(wd.name))}</b><small>${t('water.danger')}: ${t('water.danger.' + dangerLevel(w.waters[sel.id].danger))}</small>`;
    }
    return '';
  }

  private focus(sel: NonNullable<Selection>) {
    if (sel.kind === 'faction') return;
    if (sel.kind === 'ship' && !this.w.ships.some((s) => s.id === sel.id && s.alive)) return;
    this.host.renderer?.focusOn(sel);
  }
  private toggleFollow() {
    if (!this.sel || this.sel.kind !== 'ship') return;
    this.setFollow(this.following === this.sel.id ? null : this.sel.id);
    this.renderInspector(true);
  }
  private setFollow(id: string | null) {
    this.following = id;
    this.host.renderer?.follow(id);
  }

  private focusEvent(id: number) {
    const e = findEvent(this.w, id);
    if (!e) return;
    const ship = e.ships?.map((sid) => this.w.ships.find((s) => s.id === sid && s.alive)).find(Boolean);
    if (ship && !e.pos) this.select({ kind: 'ship', id: ship.id }, true);
    else if (ship) this.select({ kind: 'ship', id: ship.id });
    else if (e.portId) this.select({ kind: 'port', id: e.portId }, !e.pos);
    else if (e.waterId) this.select({ kind: 'water', id: e.waterId }, !e.pos);
    else if (e.factions?.[0]) this.select({ kind: 'faction', id: e.factions[0] });
    else if (e.ships?.[0]) this.select({ kind: 'ship', id: e.ships[0] });
    // (the place last: the choice has opened the side panel, and the flight is aimed at the sea beside it)
    if (e.pos) this.host.renderer?.focusOn(e.pos);
  }

  /**
   * Everything the player does to the world leaves the screen through here, as a plain command (src/sim/command.ts).
   * Today the world is in this window and the command is carried out at once; when a server keeps the world, this
   * is the one place that changes.
   */
  private issue(cmd: Command): Outcome {
    this.leftAlone = false; // (the player is here, and doing things)
    this.answered = true;
    return issue(this.w, cmd);
  }

  private deed(deed: DeedId, target: string) {
    const can = canDeed(this.w, deed, target);
    if (!can.ok) { this.toast(t(can.why ?? 'deed.badTarget'), 'bad'); return; }
    if (this.issue({ do: 'deed', deed, target }).ok) {
      this.toast(`${t('deed.' + deed)} — ${t('deed.done')}`, 'good');
      this.el.favor.classList.remove('pulse');
      void this.el.favor.offsetWidth;
      this.el.favor.classList.add('pulse');
      this.mark('deed');
      this.refreshAll();
    }
  }
  // --- the player's own fleet ------------------------------------------------------
  private setPicking(id: string | null) {
    this.fleetUi.picking = id;
    const s = id ? this.w.ships.find((x) => x.id === id) : undefined;
    this.el.pickbar.innerHTML = s ? `<div class="pick-card">${ICON.target}<span>${t('own.pick.bar', { ship: esc(L(s.name)) })}</span><button class="link" data-own="pick-cancel">${t('ui.cancel')} (Esc)</button></div>` : '';
    this.el.pickbar.classList.toggle('open', !!s);
    this.el.ui.classList.toggle('picking', !!s);
    document.body.classList.toggle('ltw-picking', !!s);
    this.renderInspector(true);
    this.renderGuide();
  }
  private sendShip(shipId: string, portId: string) {
    const can = canOrderSail(this.w, shipId, portId);
    if (!can.ok) { this.toast(t(can.why ?? 'own.badPort'), 'bad'); return; }
    if (this.issue({ do: 'sail', ship: shipId, port: portId, load: this.fleetUi.load }).ok) {
      const s = this.w.ships.find((x) => x.id === shipId)!;
      this.toast(t('own.sent', { ship: L(s.name), port: L(PORT[portId].name) }), 'good');
      this.sound.chime('player', 2);
    }
    this.afterOwn();
  }
  private afterOwn() {
    this.renderDock();
    this.renderInspector(true);
    this.renderAlmanac(true);
  }
  /** the flag over the fleet, or the fleet's name, has changed: names in the feed and on the map are drawn again */
  private flagChanged() {
    this.lastFeedId = -1;
    this.host.renderer?.setLang(getLang());
  }
  /**
   * A press on one of the lines of "worth a look now" (nextup.ts): go to where the thing is done, with it in view —
   * a ship's panel (the boxes of Favour and the orders are at its top), a harbour's with its yard opened or its
   * patronage in view, or the page of the player's ships (with the founding of a fleet begun, when the line is
   * about that). The card that meets a returning player stays up: there may be more lines on it to see to.
   */
  private nudge(n: HTMLElement) {
    const { ship, port, yard, nudge: kind } = n.dataset;
    // (seeing to a line of the card in the panel it led to is not "going on to something else": see bind())
    if (n.closest('.awaycard')) this.awayWorking = true;
    if (ship && this.w.ships.some((s) => s.id === ship && s.alive)) {
      // (a ship in debt: what there is to do about it is her strategy, and its switches lie further down her panel — unfolded)
      if (kind === 'debt') this.fleetUi.tune = true;
      this.select({ kind: 'ship', id: ship }, true);
      if (kind === 'debt') this.showIn('.rules');
      return;
    }
    if (port && this.w.ports[port]) {
      if (yard) this.fleetUi.yard = true; // (set before the panel changes: a yard stays open from harbour to harbour)
      this.select({ kind: 'port', id: port }, true);
      this.showIn(yard ? '[data-own="yard"]' : '.patron');
      return;
    }
    this.select({ kind: 'faction', id: OWN_FACTION }, true);
    if (kind === 'found' && foundingOpen(this.w)) {
      this.fleetUi.founding = true;
      this.fleetUi.flags = false;
      this.renderInspector(true);
      this.showIn('.ensign');
      (this.el.inspBody.querySelector('[data-own-fleet]') as HTMLInputElement | null)?.select();
    }
  }
  /** scroll the open panel so that this part of it is in view, a little below its top */
  private showIn(selector: string) {
    const at = this.el.inspBody.querySelector<HTMLElement>(selector);
    if (at) this.el.inspBody.scrollTop += at.getBoundingClientRect().top - this.el.inspBody.getBoundingClientRect().top - 44;
  }
  /** scroll the harbour panel so that the shipyard's button and its hulls are in view */
  private showYard() {
    this.showIn('[data-own="yard"]');
  }
  private renderDock() {
    this.set('dock', this.el.dock, fleetDockHtml(this.w, this.sel?.kind === 'ship' ? this.sel.id : null));
  }
  /** a click on one of the fleet's own controls */
  private own(action: string, n: HTMLElement) {
    const w = this.w;
    const ui = this.fleetUi;
    const shipId = n.dataset.ship ?? (this.sel?.kind === 'ship' ? this.sel.id : '');
    const portId = n.dataset.port ?? '';
    switch (action) {
      case 'guide': {
        // show where a ship can be launched: the harbour panel has the button
        const cur = this.sel?.kind === 'port' && canLaunch(w, this.sel.id, 'favor').why !== 'own.badPort' ? this.sel.id : 'auremar';
        ui.yard = true; // the shipyard is what the player came for
        this.select({ kind: 'port', id: cur }, true);
        this.renderInspector(true);
        this.showYard();
        this.toast(t(hasFlag(w) ? 'own.launch.guide' : 'flag.yard.first'), '');
        return;
      }
      case 'launch': {
        const pay = (n.dataset.pay as Pay) ?? 'favor';
        const design = (n.dataset.design as DesignId) ?? 'trader';
        const can = canLaunch(w, portId, pay, design);
        if (!can.ok) { this.toast(t(can.why ?? 'own.badPort'), 'bad'); return; }
        const made = this.issue({ do: 'launch', port: portId, pay, design, strategy: 'steady' });
        const s = made.ok ? w.ships.find((x) => x.id === made.ship) : undefined;
        if (s) {
          ui.yard = false;
          this.toast(t('own.launched.toast', { ship: L(s.name) }), 'good');
          this.sound.chime('player', 3);
          if (!this.host.settings.mine) this.toggleSetting('mine');
          this.mark('mine');
          this.select({ kind: 'ship', id: s.id });
          // the first thing asked of a new ship: who is its captain? (Esc or "keep it" leaves the name it came with)
          ui.naming = s.id;
          this.afterOwn();
          (this.el.inspBody.querySelector('[data-own-captain]') as HTMLInputElement | null)?.select();
          return;
        }
        break;
      }
      case 'yard': {
        ui.yard = !ui.yard;
        this.afterOwn();
        // the hulls open below the button: bring them into the panel's view
        if (ui.yard) this.showYard();
        return;
      }
      case 'strategy': this.issue({ do: 'strategy', ship: shipId, strategy: n.dataset.strat as OwnPreset }); break;
      case 'rule': this.issue({ do: 'rule', ship: shipId, rule: n.dataset.rule as keyof OwnRules, on: n.dataset.v === '1' }); break;
      case 'tune': ui.tune = !ui.tune; break;
      case 'logbook': ui.log = !ui.log; break;
      case 'journal': ui.journal = !ui.journal; break;
      case 'edges': ui.edges = !ui.edges; break;
      case 'like': {
        const from = w.ships.find((x) => x.id === n.dataset.from);
        const to = w.ships.find((x) => x.id === shipId);
        if (from && to && this.issue({ do: 'like', ship: to.id, from: from.id }).ok) this.toast(t('own.like.toast', { ship: L(to.name), from: L(from.name) }), 'good');
        break;
      }
      case 'like-all': {
        const s = w.ships.find((x) => x.id === shipId);
        const odd = strategyOdd(w, shipId);
        // (asked first: the dials and switches set on those ships are written over)
        if (!s || !odd.length || !window.confirm(t(odd.length === 1 ? 'own.like.all.confirm.one' : 'own.like.all.confirm', { ship: L(s.name), strat: t('own.strat.' + s.own!.strategy), n: odd.length, names: odd.map((o) => L(o.name)).join(', ') }))) return;
        const done = odd.filter((o) => this.issue({ do: 'like', ship: o.id, from: shipId }).ok).length;
        if (done) this.toast(t('own.like.all.toast', { ship: L(s.name), n: done }), 'good');
        break;
      }
      case 'auto': this.issue({ do: 'auto', ship: shipId, on: n.dataset.v === '1' }); break;
      case 'sail': this.sendShip(shipId, portId); return;
      case 'hold': if (this.issue({ do: 'hold', ship: shipId }).ok) this.toast(t('own.held'), 'good'); break;
      case 'cancel': this.issue({ do: 'cancel', ship: shipId }); break;
      case 'dest': ui.destOpen = !ui.destOpen; ui.destOrder = null; break;
      case 'load': ui.load = n.dataset.v === '1'; break;
      case 'pick': this.setPicking(ui.picking === shipId ? null : shipId); return;
      case 'pick-cancel': this.setPicking(null); return;
      case 'rename': ui.renaming = shipId; this.renderInspector(true); (this.el.inspBody.querySelector('[data-own-name]') as HTMLInputElement | null)?.select(); return;
      case 'rename-ok': {
        const field = this.el.inspBody.querySelector('[data-own-name]') as HTMLInputElement | null;
        const id = ui.renaming;
        ui.renaming = null;
        if (id && field && this.issue({ do: 'nameShip', ship: id, name: field.value }).ok) { this.lastFeedId = -1; this.host.renderer?.setLang(getLang()); }
        break;
      }
      case 'rename-no': ui.renaming = null; break;
      case 'captain': ui.naming = shipId; ui.faces = null; this.renderInspector(true); (this.el.inspBody.querySelector('[data-own-captain]') as HTMLInputElement | null)?.select(); return;
      case 'captain-ok': {
        const field = this.el.inspBody.querySelector('[data-own-captain]') as HTMLInputElement | null;
        const id = ui.naming;
        ui.naming = null;
        // (Enter on the name that was offered changes nothing: no command, and no "renamed the captain" in what I did)
        const was = id ? this.w.ships.find((x) => x.id === id)?.captain.name : undefined;
        const same = was !== undefined && field?.value.trim() === L(was);
        if (id && field && !same && this.issue({ do: 'nameCaptain', ship: id, name: field.value }).ok) this.lastFeedId = -1;
        break;
      }
      case 'captain-no': ui.naming = null; break;
      case 'faces': {
        ui.faces = ui.faces === shipId ? null : shipId;
        ui.naming = null;
        // open on the page that holds the face in use
        const s = w.ships.find((x) => x.id === shipId);
        const now = s ? s.captain.face ?? s.captain.portraitSeed : -1;
        ui.facePage = s ? Math.max(0, Array.from({ length: FACE_PAGES }, (_, pg) => pg).findIndex((pg) => faceChoices(s, pg).includes(now))) : 0;
        break;
      }
      case 'faces-more': ui.facePage = (ui.facePage + 1) % FACE_PAGES; break;
      case 'faces-close': ui.faces = null; break;
      case 'face': this.issue({ do: 'face', ship: shipId, face: +n.dataset.face! }); break;
      case 'retire': {
        const s = w.ships.find((x) => x.id === shipId);
        // (asked with the price in plain sight: the hull's price does not come back, and the next ship is dearer still)
        if (!s || !s.own || !window.confirm(retireAsk(w, s))) return;
        if (this.issue({ do: 'retire', ship: shipId }).ok) { this.toast(t('own.retired.toast', { ship: L(s.name) }), ''); this.select(null); }
        break;
      }
      case 'pledge': this.issue({ do: 'pledge', port: portId, on: n.dataset.v === '1' }); break;
      case 'flags': {
        ui.flags = !ui.flags;
        this.afterOwn();
        // the houses open below the button: bring them into the panel's view
        if (ui.flags) {
          const body = this.el.inspBody;
          const list = body.querySelector<HTMLElement>('.ensign .flags');
          if (list) body.scrollTop += list.getBoundingClientRect().top - body.getBoundingClientRect().top - 90;
        }
        return;
      }
      case 'flag-join': {
        const house = n.dataset.house ?? '';
        const can = canJoin(w, house);
        if (!can.ok) { this.toast(t(can.why ?? 'flag.badHouse', { n: FLAG.foundShips }), 'bad'); return; }
        // (the first flag is chosen freely; after that a change holds for a while, so it is asked twice)
        const first = !hasFlag(w);
        if (!first && !window.confirm(t('flag.join.confirm', { house: factionName(house), days: FLAG.changeDays }))) return;
        if (this.issue({ do: 'join', house }).ok) {
          ui.flags = false;
          this.toast(t('flag.joined.toast', { house: factionName(house) }), 'good');
          this.sound.chime('player', 2);
          this.flagChanged();
        }
        break;
      }
      case 'found': {
        // (a fleet already under its own colours is only given another name)
        ui.founding = true;
        ui.flags = false;
        this.renderInspector(true);
        (this.el.inspBody.querySelector('[data-own-fleet]') as HTMLInputElement | null)?.select();
        return;
      }
      case 'found-ok': {
        const field = this.el.inspBody.querySelector('[data-own-fleet]') as HTMLInputElement | null;
        ui.founding = false;
        const name = field?.value ?? '';
        if (w.player.flag.founded && !flagHouse(w)) { if (this.issue({ do: 'nameFleet', name }).ok) this.flagChanged(); break; }
        const can = canFound(w);
        if (!can.ok) { this.toast(t(can.why ?? 'flag.fewShips', { n: FLAG.foundShips }), 'bad'); break; }
        if (this.issue({ do: 'found', name }).ok) {
          this.toast(t('flag.founded.toast', { name: factionName(OWN_FACTION) }), 'good');
          this.sound.chime('player', 3);
          this.flagChanged();
        }
        break;
      }
      case 'found-no': ui.founding = false; break;
      case 'sponsor': {
        const can = canSponsor(w, portId);
        if (!can.ok) { this.toast(t(can.why ?? 'own.badPort'), 'bad'); return; }
        const before = patronStep(w.ports[portId], OWN_FACTION);
        const helps = reliefOpen(w.ports[portId]);
        if (this.issue({ do: 'sponsor', port: portId }).ok) {
          // a gift that lifts the fleet a step is greeted more warmly than one that only keeps its place
          const step = patronStep(w.ports[portId], OWN_FACTION);
          const port = L(PORT[portId].name);
          // (a gift to a burnt town is greeted for what it does there: calamity.ts)
          this.toast(helps ? t('own.relief.toast', { port }) : step > before ? t('own.patron.toast', { port, step: t('patron.step.' + step) }) : t('own.sponsored.toast', { port }), 'good');
        }
        break;
      }
    }
    this.afterOwn();
  }

  private petition(id: number, choice: string) {
    const res = this.issue({ do: 'petition', id, choice }).petition;
    if (res === 'noFavor') this.toast(t('deed.noFavor'), 'bad');
    else if (res === 'gone') this.toast(t('pet.tooLate'), 'bad');
    else if (res === 'done') { this.toast(t('deed.done'), 'good'); if (choice !== 'decline') this.mark('deed'); }
    this.refreshAll();
  }

  // --- the first-voyage guide --------------------------------------------------------
  /** the player has just done one of the guide's steps */
  private mark(step: GuideStep) {
    const s = this.host.settings;
    const bit = 1 << GUIDE_STEPS.indexOf(step);
    if (s.guideOff || s.guide & bit) return;
    s.guide |= bit;
    this.host.saveSettings();
    if (s.guide === GUIDE_ALL) this.sound.chime('player', 2);
    this.renderGuide();
  }
  private renderGuide() {
    const s = this.host.settings;
    const el = this.el.guide;
    const show = !s.guideOff && !this.introOpen && !this.almOpen && !this.menuOpen && !this.fleetUi.picking;
    el.classList.toggle('open', show);
    this.el.ui.classList.toggle('has-guide', show);
    if (!show) return;
    const all = s.guide === GUIDE_ALL;
    const next = GUIDE_STEPS.find((_, i) => !(s.guide & (1 << i)));
    const rows = GUIDE_STEPS.map((k, i) => {
      const done = !!(s.guide & (1 << i));
      return `<li class="${done ? 'done' : k === next ? 'now' : ''}"><i>${done ? '✓' : i + 1}</i><span>${t('guide.' + k)}</span></li>`;
    }).join('');
    this.set('guide', el, `
      <header><span class="guide-ico">${ICON.wind}</span><b>${t('guide.title')}</b><button class="guide-x" data-act="guide-skip" title="${esc(t(all ? 'ui.close' : 'guide.skip'))}">${all ? t('ui.close') : t('guide.skip')}</button></header>
      <ol>${rows}</ol>
      <p class="guide-hint">${t(all ? 'guide.done' : 'guide.' + next + '.hint')}</p>`);
  }

  /** `hold`: milliseconds the notice stays (longer for news the player should not miss) */
  toast(msg: string, tone = '', hold = 2600) {
    const d = document.createElement('div');
    d.className = `toast ${tone}`;
    d.textContent = msg;
    this.el.toasts.appendChild(d);
    setTimeout(() => d.classList.add('out'), hold);
    setTimeout(() => d.remove(), hold + 600);
  }

  // --- rendering ---------------------------------------------------------------
  private set(key: string, el: HTMLElement, html: string): boolean {
    if (this.last[key] === html) return false;
    this.last[key] = html;
    el.innerHTML = html;
    return true;
  }
  private txt(key: string, el: HTMLElement, s: string) {
    if (this.last[key] === s) return;
    this.last[key] = s;
    el.textContent = s;
  }

  private renderSpeeds() {
    const btns = this.el.speeds.querySelectorAll('.spd');
    btns[0].innerHTML = this.paused ? ICON.play : ICON.pause;
    btns[0].classList.toggle('on', this.paused);
    for (let i = 0; i < SPEEDS.length; i++) btns[i + 1].classList.toggle('on', !this.paused && i === this.speedIdx);
    this.el.ui.classList.toggle('is-paused', this.paused && !this.introOpen);
  }

  private renderRibbon() {
    const w = this.w;
    // (the day as the clock beside it reads the hour: i18n.ts, dayOf)
    const day = dayOf(w.t + (this.host.ahead?.() ?? 0));
    const h = hourOf(w.t);
    this.txt('day', this.el.day, t('ui.day', { n: day + 1 }));
    this.txt('season', this.el.season, `${t('season.' + seasonOf(w.t))} · ${t('ui.year', { n: Math.floor(day / 96) + 1 })}`);
    this.txt('clock', this.el.clock, clock(w.t + (this.host.ahead?.() ?? 0)));
    const tod = h < 5 ? 'night' : h < 7.5 ? 'dawn' : h < 11 ? 'morning' : h < 14 ? 'noon' : h < 18 ? 'afternoon' : h < 20.5 ? 'dusk' : 'night';
    this.txt('tod', this.el.tod, t('time.' + tod));
    this.el.orbit.style.transform = `rotate(${(((h - 13) / 24) * 360).toFixed(1)}deg)`;
    const dl = daylight(w.t);
    this.el.dialSky.style.opacity = (0.15 + dl * 0.85).toFixed(2);
    let sky = 'clear';
    let worst = 0;
    for (const c of w.cells) {
      const rank = c.kind === 'storm' ? 3 : c.kind === 'fog' ? 2 : 1;
      if (c.intensity > 0.3 && rank > worst) { worst = rank; sky = c.kind; }
    }
    if (!worst && w.overcast > 0.55) sky = 'cloudy';
    if (this.last.sky !== sky) {
      this.last.sky = sky;
      this.el.sky.textContent = t('sky.' + sky);
      this.el.skyIco.innerHTML = sky === 'storm' ? ICON.storm : sky === 'fog' ? ICON.fog : sky === 'rain' ? ICON.rain : sky === 'cloudy' ? ICON.cloud : dl > 0.3 ? ICON.sun : ICON.moon;
      this.el.skyIco.className = 'r-sky-ico sky-' + sky;
    }
    const f = w.player.favor;
    this.txt('favorN', this.el.favorN, String(Math.floor(f)));
    this.el.favorBar.style.width = `${(f / w.player.favorMax) * 100}%`;
  }

  private renderFeed() {
    const w = this.w;
    // compare the newest event id, not the array length: the chronicle is capped,
    // so after a few hundred days its length never changes again
    const newest = w.chronicle.length ? w.chronicle[w.chronicle.length - 1].id : 0;
    if (this.lastFeedId === newest && this.last.feedLang === getLang()) return;
    const prevMax = this.lastFeedId < 0 ? Infinity : this.lastEvId;
    this.lastFeedId = newest;
    this.last.feedLang = getLang();
    this.set('feedChips', this.el.feedChips, filterChips(this.feedFilter, 'feed'));
    const rows: string[] = [];
    // (what of the sea's news concerns the player's own ships says so: ties.ts)
    const near = tieCtx(w);
    for (let i = w.chronicle.length - 1; i >= 0 && rows.length < 36; i--) {
      const e = w.chronicle[i];
      if (!passes(e, this.feedFilter)) continue;
      const row = headlineRow(e, dayOf(e.t) !== dayOf(w.t), tieOf(w, e, near));
      const cls = (e.id > prevMax ? ' fresh' : '') + (e.factions?.includes(OWN_FACTION) ? ' mine' : '');
      rows.push(cls ? row.replace('class="log-row', 'class="log-row' + cls) : row);
    }
    if (this.pointerDown) { this.lastFeedId = -1; return; }
    this.set('feed', this.el.feedList, rows.length ? `<ul class="log">${rows.join('')}</ul>` : `<p class="muted pad">${t('ui.noEvents')}</p>`);
    // banners for the great events
    for (let i = w.chronicle.length - 1; i >= 0; i--) {
      const e = w.chronicle[i];
      if (e.id <= this.lastEvId) break;
      // the great events, and anything of note that happens to the player's own ships
      // (days sailed at once are neither cried nor rung: the card tells of them when they are done)
      if (this.catching) continue;
      if (e.weight >= 3 || (e.weight >= 2 && e.tag !== 'player' && e.factions?.includes(OWN_FACTION) && e.type !== 'ev.tradeBig')) this.bannerQueue.unshift(e);
      // with the cards switched off a petition arrives silently: the lantern is notice enough
      const quiet = e.type === 'ev.petition' && !this.host.settings.petCards;
      if (e.weight >= 2 && !quiet && !this.introOpen && SPEEDS[this.speedIdx] < 24) this.sound.chime(e.tag as Parameters<Sound['chime']>[0], e.weight);
    }
    if (w.chronicle.length) this.lastEvId = w.chronicle[w.chronicle.length - 1].id;
    if (this.bannerQueue.length > 3) this.bannerQueue.splice(0, this.bannerQueue.length - 3);
  }

  /**
   * The banner stands clear of whatever takes the middle of the window just now — the side panel, the dawn ledger,
   * a card (anchor.ts: bannerPlace). Reckoned from what is open, not from where things are on the screen this
   * instant: panels slide into place, and the banner would follow them about.
   */
  private placeBanner() {
    const win = window.innerWidth;
    const card = Math.max(this.el.gazette.classList.contains('open') ? 1 : 0, this.el.away.classList.contains('open') ? 2 : 0);
    const stamp = `${win}|${this.sel ? 1 : 0}|${card}`;
    if (this.last.bannerPlace === stamp) return;
    this.last.bannerPlace = stamp;
    const wide = card === 2 ? this.el.away.offsetWidth : card === 1 ? this.el.gazette.offsetWidth : 0;
    const at = bannerPlace(win, this.el.dock.getBoundingClientRect().right, !!this.sel, wide, INSP_WIDE);
    this.el.banner.style.left = at ? `${at.centre.toFixed(0)}px` : '';
    this.el.banner.style.maxWidth = at ? `${at.max.toFixed(0)}px` : '';
  }

  private renderBanner(dt: number) {
    if (this.bannerEv) this.placeBanner();
    this.timers.banner -= dt;
    if (this.timers.banner > 0) return;
    const next = this.bannerQueue.shift();
    if (!next) {
      if (this.bannerEv) { this.bannerEv = null; this.el.banner.classList.remove('open'); }
      return;
    }
    this.bannerEv = next;
    this.el.banner.innerHTML = `<button class="banner-card tag-${next.tag}" data-act="banner"><span class="b-ico">${ICON[next.tag === 'piracy' ? 'skull' : next.tag === 'weather' ? 'storm' : next.tag === 'faction' ? 'faction' : 'spark']}</span><span class="b-txt">${eventHtml(next).replace(/<a /g, '<span ').replace(/<\/a>/g, '</span>').replace(/data-sel="[^"]*"/g, '')}${tieHtml(tieOf(this.w, next))}</span></button>`;
    this.placeBanner();
    this.el.banner.classList.remove('open');
    void this.el.banner.offsetWidth;
    this.el.banner.classList.add('open');
    this.timers.banner = 6.5;
  }

  /** returns true when it did real work this frame */
  private renderInspector(force = false): boolean {
    if (!this.sel) return false;
    if (!force && this.pointerDown) return false;
    // A name being typed: the panel is left alone while the cursor is in the field (rebuilding it would
    // break a half-composed Hangul syllable), and whenever it is rebuilt the typed text is carried over.
    const NAME_FIELD = '[data-own-name], [data-own-captain], [data-own-fleet]';
    const field = this.el.inspBody.querySelector<HTMLInputElement>(NAME_FIELD);
    const typing = !!field && document.activeElement === field;
    if (!force && typing) return false;
    // A dial being turned with the keyboard keeps the focus when the panel is rebuilt, and so does a switch
    // flipped with the keyboard. One moved with the mouse lets go, so the keys go back to the game.
    const active = document.activeElement as HTMLElement | null;
    const inPanel = !!active && this.el.inspBody.contains(active);
    const dial = inPanel && this.dialByKey ? active!.dataset?.ownDial : undefined;
    let button: string | undefined;
    if (inPanel && active!.matches(STRATEGY_CONTROLS) && (this.ruleByKey || active!.matches(':focus-visible'))) {
      const d = active!.dataset;
      button = d.rule ? `[data-rule="${d.rule}"]` : d.strat ? `[data-own="strategy"][data-strat="${d.strat}"]` : d.deed ? `.boon[data-deed="${d.deed}"]` : d.own === 'journal' ? '[data-own="journal"]' : d.own === 'edges' ? '[data-own="edges"]' : '[data-own="tune"]';
    }
    this.ruleByKey = false;
    const kept = field ? { attr: ['data-own-name', 'data-own-captain', 'data-own-fleet'].find((a) => field.hasAttribute(a))!, value: field.value, typing, a: field.selectionStart, b: field.selectionEnd } : null;
    // nothing moves while the world is paused: no need to rebuild the same panel
    const stamp = `${this.w.t}|${this.sel.kind}:${this.sel.id}|${this.following}|${getLang()}|${this.w.player.favor}`;
    if (!force && this.last.inspStamp === stamp) return false;
    this.last.inspStamp = stamp;
    const body = this.el.inspBody;
    const top = body.scrollTop;
    const html = inspectorHtml(this.w, this.sel, this.following === this.sel.id, this.fleetUi);
    if (!html) { this.select(null); return true; }
    // a reader who has scrolled down keeps the block they are reading, whatever grows or shrinks above it (anchor.ts)
    const hold = top > 0 && this.last.insp !== html ? holdAt(this.blocksOf(body), top) : null;
    if (this.set('insp', body, html)) {
      body.scrollTop = scrollFor(hold ? this.blocksOf(body) : [], hold, top);
      const again = kept ? body.querySelector<HTMLInputElement>(`[${kept.attr}]`) : null;
      if (kept && again) {
        again.value = kept.value;
        if (kept.typing) { again.focus(); again.setSelectionRange(kept.a, kept.b); }
      }
      if (dial) body.querySelector<HTMLInputElement>(`[data-own-dial="${dial}"]`)?.focus({ preventScroll: true });
      if (button) body.querySelector<HTMLElement>(button)?.focus({ preventScroll: true });
    }
    return true;
  }

  /** the blocks of a panel as they stand within its scrolled content, each named by its heading (anchor.ts) */
  private blocksOf(body: HTMLElement): Block[] {
    const base = body.getBoundingClientRect().top - body.scrollTop;
    return [...body.querySelectorAll<HTMLElement>('section.blk')].map((el) => {
      const r = el.getBoundingClientRect();
      return { key: el.querySelector('h4')?.textContent ?? '', top: r.top - base, bottom: r.bottom - base };
    });
  }

  private renderAlmanac(force = false) {
    if (!this.almOpen) return;
    if (!force && this.pointerDown) return;
    const stamp = `${this.w.t}|${this.almTab}|${this.sel ? this.sel.kind + ':' + this.sel.id : ''}|${getLang()}`;
    if (!force && this.last.almStamp === stamp) return;
    this.last.almStamp = stamp;
    const body = this.el.almBody;
    const top = body.scrollTop;
    this.el.almanac.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.tab === this.almTab));
    // the page slides in only when it is opened or the tab changes, not on every refresh
    const enter = this.last.almShown !== this.almTab;
    this.last.almShown = this.almTab;
    if (this.set('alm', body, `<div class="alm-tab alm-${this.almTab}${enter ? ' enter' : ''}">${almanacHtml(this.w, this.almTab, this.sel, this.almFilter)}</div>`)) body.scrollTop = top;
  }

  private renderPetitions() {
    // (petitions that come while days are sailed at once go by unanswered, as the card says — and the cards that were
    //  up when the days began are put out of sight: one stood there six days on with "fades in 1h" and a live button)
    this.el.petitions.classList.toggle('hushed', !!this.catching);
    if (this.catching) return;
    // a card must not vanish or shift under a finger that is already pressing
    if (this.pointerDown) return;
    if (!this.w.petitions.length) this.petsPeek = false;
    syncPetitions(this.el.petitions, this.w, this.host.settings.petCards ? 'cards' : this.petsPeek ? 'both' : 'chip');
    this.foldPets();
  }

  /**
   * In a short window a card (the dawn ledger, "welcome back", "while you were away") and the petitions under it do
   * not both fit: the card was squeezed until its own buttons were below the scroll. While such a card is up and
   * cramped, the petitions are folded into one small bar (anchor.ts: foldPetitions) — they wait as they always did,
   * and their hours run as they always did; the player unfolds them with the bar, and they come back by themselves
   * when the card is closed. (Folded with a class on the stack itself: --pet-h follows.)
   */
  private foldPets() {
    const pets = this.el.petitions;
    const up = this.cardUp();
    // (unfolded under one card is not unfolded under the next: the ledger at dawn, the card after the days sailed at once)
    if (this.petsUnfoldedUnder && this.petsUnfoldedUnder !== up?.id) this.petsUnfoldedUnder = null;
    if (this.catching || this.pointerDown) return;
    const card = up?.el ?? null;
    const unfolded = !!this.petsUnfoldedUnder;
    // (with the cards switched off the stack is already one small lantern — and under it, the cards the player asked to see)
    const cards = this.host.settings.petCards ? pets.querySelectorAll('.petition').length : 0;
    const folded = pets.classList.contains('folded');
    const wants = !!card && cards > 0 && !unfolded && window.innerHeight <= PETS_FOLD_UNDER;
    // (the card is measured only while it matters: a card is up over open petitions in a short window)
    const fold = foldPetitions({ winH: window.innerHeight, card: !!card, cards, unfolded, folded, cramped: wants && !folded && card!.scrollHeight > card!.clientHeight + 2 });
    if (fold !== folded) {
      pets.classList.toggle('folded', fold);
      // (come back by themselves, their buttons stand where the bar was: held back for a moment — this.settlePets)
      if (!fold) { this.petsSettleAt = performance.now(); pets.classList.add('settling'); }
    }
    if (!fold) return;
    let bar = pets.querySelector<HTMLButtonElement>('.pet-fold');
    if (!bar) {
      bar = document.createElement('button');
      bar.type = 'button';
      bar.className = 'pet-fold panel';
      bar.dataset.act = 'pets-unfold';
      bar.innerHTML = `${ICON.lantern}<b></b><small></small>`;
      pets.prepend(bar);
    }
    const soonest = this.w.petitions.reduce<Petition | null>((a, p) => (!a || p.expiresT < a.expiresT ? p : a), null);
    const label = t('pet.fold', { n: this.w.petitions.length }), left = soonest ? petitionExpiry(this.w, soonest) : '';
    const b = bar.querySelector('b')!, small = bar.querySelector('small')!;
    if (b.textContent !== label) { b.textContent = label; bar.title = t('pet.fold.tip'); }
    if (small.textContent !== left) small.textContent = left;
  }
  /** the card that stands over the petitions just now, and what tells it from the next one */
  private cardUp(): { el: HTMLElement; id: object } | null {
    if (this.el.away.classList.contains('open')) return { el: this.el.away, id: this.awayCard ?? this.el.away };
    if (this.el.gazette.classList.contains('open')) return { el: this.el.gazette, id: this.ledgerUp };
    return null;
  }
  private unfoldPets() {
    const pets = this.el.petitions;
    const held = document.activeElement === pets.querySelector('.pet-fold');
    this.petsUnfoldedUnder = this.cardUp()?.id ?? null;
    // (the buttons that take the bar's place are held back for a moment here too: the second press of a double
    //  click on the bar would land on "bless the ship")
    pets.classList.remove('folded');
    pets.classList.add('settling');
    this.petsSettleAt = performance.now();
    // (the bar is gone from under the keyboard: the first thing that can be answered takes its place)
    if (held) pets.querySelector<HTMLElement>('.petition button:not(:disabled), .pet-chip')?.focus({ preventScroll: true });
  }
  /** each frame: the buttons of petitions that came back by themselves take the pointer again after a moment */
  private settlePets() {
    if (this.petsSettleAt == null || petsSettling(performance.now(), this.petsSettleAt)) return;
    this.petsSettleAt = null;
    this.el.petitions.classList.remove('settling');
  }

  /**
   * What of the window lies under the interface just now (render/pings.ts: EdgeRoom) — the side panel wholly, and
   * the pieces that stand in the sea: the buttons and the list of ships on the left, the chronicle, an open card,
   * the petitions. Measured where they will stand, not where they are sliding from: the things on the right are
   * placed by whether the panel is open.
   */
  private seaRoom(): EdgeRoom {
    const right = this.sel ? INSP_WIDE : 0;
    if (this.introOpen) return { right };
    const ui = this.el.ui, e = this.el;
    const win = ui.clientWidth;
    const blocks: Box[] = [];
    const add = (el: HTMLElement, fromRight?: number) => {
      const wide = el.offsetWidth, tall = el.offsetHeight;
      if (!wide || !tall) return;
      let x = 0, y = 0;
      for (let n: HTMLElement | null = el; n && n !== ui; n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
      if (fromRight != null) x = win - fromRight - wide;
      blocks.push({ x0: x, y0: y, x1: x + wide, y1: y + tall });
    };
    add(e.toggles);
    add(e.dock);
    add(e.feed);
    const beside = this.sel ? BESIDE_PANEL : 14;
    if (!e.petitions.classList.contains('hushed')) add(e.petitions, beside);
    if (e.gazette.classList.contains('open')) add(e.gazette, beside);
    if (e.away.classList.contains('open')) add(e.away, beside);
    return { right, top: e.top.offsetTop + e.top.offsetHeight, blocks };
  }
  private sendEdges() {
    this.host.renderer?.setEdgeRoom(this.seaRoom());
    // (and once more when what was sliding has come to rest: the chronicle folding, a card growing)
    this.edgeDue.soon = -1;
    this.edgeDue.late = 0.7;
  }
  private edgesSoon() {
    if (this.edgeDue.soon < 0) this.edgeDue.soon = 0.05;
  }
  /** each frame: has anything that lies over the sea been opened or shut? (what is open is asked, nothing is measured) */
  private watchEdges(dt: number) {
    const e = this.el;
    const open = (el: HTMLElement) => (el.classList.contains('open') ? 1 : 0);
    const stamp = `${open(e.gazette)}${open(e.away)}|${e.feed.classList.contains('shut') ? 1 : 0}|${e.petitions.className}|${this.introOpen ? 1 : 0}`;
    if (this.last.edges !== stamp || this.lastCardUp !== (this.cardUp()?.id ?? null)) {
      this.lastCardUp = this.cardUp()?.id ?? null;
      this.last.edges = stamp;
      this.foldPets();
      this.edgesSoon();
    }
    this.settlePets();
    const d = this.edgeDue;
    if (d.soon >= 0 && (d.soon -= dt) < 0) this.sendEdges();
    else if (d.late >= 0 && (d.late -= dt) < 0) this.host.renderer?.setEdgeRoom(this.seaRoom());
  }

  private renderBadges() {
    const r = this.host.renderer;
    if (!r) return;
    const w = this.w;
    const out: Record<string, { text: string; tone?: 'good' | 'warn' | 'bad' | 'info' }> = {};
    for (const p of openPorts(w)) {
      const st = w.ports[p.id];
      const inc = w.incidents.filter((i) => i.portId === p.id);
      const short = inc.find((i) => i.kind === 'shortage');
      const blight = inc.find((i) => i.kind === 'blight');
      // (an order tells more than the shortage it comes of — what is wanted, and that it pays — and comes before a feast)
      const order = orderAt(w, p.id);
      if (inc.some((i) => i.kind === 'unrest')) out[p.id] = { text: t('port.status.unrest'), tone: 'bad' };
      // (a town lately burnt: the first weeks, while it is the talk of the sea — calamity.ts)
      else if (stillBuilding(w, st)) out[p.id] = { text: t('port.status.fire'), tone: 'bad' };
      else if (order && order.why !== 'feast') out[p.id] = { text: t('port.status.order', { good: L(GOOD[order.good].name) }), tone: 'info' };
      else if (short) out[p.id] = { text: t('port.status.shortage', { good: L(GOOD[short.good!].name) }), tone: 'bad' };
      // (the order for a feast's table comes of no shortage: a town short of something says that first)
      else if (order) out[p.id] = { text: t('port.status.feastOrder', { good: L(GOOD[order.good].name) }), tone: 'good' };
      else if (st.festivalUntil > w.t) out[p.id] = { text: t('port.status.festival'), tone: 'good' };
      // (a festival cried and not yet begun, whose table asks for nothing — or has all it asked for)
      else if (feastIn(w, st) !== null) out[p.id] = { text: feastWhen(feastIn(w, st)!), tone: 'good' };
      else if (blight) out[p.id] = { text: t('port.status.blight', { good: L(GOOD[blight.good!].name) }), tone: 'warn' };
    }
    const key = JSON.stringify(out);
    if (this.last.badges !== key) { this.last.badges = key; r.setPortBadges(out); }
  }

  private dawn() {
    // (mornings nobody was at the window for are not cried one by one: the card tells of them when they are done)
    if (this.catching) return;
    // (the card that tells a returning player of the days they missed is not pushed aside by one more morning —
    //  until they have gone on to something else: then it has been read, and the mornings come again)
    if (this.awayCard && this.awayMovedOn) this.closeAway();
    if (!this.host.settings.gazette || this.awayCard) return;
    const html = gazetteHtml(this.w);
    if (!html) return;
    this.el.gazette.innerHTML = html;
    this.el.gazette.classList.add('open');
    this.ledgerUp = {};
    this.timers.gazette = SPEEDS[this.speedIdx] >= 24 ? 7 : 14;
  }

  /**
   * The player has shown a sign of life. If they have been away long enough for the sea to have moved on, they are
   * met with what their ships did meanwhile; either way, this is now the moment they were last seen.
   */
  private present() {
    const now = performance.now();
    const idle = (now - this.seenAt) / 1000;
    const unseen = this.unseen;
    this.seenAt = now;
    this.unseen = false;
    // (the pointer says "here" many times a second: the mark need not be taken afresh more often than once a second)
    if (this.seen && now - this.markAt <= 1000) return;
    // (while the days the game was shut are sailed the player is at the window: they are told when the days are done)
    if (this.catching) return;
    const w = this.w;
    const back = markNow(w);
    if (this.seen && !this.introOpen && this.host.settings.away && wasAway(w, this.seen, back, idle, unseen)) {
      // (a card that is still open was never put away: the player who went off again without closing it is told
      //  of everything since they first left, not only of the last stretch)
      //  (and what a card that met them on taking the world up again listed as new is still theirs to read)
      this.awayCard = takeOver(this.awayCard, this.seen, back);
      this.awayMovedOn = false;
      this.awayWorking = false;
      this.awayShownAt = now;
      this.renderAway();
    }
    this.seen = back;
    this.markAt = now;
  }
  private renderAway() {
    if (this.catching) return;
    if (!this.awayCard) { this.el.away.classList.remove('open'); return; }
    this.timers.gazette = 0;
    this.el.gazette.classList.remove('open');
    const c = this.awayCard;
    this.el.away.innerHTML = c.kind === 'news' ? newsCardHtml()
      : c.kind === 'welcome' ? welcomeHtml(this.w, c)
      : awayHtml(this.w, c.from, c.back, c.news?.length ? { items: c.news, more: c.moreNews ?? 0 } : null);
    this.el.away.scrollTop = 0;
    this.last.awayNext = awayNextHtml(this.w); // (what the card was just written with)
    this.last.wbNow = welcomeNowHtml(this.w);
    this.last.wbHull = welcomeHullHtml(this.w);
    this.el.away.classList.add('open');
  }
  /** the card's lines of "worth a look now" are of the present: kept true while the card is up (a thing seen to goes from the list) */
  private renderAwayNext() {
    if (!this.awayCard || this.catching) return;
    const el = this.el.away.querySelector<HTMLElement>('.away-next');
    if (el) this.set('awayNext', el, awayNextHtml(this.w));
    // (so are the purse, where each ship is and how near the next one is, on the card that met a returning player)
    if (this.awayCard.kind !== 'welcome') return;
    const now = this.el.away.querySelector<HTMLElement>('.wb-now');
    if (now) this.set('wbNow', now, welcomeNowHtml(this.w));
    const hull = this.el.away.querySelector<HTMLElement>('.wb-hull');
    if (hull) this.set('wbHull', hull, welcomeHullHtml(this.w));
  }
  /** `byHand`: the player put the card by (its cross, Esc, a button at its foot) — only then does what it listed as
   *  new count as seen (welcome.ts) */
  private closeAway(byHand = false) {
    if (this.catching) return;
    this.sawNews(seenAfter(this.awayCard, byHand, this.host.settings.newsSeen));
    this.awayCard = null;
    this.awayMovedOn = false;
    this.awayWorking = false;
    this.el.away.classList.remove('open');
  }

  /** let the camera wander to wherever something is happening */
  private cinema(dt: number) {
    // (the wandering camera must not take the panel away from a name that is being typed)
    if (!this.host.settings.cinema || this.introOpen || this.almOpen || this.fleetUi.naming || this.fleetUi.renaming) return;
    // (nor from a strategy that is being set)
    if (this.pointerDown || (document.activeElement as HTMLElement | null)?.dataset?.ownDial) return;
    this.timers.cinema -= dt;
    if (this.timers.cinema > 0) return;
    const w = this.w;
    for (let i = w.chronicle.length - 1; i >= 0; i--) {
      const e = w.chronicle[i];
      if (w.t - e.t > 8 || e.id <= this.cinemaSeen) break;
      if (e.weight >= 2 && e.type !== 'ev.petition') {
        this.cinemaSeen = e.id;
        this.focusEvent(e.id);
        const ship = this.sel && this.sel.kind === 'ship' ? this.sel.id : null;
        if (ship) this.setFollow(ship);
        this.timers.cinema = 11;
        return;
      }
    }
    const lively = w.ships.filter((s) => s.alive && (s.state === 'hunting' || s.state === 'fleeing'));
    const pool = lively.length ? lively : w.ships.filter((s) => s.alive && s.state !== 'docked' && s.id !== this.following);
    if (pool.length) {
      const s = pool[Math.floor(Math.random() * pool.length)];
      this.select({ kind: 'ship', id: s.id }, true);
      this.setFollow(s.id);
    }
    this.timers.cinema = lively.length ? 12 : 16;
  }

  /** tell the player, once, when one of their ships starts waiting for orders or is lost */
  private fleetSeen: Record<string, 'wait' | 'ok'> = {};
  private checkFleet() {
    const w = this.w;
    if (this.fleetUi.picking && !w.ships.some((s) => s.id === this.fleetUi.picking && s.alive)) this.setPicking(null);
    // a ship that is lost while its name, captain or portrait is being chosen takes the question with it
    for (const k of ['renaming', 'naming', 'faces'] as const) {
      const id = this.fleetUi[k];
      if (id && !w.ships.some((s) => s.id === id && s.alive)) this.fleetUi[k] = null;
    }
    // (days sailed at once are not slowed for, nor is each landfall of theirs cried)
    if (this.catching) return;
    for (const s of ownShips(w)) {
      const now = awaiting(s) ? 'wait' : 'ok';
      if (now === 'wait' && this.fleetSeen[s.id] === 'ok' && !this.introOpen) {
        this.toast(t('own.waiting.toast', { ship: L(s.name), port: L(PORT[s.portId ?? s.homePortId].name) }), '');
        if (SPEEDS[this.speedIdx] < 24) this.sound.chime('player', 2);
        // three days pass in seconds at the higher speeds: give the player time to answer
        // (…unless the last wait went unanswered: nobody is at the helm, and a game left running at ×24 would
        //  spend its days at ×1, slowing for every landfall of a ship nobody answers)
        if (!this.paused && SPEEDS[this.speedIdx] > 3 && !this.leftAlone) {
          const was = this.speedIdx;
          this.setSpeed(0);
          this.slowedFrom = was;
          this.answered = false;
          this.toast(t('own.slowed'), '');
        }
      }
      this.fleetSeen[s.id] = now;
    }
    // …and when no ship waits any more (the order was given, or the captain chose for himself after three days),
    // the speed the game slowed itself from comes back: a game left running at ×24 stayed at ×1 for good.
    if (this.slowedFrom !== null && !this.paused && !ownShips(w).some((s) => awaiting(s))) {
      const back = this.slowedFrom;
      const alone = !this.answered;
      this.setSpeed(back);
      // (no word came while the ship waited: it left by itself, and the next wait will not slow the game)
      this.leftAlone = alone;
      this.toast(t(alone ? 'own.sped.alone' : 'own.sped', { speed: SPEEDS[back] }), '');
    }
    this.checkFounding();
  }
  /**
   * Tell the player, once, when a fleet of their own can first be founded (the third ship is afloat, and the wait
   * after a change of flag is over): until now nothing said so unless they happened to open the fleet's page.
   * Not on loading a world in which it already can be.
   */
  private foundSeen: { w: World; can: boolean } | null = null;
  private checkFounding() {
    const w = this.w;
    const can = foundingOpen(w);
    const before = this.foundSeen?.w === w ? this.foundSeen.can : null;
    // (while the opening page is up the news waits: it is told when the player is looking at the sea)
    if (before === false && can && this.introOpen) return;
    this.foundSeen = { w, can };
    // (told once, to a player who has never raised colours of their own: whoever has founded a fleet before and
    //  sails under a house again knows the way back, and need not be told at the end of every wait)
    if (before !== false || !can || ownFounded(w)) return;
    this.toast(t('flag.found.ready', { dock: t('own.dock.title'), flag: t('flag.title'), found: t('flag.found') }), 'good', 9000);
    if (SPEEDS[this.speedIdx] < 24) this.sound.chime('player', 3);
  }

  private refreshAll() {
    this.renderSpeeds();
    this.renderRibbon();
    this.lastFeedId = -1;
    this.renderFeed();
    this.renderInspector(true);
    this.renderAlmanac(true);
    this.renderPetitions();
    this.renderBadges();
    this.renderDock();
  }

  /** once per frame */
  /** the 3D view's focus point; the middle of the map when there is no 3D view */
  private view(): { x: number; y: number; dist: number } {
    return this.host.renderer?.view?.() ?? { x: 0, y: 0, dist: 2000 };
  }

  /** tell the music and the ambience what the weather, season and hour are where the player is looking */
  private tuneSound() {
    const w = this.w;
    const v = this.view();
    // the wider the view, the more of the sky it takes in
    const reach = v.dist * 0.45;
    let rain = 0, fog = 0, storm = 0;
    for (const c of w.cells) {
      const d = Math.hypot(c.pos.x - v.x, c.pos.y - v.y);
      const k = c.intensity * Math.min(1, Math.max(0, (1 - d / (c.radius + reach)) * 2.2));
      if (c.kind === 'storm') storm = Math.max(storm, k);
      else if (c.kind === 'rain') rain = Math.max(rain, k);
      else fog = Math.max(fog, k);
    }
    const near = 1 - Math.min(1, Math.max(0, (v.dist - 150) / 1700));
    this.sound.setScene(
      { season: seasonOf(w.t), night: 1 - daylight(w.t), rain, fog, storm },
      { storm, rain, wind: w.wind.speed, near, paused: this.paused || this.introOpen },
    );
  }

  /** this frame's happenings in the world, before they are cleared (called by the game loop) */
  hear(fx: readonly FxEvent[]) {
    if (!fx.length || this.introOpen) return;
    const v = this.view();
    const shipId = this.following ?? (this.sel?.kind === 'ship' ? this.sel.id : null);
    this.sound.hear(fx, { focus: { x: v.x, y: v.y }, dist: v.dist, shipId, speed: this.timeScale() / BASE_RATE });
  }

  update(dt: number) {
    const w = this.w;
    this.renderRibbon();
    this.renderFeed();
    this.renderBanner(dt);
    this.watchEdges(dt);
    this.cinema(dt);
    if (this.catching) this.renderCatching();
    const day = Math.floor(w.t / 24);
    if (day !== this.lastDay) {
      this.lastDay = day;
      this.dawn();
    }
    if (!this.unseen && (document.hidden || !document.hasFocus())) this.unseen = true;
    if (this.timers.gazette > 0 && !this.gazetteHover) {
      this.timers.gazette -= dt;
      if (this.timers.gazette <= 0) this.el.gazette.classList.remove('open');
    }
    // The big panels are rebuilt a couple of times a second, never both in one frame,
    // and not while the player is moving the view (wheel / keys): a panel that is a
    // quarter of a second late is invisible, a dropped frame while panning is not.
    this.timers.insp -= dt;
    this.timers.alm -= dt;
    const moving = performance.now() - this.inputAt < 220;
    let heavy = false;
    if (this.timers.insp <= 0 && (!moving || this.timers.insp < -1)) {
      this.timers.insp = 0.4;
      heavy = this.renderInspector();
    }
    if (!heavy && this.timers.alm <= 0 && (!moving || this.timers.alm < -1)) {
      this.timers.alm = this.almTab === 'glance' ? 0.6 : 1;
      this.renderAlmanac();
    }
    if ((this.timers.slow -= dt) <= 0) {
      this.timers.slow = 0.8;
      this.renderPetitions();
      this.renderBadges();
      this.renderDock();
      this.renderAwayNext();
      this.checkFleet();
      this.tuneSound();
      if (this.hoverSel) this.el.tip.innerHTML = this.tipHtml(this.hoverSel);
      if (this.following && !w.ships.some((s) => s.id === this.following && s.alive)) this.setFollow(null);
    }
  }
}

export { ent, fmt, waterAt };
