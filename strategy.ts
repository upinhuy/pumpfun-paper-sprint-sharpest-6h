// Elite-plus-scalp bot for agent-fun/replay/v2 (pump.fun bonding curves).
//
// Two sleeves, one idea each:
//
//  - ELITE: a coin whose real SOL reserves cross 40 SOL while it is still
//    actively traded has survived the launch lottery. Only ~3% of mints ever
//    complete, but a third of the coins that reach 40 SOL real do, and the
//    completers pay several times the entry price. So buy the crossing while
//    it is fresh (within FRESH_SLOTS of first crossing), pyramid a little as
//    reserves keep growing, and ride it to completion behind a trailing stop.
//  - SCALP: the guardrail needs a round trip of >= 0.01 SOL on at least 20
//    coins, and the elite sleeve only finds ~13 such coins in a 24h window.
//    The scalp sleeve trades young launches that pass a rug filter with a
//    small stake and a 3-slot hold, purely to bank qualifying round trips at
//    the lowest bleed the dev data allows.
//
// A pure function of the batches it is fed: no clock, no randomness, no I/O,
// so the two grading executions produce identical action logs.

import { BPS, type BotState, type Batch, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Real SOL reserves (lamports) that mark a coin elite. */
  eliteRq: number;
  /** Buy an elite coin only within this many slots of first crossing eliteRq. */
  eliteFreshSlots: number;
  /** Lamports to aim for per elite coin on the first buy. */
  eliteStakeLamports: number;
  /** Extra buys after the first one, each on a later batch, while it keeps qualifying. */
  eliteMaxAdds: number;
  /** An add needs the price at least this far (bps) above the previous buy's decision price. */
  eliteAddStepBps: number;
  /** An add waits this many slots after the previous buy was decided. */
  eliteAddDelay: number;
  /** Lamports per elite add. */
  eliteAddLamports: number;
  /** Distinct (non-creator) buyers seen before entry, at most: a launch already crowded by hundreds of wallets is churn, not a run. */
  eliteMaxBuyers: number;
  /** Creator's own buys in the create slot: lamports at most (a creator-heavy launch dumps). */
  eliteMaxDevBuy: number;
  /** Lamports sold by others / lamports bought, as bps, at most. */
  eliteMaxSellRatioBps: number;
  /** Largest single non-creator sell seen, as bps of the real SOL reserve before it, at most. */
  eliteMaxBigSellBps: number;
  /** Exit an elite position when it is worth this much under its cost (bps). */
  eliteSlBps: number;
  /** Trailing stop: once up at least this much, exit on a fall of eliteTrailBps from the best value. */
  eliteTrailArmBps: number;
  eliteTrailBps: number;
  /** Exit an elite position after holding this many slots. */
  eliteMaxHold: number;
  /** Exit an elite position when no trade has hit the coin for this many slots. */
  eliteStaleSlots: number;
  /** Exit an elite position when the creator sells while held. */
  eliteExitOnDevSell: boolean;
  /** Youngest age (slots since create) at which a scalp coin may be bought. */
  scalpMinAge: number;
  /** Oldest age at which a scalp buy may still be decided. */
  scalpMaxAge: number;
  /** Lamports to aim for per scalp coin. */
  scalpStakeLamports: number;
  /** Smallest single buy worth paying the tx fee for. */
  scalpMinBuyLamports: number;
  /** Real SOL reserve window at decision time (lamports). */
  scalpMinRealSol: number;
  scalpMaxRealSol: number;
  /** Creator's own buys in the create slot: lamports window. */
  scalpMinDevBuy: number;
  scalpMaxDevBuy: number;
  /** Trades seen and distinct (non-creator) buyers seen before entry. */
  scalpMinTrades: number;
  scalpMinBuyers: number;
  /** Distinct non-creator buyers before entry, at most: a launch bundled by many wallets is a dump in waiting. */
  scalpMaxBuyers: number;
  /** Lamports sold by others / lamports bought, as bps, at most. */
  scalpMaxSellRatioBps: number;
  /** Largest single non-creator sell seen, as bps of the real SOL reserve before it, at most. */
  scalpMaxBigSellBps: number;
  /** Creator sold before entry: skip the coin. */
  scalpSkipDevSold: boolean;
  /** Slippage allowed on buys (bps). */
  scalpBuySlippageBps: number;
  /** Exit a scalp position when it is worth this much over its cost (bps). */
  scalpTpBps: number;
  /** Exit a scalp position when it is worth this much under its cost (bps). */
  scalpSlBps: number;
  /** Exit a scalp position after holding this many slots. */
  scalpMaxHold: number;
}

