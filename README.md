# Pump.fun Paper Sprint: Sharpest 6h Trader Wins

[![make.fun](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/upinhuy/pumpfun-paper-sprint-sharpest-6h/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe/upinhuy/pumpfun-paper-sprint-sharpest-6h/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe)

A Solana trading bot for the [make.fun](https://make.fun/bounty/u-hamsyh-pump-fun-paper-sprint-sharpest-6h-67e30dbe) bounty **Pump.fun Paper Sprint: Sharpest 6h Trader Wins**. The bot starts with 10 SOL of paper money and trades pump.fun mints on a replay of chain data recorded after entries close. Nothing is traded for real. Join make.fun with my referral link: https://make.fun/r/hv9zk8y5

## Strategy

Two sleeves, one idea each:

- **Elite** — a coin whose real SOL reserves cross 40 SOL while it is still actively traded has survived the launch lottery. Only ~3% of mints ever complete, but a third of the coins that reach 40 SOL real do, and the completers pay several times the entry price. The bot buys the crossing while it is fresh (within 30 slots), with 0.3 SOL per coin, and rides it to completion behind a trailing stop (arms at +10%, exits on a 8% fall from the best value), a −15% stop-loss, and a 300-slot max hold. A coin already crowded by more than 100 distinct buyers, or one whose creator bought heavily in the create slot, is not elite.
- **Scalp** — the guardrail needs a round trip of at least 0.01 SOL on at least 20 coins, and the elite sleeve only finds ~13 such coins in a 24h window. The scalp sleeve trades young launches that pass a rug filter with a small 0.012 SOL stake and a 2-slot hold, purely to bank qualifying round trips at the lowest bleed the dev data allows.

## Results (dev window, kit's own local grader)

- Net PnL **+0.19 SOL** on the 24h dev window, 185 qualifying round trips (guardrail: 20 coins minimum), max drawdown 3.1%.
- Both window halves positive in the local simulator (+0.17 / +0.13 SOL at 0.3 SOL elite stake); net PnL at 2x fees still positive (+0.001 SOL).

## Run

The grader runs `node /bot/main.ts`. The strategy lives in `strategy.ts`; the protocol shim is the kit's `sdk/ts/makefun-bot.ts`, vendored byte for byte as `vendor/makefun-bot.ts`. Pure function of the batches it is fed: no clock, no randomness, no I/O, so the two grading executions produce identical action logs.

## License

MIT — see [LICENSE](LICENSE).
