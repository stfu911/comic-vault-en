(() => {
  'use strict';

  // =========================================================================
  // STATE & STORAGE
  // =========================================================================
  const STORAGE_FAVS = 'comic_vault_favs_v1';
  const STORAGE_HISTORY = 'comic_vault_history_v1';
  const STORAGE_READ = 'comic_vault_read_v1';
  const PAGE_SIZE = 48;

  const state = {
    catalog: null,
    allSeries: [],
    filteredSeries: [],
    visibleCount: PAGE_SIZE,
    universeFilter: 'all',
    collectionFilter: 'all',
    sortBy: 'alpha',
    searchQuery: '',
    favoritesOnly: false,
    favorites: new Set(loadJSON(STORAGE_FAVS, [])),
    readIssues: new Set(loadJSON(STORAGE_READ, [])),
    history: loadJSON(STORAGE_HISTORY, []), // [{ seriesId, issueIndex, issueId, issueName, seriesTitle, coverId, universe, ts }]

    // Hero spotlight
    spotlight: [],
    spotlightIndex: 0,
    spotlightTimer: null,

    // Active drawer & reader
    drawerSeries: null,
    readerSeries: null,
    readerIssueIndex: 0,

    // Archive (CBR/CBZ/ZIP/7z) reader
    archivePages: [], // [{ name, file, url }]
    archivePageIndex: 0,
    archiveLoadToken: 0,
    archiveAbort: null,
    archiveActive: false,
    pdfDoc: null,
    translateLang: null,
  };

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch { /* ignore quota errors */ }
  }

  // =========================================================================
  // DOM ELEMENTS
  // =========================================================================
  const el = {
    vaultStats: document.getElementById('vault-stats'),
    searchInput: document.getElementById('search-input'),
    btnFavoritesView: document.getElementById('btn-favorites-view'),
    favCount: document.getElementById('fav-count'),
    btnRandom: document.getElementById('btn-random-comic'),
    brandHome: document.getElementById('brand-home'),

    // Hero
    heroBackdrop: document.getElementById('hero-backdrop'),
    heroKicker: document.getElementById('hero-kicker'),
    heroTitle: document.getElementById('hero-title'),
    heroDesc: document.getElementById('hero-desc'),
    heroReadBtn: document.getElementById('hero-read-btn'),
    heroBrowseBtn: document.getElementById('hero-browse-btn'),
    metricSeries: document.getElementById('metric-series'),
    metricIssues: document.getElementById('metric-issues'),
    coverFan: document.getElementById('cover-fan'),
    heroDots: document.getElementById('hero-dots'),

    // Continue reading
    continueSection: document.getElementById('continue-section'),
    continueRow: document.getElementById('continue-row'),
    clearHistoryBtn: document.getElementById('clear-history-btn'),

    // Filters & grid
    universeTabs: document.querySelectorAll('.tab-btn'),
    collectionSelect: document.getElementById('collection-select'),
    sortSelect: document.getElementById('sort-select'),
    resultsCount: document.getElementById('results-count'),
    resetFiltersBtn: document.getElementById('reset-filters-btn'),
    seriesGrid: document.getElementById('series-grid'),
    loadMoreWrap: document.getElementById('load-more-wrap'),
    loadMoreBtn: document.getElementById('load-more-btn'),
    emptyState: document.getElementById('empty-state'),
    emptyResetBtn: document.getElementById('empty-reset-btn'),

    // Drawer
    seriesDrawer: document.getElementById('series-drawer'),
    drawerCoverWrap: document.getElementById('drawer-cover-wrap'),
    drawerBadges: document.getElementById('drawer-badges'),
    drawerTitle: document.getElementById('drawer-title'),
    drawerSub: document.getElementById('drawer-sub'),
    drawerReadFirst: document.getElementById('drawer-read-first'),
    drawerFavBtn: document.getElementById('drawer-fav-btn'),
    drawerFavLabel: document.getElementById('drawer-fav-label'),
    drawerCloseBtn: document.getElementById('drawer-close-btn'),
    issueFilterInput: document.getElementById('issue-filter-input'),
    drawerIssues: document.getElementById('drawer-issues'),

    // Reader
    readerOverlay: document.getElementById('reader-overlay'),
    readerWipe: document.getElementById('reader-wipe'),
    readerCloseBtn: document.getElementById('reader-close-btn'),
    readerSeriesName: document.getElementById('reader-series-name'),
    readerIssueTitle: document.getElementById('reader-issue-title'),
    readerPrevBtn: document.getElementById('reader-prev-btn'),
    readerNextBtn: document.getElementById('reader-next-btn'),
    readerCounter: document.getElementById('reader-counter'),
    readerListBtn: document.getElementById('reader-list-btn'),
    readerFullscreenBtn: document.getElementById('reader-fullscreen-btn'),
    readerDownloadBtn: document.getElementById('reader-download-btn'),
    readerLoader: document.getElementById('reader-loader'),
    readerLoaderText: document.getElementById('reader-loader-text'),
    readerLoaderProgress: document.getElementById('reader-loader-progress'),
    readerLoaderProgressFill: document.getElementById('reader-loader-progress-fill'),
    readerIframe: document.getElementById('reader-iframe'),
    archiveReader: document.getElementById('archive-reader'),
    archivePageWrap: document.getElementById('archive-page-wrap'),
    archivePageImg: document.getElementById('archive-page-img'),
    archivePageCounter: document.getElementById('archive-page-counter'),
    archivePrevPage: document.getElementById('archive-prev-page'),
    translateSelect: document.getElementById('reader-translate-select'),
    translateLayer: document.getElementById('translate-layer'),
    translateStatus: document.getElementById('translate-status'),
    archiveNextPage: document.getElementById('archive-next-page'),
    archiveTapPrev: document.getElementById('archive-tap-prev'),
    archiveTapNext: document.getElementById('archive-tap-next'),
    archiveError: document.getElementById('archive-error'),
    archiveErrorText: document.getElementById('archive-error-text'),
    archiveErrorDownload: document.getElementById('archive-error-download'),
    readerSidebar: document.getElementById('reader-sidebar'),
    readerSidebarClose: document.getElementById('reader-sidebar-close'),
    readerSidebarList: document.getElementById('reader-sidebar-list'),
  };

  // =========================================================================
  // HELPERS
  // =========================================================================
  function thumbUrl(fileId, size = 500) {
    // lh3 serves the same Drive thumbnail much faster than drive.google.com.
    return `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=w${size}-rw`;
  }

  // Covers are pre-built and self-hosted (covers/<seriesId>.webp, ~30 KB
  // each) so cards load instantly from the CDN instead of waiting seconds
  // on a Drive thumbnail per card. Archive series (CBR/CBZ) have no Drive
  // thumbnail at all, which is why they used to show the blue fallback.
  function coverUrl(series) {
    return thumbUrl(series.coverId, 480);
  }

  function previewUrl(fileId) {
    return `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`;
  }

  function downloadUrl(fileId) {
    // drive.usercontent serves the file directly (and allows cross-origin
    // fetch, which the archive reader needs); drive.google.com/uc 403s.
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
  }

  // Drive's embedded preview cannot open comic archives, so these are
  // downloaded and extracted in-browser instead (see archive reader below).
  // Browsers can't fetch Drive archives directly (Google 403s CORS-mode
  // requests). Set this to the deployed proxy worker (proxy/worker.js),
  // e.g. 'https://comic-vault-proxy.YOURNAME.workers.dev/?id='.
  const ARCHIVE_PROXY = 'https://comic-vault-proxy.itsawful911.workers.dev/?id=';

  function archiveDownloadUrl(fileId) {
    return ARCHIVE_PROXY ? ARCHIVE_PROXY + encodeURIComponent(fileId) : downloadUrl(fileId);
  }

  function isArchiveIssue(name) {
    return /\.(cbr|cbz|cbt|zip|rar|7z)$/i.test(name || '');
  }

  function getFormat(name) {
    const low = name.toLowerCase();
    if (low.endsWith('.cbz')) return 'CBZ';
    if (low.endsWith('.cbr')) return 'CBR';
    if (low.endsWith('.zip')) return 'ZIP';
    if (low.endsWith('.7z')) return '7Z';
    if (low.endsWith('.pdf')) return 'PDF';
    return 'COMIC';
  }

  function cleanIssueName(name) {
    return name.replace(/(\.(pdf|cbz|cbr|cbt|zip|rar|7z))+$/i, '').trim();
  }

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildFallbackCoverHTML(series) {
    return `
      <div class="cover-fallback u-${escapeHTML(series.universe)}">
        <div class="fallback-top">
          <span>${escapeHTML(series.badge)}</span>
          <span>#${series.count}</span>
        </div>
        <div class="fallback-title">${escapeHTML(series.title)}</div>
        <div class="fallback-foot">${escapeHTML(series.collectionName)}</div>
      </div>
    `;
  }

  function createCoverElement(series, size = 480) {
    const img = document.createElement('img');
    img.className = 'cover-img';
    img.src = coverUrl(series);
    img.alt = `${series.title} comic cover`;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      // No local cover (new series): try the Drive thumbnail once,
      // then fall back to the styled text cover.
      if (!img.dataset.triedThumb && series.coverId) {
        img.dataset.triedThumb = '1';
        img.src = thumbUrl(series.coverId, size);
        return;
      }
      const parent = img.parentElement;
      if (parent) {
        const fb = document.createElement('div');
        fb.style.width = '100%';
        fb.style.height = '100%';
        fb.innerHTML = buildFallbackCoverHTML(series);
        img.replaceWith(fb);
      }
    };
    return img;
  }

  function animateCounter(node, target) {
    const duration = 700;
    const start = performance.now();
    function tick(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      node.textContent = Math.round(eased * target).toLocaleString();
      if (t < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // =========================================================================
  // INITIALIZE CATALOG
  // =========================================================================
  function initHeroSound() {
    const v = document.getElementById('hero-video');
    const btn = document.getElementById('hero-sound-btn');
    const hero = document.getElementById('hero-section');
    if (!v || !btn) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData) { btn.hidden = true; return; }
    let userOn = false, heroVisible = true;
    const apply = () => {
      const readerOpen = !document.getElementById('reader-overlay')?.classList.contains('hidden');
      v.muted = !(userOn && heroVisible && !readerOpen);
      btn.textContent = userOn ? '🔊 Sound: On' : '🔇 Sound: Off';
      if (heroVisible && !readerOpen) v.play().catch(() => {}); else v.pause();
    };
    const unmute = () => { userOn = true; v.volume = 1; apply(); };
    v.muted = false;
    v.play().then(() => { userOn = true; apply(); }).catch(() => {
      v.muted = true; v.play().catch(() => {});
      document.addEventListener('pointerdown', (e) => { if (heroVisible && e.target !== btn) unmute(); }, { once: true });
    });
    btn.addEventListener('click', () => { userOn = !userOn; apply(); });
    if (hero && 'IntersectionObserver' in window) {
      new IntersectionObserver((es) => { heroVisible = es[0].isIntersecting; apply(); }, { threshold: 0.15 }).observe(hero);
    }
    const reader = document.getElementById('reader-overlay');
    if (reader && 'MutationObserver' in window) {
      new MutationObserver(apply).observe(reader, { attributes: true, attributeFilter: ['class'] });
    }
  }

  async function init() {
    initHeroSound();
    // Hero background video: poster only for reduced-motion / data-saver.
    const heroVideo = document.getElementById('hero-video');
    if (heroVideo && (window.matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData)) {
      heroVideo.removeAttribute('autoplay');
      heroVideo.pause();
      heroVideo.removeAttribute('src');
      heroVideo.querySelector('source')?.remove();
      heroVideo.load();
    }
    try {
      const res = await fetch('catalog.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.catalog = data;

      // Flatten series with parent metadata
      const list = [];
      for (const col of data.collections) {
        const opt = document.createElement('option');
        opt.value = col.id;
        opt.textContent = `${col.name} (${col.series.length})`;
        el.collectionSelect.appendChild(opt);

        for (const ser of col.series) {
          list.push({
            ...ser,
            universe: col.universe,
            collectionId: col.id,
            collectionName: col.name,
            badge: col.badge,
            searchBlob: (
              ser.title + ' ' + (ser.ptTitle || '') + ' ' + col.name + ' ' + col.universe + ' ' +
              ser.issues.slice(0, 30).map(i => i.name + ' ' + (i.ptName || '') + ' ' + i.arc).join(' ')
            ).toLowerCase(),
          });
        }
      }
      state.allSeries = list;

      el.vaultStats.textContent = `${data.totalSeries} SERIES · ${data.totalIssues.toLocaleString()} ISSUES`;
      animateCounter(el.metricSeries, data.totalSeries);
      animateCounter(el.metricIssues, data.totalIssues);

      updateFavCount();
      setupSpotlight();
      renderContinueReading();
      applyFilters();
      bindEvents();
    } catch (err) {
      console.error('Failed to load catalog:', err);
      el.seriesGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-badge">ARCHIVE ERROR</div>
          <h3>Could not load comic catalog</h3>
          <p>${escapeHTML(err.message)}</p>
        </div>
      `;
    }
  }

  // =========================================================================
  // HERO SPOTLIGHT (3D FANNED COVERS)
  // =========================================================================
  function setupSpotlight() {
    // Pick up to 5 iconic series with non-CBZ covers across universes
    const hasThumb = s => !/\.(cbz|cbr|zip|rar)$/i.test(
      (s.issues.find(i => i.id === s.coverId)?.name || '')
    );

    const picks = [];
    const universes = ['Marvel', 'X-Men', 'DC'];
    for (const u of universes) {
      const candidates = state.allSeries
        .filter(s => s.universe === u && hasThumb(s) && s.count >= 3)
        .sort((a, b) => b.count - a.count);
      if (candidates[0]) picks.push(candidates[0]);
      if (candidates[2]) picks.push(candidates[2]);
    }
    state.spotlight = picks.slice(0, 5);
    if (state.spotlight.length === 0) {
      state.spotlight = state.allSeries.slice(0, 3);
    }

    renderSpotlight(0);
    startSpotlightTimer();
  }

  function startSpotlightTimer() {
    clearInterval(state.spotlightTimer);
    if (state.spotlight.length <= 1) return;
    state.spotlightTimer = setInterval(() => {
      if (state.readerSeries || state.drawerSeries) return;
      const next = (state.spotlightIndex + 1) % state.spotlight.length;
      renderSpotlight(next);
    }, 6500);
  }

  function renderSpotlight(idx) {
    state.spotlightIndex = idx;
    const total = state.spotlight.length;
    if (!total) return;

    const current = state.spotlight[idx];
    const prev = state.spotlight[(idx - 1 + total) % total];
    const next = state.spotlight[(idx + 1) % total];

    el.heroKicker.textContent = `${current.badge} · ${current.collectionName.toUpperCase()}`;
    el.heroTitle.textContent = current.title.toUpperCase();
    el.heroDesc.textContent = `${current.count} ${current.count === 1 ? 'issue' : 'issues'} ready to read directly in your browser. Jump right into issue #1 or explore every chapter in the archive.`;
    el.heroBackdrop.style.backgroundImage = `url("${coverUrl(current)}")`;

    // Render 3 fanned covers
    el.coverFan.innerHTML = '';
    const triplets = [
      { series: prev, cls: 'pos-left', targetIdx: (idx - 1 + total) % total },
      { series: next, cls: 'pos-right', targetIdx: (idx + 1) % total },
      { series: current, cls: 'pos-center', targetIdx: idx },
    ];

    for (const item of triplets) {
      const card = document.createElement('div');
      card.className = `fan-card ${item.cls}`;
      card.title = item.series.title;
      card.appendChild(createCoverElement(item.series, 520));
      card.addEventListener('click', () => {
        if (item.cls === 'pos-center') {
          openSeriesDrawer(item.series);
        } else {
          renderSpotlight(item.targetIdx);
          startSpotlightTimer();
        }
      });
      el.coverFan.appendChild(card);
    }

    // Dots
    el.heroDots.innerHTML = '';
    state.spotlight.forEach((s, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `hero-dot ${i === idx ? 'active' : ''}`;
      dot.setAttribute('aria-label', `Spotlight: ${s.title}`);
      dot.addEventListener('click', () => {
        renderSpotlight(i);
        startSpotlightTimer();
      });
      el.heroDots.appendChild(dot);
    });
  }

  // =========================================================================
  // CONTINUE READING SHELF
  // =========================================================================
  function renderContinueReading() {
    if (!state.history.length) {
      el.continueSection.classList.add('hidden');
      return;
    }
    el.continueSection.classList.remove('hidden');
    el.continueRow.innerHTML = '';

    for (const item of state.history.slice(0, 10)) {
      const series = state.allSeries.find(s => s.id === item.seriesId);
      if (!series) continue;

      const card = document.createElement('div');
      card.className = 'continue-card';
      card.innerHTML = `
        <div class="continue-thumb"></div>
        <div class="continue-info">
          <div class="continue-series">${escapeHTML(series.title)}</div>
          <div class="continue-issue">${escapeHTML(cleanIssueName(item.issueName))}</div>
          <div class="continue-cta">ISSUE ${item.issueIndex + 1} OF ${series.count} · RESUME →</div>
        </div>
      `;
      card.querySelector('.continue-thumb').appendChild(createCoverElement(series, 220));
      card.addEventListener('click', () => openReader(series, item.issueIndex));
      el.continueRow.appendChild(card);
    }
  }

  function recordReading(series, issueIndex) {
    const issue = series.issues[issueIndex];
    if (!issue) return;

    state.readIssues.add(issue.id);
    saveJSON(STORAGE_READ, [...state.readIssues]);

    state.history = state.history.filter(h => h.seriesId !== series.id);
    state.history.unshift({
      seriesId: series.id,
      issueIndex,
      issueId: issue.id,
      issueName: issue.name,
      seriesTitle: series.title,
      coverId: series.coverId,
      universe: series.universe,
      ts: Date.now(),
    });
    state.history = state.history.slice(0, 16);
    saveJSON(STORAGE_HISTORY, state.history);
    renderContinueReading();
  }

  // =========================================================================
  // FILTERING & RENDERING SERIES GRID
  // =========================================================================
  function applyFilters() {
    const q = state.searchQuery.trim().toLowerCase();

    let list = state.allSeries.filter(s => {
      if (state.favoritesOnly && !state.favorites.has(s.id)) return false;
      if (state.universeFilter !== 'all' && s.universe !== state.universeFilter) return false;
      if (state.collectionFilter !== 'all' && s.collectionId !== state.collectionFilter) return false;
      if (q && !s.searchBlob.includes(q)) return false;
      return true;
    });

    if (state.sortBy === 'issues-desc') {
      list.sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
    } else if (state.sortBy === 'issues-asc') {
      list.sort((a, b) => a.count - b.count || a.title.localeCompare(b.title));
    } else {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }

    state.filteredSeries = list;
    state.visibleCount = PAGE_SIZE;

    const totalIssuesInView = list.reduce((sum, s) => sum + s.count, 0);
    const prefix = state.favoritesOnly ? 'SAVED · ' : '';
    el.resultsCount.textContent = `${prefix}${list.length} SERIES · ${totalIssuesInView.toLocaleString()} ISSUES`;

    const hasActiveFilter = (
      state.favoritesOnly ||
      state.universeFilter !== 'all' ||
      state.collectionFilter !== 'all' ||
      q.length > 0
    );
    el.resetFiltersBtn.classList.toggle('hidden', !hasActiveFilter);

    renderGrid(true);
  }

  function renderGrid(replace = true) {
    if (replace) {
      el.seriesGrid.innerHTML = '';
    }

    const total = state.filteredSeries.length;
    if (total === 0) {
      el.emptyState.classList.remove('hidden');
      el.loadMoreWrap.classList.add('hidden');
      return;
    }
    el.emptyState.classList.add('hidden');

    const startIdx = replace ? 0 : el.seriesGrid.children.length;
    const endIdx = Math.min(total, state.visibleCount);
    const frag = document.createDocumentFragment();

    for (let i = startIdx; i < endIdx; i++) {
      const series = state.filteredSeries[i];
      const card = createComicCard(series, (i - startIdx) % 18);
      frag.appendChild(card);
    }

    el.seriesGrid.appendChild(frag);
    el.loadMoreWrap.classList.toggle('hidden', endIdx >= total);
    if (endIdx < total) {
      el.loadMoreBtn.textContent = `Load More (${total - endIdx} remaining)`;
    }
  }

  function createComicCard(series, staggerIndex) {
    const card = document.createElement('article');
    card.className = 'comic-card';
    card.style.animationDelay = `${Math.min(staggerIndex * 28, 360)}ms`;

    const shell = document.createElement('div');
    shell.className = 'cover-shell';

    shell.appendChild(createCoverElement(series, 440));

    const sheen = document.createElement('div');
    sheen.className = 'cover-sheen';
    shell.appendChild(sheen);

    const badge = document.createElement('span');
    badge.className = `cover-badge badge-${series.universe}`;
    badge.textContent = series.badge;
    shell.appendChild(badge);

    const count = document.createElement('span');
    count.className = 'cover-count';
    count.textContent = `${series.count} ${series.count === 1 ? 'ISSUE' : 'ISSUES'}`;
    shell.appendChild(count);

    const isFav = state.favorites.has(series.id);
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = `cover-fav-dot ${isFav ? 'saved' : ''}`;
    favBtn.setAttribute('aria-label', isFav ? 'Remove from saved' : 'Save series');
    favBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.2">
        <path d="M12 20.5l-1.3-1.2C5.6 14.7 2.5 11.9 2.5 8.4 2.5 5.6 4.7 3.5 7.4 3.5c1.6 0 3.1.7 4.1 1.9 1-1.2 2.5-1.9 4.1-1.9 2.7 0 4.9 2.1 4.9 4.9 0 3.5-3.1 6.3-8.2 10.9L12 20.5z"></path>
      </svg>
    `;
    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(series.id);
      const nowSaved = state.favorites.has(series.id);
      favBtn.classList.toggle('saved', nowSaved);
      favBtn.querySelector('svg').setAttribute('fill', nowSaved ? 'currentColor' : 'none');
      if (state.favoritesOnly && !nowSaved) applyFilters();
    });
    shell.appendChild(favBtn);

    // 3D cover tilt + glossy sheen on pointer move
    shell.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const rect = shell.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      const rotY = (x - 0.5) * 14;
      const rotX = (0.5 - y) * 14;
      shell.style.transform = `rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-5px)`;
      sheen.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      sheen.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    });

    shell.addEventListener('pointerleave', () => {
      shell.style.transform = '';
    });

    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.innerHTML = `
      <h3 class="card-title">${escapeHTML(series.title)}</h3>
      <div class="card-sub">${escapeHTML(series.collectionName)}</div>
    `;

    card.appendChild(shell);
    card.appendChild(meta);
    card.addEventListener('click', () => openSeriesDrawer(series));

    return card;
  }

  function toggleFavorite(seriesId) {
    if (state.favorites.has(seriesId)) {
      state.favorites.delete(seriesId);
    } else {
      state.favorites.add(seriesId);
    }
    saveJSON(STORAGE_FAVS, [...state.favorites]);
    updateFavCount();
  }

  function updateFavCount() {
    el.favCount.textContent = state.favorites.size;
  }

  // =========================================================================
  // SERIES DETAIL DRAWER
  // =========================================================================
  function openSeriesDrawer(series) {
    state.drawerSeries = series;
    document.body.classList.add('no-scroll');
    el.seriesDrawer.classList.remove('hidden');

    el.drawerCoverWrap.innerHTML = '';
    el.drawerCoverWrap.appendChild(createCoverElement(series, 320));

    el.drawerBadges.innerHTML = `
      <span class="drawer-badge badge-${escapeHTML(series.universe)}">${escapeHTML(series.badge)}</span>
      <span class="drawer-badge">${escapeHTML(series.collectionName)}</span>
    `;
    el.drawerTitle.textContent = series.title;
    el.drawerSub.textContent = `${series.count} ${series.count === 1 ? 'ISSUE' : 'ISSUES'} AVAILABLE TO READ IN-SITE`;

    const lastHist = state.history.find(h => h.seriesId === series.id);
    if (lastHist) {
      el.drawerReadFirst.querySelector('span').textContent = `Resume Issue #${lastHist.issueIndex + 1}`;
      el.drawerReadFirst.dataset.startIndex = String(lastHist.issueIndex);
    } else {
      el.drawerReadFirst.querySelector('span').textContent = 'Start Reading #1';
      el.drawerReadFirst.dataset.startIndex = '0';
    }

    syncDrawerFavButton();
    el.issueFilterInput.value = '';
    renderDrawerIssues(series, '');
  }

  function syncDrawerFavButton() {
    if (!state.drawerSeries) return;
    const saved = state.favorites.has(state.drawerSeries.id);
    el.drawerFavBtn.classList.toggle('saved', saved);
    el.drawerFavLabel.textContent = saved ? 'Saved' : 'Save Series';
    el.drawerFavBtn.querySelector('svg').setAttribute('fill', saved ? 'currentColor' : 'none');
  }

  function renderDrawerIssues(series, filterText) {
    const q = filterText.trim().toLowerCase();
    el.drawerIssues.innerHTML = '';

    const indexed = series.issues.map((iss, idx) => ({ ...iss, idx })).filter(iss => {
      if (!q) return true;
      return iss.name.toLowerCase().includes(q) || iss.arc.toLowerCase().includes(q);
    });

    if (!indexed.length) {
      el.drawerIssues.innerHTML = `<p style="color:var(--text-muted);padding:1.5rem 0;">No issues match "${escapeHTML(filterText)}".</p>`;
      return;
    }

    let currentArc = null;
    const frag = document.createDocumentFragment();

    for (const iss of indexed) {
      if (iss.arc && iss.arc !== currentArc) {
        currentArc = iss.arc;
        const h = document.createElement('div');
        h.className = 'arc-heading';
        h.textContent = currentArc;
        frag.appendChild(h);
      }

      const isRead = state.readIssues.has(iss.id);
      const row = document.createElement('div');
      row.className = `issue-row ${isRead ? 'is-read' : ''}`;
      row.innerHTML = `
        <div class="issue-left">
          <span class="issue-num">#${String(iss.idx + 1).padStart(2, '0')}</span>
          <span class="issue-name" title="${escapeHTML(iss.name)}">${escapeHTML(cleanIssueName(iss.name))}</span>
        </div>
        <div class="issue-right">
          ${isRead ? '<span class="read-pill">READ</span>' : ''}
          <span class="fmt-pill">${getFormat(iss.name)}</span>
        </div>
      `;
      row.addEventListener('click', () => openReader(series, iss.idx));
      frag.appendChild(row);
    }

    el.drawerIssues.appendChild(frag);
  }

  function closeSeriesDrawer() {
    state.drawerSeries = null;
    el.seriesDrawer.classList.add('hidden');
    if (!state.readerSeries) {
      document.body.classList.remove('no-scroll');
    }
  }

  // =========================================================================
  // FULLSCREEN IN-SITE COMIC READER
  // =========================================================================
  function triggerComicWipe() {
    el.readerWipe.classList.remove('animate');
    void el.readerWipe.offsetWidth;
    el.readerWipe.classList.add('animate');
  }

  function openReader(series, issueIndex = 0) {
    state.readerSeries = series;
    state.readerIssueIndex = Math.max(0, Math.min(issueIndex, series.issues.length - 1));

    document.body.classList.add('no-scroll');
    el.readerOverlay.classList.remove('hidden');
    el.readerSidebar.classList.add('hidden');

    loadCurrentReaderIssue(true);
  }

  // =========================================================================
  // ARCHIVE READER (CBR/CBZ/ZIP/7z): Drive preview can't open these, so the
  // file is fetched and extracted in-browser, pages shown as images.
  // =========================================================================
  const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;
  let archiveLibPromise = null;

  function loadArchiveLib() {
    if (!archiveLibPromise) {
      archiveLibPromise = import('./vendor/libarchive/libarchive.js').then((mod) => {
        mod.Archive.init({
          workerUrl: new URL('vendor/libarchive/worker-bundle.js', window.location.href).href,
        });
        return mod.Archive;
      });
    }
    return archiveLibPromise;
  }

  function setLoader(text, fraction) {
    if (el.readerLoaderText) el.readerLoaderText.textContent = text;
    if (typeof fraction === 'number' && el.readerLoaderProgress) {
      el.readerLoaderProgress.classList.remove('hidden');
      el.readerLoaderProgressFill.style.width = `${Math.max(0, Math.min(100, fraction * 100))}%`;
    } else if (el.readerLoaderProgress) {
      el.readerLoaderProgress.classList.add('hidden');
    }
  }

  function cleanupArchivePages() {
    state.archivePages.forEach((p) => { if (p.url) URL.revokeObjectURL(p.url); });
    state.archivePages = [];
    state.archivePageIndex = 0;
    if (el.archivePageImg) el.archivePageImg.removeAttribute('src');
  }

  function stopArchiveLoad() {
    state.archiveLoadToken++;
    if (state.archiveAbort) {
      try { state.archiveAbort.abort(); } catch { /* ignore */ }
      state.archiveAbort = null;
    }
  }

  function naturalCompare(a, b) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }

  // Flatten extractFiles() nested object into [{ path, file }]
  function flattenExtracted(obj, prefix = '', out = []) {
    for (const [key, val] of Object.entries(obj || {})) {
      if (val instanceof Blob) out.push({ path: prefix + key, file: val });
      else if (val && typeof val === 'object') flattenExtracted(val, `${prefix}${key}/`, out);
    }
    return out;
  }

  // =========================================================================
  // INDEXEDDB BLOB CACHE (avoids re-downloading from Google Drive & hitting quota)
  // =========================================================================
  const CACHE_DB = 'comic_vault_blob_cache_v1';
  const CACHE_STORE = 'issues';
  const CACHE_MAX_ITEMS = 6;

  function openBlobCacheDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
      const req = indexedDB.open(CACHE_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) {
          db.createObjectStore(CACHE_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getCachedBlob(id) {
    try {
      const db = await openBlobCacheDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(CACHE_STORE, 'readonly');
        const req = tx.objectStore(CACHE_STORE).get(id);
        req.onsuccess = () => resolve(req.result ? req.result.blob : null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function putCachedBlob(id, blob) {
    try {
      // Skip caching giant files (>85 MB) to keep mobile Safari storage happy
      if (!blob || blob.size > 85 * 1048576) return;
      const db = await openBlobCacheDB();
      await new Promise((resolve) => {
        const tx = db.transaction(CACHE_STORE, 'readwrite');
        const store = tx.objectStore(CACHE_STORE);
        store.put({ id, blob, ts: Date.now() });
        const allReq = store.getAll();
        allReq.onsuccess = () => {
          const items = (allReq.result || []).sort((a, b) => b.ts - a.ts);
          for (let i = CACHE_MAX_ITEMS; i < items.length; i++) {
            store.delete(items[i].id);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch { /* ignore storage quota errors */ }
  }

  // =========================================================================
  // PURE-JS ZIP/CBZ EXTRACTOR (low memory, instant on iPhone/Android/Desktop)
  // =========================================================================
  async function extractZipFast(blob, token) {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);

    // Find End of Central Directory (EOCD) signature 0x06054b50
    let eocd = -1;
    const minOff = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return null;

    const cdOffset = view.getUint32(eocd + 16, true);
    const totalEntries = view.getUint16(eocd + 10, true);
    if (cdOffset === 0xffffffff || totalEntries === 0xffff) return null; // ZIP64 -> fallback to libarchive

    const decoder = new TextDecoder('utf-8', { fatal: false });
    const entries = [];
    let pos = cdOffset;
    for (let i = 0; i < totalEntries && pos + 46 <= bytes.length; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOff = view.getUint32(pos + 42, true);
      const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\.[^/]/.test(name)) continue;
      if (method !== 0 && method !== 8) return null; // unsupported compression -> fallback to libarchive
      entries.push({ path: name.replace(/^(\.\/)+/, ''), method, compSize, localOff });
    }

    const imageEntries = entries
      .filter((e) => IMAGE_EXT.test(e.path))
      .sort((a, b) => naturalCompare(a.path, b.path));
    if (!imageEntries.length) return null;

    const pages = [];
    for (let i = 0; i < imageEntries.length; i++) {
      if (token !== state.archiveLoadToken) return [];
      const e = imageEntries[i];
      if (e.localOff + 30 > bytes.length || view.getUint32(e.localOff, true) !== 0x04034b50) return null;
      const lNameLen = view.getUint16(e.localOff + 26, true);
      const lExtraLen = view.getUint16(e.localOff + 28, true);
      const dataStart = e.localOff + 30 + lNameLen + lExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + e.compSize);

      let outBlob;
      if (e.method === 0) {
        outBlob = new Blob([slice]);
      } else if (typeof DecompressionStream !== 'undefined') {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([slice]).stream().pipeThrough(ds);
        outBlob = await new Response(stream).blob();
      } else {
        return null; // browser without DecompressionStream -> fallback to libarchive
      }
      pages.push({ path: e.path, file: outBlob });
      if (i % 4 === 0) setLoader(`EXTRACTING PAGES... ${i + 1} / ${imageEntries.length}`, (i + 1) / imageEntries.length);
    }
    return pages;
  }

  async function detectFileKind(blob) {
    const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
    if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return 'zip';
    if (head.length >= 4 && head[0] === 0x52 && head[1] === 0x61 && head[2] === 0x72 && head[3] === 0x21) return 'rar';
    if (head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'pdf';
    if (head.length >= 2 && head[0] === 0x37 && head[1] === 0x7a) return '7z';
    const text = new TextDecoder('utf-8', { fatal: false }).decode(head).trim().toLowerCase();
    if (text.startsWith('<!doctype') || text.startsWith('<html') || text.includes('<head>')) return 'html';
    return 'unknown';
  }

  async function extractArchivePages(file, token, depth = 0) {
    const kind = await detectFileKind(file);
    if (kind === 'html') {
      throw new Error('Google Drive download limit reached for this issue today. Tap "Download issue" then "Read downloaded file here" to read it right now.');
    }
    if (kind === 'pdf') {
      return [{ path: file.name || 'issue.pdf', file, isPdf: true }];
    }

    // Fast pure-JS ZIP/CBZ path (works reliably on iPhone/Android/Desktop without WASM OOM)
    if (kind === 'zip') {
      try {
        const fastPages = await extractZipFast(file, token);
        if (fastPages && fastPages.length) return fastPages;
      } catch (e) {
        console.warn('Fast ZIP extraction fallback to libarchive:', e);
      }
    }

    // Fallback to libarchive.js WASM (handles RAR4, RAR5, 7z, and complex ZIPs)
    const Archive = await loadArchiveLib();
    if (token !== state.archiveLoadToken) return [];
    const archive = await Archive.open(file);
    let extractedCount = 0;
    const obj = await archive.extractFiles(() => {
      extractedCount++;
      if (token === state.archiveLoadToken) {
        setLoader(`EXTRACTING PAGES... ${extractedCount}`);
      }
    });
    const entries = flattenExtracted(obj)
      .map((e) => ({ ...e, path: e.path.replace(/^(\.\/)+/, '') }))
      .filter((e) => !/(^|\/)__MACOSX\//.test(e.path) && !/(^|\/)\.[^/]/.test(e.path));

    const images = entries
      .filter((e) => IMAGE_EXT.test(e.path))
      .sort((a, b) => naturalCompare(a.path, b.path));
    if (images.length) return images;

    // Some issues are an archive inside an archive (.cbr.zip, .cbr.7z)
    if (depth < 2) {
      const inner = entries.find((e) => isArchiveIssue(e.path));
      if (inner) return extractArchivePages(inner.file, token, depth + 1);
      const pdf = entries.find((e) => /\.pdf$/i.test(e.path));
      if (pdf) return [{ path: pdf.path, file: pdf.file, isPdf: true }];
    }
    return [];
  }

  async function renderExtractedBlob(blob, fileName, token) {
    setLoader('EXTRACTING PAGES...');
    const file = blob instanceof File ? blob : new File([blob], fileName || 'issue.cbr');
    const pages = await extractArchivePages(file, token);
    if (token !== state.archiveLoadToken) return;
    if (!pages.length) throw new Error('No readable pages found in this archive.');

    // A PDF (or PDF wrapped in a zip): hand it to the normal iframe reader.
    if (pages.length === 1 && pages[0].isPdf) {
      state.archiveActive = false;
      el.archiveReader.classList.add('hidden');
      el.readerIframe.classList.remove('hidden');
      el.readerIframe.src = URL.createObjectURL(pages[0].file);
      el.readerLoader.classList.add('fade-out');
      return;
    }

    state.archivePages = pages.map((p) => ({ name: p.path, file: p.file, url: null }));
    showArchivePage(0);
    el.readerLoader.classList.add('fade-out');
  }

  async function downloadArchiveSingleStream(fileId, signal, token) {
    // Single HTTP GET (no Range chunk loop!) — cuts Drive quota hits by 10x–30x
    // while still showing live MB progress via ReadableStream.
    const r = await fetch(archiveDownloadUrl(fileId), {
      signal,
      referrerPolicy: 'no-referrer',
    });
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) {
      throw new Error('Google Drive download limit reached for this issue today. Tap "Download issue" then "Read downloaded file here" to read it right now.');
    }
    if (!r.ok) throw new Error(`Download failed (HTTP ${r.status})`);

    const total = Number(r.headers.get('content-length') || 0);
    if (!r.body || typeof r.body.getReader !== 'function') {
      const whole = await r.blob();
      return whole;
    }

    const reader = r.body.getReader();
    const chunks = [];
    let received = 0;
    let lastUpdate = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (token !== state.archiveLoadToken) {
        try { reader.cancel(); } catch { /* ignore */ }
        return null;
      }
      chunks.push(value);
      received += value.byteLength;
      const now = performance.now();
      if (now - lastUpdate > 120) {
        lastUpdate = now;
        const mb = (received / 1048576).toFixed(1);
        if (total > 0) {
          setLoader(`DOWNLOADING ISSUE... ${mb} / ${(total / 1048576).toFixed(1)} MB`, received / total);
        } else {
          setLoader(`DOWNLOADING ISSUE... ${mb} MB`);
        }
      }
    }
    return new Blob(chunks);
  }

  async function loadArchiveIssue(issue, token) {
    state.archiveActive = true;
    el.readerIframe.classList.add('hidden');
    el.readerIframe.src = 'about:blank';
    el.archiveReader.classList.remove('hidden');
    el.archiveError.classList.add('hidden');
    cleanupArchivePages();
    setLoader('CHECKING CACHE...', 0);

    try {
      let blob = await getCachedBlob(issue.id);
      if (token !== state.archiveLoadToken) return;

      if (!blob) {
        setLoader('DOWNLOADING ISSUE...', 0);
        const controller = new AbortController();
        state.archiveAbort = controller;
        blob = await downloadArchiveSingleStream(issue.id, controller.signal, token);
        if (!blob || token !== state.archiveLoadToken) return;

        // Only cache valid comic archives (never cache HTML error pages)
        const kind = await detectFileKind(blob);
        if (kind === 'zip' || kind === 'rar' || kind === '7z' || kind === 'pdf') {
          putCachedBlob(issue.id, blob);
        }
      }

      await renderExtractedBlob(blob, issue.name, token);
    } catch (err) {
      if (token !== state.archiveLoadToken || (err && err.name === 'AbortError')) return;
      console.error('Archive reader failed:', err);
      el.readerLoader.classList.add('fade-out');
      el.archiveErrorText.textContent =
        (err && err.message)
          ? err.message
          : 'Could not open this archive on the site. Download the issue and open it here.';
      el.archiveErrorDownload.href = downloadUrl(issue.id);
      el.archiveError.classList.remove('hidden');
    } finally {
      if (token === state.archiveLoadToken) state.archiveAbort = null;
    }
  }

  function archivePageUrl(index) {
    const page = state.archivePages[index];
    if (!page || !page.file) return null;
    if (!page.url) {
      const type = /\.png$/i.test(page.name) ? 'image/png'
        : /\.webp$/i.test(page.name) ? 'image/webp'
        : /\.gif$/i.test(page.name) ? 'image/gif'
        : /\.avif$/i.test(page.name) ? 'image/avif'
        : 'image/jpeg';
      page.url = URL.createObjectURL(new Blob([page.file], { type }));
    }
    return page.url;
  }

  function showArchivePage(index) {
    if (!state.archivePages.length) return;
    state.archivePageIndex = Math.max(0, Math.min(index, state.archivePages.length - 1));
    const i = state.archivePageIndex;
    clearTranslateLayer();
    const pageObj = state.archivePages[i];
    if (pageObj && !pageObj.file && pageObj.pdfPage) {
      renderPdfPage(pageObj).then(() => {
        if (state.archivePageIndex === i) {
          el.archivePageImg.src = archivePageUrl(i);
          if (state.translateLang) translateCurrentPage();
        }
      }).catch((e) => console.error('PDF page render failed:', e));
    } else {
      el.archivePageImg.src = archivePageUrl(i);
      if (state.translateLang) {
        if (el.archivePageImg.complete && el.archivePageImg.naturalWidth) translateCurrentPage();
        else el.archivePageImg.onload = () => translateCurrentPage();
      }
    }
    el.archivePageImg.alt = `Page ${i + 1} of ${state.archivePages.length}`;
    el.archivePageCounter.textContent = `Page ${i + 1} / ${state.archivePages.length}`;
    el.archivePrevPage.disabled = i <= 0;
    el.archiveNextPage.disabled = i >= state.archivePages.length - 1;
    el.archivePageWrap.scrollTop = 0;
    // Preload next page so flipping feels instant
    if (i + 1 < state.archivePages.length && state.archivePages[i + 1].file) {
      const pre = new Image();
      pre.src = archivePageUrl(i + 1);
    }
    // Free decoded pages far from the current one (keeps iPhone memory sane)
    state.archivePages.forEach((p, j) => {
      if (p.url && Math.abs(j - i) > 2) {
        URL.revokeObjectURL(p.url);
        p.url = null;
      }
    });
  }

  function loadCurrentReaderIssue(withWipe = true) {
    const series = state.readerSeries;
    const idx = state.readerIssueIndex;
    const issue = series.issues[idx];
    if (!issue) return;

    if (withWipe) triggerComicWipe();

    el.readerSeriesName.textContent = `${series.badge} · ${series.title}${issue.arc ? ' — ' + issue.arc : ''}`;
    el.readerIssueTitle.textContent = cleanIssueName(issue.name);
    el.readerCounter.textContent = `${idx + 1} / ${series.issues.length}`;
    el.readerPrevBtn.disabled = idx <= 0;
    el.readerNextBtn.disabled = idx >= series.issues.length - 1;
    el.readerDownloadBtn.href = downloadUrl(issue.id);

    // Show flipping-page loader until the issue is ready
    el.readerLoader.classList.remove('fade-out');
    stopArchiveLoad();
    const token = state.archiveLoadToken;
    if (isArchiveIssue(issue.name)) {
      loadArchiveIssue(issue, token);
    } else {
      state.archiveActive = false;
      cleanupArchivePages();
      el.archiveReader.classList.add('hidden');
      el.readerIframe.classList.remove('hidden');
      setLoader('LOADING PAGES...');
      el.readerIframe.src = previewUrl(issue.id);
      if (state.translateLang) ensurePageImageMode().then((ok) => { if (ok) translateCurrentPage(); });
    }

    recordReading(series, idx);
    renderReaderSidebar();

    if (state.drawerSeries && state.drawerSeries.id === series.id) {
      renderDrawerIssues(series, el.issueFilterInput.value);
    }
  }

  function renderReaderSidebar() {
    const series = state.readerSeries;
    if (!series) return;
    el.readerSidebarList.innerHTML = '';
    const frag = document.createDocumentFragment();

    series.issues.forEach((iss, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sidebar-issue-btn ${i === state.readerIssueIndex ? 'current' : ''}`;
      btn.innerHTML = `
        <span style="font-family:var(--font-mono);opacity:0.65;">#${String(i + 1).padStart(2, '0')}</span>
        <span>${escapeHTML(cleanIssueName(iss.name))}</span>
      `;
      btn.addEventListener('click', () => {
        state.readerIssueIndex = i;
        loadCurrentReaderIssue(true);
        el.readerSidebar.classList.add('hidden');
      });
      frag.appendChild(btn);
    });

    el.readerSidebarList.appendChild(frag);
  }

  function closeReader() {
    state.readerSeries = null;
    stopArchiveLoad();
    state.archiveActive = false;
    cleanupArchivePages();
    el.archiveReader.classList.add('hidden');
    el.readerIframe.classList.remove('hidden');
    el.readerOverlay.classList.add('hidden');
    el.readerIframe.src = 'about:blank';
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (!state.drawerSeries) {
      document.body.classList.remove('no-scroll');
    }
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      el.readerOverlay.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  // =========================================================================
  // PAGE TRANSLATION: OCR (Tesseract.js, Portuguese) + free translate API,
  // drawn as white speech-bubble overlays on the page image. PDF issues are
  // rendered to page images with PDF.js first (Drive preview is cross-origin
  // and cannot be OCR'd). Results cached per issue+page+language on device.
  // =========================================================================
  let tesseractPromise = null;
  let pdfJsPromise = null;
  let translateToken = 0;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  function loadTesseract() {
    if (!tesseractPromise) {
      tesseractPromise = loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js')
        .then(() => window.Tesseract);
    }
    return tesseractPromise;
  }

  function loadPdfJs() {
    if (!pdfJsPromise) {
      pdfJsPromise = loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js')
        .then(() => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          return window.pdfjsLib;
        });
    }
    return pdfJsPromise;
  }

  function setTranslateStatus(text) {
    if (!el.translateStatus) return;
    if (!text) { el.translateStatus.classList.add('hidden'); return; }
    el.translateStatus.textContent = text;
    el.translateStatus.classList.remove('hidden');
  }

  function clearTranslateLayer() {
    if (el.translateLayer) el.translateLayer.innerHTML = '';
  }

  const localTranslators = new Map();
  async function tryLocalBrowserTranslate(text, target) {
    if (typeof self === 'undefined' || !('Translator' in self)) return null;
    try {
      let tr = localTranslators.get(target);
      if (!tr) {
        const avail = await self.Translator.availability({ sourceLanguage: 'pt', targetLanguage: target });
        if (avail === 'unavailable') return null;
        tr = await self.Translator.create({ sourceLanguage: 'pt', targetLanguage: target });
        localTranslators.set(target, tr);
      }
      const out = await tr.translate(text);
      return out || null;
    } catch {
      return null;
    }
  }

  async function translateText(text, target) {
    const bad = (t) => !t || /YOU USED ALL AVAILABLE|MYMEMORY|TRANSLATED\.NET\/DOC/i.test(t);
    // 1. On-device Browser Translator API (100% local, zero network limits)
    const localOut = await tryLocalBrowserTranslate(text, target);
    if (!bad(localOut)) return localOut;
    // 2. Client-side Google Translate endpoints (runs from each visitor's own IP)
    for (const client of ['gtx', 'dict-chrome-ex']) {
      try {
        const url = 'https://translate.googleapis.com/translate_a/single?client=' + client
          + '&sl=pt&tl=' + encodeURIComponent(target) + '&dt=t&q=' + encodeURIComponent(text);
        const r = await fetch(url);
        if (r.ok) {
          const j = await r.json();
          const out = (j[0] || []).map((seg) => seg[0]).join('');
          if (!bad(out)) return out;
        }
      } catch { /* try next */ }
    }
    // 3. Lingva public mirror fallback
    try {
      const rL = await fetch('https://lingva.ml/api/v1/pt/' + encodeURIComponent(target) + '/' + encodeURIComponent(text));
      if (rL.ok) {
        const jL = await rL.json();
        if (!bad(jL.translation)) return jL.translation;
      }
    } catch { /* try next */ }
    // 4. MyMemory fallback
    try {
      const r2 = await fetch('https://api.mymemory.translated.net/get?q='
        + encodeURIComponent(text) + '&langpair=pt|' + encodeURIComponent(target));
      const j2 = await r2.json();
      const out2 = j2.responseData && j2.responseData.translatedText;
      if (!bad(out2)) return out2;
    } catch { /* fall through */ }
    throw new Error('translate quota');
  }


  function currentIssue() {
    return state.readerSeries ? state.readerSeries.issues[state.readerIssueIndex] : null;
  }

  // Make sure pages are images we can OCR. Archive issues already are;
  // PDF issues get downloaded via the proxy (cached in IndexedDB) and rendered with PDF.js.
  async function ensurePageImageMode() {
    if (state.archiveActive && state.archivePages.length) return true;
    const issue = currentIssue();
    if (!issue || isArchiveIssue(issue.name)) return false;
    const token = ++state.archiveLoadToken;
    state.archiveActive = true;
    el.readerIframe.classList.add('hidden');
    el.readerIframe.src = 'about:blank';
    el.archiveReader.classList.remove('hidden');
    el.archiveError.classList.add('hidden');
    el.readerLoader.classList.remove('fade-out');
    setLoader('PREPARING ENGLISH READER...', 0);
    try {
      const [pdfjs, cachedBlob] = await Promise.all([
        loadPdfJs(),
        getCachedBlob(issue.id),
      ]);
      if (token !== state.archiveLoadToken) return false;

      let blob = cachedBlob;
      if (!blob) {
        const controller = new AbortController();
        state.archiveAbort = controller;
        blob = await downloadArchiveSingleStream(issue.id, controller.signal, token);
        if (!blob || token !== state.archiveLoadToken) return false;
        const kind = await detectFileKind(blob);
        if (kind === 'html') {
          throw new Error('Drive proxy limit reached for PDF OCR; showing standard viewer');
        }
        if (kind === 'pdf') putCachedBlob(issue.id, blob);
      }

      const data = new Uint8Array(await blob.arrayBuffer());
      if (token !== state.archiveLoadToken) return false;
      setLoader('RENDERING PAGES...');
      state.pdfDoc = await pdfjs.getDocument({ data }).promise;
      if (token !== state.archiveLoadToken) return false;
      cleanupArchivePages();
      state.archivePages = Array.from({ length: state.pdfDoc.numPages }, (_, i) => ({
        name: `page-${i + 1}.jpg`, file: null, url: null, pdfPage: i + 1,
      }));
      el.readerLoader.classList.add('fade-out');
      showArchivePage(0);
      return true;
    } catch (err) {
      console.warn('PDF English page mode fallback to Drive preview:', err);
      if (token !== state.archiveLoadToken) return false;
      // Gracefully fall back to standard Drive iframe so the comic is still readable!
      state.archiveActive = false;
      cleanupArchivePages();
      el.archiveReader.classList.add('hidden');
      el.readerIframe.classList.remove('hidden');
      el.readerIframe.src = previewUrl(issue.id);
      setTranslateStatus('Showing original viewer (auto-translation unavailable for this file)');
      setTimeout(() => setTranslateStatus(''), 4500);
      return false;
    } finally {
      if (token === state.archiveLoadToken) state.archiveAbort = null;
    }
  }

  async function renderPdfPage(page) {
    const pdfPage = await state.pdfDoc.getPage(page.pdfPage);
    const viewport = pdfPage.getViewport({ scale: 1.6 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width; canvas.height = viewport.height;
    await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    page.file = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    return page.file;
  }

  function renderTranslateBubbles(blocks) {
    clearTranslateLayer();
    const img = el.archivePageImg;
    if (!img.naturalWidth) return;
    const scaleX = img.clientWidth / img.naturalWidth;
    const scaleY = img.clientHeight / img.naturalHeight;
    const placed = [];
    [...blocks].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0).forEach((b) => {
      const txt = (b.translated || '').trim();
      if (!txt) return;
      const div = document.createElement('div');
      div.className = 'translate-bubble';
      const padX = 5, padY = 3;
      const rawW = (b.x1 - b.x0) * scaleX;
      const rawH = (b.y1 - b.y0) * scaleY;
      let w = Math.max(46, Math.min(rawW * 1.1 + padX * 2, img.clientWidth * 0.62));
      let left = img.offsetLeft + b.x0 * scaleX - (w - rawW) / 2;
      left = Math.max(img.offsetLeft + 3, Math.min(left, img.offsetLeft + img.clientWidth - w - 3));
      let top = Math.max(img.offsetTop + 2, img.offsetTop + b.y0 * scaleY - padY);
      const targetH = Math.max(18, rawH * 1.15 + padY * 2);

      // Pick font size based on bubble area & text length so text fits cleanly
      const lines = Math.max(1, b.lines || 1);
      let fs = Math.max(8.5, Math.min(13.5, (rawH / lines) * 0.62));
      if (txt.length > 60) fs = Math.min(fs, 11);
      if (txt.length > 120) fs = Math.min(fs, 9.5);

      div.style.left = left + 'px';
      div.style.width = w + 'px';
      div.style.minHeight = targetH + 'px';
      div.style.fontSize = fs + 'px';
      div.textContent = txt;
      div.style.top = top + 'px';
      el.translateLayer.appendChild(div);

      // Avoid stacking directly on top of an already-placed bubble
      let h = div.offsetHeight;
      for (const p of placed) {
        const ox = Math.min(left + w, p.left + p.w) - Math.max(left, p.left);
        const oy = Math.min(top + h, p.top + p.h) - Math.max(top, p.top);
        if (ox > 4 && oy > 2) {
          top = Math.min(img.offsetTop + img.clientHeight - h - 2, p.top + p.h + 3);
          div.style.top = top + 'px';
        }
      }
      placed.push({ left, top, w, h: div.offsetHeight });
    });
  }

  // Clean stray OCR symbols and reject non-speech-bubble gibberish
  function sanitizeOcrWord(raw) {
    return (raw || '')
      .replace(/[|~^_`\\[\]{}<>=*•■▪◆♦°¬§£¢¥]+/g, '')
      .replace(/^["'`.,:;—\-]+|["'`\\]+$/g, '')
      .trim();
  }

  function isValidComicSegment(text) {
    const t = (text || '').replace(/\s+/g, ' ').trim();
    if (t.length < 3) return false;
    const nonSpace = t.replace(/\s+/g, '');
    const letters = (nonSpace.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    const validChars = (nonSpace.match(/[A-Za-zÀ-ÿ0-9.,!?'":;\-—…()¿¡]/g) || []).length;
    // Must be mostly real letters/normal punctuation (rejects P"X.==po, a a | AA Z : E, etc.)
    if (letters / nonSpace.length < 0.62) return false;
    if (validChars / nonSpace.length < 0.85) return false;
    // Require at least one 3+ letter word, OR two 2+ letter words (e.g. "EU VI", "NO WAY")
    const words = t.split(/\s+/).map(w => w.replace(/[^A-Za-zÀ-ÿ]/g, '')).filter(Boolean);
    const hasRealWord = words.some(w => w.length >= 3) || words.filter(w => w.length >= 2).length >= 2;
    if (!hasRealWord) return false;
    // Reject single-letter stutter spam like "a a A E"
    const singleLetters = words.filter(w => w.length === 1).length;
    if (words.length >= 3 && singleLetters / words.length > 0.5) return false;
    return true;
  }

  // Split word arrays into horizontal segments whenever there is a panel/bubble gap
  function wordsToTightLines(wordBoxes, imgW, imgH) {
    if (!wordBoxes.length) return [];
    // Group words onto visual rows first
    const sorted = [...wordBoxes].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const rows = [];
    for (const w of sorted) {
      const wH = Math.max(6, w.y1 - w.y0);
      const wMidY = (w.y0 + w.y1) / 2;
      let targetRow = null;
      for (const row of rows) {
        const rH = Math.max(6, row.y1 - row.y0);
        const rMidY = (row.y0 + row.y1) / 2;
        if (Math.abs(wMidY - rMidY) < Math.max(wH, rH) * 0.62) {
          targetRow = row;
          break;
        }
      }
      if (targetRow) {
        targetRow.words.push(w);
        targetRow.y0 = Math.min(targetRow.y0, w.y0);
        targetRow.y1 = Math.max(targetRow.y1, w.y1);
      } else {
        rows.push({ words: [w], y0: w.y0, y1: w.y1 });
      }
    }

    // Within each row, split wherever horizontal gap exceeds ~2.2x line height (panel/bubble boundary)
    const segments = [];
    for (const row of rows) {
      row.words.sort((a, b) => a.x0 - b.x0);
      let cur = null;
      for (const w of row.words) {
        const wH = Math.max(6, w.y1 - w.y0);
        if (!cur) {
          cur = { words: [w], x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1 };
          continue;
        }
        const curH = Math.max(6, cur.y1 - cur.y0);
        const gapX = w.x0 - cur.x1;
        const maxGap = Math.min(imgW * 0.065, Math.max(curH, wH) * 2.15);
        const mergedW = Math.max(cur.x1, w.x1) - Math.min(cur.x0, w.x0);
        if (gapX <= maxGap && mergedW <= imgW * 0.54) {
          cur.words.push(w);
          cur.x0 = Math.min(cur.x0, w.x0);
          cur.y0 = Math.min(cur.y0, w.y0);
          cur.x1 = Math.max(cur.x1, w.x1);
          cur.y1 = Math.max(cur.y1, w.y1);
        } else {
          segments.push(cur);
          cur = { words: [w], x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1 };
        }
      }
      if (cur) segments.push(cur);
    }

    const lines = [];
    for (const seg of segments) {
      const text = seg.words.map(w => w.text).join(' ').replace(/\s+/g, ' ').trim();
      const segW = seg.x1 - seg.x0;
      const segH = seg.y1 - seg.y0;
      if (segW > imgW * 0.58 || segH > imgH * 0.08) continue;
      if (segH > imgH * 0.026 && text.length < 22) continue; // large SFX lettering
      if (!isValidComicSegment(text)) continue;
      lines.push({ text, x0: seg.x0, y0: seg.y0, x1: seg.x1, y1: seg.y1 });
    }
    return lines;
  }

  // Estimate whether a bounding box sits inside a light comic speech bubble / caption box
  function boxMeanBrightness(ctx, x0, y0, x1, y1, scale) {
    try {
      const sx = Math.max(0, Math.floor(x0 * scale));
      const sy = Math.max(0, Math.floor(y0 * scale));
      const sw = Math.max(2, Math.min(ctx.canvas.width - sx, Math.ceil((x1 - x0) * scale)));
      const sh = Math.max(2, Math.min(ctx.canvas.height - sy, Math.ceil((y1 - y0) * scale)));
      const data = ctx.getImageData(sx, sy, sw, sh).data;
      let sum = 0, count = 0;
      const step = Math.max(4, Math.floor(data.length / 400) * 4);
      for (let i = 0; i < data.length; i += step) {
        sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        count++;
      }
      return count ? sum / count : 255;
    } catch {
      return 255;
    }
  }

  async function translateCurrentPage() {
    const lang = state.translateLang;
    clearTranslateLayer();
    if (!lang || !state.archiveActive || !state.archivePages.length) return;
    const issue = currentIssue();
    const pageIndex = state.archivePageIndex;
    const page = state.archivePages[pageIndex];
    if (!issue || !page) return;
    const cacheKey = `cv-tr12:${issue.id}:${pageIndex}:${lang}`;
    const token = ++translateToken;
    try {
      const cached = loadJSON(cacheKey, null);
      if (cached) { renderTranslateBubbles(cached); return; }
      if (!page.file && page.pdfPage) await renderPdfPage(page);
      if (token !== translateToken) return;
      el.readerLoader.classList.add('fade-out');
      setTranslateStatus('🌐 Reading page text...');
      // OCR.space Engine 2: far cleaner on comic lettering than in-browser OCR
      const bmp = await createImageBitmap(page.file);
      const imgW = bmp.width, imgH = bmp.height;
      const ocrScale = Math.min(1, 1400 / bmp.width);
      const oc = document.createElement('canvas');
      oc.width = Math.round(bmp.width * ocrScale);
      oc.height = Math.round(bmp.height * ocrScale);
      const octx = oc.getContext('2d', { willReadFrequently: true });
      octx.drawImage(bmp, 0, 0, oc.width, oc.height);
      const dataUrl = oc.toDataURL('image/jpeg', 0.85);
      const inv = 1 / ocrScale;
      let lines = [];
      let ocrDone = false;

      const ocrSpaceCooldown = window.__cvOcrSpaceCooldownUntil || 0;
      if (Date.now() >= ocrSpaceCooldown) {
        try {
          const form = new FormData();
          form.append('base64Image', dataUrl);
          form.append('apikey', 'K8756498631597588957');
          form.append('language', 'por');
          form.append('isOverlayRequired', 'true');
          form.append('OCREngine', '2');
          form.append('scale', 'true');
          const ocrRes = await fetch('https://api.ocr.space/parse/image', { method: 'POST', body: form });
          if (ocrRes.ok) {
            const ocrJson = await ocrRes.json();
            const overlay = ocrJson && ocrJson.ParsedResults && ocrJson.ParsedResults[0]
              && ocrJson.ParsedResults[0].TextOverlay;
            if (overlay && overlay.Lines) {
              const wordBoxes = [];
              overlay.Lines.forEach((line) => {
                (line.Words || []).forEach((w) => {
                  const text = sanitizeOcrWord(w.WordText || '');
                  if (!text || !/[A-Za-zÀ-ÿ0-9]/.test(text)) return;
                  const x0 = w.Left * inv;
                  const y0 = w.Top * inv;
                  const x1 = (w.Left + w.Width) * inv;
                  const y1 = (w.Top + w.Height) * inv;
                  if ((x1 - x0) > imgW * 0.45 || (y1 - y0) > imgH * 0.07) return;
                  wordBoxes.push({ text, x0, y0, x1, y1 });
                });
              });
              lines = wordsToTightLines(wordBoxes, imgW, imgH);
              ocrDone = true;
            } else if (ocrJson && ocrJson.IsErroredOnProcessing) {
              const errMsg = String(ocrJson.ErrorMessage || '').toLowerCase();
              // Long cooldown only for actual quota/limit errors; short retry for transient glitches
              window.__cvOcrSpaceCooldownUntil = Date.now() + (errMsg.includes('limit') || errMsg.includes('quota') ? 3600000 : 120000);
            }
          } else if (ocrRes.status === 403 || ocrRes.status === 429) {
            window.__cvOcrSpaceCooldownUntil = Date.now() + 3600000;
          }
        } catch { /* fall through to unlimited local Tesseract.js */ }
      }

      // Unlimited 100% client-side Tesseract.js fallback (word-level sparse OCR, never merges across panels)
      if (!ocrDone) {
        setTranslateStatus('🌐 Running local browser OCR...');
        const Tesseract = await loadTesseract();
        if (token !== translateToken) return;
        if (!window.__cvTessWorker) {
          window.__cvTessWorker = await Tesseract.createWorker('por');
          // PSM 11 = Sparse text: find scattered speech bubbles without inventing full-width page lines
          try { await window.__cvTessWorker.setParameters({ tessedit_pageseg_mode: '11' }); } catch { /* ignore */ }
        }
        const { data: tData } = await window.__cvTessWorker.recognize(oc);
        if (token !== translateToken) return;
        const wordBoxes = [];
        (tData.words || []).forEach((w) => {
          const conf = w.confidence || 0;
          if (conf < 60) return;
          const text = sanitizeOcrWord(w.text || '');
          if (!text || !/[A-Za-zÀ-ÿ]/.test(text)) return;
          const bb = w.bbox;
          if (!bb) return;
          const x0 = bb.x0 * inv, y0 = bb.y0 * inv, x1 = bb.x1 * inv, y1 = bb.y1 * inv;
          const ww = x1 - x0, wh = y1 - y0;
          if (ww <= 0 || wh <= 0 || ww > imgW * 0.35 || wh > imgH * 0.055 || wh < imgH * 0.006) return;
          // Reject noisy artwork detections on dark backgrounds unless OCR confidence is very high
          if (conf < 84) {
            const bright = boxMeanBrightness(octx, x0, y0, x1, y1, ocrScale);
            if (bright < 125) return;
          }
          wordBoxes.push({ text, x0, y0, x1, y1 });
        });
        lines = wordsToTightLines(wordBoxes, imgW, imgH);
      }

      lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
      // Cluster stacked lines into tight speech bubbles: never cross panel gutters
      const paras = [];
      lines.forEach((ln) => {
        const h = Math.max(8, ln.y1 - ln.y0);
        const lnW = Math.max(1, ln.x1 - ln.x0);
        const lnCx = (ln.x0 + ln.x1) / 2;
        let best = null;
        paras.forEach((cur) => {
          const curW = Math.max(1, cur.x1 - cur.x0);
          const curCx = (cur.x0 + cur.x1) / 2;
          const overlapW = Math.min(ln.x1, cur.x1) - Math.max(ln.x0, cur.x0);
          const gap = ln.y0 - cur.y1;
          const newW = Math.max(ln.x1, cur.x1) - Math.min(ln.x0, cur.x0);
          const newH = Math.max(ln.y1, cur.y1) - Math.min(ln.y0, cur.y0);
          const aligned = overlapW > Math.min(lnW, curW) * 0.35 || Math.abs(lnCx - curCx) < Math.min(lnW, curW) * 0.45;
          if (gap > -h * 0.5 && gap < h * 0.85 && aligned
              && newW < imgW * 0.48 && newH < imgH * 0.26) {
            if (!best || gap < best.gap) best = { cur, gap };
          }
        });
        if (best) {
          const cur = best.cur;
          cur.text += ' ' + ln.text; cur.lines++;
          cur.x0 = Math.min(cur.x0, ln.x0); cur.x1 = Math.max(cur.x1, ln.x1);
          cur.y0 = Math.min(cur.y0, ln.y0); cur.y1 = Math.max(cur.y1, ln.y1);
        } else paras.push({ ...ln, lines: 1 });
      });

      // Merge only closely overlapping fragments belonging to the same bubble (respecting width cap)
      let merged = true;
      while (merged) {
        merged = false;
        outer: for (let i = 0; i < paras.length; i++) {
          for (let j = i + 1; j < paras.length; j++) {
            const a = paras[i], b = paras[j];
            const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
            const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
            const newW = Math.max(a.x1, b.x1) - Math.min(a.x0, b.x0);
            const newH = Math.max(a.y1, b.y1) - Math.min(a.y0, b.y0);
            if (ox > 0 && oy > 0 && newW < imgW * 0.52 && newH < imgH * 0.28) {
              const inter = ox * oy;
              const minArea = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
              if (inter > minArea * 0.35) {
                a.text += ' ' + b.text; a.lines += b.lines;
                a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0);
                a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1);
                paras.splice(j, 1); merged = true; break outer;
              }
            }
          }
        }
      }

      // Drop oversized boxes (cover logos / merged gutters) or remaining gibberish
      for (let i = paras.length - 1; i >= 0; i--) {
        const b = paras[i];
        if ((b.x1 - b.x0) > imgW * 0.62 || (b.y1 - b.y0) > imgH * 0.32 || !isValidComicSegment(b.text)) {
          paras.splice(i, 1);
        }
      }

      if (!paras.length) {
        setTranslateStatus('No speech bubbles found on this page');
        setTimeout(() => setTranslateStatus(''), 2500);
        return;
      }
      setTranslateStatus(`🌐 Translating ${paras.length} bubbles...`);
      const cleaned = paras.map(p => p.text
        .replace(/HERA VENENO-?\s*SA\*?/gi, lang === 'es' ? 'HIEDRA VENENOSA' : 'POISON IVY')
        .replace(/\bARLEQUINA\b/gi, 'HARLEY QUINN')
        .replace(/\bMULHER[- ]MARAVILHA\b/gi, lang === 'es' ? 'MUJER MARAVILLA' : 'WONDER WOMAN')
        .replace(/\bMULHER[- ]GATO\b/gi, lang === 'es' ? 'GATÚBELA' : 'CATWOMAN')
        .replace(/\bCORINGA\b/gi, 'JOKER')
        .replace(/\bHOMEM[- ]ARANHA\b/gi, 'SPIDER-MAN')
        .replace(/\bHOMEM DE FERRO\b/gi, 'IRON MAN')
        .replace(/\bCAPIT[ÃA]O AM[ÉE]RICA\b/gi, lang === 'es' ? 'CAPITÁN AMÉRICA' : 'CAPTAIN AMERICA')
        .replace(/\bVINGADORES\b/gi, lang === 'es' ? 'VENGADORES' : 'AVENGERS')
        .replace(/\bQUARTETO FANT[ÁA]STICO\b/gi, lang === 'es' ? 'CUATRO FANTÁSTICOS' : 'FANTASTIC FOUR')
        .replace(/\bTEMPESTADE\b/gi, lang === 'es' ? 'TORMENTA' : 'STORM')
        .replace(/\bVAMPIRA\b/gi, lang === 'es' ? 'PÍCARA' : 'ROGUE')
        .replace(/\bNOTURNO\b/gi, 'NIGHTCRAWLER')
        .replace(/\bARQUEIRO VERDE\b/gi, lang === 'es' ? 'FLECHA VERDE' : 'GREEN ARROW')
        .replace(/\bLANTERNA VERDE\b/gi, lang === 'es' ? 'LINTERNA VERDE' : 'GREEN LANTERN')
        .replace(/\bCA[ÇC]ADOR DE MARTE\b/gi, 'MARTIAN MANHUNTER'));
      const joined = await translateText(cleaned.join('\n@@@\n'), lang);
      const parts = joined.split(/\s*@@@\s*/);
      if (parts.length !== paras.length) {
        for (let i = 0; i < paras.length; i++) paras[i].translated = await translateText(cleaned[i], lang);
      } else paras.forEach((p, i) => { p.translated = parts[i].trim(); });
      if (token !== translateToken) return;
      const blocks = paras.map(({ text, ...rest }) => rest);
      try { localStorage.setItem(cacheKey, JSON.stringify(blocks)); } catch { /* cache full */ }
      if (state.archivePageIndex === pageIndex && state.translateLang === lang) {
        renderTranslateBubbles(blocks);
      }
      setTranslateStatus('');
    } catch (err) {
      console.error('Page translation failed:', err);
      if (token === translateToken) {
        setTranslateStatus('⚠ Translation failed — try again');
        setTimeout(() => setTranslateStatus(''), 4000);
      }
    }
  }

  async function onTranslateLangChange(lang) {
    state.translateLang = lang || null;
    try { localStorage.setItem('cv-translate-lang', lang || ''); } catch { /* ignore */ }
    clearTranslateLayer();
    if (!lang) { setTranslateStatus(''); return; }
    if (await ensurePageImageMode()) translateCurrentPage();
  }

  // =========================================================================
  // EVENT BINDING
  // =========================================================================
  function resetAllFilters() {
    state.universeFilter = 'all';
    state.collectionFilter = 'all';
    state.sortBy = 'alpha';
    state.searchQuery = '';
    state.favoritesOnly = false;

    el.searchInput.value = '';
    el.collectionSelect.value = 'all';
    el.sortSelect.value = 'alpha';
    el.btnFavoritesView.classList.remove('active');
    el.universeTabs.forEach(t => {
      const active = t.dataset.filter === 'all';
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    applyFilters();
  }

  function bindEvents() {
    // Search with debounce
    let searchTimer = null;
    el.searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.searchQuery = el.searchInput.value;
        applyFilters();
      }, 150);
    });

    // Brand click resets filters
    el.brandHome.addEventListener('click', (e) => {
      e.preventDefault();
      resetAllFilters();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Universe filter tabs
    el.universeTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        state.universeFilter = tab.dataset.filter;
        state.collectionFilter = 'all';
        el.collectionSelect.value = 'all';
        el.universeTabs.forEach(t => {
          const active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        applyFilters();
      });
    });

    el.collectionSelect.addEventListener('change', () => {
      state.collectionFilter = el.collectionSelect.value;
      applyFilters();
    });

    el.sortSelect.addEventListener('change', () => {
      state.sortBy = el.sortSelect.value;
      applyFilters();
    });

    el.btnFavoritesView.addEventListener('click', () => {
      state.favoritesOnly = !state.favoritesOnly;
      el.btnFavoritesView.classList.toggle('active', state.favoritesOnly);
      applyFilters();
      document.getElementById('catalog-section').scrollIntoView({ behavior: 'smooth' });
    });

    el.btnRandom.addEventListener('click', () => {
      const pool = state.filteredSeries.length ? state.filteredSeries : state.allSeries;
      if (!pool.length) return;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      openSeriesDrawer(pick);
    });

    el.resetFiltersBtn.addEventListener('click', resetAllFilters);
    el.emptyResetBtn.addEventListener('click', resetAllFilters);

    el.loadMoreBtn.addEventListener('click', () => {
      state.visibleCount += PAGE_SIZE;
      renderGrid(false);
    });

    // Hero buttons
    el.heroReadBtn.addEventListener('click', () => {
      const current = state.spotlight[state.spotlightIndex];
      if (current) openReader(current, 0);
    });
    el.heroBrowseBtn.addEventListener('click', () => {
      const current = state.spotlight[state.spotlightIndex];
      if (current) openSeriesDrawer(current);
    });

    // Clear history
    el.clearHistoryBtn.addEventListener('click', () => {
      state.history = [];
      saveJSON(STORAGE_HISTORY, []);
      renderContinueReading();
    });

    // Drawer events
    el.drawerCloseBtn.addEventListener('click', closeSeriesDrawer);
    el.seriesDrawer.addEventListener('click', (e) => {
      if (e.target === el.seriesDrawer) closeSeriesDrawer();
    });
    el.drawerReadFirst.addEventListener('click', () => {
      if (!state.drawerSeries) return;
      const idx = parseInt(el.drawerReadFirst.dataset.startIndex || '0', 10);
      openReader(state.drawerSeries, idx);
    });
    el.drawerFavBtn.addEventListener('click', () => {
      if (!state.drawerSeries) return;
      toggleFavorite(state.drawerSeries.id);
      syncDrawerFavButton();
      applyFilters();
    });
    el.issueFilterInput.addEventListener('input', () => {
      if (state.drawerSeries) {
        renderDrawerIssues(state.drawerSeries, el.issueFilterInput.value);
      }
    });

    // Reader events
    el.readerCloseBtn.addEventListener('click', closeReader);
    el.readerPrevBtn.addEventListener('click', () => {
      if (state.readerIssueIndex > 0) {
        state.readerIssueIndex--;
        loadCurrentReaderIssue(true);
      }
    });
    el.readerNextBtn.addEventListener('click', () => {
      if (state.readerSeries && state.readerIssueIndex < state.readerSeries.issues.length - 1) {
        state.readerIssueIndex++;
        loadCurrentReaderIssue(true);
      }
    });
    el.readerListBtn.addEventListener('click', () => {
      el.readerSidebar.classList.toggle('hidden');
    });
    el.readerSidebarClose.addEventListener('click', () => {
      el.readerSidebar.classList.add('hidden');
    });
    el.readerFullscreenBtn.addEventListener('click', toggleFullscreen);
    el.readerIframe.addEventListener('load', () => {
      if (!state.archiveActive) el.readerLoader.classList.add('fade-out');
    });
    if (el.translateSelect) {
      const savedLang = (() => {
        try {
          const v = localStorage.getItem('cv-translate-lang-en');
          return v === null ? 'en' : v;
        } catch { return 'en'; }
      })();
      el.translateSelect.value = savedLang;
      state.translateLang = savedLang || null;
      el.translateSelect.addEventListener('change', () => {
        try { localStorage.setItem('cv-translate-lang-en', el.translateSelect.value); } catch { /* ignore */ }
        onTranslateLangChange(el.translateSelect.value);
      });
      window.addEventListener('resize', () => { if (state.translateLang) translateCurrentPage(); });
    }
    el.archivePrevPage.addEventListener('click', () => showArchivePage(state.archivePageIndex - 1));
    el.archiveNextPage.addEventListener('click', () => showArchivePage(state.archivePageIndex + 1));
    el.archiveTapPrev.addEventListener('click', () => showArchivePage(state.archivePageIndex - 1));
    el.archiveTapNext.addEventListener('click', () => showArchivePage(state.archivePageIndex + 1));

    const retryBtn = document.getElementById('archive-error-retry');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        if (state.readerSeries) loadCurrentReaderIssue(false);
      });
    }
    const localFileInput = document.getElementById('archive-local-file');
    if (localFileInput) {
      localFileInput.addEventListener('change', async () => {
        const picked = localFileInput.files && localFileInput.files[0];
        localFileInput.value = '';
        if (!picked) return;
        stopArchiveLoad();
        const token = state.archiveLoadToken;
        state.archiveActive = true;
        el.archiveError.classList.add('hidden');
        el.readerLoader.classList.remove('fade-out');
        cleanupArchivePages();
        try {
          const curIssue = state.readerSeries && state.readerSeries.issues[state.readerIssueIndex];
          if (curIssue) putCachedBlob(curIssue.id, picked);
          await renderExtractedBlob(picked, picked.name, token);
        } catch (err) {
          if (token !== state.archiveLoadToken) return;
          el.readerLoader.classList.add('fade-out');
          el.archiveErrorText.textContent =
            (err && err.message) ? err.message : 'Could not open the selected file.';
          el.archiveError.classList.remove('hidden');
        }
      });
    }

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
      if (e.key === '/' && !typing && document.body.classList.contains('lock-open') === false && !state.readerSeries && !state.drawerSeries) {
        e.preventDefault();
        el.searchInput.focus();
        return;
      }
      if (e.key === 'Escape') {
        if (state.readerSeries) {
          closeReader();
        } else if (state.drawerSeries) {
          closeSeriesDrawer();
        }
        return;
      }
      if (state.readerSeries) {
        if (state.archiveActive && e.key === 'ArrowLeft') {
          showArchivePage(state.archivePageIndex - 1);
        } else if (state.archiveActive && e.key === 'ArrowRight') {
          showArchivePage(state.archivePageIndex + 1);
        } else if (e.key === 'ArrowLeft' && state.readerIssueIndex > 0) {
          state.readerIssueIndex--;
          loadCurrentReaderIssue(true);
        } else if (e.key === 'ArrowRight' && state.readerIssueIndex < state.readerSeries.issues.length - 1) {
          state.readerIssueIndex++;
          loadCurrentReaderIssue(true);
        } else if (e.key.toLowerCase() === 'f') {
          toggleFullscreen();
        }
      }
    });
  }

  init();
})();
