// BTC Ledger bot: trend-following across ETH, SOL and RAY quoted in BTC.
//
// One JSON candle line in on stdin, one JSON decision line out on stdout,
// for every line, until end of input. The bot never sees its balance, so it
// keeps its own exact ledger (BigInt, mirroring the market rules): pending
// orders fill at the open of the asset's next candle, which the bot reads
// when that candle's line arrives; orders whose asset has no candle at the
// next step are dropped as the market drops them.
//
// Strategy (see STRATEGY.md for the plain-words version):
//   - Per asset, a fast (12-step) and a slow (48-step) exponential average
//     of the log close. The asset is "in trend" while the fast average sits
//     more than 0.4% (in log points) above the slow one.
//   - A buy arms on the step the trend turns on and fires once the trend
//     has held for 3 consecutive steps, sized at 30% of total holdings
//     (less when free BTC is tight, never under the 20% minimum trade).
//   - A position is sold whole when the trend turns off.
//   - Drawdown brake: while total holdings sit more than 2% under their
//     peak, no new buys for 24 steps (6 hours); open positions still exit
//     by the trend rule, so the brake never panic-sells.
//   - After selling an asset, 16 steps (4 hours) pass before it can be
//     bought again. The first 24 steps are warm-up: indicators only.
//
// Deterministic: no randomness, no clock, no network, no files. The same
// lines always give the same decisions.

const FAST = 12; // fast EMA length, steps (15 min each)
const SLOW = 48; // slow EMA length, steps
const ENTRY_GAP = 0.004; // log points fast must lead slow by to be in trend
const CONFIRM = 3; // consecutive in-trend steps before a buy fires
const BUY_PCT = 30; // target position size, percent of total holdings
const BRAKE = 0.02; // drawdown from peak that blocks new buys
const COOLDOWN = 24; // steps new buys stay blocked after the brake trips
const REENTRY = 16; // steps after a sale before the asset can be re-bought
const WARMUP = 24; // steps of indicator warm-up before any trade

const START = 10n ** 12n; // 1 BTC in pBTC
const QTY_PER_UNIT = 10n ** 12n;
const FEE_BPS = 30n;
const BPS = 10_000n;
const value = (qty, price) => (qty * price) / QTY_PER_UNIT;
const afterFee = (x) => (x * (BPS - FEE_BPS)) / BPS;

const ALPHA_FAST = 2 / (FAST + 1);
const ALPHA_SLOW = 2 / (SLOW + 1);

// ---- own ledger (mirrors the market: fills at next open, 0.3% fee) ----
let btc = START;
const qty = new Map(); // asset -> quantity held (10^-12 units)
const latest = new Map(); // asset -> latest close (pBTC per unit)
let pending = []; // {asset, side, amount, decidedStep}; buy amount = spend, sell amount = quantity
let peak = START;
let cooldownUntil = -1;
let stepIdx = 0;
let firstT = null; // close time of the first line seen; steps are 15 minutes

// ---- per-asset indicator state ----
const ind = new Map();
function indicator(asset) {
  let s = ind.get(asset);
  if (!s) {
    s = { emaF: null, emaS: null, inTrend: false, trendRun: 0, armed: false, lastSellStep: -1e9, count: 0 };
    ind.set(asset, s);
  }
  return s;
}

function equity() {
  let e = btc;
  for (const [a, q] of qty) {
    if (q > 0n && latest.has(a)) e += value(q, latest.get(a));
  }
  return e;
}

function pendingBuyTotal() {
  let s = 0n;
  for (const p of pending) if (p.side === 'buy') s += p.amount;
  return s;
}

