// Mahakam Breadth Momentum — live paper bot for predicted-crypto-race-01.
//
// The race pays only the top 25 of ~900 entries and only above the cash par
// floor, so a near-cash book cannot win a paid place. This bot therefore
// trades a diversified breadth sleeve with real exposure, while keeping the
// gamma=10 variance penalty in check through diversification and hard exits:
//
//   * scan every tradable crypto spot symbol on predicted.gg (30 symbols),
//   * rank by short-horizon momentum: 2h return plus EMA(8)/EMA(32) gap on
//     15-minute Coinbase candles (predicted.gg serves no quotes by design),
//   * hold the top 5 positive-momentum symbols, equal weight, 60% gross,
//   * enter each name in 4 tranches across ticks (many fills, no single bet),
//   * profit lock at +$2,500 and equity stop at -$1,200 flatten the book,
//   * flatten everything before the window closes; final split stays cash.
//
// Spot is cash-only (no shorting), so negative-momentum names are simply not
// held. Every order carries client_order_id "mf1.<commit8>.<n>".
//
// Env: CT_API_KEY, RACE_COMMIT8 (required); PREDICTED_API_URL/CT_API_URL,
// POLL_INTERVAL_SEC (150), GROSS_FRAC (0.60), TOP_N (5), TRANCHES (4),
// PROFIT_LOCK_USD (2500), EQUITY_STOP_USD (1200),
// FLATTEN_AT_UTC (2026-12-23T11:50:00Z), SEQ_START (0), ONCE=1.

const API = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const POLL_SEC = Math.max(30, Number(process.env.POLL_INTERVAL_SEC ?? 150));
const GROSS = Math.min(0.9, Math.max(0.05, Number(process.env.GROSS_FRAC ?? 0.6)));
const TOP_N = Math.max(1, Math.min(10, Number(process.env.TOP_N ?? 5)));
const TRANCHES = Math.max(1, Math.min(8, Number(process.env.TRANCHES ?? 4)));
const PROFIT_LOCK = Number(process.env.PROFIT_LOCK_USD ?? 2500);
const EQUITY_STOP = Number(process.env.EQUITY_STOP_USD ?? 1200);
const FLATTEN_AT = Date.parse(process.env.FLATTEN_AT_UTC ?? '2026-12-23T11:50:00Z');
const START_EQUITY = 100000;
// Stablecoins and tokenized gold cannot move enough to matter; skip them.
const SKIP = new Set(['EURC-USD', 'PAXG-USD', 'SOFID-USD']);

if (!KEY) throw new Error('CT_API_KEY is required');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars of the submitted commit');

