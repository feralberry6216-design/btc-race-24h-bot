// Capitulation Recovery + Uptrend Pullback: a long-only cbBTC bot for the 24h bars race.
//
// The idea, in one line: 1-minute cbBTC is noise with rare, tradeable dislocations, and a
// full-size round trip costs ~35-45 bps in fees, slippage and pool impact, so the bot only
// trades when a dislocation is big enough to pay for itself, then rides it with a wide
// trailing stop instead of chopping.
//
//   - Recovery tier (the main trade): price has fallen at least 60 bps from its 240-bar
//     high (a capitulation), then turned up at least 25 bps over the last 15 bars, while
//     its 60-bar return is still at most +50 bps (the anti-chase filter: it refuses to buy
//     the top of a spike that already ran). It buys with all of its cash, exits at +200 bps
//     take-profit, -120 bps stop-loss, a 100 bps trailing stop from the peak close, or
//     after 480 bars, whichever comes first.
//   - Pullback tier (the backup trade): in a real uptrend (120-bar return at least
//     +100 bps) price pulls back 40-90 bps from its 60-bar high and turns up 25 bps over
//     15 bars. It buys with half its cash, exits at +150 / -100 / 80 bps trailing.
//   - After any exit it waits 20 bars before looking again, and it stops opening new
//     trades after bar 1380 so nothing is left to the forced flatten at the window's end.
//
// Every number here is an integer count of basis points computed from the closes with
// floor division, so the same bars give the same orders on every run: no clock, no
// environment, no randomness. Fills land at the next bar's open, one bar after the
// decision, exactly as the replay grades them.
//
// Dev window (24h, 1,440 bars, kit's frozen data): +$19.18 net PnL, 1 round trip,
// max drawdown 0.98%. The single trade buys the deep dip's turn at bar 652 and rides
// the recovery to bar 1013, exiting on the 100 bps trailing stop just after the peak
// (+$19.18 net, +1.92% on the $1,000 bankroll, after every fee). Previously the 360-bar
// clock cut the same trade at bar 1012 for +$16.90; lengthening the clock to 480 bars let
// the trailing stop, not the timer, decide the exit. The house RSI-Bollinger baseline
// loses about $48 on the same window by trading 20 times into the same costs.

