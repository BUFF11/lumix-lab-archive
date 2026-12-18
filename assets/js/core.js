/* Pure, DOM-free helpers. Loaded as a classic script in the browser and
 * evaluated in a VM by scripts/test-core.mjs. */
(function (root) {
  'use strict';

  var VALID_SORTS = ['released-desc', 'released-asc', 'downloads-desc', 'title-asc'];
  var DEFAULT_SORT = 'released-desc';

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function lutSearchText(lut) {
    var scenes = Array.isArray(lut.scenes) ? lut.scenes.map(function (scene) { return scene.name; }) : [];
    return normalizeText([
      lut.title,
      lut.creatorName,
      lut.countryName,
      lut.countryEn,
      lut.styleName,
      lut.styleEn,
      lut.genreName,
      lut.overview,
      lut.code,
      scenes.join(' '),
    ].join(' '));
  }

  function scoreLut(lut, query) {
    var tokens = normalizeText(query).split(' ').filter(Boolean);
    if (!tokens.length) return 0;
    var text = lutSearchText(lut);
    var title = normalizeText(lut.title);
    var creator = normalizeText(lut.creatorName);
    var score = 0;
    for (var i = 0; i < tokens.length; i += 1) {
      var token = tokens[i];
      var at = text.indexOf(token);
      if (at < 0) return -1;
      if (title.indexOf(token) >= 0) score += 12;
      else if (creator.indexOf(token) >= 0) score += 8;
      else if (normalizeText(lut.styleName).indexOf(token) >= 0) score += 5;
      else score += 2;
    }
    return score;
  }

  function searchLuts(luts, query) {
    var q = normalizeText(query);
    if (!q) return luts.slice();
    var scored = [];
    for (var i = 0; i < luts.length; i += 1) {
      var score = scoreLut(luts[i], q);
      if (score >= 0) scored.push({ lut: luts[i], score: score });
    }
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return compareDatesDesc(a.lut, b.lut) || b.lut.downloads - a.lut.downloads;
    });
    return scored.map(function (entry) { return entry.lut; });
  }

  function hasFavorite(favoriteSet, code) {
    if (!favoriteSet) return false;
    if (typeof favoriteSet.has === 'function') return favoriteSet.has(code);
    if (Array.isArray(favoriteSet)) return favoriteSet.indexOf(code) >= 0;
    return !!favoriteSet[code];
  }

  function matchesFilters(lut, filters, exclude, favoriteSet) {
    if (!filters) return true;
    var skip = exclude || '';
    var favs = favoriteSet || filters.favoriteCodes;
    if (skip !== 'fav' && filters.fav && !hasFavorite(favs, lut.code)) return false;
    if (skip !== 'genre' && filters.genre && lut.genreCode !== filters.genre) return false;
    if (skip !== 'style' && Array.isArray(filters.style) && filters.style.length && filters.style.indexOf(lut.styleCode) < 0) return false;
    if (skip !== 'country' && Array.isArray(filters.country) && filters.country.length && filters.country.indexOf(lut.countryCode) < 0) return false;
    if (skip !== 'scene' && Array.isArray(filters.scene) && filters.scene.length) {
      var ids = lut.sceneIds || [];
      var found = false;
      for (var i = 0; i < filters.scene.length; i += 1) {
        if (ids.indexOf(filters.scene[i]) >= 0) { found = true; break; }
      }
      if (!found) return false;
    }
    if (skip !== 'tone' && Array.isArray(filters.tone) && filters.tone.length) {
      var tids = lut.toneIds || [];
      var foundTone = false;
      for (var t = 0; t < filters.tone.length; t += 1) {
        if (tids.indexOf(filters.tone[t]) >= 0) { foundTone = true; break; }
      }
      if (!foundTone) return false;
    }
    if (skip !== 'creator' && filters.creator && lut.creatorCode !== filters.creator) return false;
    if (skip !== 'q' && filters.q) {
      var tokens = normalizeText(filters.q).split(' ').filter(Boolean);
      if (tokens.length) {
        var text = lutSearchText(lut);
        for (var j = 0; j < tokens.length; j += 1) {
          if (text.indexOf(tokens[j]) < 0) return false;
        }
      }
    }
    return true;
  }

  function filterLuts(luts, filters, favoriteSet) {
    if (!filters) return luts.slice();
    return luts.filter(function (lut) { return matchesFilters(lut, filters, '', favoriteSet); });
  }

  function compareDatesDesc(a, b) {
    var ad = a.releasedAt;
    var bd = b.releasedAt;
    if (ad && bd) {
      if (ad === bd) return 0;
      return ad < bd ? 1 : -1;
    }
    if (ad) return -1;
    if (bd) return 1;
    return 0;
  }

  function compareDatesAsc(a, b) {
    var ad = a.releasedAt;
    var bd = b.releasedAt;
    if (ad && bd) {
      if (ad === bd) return 0;
      return ad > bd ? 1 : -1;
    }
    if (ad) return -1;
    if (bd) return 1;
    return 0;
  }

  function sortLuts(luts, sort) {
    var mode = VALID_SORTS.indexOf(sort) >= 0 ? sort : DEFAULT_SORT;
    return luts.slice().sort(function (a, b) {
      if (mode === 'downloads-desc') {
        return b.downloads - a.downloads || (b.officialTop ? 1 : 0) - (a.officialTop ? 1 : 0) || compareDatesDesc(a, b);
      }
      if (mode === 'title-asc') {
        return String(a.title).localeCompare(String(b.title), 'zh-Hans-CN', { sensitivity: 'base' });
      }
      if (mode === 'released-asc') return compareDatesAsc(a, b) || a.downloads - b.downloads;
      return compareDatesDesc(a, b) || b.downloads - a.downloads;
    });
  }

  function facetCounts(luts, filters, facet, favoriteSet) {
    var counts = Object.create(null);
    var subset = luts.filter(function (lut) { return matchesFilters(lut, filters, facet, favoriteSet); });
    for (var i = 0; i < subset.length; i += 1) {
      var lut = subset[i];
      if (facet === 'genre') {
        counts[lut.genreCode] = (counts[lut.genreCode] || 0) + 1;
      } else if (facet === 'style') {
        counts[lut.styleCode] = (counts[lut.styleCode] || 0) + 1;
      } else if (facet === 'country') {
        counts[lut.countryCode] = (counts[lut.countryCode] || 0) + 1;
      } else if (facet === 'scene') {
        var ids = lut.sceneIds || [];
        for (var j = 0; j < ids.length; j += 1) counts[ids[j]] = (counts[ids[j]] || 0) + 1;
      } else if (facet === 'tone') {
        var tids = lut.toneIds || [];
        for (var k = 0; k < tids.length; k += 1) counts[tids[k]] = (counts[tids[k]] || 0) + 1;
      } else if (facet === 'creator') {
        counts[lut.creatorCode] = (counts[lut.creatorCode] || 0) + 1;
      }
    }
    return counts;
  }

  function listParam(params, key) {
    var raw = params.get(key);
    if (!raw) return [];
    return raw.split(',').map(function (part) { return part.trim(); }).filter(Boolean);
  }

  function parseQuery(search) {
    var params = new URLSearchParams(search || '');
    var sort = params.get('sort') || DEFAULT_SORT;
    if (VALID_SORTS.indexOf(sort) < 0) sort = DEFAULT_SORT;
    return {
      q: params.get('q') || '',
      genre: params.get('genre') || '',
      style: listParam(params, 'style'),
      country: listParam(params, 'country'),
      scene: listParam(params, 'scene'),
      tone: listParam(params, 'tone'),
      creator: params.get('creator') || '',
      fav: params.get('fav') === '1',
      sort: sort,
    };
  }

  function buildQuery(state) {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.genre) params.set('genre', state.genre);
    ['style', 'country', 'scene', 'tone'].forEach(function (key) {
      var values = Array.isArray(state[key]) ? state[key] : [];
      if (values.length) params.set(key, values.slice().sort().join(','));
    });
    if (state.creator) params.set('creator', state.creator);
    if (state.fav) params.set('fav', '1');
    if (state.sort && state.sort !== DEFAULT_SORT) params.set('sort', state.sort);
    var query = params.toString();
    return query ? '?' + query : '';
  }

  function formatNumber(value) {
    return new Intl.NumberFormat('zh-CN').format(Number(value) || 0);
  }

  function formatDate(value) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '日期未知';
    var parts = value.split('-');
    return parts[0] + '年' + Number(parts[1]) + '月' + Number(parts[2]) + '日';
  }

  function formatBytes(bytes) {
    var size = Number(bytes) || 0;
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(0) + ' KB';
    return (size / 1024 / 1024).toFixed(1) + ' MB';
  }

  function relatedLuts(luts, target, limit) {
    var max = limit || 4;
    var targetScenes = target.sceneIds || [];
    var scored = [];
    for (var i = 0; i < luts.length; i += 1) {
      var lut = luts[i];
      if (lut.code === target.code) continue;
      var score = 0;
      if (lut.styleCode === target.styleCode) score += 4;
      if (lut.creatorCode === target.creatorCode) score += 3;
      if (lut.countryCode === target.countryCode) score += 1;
      var scenes = lut.sceneIds || [];
      for (var j = 0; j < scenes.length; j += 1) {
        if (targetScenes.indexOf(scenes[j]) >= 0) score += 2;
      }
      if (score > 0) scored.push({ lut: lut, score: score });
    }
    scored.sort(function (a, b) {
      return b.score - a.score || b.lut.downloads - a.lut.downloads;
    });
    return scored.slice(0, max).map(function (entry) { return entry.lut; });
  }

  function uniqueByCode(luts) {
    var seen = Object.create(null);
    return luts.filter(function (lut) {
      if (seen[lut.code]) return false;
      seen[lut.code] = true;
      return true;
    });
  }

  root.LUTCore = {
    VALID_SORTS: VALID_SORTS,
    DEFAULT_SORT: DEFAULT_SORT,
    normalizeText: normalizeText,
    lutSearchText: lutSearchText,
    scoreLut: scoreLut,
    searchLuts: searchLuts,
    matchesFilters: matchesFilters,
    filterLuts: filterLuts,
    sortLuts: sortLuts,
    facetCounts: facetCounts,
    parseQuery: parseQuery,
    buildQuery: buildQuery,
    formatNumber: formatNumber,
    formatDate: formatDate,
    formatBytes: formatBytes,
    relatedLuts: relatedLuts,
    uniqueByCode: uniqueByCode,
  };
})(typeof window !== 'undefined' ? window : globalThis);