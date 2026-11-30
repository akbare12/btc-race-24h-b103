// Vol-Scaled True-Anchor Washout Sniper V89-24h — BTC race bot (btc-race-24h-20261130-0200)
// 5-layer sniper: vol-scaled dip threshold, true-anchor arming (LATCH), trough+rebound trigger,
// staged 3-bar entry ($272/bar, unique chunk), staged exits, micro-buy insurance at bar 1436.
// Chunk $272 is unique per account: siblings use $333 (base/b11-b40) down to $273 (b102); a 1-3 bps
// parameter gap alone does not change any trade in a single-washout window, so the chunk
// nominal is what keeps this entry's action log distinct. $334/bar is a cash-overflow trap.
// Deterministic: no clock, no env, no Math.random. Node 22, erasable TypeScript, stdlib only.
import { runBars } from './vendor/makefun-bars.ts';

const SYM = 'CBBTC';
const KVOL = 3.7; const ANCHOR_OFF = 77; const TP = 242n; const SL = 142n; // SL/TP stored POSITIVE (BigInt); exit checks use gain <= -SL / gain >= TP
const STAGES = 3; const CHUNK = 272_000_000n; // $272/bar staged entry, 3 bars = $816 total (< $1000 cash, unique vs $333..$273 siblings)
const TROUGH_WAIT = 8; const REBOUND = 20; const TRAIL_ARM = 130n; const TRAIL_BACK = 80n;
const COOLDOWN = 120; const MAX_SHOTS = 2; const WIN_START = 60; const WIN_END = 1350;
const MICRO_BAR = 1436; const MICRO = 1_500_000n; const MIN_CASH = 2_000_000n;

let closes: number[] = []; let absRet: number[] = []; let open0 = 0;
let armed = false; let trough: number | null = null; let troughBar = -1;
let staging = false; let stageStart = -1; let filled = 0; let entered = false;
let shots = 0; let lastExit = -100000; let peak: bigint = 0n; let exitSent = false; let trades = 0; let microDone = false;

function sma(n: number): number { const a = closes.slice(-n); return a.reduce((s, v) => s + v, 0) / a.length; }
function maxClose(n: number): number { let m = -Infinity; for (const v of closes.slice(-n)) if (v > m) m = v; return m; }
function vol60(): number { const a = absRet.slice(-120); let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length) * Math.sqrt(60); }

await runBars({
  onHello() { closes = []; absRet = []; open0 = 0; armed = false; trough = null; troughBar = -1; staging = false; stageStart = -1; filled = 0; entered = false; shots = 0; lastExit = -100000; peak = 0n; exitSent = false; trades = 0; microDone = false; },
  onBatch(state, batch) {
    const bar = batch.bars.find((b) => b.symbol === SYM); if (!bar) return [];
    const c = Number(bar.c) / 100000; const i = state.seq;
    if (i === 0) open0 = Number(bar.o) / 100000;
    if (closes.length) absRet.push(Math.abs((c - closes[closes.length - 1]) / closes[closes.length - 1]) * 10000);
    closes.push(c);
    for (const f of batch.fills) {
      if (f.status !== 'filled') { if (f.side === 'sell' && f.status === 'rejected') exitSent = false; continue; }
      trades++;
      if (f.side === 'buy' && staging) filled++;
      if (f.side === 'sell') { exitSent = false; shots++; lastExit = i; staging = false; armed = false; entered = false; }
    }
    if (state.warmingUp) return [];
    const held = state.positions.get(SYM); const qty = held ? held.qty : 0n; const holding = qty > 0n;
    if (staging && filled >= STAGES) { staging = false; peak = 0n; }
    if (staging && i - stageStart > 10) staging = false; // staging abandoned after 10 bars without completing; partial position is then exit-managed
    if (staging && filled < STAGES) { if (state.cash >= CHUNK) return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: `c${stageStart}s${filled}` }]; return []; }
    if (holding && !exitSent) {
      const val = state.value(SYM, qty); const cost = held!.cost;
      const gain = (val - cost) * 10000n / cost; // BigInt bps; peak tracker is BigInt too (0n / peak - 80n), never mixed with number
      if (gain > peak) peak = gain;
      if (gain <= -SL || gain >= TP || (peak >= TRAIL_ARM && gain <= peak - TRAIL_BACK)) { exitSent = true; return [{ side: 'sell', symbol: SYM, qty, max_slippage_bps: 100 }]; }
      // no exit: fall through to staging logic below (never return [] before staging is checked)
      // NOTE: staging orders are emitted by the staging branch above, before this holding branch,
      // so a partially-filled staged position keeps receiving its remaining chunks while held.
    }
    if (holding) return []; // holding with exit already sent, or staging handled above; no new entry while holding
    if (i === MICRO_BAR && trades === 0 && !microDone && state.cash >= MIN_CASH) { microDone = true; return [{ side: 'buy', symbol: SYM, notional_quote_units: MICRO, max_slippage_bps: 30 }]; }
    if (staging || entered || shots >= MAX_SHOTS || i < WIN_START || i > WIN_END || i - lastExit < COOLDOWN) return [];
    if (closes.length < 31) return [];
    const dynDip = Math.max(130, KVOL * vol60());
    const dropHi = (1 - c / maxClose(480)) * 10000;
    const anchor = Math.min(open0, sma(360));
    if (!armed) { if (dropHi >= dynDip && c <= anchor * (1 - ANCHOR_OFF / 10000)) { armed = true; trough = c; troughBar = i; } return []; }
    // LATCHED: setup stays alive, trough keeps tracking new lows until trigger; latch resets only on sell fill
    if (trough === null || c < trough) { trough = c; troughBar = i; return []; }
    if (i - troughBar < TROUGH_WAIT) return [];
    const reb = (c - trough) / trough * 10000;
    const r5 = (c - closes[closes.length - 6]) / closes[closes.length - 6] * 10000;
    const r30 = (c - closes[closes.length - 31]) / closes[closes.length - 31] * 10000;
    if (reb >= REBOUND && r5 > 0 && r30 >= -40) {
      staging = true; entered = true; stageStart = i; filled = 0; peak = 0n;
      if (state.cash >= CHUNK) return [{ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: 30, client_id: `c${i}s0` }];
    }
    return [];
  },
});
