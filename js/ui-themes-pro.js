// LeafPulse — Theme & Holiday Studio + LeafPulse Pro Monetization Controller (extracted from ui.js)
// @ts-check

import { haptic } from './state.js';
import {
  COLOR_THEMES,
  HOLIDAY_PACKS,
  PREVIEW_DURATION_MS,
  getThemeCatalogList,
  getHolidayPackList,
  loadThemePrefs,
  saveThemePrefs,
  resolveActiveAppearance,
  applyAppearanceToDom
} from './themes.js';
import {
  PRO_PLANS,
  PRO_FEATURES,
  MARKET_EXCLUSIVES,
  getProStatus,
  isProUnlocked,
  startProPurchaseFlow,
  restoreProPurchases,
  linkCrossPlatformEmail
} from './pro-billing.js';
import {
  setStageHolidayAmbience,
  syncSeasonalWallpaper
} from './stage-fx.js';

/**
 * @typedef {Object} ThemesProDeps
 * @property {any} motionState
 * @property {any} stageFx
 * @property {any} seasonalWallpaper
 * @property {(el: HTMLElement | null, txt: string) => void} setTxtIf
 * @property {(el: HTMLElement | null, prop: string, val: string) => void} setStyleIf
 * @property {(id: string) => void} openOverlayModal
 * @property {(id: string, e?: any) => boolean} closeOverlayModal
 * @property {(msg: string) => void} logNote
 */

/**
 * Creates the Theme Studio, Seasonal Wallpaper, and LeafPulse Pro Upgrade controller.
 * @param {ThemesProDeps} deps
 */
