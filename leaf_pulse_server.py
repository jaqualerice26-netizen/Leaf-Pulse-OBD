#!/usr/bin/env python3
"""
LeafPulse v5.1: Self-Healing EV Charging & Battery Health HUD for 2011-2012 Nissan Leaf.
- Hot-swappable modes from the mobile HUD: Live OBD | Demo Drive | Demo Charge
- Explicit CAN Flow Control (AT CFC1) for reliable 96-cell reads on v1.5 ELM327 clones
- Multi-variable charging model (SOH capacity, pack temp, Hx resistance, CV taper, balancing)
"""

import argparse
import json
import math
import random
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    import serial
except ImportError:
    serial = None

LBC_REQ_ID = "79B"
LBC_RESP_ID = "7BB"
GROUP_SOH_HX_SOC = "2101"
GROUP_CELL_VOLTS = "2102"
GROUP_PACK_TEMPS = "2104"

STATE_LOCK = threading.Lock()
ACTIVE_SOURCE = "live"  # "live", "drive", or "charge"
MODE_CHANGED_EVENT = threading.Event()
FORCE_RESET_EVENT = threading.Event()

LATEST_TELEMETRY = {
    "source": "live",
    "status": "CONNECTING",
    "mode": "DRIVE",
    "hz": 0.0,
    "volts": 0.0,
    "amps": 0.0,
    "kw": 0.0,
    "soc": 0.0,
    "soh": 0.0,
    "hx": 0.0,
    "ah": 0.0,
    "usable_kwh": 0.0,
    "true_miles_mild": 0.0,
    "true_miles_winter": 0.0,
    "charge_type": "Idle",
    "min_to_80": 0,
    "min_to_100": 0,
    "dash_min_to_100": 0,
    "charge_bottleneck": "Not plugged in",
    "health_grade": "Scanning...",
    "health_summary": "Waiting for battery controller...",
    "temps_c": [],
    "avg_temp_f": 0,
    "cells_mv": [],
    "v_min": 0,
    "v_max": 0,
    "v_avg": 0,
    "delta_mv": 0,
    "weakest_cell": 0,
    "recoveries": 0,
}


class ELMTransport:
    def __init__(self, host=None, port=35000, serial_port=None, baud=38400, timeout=0.6):
        self.host = host
        self.port = port
        self.serial_port = serial_port
        self.baud = baud
        self.timeout = timeout
        self.sock = None
        self.ser = None

    def connect(self):
        self.close()
        if self.serial_port:
            if serial is None:
                raise RuntimeError("Install pyserial (`pip install pyserial`) for Bluetooth serial.")
            self.ser = serial.Serial(self.serial_port, self.baud, timeout=self.timeout, write_timeout=self.timeout)
        else:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            self.sock.settimeout(self.timeout)
            self.sock.connect((self.host, self.port))
        self.init_can()

    def close(self):
        for h in (self.sock, self.ser):
            if h:
                try:
                    h.close()
                except Exception:
                    pass
        self.sock = None
        self.ser = None

    def send_raw(self, cmd):
        raw_bytes = (cmd + "\r").encode("ascii")
        buf = bytearray()
        deadline = time.monotonic() + self.timeout
        if self.ser:
            self.ser.reset_input_buffer()
            self.ser.write(raw_bytes)
            while time.monotonic() < deadline:
                chunk = self.ser.read(self.ser.in_waiting or 1)
                if chunk:
                    buf.extend(chunk)
                    if b">" in buf:
                        break
            if b">" not in buf:
                raise TimeoutError(f"Serial hung on {cmd}")
        else:
            self.sock.sendall(raw_bytes)
            while time.monotonic() < deadline:
                try:
                    chunk = self.sock.recv(512)
                    if not chunk:
                        raise ConnectionError("Dongle disconnected")
                    buf.extend(chunk)
                    if b">" in buf:
                        break
                except socket.timeout:
                    raise TimeoutError(f"TCP hung on {cmd}")
        return buf.decode("ascii", errors="ignore").replace(">", "").strip()

    def init_can(self):
        for c in (
            "AT PC",
            "AT WS",
            "AT E0",
            "AT L0",
            "AT S0",
            "AT H1",
            "AT SP 6",
            f"AT SH {LBC_REQ_ID}",
            f"AT CRA {LBC_RESP_ID}",
            "AT CFC1",
            f"AT FC SH {LBC_REQ_ID}",
            "AT FC SD 30 00 00",
            "AT FC SM 1",
            "AT ST 19",
        ):
            self.send_raw(c)

    def query_lbc(self, pid):
        try:
            resp = self.send_raw(pid)
            if not resp or any(e in resp for e in ("NO DATA", "ERROR", "BUFFER FULL", "?")):
                raise ValueError(resp)
            return resp.splitlines()
        except Exception:
            try:
                self.send_raw("AT PC")
            except Exception:
                pass
            return []


