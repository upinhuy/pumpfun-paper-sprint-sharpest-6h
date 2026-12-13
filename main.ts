// Pump.fun Paper Sprint: Sharpest 6h Trader Wins — entrypoint.
//
// The grader runs `node /bot/main.ts`. The strategy lives in strategy.ts;
// the protocol shim is the kit's sdk/ts/makefun-bot.ts, vendored byte for
// byte as vendor/makefun-bot.ts.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
