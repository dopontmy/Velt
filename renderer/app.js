(function () {
  'use strict';

  let LOCALES = { en: {}, hu: {} };
  let currentLang = localStorage.getItem('velt_lang') || 'en';
  let appLinks = { github: 'https://github.com/dopontmy', website: 'https://velt.hu', support: 'https://github.com/dopontmy/velt/issues', spicetifyDocs: 'https://spicetify.app/docs/getting-started' };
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
  const consoleBody = $('console-body');
  const consoleDot = $('console-dot');
  const consoleStatusText = $('console-status-text');

  function t(key) {
    return (LOCALES[currentLang] && LOCALES[currentLang][key]) || (LOCALES.en && LOCALES.en[key]) || key;
  }

  function formatBytesUI(bytes) {
    const mb = (Number(bytes) || 0) / (1024 * 1024);
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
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
    consoleBody.scrollTop = consoleBody.scrollHeight;
  }

  /* ================= THEME, ACCENT & LANGUAGE ================= */
  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('velt_theme', next);
  }

  function applyAccent(color) {
    const allowed = ['emerald', 'gold', 'blue', 'purple', 'red'];
    const c = allowed.includes(color) ? color : 'emerald';
    document.documentElement.setAttribute('data-accent', c);
    localStorage.setItem('velt_accent', c);
    document.querySelectorAll('#accent-dots .accent-dot').forEach((d) => {
      d.classList.toggle('active', d.dataset.c === c);
    });
  }

  function applyLanguage(lang) {
    currentLang = lang === 'hu' ? 'hu' : 'en';
    localStorage.setItem('velt_lang', currentLang);
    document.documentElement.lang = currentLang;
    $('lang-en').classList.toggle('active', currentLang === 'en');
    $('lang-hu').classList.toggle('active', currentLang === 'hu');

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (k) el.textContent = t(k);
    });

    $('app-search').placeholder = t('search_placeholder');
    $('winget-store-input').placeholder = t('store_placeholder');
    $('alt-pkg-name').placeholder = t('alt_pkg_placeholder');
    $('game-search').placeholder = t('game_search_placeholder');
    $('cmd-input').placeholder = t('cmd_placeholder');

    renderSetupPresets();
    renderTemplateAppPicker();
    renderTemplatesLists();
    renderAppLibrary();
    renderUpgradesList();
    renderGamesGrid();
    if (cachedReleases.length) renderChangelogList();
  }

  /* ================= NAVIGATION & WINDOW ================= */
  function switchToTab(tab) {
    document.querySelectorAll('.nav-btn[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.view-pane').forEach((v) => v.classList.toggle('active', v.id === 'view-' + tab));
    if (tab === 'system') { refreshTempStats(); refreshPrefetchStats(); refreshSchedStatus(); }
    if (tab === 'games' && !gamesLoadedOnce) scanGamesLibrary();
    if (tab === 'templates') refreshTemplatesView();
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

  $('btn-theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  document.querySelectorAll('#accent-dots .accent-dot').forEach((dot) => {
    dot.addEventListener('click', () => applyAccent(dot.dataset.c));
  });

  $('lang-en').addEventListener('click', () => applyLanguage('en'));
  $('lang-hu').addEventListener('click', () => applyLanguage('hu'));

  $('cb-tray-minimize').addEventListener('change', (e) => {
    window.velt.setSettings({ minimizeToTray: e.target.checked });
  });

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
      txt.textContent = `winget ${res.version}`;
      if (res.outdated) {
        $('winget-banner-msg').textContent = `winget (${res.version}) is outdated.`;
        banner.classList.add('visible');
      } else {
        banner.classList.remove('visible');
      }
    } else {
      dot.className = 'dot err';
      txt.textContent = t('winget_missing');
      $('winget-banner-msg').textContent = 'winget.exe was not found on this PC.';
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
      card.innerHTML = `<div class="tile-title">${title} (${p.apps.length})</div><div class="panel-desc">${desc}</div>`;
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
      box.innerHTML = `<div class="panel-desc">${t('upg_empty')}</div>`;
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
      meta.innerHTML = `<div class="list-title">${item.name}</div><div class="list-sub">${item.id} (${item.currentVersion} → ${item.availableVersion})</div>`;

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
    $('upgrades-list').innerHTML = `<div class="panel-desc">${t('store_searching')}</div>`;
    const [ign, res] = await Promise.all([window.velt.wingetIgnoredGet(), window.velt.wingetUpgrades()]);
    btn.disabled = false;
    ignoredUpgradeIds = new Set(Array.isArray(ign) ? ign : []);
    updatableApps = (res && res.ok && Array.isArray(res.upgrades)) ? res.upgrades : [];
    selectedUpgradeIds = new Set(updatableApps.filter((u) => !ignoredUpgradeIds.has(u.id)).map((u) => u.id));
    if (updatableApps.length === 0) {
      $('upgrades-list').innerHTML = `<div class="panel-desc">${t('upg_none')}</div>`;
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
    $('winget-store-results').innerHTML = `<div class="panel-desc">${t('store_searching')}</div>`;
    const res = await window.velt.wingetSearch(q);
    $('btn-winget-search').disabled = false;
    const box = $('winget-store-results');
    box.innerHTML = '';
    if (!res || !res.ok || !res.results.length) {
      box.innerHTML = `<div class="panel-desc">${(res && res.error) || t('store_no_results')}</div>`;
      return;
    }
    $('store-status-chip').textContent = `${res.results.length} ${t('store_results_count')}`;
    res.results.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      const meta = document.createElement('div');
      meta.className = 'list-meta';
      meta.innerHTML = `<div class="list-title">${item.name} (${item.version})</div><div class="list-sub">${item.id}</div>`;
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
    $('scoop-status').textContent = `Scoop: ${res.scoop ? 'OK' : 'Off'}`;
    $('choco-status').textContent = `Choco: ${res.choco ? 'OK' : 'Off'}`;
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
      sec.innerHTML = `<div class="ninite-cat-title">${t('cat_' + cat)}</div>`;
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
        info.innerHTML = `<div class="list-title">${app.name}</div><div class="list-sub">${currentLang === 'hu' ? app.descHu : app.descEn}</div>`;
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
  $('app-search').addEventListener('input', renderAppLibrary);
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
  $('gm-browse-mod').addEventListener('click', async () => {
    const res = await window.velt.games.pickFolder();
    if (res && res.ok) $('gm-mod').value = res.folderPath;
  });

  $('gm-save').addEventListener('click', async () => {
    const tags = $('gm-tags').value.split(',').map((s) => s.trim()).filter(Boolean);
    const metaPatch = {
      tags,
      modDir: $('gm-mod').value.trim(),
      preLaunch: { ultimatePower: $('gm-pre-power').checked, closeBrowsers: $('gm-pre-browsers').checked }
    };

    let targetId = editingGame ? editingGame.id : null;
    if (!editingGame) {
      const res = await window.velt.games.addCustom({ name: $('gm-name').value.trim(), exePath: $('gm-exe').value.trim(), args: $('gm-args').value.trim() });
      if (!res || !res.ok) return;
      targetId = res.game.id;
    } else if (editingGame.platform === 'custom') {
      await window.velt.games.updateCustom({ id: editingGame.id, name: $('gm-name').value.trim(), exePath: $('gm-exe').value.trim(), args: $('gm-args').value.trim() });
    }
    if (targetId) await window.velt.games.updateMeta(targetId, metaPatch);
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
      grid.innerHTML = `<div class="panel-desc">${t('games_empty')}</div>`;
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
    $('games-grid').innerHTML = `<div class="panel-desc">${t('games_scanning')}</div>`;
    const res = await window.velt.games.scan();
    if (res && res.ok && Array.isArray(res.games)) allGames = res.games;
    renderGamesGrid();
  }

  $('btn-games-rescan').addEventListener('click', scanGamesLibrary);
  $('game-search').addEventListener('input', renderGamesGrid);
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
  async function refreshSchedStatus() {
    const res = await window.velt.schedStatus();
    $('sched-status-chip').textContent = res && res.enabled ? 'Task: Active ✓' : 'Task: Off';
  }

  $('btn-temp-rescan').addEventListener('click', () => { refreshTempStats(); refreshPrefetchStats(); refreshSchedStatus(); });
  $('btn-open-temp').addEventListener('click', () => window.velt.openTempFolder());
  $('btn-open-prefetch').addEventListener('click', () => window.velt.openPrefetchFolder());
  $('btn-clean-temp').addEventListener('click', async () => { await window.velt.cleanTemp(); refreshTempStats(); });
  $('btn-clean-prefetch').addEventListener('click', async () => { await window.velt.cleanPrefetch(); refreshPrefetchStats(); });
  $('btn-sched-enable').addEventListener('click', () => window.velt.schedEnable());
  $('btn-sched-disable').addEventListener('click', () => window.velt.schedDisable());

  $('btn-scan-disk').addEventListener('click', async () => {
    const box = $('disk-results');
    box.innerHTML = '<div class="panel-desc">Scanning...</div>';
    const res = await window.velt.analyzeDisk();
    box.innerHTML = '';
    if (res && res.ok && res.items.length) {
      res.items.forEach((it) => {
        const row = document.createElement('div');
        row.className = 'list-row';
        row.innerHTML = `<div class="list-meta"><div class="list-title">${it.name}</div><div class="list-sub">${it.path}</div></div><span class="chip">${it.sizeLabel} (${it.files})</span>`;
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


  /* ================= SETUP TEMPLATES & CUSTOM PROFILES ================= */
  let customTemplates = [];
  let editingTemplateId = null;
  let selectedTplApps = new Set();
  let cachedReleases = [];

  const BUILTIN_TEMPLATES = [
    {
      id: 'builtin_essentials',
      nameEn: 'First-Time PC Setup',
      nameHu: 'Első telepítés csomag',
      apps: ['Brave.Brave', '7zip.7zip', 'RARLab.WinRAR', 'VideoLAN.VLC', 'voidtools.Everything', 'Piriform.CCleaner'],
      tweaks: { power: false, sticky: false, ads: true, tele: false }
    },
    {
      id: 'builtin_gaming',
      nameEn: 'Gaming PC Pro',
      nameHu: 'Gaming PC Pro sablon',
      apps: ['Valve.Steam', 'Discord.Discord', 'Brave.Brave', 'OBSProject.OBSStudio', '7zip.7zip', 'Spotify.Spotify'],
      tweaks: { power: true, sticky: true, ads: true, tele: false }
    },
    {
      id: 'builtin_dev',
      nameEn: 'Developer Workstation',
      nameHu: 'Fejlesztői munkaállomás',
      apps: ['Microsoft.VisualStudioCode', 'Git.Git', 'GitHub.cli', 'OpenJS.NodeJS.LTS', 'Python.Python.3.12', 'ApacheFriends.Xampp.8.2', 'WinSCP.WinSCP'],
      tweaks: { power: false, sticky: false, ads: false, tele: false }
    }
  ];

  function renderTemplateAppPicker() {
    const box = $('tpl-app-picker');
    if (!box) return;
    box.innerHTML = '';
    curatedApps.forEach((app) => {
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
      });
      box.appendChild(row);
    });
    if ($('tpl-sel-chip')) $('tpl-sel-chip').textContent = `${selectedTplApps.size} apps`;
  }

  function loadTemplateIntoEditor(tpl, titleOverride = null) {
    editingTemplateId = tpl.builtin ? null : (tpl.id || null);
    $('tpl-name-input').value = titleOverride || tpl.name || '';
    selectedTplApps = new Set(Array.isArray(tpl.apps) ? tpl.apps : []);
    const tw = tpl.tweaks || {};
    $('tpl-tw-power').checked = Boolean(tw.power);
    $('tpl-tw-sticky').checked = Boolean(tw.sticky);
    $('tpl-tw-ads').checked = Boolean(tw.ads);
    $('tpl-tw-tele').checked = Boolean(tw.tele);
    renderTemplateAppPicker();
  }

  function resetTemplateEditor() {
    editingTemplateId = null;
    $('tpl-name-input').value = '';
    selectedTplApps.clear();
    $('tpl-tw-power').checked = false;
    $('tpl-tw-sticky').checked = false;
    $('tpl-tw-ads').checked = false;
    $('tpl-tw-tele').checked = false;
    renderTemplateAppPicker();
  }

  function renderTemplatesLists() {
    const bBox = $('tpl-builtin-list');
    const cBox = $('tpl-custom-list');
    if (!bBox || !cBox) return;

    bBox.innerHTML = '';
    BUILTIN_TEMPLATES.forEach((bt) => {
      const title = currentLang === 'hu' ? bt.nameHu : bt.nameEn;
      const row = document.createElement('div');
      row.className = 'list-row';
      const meta = document.createElement('div');
      meta.className = 'list-meta';
      meta.innerHTML = `<div class="list-title">${title}</div><div class="list-sub">${bt.apps.length} apps</div>`;

      const bUse = document.createElement('button');
      bUse.type = 'button'; bUse.className = 'btn btn-sm'; bUse.textContent = t('btn_edit');
      bUse.addEventListener('click', () => loadTemplateIntoEditor({ ...bt, builtin: true }, title));

      const bRun = document.createElement('button');
      bRun.type = 'button'; bRun.className = 'btn btn-primary btn-sm'; bRun.textContent = t('btn_run_template');
      bRun.addEventListener('click', () => window.velt.templates.apply({ name: title, apps: bt.apps, tweaks: bt.tweaks }));

      row.appendChild(meta); row.appendChild(bUse); row.appendChild(bRun);
      bBox.appendChild(row);
    });

    cBox.innerHTML = '';
    if (!customTemplates.length) {
      cBox.innerHTML = `<div class="panel-desc">${t('tpl_no_custom')}</div>`;
      return;
    }

    customTemplates.forEach((ct) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      const meta = document.createElement('div');
      meta.className = 'list-meta';
      const tCount = ct.tweaks ? Object.values(ct.tweaks).filter(Boolean).length : 0;
      meta.innerHTML = `<div class="list-title">${ct.name}</div><div class="list-sub">${(ct.apps || []).length} apps • ${tCount} tweaks</div>`;

      const bRun = document.createElement('button');
      bRun.type = 'button'; bRun.className = 'btn btn-primary btn-sm'; bRun.textContent = t('btn_run_template');
      bRun.addEventListener('click', () => window.velt.templates.apply(ct));

      const bExp = document.createElement('button');
      bExp.type = 'button'; bExp.className = 'btn btn-sm'; bExp.textContent = t('btn_export_template');
      bExp.addEventListener('click', () => window.velt.templates.exportJson(ct));

      const bEdit = document.createElement('button');
      bEdit.type = 'button'; bEdit.className = 'btn btn-sm'; bEdit.textContent = t('btn_edit');
      bEdit.addEventListener('click', () => loadTemplateIntoEditor(ct));

      const bDel = document.createElement('button');
      bDel.type = 'button'; bDel.className = 'btn btn-danger btn-sm'; bDel.textContent = '✕';
      bDel.addEventListener('click', async () => {
        const res = await window.velt.templates.delete(ct.id);
        if (res && res.ok) { customTemplates = res.templates || []; renderTemplatesLists(); }
      });

      row.appendChild(meta); row.appendChild(bRun); row.appendChild(bExp); row.appendChild(bEdit); row.appendChild(bDel);
      cBox.appendChild(row);
    });
  }

  async function refreshTemplatesView() {
    renderTemplateAppPicker();
    const list = await window.velt.templates.list();
    customTemplates = Array.isArray(list) ? list : [];
    renderTemplatesLists();
  }

  $('btn-tpl-save').addEventListener('click', async () => {
    const name = $('tpl-name-input').value.trim();
    if (!name) return;
    const payload = {
      id: editingTemplateId,
      name,
      apps: Array.from(selectedTplApps),
      tweaks: {
        power: $('tpl-tw-power').checked,
        sticky: $('tpl-tw-sticky').checked,
        ads: $('tpl-tw-ads').checked,
        tele: $('tpl-tw-tele').checked
      }
    };
    const res = await window.velt.templates.save(payload);
    if (res && res.ok) {
      customTemplates = res.templates || [];
      resetTemplateEditor();
      renderTemplatesLists();
    }
  });

  $('btn-tpl-reset').addEventListener('click', resetTemplateEditor);
  $('btn-tpl-import').addEventListener('click', async () => {
    const res = await window.velt.templates.importJson();
    if (res && res.ok) {
      customTemplates = res.templates || [];
      renderTemplatesLists();
    } else if (res && res.error) {
      appendLog(res.error, 'stderr');
    }
  });

  /* ================= RELEASE CHANGELOG (SAFE MARKDOWN RENDERER) ================= */
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInlineMd(text) {
    const codes = [];
    let s = escapeHtml(text);
    s = s.replace(/`([^`]+)`/g, (_, c) => {
      const i = codes.push(`<code>${c}</code>`) - 1;
      return `\u0000C${i}\u0000`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/\u0000C(\d+)\u0000/g, (_, i) => codes[Number(i)] || '');
    return s;
  }

  function renderMarkdownSafe(raw) {
    const lines = String(raw || '').replace(/\r\n?/g, '\n').trim().split('\n');
    const out = [];
    let inUl = false;
    const closeUl = () => { if (inUl) { out.push('</ul>'); inUl = false; } };

    for (const line of lines) {
      const tr = line.trim();
      if (!tr) { closeUl(); continue; }
      const q = line.match(/^\s*>\s?(.*)$/);
      if (q) { closeUl(); out.push(`<blockquote>${formatInlineMd(q[1])}</blockquote>`); continue; }
      const h = line.match(/^\s*(#{1,4})\s+(.+)$/);
      if (h) { closeUl(); out.push(`<h${h[1].length}>${formatInlineMd(h[2])}</h${h[1].length}>`); continue; }
      const li = line.match(/^\s*[-*+]\s+(.+)$/);
      if (li) {
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push(`<li>${formatInlineMd(li[1])}</li>`);
        continue;
      }
      closeUl();
      out.push(`<p>${formatInlineMd(tr)}</p>`);
    }
    closeUl();
    return out.join('');
  }

  function renderChangelogList() {
    const box = $('changelog-list');
    if (!box) return;
    box.innerHTML = '';
    if (!cachedReleases.length) {
      box.innerHTML = `<div class="panel-desc">${t('cl_empty')}</div>`;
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
    if (box) box.innerHTML = `<div class="panel-desc">${t('cl_loading')}</div>`;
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
      { label: `Action: ${t('btn_clean_temp')}`, run: () => window.velt.cleanTemp() },
      { label: `Action: ${t('btn_upgrade_all')}`, run: () => window.velt.runAction('setup_upgrade_all') },
      { label: `Action: ${t('act_rp_title')}`, run: () => window.velt.runAction('setup_restore_point') },
      { label: `Action: ${t('sp_upd_title')}`, run: () => window.velt.runAction('spicetify_update') },
      { label: `Action: ${t('btn_dns_cf')}`, run: () => window.velt.netSetDns('cloudflare') },
      { label: `Action: ${t('btn_copy_diag')}`, run: () => $('btn-copy-diag').click() }
    ];
    curatedApps.forEach((a) => items.push({ label: `Install App: ${a.name} (${a.id})`, run: () => window.velt.wingetApp('install', a.id) }));
    allGames.forEach((g) => items.push({ label: `Play Game: ${g.name}`, run: () => window.velt.games.launch(g.id) }));
    return items;
  }

  function renderCmdPalette() {
    const q = ($('cmd-input').value || '').trim().toLowerCase();
    const list = $('cmd-list');
    list.innerHTML = '';
    const matches = buildCommandItems().filter((it) => !q || it.label.toLowerCase().includes(q)).slice(0, 15);
    matches.forEach((m) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cmd-item';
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
  window.velt.updater.onUpdateRequired((info) => {
    $('upd-old-ver').textContent = 'v' + info.currentVersion;
    $('upd-new-ver').textContent = 'v' + info.latestVersion;
    if (info.notes) { $('upd-notes').textContent = info.notes; $('upd-notes').classList.remove('hidden'); }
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

  $('app-ver').addEventListener('click', async () => {
    const prev = $('app-ver').textContent;
    $('app-ver').textContent = t('upd_checking');
    const res = await window.velt.updater.checkUpdate();
    if (res && res.ok && !res.updateAvailable) {
      $('app-ver').textContent = t('upd_latest');
      setTimeout(() => { $('app-ver').textContent = prev; }, 2000);
    } else {
      $('app-ver').textContent = prev;
      if (res && res.error) appendLog(res.error, 'stderr');
    }
  });

  /* ================= BOOTSTRAP ================= */
  async function bootstrap() {
    applyTheme(localStorage.getItem('velt_theme') || 'dark');
    applyAccent(localStorage.getItem('velt_accent') || 'emerald');

    const [locales, meta, settings] = await Promise.all([
      window.velt.getLocales(),
      window.velt.getMeta(),
      window.velt.getSettings()
    ]);

    if (locales) LOCALES = locales;
    if (meta) {
      if (meta.version) $('app-ver').textContent = 'v' + meta.version;
      if (meta.links) appLinks = { ...appLinks, ...meta.links };
      if (Array.isArray(meta.apps)) curatedApps = meta.apps;
      if (Array.isArray(meta.presets)) setupPresets = meta.presets;
    }
    if (settings) $('cb-tray-minimize').checked = Boolean(settings.minimizeToTray);

    applyLanguage(currentLang);
    initAdminBanners();
    initWingetCheck();
    refreshEnv();
  }

  bootstrap();
})();