let seq = Number(process.env.SEQ_START ?? 0);
const trancheDone = new Map();
let universe = null;

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function loadUniverse() {
  if (universe) return universe;
  const symbols = [];
  let cursor = null;
  for (let page = 0; page < 30; page++) {
    const data = await api(`/v1/instruments${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    for (const item of data.items ?? []) {
      if (item.asset_class === 'crypto' && item.tradable && !SKIP.has(item.symbol)) symbols.push(item.symbol);
    }
    cursor = data.next_cursor;
    if (!data.has_more) break;
  }
  universe = symbols;
  console.log(`universe: ${symbols.length} crypto symbols`);
  return universe;
}

// Coinbase candles: [time, low, high, open, close, volume], newest first.
async function closes(symbol) {
  const res = await fetch(`https://api.exchange.coinbase.com/products/${symbol}/candles?granularity=900`, {
    headers: { accept: 'application/json', 'user-agent': 'mahakam-breadth-momentum/1.0' },
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return rows.map((r) => r[4]).reverse();
}

function ema(values, span) {
  const k = 2 / (span + 1);
  let out = values[0];
  for (const v of values.slice(1)) out = v * k + out * (1 - k);
  return out;
}

function momentumScore(series) {
  if (!series || series.length < 40) return null;
  const price = series.at(-1);
  const ret2h = price / series.at(-9) - 1;
  const ret6h = price / series.at(-25) - 1;
  const gap = (ema(series.slice(-48), 8) - ema(series.slice(-96), 32)) / price;
  // Fresh bounce after a dip scores best: weight the 2h turn most, require
  // the EMA gap to confirm, and mildly prefer names not already extended 6h.
  return { price, ret2h, ret6h, gap, score: ret2h * 2 + gap - Math.max(0, ret6h) * 0.5 };
}

async function rankUniverse() {
  const symbols = await loadUniverse();
  const ranked = [];
  for (const symbol of symbols) {
    const scored = momentumScore(await closes(symbol));
    if (scored) ranked.push({ symbol, ...scored });
    await new Promise((r) => setTimeout(r, 110)); // stay polite to Coinbase
  }
  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

async function placeOrder(order) {
  seq += 1;
  const body = { client_order_id: `mf1.${COMMIT8}.${seq}`, asset_class: 'crypto', time_in_force: 'gtc', ...order };
  const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  console.log(`[${new Date().toISOString()}] ${body.side} ${body.symbol} ${body.notional ?? body.qty} tag=${body.client_order_id} status=${accepted.order?.status}`);
  return accepted;
}

async function flatten(positions, reason) {
  for (const p of positions) {
    const qty = Number(p.qty ?? 0);
    if (Math.abs(qty) < 1e-9) continue;
    const slices = 3;
    for (let i = 0; i < slices; i++) {
      await placeOrder({ symbol: p.symbol, side: qty > 0 ? 'sell' : 'buy', type: 'market', qty: (Math.abs(qty) / slices).toFixed(8) });
    }
  }
  console.log(`flattened (${reason})`);
}

async function step() {
  const [account, posList] = await Promise.all([api('/v1/account'), api('/v1/positions')]);
  const equity = Number(account.equity);
  const positions = posList.items ?? [];
  const pnl = equity - START_EQUITY;
  console.log(`[${new Date().toISOString()}] equity=${equity.toFixed(2)} pnl=${pnl.toFixed(2)} positions=${positions.length}`);

  if (Date.now() >= FLATTEN_AT) return flatten(positions, 'window close');
  if (pnl >= PROFIT_LOCK) return flatten(positions, `profit lock +$${pnl.toFixed(2)}`);
  if (pnl <= -EQUITY_STOP) return flatten(positions, `equity stop $${pnl.toFixed(2)}`);

  const ranked = await rankUniverse();
  console.log('  top:', ranked.slice(0, 8).map((r) => `${r.symbol} ${(r.score * 100).toFixed(2)}`).join(' | '));
  const picks = ranked.filter((r) => r.score > 0).slice(0, TOP_N);
  const pickSet = new Set(picks.map((p) => p.symbol));
  const held = new Map(positions.map((p) => [p.symbol, p]));

  // Exit names that fell out of the top sleeve.
  for (const p of positions) {
    if (!pickSet.has(p.symbol) && Number(p.qty) > 0 && Number(p.market_value) > 500) {
      await placeOrder({ symbol: p.symbol, side: 'sell', type: 'market', qty: Number(p.qty).toFixed(8) });
      trancheDone.delete(p.symbol);
    }
  }

  const perName = (equity * GROSS) / Math.max(1, picks.length);
  for (const pick of picks) {
    const current = Number(held.get(pick.symbol)?.market_value ?? 0);
    const delta = perName - current;
    if (delta < equity * 0.002) continue;
    const done = trancheDone.get(pick.symbol) ?? 0;
    if (done >= TRANCHES) continue;
    const slice = Math.min(delta, perName / TRANCHES);
    if (slice < 50) continue;
    await placeOrder({ symbol: pick.symbol, side: 'buy', type: 'market', notional: slice.toFixed(2) });
    trancheDone.set(pick.symbol, done + 1);
  }
}

async function main() {
  console.log(`Mahakam Breadth Momentum: commit8=${COMMIT8} gross=${GROSS} top=${TOP_N} tranches=${TRANCHES} poll=${POLL_SEC}s flattenAt=${new Date(FLATTEN_AT).toISOString()}`);
  for (;;) {
    try {
      await step();
    } catch (err) {
      console.error(`[${new Date().toISOString()}] cycle error: ${err.message}`);
    }
    if (process.env.ONCE === '1') break;
    if (Date.now() >= FLATTEN_AT + POLL_SEC * 1000) break;
    await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