def parse_isotp(lines):
    payload = bytearray()
    for line in lines:
        line = line.strip()
        if not line.startswith(LBC_RESP_ID) or len(line) < 5:
            continue
        hex_data = line[3:]
        try:
            pci = int(hex_data[0], 16)
            if pci == 0:
                payload.extend(bytes.fromhex(hex_data[2:]))
            elif pci == 1:
                payload.extend(bytes.fromhex(hex_data[4:]))
            elif pci == 2:
                payload.extend(bytes.fromhex(hex_data[2:]))
        except ValueError:
            continue
    return payload


def decode_group_01(p):
    if len(p) < 36 or p[0] != 0x61 or p[1] != 0x01:
        return None
    d = p[2:]
    raw_i = int.from_bytes(d[0:4], "big", signed=True)
    amps = round(raw_i / 1024.0, 1)
    volts = round(int.from_bytes(d[20:22], "big") * 0.5, 1)
    hx = round(int.from_bytes(d[26:28], "big") * 0.025, 1)
    soc = round(int.from_bytes(d[30:33], "big") / 10000.0, 1)
    ah = round(int.from_bytes(d[33:36], "big") / 10000.0, 2)
    soh = round((ah / 66.25) * 100.0, 1)
    kw = round((volts * abs(amps)) / 1000.0, 2)
    return {"volts": volts, "amps": amps, "kw": kw, "soc": soc, "soh": soh, "hx": hx, "ah": ah}


def decode_cells(p):
    if len(p) < 194 or p[0] != 0x61 or p[1] != 0x02:
        return []
    d = p[2:194]
    return [int.from_bytes(d[i:i + 2], "big") for i in range(0, 192, 2)]


def decode_temps(p):
    if len(p) < 14 or p[0] != 0x61 or p[1] != 0x04:
        return []
    d = p[2:]
    return [d[i] - 256 if d[i] > 127 else d[i] for i in (2, 5, 8, 11) if i < len(d)]


def estimate_true_charging(stats, cells, temps_c):
    soc = stats["soc"]
    soh = stats["soh"]
    hx = max(stats["hx"], 15.0)
    live_kw = max(stats["kw"], 0.4)
    v_min, v_max = min(cells), max(cells)
    delta_mv = v_max - v_min
    weak_idx = cells.index(v_min) + 1

    avg_c = (sum(temps_c) / len(temps_c)) if temps_c else 18.0
    avg_f = round((avg_c * 9.0 / 5.0) + 32.0)

    full_pack_kwh = 21.3 * (soh / 100.0)
    kwh_to_80 = max(0.0, full_pack_kwh * (max(0.0, 80.0 - soc) / 100.0))
    kwh_80_to_100 = max(0.0, full_pack_kwh * (max(0.0, 100.0 - max(soc, 80.0)) / 100.0))

    if live_kw >= 10.0:
        c_type = "DC Fast (CHAdeMO)"
    elif live_kw >= 2.2:
        c_type = "Level 2 (240V)"
    else:
        c_type = "Level 1 (120V)"

    if avg_c < 0.0:
        thermal_factor = 0.52
        reason = f"Freezing Pack ({avg_f}°F): BMS heavily throttling charge current to prevent lithium plating."
    elif avg_c < 10.0:
        thermal_factor = 0.72
        reason = f"Cold Pack ({avg_f}°F): High internal resistance slowing intake until battery warms."
    elif avg_c > 42.0:
        thermal_factor = 0.58
        reason = f"Hot Pack ({avg_f}°F): Thermal protection tapering charge speed to prevent heat damage."
    elif avg_c > 35.0:
        thermal_factor = 0.80
        reason = f"Warm Pack ({avg_f}°F): Mild thermal taper active."
    else:
        thermal_factor = 1.0
        reason = f"Ideal Pack Temp ({avg_f}°F): Accepting full available charger current."

    hx_factor = max(0.68, min(1.0, 0.65 + (hx / 100.0) * 0.45))
    eff_bulk_kw = max(0.5, live_kw * thermal_factor * hx_factor)
    min_to_80 = round((kwh_to_80 / eff_bulk_kw) * 60.0)

    cv_avg_kw = min(eff_bulk_kw * 0.52, 1.45) if live_kw > 2.2 else eff_bulk_kw * 0.72
    balance_penalty_min = round(max(0, (delta_mv - 20) * 0.45))
    min_80_to_100 = round((kwh_80_to_100 / max(0.3, cv_avg_kw)) * 60.0) + balance_penalty_min
    true_min_to_100 = min_to_80 + min_80_to_100

    total_rem_kwh = kwh_to_80 + kwh_80_to_100
    dash_min_to_100 = round((total_rem_kwh / max(0.6, live_kw)) * 60.0)

    if soc >= 80.0:
        reason = f"Top-End Taper ({soc:.0f}% SOC): Slowing down to balance Cell #{weak_idx} ({delta_mv} mV spread)."
    elif delta_mv > 45:
        reason += f" Cell #{weak_idx} lagging ({delta_mv} mV) will extend top-off balancing."

    return {
        "charge_type": c_type,
        "min_to_80": min_to_80,
        "min_to_100": true_min_to_100,
        "dash_min_to_100": dash_min_to_100,
        "charge_bottleneck": reason,
        "avg_temp_f": avg_f,
    }