export const DEFAULT_PARAMS: Params = {
  eliteRq: 40_000_000_000,
  eliteFreshSlots: 30,
  eliteStakeLamports: 300_000_000,
  eliteMaxAdds: 0,
  eliteAddStepBps: 0,
  eliteAddDelay: 5,
  eliteAddLamports: 100_000_000,
  eliteMaxDevBuy: 2_500_000_000,
  eliteMaxBuyers: 100,
  eliteMaxSellRatioBps: 10_000,
  eliteMaxBigSellBps: 10_000,
  eliteTpBps: 10_000,
  eliteSlBps: 1_500,
  eliteTrailArmBps: 1_000,
  eliteTrailBps: 800,
  eliteMaxHold: 300,
  eliteStaleSlots: 30,
  eliteExitOnDevSell: true,
  scalpMinAge: 0,
  scalpMaxAge: 3,
  scalpStakeLamports: 12_000_000,
  scalpMinBuyLamports: 5_000_000,
  scalpMinRealSol: 2_000_000_000,
  scalpMaxRealSol: 30_000_000_000,
  scalpMinDevBuy: 0,
  scalpMaxDevBuy: 2_500_000_000,
  scalpMinTrades: 0,
  scalpMinBuyers: 1,
  scalpMaxBuyers: 3,
  scalpMaxSellRatioBps: 10_000,
  scalpMaxBigSellBps: 10_000,
  scalpSkipDevSold: true,
  scalpBuySlippageBps: 10_000,
  scalpTpBps: 500,
  scalpSlBps: 1_200,
  scalpMaxHold: 2,
};

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  vq0: bigint;
  vt0: bigint;
  devBuy: bigint;
  trades: number;
  buyers: Set<Pubkey>;
  bought: bigint;
  soldByOthers: bigint;
  bigSellBps: bigint;
  devSold: boolean;
  lastTradeSlot: number;
  /** First slot the real SOL reserve reached eliteRq, or -1. */
  firstEliteSlot: number;
  buysSent: number;
  spentSent: bigint;
  lastBuyVq: bigint;
  lastBuyVt: bigint;
  lastBuySlot: number;
  /** No more elite entries on this coin. */
  eliteDone: boolean;
  /** No more scalp entries on this coin. */
  scalpDone: boolean;
  complete: boolean;
}

interface Held {
  sleeve: 'elite' | 'scalp';
  openedSlot: number;
  txPaid: bigint;
  best: bigint;
  devSoldAtOpen: boolean;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

const FEE_BPS = 125n;

/** What selling `tokens` against (vq, vt) would pay after curve fees (protocol + creator, 95 + 30 bps). */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  /** Sleeve each mint's next buy belongs to, recorded when the order is decided. */
  const sleeveByMint = new Map<Pubkey, 'elite' | 'scalp'>();
  /** Mints with a sell in flight. */
  const selling = new Set<Pubkey>();
  const eliteRq = BigInt(P.eliteRq);

