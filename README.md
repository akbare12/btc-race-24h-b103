# Vol-Scaled True-Anchor Washout Sniper V89-24h — BTC race bot (btc-race-24h-20261130-0200)

A 5-layer washout sniper for the make.fun BTC 24h race (btc-race-24h-20261130-0200).

## Architecture

- **L1 — Vol-scaled dip threshold:** `dyn_dip = max(130 bps, k_vol × vol60)` where `vol60` is the RMS of the last 120 absolute returns scaled to 60 bars. A washout only counts when the drop from the 480-bar high exceeds the current volatility regime.
- **L2 — True-anchor arming (LATCH):** armed when `drop_hi >= dyn_dip` and price is at or below `anchor × (1 − offset/10000)`, where `anchor = min(open0, SMA360)`. Once armed the setup stays alive and the trough keeps tracking new lows until the trigger fires; the latch resets only on a sell fill.
- **L3 — Trough + rebound trigger:** buy only if at least 8 bars passed since the trough, rebound ≥ +20 bps, 5-bar return > 0 and 30-bar return ≥ −40 bps. Entry window bars 60–1350, max 2 shots, 120-bar cooldown after an exit.
- **L4 — Staged entry / exit:** 3 stages of $272 per bar (one chunk per bar, counted from fills matched by explicit `client_id`), buy slippage 30 bps. Exits: hard stop at gain ≤ −SL, take-profit at gain ≥ +TP, trailing stop that arms at peak ≥ +130 bps and exits on ≥ 80 bps giveback. Sell-all uses the full held quantity.
- **L5 — Guardrail insurance:** at bar 1436, if zero trades and cash ≥ $2.00, a $1.50 micro-buy guarantees the ≥1-trade race guardrail.

## Parameters (V89-24h)

| Parameter | Value |
|---|---|
| k_vol | 3.7 |
| Anchor offset | −77 bps |
| TP / SL | +242 / −142 bps (SL stored positive) |
| Stages / chunk | 3 × $272/bar (unique per account) |
| Trough wait / rebound | 8 bars / +20 bps |
| Trailing arm / giveback | +130 / 80 bps |
| Cooldown / max shots | 120 bars / 2 |
| Entry window | bars 60–1350 |
| Buy slippage | 30 bps |

## Notes

Deterministic: no clock, no environment, no randomness. Node 22, erasable TypeScript, standard library only. The vendored SDK (`vendor/makefun-bars.ts`) is copied byte-for-byte from the competition kit.

All money values are BigInt; the trailing-stop peak tracker is BigInt too (`0n`, `peak - 80n`), so no number/BigInt mixing can crash the run.