def build_telemetry_snapshot(stats, cells, temps_c):
    v_min, v_max = min(cells), max(cells)
    v_avg = round(sum(cells) / len(cells))
    delta = v_max - v_min
    weak_idx = cells.index(v_min) + 1
    avg_c = (sum(temps_c) / len(temps_c)) if temps_c else 18.0
    avg_f = round((avg_c * 9.0 / 5.0) + 32.0)

    usable_kwh = round(21.3 * (stats["soh"] / 100.0) * (stats["soc"] / 100.0), 2)
    miles_mild = round(usable_kwh * 3.8, 1)
    miles_winter = round(usable_kwh * 2.5, 1)

    is_charging = stats["amps"] < -0.8
    mode = "CHARGE" if is_charging else "DRIVE"

    if stats["soh"] >= 80:
        grade = "Excellent"
    elif stats["soh"] >= 65:
        grade = "Good"
    elif stats["soh"] >= 45:
        grade = "Aged"
    else:
        grade = "Degraded"

    if delta <= 25:
        bal_msg = f"All 96 cells balanced ({delta} mV spread)."
    elif delta <= 55:
        bal_msg = f"Mild dip on Cell #{weak_idx} ({delta} mV) — normal under load."
    else:
        bal_msg = f"Watch Cell #{weak_idx}: {delta} mV sag detected."

    chg_data = (
        estimate_true_charging(stats, cells, temps_c)
        if is_charging
        else {
            "charge_type": "Driving / Ready",
            "min_to_80": 0,
            "min_to_100": 0,
            "dash_min_to_100": 0,
            "charge_bottleneck": "Plug in charger to see live kW acceptance & true finish time.",
            "avg_temp_f": avg_f,
        }
    )

    return {
        "mode": mode,
        "usable_kwh": usable_kwh,
        "true_miles_mild": miles_mild,
        "true_miles_winter": miles_winter,
        "health_grade": grade,
        "health_summary": bal_msg,
        "v_min": v_min,
        "v_max": v_max,
        "v_avg": v_avg,
        "delta_mv": delta,
        "weakest_cell": weak_idx,
        **chg_data,
    }


def generate_demo_frame(source, hz, tick, recoveries):
    charging = source == "charge"
    amps = -8.4 if charging else round(28.0 * max(0.1, math.sin(tick * 0.2)), 1)
    base_mv = (3865 + (tick % 40)) if charging else (3820 - int(amps * 0.6))
    cells = [base_mv + random.randint(-3, 3) for _ in range(96)]
    cells[13] -= 26 if charging else int(15 + amps * 0.8)
    cells[62] -= 15
    volts = round(sum(cells) / 1000.0, 1)
    kw = round((volts * abs(amps)) / 1000.0, 2)
    stats = {
        "volts": volts,
        "amps": amps,
        "kw": kw,
        "soc": round(54.0 + (tick * 0.05) % 32, 1) if charging else 58.4,
        "soh": 40.2,
        "hx": 34.8,
        "ah": 26.63,
    }
    temps = [4, 3, 4, 3] if charging else [15, 16, 15, 14]
    snap = build_telemetry_snapshot(stats, cells, temps)
    return {
        "source": source,
        "status": "DEMO CHARGE" if charging else "DEMO DRIVE",
        "hz": hz,
        **stats,
        **snap,
        "temps_c": temps,
        "cells_mv": cells,
        "recoveries": recoveries,
    }


