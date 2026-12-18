(function () {
  'use strict';

  var DATA = window.LUT_DATA;
  var C = window.LUTCore;
  var app = document.getElementById('app');
  var header = document.getElementById('site-header');
  var footer = document.getElementById('site-footer');
  var searchModal = document.getElementById('search-modal');
  var searchInput = document.getElementById('global-search');
  var searchResults = document.getElementById('search-results');
  var toastEl = document.getElementById('toast');

  if (!DATA || !C) {
    if (app) {
      app.innerHTML =
        '<div class="container" style="padding:80px 0"><div class="empty-state"><h3>数据还没有准备好</h3><p>先运行 <code>node scripts/build-data.mjs</code> 生成 <code>assets/js/data/luts.js</code>，再刷新页面。</p></div></div>';
    }
    return;
  }

  var LUTS = DATA.luts.slice();
  var LUT_BY_CODE = new Map(LUTS.map(function (lut) { return [lut.code, lut]; }));
  var STYLE_BY_CODE = new Map((DATA.styles || []).map(function (style) { return [style.code, style]; }));
  var COUNTRY_BY_CODE = new Map((DATA.countries || []).map(function (country) { return [country.code, country]; }));
  var SCENE_BY_ID = new Map((DATA.scenes || []).map(function (scene) { return [scene.id, scene]; }));
  var CREATOR_BY_CODE = new Map((DATA.creators || []).map(function (creator) { return [creator.code, creator]; }));
  var SCENE_LIST = (DATA.scenes || []).slice();
  var PAGE_SIZE = 24;
  var currentRoute = null;
  var browse = null;
  var revealObserver = null;
  var searchTimer = null;
  var searchSuggestionTimer = null;

  window.__lutImageFallback = function (img) {
    var remote = img.getAttribute('data-remote');
    if (remote && img.getAttribute('data-remote-tried') !== '1') {
      img.setAttribute('data-remote-tried', '1');
      img.src = remote;
      return;
    }
    img.classList.add('is-missing');
    img.removeAttribute('src');
    img.alt = '';
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function attr(value) {
    return esc(value);
  }

  function lutHref(code) {
    return '#/lut/' + encodeURIComponent(code);
  }

  function creatorHref(code) {
    return '#/creator/' + encodeURIComponent(code);
  }

  function countryHref(code) {
    return '#/luts?country=' + encodeURIComponent(code);
  }

  function styleHref(code) {
    return '#/luts?style=' + encodeURIComponent(code);
  }

  function sceneHref(id) {
    return '#/luts?scene=' + encodeURIComponent(id);
  }

  function styleLabel(code) {
    var style = STYLE_BY_CODE.get(code);
    return style ? style.name : code;
  }

  function countryOf(code) {
    return COUNTRY_BY_CODE.get(code) || { code: code, name: code, flag: '·' };
  }

  function sceneOf(id) {
    return SCENE_BY_ID.get(id) || { id: id, name: id };
  }

  function creatorOf(lut) {
    return (
      CREATOR_BY_CODE.get(lut.creatorCode) || {
        code: lut.creatorCode,
        name: lut.creatorName,
        countryCode: lut.countryCode,
        countryName: lut.countryName,
        icon: lut.icon,
        iconRemote: lut.iconRemote,
        lutCount: 1,
      }
    );
  }

  function imageTag(options) {
    var source = options.src || options.remote;
    if (!source) return '<div class="media-placeholder">暂无样张</div>';
    return (
      '<img class="' +
      attr(options.className || '') +
      '" src="' +
      attr(source) +
      '" data-remote="' +
      attr(options.remote || '') +
      '" alt="' +
      attr(options.alt || '') +
      '" loading="' +
      (options.eager ? 'eager' : 'lazy')
      + '" decoding="async" draggable="false" onerror="window.__lutImageFallback(this)">'
    );
  }

  function lutImage(lut, kind, className, options) {
    var opts = options || {};
    var eager = !!opts.eager;
    var src = kind === 'before' ? lut.before : lut.after;
    var remote = kind === 'before' ? lut.beforeRemote : lut.afterRemote;
    return imageTag({
      src: src,
      remote: remote,
      alt: opts.alt || (kind === 'before' ? lut.title + ' 原图' : lut.title + ' LUT 效果'),
      className: className,
      eager: eager,
    });
  }

  function cardImage(lut, className, options) {
    var opts = options || {};
    return imageTag({
      src: lut.thumb || lut.after,
      remote: lut.afterRemote,
      alt: opts.alt || lut.title + ' LUT 效果',
      className: className,
      eager: !!opts.eager,
    });
  }

  function avatar(creator, extraClass) {
    var size = extraClass ? ' ' + extraClass : '';
    if (!creator) return '<span class="avatar avatar--initial' + size + '">·</span>';
    var src = creator.icon || creator.iconRemote;
    if (!src) {
      return '<span class="avatar avatar--initial' + size + '">' + esc((creator.name || '?').slice(0, 1)) + '</span>';
    }
    return (
      '<img class="avatar' +
      size +
      '" src="' +
      attr(src) +
      '" data-remote="' +
      attr(creator.iconRemote || '') +
      '" alt="" loading="lazy" decoding="async" onerror="window.__lutImageFallback(this)">'
    );
  }

  function styleTag(code) {
    return '<span class="tag tag--style">' + esc(styleLabel(code)) + '</span>';
  }

  function sceneTag(id) {
    return '<span class="tag tag--scene">' + esc(sceneOf(id).name) + '</span>';
  }

  function compactNumber(value) {
    var n = Number(value) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace('.0', '') + 'm';
    if (n >= 10000) return Math.round(n / 1000) + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1).replace('.0', '') + 'k';
    return String(n);
  }

  function formatBuildDate(value) {
    if (!value) return '未知';
    return String(value).slice(0, 10).replace(/-/g, '.');
  }

  function pageTitle(title) {
    document.title = title ? title + ' · LUMIX Lab Archive' : 'LUMIX Lab Archive · 创作者 LUT 档案';
  }

  /* ---------- Shared UI ---------- */

  function brandMarkup() {
    return (
      '<a class="brand" href="#/" aria-label="LUMIX Lab Archive 首页">' +
      '<span class="brand-mark" aria-hidden="true"><span></span></span>' +
      '<span class="brand-text"><strong>LUMIX LAB</strong><em>ARCHIVE</em></span>' +
      '</a>'
    );
  }

  function sectionHead(kicker, title, description, link) {
    return (
      '<div class="section-head reveal">' +
      '<div class="section-head__copy">' +
      (kicker ? '<span class="eyebrow"><span class="dot"></span>' + esc(kicker) + '</span>' : '') +
      '<h2>' + title + '</h2>' +
      (description ? '<p>' + description + '</p>' : '') +
      '</div>' +
      (link
        ? '<a class="section-head__link" href="' + attr(link.href) + '">' + esc(link.label) +
          ' <span class="arrow">→</span></a>'
        : '') +
      '</div>'
    );
  }

  function emptyState(title, description) {
    return (
      '<div class="empty-state reveal"><h3>' + esc(title) + '</h3><p>' + esc(description || '') + '</p></div>'
    );
  }

  /* ---------- Downloads: try mirrors in order when Cloudflare is unreachable ---------- */

  var ARCHIVE_REPO = 'BUFF11/lumix-lab-archive';
  var ARCHIVE_BRANCH = 'main';
  var ZIP_CDN_SOURCES = [
    { name: 'jsDelivr CDN', base: 'https://cdn.jsdelivr.net/gh/' + ARCHIVE_REPO + '@' + ARCHIVE_BRANCH + '/' },
    { name: 'jsDelivr Gcore', base: 'https://gcore.jsdelivr.net/gh/' + ARCHIVE_REPO + '@' + ARCHIVE_BRANCH + '/' },
    { name: 'GitHub Raw', base: 'https://raw.githubusercontent.com/' + ARCHIVE_REPO + '/' + ARCHIVE_BRANCH + '/' },
    { name: 'jsDelivr Fastly', base: 'https://fastly.jsdelivr.net/gh/' + ARCHIVE_REPO + '@' + ARCHIVE_BRANCH + '/' }
  ];
  var activeDownloads = {};

  function zipPath(zip) {
    return String(zip || '').replace(/^\.?\//, '');
  }

  function zipDownloadName(lut) {
    var base = lut.zipEntry ? String(lut.zipEntry).replace(/\.cube$/i, '') : lut.title || lut.code;
    base = String(base).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    return (base || lut.code) + '.zip';
  }

  function zipSources(zip) {
    var path = zipPath(zip);
    if (!path) return [];
    var local = { name: '本站', url: path };
    var mirrors = ZIP_CDN_SOURCES.map(function (source) {
      return { name: source.name, url: source.base + path };
    });
    // Locally served copies (serve.py / LAN) are fastest from the same origin.
    // The public site lives on workers.dev, which is blocked without a proxy
    // in mainland China, so try the CDN mirrors first there.
    var preferLocal =
      location.protocol === 'http:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' ||
      location.hostname === '::1';
    return preferLocal ? [local].concat(mirrors) : mirrors.concat([local]);
  }

  function manualDownloadLinks(lut) {
    var path = attr(zipPath(lut.zip));
    var name = attr(zipDownloadName(lut));
    var links = ZIP_CDN_SOURCES.map(function (source) {
      return '<a href="' + attr(source.base + zipPath(lut.zip)) + '" target="_blank" rel="noopener" download="' + name + '">' + esc(source.name) + '</a>';
    });
    links.push('<a href="' + path + '" download="' + name + '">本站</a>');
    return links.join(' · ');
  }

  function downloadButton(lut, className) {
    if (!lut.zip) {
      return '<span class="btn btn--disabled ' + attr(className || '') + '">文件未镜像</span>';
    }
    return (
      '<a class="btn btn--primary ' +
      attr(className || '') +
      '" href="' +
      attr(lut.zip) +
      '" download="' +
      attr(zipDownloadName(lut)) +
      '" data-download="' +
      attr(lut.code) +
      '" data-download-name="' +
      attr(zipDownloadName(lut)) +
      '" data-download-bytes="' +
      attr(lut.zipBytes || '') +
      '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"></path></svg>' +
      '下载 LUT <span>' + esc(C.formatBytes(lut.zipBytes)) + '</span></a>'
    );
  }

  function readZipHead(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(new Uint8Array(reader.result || new ArrayBuffer(0))); };
      reader.onerror = function () { reject(reader.error || new Error('读取失败')); };
      reader.readAsArrayBuffer(blob.slice(0, 4));
    });
  }

  function fetchZipBlob(url, expectedBytes, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var settled = false;
      var timer = setTimeout(function () {
        if (controller) { try { controller.abort(); } catch (error) { /* ignore */ } }
        fail(new Error('请求超时'));
      }, timeoutMs);

      function fail(error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      }

      function succeed(blob) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(blob);
      }

      fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        mode: 'cors',
        signal: controller ? controller.signal : undefined
      })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.blob();
        })
        .then(function (blob) {
          return readZipHead(blob).then(function (head) {
            if (expectedBytes && blob.size !== expectedBytes) throw new Error('文件大小不符');
            if (!(head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04)) {
              throw new Error('不是有效的 zip 文件');
            }
            return blob;
          });
        })
        .then(succeed, fail);
    });
  }

  function saveZipBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    try {
      var link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      URL.revokeObjectURL(url);
      return false;
    }
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    return true;
  }

  function startDownload(trigger) {
    var code = trigger.getAttribute('data-download');
    var lut = LUT_BY_CODE.get(code);
    if (!lut || !lut.zip) return;
    if (activeDownloads[code]) {
      toast('正在获取下载，请稍候…');
      return;
    }
    var filename = trigger.getAttribute('data-download-name') || zipDownloadName(lut);
    var expectedBytes = Number(trigger.getAttribute('data-download-bytes')) || Number(lut.zipBytes) || 0;
    var sources = zipSources(lut.zip);
    if (!sources.length) return;
    var buttons = document.querySelectorAll('[data-download="' + code + '"]');
    activeDownloads[code] = true;
    buttons.forEach(function (button) {
      button.classList.add('is-loading');
      button.setAttribute('aria-busy', 'true');
    });
    toast('正在获取 ' + filename + ' …', 1400);
    var attempt = 0;

    function cleanup() {
      delete activeDownloads[code];
      buttons.forEach(function (button) {
        button.classList.remove('is-loading');
        button.removeAttribute('aria-busy');
      });
    }

    function tryNext() {
      if (attempt >= sources.length) {
        cleanup();
        toast('下载失败：自动线路都没连上，请检查网络后重试，或点“下载线路”里的备用链接', 5200);
        return;
      }
      var source = sources[attempt++];
      fetchZipBlob(source.url, expectedBytes, 12000).then(function (blob) {
        if (!saveZipBlob(blob, filename)) {
          cleanup();
          toast('文件已取到但保存失败，请点“下载线路”里的备用链接重试', 5200);
          return;
        }
        cleanup();
        toast('已开始下载：' + filename + '（' + source.name + '）', 3000);
      }, function () {
        tryNext();
      });
    }

    tryNext();
  }

  function card(lut, options) {
    var opts = options || {};
    var creator = creatorOf(lut);
    var country = countryOf(lut.countryCode);
    var index = opts.index || 0;
    var delay = Math.min(index, 9) * 35;
    var scenes = (lut.sceneIds || []).slice(0, opts.scenes === false ? 0 : 2);
    return (
      '<article class="lut-card reveal" style="--reveal-delay:' + delay + 'ms" data-code="' + attr(lut.code) + '">' +
      '<a class="lut-card__media" href="' + lutHref(lut.code) + '" aria-label="查看 ' + attr(lut.title) + ' 详情">' +
      cardImage(lut, 'lut-card__after', { alt: lut.title + ' LUT 效果', eager: opts.eager && index < 4 }) +
      '<div class="lut-card__badges">' +
      styleTag(lut.styleCode) +
      (lut.officialTop ? '<span class="tag tag--top">官方热门</span>' : '<span></span>') +
      '</div>' +
      '</a>' +
      '<div class="lut-card__body">' +
      '<div class="lut-card__title-row"><h3 class="lut-card__title"><a href="' + lutHref(lut.code) + '">' +
      esc(lut.title) + '</a></h3><span class="lut-card__downloads">↓ ' + compactNumber(lut.downloads) + '</span></div>' +
      '<p class="lut-card__byline">' +
      '<a href="' + creatorHref(creator.code) + '">' + esc(creator.name) + '</a>' +
      '<span class="sep">·</span>' +
      '<a href="' + countryHref(lut.countryCode) + '"><span class="lut-card__flag">' + esc(country.code) + '</span> ' +
      esc(country.name) + '</a>' +
      '</p>' +
      (scenes.length
        ? '<div class="lut-card__scenes">' + scenes.map(sceneTag).join('') + '</div>'
        : '') +
      '</div></article>'
    );
  }

  function cardGrid(records, options) {
    var opts = options || {};
    if (!records.length) return emptyState(opts.emptyTitle || '没有找到匹配的 LUT', opts.emptyText || '换一个关键词，或清除一部分筛选条件。');
    return (
      '<div class="lut-grid ' + attr(opts.gridClass || '') + '">' +
      records.map(function (lut, index) { return card(lut, { index: index, eager: opts.eager, scenes: opts.scenes }); }).join('') +
      '</div>'
    );
  }

  /* ---------- Header / footer ---------- */

  function navLink(key, label, href) {
    return '<a href="' + attr(href) + '" data-nav="' + attr(key) + '">' + esc(label) + '</a>';
  }

  function renderHeader() {
    header.innerHTML =
      '<div class="header-inner">' +
      brandMarkup() +
      '<nav class="site-nav" id="site-nav" aria-label="主导航">' +
      navLink('home', '首页', '#/') +
      navLink('luts', '全部 LUT', '#/luts') +
      navLink('styles', '格调', '#/styles') +
      navLink('countries', '国家 · 作者', '#/countries') +
      navLink('timeline', '时间线', '#/timeline') +
      navLink('scenes', '场景', '#/scenes') +
      '</nav>' +
      '<div class="header-actions">' +
      '<button class="icon-btn" type="button" data-open-search aria-label="搜索">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m16.5 16.5 4 4"></path></svg>' +
      '</button>' +
      '<a class="header-about" href="#/about">关于</a>' +
      '<button class="icon-btn menu-btn" type="button" data-toggle-menu aria-label="打开菜单" aria-expanded="false">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"></path></svg>' +
      '</button>' +
      '</div></div>';
  }

  function renderFooter() {
    var meta = DATA.meta || {};
    footer.innerHTML =
      '<div class="footer-inner">' +
      '<div class="footer-brand">' +
      brandMarkup() +
      '<p>一个个人收藏的 LUMIX Lab 创作者 LUT 档案。把官方的社区目录、样张与说明收进本地，方便按格调、国家、时间和场景翻找。</p>' +
      '</div>' +
      '<div class="footer-col"><h3>浏览</h3><a href="#/luts">全部 LUT</a><a href="#/styles">按照片格调</a><a href="#/countries">按国家 · 作者</a><a href="#/timeline">按时间顺序</a><a href="#/scenes">按适合场景</a></div>' +
      '<div class="footer-col"><h3>档案</h3><a href="#/about">关于这个档案</a><span>' + (meta.total || LUTS.length) + ' 款 LUT</span><span>' + (meta.creatorCount || (DATA.creators || []).length) + ' 位创作者</span><span>' + (meta.countryCount || 12) + ' 个国家 / 地区</span></div>' +
      '<div class="footer-col"><h3>构建</h3><span>数据快照 ' + esc(formatBuildDate(meta.generatedAt)) + '</span><span>本地镜像 · 仅供个人浏览</span><span class="mono">' + esc(meta.dateRange && meta.dateRange.min ? meta.dateRange.min + ' → ' + meta.dateRange.max : '日期待补全') + '</span></div>' +
      '</div>' +
      '<div class="footer-bottom"><span>LUMIX Lab Archive · personal edition</span><span>数据与 LUT 版权归 Panasonic 与各创作者所有</span></div>';
  }

  function updateNav(top) {
    var map = { home: 'home', '': 'home', luts: 'luts', lut: 'luts', styles: 'styles', countries: 'countries', creator: 'countries', timeline: 'timeline', scenes: 'scenes' };
    var active = map[top] || '';
    header.querySelectorAll('[data-nav]').forEach(function (link) {
      var isActive = link.getAttribute('data-nav') === active;
      link.classList.toggle('is-active', isActive);
      if (isActive) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  function closeMenu() {
    var nav = document.getElementById('site-nav');
    var button = document.querySelector('[data-toggle-menu]');
    if (nav) nav.classList.remove('is-open');
    if (button) button.setAttribute('aria-expanded', 'false');
  }

  /* ---------- Search ---------- */

  function openSearch() {
    if (!searchModal) return;
    searchModal.hidden = false;
    document.body.classList.add('is-locked');
    renderSearchResults('');
    setTimeout(function () { if (searchInput) searchInput.focus(); }, 30);
  }

  function closeSearch() {
    if (!searchModal) return;
    searchModal.hidden = true;
    document.body.classList.remove('is-locked');
  }

  function searchRow(lut) {
    var creator = creatorOf(lut);
    var country = countryOf(lut.countryCode);
    return (
      '<a class="search-result" href="' + lutHref(lut.code) + '" data-close-search>' +
      '<span class="search-result__thumb">' +
      cardImage(lut, '', { alt: lut.title + ' 样张' }) +
      '</span>' +
      '<span><span class="search-result__title">' + esc(lut.title) + '</span>' +
      '<span class="search-result__meta">' + esc(creator.name) + ' · ' + esc(country.name) + ' · ' + esc(styleLabel(lut.styleCode)) + '</span></span>' +
      '<span class="search-result__style">' + esc((lut.sceneIds || []).slice(0, 1).map(function (id) { return sceneOf(id).name; }).join('')) + '</span>' +
      '</a>'
    );
  }

  function renderSearchResults(query) {
    if (!searchResults) return;
    var q = String(query || '').trim();
    if (!q) {
      var popular = LUTS.filter(function (lut) { return lut.officialTop; }).slice(0, 6);
      if (popular.length < 6) {
        popular = C.sortLuts(LUTS, 'downloads-desc').slice(0, 6);
      }
      searchResults.innerHTML =
        '<div class="search-group-title">热门 LUT</div>' +
        popular.map(searchRow).join('') +
        '<div class="search-group-title">快速开始</div><div class="search-suggestions">' +
        ['人像', '海边', '夜景', '复古', 'V-Log', '日本', '中国', '黑白'].map(function (word) {
          return '<button type="button" data-search-suggestion="' + attr(word) + '">' + esc(word) + '</button>';
        }).join('') +
        '</div>';
      return;
    }

    var results = C.searchLuts(LUTS, q).slice(0, 8);
    if (!results.length) {
      searchResults.innerHTML = '<div class="search-empty">没有找到「' + esc(q) + '」。试试作者名、国家、场景或格调。</div>';
      return;
    }
    searchResults.innerHTML =
      '<div class="search-group-title">找到 ' + C.formatNumber(C.searchLuts(LUTS, q).length) + ' 款 · 显示前 8 款</div>' +
      results.map(searchRow).join('') +
      '<div class="search-suggestions"><button type="button" data-search-all="' + attr(q) + '">查看全部结果 →</button></div>';
    }

  function submitSearch(value) {
    var q = String(value || '').trim();
    if (!q) return;
    closeSearch();
    navigate('/luts?q=' + encodeURIComponent(q));
  }

  /* ---------- Home ---------- */

  function wayCard(options) {
    return (
      '<a class="way-card reveal" href="' + attr(options.href) + '" style="--reveal-delay:' + options.delay + 'ms">' +
      '<span class="way-card__media">' +
      (options.image
        ? imageTag({ src: options.image.thumb || options.image.after, remote: options.image.afterRemote, alt: options.image.title, className: '', eager: false })
        : '<span class="media-placeholder">' + esc(options.placeholder || '档案') + '</span>') +
      '</span>' +
      '<div class="way-card__content"><span class="way-card__num">' + esc(options.num) + '</span>' +
      '<h3>' + esc(options.title) + '</h3><p>' + esc(options.desc) + '</p>' +
      '<div class="way-card__foot"><span>' + esc(options.meta) + '</span><span>' + esc(options.linkLabel || '进入') + ' →</span></div>' +
      '</div></a>'
    );
  }

  function homeView() {
    var hero = LUT_BY_CODE.get('lut_0205') || C.sortLuts(LUTS, 'downloads-desc')[0];
    if (!hero) return emptyState('档案还是空的', '运行构建脚本后刷新页面。');
    var meta = DATA.meta || {};
    var latest = C.sortLuts(LUTS, 'released-desc').slice(0, 8);
    var top = LUTS.filter(function (lut) { return lut.officialTop; });
    if (top.length < 6) {
      var ids = new Set(top.map(function (lut) { return lut.code; }));
      C.sortLuts(LUTS, 'downloads-desc').forEach(function (lut) {
        if (top.length < 6 && !ids.has(lut.code)) { top.push(lut); ids.add(lut.code); }
      });
    }
    top = C.sortLuts(top, 'downloads-desc').slice(0, 6);

    var featuredStyle = (DATA.styles || [])[0];
    var featuredCountry = (DATA.countries || []).filter(function (country) { return country.count > 0; })[0];
    var featuredScene = SCENE_LIST[0];
    var styleImage = featuredStyle && LUT_BY_CODE.get(featuredStyle.coverCode);
    var countryImage = featuredCountry && LUT_BY_CODE.get(featuredCountry.coverCode);
    var sceneImage = featuredScene && LUT_BY_CODE.get(featuredScene.coverCode);
    var latestDate = meta.dateRange && meta.dateRange.max ? C.formatDate(meta.dateRange.max) : '日期待补全';

    return (
      '<section class="hero reveal">' +
      '<div class="hero__media">' + lutImage(hero, 'after', '', { eager: true, alt: hero.title + ' LUT 效果' }) + '</div>' +
      '<div class="hero__shade"></div>' +
      '<div class="hero__content">' +
      '<span class="eyebrow"><span class="dot"></span>LUMIX Lab · 创作者 LUT 档案</span>' +
      '<h1>把每一种<br><em>色彩</em><br>留在本地。</h1>' +
      '<p class="hero__lede">' + (meta.total || LUTS.length) + ' 款来自 LUMIX Lab 社区的创作者 LUT，连同原图与套用后的样张一起收进这个小小的档案。按格调、国家、时间或场景，找到下一款适合你的色彩。</p>' +
      '<div class="hero__actions"><a class="btn btn--primary" href="#/luts">浏览全部 ' + (meta.total || LUTS.length) + ' 款 <span class="arrow">→</span></a><a class="btn btn--ghost" href="#/scenes">从场景出发</a><button class="btn btn--ghost" type="button" data-random>随便看看</button></div>' +
      '<div class="hero__stats">' +
      '<div class="hero__stat"><strong>' + (meta.total || LUTS.length) + '</strong><span>LUT</span></div>' +
      '<div class="hero__stat"><strong>' + (meta.creatorCount || (DATA.creators || []).length) + '</strong><span>创作者</span></div>' +
      '<div class="hero__stat"><strong>' + (meta.countryCount || 12) + '</strong><span>国家 / 地区</span></div>' +
      '<div class="hero__stat"><strong>' + (meta.sceneCount || SCENE_LIST.length) + '</strong><span>场景分类</span></div>' +
      '</div></div>' +
      '<a class="hero__feature" href="' + lutHref(hero.code) + '" aria-label="查看精选 LUT ' + attr(hero.title) + '">' +
      lutImage(hero, 'after', '', { eager: true, alt: hero.title }) +
      '<span class="hero__feature-body"><span>EDITOR’S PICK</span><strong>' + esc(hero.title) + '</strong><em>' + esc(hero.creatorName) + ' · ' + esc(styleLabel(hero.styleCode)) + '</em></span></a>' +
      '</section>' +
      '<div class="stat-strip reveal">' +
      '<div class="stat-strip__item"><strong>' + (meta.total || LUTS.length) + '</strong><span>款 LUT<br>全部本地镜像</span></div>' +
      '<div class="stat-strip__item"><strong>' + (meta.creatorCount || 57) + '</strong><span>位创作者<br>来自 12 个国家</span></div>' +
      '<div class="stat-strip__item"><strong>' + (meta.styleCount || 14) + '</strong><span>种照片 / 视频格调<br>从 V-Log 到黑白</span></div>' +
      '<div class="stat-strip__item"><strong>' + esc(meta.dateRange && meta.dateRange.max ? meta.dateRange.max.slice(0, 4) : '—') + '</strong><span>最新收录年份<br>' + esc(latestDate) + '</span></div>' +
      '</div>' +

      '<section class="section"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>四种看法</span><h2>从不同的入口，<br>走进同一套色彩。</h2><p>同一条目录，四种组织方式。你可以按视觉气质找，也可以按作者、时间或拍摄场景找。</p></div></div>' +
      '<div class="way-grid">' +
      wayCard({ num: '01', href: '#/styles', image: styleImage, title: '按照片格调', desc: 'V-Log、标准、自然、人像、风景、黑白……先选一种画面气质。', meta: (meta.styleCount || 14) + ' 种格调', linkLabel: '看格调', delay: 0 }) +
      wayCard({ num: '02', href: '#/countries', image: countryImage, title: '按国家 · 作者', desc: '从 12 个国家、57 位创作者出发，顺着作者的色彩偏好继续找。', meta: (meta.countryCount || 12) + ' 国 · ' + (meta.creatorCount || 57) + ' 位作者', linkLabel: '看作者', delay: 60 }) +
      wayCard({ num: '03', href: '#/timeline', image: latest[0] || hero, title: '按时间顺序', desc: '从 2024 年的第一批到最新的上架，沿着官方文件时间线浏览。', meta: (meta.dateRange && meta.dateRange.min ? meta.dateRange.min.slice(0, 4) : '2024') + ' — ' + (meta.dateRange && meta.dateRange.max ? meta.dateRange.max.slice(0, 4) : '2026'), linkLabel: '看时间线', delay: 120 }) +
      wayCard({ num: '04', href: '#/scenes', image: sceneImage, title: '按适合场景', desc: '海边、雪景、日落、夜景、人像、美食……从你明天要拍的东西开始。', meta: (meta.sceneCount || 18) + ' 类场景', linkLabel: '看场景', delay: 180 }) +
      '</div></section>' +

      '<section class="section"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>官方热门</span><h2>被下载最多的几款。</h2><p>按 LUMIX Lab 官方下载量排序，适合作为第一站。</p></div><a class="section-head__link" href="#/luts?sort=downloads-desc">按下载量浏览 <span class="arrow">→</span></a></div>' +
      cardGrid(top, { eager: true }) +
      '</section>' +

      '<section class="section"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>最近上架</span><h2>刚刚进入档案的颜色。</h2><p>时间取自官方 zip 内 .cube 文件的修改时间，按日期倒序排列。</p></div><a class="section-head__link" href="#/timeline">完整时间线 <span class="arrow">→</span></a></div>' +
      cardGrid(latest, {}) +
      '</section>' +

      '<section class="section section--tight"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>从场景出发</span><h2>明天要拍什么？</h2><p>场景标签由官方简介、标题与格调推断，点进去就是一组可以直接试用的 LUT。</p></div><a class="section-head__link" href="#/scenes">全部 ' + (meta.sceneCount || 18) + ' 类场景 <span class="arrow">→</span></a></div>' +
      '<div class="scene-chips reveal">' + SCENE_LIST.slice(0, 10).map(function (scene) {
        return '<a class="scene-chip" href="' + sceneHref(scene.id) + '">' + esc(scene.name) + ' <span>' + scene.count + '</span></a>';
      }).join('') + '</div>' +
      '</section>'
    );
  }

  /* ---------- Browse ---------- */

  function facetOptions(facet) {
    if (facet === 'style') {
      return (DATA.styles || []).map(function (style) {
        return { value: style.code, label: style.name, group: style.groupLabel };
      });
    }
    if (facet === 'country') {
      return (DATA.countries || [])
        .filter(function (country) { return country.count > 0; })
        .map(function (country) { return { value: country.code, label: country.code + ' ' + country.name }; });
    }
    return SCENE_LIST.map(function (scene) { return { value: scene.id, label: scene.name }; });
  }

  function facetPanel(facet, title) {
    var filters = browse.filters;
    var selected = filters[facet] || [];
    var counts = C.facetCounts(LUTS, filters, facet);
    var options = facetOptions(facet);
    var lastGroup = '';
    var rows = options.map(function (option) {
      var count = counts[option.value] || 0;
      var checked = selected.indexOf(option.value) >= 0;
      var disabled = count === 0 && !checked;
      var group = option.group && option.group !== lastGroup
        ? '<div class="facet__group">' + esc(option.group) + '</div>'
        : '';
      if (option.group) lastGroup = option.group;
      return group +
        '<label class="check' + (disabled ? ' is-zero' : '') + '">' +
        '<input type="checkbox" data-facet="' + attr(facet) + '" value="' + attr(option.value) + '"' +
        (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
        '<span class="check__box"></span><span class="check__label">' + esc(option.label) + '</span>' +
        '<span class="check__count" data-count-facet="' + attr(facet) + '" data-count-value="' + attr(option.value) + '">' + count + '</span>' +
        '</label>';
    }).join('');
    return (
      '<details class="facet" data-facet-panel="' + attr(facet) + '">' +
      '<summary><span>' + esc(title) + '</span><span class="facet__summary">' + (selected.length ? selected.length + ' 项' : '全部') + '</span></summary>' +
      '<div class="facet__menu">' + rows + '</div></details>'
    );
  }

  function genreTabs() {
    var counts = C.facetCounts(LUTS, browse.filters, 'genre');
    var total = (counts.movie || 0) + (counts.still || 0);
    var genre = browse.filters.genre;
    return (
      '<div class="genre-tabs" role="tablist" aria-label="题材">' +
      '<button class="genre-tab' + (!genre ? ' is-active' : '') + '" type="button" data-genre="" role="tab" aria-selected="' + (!genre) + '">全部 <span data-genre-count="">' + total + '</span></button>' +
      '<button class="genre-tab' + (genre === 'movie' ? ' is-active' : '') + '" type="button" data-genre="movie" role="tab" aria-selected="' + (genre === 'movie') + '">电影 <span data-genre-count="movie">' + (counts.movie || 0) + '</span></button>' +
      '<button class="genre-tab' + (genre === 'still' ? ' is-active' : '') + '" type="button" data-genre="still" role="tab" aria-selected="' + (genre === 'still') + '">照片 <span data-genre-count="still">' + (counts.still || 0) + '</span></button>' +
      '</div>'
    );
  }

  function sortSelect() {
    var options = [
      ['released-desc', '最新上架'],
      ['released-asc', '最早上架'],
      ['downloads-desc', '下载最多'],
      ['title-asc', '标题 A–Z'],
    ];
    return (
      '<select class="sort-select" id="sort-select" aria-label="排序方式">' +
      options.map(function (option) {
        return '<option value="' + option[0] + '"' + (browse.filters.sort === option[0] ? ' selected' : '') + '>' + option[1] + '</option>';
      }).join('') +
      '</select>'
    );
  }

  function browseMarkup() {
    return (
      '<section class="page page--browse">' +
      '<div class="browse-head reveal"><span class="eyebrow"><span class="dot"></span>全部档案</span>' +
      '<h1>找到下一款<br><em>属于你的色彩</em>。</h1>' +
      '<p class="lede">按关键词、题材、格调、国家或场景筛选。所有筛选都会写进地址栏，方便收藏和分享。</p>' +
      '<div class="browse-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m16.5 16.5 4 4"></path></svg><input id="browse-search" type="search" placeholder="搜索标题、作者、国家、场景、简介…" value="' + attr(browse.filters.q) + '" autocomplete="off" spellcheck="false" aria-label="搜索 LUT"></div></div>' +
      '<div class="browse-toolbar">' + genreTabs() +
      '<div class="browse-toolbar__right">' + sortSelect() +
      '<button class="mobile-filter" type="button" data-open-filters aria-label="打开筛选">筛选 <span class="arrow">→</span></button></div></div>' +
      '<div class="filter-bar" id="filter-bar">' +
      facetPanel('style', '格调') + facetPanel('country', '国家') + facetPanel('scene', '场景') +
      '</div>' +
      '<div class="active-filters" id="active-filters"></div>' +
      '<div class="browse-meta"><span id="result-count">共 <strong>0</strong> 款</span><span class="browse-meta__hint">facet 计数会随其他筛选变化</span></div>' +
      '<div id="results-grid"></div>' +
      '<div class="load-more-wrap"><button class="btn btn--ghost" id="load-more" type="button">加载更多</button></div>' +
      '</section>'
    );
  }

  function browseView(route) {
    var filters = C.parseQuery(route.query || '');
    browse = { filters: filters, visible: PAGE_SIZE, filtered: [] };
    app.innerHTML = browseMarkup();
    syncBrowse();
    initReveal();
    pageTitle('全部 LUT');
  }

  function updateFacetSummaries() {
    document.querySelectorAll('[data-facet-panel]').forEach(function (panel) {
      var key = panel.getAttribute('data-facet-panel');
      var count = (browse.filters[key] || []).length;
      var summary = panel.querySelector('.facet__summary');
      if (summary) summary.textContent = count ? count + ' 项' : '全部';
    });
  }

  function updateFacetCounts() {
    ['style', 'country', 'scene'].forEach(function (facet) {
      var counts = C.facetCounts(LUTS, browse.filters, facet);
      document.querySelectorAll('[data-count-facet="' + facet + '"]').forEach(function (el) {
        var value = el.getAttribute('data-count-value');
        var count = counts[value] || 0;
        el.textContent = count;
        var label = el.closest('.check');
        if (label) {
          var input = label.querySelector('input');
          var checked = input && input.checked;
          label.classList.toggle('is-zero', count === 0 && !checked);
          if (input) input.disabled = count === 0 && !checked;
        }
      });
    });
  }

  function updateGenreTabs() {
    var counts = C.facetCounts(LUTS, browse.filters, 'genre');
    var total = (counts.movie || 0) + (counts.still || 0);
    document.querySelectorAll('[data-genre-count]').forEach(function (el) {
      var key = el.getAttribute('data-genre-count') || '';
      el.textContent = key ? (counts[key] || 0) : total;
    });
    document.querySelectorAll('.genre-tab').forEach(function (tab) {
      var active = (tab.getAttribute('data-genre') || '') === (browse.filters.genre || '');
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
  }

  function chip(kind, label, value) {
    return (
      '<span class="filter-chip">' + esc(label) +
      '<button type="button" data-remove-filter="' + attr(kind) + '" data-value="' + attr(value) + '" aria-label="移除 ' + attr(label) + '">×</button></span>'
    );
  }

  function renderActiveFilters() {
    var el = document.getElementById('active-filters');
    if (!el) return;
    var f = browse.filters;
    var bits = [];
    if (f.q) bits.push(chip('q', '搜索：' + f.q, f.q));
    if (f.genre) bits.push(chip('genre', f.genre === 'movie' ? '电影' : '照片', f.genre));
    (f.style || []).forEach(function (code) { bits.push(chip('style', styleLabel(code), code)); });
    (f.country || []).forEach(function (code) { var c = countryOf(code); bits.push(chip('country', c.name, code)); });
    (f.scene || []).forEach(function (id) { bits.push(chip('scene', sceneOf(id).name, id)); });
    if (f.creator) {
      var creator = CREATOR_BY_CODE.get(f.creator);
      bits.push(chip('creator', creator ? creator.name : f.creator, f.creator));
    }
    el.innerHTML = bits.length
      ? bits.join('') + '<button class="clear-filters" type="button" data-clear-filters>清除全部</button>'
      : '<span class="faint small">未启用筛选 · 显示全部</span>';
  }

  function renderResults() {
    var grid = document.getElementById('results-grid');
    if (!grid) return;
    var visible = browse.filtered.slice(0, browse.visible);
    grid.innerHTML = visible.length
      ? '<div class="lut-grid">' + visible.map(function (lut, index) { return card(lut, { index: index, eager: index < 4 }); }).join('') + '</div>'
      : emptyState('没有找到匹配的 LUT', '试试更短的关键词，或清除一部分筛选条件。');
    var more = document.getElementById('load-more');
    if (more) {
      var remaining = browse.filtered.length - visible.length;
      more.hidden = remaining <= 0;
      more.textContent = '加载更多 · 还有 ' + remaining + ' 款';
    }
    var count = document.getElementById('result-count');
    if (count) {
      count.innerHTML = '共 <strong>' + C.formatNumber(browse.filtered.length) + '</strong> 款' +
        (browse.filters.q ? ' · 搜索「' + esc(browse.filters.q) + '」' : '');
    }
    initReveal();
  }

  function syncBrowse() {
    if (!browse) return;
    var f = browse.filters;
    ['style', 'country', 'scene'].forEach(function (key) {
      if (!Array.isArray(f[key])) f[key] = [];
    });
    var filtered = C.filterLuts(LUTS, f);
    browse.filtered = C.sortLuts(filtered, f.sort);

    document.querySelectorAll('[data-facet]').forEach(function (input) {
      var facet = input.getAttribute('data-facet');
      input.checked = (f[facet] || []).indexOf(input.value) >= 0;
    });

    updateGenreTabs();
    updateFacetCounts();
    updateFacetSummaries();
    renderActiveFilters();
    renderResults();

    var query = C.buildQuery(f);
    var next = '#/luts' + query;
    try {
      if (location.hash !== next) history.replaceState(null, '', next);
    } catch (error) {
      /* file:// in some browsers refuses replaceState; the page still works. */
    }

    var filterButton = document.querySelector('[data-open-filters]');
    if (filterButton) filterButton.innerHTML = '筛选 <span class="arrow">→</span>' + (browse.filtered.length ? ' ' + browse.filtered.length : '');
    var dialog = document.getElementById('filter-dialog');
    if (dialog && dialog.open) {
      var submit = dialog.querySelector('[data-close-filters].btn');
      if (submit) submit.textContent = '查看 ' + browse.filtered.length + ' 款';
    }
  }

  function toggleFacet(facet, value, checked) {
    if (!browse) return;
    var set = new Set(browse.filters[facet] || []);
    if (checked) set.add(value);
    else set.delete(value);
    browse.filters[facet] = [...set];
    browse.visible = PAGE_SIZE;
    syncBrowse();
  }

  function removeFilter(kind, value) {
    if (!browse) return;
    if (kind === 'q') browse.filters.q = '';
    else if (kind === 'genre') browse.filters.genre = '';
    else if (kind === 'creator') browse.filters.creator = '';
    else if (Array.isArray(browse.filters[kind])) {
      browse.filters[kind] = browse.filters[kind].filter(function (item) { return item !== value; });
    }
    browse.visible = PAGE_SIZE;
    syncBrowse();
  }

  function clearFilters() {
    if (!browse) return;
    var sort = browse.filters.sort;
    browse.filters = { q: '', genre: '', style: [], country: [], scene: [], creator: '', sort: sort };
    browse.visible = PAGE_SIZE;
    syncBrowse();
  }

  function openFilterDialog() {
    if (!browse) return;
    var bar = document.getElementById('filter-bar');
    if (!bar) return;
    var dialog = document.getElementById('filter-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'filter-dialog';
      dialog.className = 'filter-dialog';
      dialog.addEventListener('cancel', function () { dialog.close(); });
      dialog.addEventListener('click', function (event) { if (event.target === dialog) dialog.close(); });
      document.body.appendChild(dialog);
    }
    dialog.innerHTML =
      '<div class="filter-dialog__head"><strong>筛选</strong><button type="button" data-close-filters>关闭</button></div>' +
      '<div class="filter-dialog__body">' + bar.innerHTML + '</div>' +
      '<div class="filter-dialog__foot"><button class="btn btn--ghost" type="button" data-clear-filters>清除全部</button>' +
      '<button class="btn btn--primary" type="button" data-close-filters>查看 ' + browse.filtered.length + ' 款</button></div>';
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeFilterDialog() {
    var dialog = document.getElementById('filter-dialog');
    if (dialog && dialog.open) dialog.close();
    else if (dialog) dialog.removeAttribute('open');
  }

  /* ---------- Detail ---------- */

  function compareMarkup(lut) {
    if (!lut.after && !lut.afterRemote) {
      return '<div class="compare compare--single">' + (lut.before ? lutImage(lut, 'before', 'compare__img', { eager: true }) : '<div class="media-placeholder">暂无样张</div>') + '</div>';
    }
    if (!lut.before && !lut.beforeRemote) {
      return (
        '<div class="compare compare--single">' +
        lutImage(lut, 'after', 'compare__img compare__after', { eager: true }) +
        '<div class="compare__labels"><span>LUT 效果</span><span>官方样张</span></div></div>'
      );
    }
    return (
      '<div class="compare" id="compare" data-code="' + attr(lut.code) + '" style="--pos:50%">' +
      lutImage(lut, 'after', 'compare__img compare__after', { eager: true, alt: lut.title + ' LUT 效果' }) +
      lutImage(lut, 'before', 'compare__img compare__before', { eager: true, alt: lut.title + ' 原图' }) +
      '<div class="compare__divider"></div>' +
      '<button class="compare__handle" id="compare-handle" type="button" role="slider" aria-label="对比原图与 LUT 效果" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><span></span></button>' +
      '<div class="compare__labels"><span>LUT 效果</span><span>原图</span></div>' +
      '<button class="compare__full" type="button" data-fullscreen aria-label="全屏查看对比"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M8 21H3v-5m13 5h5v-5"></path></svg></button>' +
      '</div>' +
      '<div class="compare__hint">拖动滑块对比 · 键盘 ← → 微调</div>'
    );
  }

  function detailView(code) {
    var lut = code && LUT_BY_CODE.get(code);
    if (!lut) return notFoundView('没有找到这款 LUT', '地址里的编号可能不完整，回到全部档案再找一次。');
    var creator = creatorOf(lut);
    var country = countryOf(lut.countryCode);
    var related = C.relatedLuts(LUTS, lut, 4);
    var style = STYLE_BY_CODE.get(lut.styleCode);
    var genreName = lut.genreName || (lut.genreCode === 'movie' ? '电影' : '照片');
    pageTitle(lut.title);

    return (
      '<section class="page page--detail">' +
      '<nav class="breadcrumb" aria-label="面包屑"><a href="#/">首页</a><span>/</span><a href="#/luts">全部 LUT</a><span>/</span><span>' + esc(lut.title) + '</span></nav>' +
      '<div class="detail-hero">' +
      '<div class="detail-copy">' +
      '<span class="eyebrow"><span class="dot"></span>' + esc(genreName) + ' / ' + esc(style ? style.name : '未分类') + '</span>' +
      '<h1>' + esc(lut.title) + '</h1>' +
      '<div class="detail-byline">' +
      avatar(creator, 'avatar--sm') +
      '<a href="' + creatorHref(creator.code) + '">' + esc(creator.name) + '</a><span>·</span>' +
      '<a href="' + countryHref(lut.countryCode) + '">' + esc(country.code) + ' ' + esc(country.name) + '</a><span>·</span>' +
      '<span>' + esc(C.formatDate(lut.releasedAt)) + '</span>' +
      '</div>' +
      '<p class="detail-overview">' + (lut.overview ? esc(lut.overview) : '官方暂未提供这款 LUT 的简介。') + '</p>' +
      '<div class="detail-tags">' +
      '<a class="tag tag--style" href="' + styleHref(lut.styleCode) + '">' + esc(styleLabel(lut.styleCode)) + '</a>' +
      (lut.sceneIds || []).map(function (id) { return '<a class="tag tag--scene" href="' + sceneHref(id) + '">' + esc(sceneOf(id).name) + '</a>'; }).join('') +
      '</div>' +
      '<div class="detail-actions">' + downloadButton(lut) +
      '<button class="btn btn--ghost" type="button" data-copy-url>复制链接</button>' +
      '<a class="btn btn--ghost" href="' + styleHref(lut.styleCode) + '">同格调 <span class="arrow">→</span></a>' +
      '</div>' +
      '<div class="detail-note"><h3>关于这款 LUT</h3><p>这里保存的是官方下载包中的 grid33 版本，可直接导入 LUMIX Lab。发布日期取自 zip 内 .cube 文件的时间戳，可能与实际上线日相差 1–2 天。</p></div>' +
      '</div>' +
      '<div>' + compareMarkup(lut) +
      '<div class="detail-note" style="margin-top:14px"><h3>文件信息</h3><p>' + (lut.zipEntry ? 'zip 内文件：' + esc(lut.zipEntry) : '官方 zip 尚未镜像') + '<br>' + (lut.zip ? '本地文件：' + esc(lut.zip) + ' · ' + esc(C.formatBytes(lut.zipBytes)) : '') + '</p>' +
      (lut.zip ? '<h3 style="margin-top:16px">下载线路</h3><p>下载按钮会自动切换线路。如果一直失败，可直接尝试：' + manualDownloadLinks(lut) + '<br>微信等内置浏览器无法下载时，请点右上角「…」→「在浏览器打开」。</p>' : '') +
      '</div>' +
      '</div></div>' +
      '<div class="detail-meta">' +
      '<dl class="meta-list">' +
      '<div class="meta-row"><dt>格调</dt><dd><a href="' + styleHref(lut.styleCode) + '">' + esc(styleLabel(lut.styleCode)) + '</a></dd></div>' +
      '<div class="meta-row"><dt>题材</dt><dd>' + esc(genreName) + '</dd></div>' +
      '<div class="meta-row"><dt>作者</dt><dd><a href="' + creatorHref(creator.code) + '">' + esc(creator.name) + '</a></dd></div>' +
      '<div class="meta-row"><dt>国家</dt><dd><a href="' + countryHref(lut.countryCode) + '">' + esc(country.name) + '</a></dd></div>' +
      '<div class="meta-row"><dt>下载</dt><dd>' + esc(C.formatNumber(lut.downloads)) + ' 次</dd></div>' +
      '<div class="meta-row"><dt>收录日期</dt><dd>' + esc(C.formatDate(lut.releasedAt)) + '</dd></div>' +
      '<div class="meta-row"><dt>文件</dt><dd>' + (lut.zipEntry ? esc(lut.zipEntry) + ' · ' + esc(C.formatBytes(lut.zipBytes)) : '未镜像') + '</dd></div>' +
      '<div class="meta-row"><dt>编号</dt><dd class="mono">' + esc(lut.code) + '</dd></div>' +
      '</dl>' +
      '<div><div class="detail-note"><h3>适合场景</h3><p>' + (lut.sceneIds || []).map(function (id) { return sceneOf(id).name; }).join(' · ') + '</p></div>' +
      '<div class="detail-note" style="margin-top:10px"><h3>继续探索</h3><p><a href="' + styleHref(lut.styleCode) + '">同格调的 LUT</a> · <a href="' + creatorHref(creator.code) + '">' + esc(creator.name) + ' 的其他作品</a> · <a href="#/scenes">按场景浏览</a></p></div></div>' +
      '</div>' +
      (related.length
        ? '<section class="related"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>继续看</span><h2>相似的颜色。</h2></div><a class="section-head__link" href="#/luts?style=' + encodeURIComponent(lut.styleCode) + '">更多同格调 <span class="arrow">→</span></a></div>' + cardGrid(related, {}) + '</section>'
        : '') +
      '<div class="detail-sticky">' + downloadButton(lut) + '<a class="btn btn--ghost" href="' + styleHref(lut.styleCode) + '">同格调</a></div>' +
      '</section>'
    );
  }

  function setComparePosition(element, handle, percent) {
    var value = Math.max(0, Math.min(100, percent));
    element.style.setProperty('--pos', value + '%');
    if (handle) handle.setAttribute('aria-valuenow', String(Math.round(value)));
  }

  function initCompare() {
    var element = document.getElementById('compare');
    if (!element) return;
    var handle = document.getElementById('compare-handle');
    var before = element.querySelector('.compare__before');
    if (!before || !handle) return;
    var dragging = false;

    function fromClientX(clientX) {
      var rect = element.getBoundingClientRect();
      if (!rect.width) return;
      setComparePosition(element, handle, ((clientX - rect.left) / rect.width) * 100);
    }

    element.addEventListener('pointerdown', function (event) {
      if (event.button !== 0) return;
      if (event.target.closest('[data-fullscreen]')) return;
      dragging = true;
      element.setPointerCapture(event.pointerId);
      fromClientX(event.clientX);
      event.preventDefault();
    });

    element.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      fromClientX(event.clientX);
    });

    function endDrag(event) {
      if (!dragging) return;
      dragging = false;
      if (element.hasPointerCapture && element.hasPointerCapture(event.pointerId)) {
        element.releasePointerCapture(event.pointerId);
      }
    }

    element.addEventListener('pointerup', endDrag);
    element.addEventListener('pointercancel', endDrag);

    handle.addEventListener('keydown', function (event) {
      var current = Number(handle.getAttribute('aria-valuenow')) || 50;
      if (event.key === 'ArrowLeft') { event.preventDefault(); setComparePosition(element, handle, current - 2); }
      else if (event.key === 'ArrowRight') { event.preventDefault(); setComparePosition(element, handle, current + 2); }
      else if (event.key === 'Home') { event.preventDefault(); setComparePosition(element, handle, 0); }
      else if (event.key === 'End') { event.preventDefault(); setComparePosition(element, handle, 100); }
    });
  }

  /* ---------- Styles ---------- */

  function styleCard(style, index) {
    var samples = (style.samples || []).map(function (code) { return LUT_BY_CODE.get(code); }).filter(Boolean);
    var images = samples.length ? samples : [LUT_BY_CODE.get(style.coverCode)].filter(Boolean);
    var mosaic = images.slice(0, 4).map(function (lut) {
      return cardImage(lut, '', { alt: style.name + ' 样张' });
    }).join('');
    if (!mosaic) mosaic = '<div class="media-placeholder">' + esc(style.name) + '</div>';
    return (
      '<a class="style-card reveal" href="' + styleHref(style.code) + '" style="--reveal-delay:' + Math.min(index, 8) * 35 + 'ms">' +
      '<span class="style-card__mosaic style-card__mosaic--' + Math.min(images.length, 4) + '">' + mosaic + '</span>' +
      '<div class="style-card__body"><div><span class="style-card__index">' + String(index + 1).padStart(2, '0') + ' / ' + esc(style.en) + '</span>' +
      '<h3>' + esc(style.name) + '</h3><p>' + esc(style.description) + '</p></div>' +
      '<div class="style-card__foot"><span><strong>' + style.count + '</strong> 款</span><span>查看 →</span></div></div></a>'
    );
  }

  function stylesView() {
    var groups = {};
    (DATA.styles || []).forEach(function (style) {
      if (!groups[style.group]) groups[style.group] = [];
      groups[style.group].push(style);
    });
    var order = ['photo', 'video'];
    var groupLabels = { photo: '照片格调', video: '视频格调' };
    var total = (DATA.styles || []).reduce(function (sum, style) { return sum + style.count; }, 0);
    pageTitle('照片格调');
    return (
      '<section class="page">' +
      '<div class="page-head reveal"><span class="eyebrow"><span class="dot"></span>按照片格调</span>' +
      '<h1>先选一种<br><em>画面气质</em>。</h1>' +
      '<p class="lede">LUMIX Lab 的每款 LUT 都基于一种照片格调制作。照片格调适合直接出片，视频格调为后期保留空间；黑白格调单独成组。</p></div>' +
      '<div class="stat-strip reveal"><div class="stat-strip__item"><strong>' + (DATA.styles || []).length + '</strong><span>种格调</span></div>' +
      '<div class="stat-strip__item"><strong>' + (groups.photo || []).length + '</strong><span>照片格调</span></div>' +
      '<div class="stat-strip__item"><strong>' + (groups.video || []).length + '</strong><span>视频格调</span></div>' +
      '<div class="stat-strip__item"><strong>' + total + '</strong><span>款 LUT</span></div></div>' +
      order.map(function (group) {
        var styles = groups[group];
        if (!styles || !styles.length) return '';
        return '<section class="style-group"><div class="style-group__head reveal"><h2>' + groupLabels[group] + '</h2><span>' + styles.length + ' 种 · ' + styles.reduce(function (sum, style) { return sum + style.count; }, 0) + ' 款</span></div>' +
          '<div class="style-grid">' + styles.map(styleCard).join('') + '</div></section>';
      }).join('') +
      '</section>'
    );
  }

  /* ---------- Countries / creators ---------- */

  function countryCard(country, index) {
    var cover = LUT_BY_CODE.get(country.coverCode);
    return (
      '<a class="country-card reveal" href="' + countryHref(country.code) + '" style="--reveal-delay:' + Math.min(index, 8) * 30 + 'ms">' +
      '<span class="country-card__media">' +
      (cover ? lutImage(cover, 'after', '', { alt: country.name + ' 样张' }) : '<span class="media-placeholder">' + esc(country.name) + '</span>') +
      '</span><div class="country-card__body"><span class="country-card__flag">' + esc(country.code) + '</span>' +
      '<h3>' + esc(country.name) + '</h3><p>' + country.creatorCount + ' 位创作者</p>' +
      '<span class="country-card__count">' + country.count + ' 款 →</span></div></a>'
    );
  }

  function creatorCard(creator) {
    return (
      '<a class="creator-card" href="' + creatorHref(creator.code) + '">' +
      avatar(creator, 'avatar--sm') +
      '<span class="creator-card__info"><span class="creator-card__name">' + esc(creator.name) + '</span>' +
      '<span class="creator-card__meta">' + esc((creator.styles || []).map(function (style) { return style.name; }).join(' · ')) + '</span></span>' +
      '<span class="creator-card__count">' + creator.lutCount + '</span></a>'
    );
  }

  function countriesView() {
    var countries = (DATA.countries || []).filter(function (country) { return country.count > 0; });
    var creators = (DATA.creators || []).slice();
    var groups = new Map();
    creators.forEach(function (creator) {
      if (!groups.has(creator.countryCode)) groups.set(creator.countryCode, []);
      groups.get(creator.countryCode).push(creator);
    });
    pageTitle('国家与作者');
    return (
      '<section class="page">' +
      '<div class="page-head reveal"><span class="eyebrow"><span class="dot"></span>按国家 · 作者</span>' +
      '<h1>颜色也有<br><em>来处</em>。</h1>' +
      '<p class="lede">LUMIX Lab 的创作者分布在 12 个国家与地区。国家归属来自官方社区的国家筛选，作者目录按国家分组；点击任意作者，可以查看他的全部 LUT。</p></div>' +
      '<div class="country-grid">' + countries.map(countryCard).join('') + '</div>' +
      '<section class="creator-section"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>作者目录</span><h2>' + creators.length + ' 位创作者。</h2><p>按国家分组，组内按 LUT 数量排序。头像与名字来自官方社区目录。</p></div><a class="section-head__link" href="#/luts">直接浏览全部 <span class="arrow">→</span></a></div>' +
      countries.map(function (country) {
        var list = (groups.get(country.code) || []).slice().sort(function (a, b) { return b.lutCount - a.lutCount || a.name.localeCompare(b.name, 'zh'); });
        if (!list.length) return '';
        return '<div class="creator-group"><div class="creator-group__head"><h3><span>' + esc(country.code) + '</span> ' + esc(country.name) + '</h3><span>' + list.length + ' 位 · ' + list.reduce(function (sum, creator) { return sum + creator.lutCount; }, 0) + ' 款</span></div>' +
          '<div class="creator-grid">' + list.map(creatorCard).join('') + '</div></div>';
      }).join('') +
      '</section></section>'
    );
  }

  function creatorView(code) {
    var creator = CREATOR_BY_CODE.get(code);
    if (!creator) return notFoundView('没有找到这位创作者', '作者编号可能不对，回到国家与作者页再找一次。');
    var luts = LUTS.filter(function (lut) { return lut.creatorCode === creator.code; });
    luts = C.sortLuts(luts, 'downloads-desc');
    var country = countryOf(creator.countryCode);
    var counts = {};
    luts.forEach(function (lut) { counts[lut.styleCode] = (counts[lut.styleCode] || 0) + 1; });
    var max = Math.max.apply(null, [1].concat(Object.values(counts)));
    pageTitle(creator.name);
    return (
      '<section class="page">' +
      '<div class="creator-hero"><div class="creator-hero__avatar">' + avatar(creator) + '</div>' +
      '<div class="creator-hero__copy"><span class="eyebrow"><span class="dot"></span>' + esc(country.name) + ' · 创作者</span>' +
      '<h1>' + esc(creator.name) + '</h1>' +
      '<div class="creator-hero__meta"><a href="' + countryHref(country.code) + '">' + esc(country.code) + ' ' + esc(country.name) + '</a><span>·</span><span>' + esc(creator.code) + '</span><span>·</span><span>最近更新 ' + esc(creator.latest ? C.formatDate(creator.latest) : '未知') + '</span></div></div>' +
      '<div class="creator-hero__stats"><div class="creator-hero__stat"><strong>' + creator.lutCount + '</strong><span>款 LUT</span></div>' +
      '<div class="creator-hero__stat"><strong>' + compactNumber(creator.downloads) + '</strong><span>累计下载</span></div>' +
      '<div class="creator-hero__stat"><strong>' + (creator.styleCodes || []).length + '</strong><span>种格调</span></div></div></div>' +
      '<div class="distribution"><div class="distribution__row"><span class="distribution__label">格调分布</span><span></span><span class="distribution__value">' + luts.length + '</span></div>' +
      Object.entries(counts).sort(function (a, b) { return b[1] - a[1]; }).map(function (entry) {
        return '<div class="distribution__row"><span class="distribution__label">' + esc(styleLabel(entry[0])) + '</span>' +
          '<span class="distribution__track"><span class="distribution__bar" style="width:' + Math.max(4, (entry[1] / max) * 100) + '%"></span></span>' +
          '<span class="distribution__value">' + entry[1] + '</span></div>';
      }).join('') + '</div>' +
      '<section class="related"><div class="section-head reveal"><div class="section-head__copy"><span class="eyebrow"><span class="dot"></span>全部作品</span><h2>' + luts.length + ' 款 LUT。</h2></div><a class="section-head__link" href="' + countryHref(country.code) + '">同国家的作者 <span class="arrow">→</span></a></div>' +
      cardGrid(luts, { eager: true }) + '</section></section>'
    );
  }

  /* ---------- Timeline ---------- */

  function timelineYear(lut) {
    return lut.releasedAt ? lut.releasedAt.slice(0, 4) : 'unknown';
  }

  function timelineMonth(lut) {
    return lut.releasedAt ? lut.releasedAt.slice(5, 7) : 'unknown';
  }

  function timelineItem(lut) {
    var creator = creatorOf(lut);
    var country = countryOf(lut.countryCode);
    return (
      '<a class="timeline-item" href="' + lutHref(lut.code) + '">' +
      '<span class="timeline-item__date">' + (lut.releasedAt ? esc(lut.releasedAt.slice(5).replace('-', '.')) : '未知') + '</span>' +
      '<span class="timeline-item__thumb">' + cardImage(lut, '', { alt: lut.title }) + '</span>' +
      '<div class="timeline-item__body"><h3>' + esc(lut.title) + '</h3><p>' + esc(creator.name) + ' · ' + esc(styleLabel(lut.styleCode)) + ' · ' + esc(country.name) + '</p></div>' +
      '<span class="timeline-item__arrow">→</span></a>'
    );
  }

  function timelineView(route) {
    var params = route.params;
    var year = params.get('year') || 'all';
    var order = params.get('order') === 'asc' ? 'asc' : 'desc';
    var yearCounts = {};
    LUTS.forEach(function (lut) {
      var y = timelineYear(lut);
      yearCounts[y] = (yearCounts[y] || 0) + 1;
    });
    var years = Object.keys(yearCounts).filter(function (y) { return y !== 'unknown'; }).sort().reverse();
    if (year !== 'all' && years.indexOf(year) < 0) year = 'all';
    var selected = LUTS.filter(function (lut) { return year === 'all' || timelineYear(lut) === year; });
    var sorted = C.sortLuts(selected, order === 'asc' ? 'released-asc' : 'released-desc');
    var groups = new Map();
    sorted.forEach(function (lut) {
      var y = timelineYear(lut);
      var key = y + '-' + timelineMonth(lut);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(lut);
    });

    pageTitle('时间线');
    var tabs = ['<a class="year-tab' + (year === 'all' ? ' is-active' : '') + '" href="#/timeline?order=' + order + '">全部<span>' + LUTS.length + '</span></a>']
      .concat(years.map(function (y) {
        return '<a class="year-tab' + (year === y ? ' is-active' : '') + '" href="#/timeline?year=' + y + '&order=' + order + '">' + y + '<span>' + yearCounts[y] + '</span></a>';
      })).join('');

    var content = [];
    var currentYear = null;
    groups.forEach(function (luts, key) {
      var parts = key.split('-');
      var y = parts[0];
      var m = parts[1];
      if (y !== currentYear) {
        if (currentYear !== null) content.push('</div>');
        currentYear = y;
        content.push('<section class="timeline-year"><div class="timeline-year__head"><h2>' + (y === 'unknown' ? '日期未知' : y) + '</h2><span>' + luts.length + ' 款</span></div>');
      }
      content.push('<div class="timeline-month"><div class="timeline-month__head"><span>' + (m === 'unknown' ? '文件时间缺失' : m + ' 月') + '</span><span>' + luts.length + ' 款</span></div>');
      content.push(luts.map(timelineItem).join(''));
      content.push('</div>');
    });
    if (currentYear !== null) content.push('</div>');

    return (
      '<section class="page">' +
      '<div class="page-head reveal"><span class="eyebrow"><span class="dot"></span>按时间顺序</span>' +
      '<h1>一条从 2024 年<br>走到<em>现在</em>的线。</h1>' +
      '<p class="lede">官方接口没有发布日期，时间线取自每款 LUT 官方 zip 内 .cube 文件的修改时间。它通常接近上线日，但可能与实际发布相差 1–2 天。</p></div>' +
      '<div class="timeline-toolbar reveal"><div class="year-tabs">' + tabs + '</div>' +
      '<a class="btn btn--small btn--ghost" href="#/timeline?year=' + year + '&order=' + (order === 'desc' ? 'asc' : 'desc') + '">' + (order === 'desc' ? '从早到晚 ↑' : '从晚到早 ↓') + '</a></div>' +
      (sorted.length ? content.join('') : emptyState('这段时间还没有收录', '换一个年份，或回到全部。')) +
      '</section>'
    );
  }

  /* ---------- Scenes ---------- */

  /* 场景卡封面：官方样张并不总与场景字面一致，这里按画面内容人工挑选。 */
  var SCENE_COVERS = {
    cinema: 'lut_0083',
    portrait: 'lut_0195',
    retro: 'lut_0168',
    landscape: 'lut_0201',
    daily: 'lut_0205',
    street: 'lut_0170',
    travel: 'lut_0173',
    night: 'lut_0114',
    indoor: 'lut_0184',
    mono: 'lut_0176',
    seascape: 'lut_0122',
    sunset: 'lut_0123',
    architecture: 'lut_0086',
    snow: 'lut_0206',
    food: 'lut_0157',
    stage: 'lut_0154',
    flowers: 'lut_0028',
    wedding: 'lut_0072'
  };

  function sceneCard(scene, index) {
    var cover = LUT_BY_CODE.get(SCENE_COVERS[scene.id] || scene.coverCode);
    return (
      '<a class="scene-card reveal" href="' + sceneHref(scene.id) + '" style="--reveal-delay:' + Math.min(index, 8) * 30 + 'ms">' +
      '<span class="scene-card__media">' +
      (cover ? cardImage(cover, '', { alt: scene.name + ' 样张' }) : '<span class="media-placeholder">' + esc(scene.name) + '</span>') +
      '</span><div class="scene-card__body"><span class="scene-card__num">' + String(index + 1).padStart(2, '0') + ' / SCENE</span>' +
      '<h3>' + esc(scene.name) + '</h3><p>' + esc(scene.description) + '</p>' +
      '<div class="scene-card__foot"><span>' + scene.count + ' 款 LUT</span><span>查看 →</span></div></div></a>'
    );
  }

  function scenesView() {
    pageTitle('适合场景');
    return (
      '<section class="page">' +
      '<div class="page-head reveal"><span class="eyebrow"><span class="dot"></span>按适合场景</span>' +
      '<h1>先想场景，<br>再选<em>颜色</em>。</h1>' +
      '<p class="lede">官方没有场景字段。这里根据每款 LUT 的中文简介、标题与格调推断出 18 类使用场景；一款 LUT 最多归入 5 类。点进任意场景，就是一组可以直接试用的候选。</p></div>' +
      '<div class="scene-grid">' + SCENE_LIST.map(sceneCard).join('') + '</div>' +
      '</section>'
    );
  }

  /* ---------- About ---------- */

  function aboutView() {
    var meta = DATA.meta || {};
    pageTitle('关于这个档案');
    return (
      '<section class="page">' +
      '<div class="page-head reveal"><span class="eyebrow"><span class="dot"></span>关于</span>' +
      '<h1>一个只属于自己的<br><em>色彩档案</em>。</h1>' +
      '<p class="lede">这不是 LUMIX 官方站点，而是一个个人使用的本地镜像：把 LUMIX Lab 社区里的创作者 LUT、官方前后样张、简介与文件收进同一个可以离线打开的目录。</p></div>' +
      '<div class="about-grid">' +
      '<div class="prose reveal">' +
      '<h2>数据从哪里来</h2>' +
      '<p>目录、标题、作者、头像、样张与简介来自 LUMIX Lab 官方公开接口的构建时快照。接口本身没有开放 CORS，所以不能在你的浏览器里实时请求；页面读取的是构建脚本写入的 <code>assets/js/data/luts.js</code>。</p>' +
      '<h2>时间是怎么来的</h2>' +
      '<p>官方接口没有发布日期。构建时下载每款 LUT 的官方 grid33 zip，读取其中 <code>.cube</code> 文件的修改时间作为 <code>releasedAt</code>；没有文件或时间异常时标记为“日期未知”。因此时间线适合看批次与先后，不适合当作精确的上线公告。</p>' +
      '<h2>场景是怎么来的</h2>' +
      '<p>场景不是官方字段。构建脚本用中文简介与标题做关键词打分，再叠加格调规则：黑白格调归入“黑白 / 单色”，人像格调归入“人像 / 肤色”，风景格调归入“风景 / 自然”，视频格调补足“电影 / 视频”。每款最多 5 类，无法判断时落到“日常 / 通用”。少数手动修正放在 <code>scripts/scenes.overrides.json</code>。</p>' +
      '<h2>怎么重新构建</h2>' +
      '<div class="build-box"><b>node scripts/build-data.mjs</b>\n<b>node scripts/test-core.mjs</b>\n<b>node scripts/validate-data.mjs</b></div>' +
      '<p>构建脚本会缓存列表与详情到 <code>.cache/</code>，已下载的图片与 zip 会跳过。加 <code>--force</code> 可以强制重新抓取元数据；<code>--skip-images</code> / <code>--skip-files</code> 只用于调试。</p>' +
      '<h2>边界</h2>' +
      '<p>这是个人收藏用途的静态副本。LUT 文件、样张与简介的版权归 Panasonic 与各创作者所有；如果官方目录更新，重新运行构建脚本即可同步。</p>' +
      '</div>' +
      '<div class="about-facts reveal">' +
      '<div class="fact-card"><span>LUT</span><strong>' + (meta.total || LUTS.length) + '</strong></div>' +
      '<div class="fact-card"><span>创作者</span><strong>' + (meta.creatorCount || 0) + '</strong></div>' +
      '<div class="fact-card"><span>国家 / 地区</span><strong>' + (meta.countryCount || 0) + '</strong></div>' +
      '<div class="fact-card"><span>格调</span><strong>' + (meta.styleCount || 0) + '</strong></div>' +
      '<div class="fact-card"><span>场景</span><strong>' + (meta.sceneCount || 0) + '</strong></div>' +
      '<div class="fact-card"><span>日期范围</span><strong class="mono" style="font-size:13px">' + esc(meta.dateRange && meta.dateRange.min ? meta.dateRange.min + ' → ' + meta.dateRange.max : '待补全') + '</strong></div>' +
      '<div class="fact-card"><span>本地 zip</span><strong>' + (meta.withZip || 0) + '</strong></div>' +
      '<div class="fact-card"><span>构建快照</span><strong class="mono" style="font-size:13px">' + esc(formatBuildDate(meta.generatedAt)) + '</strong></div>' +
      '</div></div></section>'
    );
  }

  /* ---------- Not found ---------- */

  function notFoundView(title, description) {
    pageTitle(title || '没有找到');
    return (
      '<section class="page"><div class="empty-state" style="min-height:52vh"><span class="eyebrow"><span class="dot"></span>404</span>' +
      '<h3>' + esc(title || '没有找到这个页面') + '</h3><p>' + esc(description || '地址可能不完整，回到首页重新开始。') + '</p>' +
      '<a class="btn btn--primary" href="#/">回到首页 <span class="arrow">→</span></a></div></section>'
    );
  }

  /* ---------- Routing ---------- */

  function parseRoute() {
    var raw = (location.hash || '#/').replace(/^#/, '') || '/';
    var question = raw.indexOf('?');
    var pathname = question >= 0 ? raw.slice(0, question) : raw;
    var query = question >= 0 ? raw.slice(question + 1) : '';
    return {
      raw: raw,
      pathname: pathname,
      query: query,
      segments: pathname.split('/').filter(Boolean),
      params: new URLSearchParams(query),
    };
  }

  function navigate(path) {
    var hash = '#' + (path.charAt(0) === '/' ? path : '/' + path);
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  function render() {
    var route = parseRoute();
    currentRoute = route;
    var top = route.segments[0] || '';
    var html = '';

    if (!top) {
      html = homeView();
      pageTitle('');
    } else if (top === 'luts') {
      browseView(route);
      updateNav('luts');
      closeMenu();
      return;
    } else if (top === 'lut') {
      html = detailView(route.segments[1]);
      pageTitle(route.segments[1] ? (LUT_BY_CODE.get(route.segments[1]) || {}).title : '');
    } else if (top === 'styles') {
      html = stylesView();
    } else if (top === 'countries') {
      html = countriesView();
    } else if (top === 'creator') {
      var creator = CREATOR_BY_CODE.get(route.segments[1]);
      html = creatorView(route.segments[1]);
      pageTitle(creator ? creator.name : '创作者');
    } else if (top === 'timeline') {
      html = timelineView(route);
    } else if (top === 'scenes') {
      html = scenesView();
    } else if (top === 'about') {
      html = aboutView();
    } else {
      html = notFoundView('没有找到这个页面', '地址可能不完整，回到首页重新开始。');
    }

    app.innerHTML = html;
    updateNav(top);
    closeMenu();
    initReveal();
    if (top === 'lut') initCompare();
    window.scrollTo(0, 0);
  }

  /* ---------- Reveal ---------- */

  function initReveal() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }
    if (!('IntersectionObserver' in window)) {
      document.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }
    if (revealObserver) revealObserver.disconnect();
    revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -7% 0px', threshold: 0.04 });
    document.querySelectorAll('.reveal:not(.is-visible)').forEach(function (el) { revealObserver.observe(el); });
  }

  /* ---------- Clipboard / toast ---------- */

  function toast(message, duration) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(function () { toastEl.classList.remove('is-visible'); }, duration || 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
    area.remove();
    return ok;
  }

  /* ---------- Events ---------- */

  function toggleMenu() {
    var nav = document.getElementById('site-nav');
    var button = document.querySelector('[data-toggle-menu]');
    if (!nav) return;
    var open = nav.classList.toggle('is-open');
    if (button) button.setAttribute('aria-expanded', String(open));
  }

  document.addEventListener('click', function (event) {
    var target = event.target;

    var downloadTrigger = target.closest('[data-download]');
    if (downloadTrigger) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!window.fetch || !window.URL || !URL.createObjectURL || !window.FileReader) return;
      event.preventDefault();
      startDownload(downloadTrigger);
      return;
    }

    if (target.closest('[data-open-search]')) { openSearch(); return; }
    if (target.closest('[data-close-search]')) { closeSearch(); return; }
    if (target.closest('[data-toggle-menu]')) { toggleMenu(); return; }
    if (target.closest('[data-random]')) {
      var pool = LUTS.filter(function (lut) { return lut.after || lut.afterRemote; });
      var pick = pool[Math.floor(Math.random() * pool.length)];
      if (pick) navigate('/lut/' + encodeURIComponent(pick.code));
      return;
    }

    var suggestion = target.closest('[data-search-suggestion]');
    if (suggestion) {
      if (searchInput) {
        searchInput.value = suggestion.getAttribute('data-search-suggestion');
        renderSearchResults(searchInput.value);
        searchInput.focus();
      }
      return;
    }
    var allResults = target.closest('[data-search-all]');
    if (allResults) { submitSearch(allResults.getAttribute('data-search-all')); return; }

    var genreTab = target.closest('[data-genre]');
    if (genreTab) {
      if (!browse) return;
      browse.filters.genre = genreTab.getAttribute('data-genre') || '';
      browse.visible = PAGE_SIZE;
      syncBrowse();
      return;
    }

    var remove = target.closest('[data-remove-filter]');
    if (remove) { removeFilter(remove.getAttribute('data-remove-filter'), remove.getAttribute('data-value')); return; }
    if (target.closest('[data-clear-filters]')) { clearFilters(); return; }
    if (target.closest('[data-open-filters]')) { openFilterDialog(); return; }
    if (target.closest('[data-close-filters]')) { closeFilterDialog(); return; }

    if (target.closest('[data-copy-url]')) {
      copyText(location.href).then(function (ok) {
        toast(ok === false ? '复制失败，请手动复制地址栏' : '链接已复制');
      });
      return;
    }

    if (target.closest('[data-fullscreen]')) {
      var compare = target.closest('.compare');
      if (!compare) return;
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () {});
      } else if (compare.requestFullscreen) {
        compare.requestFullscreen().catch(function () { toast('当前浏览器不支持全屏'); });
      } else {
        toast('当前浏览器不支持全屏');
      }
      return;
    }

    if (target.closest('#load-more')) {
      if (!browse) return;
      browse.visible += PAGE_SIZE;
      renderResults();
      return;
    }

    // Close an open facet popover when clicking elsewhere.
    var insideFacet = target.closest('.facet');
    if (!insideFacet) {
      document.querySelectorAll('.facet[open]').forEach(function (facet) { facet.removeAttribute('open'); });
    }
  });

  document.addEventListener('change', function (event) {
    var facet = event.target.closest('[data-facet]');
    if (facet) {
      toggleFacet(facet.getAttribute('data-facet'), facet.value, facet.checked);
      return;
    }
    if (event.target.id === 'sort-select' && browse) {
      browse.filters.sort = event.target.value;
      syncBrowse();
    }
  });

  document.addEventListener('input', function (event) {
    if (event.target.id === 'browse-search' && browse) {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        browse.filters.q = event.target.value.trim();
        browse.visible = PAGE_SIZE;
        syncBrowse();
      }, 220);
    }
    if (event.target.id === 'global-search') {
      clearTimeout(searchSuggestionTimer);
      var value = event.target.value;
      searchSuggestionTimer = setTimeout(function () { renderSearchResults(value); }, 100);
    }
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (searchModal && !searchModal.hidden) { closeSearch(); return; }
      closeFilterDialog();
      closeMenu();
    }
    if (event.key === 'Enter' && event.target.id === 'global-search') {
      submitSearch(event.target.value);
    }
    if (event.key === 'Enter' && event.target.id === 'browse-search' && browse) {
      browse.filters.q = event.target.value.trim();
      browse.visible = PAGE_SIZE;
      syncBrowse();
    }
  });

  window.addEventListener('hashchange', function () {
    closeSearch();
    closeMenu();
    render();
  });

  window.addEventListener('scroll', function () {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);
  }, { passive: true });

  window.addEventListener('resize', function () {
    if (window.innerWidth > 980) closeMenu();
  });

  /* ---------- Boot ---------- */

  renderHeader();
  renderFooter();
  render();
})();