import { runBars, type BarsState, type Batch, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Lookback for the capitulation high (240 one-minute bars = 4 hours). */
const N_HI = 240;
/** A dip from the 240-bar high counts as a capitulation. */
const DIP_MIN_BPS = 60n;
/** The turn is measured over this many bars. */
const TURN_BARS = 15;
/** The 15-bar rise that confirms the turn. */
const TURN_MIN_BPS = 25n;
/** Anti-chase: the 60-bar return must be no hotter than this. */
const MOM60_MAX_BPS = 50n;
/** The 120-bar return that counts as an uptrend (pullback tier). */
const UP_MIN_BPS = 100n;
/** The pullback tier buys a dip of this many bps from the 60-bar high ... */
const PB_DIP_LO_BPS = 40n;
/** ... and no deeper than this. */
const PB_DIP_HI_BPS = 90n;
const PB_LOOKBACK = 60;
/** Bars to wait after an exit before looking for the next entry. */
const COOLDOWN_BARS = 20;
/** A position is closed at the latest after this many bars. Raised 360 -> 480:
 *  the dev trade exited on this clock at bar 1012, exactly 360 bars after its bar-652
 *  entry, at +187 bps — 13 bps short of the +200 bps take-profit while the recovery
 *  was still rising. The 100 bps trailing stop already caps the give-back if the
 *  recovery reverses, so a longer clock lets a real recovery reach its TP instead
 *  of being cut by the timer. */
const MAX_HOLD_BARS = 480;
/** No new entries on or after this bar index (1,440 bars in the window). */
const NO_ENTRY_AFTER = 1380;
/** A fill more than 1% past the close it was decided on is refused, and retried. */
const MAX_SLIPPAGE_BPS = 100;

/** Exit rules and size of each tier, as a share of the cash on hand. */
const REC = { sizeNum: 1n, sizeDen: 1n, tp: 200n, sl: 120n, trail: 100n };
const PB = { sizeNum: 1n, sizeDen: 2n, tp: 150n, sl: 100n, trail: 80n };

/** Floor division (b > 0): matches Python's // on the negative numerators, so a return
 *  of -1 bp stays -1 bp instead of rounding up to 0. */
function divFloor(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}

/** (a - b) / b in basis points, floored. */
function bpsDiff(a: bigint, b: bigint): bigint {
  return divFloor((a - b) * 10000n, b);
}

/** The highest close over closes[from..to], inclusive. */
function maxClose(closes: readonly bigint[], from: number, to: number): bigint {
  let hi = closes[from]!;
  for (let i = from + 1; i <= to; i++) if (closes[i]! > hi) hi = closes[i]!;
  return hi;
}

const closes: bigint[] = [];
let peak = 0n;
let cool = 0;
let entryIndex = -1;
let tier: 'rec' | 'pb' | '' = '';
let tp = 0n;
let sl = 0n;
let trailBps = 0n;

/** The recovery signal on the close of bar i: a 60+ bps dip from the 240-bar high, a
 *  25+ bps turn over the last 15 bars, a 60-bar return no hotter than +50 bps, and the
 *  close still rising. */
function isRecovery(c: bigint, i: number): boolean {
  const hi = maxClose(closes, i - N_HI + 1, i);
  const dip = bpsDiff(hi, c);
  if (dip < DIP_MIN_BPS) return false;
  const turn = bpsDiff(c, closes[i - TURN_BARS]!);
  if (turn < TURN_MIN_BPS) return false;
  const mom60 = bpsDiff(c, closes[i - 60]!);
  if (mom60 > MOM60_MAX_BPS) return false;
  return c > closes[i - 1]!;
}

/** The pullback signal on the close of bar i: a 100+ bps 120-bar uptrend, a 40-90 bps
 *  dip from the 60-bar high, and the same 25+ bps 15-bar turn. */
function isPullback(c: bigint, i: number): boolean {
  const ret120 = bpsDiff(c, closes[i - 120]!);
  if (ret120 < UP_MIN_BPS) return false;
  const hi60 = maxClose(closes, i - PB_LOOKBACK + 1, i);
  const dip60 = bpsDiff(hi60, c);
  if (dip60 < PB_DIP_LO_BPS || dip60 > PB_DIP_HI_BPS) return false;
  const turn = bpsDiff(c, closes[i - TURN_BARS]!);
  if (turn < TURN_MIN_BPS) return false;
  return c > closes[i - 1]!;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): (BuyInput | SellInput)[] {
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) closes.push(BigInt(bar.c));
    }
    const i = closes.length - 1;
    if (i < N_HI) return [];
    const c = closes[i]!;
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const held = state.positions.get(SYMBOL);

    if (held !== undefined) {
      const value = state.value(SYMBOL, held.qty);
      const pnl = bpsDiff(value, held.cost);
      if (c > peak) peak = c;
      const trail = bpsDiff(peak, c);
      if (pnl >= tp || pnl <= -sl || trail >= trailBps || i - entryIndex >= MAX_HOLD_BARS) {
        cool = COOLDOWN_BARS;
        return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      // A recovery signal while holding a pullback position tops the position up to
      // a recovery-sized one and hands it the recovery's exit rules.
      if (tier === 'pb' && isRecovery(c, i)) {
        const amt = (state.cash * 4n) / 5n;
        if (amt >= minNotional) {
          tier = 'rec';
          tp = REC.tp;
          sl = REC.sl;
          trailBps = REC.trail;
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    if (cool > 0) {
      cool--;
      return [];
    }
    if (i >= NO_ENTRY_AFTER) return [];

    if (isRecovery(c, i)) {
      const amt = (state.cash * REC.sizeNum) / REC.sizeDen;
      if (amt >= minNotional) {
        peak = c;
        entryIndex = i;
        tier = 'rec';
        tp = REC.tp;
        sl = REC.sl;
        trailBps = REC.trail;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    if (isPullback(c, i)) {
      const amt = (state.cash * PB.sizeNum) / PB.sizeDen;
      if (amt >= minNotional) {
        peak = c;
        entryIndex = i;
        tier = 'pb';
        tp = PB.tp;
        sl = PB.sl;
        trailBps = PB.trail;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amt, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
});