def poller_loop(transport, hz):
    interval = 1.0 / hz
    recoveries = 0
    tick = 0

    while True:
        with STATE_LOCK:
            src = ACTIVE_SOURCE

        if src in ("drive", "charge"):
            transport.close()
            MODE_CHANGED_EVENT.clear()
            while True:
                with STATE_LOCK:
                    cur_src = ACTIVE_SOURCE
                if cur_src == "live":
                    break
                tick += 1
                frame = generate_demo_frame(cur_src, hz, tick, recoveries)
                with STATE_LOCK:
                    LATEST_TELEMETRY.update(frame)
                if MODE_CHANGED_EVENT.wait(timeout=interval):
                    MODE_CHANGED_EVENT.clear()
            continue

        try:
            with STATE_LOCK:
                LATEST_TELEMETRY["source"] = "live"
                LATEST_TELEMETRY["status"] = "CONNECTING"
            transport.connect()
            temp_tick = 0
            cached_temps = []
            MODE_CHANGED_EVENT.clear()

            while True:
                with STATE_LOCK:
                    if ACTIVE_SOURCE != "live":
                        break

                t0 = time.monotonic()
                if FORCE_RESET_EVENT.is_set():
                    FORCE_RESET_EVENT.clear()
                    transport.init_can()
                    recoveries += 1

                stats = decode_group_01(parse_isotp(transport.query_lbc(GROUP_SOH_HX_SOC)))
                cells = decode_cells(parse_isotp(transport.query_lbc(GROUP_CELL_VOLTS)))
                if temp_tick % 8 == 0:
                    tr = decode_temps(parse_isotp(transport.query_lbc(GROUP_PACK_TEMPS)))
                    if tr:
                        cached_temps = tr
                temp_tick += 1

                if stats and cells:
                    snap = build_telemetry_snapshot(stats, cells, cached_temps)
                    actual_hz = round(1.0 / max(time.monotonic() - t0, 0.05), 1)
                    with STATE_LOCK:
                        LATEST_TELEMETRY.update({
                            "source": "live",
                            "status": "CONNECTED",
                            "hz": actual_hz,
                            **stats,
                            **snap,
                            "temps_c": cached_temps,
                            "cells_mv": cells,
                            "recoveries": recoveries,
                        })
                else:
                    recoveries += 1
                    with STATE_LOCK:
                        LATEST_TELEMETRY["source"] = "live"
                        LATEST_TELEMETRY["status"] = "RECOVERING"
                        LATEST_TELEMETRY["recoveries"] = recoveries

                elapsed = time.monotonic() - t0
                if elapsed < interval:
                    if MODE_CHANGED_EVENT.wait(timeout=interval - elapsed):
                        MODE_CHANGED_EVENT.clear()
                        break
        except Exception:
            recoveries += 1
            with STATE_LOCK:
                LATEST_TELEMETRY["source"] = "live"
                LATEST_TELEMETRY["status"] = "RECONNECTING"
                LATEST_TELEMETRY["recoveries"] = recoveries
            if MODE_CHANGED_EVENT.wait(timeout=1.0):
                MODE_CHANGED_EVENT.clear()


