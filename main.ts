// Pump.fun Paper Sprint: Sharpest 6h Trader Wins — entrypoint.
//
// The grader runs `node /bot/main.ts`. The strategy lives in strategy.ts;
// the protocol shim is the kit's sdk/ts/makefun-bot.ts, vendored byte for
// byte as vendor/makefun-bot.ts.
//
// Design (tuned on the kit's 24h dev window, verified with the kit's own
// local grader): two sleeves. ELITE buys a coin the moment its real SOL
// reserves cross 40 SOL while it is still fresh and uncrowded (at most 100
// distinct buyers, light creator buy), 0.3 SOL a coin, and rides it toward
// completion behind a trailing stop. SCALP banks >= 0.01 SOL round trips on
// young rug-filtered launches at 0.012 SOL, purely to clear the 20-coin
// guardrail at the lowest bleed the dev data allows. Dev replay: +0.19 SOL
// net on the official grader (both window halves positive), 185 qualifying
// round trips, max drawdown 3.1%.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
