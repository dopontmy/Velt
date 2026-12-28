(function () {
  'use strict';

  let LOCALES = { en: {}, hu: {} };
  let currentLang = localStorage.getItem('velt_lang') || 'en';
  let isLinuxPlatform = false;
  let distroName = 'Windows';
  let appLinks = { github: 'https://github.com/dopontmy', website: 'https://velt.hu', discord: 'https://dc.velt.hu', templatesWeb: 'https://velt.hu/template/', support: 'https://github.com/dopontmy/velt/issues', spicetifyDocs: 'https://spicetify.app/docs/getting-started' };
  let curatedApps = [];
  let setupPresets = [];
  let allGames = [];
  let gamesLoadedOnce = false;
  let activeGameFilter = 'all';
  let editingGame = null;
  let selectedAppIds = new Set();
  let updatableApps = [];
  let selectedUpgradeIds = new Set();
  let ignoredUpgradeIds = new Set();

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  const consoleBody = $('console-body');
  const consoleDot = $('console-dot');
  const consoleStatusText = $('console-status-text');

  function t(key) {
    if (isLinuxPlatform) {
      const lxKey = 'lx_' + key;
      const lxVal = (LOCALES[currentLang] && LOCALES[currentLang][lxKey]) || (LOCALES.en && LOCALES.en[lxKey]);
      if (lxVal) return lxVal;
    }
    return (LOCALES[currentLang] && LOCALES[currentLang][key]) || (LOCALES.en && LOCALES.en[key]) || key;
  }

  function applyLinuxUIAdjustments() {
    if (!isLinuxPlatform) return;
    const sel = $('alt-pkg-mgr');
    if (sel && sel.options && sel.options.length >= 2) {
      sel.options[0].textContent = 'Flatpak (Flathub)';
      sel.options[1].textContent = 'AUR (paru / yay)';
    }
    if ($('btn-install-scoop')) $('btn-install-scoop').textContent = '+ Flatpak';
    if ($('btn-install-choco')) $('btn-install-choco').textContent = '+ paru (AUR)';

    const bloatMap = {
      bloat_bing: t('lx_bloat_btn_1'),
      bloat_clipchamp: t('lx_bloat_btn_2'),
      bloat_solitaire: t('lx_bloat_btn_3'),
      bloat_teams: t('lx_bloat_btn_4'),
      bloat_feedback: t('lx_bloat_btn_5'),
      bloat_cortana: t('lx_bloat_btn_6'),
      remove_bitdefender: t('lx_bitdefender_btn')
    };
    Object.entries(bloatMap).forEach(([act, label]) => {
      const el = document.querySelector(`[data-action="${act}"] .tile-title`);
      if (el) el.textContent = label;
    });

    const rtSubs = [
      ['setup_runtimes_vcredist', 'cachyos-gaming-meta / wine'],
      ['setup_runtimes_dotnet', 'dotnet-runtime + sdk'],
      ['setup_runtimes_directx', 'vulkan-tools + vkd3d + mangohud']
    ];
    rtSubs.forEach(([act, sub]) => {
      const el = document.querySelector(`[data-action="${act}"] .tile-sub`);
      if (el) el.textContent = sub;
    });

    const epicFlt = document.querySelector('#game-filters [data-filter="epic"]');
    if (epicFlt) epicFlt.textContent = 'Heroic / Epic';
  }

  function formatBytesUI(bytes) {
    const mb = (Number(bytes) || 0) / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
  }

  const MAX_CONSOLE_LINES = 400;
  let consoleScrollPending = false;

  function debounce(fn, waitMs = 180) {
    let timer = null;
    return (...args) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; fn(...args); }, waitMs);
    };
  }

  function appendLog(text, stream = 'stdout') {
    const ts = new Date().toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const row = document.createElement('div');
    row.className = 'log-line';
    const tSpan = document.createElement('span');
    tSpan.className = 'log-t';
    tSpan.textContent = ts;
    const mSpan = document.createElement('span');
    mSpan.className = 'log-' + stream;
    mSpan.textContent = text;
    row.appendChild(tSpan);
    row.appendChild(mSpan);
    consoleBody.appendChild(row);
    while (consoleBody.childNodes.length > MAX_CONSOLE_LINES) {
      consoleBody.removeChild(consoleBody.firstChild);
    }
    if (!consoleScrollPending) {
      consoleScrollPending = true;
      requestAnimationFrame(() => {
        consoleScrollPending = false;
        consoleBody.scrollTop = consoleBody.scrollHeight;
      });
    }
  }

  window.addEventListener('unhandledrejection', (ev) => {
    const msg = (ev && ev.reason && ev.reason.message) || String((ev && ev.reason) || 'Unexpected async error');
    appendLog(`[UI Error] ${msg}`, 'stderr');
  });

  /* ================= THEME, ACCENT & LANGUAGE ================= */
  const VALID_THEMES = ['dark', 'oled', 'midnight', 'nord', 'dracula', 'carbon', 'light'];
  const ACCENT_PRESETS = {
    emerald: '#3fb950',
    gold: '#baa868',
    blue: '#388bfd',
    purple: '#a371f7',
    red: '#f85149',
    cyan: '#22d3ee',
    orange: '#f97316',
    pink: '#ec4899'
  };

  function normalizeHexColor(raw) {
    let s = String(raw || '').trim();
    if (!s.startsWith('#')) s = '#' + s;
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    }
    return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : null;
  }

  function applyTheme(theme) {
    const next = VALID_THEMES.includes(theme) ? theme : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('velt_theme', next);
    document.querySelectorAll('#theme-grid .theme-card').forEach((card) => {
      card.classList.toggle('active', card.dataset.themePick === next);
    });
  }

  function applyCustomAccentHex(rawHex, persist = true) {
    const hex = normalizeHexColor(rawHex);
    if (!hex) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const textCol = lum > 0.58 ? '#0f1115' : '#ffffff';

    document.documentElement.setAttribute('data-accent', 'custom');
    document.documentElement.style.setProperty('--accent', hex);
    document.documentElement.style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.16)`);
    document.documentElement.style.setProperty('--accent-text', textCol);

    if (persist) {
      localStorage.setItem('velt_accent', 'custom');
      localStorage.setItem('velt_accent_custom', hex);
    }

    document.querySelectorAll('#accent-dots [data-c]').forEach((el) => {
      el.classList.remove('active');
    });
    if ($('set-custom-color')) $('set-custom-color').value = hex;
    if ($('set-custom-hex')) $('set-custom-hex').value = hex.toUpperCase();
    if ($('set-accent-preview')) $('set-accent-preview').textContent = hex.toUpperCase();
    return true;
  }

  function applyAccent(color, customHex = null) {
    if (color === 'custom') {
      const hex = customHex || localStorage.getItem('velt_accent_custom') || '#3fb950';
      if (applyCustomAccentHex(hex, true)) return;
    }
    const c = Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, color) ? color : 'emerald';
    document.documentElement.style.removeProperty('--accent');
    document.documentElement.style.removeProperty('--accent-soft');
    document.documentElement.style.removeProperty('--accent-text');
    document.documentElement.setAttribute('data-accent', c);
    localStorage.setItem('velt_accent', c);

    document.querySelectorAll('#accent-dots .accent-pill').forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.c === c);
    });

    const presetHex = ACCENT_PRESETS[c];
    if ($('set-custom-color')) $('set-custom-color').value = presetHex;
    if ($('set-custom-hex')) $('set-custom-hex').value = presetHex.toUpperCase();
    if ($('set-accent-preview')) $('set-accent-preview').textContent = presetHex.toUpperCase();
  }

  function applyLanguage(lang) {
    currentLang = lang === 'hu' ? 'hu' : 'en';
    localStorage.setItem('velt_lang', currentLang);
    document.documentElement.lang = currentLang;
    if ($('lang-en')) $('lang-en').classList.toggle('active', currentLang === 'en');
    if ($('lang-hu')) $('lang-hu').classList.toggle('active', currentLang === 'hu');
    if ($('set-lang-en')) $('set-lang-en').classList.toggle('active', currentLang === 'en');
    if ($('set-lang-hu')) $('set-lang-hu').classList.toggle('active', currentLang === 'hu');

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (k) el.textContent = t(k);
    });

    $('app-search').placeholder = t('search_placeholder');
    $('winget-store-input').placeholder = t('store_placeholder');
    $('alt-pkg-name').placeholder = t('alt_pkg_placeholder');
    $('game-search').placeholder = t('game_search_placeholder');
    $('cmd-input').placeholder = t('cmd_placeholder');

    if ($('tpl-feed-search')) $('tpl-feed-search').placeholder = t('tpl_search_ph');
    if ($('tpl-app-search')) $('tpl-app-search').placeholder = t('search_placeholder');
    if ($('adm-search')) $('adm-search').placeholder = t('tpl_search_ph');
    renderAuthState();
    renderSetupPresets();
    renderTemplateAppPicker();
    renderTemplatesFeed();
    renderTplCloudActions();
    renderAdminList();
    renderTplCmdList();
    updateTplSummary();
    renderAppLibrary();
    renderUpgradesList();
    renderGamesGrid();
    applyLinuxUIAdjustments();
    if (cachedReleases.length) renderChangelogList();
  }

  /* ================= NAVIGATION & WINDOW ================= */
  function switchToTab(tab) {
    if (tab === 'admin' && !(authState.loggedIn && authState.user && authState.user.isAdmin)) {
      return;
    }
    document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.view-pane').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
    if (tab === 'system') { refreshTempStats(); refreshPrefetchStats(); refreshSchedStatus(); }
    if (tab === 'games' && !gamesLoadedOnce) scanGamesLibrary();
    if (tab === 'templates') refreshTemplatesView();
    if (tab === 'admin') refreshAdminView();
    if (tab === 'changelog') refreshChangelogView();
    if (tab === 'network') refreshHardwareInfo();
    if (tab === 'tweaks') refreshTweakBackups();
    if (tab === 'apps') refreshAltPkgStatus();
  }

  $('btn-min').addEventListener('click', () => window.velt.window.minimize());
  $('btn-max').addEventListener('click', () => window.velt.window.toggleMaximize());
  $('btn-close').addEventListener('click', () => window.velt.window.close());

  document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchToTab(btn.dataset.tab));
  });

  document.querySelectorAll('#theme-grid .theme-card').forEach((card) => {
    card.addEventListener('click', () => applyTheme(card.dataset.themePick));
  });

  document.querySelectorAll('#accent-dots .accent-pill').forEach((pill) => {
    pill.addEventListener('click', () => applyAccent(pill.dataset.c));
  });

  if ($('set-custom-color')) {
    $('set-custom-color').addEventListener('input', (e) => {
      applyCustomAccentHex(e.target.value, true);
    });
  }
  if ($('btn-set-custom-apply')) {
    $('btn-set-custom-apply').addEventListener('click', () => {
      applyCustomAccentHex($('set-custom-hex').value, true);
    });
  }
  if ($('set-custom-hex')) {
    $('set-custom-hex').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCustomAccentHex($('set-custom-hex').value, true);
    });
  }
  if ($('btn-set-reset-all')) {
    $('btn-set-reset-all').addEventListener('click', () => {
      localStorage.removeItem('velt_accent_custom');
      applyTheme('dark');
      applyAccent('emerald');
    });
  }

  $('lang-en').addEventListener('click', () => applyLanguage('en'));
  $('lang-hu').addEventListener('click', () => applyLanguage('hu'));
  if ($('set-lang-en')) $('set-lang-en').addEventListener('click', () => applyLanguage('en'));
  if ($('set-lang-hu')) $('set-lang-hu').addEventListener('click', () => applyLanguage('hu'));

  if ($('cb-autostart')) {
    $('cb-autostart').addEventListener('change', async (e) => {
      const res = await window.velt.setSettings({ openAtLogin: e.target.checked });
      if (res && !res.ok) {
        $('cb-autostart').checked = !e.target.checked;
      }
    });
  }
  $('cb-tray-minimize').addEventListener('change', (e) => {
    window.velt.setSettings({ minimizeToTray: e.target.checked });
  });
  if ($('cb-notifications')) {
    $('cb-notifications').addEventListener('change', (e) => {
      window.velt.setSettings({ notifications: e.target.checked });
    });
  }
  if ($('btn-set-check-update')) {
    $('btn-set-check-update').addEventListener('click', () => $('app-ver').click());
  }
  if ($('btn-set-open-changelog')) {
    $('btn-set-open-changelog').addEventListener('click', () => switchToTab('changelog'));
  }
  if ($('btn-set-open-logs')) {
    $('btn-set-open-logs').addEventListener('click', () => window.velt.openLogFolder());
  }
  if ($('btn-set-copy-diag')) {
    $('btn-set-copy-diag').addEventListener('click', () => $('btn-copy-diag').click());
  }

  $('link-discord').addEventListener('click', () => window.velt.openExternal(appLinks.discord));
  $('btn-tb-discord').addEventListener('click', () => window.velt.openExternal(appLinks.discord));
  $('link-github').addEventListener('click', () => window.velt.openExternal(appLinks.github));
  $('link-website').addEventListener('click', () => window.velt.openExternal(appLinks.website));
  $('link-support').addEventListener('click', () => window.velt.openExternal(appLinks.support));
  $('btn-docs').addEventListener('click', () => window.velt.openExternal(appLinks.spicetifyDocs));
  $('btn-open-spotify').addEventListener('click', () => window.velt.openSpotify());

  /* ================= ADMIN & WINGET CHECK ================= */
  async function initAdminBanners() {
    const admin = await window.velt.isAdmin();
    document.querySelectorAll('[data-admin-banner]').forEach((el) => el.classList.toggle('visible', !admin));
    document.querySelectorAll('.btn-relaunch-admin').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const res = await window.velt.relaunchAdmin();
        if (res && !res.ok && res.error) { btn.disabled = false; appendLog(res.error, 'stderr'); }
      });
    });
  }

  async function initWingetCheck() {
    const res = await window.velt.checkWinget();
    const dot = $('winget-dot');
    const txt = $('winget-txt');
    const banner = $('winget-banner');
    if (res && res.installed) {
      dot.className = res.outdated ? 'dot warn' : 'dot ok';
      txt.textContent = isLinuxPlatform ? res.version : `winget ${res.version}`;
      if (res.outdated) {
        $('winget-banner-msg').textContent = `${isLinuxPlatform ? 'pacman' : 'winget'} (${res.version}) is outdated.`;
        banner.classList.add('visible');
      } else {
        banner.classList.remove('visible');
      }
    } else {
      dot.className = 'dot err';
      txt.textContent = t('winget_missing');
      $('winget-banner-msg').textContent = isLinuxPlatform ? 'pacman was not found on this system.' : 'winget.exe was not found on this PC.';
      banner.classList.add('visible');
    }
  }

  $('btn-repair-winget').addEventListener('click', () => window.velt.repairWinget());

  /* ================= CONSOLE, QUEUE, LOGS & DIAGNOSTICS ================= */
  $('btn-clear-log').addEventListener('click', () => { consoleBody.innerHTML = ''; });
  $('btn-open-logs').addEventListener('click', () => window.velt.openLogFolder());
  $('btn-stop').addEventListener('click', () => window.velt.cancelAction());
  $('btn-queue-clear').addEventListener('click', () => window.velt.queue.clear());

  $('btn-copy-diag').addEventListener('click', async () => {
    const res = await window.velt.getDiagnostics();
    if (res && res.ok && res.report) {
      await navigator.clipboard.writeText(res.report);
      const b = $('btn-copy-diag');
      b.textContent = t('btn_copied');
      setTimeout(() => { b.textContent = t('btn_copy_diag'); }, 1600);
    }
  });

  window.velt.onOutput((d) => appendLog(d.text, d.stream || 'stdout'));

  window.velt.onStatus((st) => {
    if (st.running) {
      consoleDot.className = 'dot warn';
      consoleStatusText.textContent = `${t('console_running')}: ${st.command}`;
      $('btn-stop').classList.remove('hidden');
    } else {
      $('btn-stop').classList.add('hidden');
      const sec = ((st.durationMs || 0) / 1000).toFixed(1);
      if (st.success) {
        consoleDot.className = 'dot ok';
        consoleStatusText.textContent = `${t('console_done')} (${sec}s)`;
        appendLog(`Exit code 0 (${sec}s)`, 'ok');
      } else {
        consoleDot.className = 'dot err';
        consoleStatusText.textContent = `${t('console_failed')} (code ${st.code})`;
        appendLog(`Exit code ${st.code}`, 'stderr');
      }
      refreshEnv();
      refreshTweakBackups();
      refreshSchedStatus();
    }
  });

  window.velt.queue.onUpdate((q) => {
    const box = $('queue-pills');
    box.innerHTML = '';
    const items = (q && Array.isArray(q.items)) ? q.items : [];
    $('btn-queue-clear').classList.toggle('hidden', items.length === 0);
    items.forEach((job) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'q-pill';
      pill.textContent = `${job.label} ✕`;
      pill.title = 'Click to remove from queue';
      pill.addEventListener('click', () => window.velt.queue.remove(job.id));
      box.appendChild(pill);
    });
  });

  document.querySelectorAll('[data-action]').forEach((el) => {
    el.addEventListener('click', async () => {
      const res = await window.velt.runAction(el.dataset.action);
      if (res && !res.ok && res.error) appendLog(res.error, 'stderr');
    });
  });

  document.querySelectorAll('[data-sysuri]').forEach((el) => {
    el.addEventListener('click', () => window.velt.openSystemUri(el.dataset.sysuri));
  });

  /* ================= QUICK SETUP PRESETS & CONFIGURE PROFILES ================= */
  function renderSetupPresets() {
    const grid = $('setup-presets-grid');
    if (!grid) return;
    grid.innerHTML = '';
    setupPresets.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'preset-card flex-col';
      const title = currentLang === 'hu' ? p.nameHu : p.nameEn;
      const desc = currentLang === 'hu' ? p.descHu : p.descEn;
      card.innerHTML = `<div class="tile-title">${escapeHtml(title)} (${Number(p.apps.length) || 0})</div><div class="panel-desc">${escapeHtml(desc)}</div>`;
      const row = document.createElement('div');
      row.className = 'flex-row';
      const bSel = document.createElement('button');
      bSel.type = 'button';
      bSel.className = 'btn btn-sm';
      bSel.textContent = t('btn_select_pack');
      bSel.addEventListener('click', () => {
        selectedAppIds = new Set(p.apps);
        renderAppLibrary();
        switchToTab('apps');
      });
      const bInst = document.createElement('button');
      bInst.type = 'button';
      bInst.className = 'btn btn-primary btn-sm';
      bInst.textContent = t('btn_install_pack');
      bInst.addEventListener('click', () => window.velt.wingetBatch(p.apps));
      row.appendChild(bSel);
      row.appendChild(bInst);
      card.appendChild(row);
      grid.appendChild(card);
    });
  }

  document.querySelectorAll('[data-profile-apply]').forEach((b) => {
    b.addEventListener('click', () => window.velt.wingetConfigureApply(b.dataset.profileApply));
  });
  document.querySelectorAll('[data-profile-export]').forEach((b) => {
    b.addEventListener('click', async () => {
      const res = await window.velt.wingetConfigureExport(b.dataset.profileExport);
      if (res && res.ok) appendLog(`Exported YAML profile: ${res.path}`, 'ok');
    });
  });

  /* ================= SPICETIFY ENV ================= */
  async function refreshEnv() {
    const res = await window.velt.checkEnv();
    $('dot-cli').className = res.spicetifyInstalled ? 'dot ok' : 'dot err';
    $('txt-cli').textContent = res.spicetifyInstalled ? `CLI: v${res.spicetifyVersion}` : `CLI: ${t('cli_missing')}`;
    $('dot-spot').className = res.spotifyRunning ? 'dot ok' : 'dot warn';
    $('txt-spot').textContent = `Spotify: ${res.spotifyRunning ? t('spot_running') : t('spot_stopped')}`;
  }
  $('btn-env-refresh').addEventListener('click', refreshEnv);

  /* ================= REVERSIBLE TWEAKS ================= */
  async function refreshTweakBackups() {
    const backups = await window.velt.tweaks.listBackups();
    document.querySelectorAll('[data-backup-badge]').forEach((el) => {
      const id = el.dataset.backupBadge;
      el.textContent = backups && backups[id] ? '✓ Backed up' : '';
    });
  }

  document.querySelectorAll('[data-tweak-apply]').forEach((b) => {
    b.addEventListener('click', () => window.velt.tweaks.apply(b.dataset.tweakApply));
  });
  document.querySelectorAll('[data-tweak-restore]').forEach((b) => {
    b.addEventListener('click', () => window.velt.tweaks.restore(b.dataset.tweakRestore));
  });

  /* ================= PACKAGES: UPGRADES, EXPORT/IMPORT, STORE, SCOOP/CHOCO, CURATED ================= */
  $('btn-export-pkg').addEventListener('click', () => window.velt.wingetExport());
  $('btn-import-pkg').addEventListener('click', () => window.velt.wingetImport());

  function renderUpgradesList() {
    const box = $('upgrades-list');
    if (!box) return;
    box.innerHTML = '';
    if (!updatableApps.length) {
      box.innerHTML = `<div class="panel-desc">${escapeHtml(t('upg_empty'))}</div>`;
      $('btn-update-selected').disabled = true;
      return;
    }
    updatableApps.forEach((item) => {
      const isIgnored = ignoredUpgradeIds.has(item.id);
      const row = document.createElement('div');
      row.className = 'list-row' + (isIgnored ? ' ignored' : '');

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !isIgnored && selectedUpgradeIds.has(item.id);
      cb.disabled = isIgnored;
      cb.addEventListener('change', () => {
        if (cb.checked) selectedUpgradeIds.add(item.id);
        else selectedUpgradeIds.delete(item.id);
        $('btn-update-selected').disabled = selectedUpgradeIds.size === 0;
      });

      const meta = document.createElement('div');
      meta.className = 'list-meta';
      meta.innerHTML = `<div class="list-title">${escapeHtml(item.name)}</div><div class="list-sub">${escapeHtml(item.id)} (${escapeHtml(item.currentVersion)} → ${escapeHtml(item.availableVersion)})</div>`;

      const ignBtn = document.createElement('button');
      ignBtn.type = 'button';
      ignBtn.className = 'btn btn-sm';
      ignBtn.textContent = isIgnored ? t('btn_unignore') : t('btn_ignore');
      ignBtn.addEventListener('click', async () => {
        const res = await window.velt.wingetIgnoredToggle(item.id);
        if (res && res.ok) {
          ignoredUpgradeIds = new Set(res.ignored || []);
          if (ignoredUpgradeIds.has(item.id)) selectedUpgradeIds.delete(item.id);
          renderUpgradesList();
        }
      });

      row.appendChild(cb);
      row.appendChild(meta);
      row.appendChild(ignBtn);
      box.appendChild(row);
    });
    $('btn-update-selected').disabled = selectedUpgradeIds.size === 0;
  }

  $('btn-check-upgrades').addEventListener('click', async () => {
    const btn = $('btn-check-upgrades');
    btn.disabled = true;
    $('upgrades-list').innerHTML = `<div class="panel-desc">${escapeHtml(t('store_searching'))}</div>`;
    const [ign, res] = await Promise.all([window.velt.wingetIgnoredGet(), window.velt.wingetUpgrades()]);
    btn.disabled = false;
    ignoredUpgradeIds = new Set(Array.isArray(ign) ? ign : []);
    updatableApps = (res && res.ok && Array.isArray(res.upgrades)) ? res.upgrades : [];
    selectedUpgradeIds = new Set(updatableApps.filter((u) => !ignoredUpgradeIds.has(u.id)).map((u) => u.id));
    if (updatableApps.length === 0) {
      $('upgrades-list').innerHTML = `<div class="panel-desc">${escapeHtml(t('upg_none'))}</div>`;
      $('btn-update-selected').disabled = true;
    } else {
      renderUpgradesList();
    }
  });

  $('btn-update-selected').addEventListener('click', () => {
    if (selectedUpgradeIds.size > 0) window.velt.wingetUpgradeBatch(Array.from(selectedUpgradeIds));
  });

  // Universal Winget Store Search
  async function runStoreSearch() {
    const q = $('winget-store-input').value.trim();
    if (q.length < 2) return;
    $('btn-winget-search').disabled = true;
    $('winget-store-results').innerHTML = `<div class="panel-desc">${escapeHtml(t('store_searching'))}</div>`;
    const res = await window.velt.wingetSearch(q);
    $('btn-winget-search').disabled = false;
    const box = $('winget-store-results');
    box.innerHTML = '';
    if (!res || !res.ok || !res.results.length) {
      box.innerHTML = `<div class="panel-desc">${escapeHtml((res && res.error) || t('store_no_results'))}</div>`;
      return;
    }
    $('store-status-chip').textContent = `${res.results.length} ${t('store_results_count')}`;
    res.results.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      const meta = document.createElement('div');
      meta.className = 'list-meta';
      meta.innerHTML = `<div class="list-title">${escapeHtml(item.name)} (${escapeHtml(item.version)})</div><div class="list-sub">${escapeHtml(item.id)}</div>`;
      const b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'btn btn-primary btn-sm'; b1.textContent = t('btn_install');
      b1.addEventListener('click', () => window.velt.wingetApp('install', item.id));
      const b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'btn btn-danger btn-sm'; b2.textContent = t('btn_uninstall');
      b2.addEventListener('click', () => window.velt.wingetApp('uninstall', item.id));
      row.appendChild(meta); row.appendChild(b1); row.appendChild(b2);
      box.appendChild(row);
    });
  }
  $('btn-winget-search').addEventListener('click', runStoreSearch);
  $('winget-store-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') runStoreSearch(); });

  // Scoop & Chocolatey
  async function refreshAltPkgStatus() {
    const res = await window.velt.altPkgCheck();
    const sLbl = (res && res.scoopLabel) || (isLinuxPlatform ? 'Flatpak' : 'Scoop');
    const cLbl = (res && res.chocoLabel) || (isLinuxPlatform ? 'AUR' : 'Choco');
    $('scoop-status').textContent = `${sLbl}: ${res && res.scoop ? 'OK' : 'Off'}`;
    $('choco-status').textContent = `${cLbl}: ${res && res.choco ? 'OK' : 'Off'}`;
  }
  $('btn-install-scoop').addEventListener('click', () => window.velt.altPkgInstallMgr('scoop'));
  $('btn-install-choco').addEventListener('click', () => window.velt.altPkgInstallMgr('choco'));
  $('btn-alt-install').addEventListener('click', () => window.velt.altPkgRun($('alt-pkg-mgr').value, 'install', $('alt-pkg-name').value));
  $('btn-alt-uninstall').addEventListener('click', () => window.velt.altPkgRun($('alt-pkg-mgr').value, 'uninstall', $('alt-pkg-name').value));

  // Curated Apps
  function renderAppLibrary() {
    const grid = $('app-library-grid');
    if (!grid) return;
    const q = ($('app-search').value || '').trim().toLowerCase();
    grid.innerHTML = '';
    const filtered = curatedApps.filter((a) => !q || a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q));
    ['browser', 'gaming', 'media', 'utility', 'dev'].forEach((cat) => {
      const items = filtered.filter((a) => a.category === cat);
      if (!items.length) return;
      const sec = document.createElement('div');
      sec.innerHTML = `<div class="ninite-cat-title">${escapeHtml(t('cat_' + cat))}</div>`;
      const g = document.createElement('div');
      g.className = 'grid-2';
      items.forEach((app) => {
        const isSel = selectedAppIds.has(app.id);
        const card = document.createElement('div');
        card.className = 'app-card' + (isSel ? ' selected' : '');
        const left = document.createElement('div');
        left.className = 'flex-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = isSel;
        const info = document.createElement('div');
        info.innerHTML = `<div class="list-title">${escapeHtml(app.name)}</div><div class="list-sub">${escapeHtml(currentLang === 'hu' ? app.descHu : app.descEn)}</div>`;
        left.appendChild(cb); left.appendChild(info);

        const btns = document.createElement('div');
        btns.className = 'flex-row';
        const bi = document.createElement('button');
        bi.type = 'button'; bi.className = 'btn btn-sm'; bi.textContent = t('btn_install');
        bi.addEventListener('click', (e) => { e.stopPropagation(); window.velt.wingetApp('install', app.id); });
        const bu = document.createElement('button');
        bu.type = 'button'; bu.className = 'btn btn-danger btn-sm'; bu.textContent = t('btn_uninstall');
        bu.addEventListener('click', (e) => { e.stopPropagation(); window.velt.wingetApp('uninstall', app.id); });
        btns.appendChild(bi); btns.appendChild(bu);

        card.addEventListener('click', () => {
          if (selectedAppIds.has(app.id)) selectedAppIds.delete(app.id);
          else selectedAppIds.add(app.id);
          renderAppLibrary();
        });
        card.appendChild(left); card.appendChild(btns);
        g.appendChild(card);
      });
      sec.appendChild(g);
      grid.appendChild(sec);
    });
    $('ninite-sel-count').textContent = `${selectedAppIds.size} ${t('ninite_selected')}`;
    $('btn-ninite-install').disabled = selectedAppIds.size === 0;
  }
  $('app-search').addEventListener('input', debounce(renderAppLibrary, 180));
  $('btn-ninite-clear').addEventListener('click', () => { selectedAppIds.clear(); renderAppLibrary(); });
  $('btn-ninite-install').addEventListener('click', () => window.velt.wingetBatch(Array.from(selectedAppIds)));

  /* ================= GAMES LAUNCHER ================= */
  function openGameModal(game) {
    editingGame = game || null;
    const isCustom = !game || game.platform === 'custom';
    $('gm-custom-fields').classList.toggle('hidden', !isCustom);
    $('gm-title').textContent = game ? t('gm_edit_title') : t('gm_add_title');
    $('gm-name').value = game ? (game.name || '') : '';
    $('gm-exe').value = game ? (game.exePath || '') : '';
    $('gm-args').value = game ? (game.args || '') : '';
    $('gm-tags').value = game && Array.isArray(game.tags) ? game.tags.join(', ') : '';
    $('gm-mod').value = game ? (game.modDir || '') : '';
    $('gm-pre-power').checked = Boolean(game && game.preLaunch && game.preLaunch.ultimatePower);
    $('gm-pre-browsers').checked = Boolean(game && game.preLaunch && game.preLaunch.closeBrowsers);
    $('game-modal').classList.add('active');
  }

  $('btn-games-add').addEventListener('click', () => openGameModal(null));
  $('gm-cancel').addEventListener('click', () => $('game-modal').classList.remove('active'));
  $('gm-browse').addEventListener('click', async () => {
    const res = await window.velt.games.pickExe();
    if (res && res.ok) { $('gm-exe').value = res.exePath; if (!$('gm-name').value.trim()) $('gm-name').value = res.suggestedName; }
  });
  let pendingModFolderAction = false;
  $('gm-browse-mod').addEventListener('click', async () => {
    const res = await window.velt.games.pickFolder();
    if (res && res.ok) {
      $('gm-mod').value = res.folderPath;
      pendingModFolderAction = true;
    }
  });

  $('gm-save').addEventListener('click', async () => {
    const tags = $('gm-tags').value.split(',').map((s) => s.trim()).filter(Boolean);
    const metaPatch = {
      tags,
      preLaunch: { ultimatePower: $('gm-pre-power').checked, closeBrowsers: $('gm-pre-browsers').checked }
    };

    let targetId = editingGame ? editingGame.id : null;
    if (!editingGame) {
      const res = await window.velt.games.addCustom({ name: $('gm-name').value.trim(), exePath: $('gm-exe').value.trim(), args: $('gm-args').value.trim() });
      if (!res || !res.ok) {
        if (res && res.error) appendLog(res.error, 'stderr');
        return;
      }
      targetId = res.game.id;
    } else if (editingGame.platform === 'custom') {
      const uRes = await window.velt.games.updateCustom({ id: editingGame.id, name: $('gm-name').value.trim(), exePath: $('gm-exe').value.trim(), args: $('gm-args').value.trim() });
      if (!uRes || !uRes.ok) {
        if (uRes && uRes.error) appendLog(uRes.error, 'stderr');
        return;
      }
    }
    if (targetId) {
      const mRes = await window.velt.games.updateMeta(targetId, metaPatch);
      if (mRes && !mRes.ok && mRes.error) appendLog(mRes.error, 'stderr');
      if (pendingModFolderAction && $('gm-mod').value.trim()) {
        // Re-confirm folder via main-process directory picker only when explicitly requested
        const modRes = await window.velt.games.setModFolder(targetId);
        if (modRes && !modRes.ok && !modRes.canceled && modRes.error) appendLog(modRes.error, 'stderr');
      }
    }
    pendingModFolderAction = false;
    $('game-modal').classList.remove('active');
    await scanGamesLibrary();
  });

  function renderGamesGrid() {
    const grid = $('games-grid');
    if (!grid) return;
    const q = ($('game-search').value || '').trim().toLowerCase();
    grid.innerHTML = '';

    let filtered = allGames.filter((g) => {
      if (activeGameFilter === 'fav' && !g.favorite) return false;
      if (activeGameFilter === 'recent' && !g.lastPlayed) return false;
      if (activeGameFilter === 'other' && g.platform !== 'ea' && g.platform !== 'battlenet') return false;
      if (!['all', 'fav', 'recent', 'other'].includes(activeGameFilter) && g.platform !== activeGameFilter) return false;
      if (q) {
        const hay = `${g.name} ${g.platformLabel || ''} ${(g.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (activeGameFilter === 'recent') {
      filtered = [...filtered].sort((a, b) => new Date(b.lastPlayed) - new Date(a.lastPlayed));
    }

    if (!filtered.length) {
      grid.innerHTML = `<div class="panel-desc">${escapeHtml(t('games_empty'))}</div>`;
      return;
    }

    filtered.forEach((game) => {
      const card = document.createElement('div');
      card.className = 'game-card';

      if (game.coverUrl) {
        const img = document.createElement('img');
        img.className = 'game-cover';
        img.src = game.coverUrl;
        img.alt = game.name;
        card.appendChild(img);
      }

      const body = document.createElement('div');
      body.className = 'game-body';

      const top = document.createElement('div');
      top.className = 'game-top';
      const nameEl = document.createElement('div');
      nameEl.className = 'game-name';
      nameEl.textContent = game.name;
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'star-btn' + (game.favorite ? ' fav' : '');
      star.textContent = game.favorite ? '★' : '☆';
      star.addEventListener('click', async () => {
        await window.velt.games.updateMeta(game.id, { favorite: !game.favorite });
        await scanGamesLibrary();
      });
      top.appendChild(nameEl);
      top.appendChild(star);

      const tagsRow = document.createElement('div');
      tagsRow.className = 'flex-row';
      const platPill = document.createElement('span');
      platPill.className = 'tag-pill';
      platPill.textContent = game.platformLabel || game.platform;
      tagsRow.appendChild(platPill);
      (game.tags || []).forEach((tg) => {
        const sp = document.createElement('span');
        sp.className = 'tag-pill';
        sp.textContent = tg;
        tagsRow.appendChild(sp);
      });

      const sub = document.createElement('div');
      sub.className = 'list-sub';
      sub.textContent = game.lastPlayed ? `Last: ${new Date(game.lastPlayed).toLocaleDateString()} (${game.launchCount}x)` : (game.installDir || '');

      const btns = document.createElement('div');
      btns.className = 'flex-row';
      const bPlay = document.createElement('button');
      bPlay.type = 'button'; bPlay.className = 'btn btn-primary btn-sm'; bPlay.textContent = t('btn_play');
      bPlay.addEventListener('click', async () => {
        const res = await window.velt.games.launch(game.id);
        if (res && !res.ok && res.error) appendLog(res.error, 'stderr');
      });
      btns.appendChild(bPlay);

      if (game.modDir) {
        const bMod = document.createElement('button');
        bMod.type = 'button'; bMod.className = 'btn btn-sm'; bMod.textContent = t('btn_mods');
        bMod.addEventListener('click', () => window.velt.games.openModFolder(game.id));
        btns.appendChild(bMod);
      }

      if (game.installDir) {
        const bDir = document.createElement('button');
        bDir.type = 'button'; bDir.className = 'btn btn-sm'; bDir.textContent = '📁';
        bDir.addEventListener('click', () => window.velt.games.openFolder(game.id));
        btns.appendChild(bDir);
      }

      const bEdit = document.createElement('button');
      bEdit.type = 'button'; bEdit.className = 'btn btn-sm'; bEdit.textContent = t('btn_edit');
      bEdit.addEventListener('click', () => openGameModal(game));
      btns.appendChild(bEdit);

      if (game.platform === 'custom') {
        const bDel = document.createElement('button');
        bDel.type = 'button'; bDel.className = 'btn btn-danger btn-sm'; bDel.textContent = '✕';
        bDel.addEventListener('click', async () => {
          await window.velt.games.removeCustom(game.id);
          await scanGamesLibrary();
        });
        btns.appendChild(bDel);
      }

      body.appendChild(top);
      body.appendChild(tagsRow);
      body.appendChild(sub);
      body.appendChild(btns);
      card.appendChild(body);
      grid.appendChild(card);
    });
  }

  async function scanGamesLibrary() {
    gamesLoadedOnce = true;
    $('games-grid').innerHTML = `<div class="panel-desc">${escapeHtml(t('games_scanning'))}</div>`;
    const res = await window.velt.games.scan();
    if (res && res.ok && Array.isArray(res.games)) allGames = res.games;
    renderGamesGrid();
  }

  $('btn-games-rescan').addEventListener('click', scanGamesLibrary);
  $('game-search').addEventListener('input', debounce(renderGamesGrid, 180));
  document.querySelectorAll('#game-filters .game-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeGameFilter = btn.dataset.filter;
      document.querySelectorAll('#game-filters .game-filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderGamesGrid();
    });
  });

  /* ================= SYSTEM, DISK, SCHEDULED CLEANUP ================= */
  async function refreshTempStats() {
    const res = await window.velt.scanTemp();
    if (res && res.ok) {
      $('temp-size').textContent = formatBytesUI(res.bytes);
      $('temp-files').textContent = String(res.files);
    }
  }
  async function refreshPrefetchStats() {
    const res = await window.velt.scanPrefetch();
    if (res && res.ok) {
      $('prefetch-size').textContent = res.accessDenied ? t('admin_required') : formatBytesUI(res.bytes);
      $('prefetch-files').textContent = res.accessDenied ? '--' : String(res.files);
    }
  }
  let schedConfigLoaded = false;

  function syncSchedPresetButtons() {
    const val = parseInt($('sched-interval-val') ? $('sched-interval-val').value : '7', 10);
    const unit = $('sched-interval-unit') ? $('sched-interval-unit').value : 'days';
    document.querySelectorAll('#sched-presets [data-sched-val]').forEach((btn) => {
      const match = Number(btn.dataset.schedVal) === val && btn.dataset.schedUnit === unit;
      btn.classList.toggle('active', match);
    });
  }

  function validateSchedUi(clampOnBlur = false) {
    const valEl = $('sched-interval-val');
    const unitEl = $('sched-interval-unit');
    const errEl = $('sched-err-msg');
    const enableBtn = $('btn-sched-enable');
    if (!valEl || !unitEl) return { ok: true, value: 7, unit: 'days', includeRecycleBin: false };

    const unit = unitEl.value === 'hours' ? 'hours' : 'days';
    valEl.min = unit === 'hours' ? '4' : '1';
    valEl.max = unit === 'hours' ? '23' : '90';

    const rawStr = String(valEl.value || '').trim();
    const isInt = /^\d+$/.test(rawStr);
    let num = isInt ? parseInt(rawStr, 10) : NaN;

    if (clampOnBlur) {
      if (!Number.isFinite(num) || (unit === 'hours' && num < 4)) {
        num = unit === 'hours' ? 4 : 1;
        valEl.value = String(num);
      } else if (unit === 'hours' && num > 23) {
        num = 23;
        valEl.value = '23';
      } else if (unit === 'days' && num < 1) {
        num = 1;
        valEl.value = '1';
      } else if (unit === 'days' && num > 90) {
        num = 90;
        valEl.value = '90';
      }
    }

    let errText = '';
    if (!Number.isFinite(num)) {
      errText = t('sched_err_min4');
    } else if (unit === 'hours' && num < 4) {
      errText = t('sched_err_min4');
    } else if (unit === 'hours' && num > 23) {
      errText = t('sched_err_max23h');
    } else if (unit === 'days' && (num < 1 || num > 90)) {
      errText = t('sched_err_days_range');
    }

    if (errEl) {
      errEl.textContent = errText;
      errEl.classList.toggle('hidden', !errText);
    }
    if (enableBtn) enableBtn.disabled = Boolean(errText);
    syncSchedPresetButtons();

    if (errText) return { ok: false, error: errText };
    return {
      ok: true,
      value: num,
      unit,
      includeRecycleBin: Boolean($('cb-sched-recycle') && $('cb-sched-recycle').checked)
    };
  }

  function formatSchedChip(cfg) {
    if (!cfg) return '';
    if (cfg.unit === 'hours') {
      return currentLang === 'hu' ? `(${cfg.value} óránként)` : `(Every ${cfg.value}h)`;
    }
    return currentLang === 'hu' ? `(${cfg.value} naponta)` : `(Every ${cfg.value}d)`;
  }

  async function refreshSchedStatus() {
    const res = await window.velt.schedStatus();
    if (res && res.config && !schedConfigLoaded) {
      schedConfigLoaded = true;
      if ($('sched-interval-unit')) $('sched-interval-unit').value = res.config.unit === 'hours' ? 'hours' : 'days';
      if ($('sched-interval-val')) $('sched-interval-val').value = String(res.config.value || 7);
      if ($('cb-sched-recycle')) $('cb-sched-recycle').checked = Boolean(res.config.includeRecycleBin);
      validateSchedUi(true);
    }
    const chip = $('sched-status-chip');
    if (chip) {
      const suffix = res && res.config ? ' ' + formatSchedChip(res.config) : '';
      chip.textContent = res && res.enabled ? `Task: Active ✓${suffix}` : 'Task: Off';
    }
  }

  document.querySelectorAll('#sched-presets [data-sched-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if ($('sched-interval-unit')) $('sched-interval-unit').value = btn.dataset.schedUnit;
      if ($('sched-interval-val')) $('sched-interval-val').value = btn.dataset.schedVal;
      validateSchedUi(true);
    });
  });

  if ($('sched-interval-unit')) {
    $('sched-interval-unit').addEventListener('change', () => {
      const unit = $('sched-interval-unit').value;
      const cur = parseInt($('sched-interval-val').value, 10);
      if (unit === 'hours' && (!Number.isFinite(cur) || cur < 4 || cur > 23)) {
        $('sched-interval-val').value = cur < 4 ? '4' : '12';
      } else if (unit === 'days' && (!Number.isFinite(cur) || cur < 1 || cur > 90)) {
        $('sched-interval-val').value = '1';
      }
      validateSchedUi(true);
    });
  }
  if ($('sched-interval-val')) {
    $('sched-interval-val').addEventListener('input', () => validateSchedUi(false));
    $('sched-interval-val').addEventListener('change', () => validateSchedUi(true));
  }

  $('btn-temp-rescan').addEventListener('click', () => { refreshTempStats(); refreshPrefetchStats(); refreshSchedStatus(); });
  $('btn-open-temp').addEventListener('click', () => window.velt.openTempFolder());
  $('btn-open-prefetch').addEventListener('click', () => window.velt.openPrefetchFolder());
  $('btn-clean-temp').addEventListener('click', async () => { await window.velt.cleanTemp(); refreshTempStats(); });
  $('btn-clean-prefetch').addEventListener('click', async () => { await window.velt.cleanPrefetch(); refreshPrefetchStats(); });
  $('btn-sched-enable').addEventListener('click', async () => {
    const check = validateSchedUi(false);
    if (!check.ok) {
      appendLog(check.error, 'stderr');
      return;
    }
    const res = await window.velt.schedEnable({
      value: check.value,
      unit: check.unit,
      includeRecycleBin: check.includeRecycleBin
    });
    if (res && !res.ok && !res.canceled && res.error) {
      appendLog(res.error, 'stderr');
    } else if (res && res.ok) {
      schedConfigLoaded = false;
      setTimeout(refreshSchedStatus, 800);
    }
  });
  $('btn-sched-disable').addEventListener('click', async () => {
    await window.velt.schedDisable();
    setTimeout(refreshSchedStatus, 800);
  });

  $('btn-scan-disk').addEventListener('click', async () => {
    const box = $('disk-results');
    box.innerHTML = '<div class="panel-desc">Scanning...</div>';
    const res = await window.velt.analyzeDisk();
    box.innerHTML = '';
    if (res && res.ok && res.items.length) {
      res.items.forEach((it) => {
        const row = document.createElement('div');
        row.className = 'list-row';
        row.innerHTML = `<div class="list-meta"><div class="list-title">${escapeHtml(it.name)}</div><div class="list-sub">${escapeHtml(it.path)}</div></div><span class="chip">${escapeHtml(it.sizeLabel)} (${Number(it.files) || 0})</span>`;
        box.appendChild(row);
      });
    }
  });

  // Two-click UEFI & STOP PC safety
  let uefiConfirm = false;
  $('btn-reboot-uefi').addEventListener('click', () => {
    if (!uefiConfirm) {
      uefiConfirm = true;
      $('uefi-title').textContent = t('act_uefi_confirm');
      setTimeout(() => { uefiConfirm = false; $('uefi-title').textContent = t('act_uefi_title'); }, 4000);
      return;
    }
    uefiConfirm = false;
    $('uefi-title').textContent = t('act_uefi_title');
    window.velt.runAction('sys_reboot_uefi');
  });

  let stopConfirm = false;
  $('btn-stop-pc').addEventListener('click', () => {
    if (!stopConfirm) {
      stopConfirm = true;
      $('stop-title').textContent = t('act_stop_confirm');
      setTimeout(() => { stopConfirm = false; $('stop-title').textContent = t('act_stop_title'); }, 4000);
      return;
    }
    stopConfirm = false;
    $('stop-title').textContent = t('act_stop_title');
    window.velt.runAction('sys_stop_pc');
  });

  /* ================= NETWORK & HARDWARE ================= */
  document.querySelectorAll('[data-dns]').forEach((b) => {
    b.addEventListener('click', () => window.velt.netSetDns(b.dataset.dns));
  });
  $('btn-net-restart').addEventListener('click', () => window.velt.netRestartAdapter());
  $('btn-net-ip').addEventListener('click', () => window.velt.netIpInfo());
  $('btn-net-ping').addEventListener('click', () => window.velt.netPing($('net-host-input').value));
  $('btn-net-tracert').addEventListener('click', () => window.velt.netTracert($('net-host-input').value));

  async function refreshHardwareInfo() {
    const res = await window.velt.hwInfo();
    if (!res || !res.ok) return;
    $('hw-cpu-load').textContent = res.cpuLoad !== null ? `${res.cpuLoad}%` : `${res.cpuCores} cores`;
    $('hw-cpu-model').textContent = res.cpuModel;
    $('hw-ram').textContent = `${res.ramPercent}%`;
    $('hw-ram-sub').textContent = `${res.ramUsedLabel} / ${res.ramTotalLabel}`;
    $('hw-disk').textContent = res.diskFreeLabel;
    $('hw-disk-sub').textContent = `Free / ${res.diskTotalLabel}`;
    $('hw-gpu').textContent = res.gpu;
    $('hw-temp').textContent = res.tempC !== null ? `${res.tempC} °C` : 'N/A (WMI)';
    $('hw-os').textContent = res.osRelease;
  }
  $('btn-hw-refresh').addEventListener('click', refreshHardwareInfo);


  /* ================= GITHUB AUTH, TEMPLATE STUDIO & ADMIN PANEL ================= */
  let authState = { loggedIn: false, user: null, adminLogin: 'dopontmy', pending: false };
  let customTemplates = [];
  let communityTemplates = [];
  let officialTemplates = [];
  let communityLoadedOnce = false;
  let editingTemplateId = null;
  let clonedOriginMeta = null;
  let cloudEditTarget = null; // { mode: 'edit'|'new_official', id?: string, isOfficial: boolean, originalName?: string, returnTab?: string }
  let selectedTplApps = new Set();
  let customTplAppIds = new Set();
  let customTplCommands = [];
  let activeTplMode = 'browse';
  let activeTplFeedFilter = 'all';
  let activeTplAppCat = 'all';
  let activeAdminSubtab = 'community';
  let cachedReleases = [];

  const TPL_STARTERS = {
    empty: {
      nameHu: '', nameEn: '', descHu: '', descEn: '',
      apps: [], tweaks: {}, bloatware: [], systemActions: [], dns: '', commands: []
    },
    essentials: {
      nameHu: 'Első telepítés alapcsomag', nameEn: 'First-Time PC Essentials',
      descHu: 'Böngésző, tömörítő, médialejátszó, alap futtatókörnyezetek és reklámtiltás.',
      descEn: 'Browser, archiver, media player, runtimes, and Windows ad removal.',
      apps: ['Brave.Brave', '7zip.7zip', 'RARLab.WinRAR', 'VideoLAN.VLC', 'voidtools.Everything'],
      tweaks: { ads: true },
      bloatware: ['bing', 'solitaire'],
      systemActions: ['restore_point', 'vcredist'],
      dns: 'cloudflare',
      commands: []
    },
    gamer: {
      nameHu: 'Gaming PC Pro', nameEn: 'Gaming PC Pro',
      descHu: 'Steam, Discord, OBS, Ultimate Power Plan, Sticky Keys tiltás és Cloudflare DNS.',
      descEn: 'Steam, Discord, OBS, Ultimate Power Plan, Sticky Keys disabled, and Cloudflare DNS.',
      apps: ['Valve.Steam', 'Discord.Discord', 'Brave.Brave', 'OBSProject.OBSStudio', '7zip.7zip', 'Spotify.Spotify'],
      tweaks: { power: true, sticky: true, ads: true },
      bloatware: ['bing', 'clipchamp', 'solitaire', 'cortana'],
      systemActions: ['vcredist', 'directx', 'clean_temp'],
      dns: 'cloudflare',
      commands: []
    },
    debloat: {
      nameHu: 'Tiszta Windows (Csak Tweakek & Debloat)', nameEn: 'Clean Windows (Tweaks & Debloat Only)',
      descHu: 'App telepítés nélkül: bloatware eltávolítás, reklám- és telemetriatiltás, Temp tisztítás.',
      descEn: 'No apps installed: removes bloatware, disables ads & telemetry, cleans Temp.',
      apps: [],
      tweaks: { power: true, sticky: true, ads: true, tele: true, wu_block_drivers: true },
      bloatware: ['bing', 'clipchamp', 'solitaire', 'teams', 'feedback', 'cortana'],
      systemActions: ['restore_point', 'clean_temp', 'flush_dns'],
      dns: 'cloudflare',
      commands: []
    },
    dev: {
      nameHu: 'Fejlesztői munkaállomás', nameEn: 'Developer Workstation',
      descHu: 'VS Code, Git, Node.js, Python, XAMPP, WinSCP és Windows Developer Mode.',
      descEn: 'VS Code, Git, Node.js, Python, XAMPP, WinSCP, and Windows Developer Mode.',
      apps: ['Microsoft.VisualStudioCode', 'Git.Git', 'GitHub.cli', 'OpenJS.NodeJS.LTS', 'Python.Python.3.12', 'ApacheFriends.Xampp.8.2', 'WinSCP.WinSCP'],
      tweaks: { devmode: true, ads: true },
      bloatware: [],
      systemActions: ['dotnet8'],
      dns: '',
      commands: []
    }
  };

  function isOwnerAdmin() {
    return Boolean(authState.loggedIn && authState.user && authState.user.isAdmin);
  }

  function renderAuthState() {
    const loggedIn = Boolean(authState.loggedIn && authState.user && authState.user.login);
    const admin = isOwnerAdmin();

    if ($('btn-tb-login')) $('btn-tb-login').classList.toggle('hidden', loggedIn);
    if ($('tb-user-chip')) $('tb-user-chip').classList.toggle('hidden', !loggedIn);
    if (loggedIn) {
      if ($('tb-user-avatar')) $('tb-user-avatar').src = authState.user.avatar || `https://github.com/${authState.user.login}.png`;
      if ($('tb-user-name')) $('tb-user-name').textContent = `@${authState.user.login}`;
      if ($('tb-admin-pill')) $('tb-admin-pill').classList.toggle('hidden', !admin);
    }

    if ($('nav-btn-admin')) $('nav-btn-admin').classList.toggle('hidden', !admin);

    if ($('set-account-status')) {
      $('set-account-status').textContent = loggedIn
        ? `@${authState.user.login}${admin ? ' (Admin)' : ''}`
        : t('auth_signed_out');
    }
    if ($('btn-set-login')) $('btn-set-login').classList.toggle('hidden', loggedIn);
    if ($('btn-set-logout')) $('btn-set-logout').classList.toggle('hidden', !loggedIn);

    if ($('tpl-auth-gate')) {
      $('tpl-auth-gate').classList.toggle('hidden', loggedIn);
    }

    const isPending = Boolean(!loggedIn && authState.pending);
    if ($('btn-tb-login')) {
      const sp = $('btn-tb-login').querySelector('span');
      if (sp) sp.textContent = isPending ? t('btn_gh_waiting') : t('btn_gh_signin');
    }
    if ($('btn-set-login')) {
      $('btn-set-login').textContent = isPending ? t('btn_gh_waiting') : t('btn_gh_signin_full');
    }
    if ($('btn-tpl-gate-login')) {
      $('btn-tpl-gate-login').textContent = isPending ? t('btn_gh_waiting') : t('btn_gh_signin_full');
    }

    if (!admin && $('view-admin') && $('view-admin').classList.contains('active')) {
      switchToTab('setup');
    }

    renderTplCloudActions();
  }

  async function triggerGitHubLogin() {
    const res = await window.velt.auth.login();
    if (res && res.ok && res.user) {
      authState = { ...authState, loggedIn: true, user: res.user };
      renderAuthState();
      await refreshCommunityTemplates();
      if (isOwnerAdmin() && $('view-admin') && $('view-admin').classList.contains('active')) {
        refreshAdminView();
      }
    } else if (res && !res.canceled && res.error) {
      appendLog(`GitHub login error: ${res.error}`, 'stderr');
      showTplBuilderMsg(res.error, true);
    }
  }

  async function triggerGitHubLogout() {
    await window.velt.auth.logout();
    authState = { ...authState, loggedIn: false, user: null };
    communityTemplates = [];
    cloudEditTarget = null;
    updateCloudEditBanner();
    renderAuthState();
    renderTemplatesFeed();
  }

  if ($('btn-tb-login')) $('btn-tb-login').addEventListener('click', triggerGitHubLogin);
  if ($('btn-tb-logout')) $('btn-tb-logout').addEventListener('click', triggerGitHubLogout);
  if ($('btn-set-login')) $('btn-set-login').addEventListener('click', triggerGitHubLogin);
  if ($('btn-set-logout')) $('btn-set-logout').addEventListener('click', triggerGitHubLogout);
  if ($('btn-tpl-gate-login')) $('btn-tpl-gate-login').addEventListener('click', triggerGitHubLogin);

  window.velt.auth.onPending((data) => {
    authState = { ...authState, pending: Boolean(data && data.pending) };
    renderAuthState();
  });

  window.velt.auth.onChange((data) => {
    authState = {
      ...authState,
      loggedIn: Boolean(data && data.loggedIn && data.user),
      user: (data && data.user) || null,
      pending: false
    };
    if (!authState.loggedIn) {
      communityTemplates = [];
      cloudEditTarget = null;
      updateCloudEditBanner();
    }
    renderAuthState();
    renderTemplatesFeed();
  });

  function countTplItems(tpl) {
    const appsN = (tpl.apps || []).length;
    const tweaksN = tpl.tweaks ? Object.values(tpl.tweaks).filter(Boolean).length : 0;
    const bloatN = (tpl.bloatware || []).length;
    const sysN = (tpl.systemActions || []).length + (tpl.dns ? 1 : 0);
    const cmdsN = (tpl.commands || []).length;
    return { appsN, tweaksN, bloatN, sysN, cmdsN, total: appsN + tweaksN + bloatN + sysN + cmdsN };
  }

  function showTplBuilderMsg(msg, isErr = false) {
    const el = $('tpl-builder-msg');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = msg;
    el.classList.remove('hidden');
    el.classList.toggle('log-stderr', isErr);
    el.classList.toggle('log-ok', !isErr);
  }

  function updateCloudEditBanner() {
    const banner = $('tpl-cloud-edit-banner');
    const lbl = $('tpl-cloud-edit-label');
    if (!banner || !lbl) return;
    if (!cloudEditTarget) {
      banner.classList.add('hidden');
      return;
    }
    if (cloudEditTarget.mode === 'new_official') {
      lbl.textContent = t('adm_banner_new_official');
    } else if (cloudEditTarget.isOfficial) {
      lbl.textContent = `${t('adm_banner_edit_official')}: ${cloudEditTarget.originalName || cloudEditTarget.id}`;
    } else {
      lbl.textContent = `${t('adm_banner_edit_comm')}: ${cloudEditTarget.originalName || cloudEditTarget.id}`;
    }
    banner.classList.remove('hidden');
  }

  function cancelCloudEdit() {
    const returnTab = cloudEditTarget && cloudEditTarget.returnTab;
    cloudEditTarget = null;
    updateCloudEditBanner();
    renderTplCloudActions();
    if (returnTab === 'admin' && isOwnerAdmin()) {
      switchToTab('admin');
    }
  }
  if ($('btn-tpl-cancel-cloud-edit')) $('btn-tpl-cancel-cloud-edit').addEventListener('click', cancelCloudEdit);

  function switchTplMode(mode) {
    activeTplMode = mode === 'builder' ? 'builder' : 'browse';
    if ($('tpl-mode-browse')) $('tpl-mode-browse').classList.toggle('active', activeTplMode === 'browse');
    if ($('tpl-mode-builder')) $('tpl-mode-builder').classList.toggle('active', activeTplMode === 'builder');
    if ($('tpl-view-browse')) $('tpl-view-browse').classList.toggle('active', activeTplMode === 'browse');
    if ($('tpl-view-builder')) $('tpl-view-builder').classList.toggle('active', activeTplMode === 'builder');
  }

  function switchTplStep(step) {
    document.querySelectorAll('#tpl-step-tabs .tpl-step-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tplStep === step);
    });
    document.querySelectorAll('.tpl-step-pane').forEach((p) => {
      p.classList.toggle('active', p.id === `tpl-pane-${step}`);
    });
  }

  function getBuilderTemplateObject() {
    const tweaks = {};
    document.querySelectorAll('[data-tpl-tweak]').forEach((cb) => {
      if (cb.checked) tweaks[cb.dataset.tplTweak] = true;
    });
    const bloatware = [];
    document.querySelectorAll('[data-tpl-bloat]').forEach((cb) => {
      if (cb.checked) bloatware.push(cb.dataset.tplBloat);
    });
    const systemActions = [];
    document.querySelectorAll('[data-tpl-sys]').forEach((cb) => {
      if (cb.checked) systemActions.push(cb.dataset.tplSys);
    });
    const dns = $('tpl-dns-select') ? $('tpl-dns-select').value : '';
    const apps = Array.from(new Set([...selectedTplApps, ...customTplAppIds]));
    return {
      id: editingTemplateId,
      name: $('tpl-name-input') ? $('tpl-name-input').value.trim() : '',
      description: $('tpl-desc-input') ? $('tpl-desc-input').value.trim() : '',
      ...(clonedOriginMeta ? { originSource: clonedOriginMeta.source, originAuthor: clonedOriginMeta.author } : {}),
      apps,
      tweaks,
      bloatware,
      systemActions,
      dns,
      commands: customTplCommands.slice()
    };
  }

  function updateTplSummary() {
    const tpl = getBuilderTemplateObject();
    const c = countTplItems(tpl);
    if ($('tpl-sum-apps')) $('tpl-sum-apps').textContent = String(c.appsN);
    if ($('tpl-sum-tweaks')) $('tpl-sum-tweaks').textContent = String(c.tweaksN);
    if ($('tpl-sum-bloat')) $('tpl-sum-bloat').textContent = String(c.bloatN);
    if ($('tpl-sum-sys')) $('tpl-sum-sys').textContent = String(c.sysN);
    if ($('tpl-sum-cmds')) $('tpl-sum-cmds').textContent = String(c.cmdsN);
    if ($('tpl-cnt-apps')) $('tpl-cnt-apps').textContent = String(c.appsN);
    if ($('tpl-cnt-sys')) $('tpl-cnt-sys').textContent = String(c.tweaksN + c.bloatN + c.sysN);
    if ($('tpl-cnt-cmds')) $('tpl-cnt-cmds').textContent = String(c.cmdsN);
    if ($('tpl-sum-total')) $('tpl-sum-total').textContent = `${c.total} ${currentLang === 'hu' ? 'elem' : 'items'}`;
  }

  async function publishFromBuilder(asOfficial = false) {
    const payload = getBuilderTemplateObject();
    if (!payload.name) {
      showTplBuilderMsg(t('tpl_err_name'), true);
      switchTplStep('info');
      return;
    }
    if (countTplItems(payload).total === 0) {
      showTplBuilderMsg(t('tpl_err_empty'), true);
      return;
    }
    showTplBuilderMsg(t('tpl_publishing'), false);
    const res = await window.velt.templates.publish({ ...payload, official: asOfficial });
    if (res && res.ok) {
      showTplBuilderMsg(asOfficial ? t('tpl_published_official_ok') : t('tpl_published_ok'), false);
      const returnTab = cloudEditTarget && cloudEditTarget.returnTab;
      cloudEditTarget = null;
      updateCloudEditBanner();
      renderTplCloudActions();
      await refreshCommunityTemplates();
      if (returnTab === 'admin' && isOwnerAdmin()) {
        refreshAdminView();
        switchToTab('admin');
      } else {
        setTimeout(() => switchTplMode('browse'), 650);
      }
    } else {
      showTplBuilderMsg((res && res.error) || 'Publish failed.', true);
    }
  }

  async function saveCloudEditFromBuilder() {
    if (!cloudEditTarget || !cloudEditTarget.id) return;
    const payload = getBuilderTemplateObject();
    if (!payload.name) {
      showTplBuilderMsg(t('tpl_err_name'), true);
      switchTplStep('info');
      return;
    }
    if (countTplItems(payload).total === 0) {
      showTplBuilderMsg(t('tpl_err_empty'), true);
      return;
    }
    showTplBuilderMsg(t('tpl_updating_cloud'), false);
    const res = await window.velt.templates.updateCloud({
      ...payload,
      id: cloudEditTarget.id,
      official: Boolean(cloudEditTarget.isOfficial)
    });
    if (res && res.ok) {
      showTplBuilderMsg(t('tpl_updated_cloud_ok'), false);
      const returnTab = cloudEditTarget.returnTab;
      cloudEditTarget = null;
      updateCloudEditBanner();
      renderTplCloudActions();
      await refreshCommunityTemplates();
      if (returnTab === 'admin' && isOwnerAdmin()) {
        refreshAdminView();
        switchToTab('admin');
      } else {
        setTimeout(() => switchTplMode('browse'), 600);
      }
    } else {
      showTplBuilderMsg((res && res.error) || 'Update failed.', true);
    }
  }

  function renderTplCloudActions() {
    const box = $('tpl-cloud-actions');
    if (!box) return;
    box.innerHTML = '';

    const loggedIn = Boolean(authState.loggedIn && authState.user && authState.user.login);
    const admin = isOwnerAdmin();

    if (!loggedIn) {
      const p = document.createElement('div');
      p.className = 'panel-desc';
      p.textContent = t('tpl_publish_login_hint');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm full-w';
      btn.textContent = t('btn_gh_signin_full');
      btn.addEventListener('click', triggerGitHubLogin);
      box.appendChild(p);
      box.appendChild(btn);
      return;
    }

    if (cloudEditTarget && cloudEditTarget.mode === 'edit') {
      const bSave = document.createElement('button');
      bSave.type = 'button';
      bSave.className = 'btn btn-gold full-w';
      bSave.textContent = t('btn_save_cloud_changes');
      bSave.addEventListener('click', saveCloudEditFromBuilder);

      const bCancel = document.createElement('button');
      bCancel.type = 'button';
      bCancel.className = 'btn btn-sm full-w';
      bCancel.textContent = t('btn_cancel');
      bCancel.addEventListener('click', cancelCloudEdit);

      box.appendChild(bSave);
      box.appendChild(bCancel);
      return;
    }

    if (cloudEditTarget && cloudEditTarget.mode === 'new_official' && admin) {
      const bPubOff = document.createElement('button');
      bPubOff.type = 'button';
      bPubOff.className = 'btn btn-gold full-w';
      bPubOff.textContent = t('btn_publish_official');
      bPubOff.addEventListener('click', () => publishFromBuilder(true));

      const bCancel = document.createElement('button');
      bCancel.type = 'button';
      bCancel.className = 'btn btn-sm full-w';
      bCancel.textContent = t('btn_cancel');
      bCancel.addEventListener('click', cancelCloudEdit);

      box.appendChild(bPubOff);
      box.appendChild(bCancel);
      return;
    }

    const bPub = document.createElement('button');
    bPub.type = 'button';
    bPub.className = 'btn btn-primary full-w';
    bPub.textContent = `${t('btn_publish_community')} (@${authState.user.login})`;
    bPub.addEventListener('click', () => publishFromBuilder(false));
    box.appendChild(bPub);

    if (admin) {
      const bOff = document.createElement('button');
      bOff.type = 'button';
      bOff.className = 'btn btn-gold btn-sm full-w';
      bOff.textContent = t('btn_publish_official');
      bOff.addEventListener('click', () => publishFromBuilder(true));
      box.appendChild(bOff);
    }
  }

  function renderTemplateAppPicker() {
    const box = $('tpl-app-picker');
    if (!box) return;
    const q = ($('tpl-app-search') ? $('tpl-app-search').value : '').trim().toLowerCase();
    box.innerHTML = '';

    curatedApps.filter((app) => {
      if (activeTplAppCat !== 'all' && app.category !== activeTplAppCat) return false;
      if (q && !`${app.name} ${app.id}`.toLowerCase().includes(q)) return false;
      return true;
    }).forEach((app) => {
      const isSel = selectedTplApps.has(app.id);
      const row = document.createElement('div');
      row.className = 'tpl-pick-row' + (isSel ? ' selected' : '');
      const span = document.createElement('span');
      span.textContent = app.name;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = isSel;
      row.appendChild(span);
      row.appendChild(cb);
      row.addEventListener('click', () => {
        if (selectedTplApps.has(app.id)) selectedTplApps.delete(app.id);
        else selectedTplApps.add(app.id);
        renderTemplateAppPicker();
        updateTplSummary();
      });
      box.appendChild(row);
    });
  }

  function renderCustomWingetChips() {
    const box = $('tpl-custom-winget-chips');
    if (!box) return;
    box.innerHTML = '';
    customTplAppIds.forEach((id) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tpl-stat-pill apps tpl-chip-rm';
      b.textContent = `${id} ✕`;
      b.addEventListener('click', () => {
        customTplAppIds.delete(id);
        renderCustomWingetChips();
        updateTplSummary();
      });
      box.appendChild(b);
    });
  }

  function renderTplCmdList() {
    const box = $('tpl-cmd-list');
    if (!box) return;
    box.innerHTML = '';
    if (!customTplCommands.length) {
      box.innerHTML = `<div class="panel-desc">${escapeHtml(t('tpl_no_cmds'))}</div>`;
      return;
    }
    customTplCommands.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'tpl-cmd-row';

      const left = document.createElement('div');
      left.className = 'flex-row';
      const tag = document.createElement('span');
      tag.className = 'tag-pill';
      tag.textContent = (item.shell || 'powershell').toUpperCase();
      const code = document.createElement('span');
      code.className = 'tpl-cmd-code';
      code.textContent = item.cmd;
      left.appendChild(tag);
      left.appendChild(code);

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'btn btn-danger btn-sm';
      rm.textContent = '✕';
      rm.addEventListener('click', () => {
        customTplCommands.splice(idx, 1);
        renderTplCmdList();
        updateTplSummary();
      });

      row.appendChild(left);
      row.appendChild(rm);
      box.appendChild(row);
    });
  }

  function loadTemplateIntoEditor(tpl, titleOverride = null, descOverride = null, cloudTarget = null) {
    cloudEditTarget = cloudTarget;
    editingTemplateId = (cloudTarget || tpl.official || tpl.community) ? null : (tpl.id || null);
    if (!cloudTarget && (tpl.community || tpl.source === 'community' || tpl.source === 'imported' || tpl.originSource)) {
      clonedOriginMeta = {
        source: tpl.originSource || (tpl.source === 'imported' ? 'imported' : 'community'),
        author: tpl.originAuthor || tpl.author || 'community'
      };
    } else if (!tpl.community && tpl.source !== 'imported' && !tpl.originSource) {
      clonedOriginMeta = null;
    }
    if ($('tpl-name-input')) $('tpl-name-input').value = titleOverride !== null ? titleOverride : (tpl.name || '');
    if ($('tpl-desc-input')) $('tpl-desc-input').value = descOverride !== null ? descOverride : (tpl.description || '');

    const knownIds = new Set(curatedApps.map((a) => a.id));
    const incomingApps = Array.isArray(tpl.apps) ? tpl.apps : [];
    selectedTplApps = new Set(incomingApps.filter((id) => knownIds.has(id)));
    customTplAppIds = new Set(incomingApps.filter((id) => !knownIds.has(id)));

    const tw = tpl.tweaks || {};
    document.querySelectorAll('[data-tpl-tweak]').forEach((cb) => {
      cb.checked = Boolean(tw[cb.dataset.tplTweak]);
    });

    const bl = new Set(tpl.bloatware || []);
    document.querySelectorAll('[data-tpl-bloat]').forEach((cb) => {
      cb.checked = bl.has(cb.dataset.tplBloat);
    });

    const sa = new Set(tpl.systemActions || []);
    document.querySelectorAll('[data-tpl-sys]').forEach((cb) => {
      cb.checked = sa.has(cb.dataset.tplSys);
    });

    if ($('tpl-dns-select')) $('tpl-dns-select').value = tpl.dns || '';

    customTplCommands = Array.isArray(tpl.commands)
      ? tpl.commands.map((c) => ({ shell: c.shell === 'cmd' ? 'cmd' : 'powershell', cmd: String(c.cmd || '').trim() })).filter((c) => c.cmd)
      : [];

    updateCloudEditBanner();
    renderTplCloudActions();
    renderTemplateAppPicker();
    renderCustomWingetChips();
    renderTplCmdList();
    updateTplSummary();
    showTplBuilderMsg('');
  }

  function resetTemplateEditor() {
    loadTemplateIntoEditor(TPL_STARTERS.empty, '', '', null);
  }

  async function runTemplateSafely(tpl) {
    const c = countTplItems(tpl);
    if (c.total === 0) {
      showTplBuilderMsg(t('tpl_err_empty'), true);
      return;
    }
    const res = await window.velt.templates.apply(tpl);
    if (res && res.canceled) {
      appendLog(t('tpl_canceled'), 'meta');
    } else if (res && !res.ok && res.error) {
      appendLog(res.error, 'stderr');
    }
  }

  function buildTplPreviewHtml(tpl) {
    const parts = [];
    if ((tpl.apps || []).length) {
      parts.push(`<div><strong>Apps (${tpl.apps.length}):</strong> ${tpl.apps.map((a) => `<code>${escapeHtml(a)}</code>`).join('')}</div>`);
    }
    const twKeys = tpl.tweaks ? Object.entries(tpl.tweaks).filter(([, v]) => v).map(([k]) => k) : [];
    if (twKeys.length) {
      parts.push(`<div><strong>Tweaks:</strong> ${twKeys.map((k) => `<code>${escapeHtml(k)}</code>`).join('')}</div>`);
    }
    if ((tpl.bloatware || []).length) {
      parts.push(`<div><strong>Debloat:</strong> ${tpl.bloatware.map((b) => `<code>${escapeHtml(b)}</code>`).join('')}</div>`);
    }
    const sysAll = [...(tpl.systemActions || []), ...(tpl.dns ? [`DNS: ${tpl.dns}`] : [])];
    if (sysAll.length) {
      parts.push(`<div><strong>System &amp; DNS:</strong> ${sysAll.map((s) => `<code>${escapeHtml(s)}</code>`).join('')}</div>`);
    }
    if ((tpl.commands || []).length) {
      parts.push(`<div><strong>Commands (${tpl.commands.length}):</strong> ${tpl.commands.map((c) => `<code>[${escapeHtml(c.shell || 'ps')}] ${escapeHtml(c.cmd)}</code>`).join('')}</div>`);
    }
    return parts.join('') || '<div>-</div>';
  }

  async function deleteCloudTemplateWithConfirm(tpl, refreshAdminAfter = false) {
    const ok = window.confirm(
      currentLang === 'hu'
        ? `Biztosan törlöd ezt a felhős sablont: "${tpl.name}"?`
        : `Permanently delete cloud template "${tpl.name}"?`
    );
    if (!ok) return;
    const res = await window.velt.templates.deleteCloud(tpl.id);
    if (res && res.ok) {
      await refreshCommunityTemplates();
      if (refreshAdminAfter) renderAdminList();
    } else if (res && res.error) {
      appendLog(res.error, 'stderr');
    }
  }

  function renderTemplatesFeed() {
    const grid = $('tpl-feed-grid');
    if (!grid) return;
    const q = ($('tpl-feed-search') ? $('tpl-feed-search').value : '').trim().toLowerCase();
    grid.innerHTML = '';

    const loggedIn = Boolean(authState.loggedIn && authState.user && authState.user.login);
    const admin = isOwnerAdmin();
    const myLogin = loggedIn ? authState.user.login.toLowerCase() : '';

    if (activeTplFeedFilter === 'community' && !loggedIn) {
      const gate = document.createElement('div');
      gate.className = 'auth-gate-card';
      gate.innerHTML = `
        <strong>${escapeHtml(t('tpl_auth_gate_title'))}</strong>
        <div class="panel-desc">${escapeHtml(t('tpl_auth_gate_desc'))}</div>
      `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.textContent = t('btn_gh_signin_full');
      btn.addEventListener('click', triggerGitHubLogin);
      gate.appendChild(btn);
      grid.appendChild(gate);
      return;
    }

    const combined = [
      ...customTemplates.map((ct) => ({ ...ct, sourceType: 'custom' })),
      ...(loggedIn ? communityTemplates.map((cm) => ({ ...cm, sourceType: 'community', community: true })) : []),
      ...officialTemplates.map((ot) => ({ ...ot, sourceType: 'builtin', official: true }))
    ];

    if ($('tpl-browse-count')) $('tpl-browse-count').textContent = String(combined.length);

    const filtered = combined.filter((item) => {
      const c = countTplItems(item);
      if (activeTplFeedFilter === 'custom' && item.sourceType !== 'custom') return false;
      if (activeTplFeedFilter === 'community' && item.sourceType !== 'community') return false;
      if (activeTplFeedFilter === 'builtin' && item.sourceType !== 'builtin') return false;
      if (activeTplFeedFilter === 'apps' && c.appsN === 0) return false;
      if (activeTplFeedFilter === 'tweaks' && c.tweaksN === 0) return false;
      if (activeTplFeedFilter === 'system' && (c.bloatN + c.sysN) === 0) return false;
      if (activeTplFeedFilter === 'commands' && c.cmdsN === 0) return false;
      if (q) {
        const hay = `${item.name} ${item.description || ''} ${item.author || ''} ${(item.apps || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="panel-desc">${escapeHtml(t('tpl_feed_empty'))}</div>`;
      return;
    }

    filtered.forEach((tpl) => {
      const c = countTplItems(tpl);
      const card = document.createElement('div');
      card.className = 'tpl-card';

      const isMineComm = tpl.sourceType === 'community' && myLogin && String(tpl.author || '').toLowerCase() === myLogin;
      const canCloudEdit = (tpl.sourceType === 'builtin' && admin) || (tpl.sourceType === 'community' && (admin || isMineComm));

      const authorText = tpl.sourceType === 'builtin'
        ? 'Velt Official'
        : tpl.sourceType === 'community'
          ? `@${tpl.author || 'community'} • velt.hu`
          : tpl.source === 'imported'
            ? (currentLang === 'hu' ? 'Importált JSON' : 'Imported JSON')
            : tpl.originSource
              ? (currentLang === 'hu' ? `Klónozott (@${tpl.originAuthor || tpl.originSource})` : `Cloned (@${tpl.originAuthor || tpl.originSource})`)
              : (currentLang === 'hu' ? 'Saját (helyi)' : 'Local Saved');

      const badges = [];
      if (c.appsN) badges.push(`<span class="tpl-stat-pill apps">${c.appsN} app</span>`);
      if (c.tweaksN) badges.push(`<span class="tpl-stat-pill tweaks">${c.tweaksN} tweak</span>`);
      if (c.bloatN) badges.push(`<span class="tpl-stat-pill sys">${c.bloatN} debloat</span>`);
      if (c.sysN) badges.push(`<span class="tpl-stat-pill sys">${c.sysN} sys${tpl.dns ? '/DNS' : ''}</span>`);
      if (c.cmdsN) badges.push(`<span class="tpl-stat-pill cmds">${c.cmdsN} cmd</span>`);

      const head = document.createElement('div');
      head.className = 'tpl-card-head';
      head.innerHTML = `
        <div>
          <div class="tpl-card-title">${escapeHtml(tpl.name)}</div>
          ${tpl.description ? `<div class="tpl-card-desc">${escapeHtml(tpl.description)}</div>` : ''}
        </div>
        <span class="tpl-author-pill${tpl.sourceType === 'builtin' ? ' official' : ''}">${escapeHtml(authorText)}</span>
      `;

      const pillRow = document.createElement('div');
      pillRow.className = 'flex-row';
      pillRow.innerHTML = badges.join('');

      const preview = document.createElement('div');
      preview.className = 'tpl-preview';
      preview.innerHTML = buildTplPreviewHtml(tpl);

      const foot = document.createElement('div');
      foot.className = 'tpl-card-foot';

      const leftBtns = document.createElement('div');
      leftBtns.className = 'flex-row';
      const bRun = document.createElement('button');
      bRun.type = 'button'; bRun.className = 'btn btn-primary btn-sm'; bRun.textContent = t('btn_run_template');
      bRun.addEventListener('click', () => runTemplateSafely(tpl));
      const bJson = document.createElement('button');
      bJson.type = 'button'; bJson.className = 'btn btn-sm'; bJson.textContent = 'JSON';
      bJson.addEventListener('click', () => window.velt.templates.exportJson(tpl));
      const bPs1 = document.createElement('button');
      bPs1.type = 'button'; bPs1.className = 'btn btn-sm'; bPs1.textContent = isLinuxPlatform ? 'SH' : 'PS1';
      bPs1.addEventListener('click', () => window.velt.templates.exportPs1(tpl));
      leftBtns.appendChild(bRun); leftBtns.appendChild(bJson); leftBtns.appendChild(bPs1);

      const rightBtns = document.createElement('div');
      rightBtns.className = 'flex-row';
      const bPrev = document.createElement('button');
      bPrev.type = 'button'; bPrev.className = 'btn btn-sm'; bPrev.textContent = t('tpl_btn_preview');
      bPrev.addEventListener('click', () => preview.classList.toggle('open'));

      const bEdit = document.createElement('button');
      bEdit.type = 'button';
      bEdit.className = 'btn btn-sm';
      bEdit.textContent = canCloudEdit ? t('btn_edit') : t('btn_clone_local');
      bEdit.addEventListener('click', () => {
        if (canCloudEdit) {
          loadTemplateIntoEditor(tpl, tpl.name, tpl.description || '', {
            mode: 'edit',
            id: tpl.id,
            isOfficial: tpl.sourceType === 'builtin',
            originalName: tpl.name,
            returnTab: 'templates'
          });
        } else {
          loadTemplateIntoEditor(tpl, tpl.name, tpl.description || '', null);
        }
        switchTplMode('builder');
      });
      rightBtns.appendChild(bPrev); rightBtns.appendChild(bEdit);

      if (tpl.sourceType === 'custom') {
        const bDel = document.createElement('button');
        bDel.type = 'button'; bDel.className = 'btn btn-danger btn-sm'; bDel.textContent = '✕';
        bDel.addEventListener('click', async () => {
          const res = await window.velt.templates.delete(tpl.id);
          if (res && res.ok) { customTemplates = res.templates || []; renderTemplatesFeed(); }
        });
        rightBtns.appendChild(bDel);
      } else if (canCloudEdit) {
        const bDel = document.createElement('button');
        bDel.type = 'button'; bDel.className = 'btn btn-danger btn-sm'; bDel.textContent = '✕';
        bDel.addEventListener('click', () => deleteCloudTemplateWithConfirm(tpl, false));
        rightBtns.appendChild(bDel);
      }

      foot.appendChild(leftBtns);
      foot.appendChild(rightBtns);

      card.appendChild(head);
      card.appendChild(pillRow);
      card.appendChild(preview);
      card.appendChild(foot);
      grid.appendChild(card);
    });
  }

  async function refreshCommunityTemplates() {
    const st = $('tpl-comm-status');
    if (st && authState.loggedIn) {
      st.textContent = t('tpl_comm_loading');
      st.classList.remove('hidden');
    }
    const res = await window.velt.templates.fetchCommunity();
    communityLoadedOnce = true;
    if (res && Array.isArray(res.officialTemplates)) {
      officialTemplates = res.officialTemplates;
    }
    if (res && res.ok && !res.authRequired && Array.isArray(res.templates)) {
      communityTemplates = res.templates;
      if (st) st.classList.add('hidden');
    } else if (res && res.authRequired) {
      communityTemplates = [];
      if (st) st.classList.add('hidden');
    } else {
      communityTemplates = [];
      if (st && authState.loggedIn) {
        st.textContent = `${t('tpl_comm_offline')} (${(res && res.error) || 'offline'})`;
        st.classList.remove('hidden');
      }
    }
    renderTemplatesFeed();
    if (isOwnerAdmin()) renderAdminList();
  }

  async function refreshTemplatesView() {
    renderAuthState();
    renderTemplateAppPicker();
    renderCustomWingetChips();
    renderTplCmdList();
    updateTplSummary();
    const list = await window.velt.templates.list();
    customTemplates = Array.isArray(list) ? list : [];
    renderTemplatesFeed();
    if (!communityLoadedOnce || (authState.loggedIn && !communityTemplates.length)) {
      await refreshCommunityTemplates();
    }
  }

  /* ================= ADMIN PANEL (REPO OWNER ONLY) ================= */
  function setAdminStatusMsg(msg, isErr = false) {
    const el = $('adm-status-msg');
    if (!el) return;
    if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = msg;
    el.classList.remove('hidden');
    el.classList.toggle('log-stderr', isErr);
    el.classList.toggle('log-ok', !isErr);
  }

  function renderAdminList() {
    if (!isOwnerAdmin()) return;
    const grid = $('adm-list-grid');
    if (!grid) return;
    if ($('adm-stat-comm')) $('adm-stat-comm').textContent = String(communityTemplates.length);
    if ($('adm-stat-official')) $('adm-stat-official').textContent = String(officialTemplates.length);
    if ($('adm-stat-owner')) $('adm-stat-owner').textContent = `@${authState.user.login}`;
    if ($('btn-adm-reset-official')) $('btn-adm-reset-official').classList.toggle('hidden', activeAdminSubtab !== 'official');

    const q = ($('adm-search') ? $('adm-search').value : '').trim().toLowerCase();
    const src = activeAdminSubtab === 'official' ? officialTemplates : communityTemplates;
    const filtered = src.filter((item) => {
      if (!q) return true;
      return `${item.name} ${item.description || ''} ${item.author || ''} ${(item.apps || []).join(' ')}`.toLowerCase().includes(q);
    });

    grid.innerHTML = '';
    if (!filtered.length) {
      grid.innerHTML = `<div class="panel-desc">${escapeHtml(t('tpl_feed_empty'))}</div>`;
      return;
    }

    filtered.forEach((tpl) => {
      const c = countTplItems(tpl);
      const isOff = activeAdminSubtab === 'official';
      const card = document.createElement('div');
      card.className = 'tpl-card';

      const badges = [];
      if (c.appsN) badges.push(`<span class="tpl-stat-pill apps">${c.appsN} app</span>`);
      if (c.tweaksN) badges.push(`<span class="tpl-stat-pill tweaks">${c.tweaksN} tweak</span>`);
      if (c.bloatN) badges.push(`<span class="tpl-stat-pill sys">${c.bloatN} debloat</span>`);
      if (c.sysN) badges.push(`<span class="tpl-stat-pill sys">${c.sysN} sys${tpl.dns ? '/DNS' : ''}</span>`);
      if (c.cmdsN) badges.push(`<span class="tpl-stat-pill cmds">${c.cmdsN} cmd</span>`);

      const head = document.createElement('div');
      head.className = 'tpl-card-head';
      head.innerHTML = `
        <div>
          <div class="tpl-card-title">${escapeHtml(tpl.name)}</div>
          ${tpl.description ? `<div class="tpl-card-desc">${escapeHtml(tpl.description)}</div>` : ''}
        </div>
        <span class="tpl-author-pill${isOff ? ' official' : ''}">${isOff ? 'Velt Official' : `@${escapeHtml(tpl.author || 'unknown')}`}</span>
      `;

      const pillRow = document.createElement('div');
      pillRow.className = 'flex-row';
      pillRow.innerHTML = badges.join('');

      const preview = document.createElement('div');
      preview.className = 'tpl-preview';
      preview.innerHTML = buildTplPreviewHtml(tpl);

      const foot = document.createElement('div');
      foot.className = 'tpl-card-foot';

      const leftBtns = document.createElement('div');
      leftBtns.className = 'flex-row';
      const bPrev = document.createElement('button');
      bPrev.type = 'button'; bPrev.className = 'btn btn-sm'; bPrev.textContent = t('tpl_btn_preview');
      bPrev.addEventListener('click', () => preview.classList.toggle('open'));

      const bEdit = document.createElement('button');
      bEdit.type = 'button'; bEdit.className = 'btn btn-primary btn-sm'; bEdit.textContent = t('btn_edit');
      bEdit.addEventListener('click', () => {
        loadTemplateIntoEditor(tpl, tpl.name, tpl.description || '', {
          mode: 'edit',
          id: tpl.id,
          isOfficial: isOff,
          originalName: tpl.name,
          returnTab: 'admin'
        });
        switchToTab('templates');
        switchTplMode('builder');
      });
      leftBtns.appendChild(bPrev); leftBtns.appendChild(bEdit);

      if (!isOff) {
        const bPromote = document.createElement('button');
        bPromote.type = 'button'; bPromote.className = 'btn btn-gold btn-sm'; bPromote.textContent = t('adm_btn_promote');
        bPromote.addEventListener('click', async () => {
          const res = await window.velt.templates.publish({ ...tpl, official: true });
          if (res && res.ok) {
            setAdminStatusMsg(t('adm_promoted_ok'), false);
            await refreshCommunityTemplates();
            renderAdminList();
          } else {
            setAdminStatusMsg((res && res.error) || 'Failed.', true);
          }
        });
        leftBtns.appendChild(bPromote);
      }

      const bDel = document.createElement('button');
      bDel.type = 'button'; bDel.className = 'btn btn-danger btn-sm'; bDel.textContent = t('btn_delete');
      bDel.addEventListener('click', () => deleteCloudTemplateWithConfirm(tpl, true));

      foot.appendChild(leftBtns);
      foot.appendChild(bDel);

      card.appendChild(head);
      card.appendChild(pillRow);
      card.appendChild(preview);
      card.appendChild(foot);
      grid.appendChild(card);
    });
  }

  async function refreshAdminView() {
    if (!isOwnerAdmin()) return;
    setAdminStatusMsg('');
    const [health] = await Promise.all([
      window.velt.templates.workerHealth(),
      refreshCommunityTemplates()
    ]);
    if ($('adm-worker-chip')) {
      if (health && health.ok) {
        $('adm-worker-chip').textContent = `Worker v${health.version} • KV: ${health.kvBound ? 'OK' : 'Missing'}`;
      } else {
        $('adm-worker-chip').textContent = 'Worker: Update needed';
      }
    }
    renderAdminList();
  }

  if ($('adm-subtab-community')) {
    $('adm-subtab-community').addEventListener('click', () => {
      activeAdminSubtab = 'community';
      $('adm-subtab-community').classList.add('active');
      $('adm-subtab-official').classList.remove('active');
      renderAdminList();
    });
  }
  if ($('adm-subtab-official')) {
    $('adm-subtab-official').addEventListener('click', () => {
      activeAdminSubtab = 'official';
      $('adm-subtab-official').classList.add('active');
      $('adm-subtab-community').classList.remove('active');
      renderAdminList();
    });
  }
  if ($('adm-search')) $('adm-search').addEventListener('input', debounce(renderAdminList, 180));
  if ($('btn-adm-refresh')) $('btn-adm-refresh').addEventListener('click', refreshAdminView);
  if ($('btn-adm-new-official')) {
    $('btn-adm-new-official').addEventListener('click', () => {
      if (!isOwnerAdmin()) return;
      loadTemplateIntoEditor(TPL_STARTERS.empty, '', '', {
        mode: 'new_official',
        isOfficial: true,
        returnTab: 'admin'
      });
      switchToTab('templates');
      switchTplMode('builder');
      switchTplStep('info');
    });
  }
  if ($('btn-adm-reset-official')) {
    $('btn-adm-reset-official').addEventListener('click', async () => {
      if (!isOwnerAdmin()) return;
      const ok = window.confirm(
        currentLang === 'hu'
          ? 'Visszaállítod az összes Velt Official sablont az alapértelmezett 4 sablonra?'
          : 'Reset all Velt Official templates back to the 4 built-in defaults?'
      );
      if (!ok) return;
      const res = await window.velt.templates.resetOfficial();
      if (res && res.ok) {
        setAdminStatusMsg(t('adm_reset_ok'), false);
        await refreshCommunityTemplates();
        renderAdminList();
      } else {
        setAdminStatusMsg((res && res.error) || 'Failed.', true);
      }
    });
  }

  // Template Studio Event Bindings
  if ($('tpl-mode-browse')) $('tpl-mode-browse').addEventListener('click', () => switchTplMode('browse'));
  if ($('tpl-mode-builder')) $('tpl-mode-builder').addEventListener('click', () => switchTplMode('builder'));
  if ($('btn-tpl-open-web')) $('btn-tpl-open-web').addEventListener('click', () => window.velt.openExternal(appLinks.templatesWeb));
  if ($('btn-tpl-refresh-comm')) $('btn-tpl-refresh-comm').addEventListener('click', refreshCommunityTemplates);
  if ($('tpl-feed-search')) $('tpl-feed-search').addEventListener('input', debounce(renderTemplatesFeed, 180));

  document.querySelectorAll('#tpl-feed-filters [data-tpl-flt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTplFeedFilter = btn.dataset.tplFlt;
      document.querySelectorAll('#tpl-feed-filters [data-tpl-flt]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTemplatesFeed();
    });
  });

  document.querySelectorAll('#tpl-step-tabs .tpl-step-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTplStep(btn.dataset.tplStep));
  });

  document.querySelectorAll('#tpl-starters [data-starter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = TPL_STARTERS[btn.dataset.starter];
      if (!st) return;
      loadTemplateIntoEditor(
        st,
        currentLang === 'hu' ? st.nameHu : st.nameEn,
        currentLang === 'hu' ? st.descHu : st.descEn,
        cloudEditTarget
      );
    });
  });

  document.querySelectorAll('#tpl-app-cats [data-tcat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTplAppCat = btn.dataset.tcat;
      document.querySelectorAll('#tpl-app-cats [data-tcat]').forEach((b) => b.classList.toggle('active', b === btn));
      renderTemplateAppPicker();
    });
  });

  if ($('tpl-app-search')) $('tpl-app-search').addEventListener('input', debounce(renderTemplateAppPicker, 180));

  if ($('btn-tpl-add-winget')) {
    $('btn-tpl-add-winget').addEventListener('click', () => {
      const inp = $('tpl-custom-winget-input');
      const id = inp.value.trim();
      if (!/^[A-Za-z0-9._+-]{2,120}$/.test(id)) return;
      customTplAppIds.add(id);
      inp.value = '';
      renderCustomWingetChips();
      updateTplSummary();
    });
  }

  if ($('btn-tpl-add-cmd')) {
    $('btn-tpl-add-cmd').addEventListener('click', () => {
      const inp = $('tpl-cmd-input');
      const cmd = inp.value.trim();
      const shell = $('tpl-cmd-shell') && $('tpl-cmd-shell').value === 'cmd' ? 'cmd' : 'powershell';
      if (!cmd) return;
      customTplCommands.push({ shell, cmd });
      inp.value = '';
      renderTplCmdList();
      updateTplSummary();
    });
  }

  document.querySelectorAll('[data-tpl-tweak], [data-tpl-bloat], [data-tpl-sys]').forEach((cb) => {
    cb.addEventListener('change', updateTplSummary);
  });
  if ($('tpl-dns-select')) $('tpl-dns-select').addEventListener('change', updateTplSummary);

  if ($('btn-tpl-save')) {
    $('btn-tpl-save').addEventListener('click', async () => {
      const payload = getBuilderTemplateObject();
      if (!payload.name) {
        showTplBuilderMsg(t('tpl_err_name'), true);
        switchTplStep('info');
        return;
      }
      if (countTplItems(payload).total === 0) {
        showTplBuilderMsg(t('tpl_err_empty'), true);
        return;
      }
      const res = await window.velt.templates.save(payload);
      if (res && res.ok) {
        customTemplates = res.templates || [];
        showTplBuilderMsg(t('tpl_saved_ok'), false);
        renderTemplatesFeed();
      } else if (res && res.error) {
        showTplBuilderMsg(res.error, true);
      }
    });
  }

  if ($('btn-tpl-run-now')) {
    $('btn-tpl-run-now').addEventListener('click', () => {
      const tpl = getBuilderTemplateObject();
      if (!tpl.name) tpl.name = currentLang === 'hu' ? 'Saját Velt sablon' : 'My Velt Template';
      runTemplateSafely(tpl);
    });
  }

  if ($('btn-tpl-export-json')) {
    $('btn-tpl-export-json').addEventListener('click', () => {
      const tpl = getBuilderTemplateObject();
      if (countTplItems(tpl).total === 0) { showTplBuilderMsg(t('tpl_err_empty'), true); return; }
      if (!tpl.name) tpl.name = 'velt-template';
      window.velt.templates.exportJson(tpl);
    });
  }

  if ($('btn-tpl-export-ps1')) {
    $('btn-tpl-export-ps1').addEventListener('click', () => {
      const tpl = getBuilderTemplateObject();
      if (countTplItems(tpl).total === 0) { showTplBuilderMsg(t('tpl_err_empty'), true); return; }
      if (!tpl.name) tpl.name = 'velt-template';
      window.velt.templates.exportPs1(tpl);
    });
  }

  if ($('btn-tpl-reset')) $('btn-tpl-reset').addEventListener('click', resetTemplateEditor);

  if ($('btn-tpl-import')) {
    $('btn-tpl-import').addEventListener('click', async () => {
      const res = await window.velt.templates.importJson();
      if (res && res.ok) {
        customTemplates = res.templates || [];
        renderTemplatesFeed();
        switchTplMode('browse');
      } else if (res && res.error) {
        appendLog(res.error, 'stderr');
      }
    });
  }

  /* ================= RELEASE CHANGELOG (SAFE MARKDOWN RENDERER) ================= */
  // escapeHtml defined at top of IIFE

  function formatInlineMd(text) {
    const codes = [];
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, (_, c) => {
      const i = codes.push(`<code>${c}</code>`) - 1;
      return `\u0000C${i}\u0000`;
    });
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<strong>$1</strong>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => codes[Number(i)] || '');
    return s;
  }

  function renderMarkdownSafe(raw) {
    const lines = String(raw || '').replace(/\r\n?/g, '\n').trim().split('\n');
    const out = [];
    let listTag = null;
    const closeList = () => { if (listTag) { out.push(`</${listTag}>`); listTag = null; } };

    for (const line of lines) {
      const tr = line.trim();
      if (!tr) { closeList(); continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(tr)) { closeList(); out.push('<hr>'); continue; }
      const q = line.match(/^\s*>\s?(.*)$/);
      if (q) { closeList(); out.push(`<blockquote>${formatInlineMd(q[1])}</blockquote>`); continue; }
      const h = line.match(/^\s*(#{1,4})\s+(.+)$/);
      if (h) { closeList(); out.push(`<h${h[1].length}>${formatInlineMd(h[2])}</h${h[1].length}>`); continue; }
      const ul = line.match(/^(\s*)[-*+]\s+(.+)$/);
      if (ul) {
        if (listTag !== 'ul') { closeList(); out.push('<ul>'); listTag = 'ul'; }
        const isSub = ul[1].length >= 2;
        out.push(`<li${isSub ? ' class="md-sub"' : ''}>${formatInlineMd(ul[2])}</li>`);
        continue;
      }
      const ol = line.match(/^\s*\d+\.\s+(.+)$/);
      if (ol) {
        if (listTag !== 'ol') { closeList(); out.push('<ol>'); listTag = 'ol'; }
        out.push(`<li>${formatInlineMd(ol[1])}</li>`);
        continue;
      }
      closeList();
      out.push(`<p>${formatInlineMd(tr)}</p>`);
    }
    closeList();
    return out.join('');
  }

  function renderChangelogList() {
    const box = $('changelog-list');
    if (!box) return;
    box.innerHTML = '';
    if (!cachedReleases.length) {
      box.innerHTML = `<div class="panel-desc">${escapeHtml(t('cl_empty'))}</div>`;
      return;
    }
    cachedReleases.forEach((rel, idx) => {
      const card = document.createElement('div');
      card.className = 'cl-card';

      const head = document.createElement('div');
      head.className = 'cl-head';
      const title = document.createElement('div');
      title.className = 'cl-title';
      title.textContent = rel.name || rel.tagName;
      if (idx === 0) {
        const b = document.createElement('span');
        b.className = 'cl-badge';
        b.textContent = t('cl_latest_badge');
        title.appendChild(b);
      }

      const right = document.createElement('div');
      right.className = 'flex-row';
      const dt = document.createElement('span');
      dt.className = 'list-sub';
      dt.textContent = rel.publishedAt ? new Date(rel.publishedAt).toLocaleDateString() : '';
      const ghBtn = document.createElement('button');
      ghBtn.type = 'button'; ghBtn.className = 'btn btn-sm'; ghBtn.textContent = t('cl_view_gh');
      ghBtn.addEventListener('click', () => window.velt.openExternal(rel.htmlUrl));
      right.appendChild(dt); right.appendChild(ghBtn);

      head.appendChild(title);
      head.appendChild(right);

      const md = document.createElement('div');
      md.className = 'cl-md';
      md.innerHTML = renderMarkdownSafe(rel.body);

      card.appendChild(head);
      card.appendChild(md);
      box.appendChild(card);
    });
  }

  async function refreshChangelogView() {
    const box = $('changelog-list');
    if (box) box.innerHTML = `<div class="panel-desc">${escapeHtml(t('cl_loading'))}</div>`;
    const res = await window.velt.getChangelog();
    if (res && res.ok && Array.isArray(res.releases)) {
      cachedReleases = res.releases;
    }
    renderChangelogList();
  }

  $('btn-cl-refresh').addEventListener('click', refreshChangelogView);

  /* ================= COMMAND PALETTE (Ctrl+K) ================= */
  function buildCommandItems() {
    const items = [
      { label: `Tab: ${t('nav_setup')}`, run: () => switchToTab('setup') },
      { label: `Tab: ${t('nav_spicetify')}`, run: () => switchToTab('spicetify') },
      { label: `Tab: ${t('nav_tweaks')}`, run: () => switchToTab('tweaks') },
      { label: `Tab: ${t('nav_apps')}`, run: () => switchToTab('apps') },
      { label: `Tab: ${t('nav_games')}`, run: () => switchToTab('games') },
      { label: `Tab: ${t('nav_system')}`, run: () => switchToTab('system') },
      { label: `Tab: ${t('nav_templates')}`, run: () => switchToTab('templates') },
      { label: `Tab: ${t('nav_network')}`, run: () => switchToTab('network') },
      { label: `Tab: ${t('nav_changelog')}`, run: () => switchToTab('changelog') },
      { label: `Tab: ${t('nav_settings')}`, run: () => switchToTab('settings') },
      ...(isOwnerAdmin() ? [{ label: `Tab: ${t('nav_admin')}`, run: () => switchToTab('admin') }] : []),
      { label: `Action: ${t('btn_clean_temp')}`, run: () => window.velt.cleanTemp() },
      { label: `Action: ${t('btn_upgrade_all')}`, run: () => window.velt.runAction('setup_upgrade_all') },
      { label: `Action: ${t('act_rp_title')}`, run: () => window.velt.runAction('setup_restore_point') },
      { label: `Action: ${t('sp_upd_title')}`, run: () => window.velt.runAction('spicetify_update') },
      { label: `Action: ${t('btn_dns_cf')}`, run: () => window.velt.netSetDns('cloudflare') },
      { label: `Action: ${t('btn_copy_diag')}`, run: () => $('btn-copy-diag').click() },
      { label: `Link: Discord Server (dc.velt.hu)`, run: () => window.velt.openExternal(appLinks.discord) },
      { label: `Link: Template Studio Web (velt.hu/template)`, run: () => window.velt.openExternal(appLinks.templatesWeb) }
    ];
    curatedApps.forEach((a) => items.push({ label: `Install App: ${a.name} (${a.id})`, run: () => window.velt.wingetApp('install', a.id) }));
    allGames.forEach((g) => items.push({ label: `Play Game: ${g.name}`, run: () => window.velt.games.launch(g.id) }));
    return items;
  }

  let cmdSelectedIdx = 0;
  let cmdCurrentMatches = [];

  function updateCmdSelection() {
    const btns = $('cmd-list').querySelectorAll('.cmd-item');
    btns.forEach((b, idx) => {
      const active = idx === cmdSelectedIdx;
      b.classList.toggle('selected', active);
      if (active) b.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderCmdPalette() {
    const q = ($('cmd-input').value || '').trim().toLowerCase();
    const list = $('cmd-list');
    list.innerHTML = '';
    cmdCurrentMatches = buildCommandItems().filter((it) => !q || it.label.toLowerCase().includes(q)).slice(0, 15);
    cmdSelectedIdx = 0;
    cmdCurrentMatches.forEach((m, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cmd-item' + (idx === 0 ? ' selected' : '');
      b.textContent = m.label;
      b.addEventListener('click', () => {
        $('cmd-modal').classList.remove('active');
        m.run();
      });
      list.appendChild(b);
    });
  }

  function openCmdPalette() {
    $('cmd-input').value = '';
    $('cmd-modal').classList.add('active');
    renderCmdPalette();
    setTimeout(() => $('cmd-input').focus(), 20);
  }

  $('btn-open-cmd').addEventListener('click', openCmdPalette);
  $('cmd-input').addEventListener('input', renderCmdPalette);
  $('cmd-input').addEventListener('keydown', (e) => {
    if (!cmdCurrentMatches.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      cmdSelectedIdx = (cmdSelectedIdx + 1) % cmdCurrentMatches.length;
      updateCmdSelection();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      cmdSelectedIdx = (cmdSelectedIdx - 1 + cmdCurrentMatches.length) % cmdCurrentMatches.length;
      updateCmdSelection();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = cmdCurrentMatches[cmdSelectedIdx];
      if (chosen) {
        $('cmd-modal').classList.remove('active');
        chosen.run();
      }
    }
  });
  $('cmd-modal').addEventListener('click', (e) => { if (e.target === $('cmd-modal')) $('cmd-modal').classList.remove('active'); });

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCmdPalette();
    } else if (e.key === 'Escape') {
      $('cmd-modal').classList.remove('active');
      $('game-modal').classList.remove('active');
    }
  });

  /* ================= AUTO-UPDATER ================= */
  function closeUpdateModal() {
    $('update-overlay').classList.remove('active');
  }
  if ($('btn-upd-close')) $('btn-upd-close').addEventListener('click', closeUpdateModal);
  if ($('btn-upd-later')) $('btn-upd-later').addEventListener('click', closeUpdateModal);

  window.velt.updater.onUpdateRequired((info) => {
    $('upd-old-ver').textContent = 'v' + info.currentVersion;
    $('upd-new-ver').textContent = 'v' + info.latestVersion;
    if ($('upd-release-title')) $('upd-release-title').textContent = info.title || '';
    if (info.notes && info.notes.trim()) {
      $('upd-notes').innerHTML = renderMarkdownSafe(info.notes);
      $('upd-notes-wrap').classList.remove('hidden');
    } else {
      $('upd-notes').innerHTML = '';
      $('upd-notes-wrap').classList.add('hidden');
    }
    $('upd-err').classList.add('hidden');
    $('update-overlay').classList.add('active');
  });

  window.velt.updater.onUpdateProgress((prog) => {
    $('upd-prog-wrap').classList.remove('hidden');
    $('upd-prog-fill').style.width = `${prog.percent || 0}%`;
    if (prog.stage === 'connecting') $('upd-prog-text').textContent = t('upd_connecting');
    else if (prog.stage === 'verifying') $('upd-prog-text').textContent = t('upd_verifying');
    else if (prog.stage === 'installing') $('upd-prog-text').textContent = t('upd_installing');
    else $('upd-prog-text').textContent = `${prog.percent}% (${formatBytesUI(prog.downloaded)})`;
  });

  window.velt.updater.onUpdateError((msg) => {
    $('upd-err').textContent = msg;
    $('upd-err').classList.remove('hidden');
    $('btn-install-update').disabled = false;
    $('btn-install-update').textContent = t('upd_retry');
  });

  $('btn-install-update').addEventListener('click', async () => {
    $('btn-install-update').disabled = true;
    $('btn-install-update').textContent = t('upd_installing_btn');
    $('upd-err').classList.add('hidden');
    const res = await window.velt.updater.installUpdate();
    if (res && !res.ok && res.error) {
      $('upd-err').textContent = res.error;
      $('upd-err').classList.remove('hidden');
      $('btn-install-update').disabled = false;
      $('btn-install-update').textContent = t('upd_retry');
    }
  });

  let appVersionLabel = 'v--';
  let isCheckingAppVer = false;
  let appVerResetTimer = null;

  $('app-ver').addEventListener('click', async () => {
    if (isCheckingAppVer) return;
    isCheckingAppVer = true;
    if (appVerResetTimer) {
      clearTimeout(appVerResetTimer);
      appVerResetTimer = null;
    }

    const verBtn = $('app-ver');
    verBtn.disabled = true;
    verBtn.textContent = t('upd_checking');

    try {
      const res = await window.velt.updater.checkUpdate();
      if (res && res.currentVersion) {
        appVersionLabel = 'v' + res.currentVersion;
      }
      if (res && res.ok && !res.updateAvailable) {
        verBtn.textContent = t('upd_latest');
        appVerResetTimer = setTimeout(() => {
          appVerResetTimer = null;
          verBtn.textContent = appVersionLabel;
        }, 2000);
      } else {
        verBtn.textContent = appVersionLabel;
        if (res && res.error) appendLog(res.error, 'stderr');
      }
    } catch (err) {
      verBtn.textContent = appVersionLabel;
      appendLog((err && err.message) || 'Update check failed.', 'stderr');
    } finally {
      isCheckingAppVer = false;
      verBtn.disabled = false;
    }
  });

  /* ================= BOOTSTRAP ================= */
  async function bootstrap() {
    applyTheme(localStorage.getItem('velt_theme') || 'dark');
    applyAccent(localStorage.getItem('velt_accent') || 'emerald', localStorage.getItem('velt_accent_custom'));

    const [locR, metaR, setR, authR] = await Promise.allSettled([
      window.velt.getLocales(),
      window.velt.getMeta(),
      window.velt.getSettings(),
      window.velt.auth.get()
    ]);
    const locales = locR.status === 'fulfilled' ? locR.value : null;
    const meta = metaR.status === 'fulfilled' ? metaR.value : null;
    const settings = setR.status === 'fulfilled' ? setR.value : null;
    const initialAuth = authR.status === 'fulfilled' ? authR.value : null;
    if (initialAuth) authState = initialAuth;

    if (locales) LOCALES = locales;
    if (meta) {
      isLinuxPlatform = Boolean(meta.isLinux);
      distroName = meta.distroName || (isLinuxPlatform ? 'Linux' : 'Windows');
      if (meta.version) {
        appVersionLabel = 'v' + meta.version;
        $('app-ver').textContent = appVersionLabel;
        if ($('set-app-ver')) $('set-app-ver').textContent = appVersionLabel;
      }
      if (meta.links) appLinks = { ...appLinks, ...meta.links };
      if (Array.isArray(meta.apps)) curatedApps = meta.apps;
      if (Array.isArray(meta.presets)) setupPresets = meta.presets;
    }
    if (settings) {
      if ($('cb-autostart')) $('cb-autostart').checked = Boolean(settings.openAtLogin);
      $('cb-tray-minimize').checked = Boolean(settings.minimizeToTray);
      if ($('cb-notifications')) $('cb-notifications').checked = settings.notifications !== false;
    }

    applyLanguage(currentLang);
    initAdminBanners();
    initWingetCheck();
    refreshEnv();
  }

  bootstrap();
})();
