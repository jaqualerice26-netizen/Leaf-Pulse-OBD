# LeafMind Conscious Core v12.0 — Handoff & Context Strategy

See [ai/consciousness.js](./ai/consciousness.js), [ai/decision-cortex.js](./ai/decision-cortex.js), [ai/humanizer.js](./ai/humanizer.js), [ai/reasoner.js](./ai/reasoner.js), [ai/local-llm-wasm.js](./ai/local-llm-wasm.js), [ai/web-grounder.js](./ai/web-grounder.js), and [ai/brain.js](./ai/brain.js).

## Quick Verification
```bash
npm run sync:www && npm test
npx cap copy android && ./android/gradlew -p android assembleDebug --offline
```

## Architecture Summary (Within 200 MB Envelope)
- `ai/consciousness.js` — Situational, motion (`parked` / `climbing_grade` / `braking_regen` / `charging`), physiological (`SOH`, `spread`, `12V`), and human affect (`curious_enthusiast`, `social_checkin`, `frustrated`, `decision_seeking`, `urgent`) appraisal.
- `ai/decision-cortex.js` — Expected-Utility, Conformal CVaR, and Bayesian decision models (`GO`/`ADJUST_SPEED`/`CHARGE_FIRST`, `SOLID_BUY`/`WALK_AWAY`, `CHARGE_OR_SWAP_12V_SOON`) that beat LLMs cheaply on judgment & calculations.
- `ai/reasoner.js` — Multi-turn subsystem power-rail resolver (`seat_heaters` -> `12V via HV DC-DC`) & live-pack chemistry (`ze0_24` LMO/NCA).
- `ai/humanizer.js` — Natural human voice synthesis + `buildGgfSystemPrompt()` bridge.
- `ai/local-llm-wasm.js` — Optional quantized GGUF model slots inside 200 MB (`SmolLM2-135M-Instruct-Q4_K_M` 100.6 MB / `Q8_0` 138.1 MB).
- `ai/web-grounder.js` — Live `ONLINE` pill (`Wiki + DDG + NHTSA` via `CapacitorHttp`) + auto-reconnect + 10 MB persistent learned cache.

## Extending Context Inexpensively Across Sessions
1. Keep a concise repo map (`node -e` or `rg -n "^export " ai/ js/`) so new sessions read `< 800` tokens before acting.
2. Lock strict scope in prompts ("only edit `ai/*`; preserve `js/ble-transport.js` and `js/decoders.js`").
3. Pair every behavior change with a fast Node assertion in `tests/*.test.mjs`.
4. Store domain specs in `ai/kb/*.json` rather than repeating them in chat.
5. Start fresh sessions cleanly after each milestone using this handoff file.
