// LeafPulse — Adaptive Trip & Geo-Pin Intelligence UI Controller (extracted from ui.js)
// @ts-check

import { state, haptic, isBleConnected, getCurrentModelSpec, recalcSnapEfficiency } from './state.js';
import {
  TEMP_BANDS,
  getVehicleTripProfile,
  getAmbientTempInfo,
  maybeRefreshLocalWeather,
  saveGeoPin,
  deleteGeoPin,
  finalizeActiveTrip
} from './trip.js';

/**
 * @typedef {Object} TripIntelDeps
 * @property {(str: any) => string} escHtml
 * @property {(v: number, lo: number, hi: number) => number} clampVal
 * @property {(msg: string) => void} logNote
 * @property {() => void} ensureGpsWatch
 * @property {(id: string) => void} openOverlayModal
 * @property {(id: string, e?: any) => boolean} closeOverlayModal
 * @property {(m: string) => void} setEffMode
 * @property {(snap: any, isCached?: boolean) => void} renderHUD
 */

/**
 * Creates the Adaptive Trip & Geo-Pin Intelligence UI controller.
 * @param {TripIntelDeps} deps
 */
export function createTripIntelController(deps) {
  function renderTripIntelUI() {
    const d = state.latestSnap;
    const spec = (d && d.spec) ? d.spec : getCurrentModelSpec();
    const profile = getVehicleTripProfile();
    const smart = state.smartRange;
    const amb = getAmbientTempInfo(d ? d.avgF : null);

    const milesEl = document.getElementById('trSmartMiles');
    const rateEl = document.getElementById('trSmartRate');
    const confEl = document.getElementById('trConfBadge');
    const useBtn = document.getElementById('trUseSmartBtn');

    if (milesEl) {
      const miVal = (smart && smart.drivableMiles !== null && smart.drivableMiles !== undefined)
        ? Math.round(smart.drivableMiles)
        : (d && d.milesSelected !== null ? Math.round(d.milesSelected) : '--');
      milesEl.innerHTML = `${miVal} <span>mi</span>`;
    }
    if (rateEl) {
      const eff = smart ? smart.predictedEff : state.learnedEff;
      const wh = smart ? smart.whPerMi : Math.round(1000 / Math.max(1, eff));
      rateEl.textContent = `${eff.toFixed(2)} mi/kWh · ${wh} Wh/mi`;
    }
    if (confEl) {
      const cPct = smart ? smart.confidencePct : Math.min(97, Math.round((profile.learnedMiles / (profile.learnedMiles + 10)) * 100));
      confEl.textContent = cPct >= 65 ? `${cPct}% LEARNED` : (cPct >= 20 ? `${cPct}% ADAPTING` : 'CALIBRATING');
    }
    if (useBtn) {
      const isSmartActive = state.effMode === 'auto';
      useBtn.textContent = isSmartActive ? 'Active on Cockpit' : 'Use Smart Range';
      useBtn.classList.toggle('primary', isSmartActive);
      useBtn.classList.toggle('success', !isSmartActive);
    }

    const cw = document.getElementById('trChipWeather');
    const cs = document.getElementById('trChipStyle');
    const ct = document.getElementById('trChipTerrain');
    if (cw) cw.textContent = smart ? smart.weatherTag : `${Math.round(amb.tempF)}°F Ambient`;
    if (cs) cs.textContent = smart ? smart.styleTag : `Balanced · ${profile.regenPctEwma || 18}% Regen`;
    if (ct) ct.textContent = smart ? smart.terrainTag : (profile.climbFtPerMiEwma >= 25 ? `Hilly (${profile.climbFtPerMiEwma} ft/mi)` : 'Flat Route');

    const hzLbl = document.getElementById('tripHorizonLbl');
    const hzPct = document.getElementById('tripHorizonPct');
    const hzFill = document.getElementById('tripHorizonFill');
    if (hzLbl && hzPct && hzFill) {
      const leadPin = smart?.pinForecasts?.find(f => !f.isHere && f.arrivalSocPct !== null);
      if (leadPin) {
        hzLbl.textContent = `DEST · ${leadPin.pin.name.toUpperCase()} (${leadPin.roadMiles.toFixed(1)} mi)`;
        hzPct.textContent = leadPin.arrivalSocPct > 0 ? `${leadPin.arrivalSocPct}% ARRIVAL` : 'SHORT';
        hzFill.style.width = `${deps.clampVal(leadPin.arrivalSocPct, 6, 100)}%`;
      } else {
        const miLeft = smart?.drivableMiles ?? state.latestSnap?.milesSelected ?? null;
        hzLbl.textContent = miLeft !== null ? `HORIZON · ~${Math.round(miLeft)} MI REMAINING` : 'HORIZON FORECAST · READY';
        const socPct = state.latestSnap?.soc ?? 50;
        hzPct.textContent = state.latestSnap ? `${socPct.toFixed(0)}% SOC` : '--% ARRIVAL';
        hzFill.style.width = `${deps.clampVal(socPct, 6, 100)}%`;
      }
    }

    const gpsLbl = document.getElementById('trGpsFixLbl');
    if (gpsLbl) {
      if (smart && smart.currentPin) {
        gpsLbl.textContent = `At ${smart.currentPin.name}`;
        gpsLbl.style.color = 'var(--green)';
      } else if (state.latestCoords) {
        const altTxt = (state.latestCoords.alt !== null && state.latestCoords.alt !== undefined)
          ? ` · ${Math.round(state.latestCoords.alt * 3.28084)} ft`
          : '';
        gpsLbl.textContent = `GPS Lock${altTxt}`;
        gpsLbl.style.color = 'var(--cyan)';
      } else {
        gpsLbl.textContent = 'GPS Needed to Pin';
        gpsLbl.style.color = 'var(--muted)';
      }
    }

    const pins = Array.isArray(state.geoPins) ? state.geoPins : [];
    const homePin = pins.find(p => p.id === 'home');
    const workPin = pins.find(p => p.id === 'work');
    const hBtn = document.getElementById('pinHomeBtn');
    const wBtn = document.getElementById('pinWorkBtn');
    if (hBtn) hBtn.textContent = homePin ? 'Update Home' : 'Pin Home';
    if (wBtn) wBtn.textContent = workPin ? 'Update Work' : 'Pin Work';

    const pinListEl = document.getElementById('geoPinsList');
    if (pinListEl) {
      if (!pins.length) {
        pinListEl.innerHTML = '<div class="safe-note" style="margin-top:4px;">Pin Home &amp; Work once at your driveway/office. LeafPulse learns your exact hills, weather, and commute kWh, and auto-completes trips upon arrival without false-stopping at red lights.</div>';
      } else {
        const forecasts = (smart && Array.isArray(smart.pinForecasts))
          ? smart.pinForecasts
          : pins.map(pin => ({ pin, isHere: false, roadMiles: null, estKwh: null, elevDeltaFt: null, arrivalSocPct: null, status: 'unknown' }));
        pinListEl.innerHTML = forecasts.map(f => {
          const p = f.pin;
          const distTxt = f.isHere ? 'Here now' : (f.roadMiles !== null ? `${f.roadMiles.toFixed(1)} mi` : 'GPS ready');
          const elevTxt = (f.elevDeltaFt !== null && Math.abs(f.elevDeltaFt) >= 35) ? ` · ${f.elevDeltaFt > 0 ? '+' : ''}${f.elevDeltaFt} ft` : '';
          const kwhTxt = f.estKwh !== null ? ` · ~${f.estKwh.toFixed(1)} kWh` : '';
          const routeTxt = f.usedCorridor ? ' · Learned route' : '';
          let pillTxt = 'PINNED';
          let pillCls = '';
          if (f.isHere) {
            pillTxt = `AT ${p.name.toUpperCase()}`;
            pillCls = ' here';
          } else if (f.arrivalSocPct !== null) {
            pillTxt = f.arrivalSocPct > 0 ? `Arr ~${f.arrivalSocPct}%` : 'SHORT';
            if (f.status === 'tight') pillCls = ' tight';
            else if (f.status === 'unreachable') pillCls = ' warn';
          }
          return `<div class="pin-card${f.isHere ? ' here' : ''}">
            <div>
              <div class="pin-title">${deps.escHtml(p.name)}</div>
              <div class="pin-meta">${distTxt}${elevTxt}${kwhTxt}${routeTxt}</div>
            </div>
            <div class="pin-right">
              <span class="pin-soc-pill${pillCls}">${deps.escHtml(pillTxt)}</span>
              <button class="pin-del-btn" onclick="removeGeoPin('${deps.escHtml(p.id)}')" title="Remove pin" aria-label="Remove pin"><svg class="lp-ico-xs" viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
            </div>
          </div>`;
        }).join('');
      }
    }

    const parkCard = document.getElementById('tripParkCard');
    if (parkCard) {
      const pk = state.autoParkPin;
      if (pk && pk.ts && (Date.now() - pk.ts) < 24 * 3600 * 1000) {
        parkCard.style.display = 'block';
        const minsAgo = Math.max(0, Math.round((Date.now() - pk.ts) / 60000));
        const tEl = document.getElementById('tripParkTime');
        const mEl = document.getElementById('tripParkMeta');
        if (tEl) tEl.textContent = minsAgo < 1 ? 'Just parked' : `${minsAgo}m ago`;
        if (mEl) {
          const coordStr = (Number.isFinite(Number(pk.lat)) && Number.isFinite(Number(pk.lon)))
            ? `${Number(pk.lat).toFixed(4)}, ${Number(pk.lon).toFixed(4)}`
            : 'Location pending GPS';
          const socStr = pk.soc !== null && pk.soc !== undefined ? `${pk.soc.toFixed(0)}% SOC` : '--% SOC';
          const miStr = pk.milesDriven > 0 ? ` · ${pk.milesDriven.toFixed(1)} mi drive` : '';
          mEl.textContent = `${coordStr} · ${socStr}${miStr} (Walk-away sensor ${pk.recentSteps || 8}+ steps)`;
        }
      } else {
        parkCard.style.display = 'none';
      }
    }

    const trip = state.activeTrip;
    const sessEl = document.getElementById('trSessionState');
    if (sessEl) {
      if (trip && trip.active) {
        const stoppedSec = trip.stoppedSinceMs ? Math.round((Date.now() - trip.stoppedSinceMs) / 1000) : 0;
        const fromTxt = trip.originName && trip.originName !== 'Current Start' ? ` · From ${trip.originName}` : '';
        const recTxt = trip.reconciledMiles > 0 ? ` · Odo +${trip.reconciledMiles.toFixed(1)} mi` : '';
        sessEl.textContent = stoppedSec >= 10
          ? `STOPPED (${stoppedSec}s)${fromTxt}${recTxt}`
          : `DRIVING LIVE${fromTxt}${recTxt}`;
        sessEl.style.color = 'var(--green)';
      } else {
        sessEl.textContent = 'IDLE · Auto-starts when driving';
        sessEl.style.color = 'var(--text)';
      }
    }

    const miNow = (trip && trip.active) ? trip.miles : (state.tripData.miles || 0);
    const kwhNow = (trip && trip.active) ? trip.netKwh : (state.tripData.netKwhUsed || 0);
    const effNow = (miNow >= 0.08 && kwhNow > 0.005) ? Math.min(8.0, miNow / kwhNow).toFixed(2) : '--';
    const regenNow = (trip && trip.active && trip.dischargeKwh > 0.01)
      ? Math.round((trip.regenKwh / trip.dischargeKwh) * 100)
      : 0;

    const tMi = document.getElementById('trLiveMi'); if (tMi) tMi.textContent = `${miNow.toFixed(1)} mi`;
    const tKw = document.getElementById('trLiveKwh'); if (tKw) tKw.textContent = `${kwhNow.toFixed(2)} kWh`;
    const tEf = document.getElementById('trLiveEff'); if (tEf) tEf.textContent = effNow === '--' ? '--' : `${effNow} mi/kWh`;
    const tRg = document.getElementById('trLiveRegen'); if (tRg) tRg.textContent = `${regenNow}%`;

    const tripConfEl = document.getElementById('tripLabConf');
    const tripGradeEl = document.getElementById('tripLabGrade');
    const tripRegenEl = document.getElementById('tripLabRegen');
    const tripMultEl = document.getElementById('tripLabTempMult');
    if (tripConfEl) {
      const band = d?.system1?.conformal?.arrivalSocBand;
      tripConfEl.textContent = Array.isArray(band) && band.length === 2
        ? `${band[0].toFixed(0)}–${band[1].toFixed(0)}%`
        : (smart?.confidencePct ? `${smart.confidencePct}% conf` : '--%');
    }
    if (tripGradeEl) {
      const wh = smart ? smart.whPerMi : Math.round(1000 / Math.max(1, state.learnedEff || 3.5));
      const climb = profile.climbFtPerMiEwma ? `${Math.round(profile.climbFtPerMiEwma)}ft/mi` : 'flat';
      tripGradeEl.textContent = `${wh} Wh/mi · ${climb}`;
    }
    if (tripRegenEl) {
      const rKwh = (trip && trip.active && Number.isFinite(trip.regenKwh)) ? trip.regenKwh : 0;
      tripRegenEl.textContent = `${rKwh.toFixed(2)} kWh (${regenNow}%)`;
    }
    if (tripMultEl) {
      const bandObj = TEMP_BANDS.find(b => b.key === (smart?.tempBand || 'mild'));
      const mult = bandObj ? bandObj.mult : 1.0;
      tripMultEl.textContent = `${mult.toFixed(2)}× (${Math.round(amb.tempF)}°F)`;
    }

    const learnTot = document.getElementById('trLearnedTotal');
    if (learnTot) learnTot.textContent = `${(profile.learnedMiles || 0).toFixed(1)} mi learned`;

    const bandsEl = document.getElementById('trTempBands');
    if (bandsEl) {
      const activeBandKey = smart ? smart.tempBand : null;
      bandsEl.innerHTML = TEMP_BANDS.map(b => {
        const rec = profile.tempBuckets && profile.tempBuckets[b.key];
        const hasData = rec && rec.miles >= 0.2 && rec.eff;
        const val = hasData ? rec.eff.toFixed(1) : `~${(spec.ecoEff * b.mult).toFixed(1)}`;
        const sub = hasData ? `${rec.miles.toFixed(0)}mi` : 'est';
        return `<div class="tb-box${activeBandKey === b.key ? ' active' : ''}">
          <div class="tb-lbl">${b.label}</div>
          <div class="tb-val">${val}</div>
          <div class="tb-sub">${sub}</div>
        </div>`;
      }).join('');
    }

    const histEl = document.getElementById('trHistoryList');
    if (histEl) {
      const hist = (state.tripIntelStore && Array.isArray(state.tripIntelStore.history)) ? state.tripIntelStore.history : [];
      if (!hist.length) {
        histEl.innerHTML = '<div class="safe-note" style="margin-top:8px;">Completed trips auto-log here when you arrive at a pinned place, plug in, or park.</div>';
      } else {
        histEl.innerHTML = hist.slice(0, 6).map(h => {
          const elev = h.climbFt >= 25 ? ` · +${h.climbFt}ft climb` : '';
          const odoTag = h.reconciledMiles > 0
            ? ` · Odo +${h.reconciledMiles.toFixed(1)}mi`
            : (h.odometerVerified ? ' · Odo' : '');
          return `<div class="trip-hist-item">
            <div class="trip-hist-top"><span>${deps.escHtml(h.originName)} → ${deps.escHtml(h.destName)}</span><span style="color:var(--green);">${h.eff.toFixed(2)} mi/kWh</span></div>
            <div class="trip-hist-sub">${h.miles.toFixed(1)} mi · ${h.netKwh.toFixed(2)} kWh net (${h.regenPct}% regen) · ${h.avgTempF}°F · ${h.whPerMi} Wh/mi${elev}${odoTag}</div>
          </div>`;
        }).join('');
      }
    }
  }

  function withCurrentGpsFix(onCoords) {
    deps.ensureGpsWatch();
    if (state.latestCoords) {
      onCoords(state.latestCoords);
      return;
    }
    if ('geolocation' in navigator) {
      deps.logNote('Acquiring GPS fix to drop pin...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          state.latestCoords = {
            lat: pos.coords.latitude.toFixed(6),
            lon: pos.coords.longitude.toFixed(6),
            alt: pos.coords.altitude,
            speed: pos.coords.speed,
            ts: Date.now()
          };
          maybeRefreshLocalWeather();
          onCoords(state.latestCoords);
        },
        () => {
          haptic('warn');
          deps.logNote('Allow Location permission so LeafPulse can pin Home, Work & hills.');
        },
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 10000 }
      );
    }
  }

  function quickPinPlace(kind) {
    haptic('select');
    withCurrentGpsFix((c) => {
      const label = kind === 'home' ? 'Home' : 'Work';
      saveGeoPin({ kind, name: label, lat: c.lat, lon: c.lon, altM: c.alt });
      haptic('success');
      renderTripIntelUI();
      deps.logNote(`Pinned ${label} (${Number(c.lat).toFixed(4)}, ${Number(c.lon).toFixed(4)}) for auto-arrival & forecasts.`);
    });
  }

  function openCustomPinModal() {
    haptic('select');
    deps.ensureGpsWatch();
    const lbl = document.getElementById('pinCoordsLbl');
    const inp = /** @type {HTMLInputElement | null} */ (document.getElementById('pinNameInput'));
    if (inp) inp.value = '';
    if (lbl) {
      lbl.textContent = state.latestCoords
        ? `GPS Fix: ${state.latestCoords.lat}, ${state.latestCoords.lon}`
        : 'Acquiring GPS coordinates...';
    }
    deps.openOverlayModal('pinModal');
    if (!state.latestCoords) {
      withCurrentGpsFix((c) => {
        const l = document.getElementById('pinCoordsLbl');
        if (l) l.textContent = `GPS Fix: ${c.lat}, ${c.lon}`;
      });
    }
  }

  function closePinModal(e) {
    deps.closeOverlayModal('pinModal', e);
  }

  function saveCustomPinFromModal() {
    const kind = /** @type {HTMLSelectElement | null} */ (document.getElementById('pinKindSelect'))?.value || 'charger';
    const rawName = (/** @type {HTMLInputElement | null} */ (document.getElementById('pinNameInput'))?.value || '').trim();
    withCurrentGpsFix((c) => {
      const pin = saveGeoPin({ kind, name: rawName, lat: c.lat, lon: c.lon, altM: c.alt });
      haptic('success');
      closePinModal();
      renderTripIntelUI();
      if (pin) deps.logNote(`Saved pin "${pin.name}" at your current location.`);
    });
  }

  function removeGeoPin(id) {
    haptic('heavy');
    deleteGeoPin(id);
    renderTripIntelUI();
    deps.logNote('Removed saved location pin.');
  }

  function finishTripNow() {
    if (!state.activeTrip || !state.activeTrip.active) {
      haptic('warn');
      deps.logNote('No active drive in progress yet — starts automatically when you roll.');
      return;
    }
    const done = finalizeActiveTrip('manual', null, Date.now());
    if (!done) {
      haptic('light');
      deps.logNote('Drive was under 0.15 mi — cleared stub without skewing averages.');
      return;
    }
    renderTripIntelUI();
    if (state.latestSnap) {
      recalcSnapEfficiency(state.latestSnap);
      deps.renderHUD(state.latestSnap, !isBleConnected() || Boolean(state.busDiagStatus));
    }
  }

  function activateSmartEffMode() {
    deps.setEffMode('auto');
    renderTripIntelUI();
    deps.logNote('Cockpit hero range now uses Adaptive Smart Range (local weather + hills + style).');
  }

  return {
    renderTripIntelUI,
    quickPinPlace,
    openCustomPinModal,
    closePinModal,
    saveCustomPinFromModal,
    removeGeoPin,
    finishTripNow,
    activateSmartEffMode
  };
}
