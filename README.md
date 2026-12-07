# # LeafPulse OBD

A fast-refresh, self-healing battery and charging HUD for the 2011-2012 Nissan Leaf (ZE0). Built to fix ELM327 Bluetooth/Wi-Fi freeze bugs and give drivers real-world range and charging times.

## Why LeafPulse?
- **Never Freezes:** Uses hardware CAN masking (`AT CRA 7BB`), explicit Flow Control (`AT CFC1`), and automatic `AT PC` buffer flushes so cheap ELM327 dongles recover in under 1 second without force-closing apps.
- **True Charging Time vs. Dash Guess:** Accounts for real degraded pack capacity (SOH), cold/hot battery thermal throttling, internal resistance (`Hx`), and top-end cell balancing.
- **Touch-Scrubbing 96-Cell Array:** Slide your finger across all 96 cell bars to inspect individual mV readings with haptic feedback.
- **Zero-Restart Mode Switcher:** Toggle between `Live OBD`, `Demo Drive`, and `Demo Charge` directly from the phone UI.

## Quick Start

### Test on your phone or computer (no car needed)
```bash
python3 leaf_pulse_server.py --start-mode charge