// Settle this asset's order from the previous step at this candle's open,
// exactly as the market fills it. Orders decided two or more steps ago
// whose asset never sent the next candle were rejected by the market:
// drop them without touching the ledger.
function settle(asset, open) {
  const keep = [];
  for (const p of pending) {
    if (p.asset === asset && p.decidedStep === stepIdx - 1) {
      if (p.side === 'buy') {
        const q = (afterFee(p.amount) * QTY_PER_UNIT) / open;
        if (q > 0n) {
          btc -= p.amount;
          qty.set(asset, (qty.get(asset) ?? 0n) + q);
        }
      } else {
        const gross = value(p.amount, open);
        btc += afterFee(gross);
        qty.set(asset, (qty.get(asset) ?? 0n) - p.amount);
      }
    } else if (p.decidedStep >= stepIdx - 1) {
      keep.push(p);
    }
    // older: rejected by the market (no candle at the next step); forget it
  }
  pending = keep;
}

function decide(cd) {
  const asset = cd.asset;
  const open = BigInt(cd.open);
  const close = BigInt(cd.close);
  settle(asset, open);
  latest.set(asset, close);

  const s = indicator(asset);
  const lc = Math.log(Number(close) / 1e12);
  s.count += 1;
  if (s.emaF === null) {
    s.emaF = lc;
    s.emaS = lc;
  } else {
    s.emaF = lc * ALPHA_FAST + s.emaF * (1 - ALPHA_FAST);
    s.emaS = lc * ALPHA_SLOW + s.emaS * (1 - ALPHA_SLOW);
  }
  const trend = s.emaF - s.emaS > ENTRY_GAP;
  if (trend && !s.inTrend) s.armed = true;
  if (!trend) s.armed = false;
  s.trendRun = trend ? s.trendRun + 1 : 0;
  s.inTrend = trend;

  const e = equity();
  if (e > peak) peak = e;
  if (Number(e) < Number(peak) * (1 - BRAKE)) {
    // Drawdown brake: block new buys; open positions exit by trend only.
    if (stepIdx + COOLDOWN > cooldownUntil) cooldownUntil = stepIdx + COOLDOWN;
    return { action: 'hold' };
  }
  if (s.count < WARMUP) return { action: 'hold' };
  if (stepIdx <= cooldownUntil) return { action: 'hold' };

  const heldQty = qty.get(asset) ?? 0n;
  const buyWaiting = pending.some((p) => p.asset === asset && p.side === 'buy');
  const held = heldQty > 0n || buyWaiting;

  if (!held && s.armed && s.trendRun >= CONFIRM) {
    if (stepIdx - s.lastSellStep < REENTRY) return { action: 'hold' };
    // Size against free BTC (balance less buys still waiting to fill),
    // with a 2-point margin so the market's own sizing never rejects it.
    const free = btc - pendingBuyTotal();
    const maxPct = Math.floor((Number(free) / Number(e)) * 100) - 2;
    const pct = Math.min(BUY_PCT, maxPct);
    if (pct < 20) return { action: 'hold' };
    const spend = (e * BigInt(pct)) / 100n;
    pending.push({ asset, side: 'buy', amount: spend, decidedStep: stepIdx });
    s.armed = false;
    return { action: 'buy', pct };
  }
  if (held && !trend && heldQty > 0n) {
    pending.push({ asset, side: 'sell', amount: heldQty, decidedStep: stepIdx });
    s.lastSellStep = stepIdx;
    return { action: 'sell', pct: 100 };
  }
  return { action: 'hold' };
}

function answer(line) {
  let decision = { action: 'hold' };
  try {
    const cd = JSON.parse(line);
    if (cd && typeof cd.asset === 'string' && typeof cd.t === 'number') {
      // Steps are counted from the clock, not from line arrivals, so a
      // step with no candles still advances the count and orders decided
      // before it are dropped as the market drops them.
      if (firstT === null) firstT = cd.t;
      stepIdx = Math.round((cd.t - firstT) / 900_000);
      decision = decide(cd);
    }
  } catch {
    decision = { action: 'hold' };
  }
  process.stdout.write(JSON.stringify(decision) + '\n');
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let i;
  while ((i = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, i);
    buffer = buffer.slice(i + 1);
    if (line.trim() !== '') answer(line);
  }
});
process.stdin.on('end', () => {
  if (buffer.trim() !== '') answer(buffer);
  buffer = '';
});
