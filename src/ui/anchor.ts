// Keeping a reader's place in a panel that is rebuilt while they read it.
//
// The side panel of a ship is written anew whenever the world has moved, and the blocks above the one being read
// change their height as it does (a ship that docks grows a list of harbours to choose from; one that leaves loses
// it). Putting the scroll back where it stood — the same number of pixels from the top — then shows a different
// block: the logbook a player was reading slid away under their eyes at every landfall. So the place is kept by
// WHAT was at the top of the view, not by how far down it was.
//
// Pure reckoning on plain figures (tests/polish.test.ts); app.ts measures the blocks and sets the scroll.

/** a block of the panel: what names it (its heading), and where it stands within the scrolled content */
export interface Block { key: string; top: number; bottom: number }

/** the reader's place: the block at the top of the view (the `nth` of that name), and how far into it the view begins */
export interface Hold { key: string; nth: number; into: number }

/** The place to keep at this scroll (null at the very top: a panel that has not been scrolled stays at its top). */
export function holdAt(blocks: Block[], scrollTop: number): Hold | null {
  if (!(scrollTop > 0)) return null;
  const i = blocks.findIndex((b) => b.bottom > scrollTop + 1);
  if (i < 0) return null;
  const b = blocks[i];
  let nth = 0;
  for (let k = 0; k < i; k++) if (blocks[k].key === b.key) nth++;
  return { key: b.key, nth, into: scrollTop - b.top };
}

/** Where to scroll the rebuilt panel so that the kept block stands where it stood (`fallback` if it is gone). */
export function scrollFor(blocks: Block[], hold: Hold | null, fallback: number): number {
  if (!hold) return fallback;
  let seen = 0;
  for (const b of blocks) {
    if (b.key !== hold.key) continue;
    if (seen++ === hold.nth) return Math.max(0, b.top + hold.into);
  }
  return fallback;
}

/**
 * Where the banner of a great event may stand: in the middle of the window when nothing is in its way, else in the
 * middle of what is left between the things on the left (the list of the player's ships) and whatever takes the
 * right — the side panel, and the dawn ledger or a card beside it. null: there is no room worth the name (a very
 * small window with everything open), and the banner stays where it always was, under the panels.
 *   `win` the window's width · `leftEnd` where the left column ends · `panel` the side panel is open ·
 *   `card` the width of the ledger or card that is open (0: none) · `panelWide` what the side panel takes
 */
export function bannerPlace(win: number, leftEnd: number, panel: boolean, card: number, panelWide: number): { centre: number; max: number } | null {
  const gap = 12;
  const BEST = Math.min(620, win * 0.46); // (styles.css: .banner — its width when nothing is in the way)
  // the right of the free middle: the panel's edge, then the card's (which stands beside the panel, or in its place)
  let right = win - 14;
  if (panel) right -= panelWide;
  if (card > 0) right -= card + (panel ? 14 : 0);
  right -= gap;
  // as it always stood, if that is clear of everything
  if (win / 2 + BEST / 2 <= right) return { centre: win / 2, max: BEST };
  const left = leftEnd + gap;
  const room = right - left;
  // (220: at 1280 wide, with the side panel and the dawn ledger both open, 252 are left — and the news of a house
  //  comes at the very minute the ledger opens: the banner lay under it with eight words showing)
  if (room < 220) return null;
  const max = Math.min(BEST, room);
  return { centre: right - max / 2, max };
}

/** a window no taller than this is short: a card and the petitions under it do not both fit (measured at 1280×720) */
export const PETS_FOLD_UNDER = 800;
/**
 * When the folded petitions come back by themselves (the card over them was closed, or the dawn ledger went by its
 * own clock), their buttons stand where the bar was a moment ago: a press meant for the bar answered a petition.
 * For so long after such an unfolding the buttons take no pointer (the keyboard is not held back).
 */
export const PETS_SETTLE_MS = 700;
/** are the buttons of the petitions still held back? (`since`: when they unfolded by themselves; null: they did not) */
export function petsSettling(now: number, since: number | null): boolean {
  return since != null && now - since < PETS_SETTLE_MS;
}

/**
 * Are the petitions folded into one small bar? Only in a short window, while a card stands over them (`card`) that
 * does not fit (`cramped`: it has to be scrolled) — and not once the player has unfolded them under this card
 * (`unfolded`). Once folded they stay so while the card is up (`folded`): unfolding them by themselves would only
 * cramp the card again, and the stack would flap.
 */
export function foldPetitions(o: { winH: number; card: boolean; cards: number; cramped: boolean; unfolded: boolean; folded: boolean }): boolean {
  if (!o.card || o.cards < 1 || o.unfolded || o.winH > PETS_FOLD_UNDER) return false;
  return o.folded || o.cramped;
}

/**
 * Tab in the open menu: which of its `n` controls takes the focus next, when the focus is on the `at`-th of them
 * (-1: on none of them — on the game beneath, or nowhere). null: let the browser move it (it stays inside).
 */
export function menuTabStop(n: number, at: number, back: boolean): number | null {
  if (n <= 0) return null;
  if (at < 0) return back ? n - 1 : 0;
  if (!back && at === n - 1) return 0;
  if (back && at === 0) return n - 1;
  return null;
}
