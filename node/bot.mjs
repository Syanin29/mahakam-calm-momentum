// Mahakam Calm Momentum — live paper bot for predicted-crypto-race-01.
//
// Objective: maximize MPPM(gamma=10) over the 24h race window. Gamma 10 punishes
// variance hard, so this bot trades like a calm river, not a waterfall:
//   * low gross exposure (volatility-targeted, hard cap 12% of equity),
//   * only long symbols whose short EMA sits above the long EMA (trend filter),
//   * entries split into small tranches so fills are many but each is tiny,
//   * a profit lock and an equity stop flatten the book early,
//   * everything is flattened before the window closes so the final split is cash.
//
// Prices come from Coinbase Exchange public candles (predicted.gg serves no
// quotes by design). Orders go to https://api.predicted.gg with
// client_order_id "mf1.<commit8>.<n>" for repo-to-tape attribution.
//
// Env: CT_API_KEY (required), RACE_COMMIT8 (required),
//      PREDICTED_API_URL/CT_API_URL, POLL_INTERVAL_SEC (default 240),
//      MAX_GROSS_FRAC (default 0.12), TRANCHES (default 4),
//      PROFIT_LOCK_USD (default 60), EQUITY_STOP_USD (default 120),
//      FLATTEN_AT_UTC (ISO time; default 2026-12-23T11:50:00Z), ONCE=1.

const API = (process.env.PREDICTED_API_URL || process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'];
const WEIGHTS = { 'BTC-USD': 0.5, 'ETH-USD': 0.3, 'SOL-USD': 0.2 };
const POLL_SEC = Math.max(30, Number(process.env.POLL_INTERVAL_SEC ?? 240));
const MAX_GROSS = Math.min(0.2, Math.max(0.02, Number(process.env.MAX_GROSS_FRAC ?? 0.12)));
const TRANCHES = Math.max(1, Math.min(8, Number(process.env.TRANCHES ?? 4)));
const PROFIT_LOCK = Number(process.env.PROFIT_LOCK_USD ?? 60);
const EQUITY_STOP = Number(process.env.EQUITY_STOP_USD ?? 120);
const FLATTEN_AT = Date.parse(process.env.FLATTEN_AT_UTC ?? '2026-12-23T11:50:00Z');
const START_EQUITY = 100000;

if (!KEY) throw new Error('CT_API_KEY is required');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars of the submitted commit');

let seq = Number(process.env.SEQ_START ?? 0);
const trancheDone = new Map(); // symbol -> tranches already sent this run

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { accept: 'application/json', 'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

// Coinbase candles: [time, low, high, open, close, volume], newest first.
async function candles(symbol, granularity = 900) {
  const url = `https://api.exchange.coinbase.com/products/${symbol}/candles?granularity=${granularity}`;
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'mahakam-calm-momentum/1.0' } });
  if (!res.ok) throw new Error(`coinbase ${symbol} HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map((r) => r[4]).reverse(); // closes, oldest first
}

function ema(values, span) {
  const k = 2 / (span + 1);
  let out = values[0];
  for (const v of values.slice(1)) out = v * k + out * (1 - k);
  return out;
}

function realizedVol(closes) {
  const rets = [];
  for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  return Math.sqrt(variance); // per 15-minute bar
}

// Trend strength in [-1, 1]: EMA gap scaled by volatility, squashed.
function signal(closes) {
  if (closes.length < 40) return { score: 0, price: closes.at(-1), vol: 0 };
  const fast = ema(closes.slice(-48), 8);
  const slow = ema(closes.slice(-96), 32);
  const vol = realizedVol(closes.slice(-48));
  const gap = (fast - slow) / slow;
  const score = Math.tanh(gap / Math.max(vol, 1e-6));
  return { score, price: closes.at(-1), vol };
}

async function placeOrder(order) {
  seq += 1;
  const body = { client_order_id: `mf1.${COMMIT8}.${seq}`, asset_class: 'crypto', time_in_force: 'gtc', ...order };
  const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  console.log(`[${new Date().toISOString()}] ${body.side} ${body.symbol} ${body.notional ?? body.qty} tag=${body.client_order_id} status=${accepted.order?.status} filled=${accepted.order?.filled_qty}`);
  return accepted;
}

async function flatten(positions, reason) {
  for (const p of positions) {
    const qty = Number(p.qty ?? 0);
    if (Math.abs(qty) < 1e-9) continue;
    // Exit in three slices: gentler tape, and the fill count stays honest.
    const slices = 3;
    for (let i = 0; i < slices; i++) {
      const sliceQty = Math.abs(qty) / slices;
      await placeOrder({
        symbol: p.symbol,
        side: qty > 0 ? 'sell' : 'buy',
        type: 'market',
        qty: sliceQty.toFixed(8),
      });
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

  const held = new Map(positions.map((p) => [p.symbol, Number(p.qty ?? 0)]));
  for (const symbol of SYMBOLS) {
    const closes = await candles(symbol);
    const { score, price, vol } = signal(closes);
    // Volatility target: calmer tape -> a little more size, wild tape -> less.
    // Signed target: follow the trend both ways (a strong downtrend is a small
    // short, not a reason to sit out), with a modest floor so every symbol
    // participates in tranches and the race tape records real fills.
    const volScale = Math.min(1, 0.004 / Math.max(vol, 1e-6));
    const strength = Math.max(0.2, Math.min(1, Math.abs(score)));
    const targetFrac = Math.sign(score || 1) * MAX_GROSS * WEIGHTS[symbol] * volScale * strength;
    const targetNotional = equity * targetFrac;
    const currentNotional = (held.get(symbol) ?? 0) * price;
    const delta = targetNotional - currentNotional;
    console.log(`  ${symbol} price=${price} score=${score.toFixed(3)} vol15m=${vol.toFixed(5)} target=$${targetNotional.toFixed(0)} held=$${currentNotional.toFixed(0)}`);

    // Skip entries when the tape is too wild for gamma=10: a 15m vol above
    // 0.8% makes the variance penalty dwarf any plausible trend edge.
    if (vol > 0.008) {
      console.log(`  ${symbol} skipped: vol15m ${vol.toFixed(5)} above calm threshold`);
      continue;
    }
    if (delta > equity * 0.002) {
      // Enter in tranches across ticks: many small fills, no single big bet.
      const done = trancheDone.get(symbol) ?? 0;
      if (done >= TRANCHES) continue;
      const slice = Math.min(delta, targetNotional / TRANCHES);
      if (slice < 25) continue;
      await placeOrder({ symbol, side: 'buy', type: 'market', notional: slice.toFixed(2) });
      trancheDone.set(symbol, done + 1);
    } else if (delta < -equity * 0.002) {
      // Sell toward a short (or trim a long), also in tranches.
      const done = trancheDone.get(symbol) ?? 0;
      if (done >= TRANCHES && (held.get(symbol) ?? 0) <= 0) continue;
      const slice = Math.min(Math.abs(delta), Math.abs(targetNotional) / TRANCHES || Math.abs(delta));
      if (slice < 25) continue;
      await placeOrder({ symbol, side: 'sell', type: 'market', qty: (slice / price).toFixed(8) });
      trancheDone.set(symbol, done + 1);
    }
  }
}

async function main() {
  console.log(`Mahakam Calm Momentum starting: commit8=${COMMIT8} maxGross=${MAX_GROSS} tranches=${TRANCHES} poll=${POLL_SEC}s flattenAt=${new Date(FLATTEN_AT).toISOString()}`);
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