HTML_UI = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>LeafPulse</title>
<style>
  :root {
    --bg: #000000;
    --card: rgba(28, 28, 30, 0.8);
    --border: rgba(255, 255, 255, 0.1);
    --text: #f5f5f7;
    --muted: #8e8e93;
    --accent: #30d158;
    --charge: #0a84ff;
    --warn: #ff9f0a;
    --danger: #ff453a;
    --spring: cubic-bezier(0.22, 1, 0.36, 1);
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; user-select: none; }
  body {
    margin: 0; padding: 14px 16px 32px;
    background: radial-gradient(circle at 50% -10%, #132419 0%, var(--bg) 55%);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    transition: background 0.8s var(--spring);
  }
  body.charging { background: radial-gradient(circle at 50% -10%, #0b223d 0%, var(--bg) 55%); }
  .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
  .brand { font-size: 20px; font-weight: 700; letter-spacing: -0.4px; display: flex; align-items: center; gap: 8px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 10px var(--accent); animation: pulse 1.8s infinite; }
  @keyframes pulse { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(0.82); } }

  .pill-btn {
    background: rgba(255,255,255,0.09); backdrop-filter: blur(16px);
    border: 1px solid var(--border); color: var(--text);
    padding: 7px 13px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
    transition: transform 0.25s var(--spring), background 0.2s;
  }
  .pill-btn:active { transform: scale(0.92); background: rgba(255,255,255,0.18); }

  .seg-wrap {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px;
    background: rgba(255,255,255,0.07); border: 1px solid var(--border);
    border-radius: 999px; padding: 3px; margin-bottom: 12px;
  }
  .seg-btn {
    border: none; background: transparent; color: var(--muted);
    padding: 7px 6px; border-radius: 999px; font-size: 12px; font-weight: 600;
    transition: all 0.3s var(--spring); cursor: pointer;
  }
  .seg-btn:active { transform: scale(0.95); }
  .seg-btn.active {
    background: rgba(255,255,255,0.16); color: #ffffff;
    box-shadow: 0 2px 8px rgba(0,0,0,0.35);
  }

  .hero {
    background: var(--card); backdrop-filter: blur(24px);
    border: 1px solid var(--border); border-radius: 26px;
    padding: 20px; display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 12px; box-shadow: 0 16px 40px rgba(0,0,0,0.45);
  }
  .ring-wrap { position: relative; width: 132px; height: 132px; flex-shrink: 0; }
  svg.ring { transform: rotate(-90deg); width: 132px; height: 132px; }
  circle.bg { fill: none; stroke: rgba(255,255,255,0.08); stroke-width: 12; }
  circle.fg {
    fill: none; stroke: var(--accent); stroke-width: 12; stroke-linecap: round;
    stroke-dasharray: 351.86; stroke-dashoffset: 351.86;
    transition: stroke-dashoffset 0.65s var(--spring), stroke 0.5s ease;
  }
  .ring-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
  .soc-num { font-size: 30px; font-weight: 700; letter-spacing: -1px; font-variant-numeric: tabular-nums; }
  .soc-sub { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; }

  .hero-info { flex: 1; padding-left: 18px; }
  .miles-big { font-size: 32px; font-weight: 700; letter-spacing: -1px; line-height: 1.05; }
  .miles-big span { font-size: 15px; font-weight: 500; color: var(--muted); }
  .tag-pill {
    display: inline-block; margin-top: 6px; padding: 4px 10px; border-radius: 8px;
    background: rgba(10, 132, 255, 0.18); color: #64d2ff; font-size: 12px; font-weight: 600;
  }
  .kwh-line { margin-top: 8px; font-size: 13px; color: var(--muted); }

  .charge-card {
    background: linear-gradient(145deg, rgba(10,132,255,0.16), rgba(28,28,30,0.85));
    border: 1px solid rgba(10,132,255,0.35); border-radius: 22px;
    padding: 15px 16px; margin-bottom: 12px; display: none;
  }
  .charge-card.visible { display: block; animation: fadeIn 0.4s var(--spring); }
  @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
  .chg-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; }
  .chg-stat .lbl { font-size: 11px; color: #8ec5ff; font-weight: 600; }
  .chg-stat .val { font-size: 18px; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .chg-why { font-size: 12.5px; color: #e5e5ea; line-height: 1.38; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 8px; }

  .insight {
    background: var(--card); border: 1px solid var(--border); border-radius: 20px;
    padding: 13px 16px; margin-bottom: 12px; display: flex; align-items: center; gap: 12px;
  }
  .grade-badge {
    padding: 6px 10px; border-radius: 12px; font-size: 12px; font-weight: 700;
    background: rgba(48, 209, 88, 0.16); color: var(--accent); flex-shrink: 0;
  }
  .insight-text { font-size: 13px; line-height: 1.35; color: #d1d1d6; }

  .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
  .m-card {
    background: var(--card); border: 1px solid var(--border); border-radius: 20px;
    padding: 12px; transition: transform 0.25s var(--spring);
  }
  .m-card:active { transform: scale(0.95); }
  .m-lbl { font-size: 11px; color: var(--muted); font-weight: 600; }
  .m-val { font-size: 19px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }

  .pack-card { background: var(--card); border: 1px solid var(--border); border-radius: 24px; padding: 16px; }
  .pack-hdr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
  .pack-title { font-size: 14px; font-weight: 600; }
  .scrub-pill {
    font-size: 12px; font-weight: 600; color: var(--accent);
    background: rgba(48,209,88,0.12); padding: 3px 10px; border-radius: 999px;
  }
  .bars {
    display: grid; grid-template-columns: repeat(24, 1fr); gap: 3px;
    height: 140px; align-items: end; touch-action: none; padding: 4px 0;
  }
  .bar {
    width: 100%; background: var(--accent); border-radius: 3px;
    transition: height 0.35s var(--spring), background 0.25s, transform 0.15s var(--spring);
    min-height: 6px;
  }
  .bar.weak { background: var(--danger); }
  .bar.active { transform: scaleY(1.12) scaleX(1.35); background: #ffffff !important; }
  .footer { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin-top: 10px; }
</style>
</head>
<body>
  <div class="header">
    <div class="brand"><div class="dot" id="dot"></div> LeafPulse <span id="st" style="font-size:12px;color:var(--muted);font-weight:500;">Connecting</span></div>
    <button class="pill-btn" onclick="resetDongle()">Reset Link</button>
  </div>

  <div class="seg-wrap">
    <button class="seg-btn active" id="btn-live" onclick="setSource('live')">Live OBD</button>
    <button class="seg-btn" id="btn-drive" onclick="setSource('drive')">Demo Drive</button>
    <button class="seg-btn" id="btn-charge" onclick="setSource('charge')">Demo Charge</button>
  </div>

  <div class="hero" onclick="haptic(12)">
    <div class="ring-wrap">
      <svg class="ring" viewBox="0 0 132 132">
        <circle class="bg" cx="66" cy="66" r="56"></circle>
        <circle class="fg" id="ringFg" cx="66" cy="66" r="56"></circle>
      </svg>
      <div class="ring-center">
        <div class="soc-num" id="soc">--%</div>
        <div class="soc-sub" id="ringSub">True Charge</div>
      </div>
    </div>
    <div class="hero-info">
      <div class="miles-big" id="heroBig">-- <span>mi</span></div>
      <div class="tag-pill" id="heroTag">Winter: -- mi</div>
      <div class="kwh-line" id="kwh">-- kWh left · -- V</div>
    </div>
  </div>

  <div class="charge-card" id="chargeCard" onclick="haptic(12)">
    <div class="chg-grid">
      <div class="chg-stat"><div class="lbl">True To 80%</div><div class="val" id="t80">--m</div></div>
      <div class="chg-stat"><div class="lbl">True To 100%</div><div class="val" id="t100">--m</div></div>
      <div class="chg-stat"><div class="lbl">Car Dash Guess</div><div class="val" id="tdash" style="color:#ff9f0a;">--m</div></div>
    </div>
    <div class="chg-why" id="chgWhy">Analyzing charging thermal &amp; taper limits...</div>
  </div>

  <div class="insight" onclick="haptic(10)">
    <div class="grade-badge" id="grade">--</div>
    <div class="insight-text" id="summary">Reading battery health...</div>
  </div>

  <div class="metrics">
    <div class="m-card" onclick="haptic(10)"><div class="m-lbl">Battery Health</div><div class="m-val" id="soh">--%</div></div>
    <div class="m-card" onclick="haptic(10)"><div class="m-lbl">Cell Balance</div><div class="m-val" id="delta">-- mV</div></div>
    <div class="m-card" onclick="haptic(10)"><div class="m-lbl">Pack Temp</div><div class="m-val" id="temp">--°F</div></div>
  </div>

  <div class="pack-card">
    <div class="pack-hdr">
      <div class="pack-title">96-Cell Health Array <span style="color:var(--muted);font-weight:400;font-size:12px;">(Slide finger)</span></div>
      <div class="scrub-pill" id="scrubInfo">Avg -- mV</div>
    </div>
    <div class="bars" id="bars"></div>
    <div class="footer">
      <span id="minmax">Low: -- mV · High: -- mV</span>
      <span id="hz">0.0 Hz · 0 auto-heals</span>
    </div>
  </div>

<script>
const CIRC = 2 * Math.PI * 56;
const barsEl = document.getElementById('bars');
let latestCells = [];
let lastScrubIdx = -1;
let lastWarnTime = 0;
let ignoreSourceUntil = 0;

function haptic(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) {} } }
function resetDongle() { haptic([35, 40, 65]); fetch('/reset', { method: 'POST' }); }
function setSource(src) {
  haptic(18);
  ignoreSourceUntil = Date.now() + 600;
  ['live', 'drive', 'charge'].forEach(s => {
    document.getElementById('btn-' + s).classList.toggle('active', s === src);
  });
  fetch('/mode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: src })
  });
}
function fmtMins(m) {
  if (m <= 0) return 'Done';
  const h = Math.floor(m / 60), r = m % 60;
  return h > 0 ? `${h}h ${r}m` : `${r}m`;
}

for (let i = 0; i < 96; i++) {
  const b = document.createElement('div');
  b.className = 'bar';
  b.id = 'b' + i;
  barsEl.appendChild(b);
}

function handleScrub(clientX) {
  if (!latestCells.length) return;
  const rect = barsEl.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(0.999, (clientX - rect.left) / rect.width));
  const idx = Math.floor(ratio * 96);
  if (idx !== lastScrubIdx) {
    if (lastScrubIdx >= 0) document.getElementById('b' + lastScrubIdx).classList.remove('active');
    document.getElementById('b' + idx).classList.add('active');
    lastScrubIdx = idx;
    haptic(8);
    document.getElementById('scrubInfo').textContent = `Cell #${idx + 1}: ${latestCells[idx]} mV`;
  }
}

barsEl.addEventListener('touchstart', (e) => handleScrub(e.touches[0].clientX), { passive: true });
barsEl.addEventListener('touchmove', (e) => handleScrub(e.touches[0].clientX), { passive: true });
barsEl.addEventListener('touchend', () => {
  if (lastScrubIdx >= 0) document.getElementById('b' + lastScrubIdx).classList.remove('active');
  lastScrubIdx = -1;
});
barsEl.addEventListener('mousemove', (e) => { if (e.buttons === 1) handleScrub(e.clientX); });

const es = new EventSource('/stream');
es.onmessage = (e) => {
  const d = JSON.parse(e.data);
  if (d.source && Date.now() > ignoreSourceUntil) {
    ['live', 'drive', 'charge'].forEach(s => {
      document.getElementById('btn-' + s).classList.toggle('active', s === d.source);
    });
  }

  const isChg = d.mode === 'CHARGE';
  document.body.classList.toggle('charging', isChg);
  document.getElementById('chargeCard').classList.toggle('visible', isChg);

  document.getElementById('st').textContent = d.status;
  document.getElementById('soc').textContent = Math.round(d.soc) + '%';
  document.getElementById('ringSub').textContent = isChg ? 'Charging' : 'True Charge';

  if (isChg) {
    document.getElementById('heroBig').innerHTML = `+${d.kw} <span>kW</span>`;
    document.getElementById('heroTag').textContent = `${d.charge_type} · ${Math.abs(d.amps)}A`;
    document.getElementById('t80').textContent = fmtMins(d.min_to_80);
    document.getElementById('t100').textContent = fmtMins(d.min_to_100);
    document.getElementById('tdash').textContent = fmtMins(d.dash_min_to_100);
    document.getElementById('chgWhy').textContent = d.charge_bottleneck;
  } else {
    document.getElementById('heroBig').innerHTML = `${d.true_miles_mild} <span>mi</span>`;
    document.getElementById('heroTag').textContent = `Winter: ${d.true_miles_winter} mi`;
  }

  document.getElementById('kwh').textContent = `${d.usable_kwh} kWh · ${d.volts} V`;
  document.getElementById('grade').textContent = d.health_grade;
  document.getElementById('summary').textContent = d.health_summary;
  document.getElementById('soh').textContent = d.soh + '%';
  document.getElementById('delta').textContent = d.delta_mv + ' mV';
  document.getElementById('temp').textContent = d.avg_temp_f + '°F';

  const ring = document.getElementById('ringFg');
  ring.style.strokeDashoffset = CIRC * (1 - Math.max(0, Math.min(100, d.soc)) / 100);
  const color = isChg ? '#0a84ff' : (d.soc > 35 ? '#30d158' : (d.soc > 18 ? '#ff9f0a' : '#ff453a'));
  ring.style.stroke = color;
  document.getElementById('dot').style.background = color;

  if (d.delta_mv > 55 && Date.now() - lastWarnTime > 8000) {
    haptic([45, 70, 45]);
    lastWarnTime = Date.now();
  }

  document.getElementById('minmax').textContent = `Low: ${d.v_min} mV (#${d.weakest_cell}) · High: ${d.v_max} mV`;
  document.getElementById('hz').textContent = `${d.hz} Hz · ${d.recoveries} auto-heals`;

  if (d.cells_mv && d.cells_mv.length === 96) {
    latestCells = d.cells_mv;
    if (lastScrubIdx < 0) document.getElementById('scrubInfo').textContent = `Avg ${d.v_avg} mV`;
    const floor = Math.min(d.v_min - 18, 3550);
    const span = Math.max((d.v_max + 15) - floor, 100);
    for (let i = 0; i < 96; i++) {
      const mv = d.cells_mv[i];
      const bar = document.getElementById('b' + i);
      bar.style.height = Math.max(6, Math.min(100, ((mv - floor) / span) * 100)) + '%';
      bar.classList.toggle('weak', mv <= d.v_min + 12 && d.delta_mv > 25);
    }
  }
};
</script>
</body>
</html>
"""


import os
import urllib.parse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/manifest+json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _serve_static(self, req_path):
        clean = urllib.parse.urlsplit(req_path).path.lstrip("/")
        if not clean:
            clean = "index.html"
        full = os.path.abspath(os.path.join(BASE_DIR, clean))
        if not full.startswith(BASE_DIR + os.sep) or not os.path.isfile(full):
            return False
        ext = os.path.splitext(full)[1].lower()
        mime = STATIC_MIME.get(ext)
        if not mime:
            return False
        with open(full, "rb") as f:
            body = f.read()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)
        return True

    def do_GET(self):
        path_only = urllib.parse.urlsplit(self.path).path
        if path_only == "/":
            body = HTML_UI.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path_only == "/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.end_headers()
            try:
                while True:
                    with STATE_LOCK:
                        payload = json.dumps(LATEST_TELEMETRY)
                    self.wfile.write(f"data: {payload}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    time.sleep(0.35)
            except Exception:
                pass
        elif self._serve_static(self.path):
            return
        else:
            self.send_error(404)

    def do_POST(self):
        global ACTIVE_SOURCE
        if self.path == "/reset":
            FORCE_RESET_EVENT.set()
            self.send_response(204)
            self.end_headers()
        elif self.path == "/mode":
            length = int(self.headers.get("Content-Length", 0))
            raw = self.rfile.read(length).decode("utf-8") if length else "{}"
            try:
                data = json.loads(raw)
                new_src = data.get("source")
                if new_src in ("live", "drive", "charge"):
                    with STATE_LOCK:
                        ACTIVE_SOURCE = new_src
                    MODE_CHANGED_EVENT.set()
            except Exception:
                pass
            self.send_response(204)
            self.end_headers()
        else:
            self.send_error(404)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="LeafPulse v5.1 Charging & Battery HUD")
    p.add_argument("--host", default="192.168.0.10", help="Wi-Fi ELM327 IP")
    p.add_argument("--port", type=int, default=35000, help="Wi-Fi ELM327 TCP port")
    p.add_argument("--serial", default=None, help="Bluetooth serial path (e.g. /dev/rfcomm0)")
    p.add_argument("--hz", type=float, default=2.5, help="Refresh rate in Hz")
    p.add_argument("--web-port", type=int, default=8080, help="Local web UI port")
    p.add_argument("--start-mode", choices=["live", "drive", "charge"], default="live", help="Initial telemetry source")
    args = p.parse_args()

    ACTIVE_SOURCE = args.start_mode
    transport = ELMTransport(host=args.host, port=args.port, serial_port=args.serial)
    threading.Thread(target=poller_loop, args=(transport, args.hz), daemon=True).start()

    print(f"LeafPulse v5.1 live -> Open http://localhost:{args.web_port} on your phone")
    ThreadingHTTPServer(("0.0.0.0", args.web_port), Handler).serve_forever()