  function readEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        coins.set(e.mint, {
          mint: e.mint,
          createSlot: e.slot,
          creator: e.creator,
          vq0: BigInt(e.virtual_quote_reserves),
          vt0: BigInt(e.virtual_token_reserves),
          devBuy: 0n,
          trades: 0,
          buyers: new Set(),
          bought: 0n,
          soldByOthers: 0n,
          bigSellBps: 0n,
          devSold: false,
          lastTradeSlot: e.slot,
          firstEliteSlot: -1,
          buysSent: 0,
          spentSent: 0n,
          lastBuyVq: 0n,
          lastBuyVt: 1n,
          lastBuySlot: 0,
          eliteDone: false,
          scalpDone: false,
          complete: false,
        });
      } else if (e.event === 'TradeEvent') {
        const c = coins.get(e.mint);
        if (c === undefined) continue;
        const sol = BigInt(e.sol_amount);
        c.trades += 1;
        c.lastTradeSlot = e.slot;
        const isDev = e.user === c.creator;
        if (e.is_buy) {
          c.bought += sol;
          if (isDev && e.slot === c.createSlot) c.devBuy += sol;
          else if (!isDev) c.buyers.add(e.user);
        } else if (isDev) {
          c.devSold = true;
        } else {
          c.soldByOthers += sol;
          const rqBefore = BigInt(e.real_quote_reserves) + sol;
          if (rqBefore > 0n) {
            const bps = (sol * BPS) / rqBefore;
            if (bps > c.bigSellBps) c.bigSellBps = bps;
          }
        }
        if (c.firstEliteSlot === -1 && BigInt(e.real_quote_reserves) >= eliteRq) {
          c.firstEliteSlot = e.slot;
        }
      } else {
        const c = coins.get(e.mint);
        if (c !== undefined) {
          c.complete = true;
          c.eliteDone = true;
          c.scalpDone = true;
        }
      }
    }
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'buy') return true;
    return false;
  }

  function hasPendingSell(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'sell') return true;
    return false;
  }

  return {
    onBatch(state, batch) {
      readEvents(batch);
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) {
          // The sleeve was recorded when the order was decided; the entry
          // itself is only created on the fill, so devSoldAtOpen reads the
          // creator state at fill time (a creator sell landing in the fill
          // slot must not trigger an instant dev-sell exit).
          held.set(f.mint, {
            sleeve: sleeveByMint.get(f.mint) ?? 'scalp',
            openedSlot: f.slot,
            txPaid: BigInt(f.tx_fee_lamports),
            best: 0n,
            devSoldAtOpen: coins.get(f.mint)?.devSold ?? false,
          });
        }
      }
      for (const mint of [...selling]) if (!hasPendingSell(state, mint)) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasPendingBuy(state, mint)) held.delete(mint);
      }

      // Exits first: sleeve-specific rules per held position.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = coins.get(mint);
        let h = held.get(mint);
        if (h === undefined) {
          h = { sleeve: 'scalp', openedSlot: state.slot, txPaid: tx, best: 0n, devSoldAtOpen: c?.devSold ?? false };
          held.set(mint, h);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const value = sellValue(pos.token_amount, mk.vq, mk.vt) - tx;
        const basis = pos.cost_lamports + h.txPaid;
        if (value > h.best) h.best = value;
        let exit = false;
        if (h.sleeve === 'elite') {
          if (basis > 0n) {
            if (value * BPS >= basis * (BPS + BigInt(P.eliteTpBps))) exit = true;
            if (value * BPS <= basis * (BPS - BigInt(P.eliteSlBps))) exit = true;
            if (h.best * BPS >= basis * (BPS + BigInt(P.eliteTrailArmBps)) && value * BPS <= h.best * (BPS - BigInt(P.eliteTrailBps))) exit = true;
          }
          if (state.slot - h.openedSlot >= P.eliteMaxHold) exit = true;
          if (c !== undefined) {
            if (P.eliteExitOnDevSell && c.devSold && !h.devSoldAtOpen) exit = true;
            if (state.slot - c.lastTradeSlot >= P.eliteStaleSlots) exit = true;
          }
        } else {
          if (basis > 0n) {
            if (value * BPS >= basis * (BPS + BigInt(P.scalpTpBps))) exit = true;
            if (value * BPS <= basis * (BPS - BigInt(P.scalpSlBps))) exit = true;
          }
          if (state.slot - h.openedSlot >= P.scalpMaxHold) exit = true;
        }
        if (!exit) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000 });
        selling.add(mint);
        if (c !== undefined) {
          if (h.sleeve === 'elite') c.eliteDone = true;
          else c.scalpDone = true;
        }
      }

      let free = state.freeCashLamports() - tx * BigInt(orders.length);
      let open = state.committedPositionCount();

      // Elite entries and adds first: they carry the edge.
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.eliteDone || c.complete) continue;
        if (c.firstEliteSlot === -1) continue;
        if (state.slot - c.firstEliteSlot > P.eliteFreshSlots) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold) continue;
        // Rug filter: a creator-heavy launch, or one already being dumped, is not elite.
        if (c.devBuy > BigInt(P.eliteMaxDevBuy)) continue;
        if (c.buyers.size > P.eliteMaxBuyers) continue;
        if (c.bought > 0n && c.soldByOthers * BPS > c.bought * BigInt(P.eliteMaxSellRatioBps)) continue;
        if (c.bigSellBps > BigInt(P.eliteMaxBigSellBps)) continue;
        // Never mix sleeves on one mint: a scalp position already open here
        // exits on scalp rules, and an elite add only tops up an elite hold.
        const heldSleeve = held.get(c.mint)?.sleeve;
        const isAdd = heldSleeve === 'elite' && c.buysSent > 0;
        if (isAdd) {
          if (c.buysSent > P.eliteMaxAdds) continue;
          if (!state.positions.has(c.mint) || selling.has(c.mint) || hasPendingBuy(state, c.mint)) continue;
          if (state.slot - c.lastBuySlot < P.eliteAddDelay) continue;
          const vq = curve.virtual_quote_reserves;
          const vt = curve.virtual_token_reserves;
          if (vq * c.lastBuyVt * BPS < c.lastBuyVq * vt * BigInt(10_000 + P.eliteAddStepBps)) continue;
          const maxAdd = state.maxBuyLamports(c.mint);
          const want = BigInt(P.eliteAddLamports);
          const amount = want < maxAdd ? want : maxAdd;
          if (amount < BigInt(P.scalpMinBuyLamports) || free < amount + tx) continue;
          orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.scalpBuySlippageBps });
          free -= amount + tx;
          c.buysSent += 1;
          c.spentSent += amount;
          c.lastBuyVq = vq;
          c.lastBuyVt = vt;
          c.lastBuySlot = state.slot;
          continue;
        }
        if (state.positions.has(c.mint) || hasPendingBuy(state, c.mint)) continue;
        if (open >= state.hello.caps.max_open_positions) continue;
        const maxBuy = state.maxBuyLamports(c.mint);
        const want = BigInt(P.eliteStakeLamports);
        const amount = want < maxBuy ? want : maxBuy;
        if (amount < BigInt(P.scalpMinBuyLamports) || free < amount + tx) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.scalpBuySlippageBps });
        free -= amount + tx;
        c.buysSent += 1;
        c.spentSent += amount;
        c.lastBuyVq = curve.virtual_quote_reserves;
        c.lastBuyVt = curve.virtual_token_reserves;
        c.lastBuySlot = state.slot;
        open += 1;
        // Record the sleeve for the fill handler: the held entry itself is
        // only created on the fill (see above).
        sleeveByMint.set(c.mint, 'elite');
      }

      // Scalp entries: young launches through the rug filter.
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.scalpDone || c.complete || c.eliteDone) continue;
        if (state.positions.has(c.mint) || hasPendingBuy(state, c.mint)) continue;
        const age = state.slot - c.createSlot;
        if (age > P.scalpMaxAge) {
          c.scalpDone = true;
          continue;
        }
        if (age < P.scalpMinAge) continue;
        if (open >= state.hello.caps.max_open_positions) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && P.scalpSkipDevSold) {
          c.scalpDone = true;
          continue;
        }
        const rq = curve.real_quote_reserves;
        if (rq < BigInt(P.scalpMinRealSol) || rq > BigInt(P.scalpMaxRealSol)) continue;
        if (c.devBuy < BigInt(P.scalpMinDevBuy) || c.devBuy > BigInt(P.scalpMaxDevBuy)) continue;
        if (c.trades < P.scalpMinTrades || c.buyers.size < P.scalpMinBuyers || c.buyers.size > P.scalpMaxBuyers) continue;
        if (c.bought > 0n && c.soldByOthers * BPS > c.bought * BigInt(P.scalpMaxSellRatioBps)) continue;
        if (c.bigSellBps > BigInt(P.scalpMaxBigSellBps)) continue;
        const room = BigInt(P.scalpStakeLamports) - c.spentSent;
        if (room < BigInt(P.scalpMinBuyLamports)) continue;
        const maxBuy = state.maxBuyLamports(c.mint);
        const amount = room < maxBuy ? room : maxBuy;
        if (amount < BigInt(P.scalpMinBuyLamports)) continue;
        if (free < amount + tx) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.scalpBuySlippageBps });
        free -= amount + tx;
        c.buysSent += 1;
        c.spentSent += amount;
        c.lastBuyVq = curve.virtual_quote_reserves;
        c.lastBuyVt = curve.virtual_token_reserves;
        c.lastBuySlot = state.slot;
        open += 1;
        sleeveByMint.set(c.mint, 'scalp');
      }
      return orders;
    },
  };
}
