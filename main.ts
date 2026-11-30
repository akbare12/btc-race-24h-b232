import { runBars } from './vendor/makefun-bars.ts';
/* Vol-Scaled True-Anchor Washout Sniper V214-24h — BTC race 24h, chunk $143/bar, k_vol 3.8, anchor -79, TP +248, SL 145, stages 3, trough 8, rebound +20, trailing +130/80, cooldown 120, window 60-1350, buy slip 30 */
let SYM = 'CBBTC';
const CHUNK = 143000000n, MICRO = 1500000n, K_VOL = 3.8, ANCH_OFF = -79, TP = 248n, SL = 145n, STAGES = 3, TROUGH_WAIT = 8, REBOUND = 20, TRAIL_ARM = 130n, TRAIL_GIVE = 80n, COOL = 120, WIN_LO = 60, WIN_HI = 1350, BUY_SLIP = 30, SELL_SLIP = 100, INS_BAR = 1436;
const closes: number[] = [], opens: number[] = [];
let armed = false, trough: number | null = null, troughBar = -1, triggerBar = -1, stage1SentBar = -1, stagesSent = 0, stagesFilled = 0, shots = 0, lastShotBar = -10000, filledTrades = 0, insuranceSent = false, exitSent = false, pendingExit = false, prevHolding = false;
let peak = 0n;
const pending = new Map<string, number>(), attempts = new Map<number, number>();
function sma(n: number): number { const k = Math.min(360, closes.length), s = closes.slice(closes.length - k).reduce((a, b) => a + b, 0); return s / k; }
function maxClose(n: number): number { const k = Math.min(480, closes.length); let m = 0; for (let j = closes.length - k; j < closes.length; j++) if (closes[j] > m) m = closes[j]; return m; }
function vol60(): number { const k = Math.min(120, closes.length - 1); let ss = 0; for (let j = closes.length - k; j < closes.length; j++) { const r = Math.abs(closes[j] - closes[j - 1]) / closes[j - 1] * 10000; ss += r * r; } return Math.sqrt(ss / k) * Math.sqrt(60); }
await runBars({
  onHello(state) { const s = state.hello.symbols[0]; if (s) SYM = s.symbol; },
  onBatch(state, batch) {
    const i = state.seq - state.warmupBars, bar = batch.bars.find((b) => b.symbol === SYM);
    if (bar) { closes.push(Number(BigInt(bar.c))); opens.push(Number(BigInt(bar.o))); }
    if (state.warmingUp || !bar) return [];
    for (const f of batch.fills) {
      if (f.status === 'filled') {
        filledTrades++;
        if (f.client_id.startsWith('c') && pending.has(f.client_id)) { pending.delete(f.client_id); stagesFilled++; }
        if (f.client_id.startsWith('x')) { peak = 0n; armed = false; trough = null; stagesSent = 0; stagesFilled = 0; exitSent = false; pendingExit = false; pending.clear(); }
      } else if (f.status === 'rejected') {
        if (pending.has(f.client_id)) pending.delete(f.client_id);
        if (f.client_id.startsWith('x')) { exitSent = false; pendingExit = false; }
      }
    }
    const n = closes.length;
    if (n < 50) return [];
    const c = closes[n - 1], held = state.positions.get(SYM);
    let holding = held != null && held.qty > 0n;
    if (holding && !prevHolding) peak = 0n;
    prevHolding = holding;
    if (holding && held != null) { const val = state.value(SYM, held.qty); if (val < 1000000n) { holding = false; armed = false; trough = null; stagesSent = 0; stagesFilled = 0; pending.clear(); return [{ side: 'sell', client_id: `d${i}`, symbol: SYM, qty: held.qty, max_slippage_bps: SELL_SLIP }]; } }
    if (i === INS_BAR && filledTrades === 0 && !insuranceSent && !holding && state.cash >= 2000000n) { insuranceSent = true; return [{ side: 'buy', client_id: 'ins1436', symbol: SYM, notional_quote_units: MICRO, max_slippage_bps: BUY_SLIP }]; }
    if (holding && held != null && held.cost > 0n) {
      const val = state.value(SYM, held.qty), gain = (val - held.cost) * 10000n / held.cost;
      if (gain <= -SL || gain >= TP || (peak >= TRAIL_ARM && peak - gain >= TRAIL_GIVE)) { exitSent = true; pendingExit = true; return [{ side: 'sell', client_id: `x${i}`, symbol: SYM, qty: held.qty, max_slippage_bps: SELL_SLIP }]; }
      if (gain > peak) peak = gain;
    }
    const coolOk = shots === 0 || i - lastShotBar >= COOL, inWin = i >= WIN_LO && i <= WIN_HI;
    if (!armed && !holding && inWin && shots < 2 && coolOk) {
      const anchor = Math.min(opens[0], sma(n)), dynDip = Math.max(130, K_VOL * vol60()), dropHi = (1 - c / maxClose(n)) * 10000;
      if (dropHi >= dynDip && c <= anchor * (10000 - ANCH_OFF) / 10000) { armed = true; trough = c; troughBar = i; }
    }
    if (armed && trough != null && c < trough) { trough = c; troughBar = i; }
    if (armed && !holding && !exitSent && !pendingExit && inWin && shots < 2 && coolOk && trough != null) {
      if (stagesSent === 0) {
        const r5 = (c - closes[n - 6]) / closes[n - 6] * 10000, r30 = (c - closes[n - 31]) / closes[n - 31] * 10000, reb = (c - trough) / trough * 10000;
        if (i - troughBar >= TROUGH_WAIT && reb >= REBOUND && r5 > 0 && r30 >= -40 && state.cash >= CHUNK) {
          stagesSent = 1; stage1SentBar = i; triggerBar = i; shots++; lastShotBar = i; attempts.set(1, 1); pending.set(`c${i}s1a1`, 1);
          return [{ side: 'buy', client_id: `c${i}s1a1`, symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: BUY_SLIP }];
        }
      } else if (stagesSent >= 1 && stagesFilled === 0 && i - stage1SentBar > 10) { armed = false; trough = null; stagesSent = 0; stagesFilled = 0; pending.clear(); }
      else if (stagesSent < STAGES && stagesFilled === stagesSent && state.cash >= CHUNK) {
        const ns = stagesSent + 1; stagesSent = ns; attempts.set(ns, 1); pending.set(`c${triggerBar}s${ns}a1`, ns);
        return [{ side: 'buy', client_id: `c${triggerBar}s${ns}a1`, symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: BUY_SLIP }];
      } else if (stagesSent < STAGES && stagesFilled < stagesSent && i - triggerBar <= 10 && state.cash >= CHUNK) {
        const st = stagesSent, at = (attempts.get(st) ?? 1) + 1; attempts.set(st, at); pending.set(`c${triggerBar}s${st}a${at}`, st);
        return [{ side: 'buy', client_id: `c${triggerBar}s${st}a${at}`, symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: BUY_SLIP }];
      } else if (stagesSent >= 2 && stagesFilled < stagesSent && i - triggerBar > 10) { armed = false; trough = null; }
    }
    return [];
  },
});
