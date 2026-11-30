# Capitulation Recovery — 24h BTC Trading Bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![make.fun rank](https://make.fun/badge/btc-race-24h-20261130-0200/feralberry6216-design/btc-race-24h-bot/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard)
[![make.fun reward](https://make.fun/badge/btc-race-24h-20261130-0200/feralberry6216-design/btc-race-24h-bot/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

A long-only bot that trades Coinbase Wrapped BTC (cbBTC) against USDC, minute by minute,
on the replayed on-chain prices of the `btc-race-24h-20261130-0200` competition. It starts
with 1,000 USDC of paper money and races only if it made money on the 24-hour dev window.

## Strategy

One-minute cbBTC is mostly noise with rare, tradeable dislocations, and a full-size round
trip costs about 35–45 bps in fees, slippage and pool impact — so the bot only trades when
a dislocation is big enough to pay for itself, then rides it with a wide trailing stop
instead of chopping.

- **Recovery tier (the main trade):** price has fallen at least 60 bps from its 240-bar
  (4-hour) high — a capitulation — then turns up at least 25 bps over the last 15 bars,
  while its 60-bar return is still at most +50 bps (the anti-chase filter: it refuses to
  buy the top of a spike that already ran). It buys with all of its cash and exits at
  +200 bps take-profit, −120 bps stop-loss, a 100 bps trailing stop from the peak close,
  or after 360 bars, whichever comes first.
- **Pullback tier (the backup trade):** in a real uptrend (120-bar return at least
  +100 bps) price pulls back 40–90 bps from its 60-bar high and turns up 25 bps over
  15 bars. It buys with half its cash and exits at +150 / −100 / 80 bps trailing.
- After any exit it waits 20 bars before looking again, and it stops opening new trades
  after bar 1380 so nothing is left to the forced flatten at the window's end. A recovery
  signal while holding a pullback position tops the position up to recovery size.

Every threshold is an integer count of basis points computed from the closes with floor
division, so the same bars give the same orders on every run: no clock, no environment,
no randomness. Orders fill at the next bar's open, one bar after the decision.

## Dev window result

On the kit's frozen 24-hour dev window (1,440 bars): **+$16.90 net PnL, 1 round trip,
0.98% maximum drawdown**. The single trade buys the deep dip's turn at bar 652 and rides
the recovery to bar 1012 (+187 bps after every fee). For comparison, the house
RSI-Bollinger baseline loses about $48 on the same window by trading 20 times into the
same costs.

## Run it

```sh
node main.ts   # Node 22, standard library only; speaks agent-fun/bars-replay/v1 on stdin/stdout
```

## Files

- `main.ts` — the bot (entrypoint)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's SDK shim
- `LICENSE` — MIT
- `.makefun/owner.json` — claim file naming the payout wallet

<sub>Entered on [make.fun](https://make.fun/?ref=laoliu&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
