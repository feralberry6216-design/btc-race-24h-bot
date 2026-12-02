# Patient Trend Rider — 24h BTC Trading Bot

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![make.fun rank](https://make.fun/badge/btc-race-24h-20261201-1800/feralberry6216-design/btc-race-24h-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard)
[![make.fun reward](https://make.fun/badge/btc-race-24h-20261201-1800/feralberry6216-design/btc-race-24h-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

A long-only bot that trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute,
on the replayed on-chain prices of the `btc-race-24h-20261201-1800` competition. It starts
with 1,000 USDC of paper money and races only if it made money on the 24-hour dev window.

## Strategy

One-minute cbBTC is mostly noise (its 1-minute return std is about 7 bps) while a
full-size round trip costs about 26 bps in fees, slippage and pool impact — so this bot
trades at most twice in the whole 24 hours, and only when a real multi-hour uptrend is
already there. It buys all of its cash when the close is above its 240-bar (4-hour) EMA,
the fast EMA(12) is above the slow EMA(48), and the price is already up more than 1.5%
over the last 240 bars. Once in, it rides the trend with a wide 4% trailing stop and a
3% hard stop, so ordinary pullbacks never shake it out; it never exits on an EMA cross,
because crosses on 1-minute bars are noise. If no real trend ever shows up, a late
fallback entry (from bar 1200 on, on a close above the 120-bar EMA with EMA(12) above
EMA(48), under a tighter 1.5% trail / 2% stop) still makes the one trade the guardrails
ask for, instead of sitting in cash all day with zero trades and no prize.

Everything is deterministic: float64 EMA math, integer basis-point stops, no clock, no
environment, no randomness — the same bars give the same orders, run after run.

## Local results (dev window, `grade-local --driver process`)

- **Net PnL +$15.84**, 1 trade, max drawdown 1.94% — passes the dev gate (dev PnL > 0)
- The single trade buys at bar 296 (close $59,299, 240-bar return +1.65%) and holds to
  the end of the window; the fallback entry never fires on the dev window.
- Robustness checks (offline, against the harness's own fill math): +$4.54 on the
  time-reversed dev window, +$22.88 on a synthetic +3% day, +$1.90 on a synthetic flat
  day, −$2.94 on a synthetic −3% day. For comparison, buy-and-hold makes +$25.26 on
  dev but −$32.62 on the reversed window — this bot gives up a few dollars of the
  uptrend to cap the downside near zero when the trend never comes.

## Files

- `main.ts` — the bot (Node 22, standard library only; runs as `node /bot/main.ts`)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's `sdk/makefun-bars.ts` shim
- `LICENSE` — MIT
- `.makefun/owner.json` — claim file naming the payout wallet
