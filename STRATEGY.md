# Strategy

The bot is a disciplined trend follower. It holds BTC by default and only
risks it in an asset that is clearly rising against BTC; it trades rarely,
because every trade pays 0.3% and must be at least 20% of holdings, so
churn is the fastest way to give the BTC back.

## How it decides

For each asset (ETH, SOL, RAY, all quoted in BTC) the bot keeps two
exponential averages of the log close: a fast one over 12 steps (3 hours)
and a slow one over 48 steps (12 hours). The asset is **in trend** while
the fast average sits more than 0.4% above the slow one — a deadband, so
noise around the crossover does not flip the signal.

- **Buy.** A buy arms on the step the trend turns on and fires once the
  trend has held for 3 consecutive steps, so one-candle spikes never
  trigger it. The size is 30% of total holdings (less when free BTC is
  tight, never under the 20% minimum trade). With three assets the bot is
  at most ~90% invested, keeping a BTC buffer.
- **Sell.** A position is sold whole when the trend turns off (the fast
  average falls back into the deadband).
- **Drawdown brake.** While total holdings sit more than 2% under their
  peak, no new buys for 24 steps (6 hours). Open positions still exit by
  the trend rule alone — the brake never panic-sells into a dip, it only
  stops adding risk while underwater.
- **Re-entry delay.** After selling an asset, 16 steps (4 hours) pass
  before it can be bought again, so a whipsawing asset cannot be traded
  back and forth.
- **Warm-up.** The first 24 steps only build the indicators; no trades.

## Bookkeeping

The bot never sees its balance, so it keeps its own exact ledger in
integer pBTC, mirroring the market: orders fill at the open of the
asset's next candle (read when that candle's line arrives), the 0.3% fee
is taken the same way, and orders whose asset has no candle at the next
step are dropped as the market drops them. Buy sizes are computed against
free BTC (balance less buys still waiting to fill) with a small safety
margin, so the market never rejects an order for size.

## Why these numbers

They were chosen on the kit's practice window (1–4 Dec) and checked for
robustness on synthetic variants of it — the same series reversed (a
downtrend), shuffled (trendless chop), and spliced (trend that reverses
mid-window). The shipped momentum baseline churns (440 trades, 0.23 BTC
of fees) and finishes at 0.62 BTC on the practice window; this bot makes
7 trades there, pays under 0.01 BTC of fees, finishes at about 1.05 BTC
with a worst drawdown under 2%, and loses only about 1% of its BTC in
the reversed and shuffled variants. Parameters were kept in the middle
of the range that behaves this way, not at the practice window's peak.

Deterministic: no randomness, no clock, no network, no files. The same
lines always give the same decisions.