export function createThemesProController(deps) {
  let themePrefs = loadThemePrefs();
  let themePreview = null;
  let themePreviewTimer = null;
  let selectedProPlanId = 'annual';
  let activeProFeatureKey = 'theme_pack';
  let proCheckoutBusy = false;

  function stopThemePreviewTimer() {
    if (themePreviewTimer) {
      clearInterval(themePreviewTimer);
      themePreviewTimer = null;
    }
  }

  function clearThemePreviewState() {
    themePreview = null;
    stopThemePreviewTimer();
  }

  function commitActivePreviewToPro() {
    if (isProUnlocked() && themePreview) {
      if (themePreview.kind === 'theme' && COLOR_THEMES[themePreview.id]) {
        themePrefs.activeThemeId = themePreview.id;
      } else if (themePreview.kind === 'holiday' && HOLIDAY_PACKS[themePreview.id]) {
        themePrefs.holidayOverrideId = themePreview.id;
      }
      themePrefs = saveThemePrefs(themePrefs);
      clearThemePreviewState();
    }
  }

  function refreshCockpitAppearance() {
    if (themePreview && themePreview.expiresAt && Date.now() >= themePreview.expiresAt) {
      clearThemePreviewState();
    }
    const proUnlocked = isProUnlocked();
    const proStatus = getProStatus();
    const resolved = resolveActiveAppearance({
      prefs: themePrefs,
      isPro: proUnlocked,
      preview: themePreview
    });

    applyAppearanceToDom(resolved);

    const reducedMotion = Boolean(
      deps.motionState?.reducedMotion ||
      (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    );
    setStageHolidayAmbience(deps.stageFx, {
      preset: resolved.particlePreset,
      particleColor: resolved.particleColor,
      themeIdleColor: resolved.theme.particleIdle,
      reducedMotion
    });

    syncSeasonalWallpaper(deps.seasonalWallpaper, {
      canvas: document.getElementById('seasonalAmbientCanvas'),
      preset: resolved.particlePreset,
      color: resolved.particleColor,
      reducedMotion,
      hidden: typeof document !== 'undefined' && Boolean(document.hidden)
    });

    const lockFree = !proUnlocked;
    document.querySelectorAll('#facePillBar [data-face="pro"], #facePillBar [data-face="lab"], #facePickerOverlay .face-card[data-face="pro"], #facePickerOverlay .face-card[data-face="lab"]').forEach((el) => {
      el.classList.toggle('is-pro-locked', lockFree);
    });
    document.querySelector('#lmInspTabs [data-ltab="electrochem"]')?.classList.toggle('is-pro-locked', lockFree);
    document.querySelector('#lmCoachingRow [data-coach="master"]')?.classList.toggle('is-pro-locked', lockFree);
    document.getElementById('chg-80')?.classList.toggle('is-pro-locked', lockFree);
    document.getElementById('chg-90')?.classList.toggle('is-pro-locked', lockFree);
    document.getElementById('acBgServiceBtn')?.classList.toggle('is-pro-locked', lockFree);
    document.getElementById('manualCanSendBtn')?.classList.toggle('is-pro-locked', lockFree);

    const banner = document.getElementById('themePreviewBanner');
    if (banner) {
      banner.classList.toggle('visible', resolved.isPreview);
      if (document.body) document.body.classList.toggle('theme-preview-active', resolved.isPreview);
      if (resolved.isPreview) {
        deps.setTxtIf(document.getElementById('tpbTitle'), `Previewing ${resolved.previewTargetName}`);
        deps.setTxtIf(
          document.getElementById('tpbCountdown'),
          `${resolved.previewRemainingSec}s live cockpit preview · Tap Unlock Pro to keep`
        );
        const fill = document.getElementById('tpbProgressFill');
        if (fill && themePreview?.expiresAt) {
          const frac = Math.max(0, Math.min(1, (themePreview.expiresAt - Date.now()) / PREVIEW_DURATION_MS));
          deps.setStyleIf(fill, 'transform', `scaleX(${frac.toFixed(3)})`);
        }
      }
    }

    const studioBtn = document.getElementById('themeStudioBtn');
    if (studioBtn) {
      const customActive = resolved.isPreview || resolved.theme.id !== 'obsidian_pulse' || Boolean(resolved.holiday);
      studioBtn.classList.toggle('has-custom-theme', customActive);
    }

    const ctrlThemeBtn = document.getElementById('ctrlThemeBtn');
    if (ctrlThemeBtn) {
      const label = resolved.holiday
        ? `${resolved.theme.name} · ${resolved.holiday.name}`
        : resolved.theme.name;
      deps.setTxtIf(ctrlThemeBtn, label);
    }
    const ctrlProBtn = document.getElementById('ctrlProBtn');
    if (ctrlProBtn) {
      deps.setTxtIf(ctrlProBtn, proUnlocked ? `${proStatus.statusLabel} · Active` : 'Free Core · Upgrade');
    }

    const tsProBtn = document.getElementById('tsProBadgeBtn');
    if (tsProBtn) {
      tsProBtn.classList.toggle('is-pro', proUnlocked);
      deps.setTxtIf(tsProBtn, proUnlocked ? proStatus.statusLabel : 'Unlock Pro');
    }

    const tsSubNote = document.getElementById('tsSubNote');
    if (tsSubNote) {
      deps.setTxtIf(
        tsSubNote,
        proUnlocked
          ? '4K studio material textures carried across all 5 screens. Tap any finish or seasonal pack to equip immediately.'
          : '4K studio material textures carried across all 5 screens. Tap any Pro finish for a live 12s preview.'
      );
    }

    const tsActiveMeta = document.getElementById('tsActiveThemeMeta');
    if (tsActiveMeta) {
      const suffix = resolved.holiday ? `${resolved.theme.name} · ${resolved.holiday.name}` : resolved.theme.name;
      deps.setTxtIf(tsActiveMeta, resolved.isPreview ? `Preview · ${resolved.previewTargetName}` : suffix);
    }

    const tsCalMeta = document.getElementById('tsCalendarMeta');
    if (tsCalMeta) {
      deps.setTxtIf(
        tsCalMeta,
        resolved.calendarHoliday
          ? `In Season · ${resolved.calendarHoliday.name}`
          : 'Year-Round Equip + Auto-Season'
      );
    }

    const autoHolBtn = document.getElementById('autoHolidayToggleBtn');
    if (autoHolBtn) {
      const on = themePrefs.autoHolidayEnabled !== false;
      autoHolBtn.classList.toggle('active', on);
      autoHolBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      deps.setTxtIf(autoHolBtn, on ? 'On' : 'Off');
    }

    const motesBtn = document.getElementById('holidayParticlesToggleBtn');
    if (motesBtn) {
      const on = themePrefs.holidayParticlesEnabled !== false;
      motesBtn.classList.toggle('active', on);
      motesBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      deps.setTxtIf(motesBtn, on ? 'On' : 'Off');
    }

    const tsModal = document.getElementById('themeStudioModal');
    if (tsModal && tsModal.classList.contains('open')) {
      renderThemeStudioCatalog(resolved, proUnlocked);
    }
  }

  function renderThemeStudioCatalog(resolved = null, proUnlocked = isProUnlocked()) {
    const cur = resolved || resolveActiveAppearance({
      prefs: themePrefs,
      isPro: proUnlocked,
      preview: themePreview
    });

    const heroImg = document.getElementById('tsActiveHeroImg');
    const activeHeroTex = (cur.holiday && cur.holiday.textureUrl) ? cur.holiday.textureUrl : cur.theme.textureUrl;
    if (heroImg && activeHeroTex && heroImg.getAttribute('src') !== activeHeroTex) {
      heroImg.setAttribute('src', activeHeroTex);
    }
    deps.setTxtIf(
      document.getElementById('tsActiveHeroKicker'),
      cur.isPreview
        ? `Live 12s Preview · ${cur.previewRemainingSec}s Remaining`
        : (proUnlocked ? 'Active 4K Finish · Applied Across All 5 Screens' : 'Active Free Finish · Applied Across All 5 Screens')
    );
    deps.setTxtIf(
      document.getElementById('tsActiveHeroName'),
      cur.holiday ? `${cur.theme.name} × ${cur.holiday.name}` : cur.theme.name
    );
    deps.setTxtIf(
      document.getElementById('tsActiveHeroMeta'),
      cur.holiday
        ? `${cur.theme.materialLabel} · ${cur.holiday.finishLabel}`
        : `${cur.theme.materialLabel} · ${cur.calendarHoliday ? `${cur.calendarHoliday.name} In Season` : 'Calendar Auto-Trigger Ready'}`
    );

    const grid = document.getElementById('themeCatalogGrid');
    if (grid) {
      grid.textContent = '';
      for (const t of getThemeCatalogList()) {
        const isEquipped = !cur.isPreview && cur.theme.id === t.id;
        const isPrev = cur.isPreview && cur.previewKind === 'theme' && cur.previewId === t.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'theme-card-btn' + (isEquipped ? ' is-active' : '') + (isPrev ? ' is-preview' : '');
        btn.setAttribute('aria-pressed', isEquipped ? 'true' : 'false');
        btn.addEventListener('click', () => selectColorTheme(t.id));

        if (t.textureUrl) {
          const img = document.createElement('img');
          img.className = 'theme-card-tex';
          img.src = t.textureUrl;
          img.alt = '';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.referrerPolicy = 'no-referrer';
          img.setAttribute('aria-hidden', 'true');
          btn.appendChild(img);
        }
        const scrim = document.createElement('div');
        scrim.className = 'theme-card-scrim';
        scrim.setAttribute('aria-hidden', 'true');
        btn.appendChild(scrim);

        const top = document.createElement('div');
        top.className = 'theme-card-top';

        const swWrap = document.createElement('span');
        swWrap.className = 'theme-swatches';
        for (const hex of t.swatches) {
          const dot = document.createElement('span');
          dot.className = 'theme-swatch-dot';
          dot.style.background = hex;
          swWrap.appendChild(dot);
        }

        const tierTxt = document.createElement('span');
        tierTxt.className = 'theme-tier-txt';
        if (isPrev) tierTxt.textContent = 'Previewing';
        else if (isEquipped) tierTxt.textContent = 'Active';
        else if (t.tier === 'free') tierTxt.textContent = 'Free';
        else tierTxt.textContent = proUnlocked ? 'Pro · Equip' : 'Pro · Preview';

        top.appendChild(swWrap);
        top.appendChild(tierTxt);

        const textWrap = document.createElement('div');
        textWrap.className = 'theme-card-copy';
        const nameEl = document.createElement('div');
        nameEl.className = 'theme-card-name';
        nameEl.textContent = t.name;
        const matEl = document.createElement('div');
        matEl.className = 'theme-card-mat';
        matEl.textContent = t.materialLabel || t.subtitle;
        textWrap.appendChild(nameEl);
        textWrap.appendChild(matEl);

        btn.appendChild(top);
        btn.appendChild(textWrap);
        grid.appendChild(btn);
      }
    }

    const hList = document.getElementById('holidayCatalogList');
    if (hList) {
      hList.textContent = '';
      for (const h of getHolidayPackList()) {
        const isEquipped = !cur.isPreview && cur.holiday && cur.holiday.id === h.id;
        const isPrev = cur.isPreview && cur.previewKind === 'holiday' && cur.previewId === h.id;
        const isInSeason = cur.calendarHoliday && cur.calendarHoliday.id === h.id;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'holiday-row-btn' + (isEquipped ? ' is-active' : '') + (isPrev ? ' is-preview' : '');
        btn.setAttribute('aria-pressed', isEquipped ? 'true' : 'false');
        btn.addEventListener('click', () => selectHolidayPack(h.id));

        const left = document.createElement('div');
        left.className = 'holiday-row-left';

        const tile = document.createElement('span');
        tile.className = 'holiday-swatch-tile';
        tile.dataset.holidayTex = h.id;
        tile.setAttribute('aria-hidden', 'true');
        if (h.textureUrl) {
          const hImg = document.createElement('img');
          hImg.className = 'holiday-tile-tex';
          hImg.src = h.textureUrl;
          hImg.alt = '';
          hImg.loading = 'lazy';
          hImg.decoding = 'async';
          hImg.referrerPolicy = 'no-referrer';
          hImg.setAttribute('aria-hidden', 'true');
          tile.appendChild(hImg);
        }

        const titles = document.createElement('div');
        titles.className = 'holiday-row-titles';
        const nameEl = document.createElement('div');
        nameEl.className = 'holiday-row-name';
        nameEl.textContent = h.name;
        const subEl = document.createElement('div');
        subEl.className = 'holiday-row-sub';
        subEl.textContent = `${h.windowLabel} · ${h.finishLabel || h.subtitle}`;
        titles.appendChild(nameEl);
        titles.appendChild(subEl);

        left.appendChild(tile);
        left.appendChild(titles);

        const meta = document.createElement('div');
        meta.className = 'holiday-row-meta';
        if (isPrev) meta.textContent = 'Previewing';
        else if (isEquipped) meta.textContent = cur.holidaySource === 'manual' ? 'Equipped · Tap off' : 'Auto Active';
        else if (proUnlocked) meta.textContent = isInSeason ? 'In Season · Equip' : 'Equip Now';
        else meta.textContent = 'Pro · Preview';

        btn.appendChild(left);
        btn.appendChild(meta);
        hList.appendChild(btn);
      }
    }
  }

  function startLiveAppearancePreview(kind, id) {
    themePreview = {
      kind,
      id,
      expiresAt: Date.now() + PREVIEW_DURATION_MS
    };
    stopThemePreviewTimer();
    themePreviewTimer = setInterval(() => {
      if (!themePreview || Date.now() >= themePreview.expiresAt) {
        clearThemePreviewState();
        refreshCockpitAppearance();
        return;
      }
      refreshCockpitAppearance();
    }, 250);
    deps.closeOverlayModal('themeStudioModal');
    refreshCockpitAppearance();
  }

  function openThemeStudio() {
    haptic('light');
    deps.openOverlayModal('themeStudioModal');
    refreshCockpitAppearance();
    renderThemeStudioCatalog();
  }

  function closeThemeStudio(e) {
    deps.closeOverlayModal('themeStudioModal', e);
  }

  function selectColorTheme(themeId) {
    const target = COLOR_THEMES[themeId];
    if (!target) return;
    haptic('select');
    if (target.tier === 'free' || isProUnlocked()) {
      clearThemePreviewState();
      themePrefs.activeThemeId = target.id;
      themePrefs = saveThemePrefs(themePrefs);
      refreshCockpitAppearance();
      deps.logNote(`Cockpit theme set to ${target.name}.`);
      return;
    }
    startLiveAppearancePreview('theme', target.id);
  }

  function selectHolidayPack(packId) {
    const pack = HOLIDAY_PACKS[packId];
    if (!pack) return;
    haptic('select');
    if (isProUnlocked()) {
      clearThemePreviewState();
      themePrefs.holidayOverrideId = themePrefs.holidayOverrideId === pack.id ? 'none' : pack.id;
      themePrefs = saveThemePrefs(themePrefs);
      refreshCockpitAppearance();
      deps.logNote(
        themePrefs.holidayOverrideId === pack.id
          ? `Holiday pack equipped: ${pack.name}.`
          : `${pack.name} manual override cleared.`
      );
      return;
    }
    startLiveAppearancePreview('holiday', pack.id);
  }

  function revertThemePreview() {
    haptic('light');
    clearThemePreviewState();
    refreshCockpitAppearance();
  }

  function toggleAutoHolidayPacks() {
    haptic('tick');
    themePrefs.autoHolidayEnabled = !themePrefs.autoHolidayEnabled;
    themePrefs = saveThemePrefs(themePrefs);
    refreshCockpitAppearance();
  }

  function toggleHolidayParticles() {
    haptic('tick');
    themePrefs.holidayParticlesEnabled = !themePrefs.holidayParticlesEnabled;
    themePrefs = saveThemePrefs(themePrefs);
    refreshCockpitAppearance();
  }

  function renderProUpgradeModalUI() {
    const status = getProStatus();
    const feat = PRO_FEATURES[activeProFeatureKey] || PRO_FEATURES.theme_pack;

    deps.setTxtIf(
      document.getElementById('proSheetCategory'),
      status.isPro
        ? `LeafPulse Pro Active · ${status.statusLabel}`
        : `${feat.category} · LeafPulse Pro`
    );
    deps.setTxtIf(
      document.getElementById('proSheetTitle'),
      status.isPro ? 'Your LeafPulse Pro Membership' : feat.title
    );
    deps.setTxtIf(
      document.getElementById('proSheetSubtitle'),
      status.isPro
        ? 'All 6-ECU write tools, forensic PDF/CSV reports, ABRP live bridge, 4K material themes, and holiday packs are unlocked across every screen.'
        : feat.subtitle
    );
    deps.setTxtIf(
      document.getElementById('proDealerAnchor'),
      status.isPro
        ? 'Active across Cockpit, Trip, Power, Cells & Tools · 14-day offline garage grace'
        : (feat.dealerAnchor || 'One $180 dealer diagnostic visit = 10 years of LeafPulse Pro')
    );
    const proTex = document.getElementById('proHeroTexImg');
    if (proTex) {
      const curApp = resolveActiveAppearance({ prefs: themePrefs, isPro: status.isPro, preview: themePreview });
      const targetTex = curApp.theme.id !== 'obsidian_pulse' ? curApp.theme.textureUrl : COLOR_THEMES.nismo_carbon.textureUrl;
      if (targetTex && proTex.getAttribute('src') !== targetTex) {
        proTex.setAttribute('src', targetTex);
      }
    }

    const grid = document.getElementById('proPlanGrid');
    if (grid) {
      grid.textContent = '';
      for (const plan of Object.values(PRO_PLANS)) {
        const selected = selectedProPlanId === plan.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'pro-plan-card' + (selected ? ' selected' : '');
        card.setAttribute('aria-pressed', selected ? 'true' : 'false');
        card.addEventListener('click', () => selectProPlan(plan.id));

        const left = document.createElement('div');
        const titleRow = document.createElement('div');
        titleRow.className = 'pro-plan-title-row';
        const nameEl = document.createElement('span');
        nameEl.className = 'pro-plan-name';
        nameEl.textContent = plan.title;
        titleRow.appendChild(nameEl);

        if (plan.badge) {
          const tag = document.createElement('span');
          tag.className = 'pro-plan-tag';
          tag.textContent = `· ${plan.badge}`;
          titleRow.appendChild(tag);
        }

        const subEl = document.createElement('div');
        subEl.className = 'pro-plan-sub';
        subEl.textContent = plan.subNote;
        left.appendChild(titleRow);
        left.appendChild(subEl);

        const price = document.createElement('div');
        price.className = 'pro-plan-price';
        price.textContent = plan.priceLabel;
        const cad = document.createElement('span');
        cad.textContent = plan.cadenceLabel;
        price.appendChild(cad);

        card.appendChild(left);
        card.appendChild(price);
        grid.appendChild(card);
      }
    }

    const cta = /** @type {HTMLButtonElement | null} */ (document.getElementById('proCheckoutBtn'));
    if (cta) {
      const plan = PRO_PLANS[selectedProPlanId] || PRO_PLANS.annual;
      cta.disabled = proCheckoutBusy;
      if (proCheckoutBusy) {
        deps.setTxtIf(cta, 'Connecting to Billing…');
      } else if (status.isPro && status.planType === 'lifetime') {
        deps.setTxtIf(cta, 'Pro Lifetime Unlocked Forever');
      } else if (plan.id === 'annual') {
        deps.setTxtIf(cta, status.isPro ? 'Switch / Renew Annual · $17.99/yr' : 'Start 7-Day Free Trial · $17.99/yr');
      } else if (plan.id === 'lifetime') {
        deps.setTxtIf(cta, 'Unlock Lifetime Forever · $34.99');
      } else {
        deps.setTxtIf(cta, 'Continue with Monthly · $2.99/mo');
      }
    }

    const syncLbl = document.getElementById('proSyncStatusLbl');
    if (syncLbl) {
      deps.setTxtIf(
        syncLbl,
        status.linkedEmailMask
          ? `Synced across devices as ${status.linkedEmailMask}. Enter another email to update.`
          : 'Optional: link an email so your Google Play or RevenueCat Pro unlock syncs across every device. No account required to scan your car.'
      );
    }
  }

  function requirePro(featureKey = 'theme_pack') {
    if (isProUnlocked()) return true;
    haptic('warn');
    openProUpgradeModal(featureKey);
    return false;
  }

  function renderProExclusivesDrawer() {
    const drawer = document.getElementById('proExclusivesDrawer');
    if (!drawer || drawer.childElementCount > 0) return;
    for (const item of MARKET_EXCLUSIVES) {
      const row = document.createElement('div');
      row.className = 'pro-excl-row';

      const top = document.createElement('div');
      top.className = 'pro-excl-top';
      const title = document.createElement('div');
      title.className = 'pro-excl-title';
      title.textContent = item.title;
      const tier = document.createElement('span');
      tier.className = 'pro-excl-tier' + (/^Free/i.test(item.tier) ? ' is-free' : '');
      tier.textContent = item.tier;
      top.appendChild(title);
      top.appendChild(tier);

      const sub = document.createElement('div');
      sub.className = 'pro-excl-sub';
      sub.textContent = item.vsMarket;

      row.appendChild(top);
      row.appendChild(sub);
      drawer.appendChild(row);
    }
  }

  function toggleProExclusives() {
    haptic('tick');
    renderProExclusivesDrawer();
    const btn = document.getElementById('proExclusivesToggle');
    const drawer = document.getElementById('proExclusivesDrawer');
    if (!btn || !drawer) return;
    const open = drawer.hidden;
    drawer.hidden = !open;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function openProUpgradeModal(featureKey = 'theme_pack') {
    haptic('light');
    activeProFeatureKey = PRO_FEATURES[featureKey] ? featureKey : 'theme_pack';
    const fb = document.getElementById('proFeedbackMsg');
    if (fb) fb.textContent = '';
    const exclBtn = document.getElementById('proExclusivesToggle');
    const exclDrawer = document.getElementById('proExclusivesDrawer');
    if (exclBtn) exclBtn.setAttribute('aria-expanded', 'false');
    if (exclDrawer) exclDrawer.hidden = true;
    renderProExclusivesDrawer();
    renderProUpgradeModalUI();
    deps.openOverlayModal('proUpgradeModal');
  }

  function closeProUpgradeModal(e) {
    deps.closeOverlayModal('proUpgradeModal', e);
  }

  function selectProPlan(planId) {
    if (!PRO_PLANS[planId]) return;
    haptic('tick');
    selectedProPlanId = planId;
    renderProUpgradeModalUI();
  }

  function toggleProSyncDrawer() {
    haptic('tick');
    const box = document.getElementById('proSyncBox');
    if (!box) return;
    const hidden = box.style.display === 'none';
    box.style.display = hidden ? 'block' : 'none';
    if (hidden) {
      document.getElementById('proEmailInput')?.focus();
    }
  }

  async function submitProCheckout() {
    if (proCheckoutBusy) return;
    haptic('select');
    proCheckoutBusy = true;
    const fb = document.getElementById('proFeedbackMsg');
    if (fb) fb.textContent = 'Preparing secure checkout…';
    renderProUpgradeModalUI();
    try {
      const res = await startProPurchaseFlow(selectedProPlanId);
      if (fb) fb.textContent = res.message || '';
      haptic(res.ok ? 'success' : 'warn');
      if (res.ok && !res.redirecting) {
        deps.logNote(res.message || 'LeafPulse Pro unlocked.');
      }
    } finally {
      proCheckoutBusy = false;
      renderProUpgradeModalUI();
      refreshCockpitAppearance();
    }
  }

  async function handleRestorePro() {
    haptic('select');
    const fb = document.getElementById('proFeedbackMsg');
    if (fb) fb.textContent = 'Checking Google Play & RevenueCat entitlements…';
    const res = await restoreProPurchases();
    if (fb) fb.textContent = res.message || '';
    haptic(res.ok ? 'success' : 'warn');
    renderProUpgradeModalUI();
    refreshCockpitAppearance();
  }

  async function submitProEmailSync() {
    haptic('select');
    const inp = /** @type {HTMLInputElement | null} */ (document.getElementById('proEmailInput'));
    const btn = /** @type {HTMLButtonElement | null} */ (document.getElementById('proEmailSyncBtn'));
    const fb = document.getElementById('proFeedbackMsg');
    const raw = inp ? inp.value.trim() : '';
    if (btn) btn.disabled = true;
    try {
      const res = await linkCrossPlatformEmail(raw);
      if (fb) fb.textContent = res.message || '';
      haptic(res.ok ? 'success' : 'warn');
      if (res.ok && inp) inp.value = '';
      renderProUpgradeModalUI();
      refreshCockpitAppearance();
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  return {
    refreshCockpitAppearance,
    renderProUpgradeModalUI,
    commitActivePreviewToPro,
    openThemeStudio,
    closeThemeStudio,
    selectColorTheme,
    selectHolidayPack,
    revertThemePreview,
    toggleAutoHolidayPacks,
    toggleHolidayParticles,
    requirePro,
    toggleProExclusives,
    openProUpgradeModal,
    closeProUpgradeModal,
    selectProPlan,
    toggleProSyncDrawer,
    submitProCheckout,
    handleRestorePro,
    submitProEmailSync
  };
}
