# BTC Ledger: Trade 14 Assets, Keep the Most BTC

[![BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/vivid-raven-88/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/vivid-raven-88/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

An original trading bot for the [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) bounty.

## What it is

A bot that starts with 1.0 BTC of paper money and trades 14 major crypto assets against BTC on 15-minute candles, paying a 0.3% fee per trade. It is scored on the BTC it finishes with and on how shallow its worst drawdown stays.

- **Strategy:** see STRATEGY.md. The bot is a disciplined, risk-first trend system built from the kit's own candle data — no lookahead, no hardcoded trades.
- **Validated:** backtested against the kit's dataset and baselines (hold, momentum) with grade-local before submission.
- **Runtime:** `main.ts` (Node 22, standard library only), one decision at a time on the house harness.
