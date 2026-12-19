(function () {
    'use strict';

    if (window.plugin_kino_ready) return;
    window.plugin_kino_ready = true;

    var PLUGIN_ID = 'kino_online';
    var PLUGIN_NAME = 'LetovKino';
    var BUTTON_NAME = 'Онлайн ☀️';
    var PLUGIN_VERSION = '1.3.15';
    var LAST_LOG_GETTER = null;

    function getBoolSetting(key, defVal) {
        try {
            if (window.Lampa && Lampa.Storage && Lampa.Storage.get) {
                var v = Lampa.Storage.get(key, defVal);
                if (typeof v === 'boolean') return v;
                if (v === 'true' || v === '1' || v === 1) return true;
                if (v === 'false' || v === '0' || v === 0) return false;
            }
        } catch (e) {}
        return defVal;
    }

    function getWatchedMap() {
        try {
            var m = Lampa.Storage.get('letovkino_watched', {});
            return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
        } catch (e) { return {}; }
    }

    function makeEpisodeKey(movie, item) {
        var mid = movie.kinopoisk_id || movie.imdb_id || movie.id || movie.search_title || 'm';
        return String(mid) + '_s' + (item.season || 0) + '_e' + (item.episode || 0);
    }

    function isEpisodeWatched(movie, item) {
        if (!item || (!item.season && !item.episode)) return false;
        return Boolean(getWatchedMap()[makeEpisodeKey(movie, item)]);
    }

    function setEpisodeWatched(movie, item, flag) {
        if (!item || (!item.season && !item.episode)) return;
        try {
            var map = getWatchedMap();
            var key = makeEpisodeKey(movie, item);
            if (flag) {
                map[key] = Date.now();
                var keys = Object.keys(map);
                if (keys.length > 800) {
                    keys.sort(function (a, b) { return (map[a] || 0) - (map[b] || 0); });
                    keys.slice(0, keys.length - 800).forEach(function (k) { delete map[k]; });
                }
            } else {
                delete map[key];
            }
            Lampa.Storage.set('letovkino_watched', map);
        } catch (e) {}
    }

    function getSavedVoice(movie) {
        try {
            var map = Lampa.Storage.get('letovkino_voices', {});
            var mid = String(movie.kinopoisk_id || movie.imdb_id || movie.id || '');
            return (map && mid && map[mid]) ? String(map[mid]) : '';
        } catch (e) { return ''; }
    }

    function setSavedVoice(movie, voice) {
        try {
            var mid = String(movie.kinopoisk_id || movie.imdb_id || movie.id || '');
            if (!mid || !voice) return;
            var map = Lampa.Storage.get('letovkino_voices', {});
            if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
            map[mid] = String(voice);
            Lampa.Storage.set('letovkino_voices', map);
        } catch (e) {}
    }

    function getSavedSource(movie) {
        try {
            var map = Lampa.Storage.get('letovkino_sources', {});
            var mid = String(movie.kinopoisk_id || movie.imdb_id || movie.id || '');
            return (map && mid && map[mid]) ? String(map[mid]) : '';
        } catch (e) { return ''; }
    }

    function setSavedSource(movie, srcId) {
        try {
            var mid = String(movie.kinopoisk_id || movie.imdb_id || movie.id || '');
            if (!mid || !srcId) return;
            var map = Lampa.Storage.get('letovkino_sources', {});
            if (!map || typeof map !== 'object' || Array.isArray(map)) map = {};
            map[mid] = String(srcId);
            Lampa.Storage.set('letovkino_sources', map);
        } catch (e) {}
    }
    var GLOBAL_SEARCH_LOGS = [];
    function addSearchLog(line) {
        GLOBAL_SEARCH_LOGS.push(line);
        if (GLOBAL_SEARCH_LOGS.length > 30) GLOBAL_SEARCH_LOGS.shift();
    }

    var FILMIX_API = 'http://filmixapp.cyou/api/v2';
    var FILMIX_DEV_PARAMS =
        'user_dev_apk=2.0.1&user_dev_id=1234567890abcdef&user_dev_name=Android&user_dev_os=14&user_dev_token=&user_dev_vendor=Google';

    function safeJson(data) {
        if (typeof data === 'string') {
            try {
                return JSON.parse(data);
            } catch (e) {
                return null;
            }
        }
        return data;
    }

    function formatErr(err) {
        if (!err) return 'unknown';
        if (typeof err === 'string') return err;
        var parts = [];
        if (err.status !== undefined) parts.push('status=' + err.status);
        if (err.statusText) parts.push('statusText=' + err.statusText);
        if (err.readyState !== undefined) parts.push('readyState=' + err.readyState);
        if (err.responseText) parts.push('body=' + String(err.responseText).slice(0, 200));
        if (err.message) parts.push('msg=' + err.message);
        return parts.length ? parts.join(', ') : String(err);
    }

    function humanizeError(raw) {
        var s = String(raw || '').toLowerCase();
        if (!s) return 'Не найдено';
        if (s.indexOf('таймаут') !== -1 || s.indexOf('timeout') !== -1) return 'Превышено время ожидания';
        if (s.indexOf('unable to resolve host') !== -1 || s.indexOf('no address') !== -1 || s.indexOf('failed to connect') !== -1 || s.indexOf('status=0') !== -1) return 'Нет связи с сервером (DNS / сеть)';
        if (s.indexOf('status=410') !== -1 || s.indexOf('status=403') !== -1) return 'Заблокировано в регионе (нужен VPN)';
        if (s.indexOf('status=503') !== -1 || s.indexOf('status=502') !== -1 || s.indexOf('status=500') !== -1 || s.indexOf('status=504') !== -1) return 'Сервер временно недоступен';
        if (s.indexOf('status=404') !== -1 || s.indexOf('не найдено') !== -1 || s.indexOf('поиск пуст') !== -1 || s.indexOf('0 потоков') !== -1 || s.indexOf('без ссылок') !== -1 || s.indexOf('нет серий') !== -1 || s.indexOf('пустой ответ') !== -1) return 'Не найдено';
        if (s.indexOf('rch') !== -1) return 'Ошибка RCH-подключения';
        if (s.indexOf('imdb_id') !== -1) return 'Нет ID фильма';
        return 'Ошибка загрузки';
    }

    function copyText(text) {
        var done = function () {
            if (Lampa.Noty) Lampa.Noty.show('Лог скопирован в буфер');
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(function () {
                fallbackCopy(text, done);
            });
        } else {
            fallbackCopy(text, done);
        }
    }

    function fallbackCopy(text, onDone) {
        try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.top = '0';
            ta.style.left = '0';
            ta.style.opacity = '0.01';
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            ta.setSelectionRange(0, text.length);
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            if (ok) {
                onDone();
            } else if (Lampa.Noty) {
                Lampa.Noty.show('Не удалось скопировать');
            }
        } catch (e) {
            if (Lampa.Noty) Lampa.Noty.show('Ошибка копирования: ' + e.message);
        }
    }

    // =========================================================================
    // 1. Вспомогательные функции для Filmix
    // =========================================================================
    function expandFilmixLink(rawLink) {
        if (!rawLink) return [];
        var match = rawLink.match(/\[([^\]]+)\]/);
        if (!match) {
            return [{ quality: 'auto', url: rawLink }];
        }
        var qualities = match[1]
            .split(',')
            .map(function (q) { return q.trim(); })
            .filter(Boolean);

        if (!qualities.length) {
            return [{ quality: 'auto', url: rawLink.replace(/\[[^\]]+\]/, '') }];
        }

        qualities.sort(function (a, b) { return parseInt(b, 10) - parseInt(a, 10); });

        return qualities.map(function (q) {
            return {
                quality: q + 'p',
                url: rawLink.replace(/\[[^\]]+\]/, q)
            };
        });
    }

    function pickBestFilmixMatch(items, movie) {
        if (!Array.isArray(items) || !items.length) return null;

        var targetYear = movie.year ? parseInt(movie.year, 10) : 0;
        var targetOrig = (movie.original_title || '').toLowerCase().trim();
        var targetTitle = (movie.search_title || '').toLowerCase().trim();

        var scored = items.map(function (item) {
            var score = 0;
            var itemOrig = (item.original_title || '').toLowerCase().trim();
            var itemTitle = (item.title || '').toLowerCase().trim();
            var itemYear = item.year ? parseInt(item.year, 10) : 0;

            if (targetOrig && itemOrig) {
                if (itemOrig === targetOrig) score += 45;
                else if (itemOrig.indexOf(targetOrig) !== -1 || targetOrig.indexOf(itemOrig) !== -1) score += 25;
            }
            if (targetTitle && itemTitle) {
                if (itemTitle === targetTitle) score += 35;
                else if (itemTitle.indexOf(targetTitle) !== -1 || targetTitle.indexOf(itemTitle) !== -1) score += 20;
            }
            if (targetYear && itemYear) {
                var diff = Math.abs(itemYear - targetYear);
                if (diff === 0) score += 70;
                else if (diff === 1) score += 35;
                else score -= 30;
            }
            if (movie.is_serial && item.serial_stats) score += 15;
            if (!movie.is_serial && !item.serial_stats) score += 10;

            return { item: item, score: score };
        });

        scored.sort(function (a, b) { return b.score - a.score; });
        return scored[0].item;
    }

    // =========================================================================
    // 2. Конфигурация источников
    // =========================================================================
    var SOURCES = [
        {
            id: 'collaps',
            title: 'Collaps',
            enabled: true,
            parse: function (movie, network, log) {
                return new Promise(function (resolve, reject) {
                    var embedPath = '';
                    if (movie.kinopoisk_id) {
                        embedPath = '/embed/kp/' + movie.kinopoisk_id;
                    } else if (movie.imdb_id) {
                        embedPath = '/embed/imdb/' + movie.imdb_id;
                    } else {
                        log('Collaps: нет imdb_id и kinopoisk_id');
                        reject('нет imdb_id/kp_id');
                        return;
                    }

                    var url = 'https://api' + Date.now() + '.delivembed.cc' + embedPath;
                    log('Collaps GET ' + url);

                    network.native(url, function (html) {
                        if (typeof html !== 'string' || !html) {
                            reject('пустой ответ');
                            return;
                        }

                        var streams = [];

                        // 1. Сериалы: seasons: [...]
                        var seasonsMatch = html.match(/seasons:\s*(\[\{[\s\S]*?\}\])\s*\n/);
                        if (seasonsMatch) {
                            try {
                                var seasons = JSON.parse(seasonsMatch[1]);
                                seasons.sort(function (a, b) { return (a.season || 0) - (b.season || 0); });
                                seasons.forEach(function (s) {
                                    if (!Array.isArray(s.episodes)) return;
                                    var seasonNum = parseInt(s.season, 10) || 1;
                                    s.episodes.forEach(function (ep) {
                                        if (!ep || !ep.hls) return;
                                        var epNum = parseInt(ep.episode, 10) || 0;
                                        var audio = ep.audio && Array.isArray(ep.audio.names) ? ep.audio.names.join(', ') : '';
                                        var subs = Array.isArray(ep.cc) ? ep.cc.map(function (c) {
                                            return { label: c.name || 'Sub', url: c.url };
                                        }) : [];
                                        streams.push({
                                            title: ep.title || ('Серия ' + ep.episode),
                                            season: seasonNum,
                                            episode: epNum,
                                            quality: 'HLS',
                                            translation: audio,
                                            url: ep.hls,
                                            subtitles: subs
                                        });
                                    });
                                });
                            } catch (e) {
                                log('Collaps seasons parse ERR: ' + e.message);
                            }
                        }

                        // 2. Фильмы: source: { hls: "..." }
                        if (!streams.length) {
                            var hlsMatch = html.match(/hls:\s*"([^"]+\.m3u8[^"]*)"/);
                            if (hlsMatch) {
                                var audioNames = '';
                                var audioMatch = html.match(/audio:\s*(\{"names":\[[^\]]*\][^}]*\})/);
                                if (audioMatch) {
                                    try {
                                        var audioObj = JSON.parse(audioMatch[1]);
                                        if (Array.isArray(audioObj.names)) audioNames = audioObj.names.slice(0, 4).join(', ');
                                    } catch (e) {}
                                }
                                streams.push({
                                    title: movie.search_title,
                                    season: 0,
                                    episode: 0,
                                    quality: 'HLS',
                                    translation: audioNames || 'Все озвучки (в плеере)',
                                    url: hlsMatch[1]
                                });
                            }
                        }

                        log('Collaps parsed streams: ' + streams.length);
                        if (!streams.length) {
                            reject('потоки не найдены в HTML');
                            return;
                        }
                        resolve(streams);
                    }, function (err) {
                        var eStr = formatErr(err);
                        log('Collaps ERR: ' + eStr);
                        reject(eStr);
                    }, false, { dataType: 'text' });
                });
            }
        },
        {
            id: 'kodik',
            title: 'Kodik',
            enabled: true,
            apkOnly: true,
            parse: function (movie, network, log) {
                return new Promise(function (resolve, reject) {
                    var token = '41dd95f84c21719b09d6c71182237a25';
                    var queries = [];
                    if (movie.kinopoisk_id) queries.push('kinopoisk_id=' + encodeURIComponent(movie.kinopoisk_id));
                    if (movie.imdb_id) queries.push('imdb_id=' + encodeURIComponent(movie.imdb_id));
                    if (movie.search_title) queries.push('title=' + encodeURIComponent(movie.search_title));
                    if (movie.original_title && movie.original_title !== movie.search_title) {
                        queries.push('title=' + encodeURIComponent(movie.original_title));
                    }
                    if (!queries.length) {
                        reject('нет ID или названия');
                        return;
                    }

                    function tryQuery(idx) {
                        if (idx >= queries.length) {
                            log('Kodik: 0 results across all queries');
                            resolve([]);
                            return;
                        }
                        var searchUrl = 'https://kodik-api.com/search?token=' + token + '&with_episodes=true&' + queries[idx];
                        var isTitleSearch = queries[idx].indexOf('title=') === 0;
                        if (isTitleSearch) searchUrl += '&strict=true';
                        log('Kodik GET ' + searchUrl);

                        network.native(searchUrl, function (raw) {
                            var data = safeJson(raw);
                            var results = data && Array.isArray(data.results) ? data.results : [];
                            if (isTitleSearch && results.length && movie.year) {
                                var ty = parseInt(movie.year, 10);
                                results = results.filter(function (r) {
                                    return r && (!r.year || Math.abs(parseInt(r.year, 10) - ty) <= 1);
                                });
                            }
                            log('Kodik search[' + idx + '] results=' + results.length);
                            if (!results.length) {
                                tryQuery(idx + 1);
                                return;
                            }
                            var out = [];
                        results.forEach(function (r) {
                            if (!r) return;
                            var tr = (r.translation && r.translation.title) ? r.translation.title : 'Kodik';
                            var qLabel = r.quality || '720p';
                            if (r.seasons && typeof r.seasons === 'object') {
                                Object.keys(r.seasons).sort(function (a, b) {
                                    return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
                                }).forEach(function (sKey) {
                                    var sObj = r.seasons[sKey];
                                    var eps = sObj && sObj.episodes ? sObj.episodes : null;
                                    if (!eps) return;
                                    Object.keys(eps).sort(function (a, b) {
                                        return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
                                    }).forEach(function (eKey) {
                                        var epLink = eps[eKey];
                                        if (!epLink) return;
                                        if (epLink.indexOf('//') === 0) epLink = 'https:' + epLink;
                                        out.push({
                                            title: 'Серия ' + eKey,
                                            season: parseInt(sKey, 10) || 1,
                                            episode: parseInt(eKey, 10) || 0,
                                            quality: qLabel,
                                            translation: tr,
                                            url: epLink,
                                            isKodik: true,
                                            subtitles: []
                                        });
                                    });
                                });
                            } else if (r.link) {
                                var mLink = r.link.indexOf('//') === 0 ? ('https:' + r.link) : r.link;
                                out.push({
                                    title: r.title || movie.search_title,
                                    season: 0,
                                    episode: 0,
                                    quality: qLabel,
                                    translation: tr,
                                    url: mLink,
                                    isKodik: true,
                                    subtitles: []
                                });
                            }
                        });
                        log('Kodik parsed streams: ' + out.length);
                        resolve(out);
                        }, function (err) {
                            var eStr = formatErr(err);
                            log('Kodik ERR: ' + eStr);
                            if (idx + 1 < queries.length) tryQuery(idx + 1);
                            else reject(eStr);
                        });
                    }
                    tryQuery(0);
                });
            }
        },
        {
            id: 'aniliberty',
            title: 'AniLiberty',
            enabled: true,
            animeOnly: true,
            parse: function (movie, network, log) {
                return new Promise(function (resolve, reject) {
                    var titles = [];
                    if (movie.search_title) titles.push(movie.search_title);
                    if (movie.original_title && movie.original_title !== movie.search_title) titles.push(movie.original_title);
                    if (!titles.length) {
                        reject('пустое название');
                        return;
                    }
                    function tryTitle(idx) {
                        if (idx >= titles.length) {
                            log('AniLiberty: 0 results across all titles');
                            resolve([]);
                            return;
                        }
                        var searchUrl = 'https://anilibria.top/api/v1/app/search/releases?query=' + encodeURIComponent(titles[idx]);
                        log('AniLiberty GET ' + searchUrl);

                        network.native(searchUrl, function (raw) {
                            var list = safeJson(raw);
                            log('AniLiberty search[' + idx + '] count=' + (Array.isArray(list) ? list.length : 'non-array'));
                            if (!Array.isArray(list) || !list.length) {
                                tryTitle(idx + 1);
                                return;
                            }
                        var targetYear = movie.year ? parseInt(movie.year, 10) : 0;
                        var best = list.find(function (item) {
                            return item && targetYear && item.year === targetYear;
                        }) || list[0];
                        if (!best || !best.id) {
                            resolve([]);
                            return;
                        }
                        var relUrl = 'https://anilibria.top/api/v1/anime/releases/' + best.id;
                        log('AniLiberty GET ' + relUrl);
                        network.native(relUrl, function (relRaw) {
                            var rel = safeJson(relRaw);
                            var eps = rel && Array.isArray(rel.episodes) ? rel.episodes : [];
                            var out = [];
                            eps.forEach(function (ep, idx) {
                                if (!ep) return;
                                var variants = [];
                                if (ep.hls_1080) variants.push({ quality: '1080p', url: ep.hls_1080 });
                                if (ep.hls_720) variants.push({ quality: '720p', url: ep.hls_720 });
                                if (ep.hls_480) variants.push({ quality: '480p', url: ep.hls_480 });
                                if (!variants.length) return;
                                var epNum = ep.ordinal || (idx + 1);
                                out.push({
                                    title: ep.name ? ('Серия ' + epNum + ' — ' + ep.name) : ('Серия ' + epNum),
                                    season: movie.is_serial ? 1 : 0,
                                    episode: movie.is_serial ? epNum : 0,
                                    quality: variants.map(function (v) { return v.quality; }).join(' / '),
                                    translation: 'AniLiberty',
                                    url: variants[0].url,
                                    qualities: variants.length > 1 ? variants : null,
                                    subtitles: []
                                });
                            });
                            log('AniLiberty parsed streams: ' + out.length);
                            resolve(out);
                        }, function (err) {
                            var eStr = formatErr(err);
                            log('AniLiberty release ERR: ' + eStr);
                            reject(eStr);
                        });
                        }, function (err) {
                            var eStr = formatErr(err);
                            log('AniLiberty search ERR: ' + eStr);
                            if (idx + 1 < titles.length) tryTitle(idx + 1);
                            else reject(eStr);
                        });
                    }
                    tryTitle(0);
                });
            }
        },
        {
            id: 'animevost',
            title: 'Animevost',
            enabled: true,
            animeOnly: true,
            parse: function (movie, network, log) {
                return new Promise(function (resolve, reject) {
                    var q = movie.search_title || movie.original_title;
                    if (!q) {
                        reject('пустое название');
                        return;
                    }
                    var searchUrl = 'https://api.animevost.org/v1/search';
                    log('Animevost POST ' + searchUrl + ' name=' + q);

                    network.native(searchUrl, function (raw) {
                        var res = safeJson(raw);
                        var list = res && Array.isArray(res.data) ? res.data : [];
                        if (!list.length) {
                            reject('не найдено');
                            return;
                        }
                        var best = list[0];
                        var plUrl = 'https://api.animevost.org/v1/playlist';
                        log('Animevost match: #' + best.id + ' ' + (best.title || ''));

                        network.native(plUrl, function (rawPl) {
                            var pl = safeJson(rawPl);
                            if (!Array.isArray(pl) || !pl.length) {
                                reject('плейлист пуст');
                                return;
                            }
                            var streams = [];
                            pl.forEach(function (ep, idx) {
                                var variants = [];
                                if (ep.hd) variants.push({ quality: '720p', url: ep.hd });
                                if (ep.std) variants.push({ quality: '480p', url: ep.std });
                                if (!variants.length) return;
                                streams.push({
                                    title: ep.name || ('Серия ' + (idx + 1)),
                                    season: 1,
                                    episode: idx + 1,
                                    quality: variants.map(function (v) { return v.quality; }).join(' / '),
                                    translation: 'Animevost',
                                    url: variants[0].url,
                                    qualities: variants
                                });
                            });
                            log('Animevost parsed streams: ' + streams.length);
                            if (!streams.length) {
                                reject('нет ссылок');
                                return;
                            }
                            resolve(streams);
                        }, function (err) {
                            var eStr = formatErr(err);
                            log('Animevost playlist ERR: ' + eStr);
                            reject(eStr);
                        }, 'id=' + encodeURIComponent(best.id));
                    }, function (err) {
                        var eStr = formatErr(err);
                        log('Animevost search ERR: ' + eStr);
                        reject(eStr);
                    }, 'name=' + encodeURIComponent(q));
                });
            }
        },
        {
            id: 'filmix',
            title: 'Filmix',
            enabled: true,
            parse: function (movie, network, log) {
                return new Promise(function (resolve, reject) {
                    var queries = [];
                    if (movie.original_title) queries.push(movie.original_title);
                    if (movie.search_title && movie.search_title !== movie.original_title) {
                        queries.push(movie.search_title);
                    }
                    if (!queries.length) {
                        log('Filmix: пустое название');
                        reject('Пустое название фильма');
                        return;
                    }

                    function runSearch(idx) {
                        var query = encodeURIComponent(queries[idx]);
                        var searchUrl = FILMIX_API + '/search?story=' + query + '&' + FILMIX_DEV_PARAMS;
                        log('Filmix GET ' + searchUrl);

                        network.native(searchUrl, function (rawSearch) {
                            var searchRes = safeJson(rawSearch);
                            var list = Array.isArray(searchRes) ? searchRes : [];
                            log('Filmix search OK: type=' + typeof rawSearch + ', count=' + list.length);
                            var best = pickBestFilmixMatch(list, movie);

                            if (!best || !best.id) {
                                if (idx + 1 < queries.length) {
                                    runSearch(idx + 1);
                                    return;
                                }
                                reject('Поиск пуст (count=' + list.length + ')');
                                return;
                            }

                            var postUrl = FILMIX_API + '/post/' + best.id + '?' + FILMIX_DEV_PARAMS;
                            log('Filmix match: #' + best.id + ' "' + (best.title || '') + '" (' + (best.year || '') + ')');
                            log('Filmix GET ' + postUrl);

                            network.native(postUrl, function (rawPost) {
                                var post = safeJson(rawPost);
                                var streams = [];
                                var pl = post && post.player_links ? post.player_links : {};
                                log('Filmix post OK: movie=' + (Array.isArray(pl.movie) ? pl.movie.length : 0) +
                                    ', playlist=' + (pl.playlist && typeof pl.playlist === 'object' ? Object.keys(pl.playlist).length : 0));

                                if (Array.isArray(pl.movie) && pl.movie.length) {
                                    pl.movie.forEach(function (entry) {
                                        if (!entry || !entry.link) return;
                                        if (entry.link.indexOf('abuse_') !== -1) return;
                                        var variants = expandFilmixLink(entry.link);
                                        if (!variants.length) return;
                                        // Помечаем 480p/360p как доступные без PRO и ставим 480p первым по умолчанию
                                        variants.forEach(function (v) {
                                            var num = parseInt(v.quality, 10) || 0;
                                            if (num > 480) v.quality = v.quality + ' (PRO)';
                                        });
                                        var freeVar = variants.find(function (v) { return (parseInt(v.quality, 10) || 0) <= 480; });
                                        streams.push({
                                            title: best.title || movie.search_title,
                                            season: 0,
                                            episode: 0,
                                            quality: variants.map(function (v) { return v.quality; }).join(' / '),
                                            translation: entry.translation || 'Оригинал',
                                            url: freeVar ? freeVar.url : variants[0].url,
                                            qualities: variants
                                        });
                                    });
                                }

                                if (pl.playlist && typeof pl.playlist === 'object' && !Array.isArray(pl.playlist)) {
                                    Object.keys(pl.playlist).forEach(function (seasonKey) {
                                        var translations = pl.playlist[seasonKey];
                                        if (!translations || typeof translations !== 'object') return;
                                        var seasonNum = parseInt(seasonKey, 10) || 1;

                                        Object.keys(translations).forEach(function (trName) {
                                            var episodes = translations[trName];
                                            if (!episodes || typeof episodes !== 'object') return;

                                            Object.keys(episodes).forEach(function (epKey) {
                                                var ep = episodes[epKey];
                                                if (!ep || !ep.link) return;

                                                var quals = Array.isArray(ep.qualities) && ep.qualities.length
                                                    ? ep.qualities.slice().sort(function (a, b) { return b - a; })
                                                    : ['auto'];

                                                var variants = quals.map(function (q) {
                                                    var qLabel = q === 'auto' ? 'auto' : q + 'p';
                                                    var qUrl = ep.link.indexOf('%s') !== -1
                                                        ? ep.link.replace('%s', String(q))
                                                        : ep.link;
                                                    return { quality: qLabel, url: qUrl };
                                                });

                                                streams.push({
                                                    title: (best.title || movie.search_title) + ' — S' + seasonKey + 'E' + epKey,
                                                    season: seasonNum,
                                                    episode: parseInt(epKey, 10) || 0,
                                                    quality: variants.map(function (v) { return v.quality; }).join(' / '),
                                                    translation: trName,
                                                    url: variants[0].url,
                                                    qualities: variants
                                                });
                                            });
                                        });
                                    });
                                }

                                if (!streams.length) {
                                    reject('Пост #' + best.id + ' без ссылок');
                                    return;
                                }

                                resolve(streams);
                            }, function (err) {
                                var eStr = formatErr(err);
                                log('Filmix post ERR: ' + eStr);
                                reject('post #' + best.id + ': ' + eStr);
                            }, false, { headers: { 'User-Agent': '', 'Accept': '' } });
                        }, function (err) {
                            var eStr = formatErr(err);
                            log('Filmix search ERR: ' + eStr);
                            if (idx + 1 < queries.length) {
                                runSearch(idx + 1);
                                return;
                            }
                            reject('search: ' + eStr);
                        }, false, { headers: { 'User-Agent': '', 'Accept': '' } });
                    }

                    runSearch(0);
                });
            }
        }
    ];

    // =========================================================================
    // 2b. RCH (WebSocket-мост) для Z01-источников вроде Lift
    // =========================================================================
    var z01RchState = {
        client: null,
        connectionId: '',
        ready: false,
        connecting: false,
        waiters: []
    };

    function getRchType() {
        if (window.Lampa && Lampa.Platform && Lampa.Platform.is('android')) return 'apk';
        return 'web';
    }

    function ensureZ01Rch(nwsUrl, network, log, callback, forceReconnect) {
        if (!forceReconnect && z01RchState.ready && z01RchState.connectionId) {
            callback(z01RchState.connectionId);
            return;
        }
        z01RchState.waiters.push(callback);
        if (z01RchState.connecting) return;
        if (forceReconnect) {
            z01RchState.ready = false;
            z01RchState.connectionId = '';
        }
        z01RchState.connecting = true;

        function flushWaiters(connId) {
            z01RchState.connecting = false;
            var list = z01RchState.waiters.slice();
            z01RchState.waiters = [];
            list.forEach(function (fn) {
                try { fn(connId); } catch (e) {}
            });
        }

        function connectWs() {
            try {
                if (z01RchState.client && z01RchState.client.socket) {
                    try { z01RchState.client.socket.close(); } catch (e) {}
                }
                var client = new window.NativeWsClient(nwsUrl, { autoReconnect: false });
                z01RchState.client = client;

                var rchOrigin = nwsUrl.replace(/^ws(s?):\/\/([^\/?#]+).*/, 'http$1://$2');

                client.on('RchClient', function (rchId, reqUrl, reqData, reqHeaders, returnHeaders) {
                    function sendRaw(uri, data) {
                        $.ajax({
                            url: rchOrigin + '/rch/' + uri + '?id=' + encodeURIComponent(rchId),
                            type: 'POST',
                            data: data,
                            async: true,
                            cache: false,
                            contentType: false,
                            processData: false,
                            error: function () {
                                try { client.invoke('RchResult', rchId, ''); } catch (e) {}
                            }
                        });
                    }

                    function postBack(body) {
                        var payload = (body && typeof body === 'object') ? JSON.stringify(body) : String(body || '');
                        if (typeof CompressionStream !== 'undefined' && typeof ReadableStream !== 'undefined' && payload.length > 2000) {
                            try {
                                var cs = new CompressionStream('gzip');
                                var encoder = new TextEncoder();
                                var readable = new ReadableStream({
                                    start: function (controller) {
                                        controller.enqueue(encoder.encode(payload));
                                        controller.close();
                                    }
                                });
                                new Response(readable.pipeThrough(cs)).arrayBuffer()
                                    .then(function (buf) {
                                        var arr = new Uint8Array(buf);
                                        if (arr.length < payload.length) {
                                            sendRaw('gzresult', new Blob([arr], { type: 'application/octet-stream' }));
                                        } else {
                                            sendRaw('result', payload);
                                        }
                                    })
                                    .catch(function () {
                                        sendRaw('result', payload);
                                    });
                                return;
                            } catch (e) {}
                        }
                        sendRaw('result', payload);
                    }

                    if (reqUrl === 'ping') {
                        postBack('pong');
                        return;
                    }
                    if (reqUrl === 'eval' || reqUrl === 'evalrun') {
                        postBack('');
                        return;
                    }
                    var rchNet = new Lampa.Reguest();
                    rchNet.native(reqUrl, function (resp) {
                        postBack(resp);
                    }, function () {
                        postBack('');
                    }, reqData, {
                        dataType: 'text',
                        timeout: 8000,
                        headers: reqHeaders,
                        returnHeaders: returnHeaders
                    });
                });

                client.on('RchRegistry', function () {
                    z01RchState.ready = true;
                    log('Z01 RCH ready: nws_id=' + z01RchState.connectionId);
                    flushWaiters(z01RchState.connectionId);
                });

                client.on('Connected', function (connectionId) {
                    z01RchState.connectionId = connectionId || '';
                    client.invoke('RchRegistry', {
                        version: 154,
                        host: location.host,
                        rchtype: getRchType(),
                        player: (window.Lampa && Lampa.Storage) ? Lampa.Storage.field('player') : '',
                        account_email: (window.Lampa && Lampa.Storage) ? Lampa.Storage.get('account_email', '') : '',
                        unic_id: (window.Lampa && Lampa.Storage) ? Lampa.Storage.get('lampac_unic_id', '') : '',
                        profile_id: (window.Lampa && Lampa.Storage) ? Lampa.Storage.get('lampac_profile_id', '') : '',
                        token: ''
                    });
                });

                client.on('Closed', function () {
                    z01RchState.ready = false;
                    z01RchState.connectionId = '';
                    if (z01RchState.connecting) flushWaiters('');
                });

                client.on('Error', function () {
                    z01RchState.ready = false;
                    if (z01RchState.connecting) flushWaiters('');
                });

                client.connect();
            } catch (e) {
                log('Z01 RCH ERR: ' + e.message);
                flushWaiters('');
            }
        }

        if (typeof window.NativeWsClient === 'undefined') {
            log('Z01 RCH: loading nws-client-es5.js');
            Lampa.Utils.putScript(['https://z01.online/js/nws-client-es5.js?v03022026'], function () {}, false, function () {
                if (typeof window.NativeWsClient !== 'undefined') connectWs();
                else flushWaiters('');
            }, true);
        } else {
            connectWs();
        }
    }

    function createLampacSource(id, title, endpoint, delayMs, opts) {
        function parseLampacData(data, movie, defaultSeason) {
            var out = [];
            if (!Array.isArray(data)) return out;
            data.forEach(function (el) {
                if (!el || !el.url) return;
                if (el.method && el.method !== 'play' && el.method !== 'call') return;
                var variants = [];
                if (el.quality && typeof el.quality === 'object') {
                    Object.keys(el.quality).forEach(function (qk) {
                        if (el.quality[qk]) {
                            variants.push({ quality: qk, url: el.quality[qk] });
                        }
                    });
                }
                var qLabel = variants.length
                    ? variants.map(function (v) { return v.quality; }).join(' / ')
                    : (el.maxquality || 'HLS');
                out.push({
                    title: el.title || el.name || movie.search_title,
                    season: parseInt(el.s, 10) || defaultSeason || 0,
                    episode: parseInt(el.e, 10) || 0,
                    quality: qLabel,
                    translation: el.translate || el.voice_name || '',
                    url: variants.length ? variants[0].url : el.url,
                    isCall: el.method === 'call',
                    qualities: variants.length > 1 ? variants : null,
                    subtitles: Array.isArray(el.subtitles) ? el.subtitles : []
                });
            });
            return out;
        }

        return {
            id: id,
            title: title,
            enabled: true,
            defaultEnabled: !(opts && opts.defaultEnabled === false),
            movieOnly: Boolean(opts && opts.movieOnly),
            apkOnly: Boolean(opts && opts.apkOnly),
            parse: function (movie, network, log) {
                return new Promise(function (resolve, reject) {
                    var params = [
                        'id=' + encodeURIComponent(movie.id || ''),
                        'imdb_id=' + encodeURIComponent(movie.imdb_id || ''),
                        'kinopoisk_id=' + encodeURIComponent(movie.kinopoisk_id || ''),
                        'title=' + encodeURIComponent(movie.search_title || ''),
                        'original_title=' + encodeURIComponent(movie.original_title || ''),
                        'serial=' + (movie.is_serial ? '1' : '0'),
                        'year=' + encodeURIComponent(movie.year || ''),
                        'rjson=true'
                    ].join('&');
                    var baseUrl = endpoint + '?' + params + '&rchtype=' + encodeURIComponent(getRchType());
                    var rchRetried = false;
                    var hostFallbackUsed = false;
                    var similarFollowed = false;

                    function withNws(u) {
                        if (z01RchState.connectionId && u.indexOf('nws_id=') === -1) {
                            return u + (u.indexOf('?') === -1 ? '?' : '&') + 'nws_id=' + encodeURIComponent(z01RchState.connectionId);
                        }
                        return u;
                    }

                    var runReq = function (overrideUrl) {
                        var url = withNws(overrideUrl || baseUrl);
                        log(title + ' GET ' + url);
                        network.native(url, function (raw) {
                        var json = safeJson(raw);
                        if (!json || typeof json !== 'object') {
                            reject('пустой ответ');
                            return;
                        }
                        if (json.rch) {
                            if (rchRetried || !json.nws) {
                                reject('RCH не ответил');
                                return;
                            }
                            rchRetried = true;
                            log(title + ' -> init RCH ' + json.nws);
                            ensureZ01Rch(json.nws, network, log, function (connId) {
                                if (!connId) {
                                    reject('ошибка подключения RCH');
                                    return;
                                }
                                runReq(overrideUrl);
                            }, true);
                            return;
                        }

                        // Похожие карточки (similar) -> выбираем лучшую по году/названию
                        if (json.type === 'similar' && !similarFollowed && Array.isArray(json.data) && json.data.length) {
                            similarFollowed = true;
                            var targetYear = movie.year ? String(movie.year) : '';
                            var bestSim = json.data.find(function (x) {
                                return x && x.url && targetYear && String(x.year || x.title || '').indexOf(targetYear) !== -1;
                            }) || json.data[0];
                            if (bestSim && bestSim.url) {
                                var simUrl = bestSim.url;
                                if (simUrl.indexOf('rjson=true') === -1) {
                                    simUrl += (simUrl.indexOf('?') === -1 ? '?' : '&') + 'rjson=true';
                                }
                                log(title + ' similar -> ' + (bestSim.title || simUrl));
                                runReq(simUrl);
                                return;
                            }
                        }

                        var direct = parseLampacData(json.data, movie, 0);
                        if (direct.length) {
                            log(title + ' parsed streams: ' + direct.length);
                            resolve(direct);
                            return;
                        }

                        // Сериалы: type === 'season' -> подгружаем сезоны (до 6)
                        if (json.type === 'season' && Array.isArray(json.data) && json.data.length) {
                            var seasons = json.data.slice(0, 6);
                            var allStreams = [];
                            var left = seasons.length;

                            seasons.forEach(function (sObj, sIdx) {
                                var sUrl = sObj.url;
                                if (!sUrl) {
                                    left--;
                                    if (left <= 0) {
                                        if (allStreams.length) resolve(allStreams);
                                        else reject('нет серий');
                                    }
                                    return;
                                }
                                if (sUrl.indexOf('rjson=true') === -1) {
                                    sUrl += (sUrl.indexOf('?') === -1 ? '?' : '&') + 'rjson=true';
                                }
                                sUrl = withNws(sUrl);
                                var sNum = parseInt(sObj.s || (sObj.name && String(sObj.name).replace(/\D+/g, '')), 10) || (sIdx + 1);
                                network.native(sUrl, function (rawS) {
                                    var sJson = safeJson(rawS);
                                    if (sJson && Array.isArray(sJson.data)) {
                                        allStreams = allStreams.concat(parseLampacData(sJson.data, movie, sNum));
                                    }
                                    left--;
                                    if (left <= 0) {
                                        log(title + ' parsed season streams: ' + allStreams.length);
                                        if (allStreams.length) resolve(allStreams);
                                        else reject('нет серий');
                                    }
                                }, function () {
                                    left--;
                                    if (left <= 0) {
                                        if (allStreams.length) resolve(allStreams);
                                        else reject('ошибка сезонов');
                                    }
                                });
                            });
                            return;
                        }

                        reject('не найдено');
                    }, function (err) {
                        var eStr = formatErr(err);
                        log(title + ' ERR: ' + eStr);
                        // Фоллбэк с ru.z01.online на резервный s1.z01.online при 503/DNS
                        if (!hostFallbackUsed && url.indexOf('://ru.z01.online/') !== -1 &&
                            (eStr.indexOf('status=503') !== -1 || eStr.indexOf('status=0') !== -1)) {
                            hostFallbackUsed = true;
                            var fbUrl = url.replace('://ru.z01.online/', '://s1.z01.online/');
                            log(title + ' fallback -> s1.z01.online');
                            runReq(fbUrl);
                            return;
                        }
                        reject(eStr);
                    });
                    };
                    if (delayMs > 0) setTimeout(runReq, delayMs);
                    else runReq();
                });
            }
        };
    }

    // Источники через wtch.ch (РФ, без RCH, без VPN)
    SOURCES.push(
        createLampacSource('wtch_filmixrezka', 'FilmixRezka', 'http://wtch.ch/lite/filmixrezka', 0),
        createLampacSource('wtch_vkmovie', 'VK Видео', 'http://wtch.ch/lite/vkmovie', 150, { movieOnly: true }),
        createLampacSource('wtch_rutube', 'Rutube', 'http://wtch.ch/lite/rutubemovie', 300, { movieOnly: true })
    );

    // Гибридные источники через Z01 (со ступенчатой задержкой и фоллбэком на s1.z01.online)
    SOURCES.push(
        createLampacSource('z01_lift', 'Lift (Z01)', 'http://ru.z01.online/lite/lift', 0, { apkOnly: true }),
        createLampacSource('z01_cdnvideohub', 'CDNVideoHub (Z01)', 'http://ru.z01.online/lite/cdnvideohub', 250, { defaultEnabled: false }),
        createLampacSource('z01_veoveo', 'VeoVeo (Z01)', 'http://ru.z01.online/lite/veoveo', 500),
        createLampacSource('z01_hdvb', 'HDVB (Z01)', 'http://ru.z01.online/lite/hdvb', 750),
        createLampacSource('z01_lordfilm', 'LordFilm (Z01)', 'http://ru.z01.online/lite/lordfilm', 1000, { defaultEnabled: false })
    );

    // =========================================================================
    // 3. Нормализация данных карточки фильма
    // =========================================================================
    function normalizeMovie(raw) {
        var movie = raw || {};
        var releaseDate = movie.release_date || movie.first_air_date || '';
        var year = releaseDate ? String(releaseDate).slice(0, 4) : '';
        var isSerial = Boolean(movie.number_of_seasons || movie.first_air_date);
        var isAnime = movie.original_language === 'ja' || (
            movie.source === 'letov_aniliberty' || Boolean(movie.aniliberty_id)
        ) || (
            Array.isArray(movie.genres) && movie.genres.some(function (g) {
                return g && (g.id === 16 || /аним|anime|мульт/i.test(String(g.name || '')));
            })
        ) || (
            Array.isArray(movie.genre_ids) && movie.genre_ids.indexOf(16) !== -1
        );

        return {
            raw: movie,
            id: movie.id,
            imdb_id: movie.imdb_id || '',
            kinopoisk_id: movie.kinopoisk_id || '',
            search_title: movie.title || movie.name || '',
            original_title: movie.original_title || movie.original_name || '',
            year: year,
            is_serial: isSerial,
            is_anime: isAnime
        };
    }

    // =========================================================================
    // 4. Компонент экрана: Источники -> Сезоны -> Серии / Потоки
    // =========================================================================
    function KinoComponent(object) {
        var self = this;
        var network = new Lampa.Reguest();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var html = $('<div class="kino-root"></div>');
        var topBar = $(
            '<div class="kino-topbar" style="display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: 0.8em 1.5em;">' +
                '<div class="kino-status" style="opacity: 0.9; font-size: 0.95em; flex: 1;"></div>' +
            '</div>'
        );
        var statusEl = topBar.find('.kino-status');
        var copyBtnEl = topBar.find('.kino-copy-btn');

        var movie = normalizeMovie(object.movie);
        var state = {
            pending: 0,
            // sourceState[id] = { id, title, status: 'loading'|'ok'|'error', items: [], error: '' }
            sourceOrder: [],
            sourceState: {},
            logs: [],
            selectedSourceId: null,
            selectedSeason: null,
            selectedTranslation: null
        };
        var destroyed = false;
        var paused = false;

        function addLog(line) {
            state.logs.push(line);
        }

        function getFullLog() {
            var totalItems = 0;
            state.sourceOrder.forEach(function (id) {
                totalItems += state.sourceState[id].items.length;
            });
            return [
                'Kino v' + PLUGIN_VERSION,
                'Movie: title="' + movie.search_title + '" orig="' + movie.original_title + '" year=' + movie.year + ' serial=' + movie.is_serial + ' id=' + movie.id,
                'Total items: ' + totalItems,
                '--- LOG ---'
            ].concat(state.logs)
             .concat(GLOBAL_SEARCH_LOGS.length ? ['--- GLOBAL SEARCH ---'].concat(GLOBAL_SEARCH_LOGS) : [])
             .join('\n');
        }
        LAST_LOG_GETTER = getFullLog;

        copyBtnEl.on('hover:enter click', function (e) {
            e.stopPropagation();
            copyText(getFullLog());
        });

        this.create = function () {
            this.activity.loader(false);

            html.append(topBar);
            html.append(scroll.render());
            scroll.minus(topBar);

            this.startParsing();
            return this.render();
        };

        this.runSingleSource = function (source) {
            var st = state.sourceState[source.id];
            if (!st) return;
            st.status = 'loading';
            st.items = [];
            st.error = '';
            state.pending++;
            if (state.selectedSourceId === null) self.renderView();

            var timeoutPromise = new Promise(function (_, rej) {
                setTimeout(function () { rej('таймаут (25с)'); }, 25000);
            });
            Promise.race([source.parse(movie, network, addLog), timeoutPromise])
                .then(function (items) {
                    if (destroyed) return;
                    st.status = items && items.length ? 'ok' : 'error';
                    st.items = Array.isArray(items) ? items : [];
                    if (!st.items.length) st.error = '0 потоков';
                })
                .catch(function (err) {
                    if (destroyed) return;
                    st.status = 'error';
                    st.error = err && err.message ? err.message : String(err);
                })
                .finally(function () {
                    if (destroyed) return;
                    state.pending = Math.max(0, state.pending - 1);
                    if (state.selectedSourceId === null) {
                        self.renderView();
                    } else {
                        self.updateStatus();
                    }
                    if (state.pending <= 0) {
                        self.activity.loader(false);
                    }
                });
        };

        this.startParsing = function () {
            var isApk = getRchType() === 'apk';
            var activeSources = SOURCES.filter(function (s) {
                return s.enabled &&
                    getBoolSetting('letovkino_src_' + s.id, s.defaultEnabled !== false) &&
                    (!s.movieOnly || !movie.is_serial) &&
                    (!s.apkOnly || isApk) &&
                    (!s.animeOnly || movie.is_anime);
            });
            state.pending = 0;
            state.sourceOrder = [];
            state.sourceState = {};
            state.logs = [];
            state.selectedSourceId = null;
            state.selectedSeason = null;

            activeSources.forEach(function (s) {
                state.sourceOrder.push(s.id);
                state.sourceState[s.id] = {
                    id: s.id,
                    title: s.title,
                    status: 'loading',
                    items: [],
                    error: ''
                };
            });

            this.renderView();

            if (!activeSources.length) {
                this.activity.loader(false);
                return;
            }

            function launchAll() {
                if (destroyed) return;
                activeSources.forEach(function (source) {
                    self.runSingleSource(source);
                });
            }

            // Подтягиваем kinopoisk_id / imdb_id через /externalids (таймаут 2.5с)
            if ((!movie.kinopoisk_id || !movie.imdb_id) && (movie.id || movie.imdb_id)) {
                var extParams = [
                    'id=' + encodeURIComponent(movie.id || ''),
                    'imdb_id=' + encodeURIComponent(movie.imdb_id || ''),
                    'serial=' + (movie.is_serial ? '1' : '0')
                ].join('&');
                var extUrl = 'http://wtch.ch/externalids?' + extParams;
                var extDone = false;
                var finishExt = function () {
                    if (extDone) return;
                    extDone = true;
                    launchAll();
                };
                setTimeout(finishExt, 2500);
                addLog('ExternalIDs GET ' + extUrl);
                network.native(extUrl, function (raw) {
                    var res = safeJson(raw);
                    if (res && typeof res === 'object') {
                        if (!movie.kinopoisk_id && res.kinopoisk_id && String(res.kinopoisk_id) !== '0') {
                            movie.kinopoisk_id = String(res.kinopoisk_id);
                        }
                        if (!movie.imdb_id && res.imdb_id) movie.imdb_id = String(res.imdb_id);
                        addLog('ExternalIDs OK: kp=' + movie.kinopoisk_id + ', imdb=' + movie.imdb_id);
                    }
                    finishExt();
                }, function () {
                    finishExt();
                });
            } else {
                launchAll();
            }
        };

        this.updateStatus = function () {
            var text = 'v' + PLUGIN_VERSION + ' | ' + movie.search_title + (movie.year ? ' (' + movie.year + ')' : '');
            if (state.selectedSourceId !== null) {
                var st = state.sourceState[state.selectedSourceId];
                text += ' → ' + (st ? st.title : state.selectedSourceId);
                if (state.selectedTranslation !== null) {
                    text += ' → ' + state.selectedTranslation;
                }
                if (state.selectedSeason !== null) {
                    text += ' → Сезон ' + state.selectedSeason;
                }
            } else if (state.pending > 0) {
                text += ' — поиск по источникам...';
            } else {
                text += ' — выберите источник';
            }
            statusEl.text(text);
        };

        this.getSeasonsMap = function (items) {
            var map = {};
            items.forEach(function (item) {
                if (item.season && item.season > 0) {
                    if (!map[item.season]) map[item.season] = [];
                    map[item.season].push(item);
                }
            });
            return map;
        };

        this.renderView = function () {
            scroll.clear();
            scroll.reset();
            this.updateStatus();

            // Уровень 1: Список источников (сначала найденные ✅, затем ⏳, внизу ❌)
            if (state.selectedSourceId === null) {
                var rank = { ok: 0, loading: 1, error: 2 };
                var favSrc = getSavedSource(movie);
                var sortedOrder = state.sourceOrder.slice().sort(function (a, b) {
                    var ra = rank[state.sourceState[a].status];
                    var rb = rank[state.sourceState[b].status];
                    if (ra !== rb) return ra - rb;
                    if (favSrc) {
                        if (a === favSrc && b !== favSrc) return -1;
                        if (b === favSrc && a !== favSrc) return 1;
                    }
                    return 0;
                });
                sortedOrder.forEach(function (id) {
                    var st = state.sourceState[id];
                    var isFavSrc = favSrc && id === favSrc;
                    var badge = st.status === 'loading' ? '⏳' : (st.status === 'ok' ? '✅' : '❌');
                    var sub = '';
                    if (st.status === 'loading') {
                        sub = 'Поиск...';
                    } else if (st.status === 'ok') {
                        var sKeys = Object.keys(self.getSeasonsMap(st.items));
                        sub = sKeys.length
                            ? 'Сезонов: ' + sKeys.length + ' • Серий: ' + st.items.length
                            : 'Найдено потоков: ' + st.items.length;
                    } else {
                        sub = humanizeError(st.error) + ' • ОК — повторить';
                    }

                    var bg = st.status === 'ok' ? 'rgba(60,180,90,0.2)' : 'rgba(255,255,255,0.07)';
                    var row = $(
                        '<div class="selector kino-item" style="padding: 1em 1.5em; margin: 0.45em 1em; border-radius: 0.6em; background: ' + bg + ';">' +
                            '<div style="font-size: 1.15em; font-weight: 600;">' + (isFavSrc ? '⭐ ' : '') + badge + ' ' + st.title + (isFavSrc ? ' (последний)' : '') + '</div>' +
                            '<div style="font-size: 0.9em; opacity: 0.8; margin-top: 0.25em;">' + sub + '</div>' +
                        '</div>'
                    );

                    row.on('hover:enter', function () {
                        if (st.status === 'ok' && st.items.length) {
                            state.selectedSourceId = id;
                            state.selectedSeason = null;
                            self.renderView();
                        } else if (st.status === 'error') {
                            var srcObj = SOURCES.find(function (s) { return s.id === id; });
                            if (srcObj) {
                                addLog('RETRY: ' + srcObj.title);
                                self.runSingleSource(srcObj);
                            }
                        } else if (Lampa.Noty) {
                            Lampa.Noty.show(st.title + ': ' + sub);
                        }
                    });

                    row.on('hover:focus', function (e) {
                        scroll.update($(e.target), true);
                    });

                    scroll.append(row);
                });

                this.bindController();
                return;
            }

            // Уровень 2 и 3: Внутри выбранного источника
            var src = state.sourceState[state.selectedSourceId];
            var items = src ? src.items : [];

            // Уровень 2 (сериалы с несколькими озвучками): Выбор озвучки
            var hasEpisodes = items.some(function (it) { return it.season > 0 || it.episode > 0; });
            var translations = [];
            var trCounts = {};
            items.forEach(function (it) {
                var tr = it.translation || '';
                if (tr) {
                    if (translations.indexOf(tr) === -1) translations.push(tr);
                    trCounts[tr] = (trCounts[tr] || 0) + 1;
                }
            });

            if (hasEpisodes && translations.length > 1 && state.selectedTranslation === null) {
                var trBackRow = $(
                    '<div class="selector kino-item" style="padding: 0.85em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.14);">' +
                        '<div style="font-size: 1.05em; font-weight: 600;">⬅️ Все источники</div>' +
                    '</div>'
                );
                trBackRow.on('hover:enter', function () {
                    state.selectedSourceId = null;
                    self.renderView();
                });
                trBackRow.on('hover:focus', function (e) {
                    scroll.update($(e.target), true);
                });
                scroll.append(trBackRow);

                var savedVoice = getSavedVoice(movie);
                if (savedVoice && translations.indexOf(savedVoice) > 0) {
                    translations = [savedVoice].concat(translations.filter(function (x) { return x !== savedVoice; }));
                }

                translations.forEach(function (tr) {
                    var isFav = savedVoice && tr === savedVoice;
                    var trRow = $(
                        '<div class="selector kino-item" style="padding: 1em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.08);">' +
                            '<div style="font-size: 1.15em; font-weight: 600;">' + (isFav ? '⭐ ' : '🎙 ') + tr + (isFav ? ' (последняя)' : '') + '</div>' +
                            '<div style="font-size: 0.88em; opacity: 0.75; margin-top: 0.3em;">Серий: ' + trCounts[tr] + '</div>' +
                        '</div>'
                    );
                    trRow.on('hover:enter', function () {
                        state.selectedTranslation = tr;
                        state.selectedSeason = null;
                        self.renderView();
                    });
                    trRow.on('hover:focus', function (e) {
                        scroll.update($(e.target), true);
                    });
                    scroll.append(trRow);
                });

                this.bindController();
                return;
            }

            var filteredItems = state.selectedTranslation !== null
                ? items.filter(function (it) { return (it.translation || '') === state.selectedTranslation; })
                : items;
            var seasonsMap = this.getSeasonsMap(filteredItems);
            var seasonKeys = Object.keys(seasonsMap).map(Number).sort(function (a, b) { return a - b; });

            // Уровень 3 (сериалы): Папки сезонов внутри выбранной озвучки
            if (seasonKeys.length > 0 && state.selectedSeason === null) {
                var backToPrevLabel = state.selectedTranslation !== null ? '⬅️ Озвучки (' + src.title + ')' : '⬅️ Все источники';
                var backToPrev = $(
                    '<div class="selector kino-item" style="padding: 0.85em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.14);">' +
                        '<div style="font-size: 1.05em; font-weight: 600;">' + backToPrevLabel + '</div>' +
                    '</div>'
                );
                backToPrev.on('hover:enter', function () {
                    if (state.selectedTranslation !== null) {
                        state.selectedTranslation = null;
                    } else {
                        state.selectedSourceId = null;
                    }
                    self.renderView();
                });
                backToPrev.on('hover:focus', function (e) {
                    scroll.update($(e.target), true);
                });
                scroll.append(backToPrev);

                seasonKeys.forEach(function (sNum) {
                    var eps = seasonsMap[sNum];
                    var folder = $(
                        '<div class="selector kino-item" style="padding: 1em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.09);">' +
                            '<div style="font-size: 1.15em; font-weight: 600;">📁 Сезон ' + sNum + '</div>' +
                            '<div style="font-size: 0.9em; opacity: 0.75; margin-top: 0.25em;">Серий: ' + eps.length + '</div>' +
                        '</div>'
                    );

                    folder.on('hover:enter', function () {
                        state.selectedSeason = sNum;
                        self.renderView();
                    });

                    folder.on('hover:focus', function (e) {
                        scroll.update($(e.target), true);
                    });

                    scroll.append(folder);
                });

                this.bindController();
                return;
            }

            // Уровень 4 (серии выбранного сезона) или Уровень 2 (фильм)
            var itemsToShow = (state.selectedSeason !== null && seasonsMap[state.selectedSeason])
                ? seasonsMap[state.selectedSeason]
                : filteredItems;

            var backLabel = state.selectedSeason !== null
                ? '⬅️ Сезоны'
                : (state.selectedTranslation !== null ? '⬅️ Озвучки (' + src.title + ')' : '⬅️ Все источники');
            var backRow = $(
                '<div class="selector kino-item" style="padding: 0.85em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.14);">' +
                    '<div style="font-size: 1.05em; font-weight: 600;">' + backLabel + '</div>' +
                '</div>'
            );
            backRow.on('hover:enter', function () {
                if (state.selectedSeason !== null) {
                    state.selectedSeason = null;
                } else if (state.selectedTranslation !== null) {
                    state.selectedTranslation = null;
                } else {
                    state.selectedSourceId = null;
                }
                self.renderView();
            });
            backRow.on('hover:focus', function (e) {
                scroll.update($(e.target), true);
            });
            scroll.append(backRow);

            itemsToShow.forEach(function (item, idx) {
                var watched = isEpisodeWatched(movie, item);
                var row = $(
                    '<div class="selector kino-item" style="padding: 1em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: ' + (watched ? 'rgba(90,210,130,0.13)' : 'rgba(255,255,255,0.08)') + ';">' +
                        '<div style="font-size: 1.1em; font-weight: 600;">' + (watched ? '✓ ' : '') + (item.title || movie.search_title) + '</div>' +
                        '<div style="font-size: 0.88em; opacity: 0.75; margin-top: 0.3em;">' +
                            [src.title, item.translation, item.quality, watched ? 'Просмотрено (удерживать ОК — снять)' : ''].filter(Boolean).join(' • ') +
                        '</div>' +
                    '</div>'
                );

                row.on('hover:long', function () {
                    if (!item.season && !item.episode) return;
                    var nextState = !isEpisodeWatched(movie, item);
                    setEpisodeWatched(movie, item, nextState);
                    if (Lampa.Noty) Lampa.Noty.show(nextState ? 'Отмечено как просмотрено' : 'Метка «Просмотрено» снята');
                    self.renderView();
                });

                row.on('hover:enter', function () {
                    function resolveCallItem(target, onOk, onErr) {
                        var callUrl = target.url;
                        if (callUrl.indexOf('rjson=true') === -1) {
                            callUrl += (callUrl.indexOf('?') === -1 ? '?' : '&') + 'rjson=true';
                        }
                        if (z01RchState.connectionId && callUrl.indexOf('nws_id=') === -1) {
                            callUrl += '&nws_id=' + encodeURIComponent(z01RchState.connectionId);
                        }
                        addLog('CALL: ' + callUrl);
                        network.native(callUrl, function (rawCall) {
                            var res = safeJson(rawCall);
                            if (!res || !res.url) {
                                if (onErr) onErr();
                                return;
                            }
                            var resolvedVars = [];
                            if (res.quality && typeof res.quality === 'object') {
                                Object.keys(res.quality).forEach(function (qk) {
                                    if (res.quality[qk]) resolvedVars.push({ quality: qk, url: res.quality[qk] });
                                });
                            }
                            target.url = resolvedVars.length ? resolvedVars[0].url : res.url;
                            target.qualities = resolvedVars.length > 1 ? resolvedVars : null;
                            if (Array.isArray(res.subtitles) && res.subtitles.length) target.subtitles = res.subtitles;
                            target.isCall = false;
                            if (onOk) onOk(target);
                        }, function (err) {
                            addLog('CALL ERR: ' + formatErr(err));
                            if (onErr) onErr();
                        });
                    }

                    function resolveKodikItem(target, onOk, onErr) {
                        var plink = target.url;
                        addLog('KODIK HTML: ' + plink);
                        network.native(plink, function (htmlStr) {
                            var txt = typeof htmlStr === 'string' ? htmlStr : '';
                            function grab(name) {
                                var m = txt.match(new RegExp('var\\s+' + name + '\\s*=\\s*[\'"]([^\'"]*)[\'"]'));
                                if (!m) m = txt.match(new RegExp(name + '\\s*:\\s*[\'"]([^\'"]*)[\'"]'));
                                return m ? m[1] : '';
                            }
                            var um = plink.match(/\/(video|seria|serial)\/(\d+)\/([a-f0-9]+)/);
                            if (!um) {
                                if (onErr) onErr();
                                return;
                            }
                            var postData = [
                                'd=' + encodeURIComponent(grab('domain') || 'kodikplayer.com'),
                                'd_sign=' + encodeURIComponent(grab('d_sign')),
                                'pd=' + encodeURIComponent(grab('pd') || 'kodikplayer.com'),
                                'pd_sign=' + encodeURIComponent(grab('pd_sign')),
                                'ref=' + encodeURIComponent(grab('ref')),
                                'ref_sign=' + encodeURIComponent(grab('ref_sign')),
                                'bad_user=false',
                                'cdn_is_working=true',
                                'type=' + encodeURIComponent(um[1]),
                                'id=' + encodeURIComponent(um[2]),
                                'hash=' + encodeURIComponent(um[3]),
                                'info=%7B%7D'
                            ].join('&');
                            addLog('KODIK POST https://kodikres.com/ftor');
                            network.native('https://kodikres.com/ftor', function (rawFtor) {
                                var res = safeJson(rawFtor);
                                var links = res && res.links ? res.links : null;
                                if (!links) {
                                    if (onErr) onErr();
                                    return;
                                }
                                function decodeKodik(s) {
                                    if (!s || s.indexOf('http') === 0 || s.indexOf('//') === 0) {
                                        return s && s.indexOf('//') === 0 ? ('https:' + s) : s;
                                    }
                                    var rotated = '';
                                    for (var i = 0; i < s.length; i++) {
                                        var c = s.charCodeAt(i);
                                        if (c >= 65 && c <= 90) rotated += String.fromCharCode(((c - 65 + 18) % 26) + 65);
                                        else if (c >= 97 && c <= 122) rotated += String.fromCharCode(((c - 97 + 18) % 26) + 97);
                                        else rotated += s.charAt(i);
                                    }
                                    while (rotated.length % 4 !== 0) rotated += '=';
                                    try {
                                        var dec = atob(rotated);
                                        return dec.indexOf('//') === 0 ? ('https:' + dec) : dec;
                                    } catch (e) {
                                        return '';
                                    }
                                }
                                var kVars = [];
                                Object.keys(links).sort(function (a, b) {
                                    return (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0);
                                }).forEach(function (qk) {
                                    var arr = links[qk];
                                    if (Array.isArray(arr) && arr[0] && arr[0].src) {
                                        var u = decodeKodik(arr[0].src);
                                        if (u) kVars.push({ quality: qk + 'p', url: u });
                                    }
                                });
                                if (!kVars.length) {
                                    if (onErr) onErr();
                                    return;
                                }
                                target.url = kVars[0].url;
                                target.qualities = kVars.length > 1 ? kVars : null;
                                target.isKodik = false;
                                if (onOk) onOk(target);
                            }, function (err) {
                                addLog('KODIK FTOR ERR: ' + formatErr(err));
                                if (onErr) onErr();
                            }, postData, {
                                headers: {
                                    'Referer': plink,
                                    'Origin': 'https://kodikres.com',
                                    'X-Requested-With': 'XMLHttpRequest',
                                    'Content-Type': 'application/x-www-form-urlencoded'
                                }
                            });
                        }, function (err) {
                            addLog('KODIK HTML ERR: ' + formatErr(err));
                            if (onErr) onErr();
                        }, false, {
                            dataType: 'text',
                            headers: { 'Referer': 'https://kodikplayer.com/' }
                        });
                    }

                    function buildPlayerItem(el, chosenUrl, isCurrent) {
                        var obj = {
                            title: el.title || movie.search_title,
                            url: chosenUrl || el.url
                        };
                        if (!isCurrent && (el.isCall || el.isKodik)) {
                            obj.url = function (call) {
                                var onDone = function () {
                                    if (el.season || el.episode) setEpisodeWatched(movie, el, true);
                                    addLog('PLAY NEXT: ' + el.url);
                                    obj.url = el.url;
                                    call();
                                };
                                var onFail = function () {
                                    obj.url = '';
                                    call();
                                };
                                if (el.isKodik) resolveKodikItem(el, onDone, onFail);
                                else resolveCallItem(el, onDone, onFail);
                            };
                        }
                        if (el.subtitles && el.subtitles.length) {
                            obj.subtitles = el.subtitles;
                        }
                        return obj;
                    }

                    function startPlay(chosenUrl) {
                        if (state.selectedSourceId) setSavedSource(movie, state.selectedSourceId);
                        if (state.selectedTranslation || item.translation) {
                            setSavedVoice(movie, state.selectedTranslation || item.translation);
                        }
                        if (item.season || item.episode) setEpisodeWatched(movie, item, true);
                        try {
                            if (Lampa.Favorite && Lampa.Favorite.add && movie.raw && movie.raw.id) {
                                Lampa.Favorite.add('history', movie.raw);
                            }
                        } catch (e) {}
                        var playlist = itemsToShow.map(function (el, i) {
                            return buildPlayerItem(el, i === idx ? chosenUrl : el.url, i === idx);
                        });
                        addLog('PLAY: ' + playlist[idx].url);
                        Lampa.Player.play(playlist[idx]);
                        Lampa.Player.playlist(playlist);
                        if (item.season || item.episode) self.renderView();
                    }

                    function chooseAndPlay(targetItem) {
                        if (targetItem.qualities && targetItem.qualities.length > 1 && Lampa.Select && Lampa.Select.show) {
                            Lampa.Select.show({
                                title: (targetItem.translation || targetItem.title || 'Качество'),
                                items: targetItem.qualities.map(function (q) {
                                    return {
                                        title: q.quality,
                                        url: q.url
                                    };
                                }),
                                onSelect: function (selected) {
                                    Lampa.Controller.toggle('content');
                                    startPlay(selected.url);
                                },
                                onBack: function () {
                                    Lampa.Controller.toggle('content');
                                }
                            });
                        } else {
                            startPlay(targetItem.url);
                        }
                    }

                    if (item.isCall) {
                        if (Lampa.Noty) Lampa.Noty.show('Получение ссылки...');
                        resolveCallItem(item, function () {
                            chooseAndPlay(item);
                        }, function () {
                            if (Lampa.Noty) Lampa.Noty.show('Источник не отдал видео — выберите другой');
                        });
                    } else if (item.isKodik) {
                        if (Lampa.Noty) Lampa.Noty.show('Получение ссылки Kodik...');
                        resolveKodikItem(item, function () {
                            chooseAndPlay(item);
                        }, function () {
                            if (Lampa.Noty) Lampa.Noty.show('Источник не отдал видео — выберите другой');
                        });
                    } else {
                        chooseAndPlay(item);
                    }
                });

                row.on('hover:focus', function (e) {
                    scroll.update($(e.target), true);
                });

                scroll.append(row);
            });

            this.bindController();
        };

        this.bindController = function () {
            var activeCtrl = (Lampa.Controller.enabled && Lampa.Controller.enabled()) ? Lampa.Controller.enabled().name : '';
            if (paused || (activeCtrl && activeCtrl !== 'content')) return;
            Lampa.Controller.collectionSet(scroll.render());
            var first = scroll.render().find('.selector').first()[0] || false;
            Lampa.Controller.collectionFocus(first, scroll.render());
            Lampa.Controller.toggle('content');
        };

        this.start = function () {
            paused = false;
            Lampa.Controller.add('content', {
                toggle: function () {
                    Lampa.Controller.collectionSet(scroll.render());
                    Lampa.Controller.collectionFocus(scroll.render().find('.selector').first()[0] || false, scroll.render());
                },
                left: function () {
                    if (Navigator.canmove('left')) Navigator.move('left');
                    else Lampa.Controller.toggle('menu');
                },
                right: function () {
                    Navigator.move('right');
                },
                up: function () {
                    if (Navigator.canmove('up')) Navigator.move('up');
                    else Lampa.Controller.toggle('head');
                },
                down: function () {
                    Navigator.move('down');
                },
                back: function () {
                    if (state.selectedSeason !== null) {
                        state.selectedSeason = null;
                        self.renderView();
                    } else if (state.selectedTranslation !== null) {
                        state.selectedTranslation = null;
                        self.renderView();
                    } else if (state.selectedSourceId !== null) {
                        state.selectedSourceId = null;
                        self.renderView();
                    } else {
                        Lampa.Activity.backward();
                    }
                }
            });

            Lampa.Controller.toggle('content');
        };

        this.pause = function () {
            paused = true;
        };
        this.stop = function () {};

        this.render = function () {
            return html;
        };

        this.destroy = function () {
            destroyed = true;
            network.clear();
            scroll.destroy();
            html.remove();
        };
    }

    // =========================================================================
    // 5. Кнопка внутри карточки фильма + регистрация плагина
    // =========================================================================
    function addButtonToCard(e) {
        if (e.type !== 'complite') return;

        var render = e.object.activity.render();
        if (render.find('.button--kino').length) return;
        var drawerContainer = render.find('.buttons--container').first();
        var torrentBtn = render.find('.view--torrent').first();
        var container = drawerContainer.length
            ? drawerContainer
            : render.find('.full-start-new__buttons, .full-start__buttons').first();
        if (!container.length && !torrentBtn.length) return;

        var btn = $(
            '<div class="full-start__button selector view--online button--kino">' +
                '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">' +
                    '<path d="M8 5v14l11-7z"/>' +
                '</svg>' +
                '<span>' + BUTTON_NAME + '</span>' +
            '</div>'
        );

        btn.on('hover:enter', function () {
            Lampa.Activity.push({
                url: '',
                title: PLUGIN_NAME,
                component: PLUGIN_ID,
                movie: e.data.movie,
                page: 1
            });
        });

        if (drawerContainer.length) {
            drawerContainer.prepend(btn);
        } else if (torrentBtn.length) {
            torrentBtn.before(btn);
        } else {
            container.append(btn);
        }
    }

    function injectStyles() {
        if (document.getElementById('kino-plugin-styles')) return;
        var css = [
            '.kino-item, .kino-copy-btn { transition: transform 0.12s ease, box-shadow 0.12s ease, background 0.12s ease; }',
            '.kino-item.focus, .kino-item.hover {',
            '  background: rgba(255, 255, 255, 0.28) !important;',
            '  box-shadow: 0 0 0 3px #ffffff, 0 8px 24px rgba(0, 0, 0, 0.45);',
            '  transform: scale(1.012);',
            '}',
            '.kino-copy-btn.focus, .kino-copy-btn.hover {',
            '  background: rgba(255, 190, 0, 0.55) !important;',
            '  box-shadow: 0 0 0 3px #ffffff;',
            '}'
        ].join('\n');
        var style = document.createElement('style');
        style.id = 'kino-plugin-styles';
        style.textContent = css;
        document.head.appendChild(style);
    }

    function openMovieCard(element, close) {
            if (typeof close === 'function') close();
            if (!element) return;
            var openFallback = function () {
                Lampa.Activity.push({
                    url: '',
                    title: PLUGIN_NAME + ' — ' + (element.title || element.name || ''),
                    component: PLUGIN_ID,
                    movie: element,
                    page: 1
                });
            };
            var q = element.original_title || element.title || element.name || '';
            if (!q || !Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || !Lampa.Api.sources.tmdb.search) {
                openFallback();
                return;
            }
            Lampa.Api.sources.tmdb.search({ query: encodeURIComponent(q) }, function (res) {
                var list = [];
                if (Array.isArray(res)) {
                    res.forEach(function (group) {
                        if (group && Array.isArray(group.results)) list = list.concat(group.results);
                    });
                }
                var targetYear = element.release_date ? String(element.release_date).slice(0, 4) : '';
                var best = list.find(function (c) {
                    var cy = String(c.release_date || c.first_air_date || '').slice(0, 4);
                    return targetYear && cy === targetYear;
                }) || list[0];
                if (best && best.id) {
                    if (element.kinopoisk_id && !best.kinopoisk_id) best.kinopoisk_id = element.kinopoisk_id;
                    if (element.imdb_id && !best.imdb_id) best.imdb_id = element.imdb_id;
                    Lampa.Activity.push({
                        url: '',
                        component: 'full',
                        id: best.id,
                        method: best.name ? 'tv' : 'movie',
                        card: best,
                        source: 'tmdb'
                    });
                } else {
                    openFallback();
                }
            }, openFallback);
    }

    function resolveFullCard(card, oncomplite, onerror) {
        if (!card) {
            if (onerror) onerror();
            return;
        }
        var fallbackFull = function () {
            var safeMovie = $.extend({
                overview: '',
                tagline: '',
                backdrop_path: '',
                poster_path: '',
                production_countries: [],
                production_companies: [],
                networks: [],
                created_by: [],
                origin_country: [],
                genres: [],
                spoken_languages: [],
                seasons: [],
                keywords: { results: [], keywords: [] },
                budget: 0,
                revenue: 0,
                status: '',
                vote_average: 0,
                vote_count: 0,
                runtime: 0
            }, card);
            oncomplite({
                movie: safeMovie,
                persons: { cast: [], crew: [] },
                simular: { results: [] },
                recomend: { results: [] },
                videos: { results: [] }
            });
        };
        if (!Lampa.Api || !Lampa.Api.sources || !Lampa.Api.sources.tmdb || !Lampa.Api.sources.tmdb.search) {
            fallbackFull();
            return;
        }
        var queries = [];
        if (card.original_title) queries.push(card.original_title);
        if (card.title && queries.indexOf(card.title) === -1) queries.push(card.title);
        if (!queries.length) {
            fallbackFull();
            return;
        }
        function tryTmdb(idx) {
            if (idx >= queries.length) {
                fallbackFull();
                return;
            }
            Lampa.Api.sources.tmdb.search({ query: encodeURIComponent(queries[idx]) }, function (res) {
                var list = [];
                if (Array.isArray(res)) {
                    res.forEach(function (g) {
                        if (g && Array.isArray(g.results)) list = list.concat(g.results);
                    });
                }
                var targetYear = card.release_date ? String(card.release_date).slice(0, 4) : '';
                var best = list.find(function (c) {
                    var cy = String(c.release_date || c.first_air_date || '').slice(0, 4);
                    return targetYear && cy === targetYear;
                }) || list[0];
                if (best && best.id && Lampa.Api.sources.tmdb.full) {
                    if (card.kinopoisk_id && !best.kinopoisk_id) best.kinopoisk_id = card.kinopoisk_id;
                    if (card.imdb_id && !best.imdb_id) best.imdb_id = card.imdb_id;
                    Lampa.Api.sources.tmdb.full({
                        id: best.id,
                        method: best.name ? 'tv' : 'movie',
                        card: best
                    }, oncomplite, fallbackFull);
                } else {
                    tryTmdb(idx + 1);
                }
            }, function () {
                tryTmdb(idx + 1);
            });
        }
        tryTmdb(0);
    }

    function registerMenuFeed() {
        try {
            if (!window.Lampa || !Lampa.Api || !Lampa.Api.sources) return;

            var filmixDev = 'user_dev_apk=2.0.1&user_dev_id=1234567890abcdef&user_dev_name=Android&user_dev_os=14&user_dev_token=&user_dev_vendor=Google';
            function mapFilmixCard(it) {
                var yr = it.year ? String(it.year) : '';
                var isSer = Boolean(it.is_serial);
                var desc = String(it.short_story || it.description || '').replace(/<[^>]+>/g, '').trim();
                var fxGenres = Array.isArray(it.categories)
                    ? it.categories.map(function (g, idx) { return { id: idx + 1, name: String(g) }; })
                    : [];
                var fxCountries = Array.isArray(it.countries)
                    ? it.countries.map(function (c) { return { name: String(c) }; })
                    : [];
                return {
                    id: it.id,
                    source: 'letov_filmix',
                    title: it.title || it.original_name || '',
                    name: it.title || it.original_name || '',
                    original_title: it.original_name || '',
                    original_name: it.original_name || '',
                    overview: desc,
                    genres: fxGenres,
                    production_countries: fxCountries,
                    release_date: yr ? (yr + '-01-01') : '',
                    first_air_date: (isSer && yr) ? (yr + '-01-01') : '',
                    number_of_seasons: isSer ? 1 : 0,
                    img: it.poster || '',
                    poster_path: '',
                    vote_average: parseFloat(it.kp_rating || it.imdb_rating || 0) || 0
                };
            }

            function fetchFilmixList(queryPart, page, onOk, onErr) {
                var net = new Lampa.Reguest();
                var url = 'http://filmixapp.cyou/api/v2/catalog?page=' + (page || 1) + '&' + queryPart + '&' + filmixDev;
                net.native(url, function (raw) {
                    var list = safeJson(raw);
                    var cards = Array.isArray(list) ? list.map(mapFilmixCard) : [];
                    onOk({
                        results: cards,
                        page: page || 1,
                        total_pages: cards.length >= 15 ? 20 : (page || 1),
                        url: queryPart
                    });
                }, function () {
                    if (onErr) onErr();
                });
            }

            Lampa.Api.sources.letov_filmix = {
                main: function (params, oncomplite) {
                    var parts = [
                        { title: 'Filmix • Новинки', url: 'orderby=date&orderdir=desc' },
                        { title: 'Filmix • Популярные', url: 'orderby=rating&orderdir=desc' },
                        { title: 'Filmix • Фильмы', url: 'filter=s0&orderby=date&orderdir=desc' },
                        { title: 'Filmix • Сериалы', url: 'filter=s7&orderby=date&orderdir=desc' },
                        { title: 'Filmix • Мультфильмы', url: 'filter=s14&orderby=date&orderdir=desc' }
                    ];
                    var status = new Lampa.Status(parts.length);
                    status.onComplite = function (data) {
                        var rows = [];
                        parts.forEach(function (p, i) {
                            if (data[i] && data[i].results && data[i].results.length) {
                                rows.push({
                                    title: p.title,
                                    results: data[i].results.slice(0, 12),
                                    url: p.url,
                                    source: 'letov_filmix',
                                    page: 1,
                                    total_pages: data[i].total_pages
                                });
                            }
                        });
                        oncomplite(rows);
                    };
                    parts.forEach(function (p, i) {
                        fetchFilmixList(p.url, 1, function (res) { status.append(i, res); }, function () { status.error(); });
                    });
                },
                list: function (params, oncomplite, onerror) {
                    fetchFilmixList(params.url || 'orderby=date&orderdir=desc', params.page || 1, function (res) {
                        res.title = params.title || 'Filmix';
                        res.source = 'letov_filmix';
                        oncomplite(res);
                    }, onerror);
                },
                full: function (params, oncomplite, onerror) {
                    resolveFullCard(params && params.card, oncomplite, onerror);
                },
                clear: function () {}
            };

            var kodikToken = '41dd95f84c21719b09d6c71182237a25';
            var kodikNextPages = {};

            function mapKodikCard(it) {
                var md = it.material_data || {};
                var yr = it.year ? String(it.year) : '';
                var isSer = Boolean(it.type && String(it.type).indexOf('serial') !== -1);
                var isAni = Boolean(it.type && String(it.type).indexOf('anime') !== -1);
                var kGenres = Array.isArray(md.all_genres)
                    ? md.all_genres.map(function (g, idx) { return { id: isAni ? 16 : (idx + 1), name: String(g) }; })
                    : (isAni ? [{ id: 16, name: 'Аниме' }] : []);
                var kCountries = Array.isArray(md.countries)
                    ? md.countries.map(function (c) { return { name: String(c) }; })
                    : [];
                return {
                    id: it.id,
                    kinopoisk_id: it.kinopoisk_id ? String(it.kinopoisk_id) : '',
                    imdb_id: it.imdb_id ? String(it.imdb_id) : '',
                    source: 'letov_kodik',
                    original_language: isAni ? 'ja' : '',
                    title: it.title || it.title_orig || '',
                    name: it.title || it.title_orig || '',
                    original_title: it.title_orig || '',
                    original_name: it.title_orig || '',
                    overview: md.description ? String(md.description) : '',
                    genres: kGenres,
                    production_countries: kCountries,
                    release_date: yr ? (yr + '-01-01') : '',
                    first_air_date: (isSer && yr) ? (yr + '-01-01') : '',
                    number_of_seasons: isSer ? 1 : 0,
                    img: md.poster_url || md.anime_poster_url || md.drama_poster_url || '',
                    poster_path: '',
                    vote_average: parseFloat(md.kinopoisk_rating || md.imdb_rating || md.shikimori_rating || 0) || 0
                };
            }

            function fetchKodikList(queryPart, page, onOk, onErr) {
                var net = new Lampa.Reguest();
                var p = page || 1;
                var url = (p > 1 && kodikNextPages[queryPart + '_' + p])
                    ? kodikNextPages[queryPart + '_' + p]
                    : ('https://kodik-api.com/list?token=' + kodikToken + '&with_material_data=true&limit=40&' + queryPart);
                net.native(url, function (raw) {
                    var json = safeJson(raw);
                    var arr = json && Array.isArray(json.results) ? json.results : [];
                    if (json && json.next_page) {
                        kodikNextPages[queryPart + '_' + (p + 1)] = json.next_page;
                    }
                    var seen = {};
                    var cards = [];
                    arr.forEach(function (it) {
                        if (!it) return;
                        var md = it.material_data || {};
                        if (!(md.poster_url || md.anime_poster_url || md.drama_poster_url)) return;
                        var dk = it.kinopoisk_id || it.imdb_id || (it.title + '_' + (it.year || ''));
                        if (seen[dk]) return;
                        seen[dk] = true;
                        cards.push(mapKodikCard(it));
                    });
                    onOk({
                        results: cards,
                        page: p,
                        total_pages: (json && json.next_page) ? (p + 5) : p,
                        url: queryPart
                    });
                }, function () {
                    if (onErr) onErr();
                });
            }

            Lampa.Api.sources.letov_kodik = {
                main: function (params, oncomplite) {
                    var parts = [
                        { title: 'Kodik • Свежие аниме', url: 'types=anime-serial,anime&sort=updated_at' },
                        { title: 'Kodik • Дорамы и сериалы', url: 'types=foreign-serial&sort=updated_at' },
                        { title: 'Kodik • Фильмы', url: 'types=foreign-movie,russian-movie&sort=updated_at' },
                        { title: 'Kodik • Топ аниме', url: 'types=anime-serial,anime&sort=kinopoisk_rating' }
                    ];
                    var status = new Lampa.Status(parts.length);
                    status.onComplite = function (data) {
                        var rows = [];
                        parts.forEach(function (p, i) {
                            if (data[i] && data[i].results && data[i].results.length) {
                                rows.push({
                                    title: p.title,
                                    results: data[i].results.slice(0, 12),
                                    url: p.url,
                                    source: 'letov_kodik',
                                    page: 1,
                                    total_pages: data[i].total_pages
                                });
                            }
                        });
                        oncomplite(rows);
                    };
                    parts.forEach(function (p, i) {
                        fetchKodikList(p.url, 1, function (res) { status.append(i, res); }, function () { status.error(); });
                    });
                },
                list: function (params, oncomplite, onerror) {
                    fetchKodikList(params.url || 'types=anime-serial,anime&sort=updated_at', params.page || 1, function (res) {
                        res.title = params.title || 'Kodik';
                        res.source = 'letov_kodik';
                        oncomplite(res);
                    }, onerror);
                },
                full: function (params, oncomplite, onerror) {
                    resolveFullCard(params && params.card, oncomplite, onerror);
                },
                clear: function () {}
            };

            var addMenuBtns = function () {
                var list = $('.menu .menu__list').eq(0);
                if (!list.length) return;
                if (!list.find('.letovkino-menu-filmix').length) {
                    var fxItem = $(
                        '<li class="menu__item selector letovkino-menu-filmix">' +
                            '<div class="menu__ico"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg></div>' +
                            '<div class="menu__text">Filmix</div>' +
                        '</li>'
                    );
                    fxItem.on('hover:enter', function () {
                        Lampa.Activity.push({
                            url: '',
                            title: 'Filmix',
                            component: 'main',
                            source: 'letov_filmix',
                            page: 1
                        });
                    });
                    list.append(fxItem);
                }
                if (!list.find('.letovkino-menu-kodik').length) {
                    var kodikItem = $(
                        '<li class="menu__item selector letovkino-menu-kodik">' +
                            '<div class="menu__ico"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></div>' +
                            '<div class="menu__text">Kodik</div>' +
                        '</li>'
                    );
                    kodikItem.on('hover:enter', function () {
                        Lampa.Activity.push({
                            url: '',
                            title: 'Kodik',
                            component: 'main',
                            source: 'letov_kodik',
                            page: 1
                        });
                    });
                    list.append(kodikItem);
                }
            };
            addMenuBtns();
            setTimeout(addMenuBtns, 1500);
        } catch (e) {}
    }

    function registerSearchSources() {
        if (!window.Lampa || !Lampa.Search || !Lampa.Search.addSource) return;

        if (getBoolSetting('letovkino_search_tabs', true)) {

        function decodeQuery(rawQ) {
            var s = rawQ ? String(rawQ) : '';
            try {
                if (s.indexOf('%') !== -1) s = decodeURIComponent(s);
            } catch (e) {}
            return s.trim();
        }

        // Вкладка поиска: Filmix
        var filmixNet = new Lampa.Reguest();
        Lampa.Search.addSource({
            title: 'Filmix',
            search: function (params, oncomplite) {
                var q = decodeQuery(params && params.query);
                if (!q) {
                    oncomplite([]);
                    return;
                }
                var url = 'http://filmixapp.cyou/api/v2/search?story=' + encodeURIComponent(q) +
                    '&user_dev_apk=2.0.1&user_dev_id=1234567890abcdef&user_dev_name=Android&user_dev_os=14&user_dev_token=&user_dev_vendor=Google';
                addSearchLog('Search[Filmix] q="' + q + '"');
                filmixNet.clear();
                filmixNet.native(url, function (raw) {
                    var list = safeJson(raw);
                    addSearchLog('Search[Filmix] OK count=' + (Array.isArray(list) ? list.length : 'non-array'));
                    if (!Array.isArray(list) || !list.length) {
                        oncomplite([]);
                        return;
                    }
                    var cards = list.slice(0, 24).map(function (it) {
                        var yr = it.year ? String(it.year) : '';
                        return {
                            id: it.id,
                            title: it.title || it.original_name || '',
                            name: it.title || it.original_name || '',
                            original_title: it.original_name || '',
                            release_date: yr ? (yr + '-01-01') : '',
                            first_air_date: (it.is_serial && yr) ? (yr + '-01-01') : '',
                            number_of_seasons: it.is_serial ? 1 : 0,
                            img: it.poster || '',
                            poster_path: ''
                        };
                    });
                    oncomplite([{ title: 'Filmix', results: cards }]);
                }, function (err) {
                    addSearchLog('Search[Filmix] ERR: ' + formatErr(err));
                    oncomplite([]);
                });
            },
            onCancel: function () {
                filmixNet.clear();
            },
            params: {
                lazy: false,
                align_left: true,
                is_parser: true
            },
            onMore: function () {},
            onSelect: function (params, close) {
                openMovieCard(params && params.element, close);
            }
        });

        // Вкладка поиска: Kodik
        var kodikNet = new Lampa.Reguest();
        Lampa.Search.addSource({
            title: 'Kodik',
            search: function (params, oncomplite) {
                var q = decodeQuery(params && params.query);
                if (!q) {
                    oncomplite([]);
                    return;
                }
                var url = 'https://kodik-api.com/search?token=41dd95f84c21719b09d6c71182237a25&title=' +
                    encodeURIComponent(q) + '&with_material_data=true&limit=40';
                addSearchLog('Search[Kodik] q="' + q + '"');
                kodikNet.clear();
                kodikNet.native(url, function (raw) {
                    var data = safeJson(raw);
                    var list = data && Array.isArray(data.results) ? data.results : [];
                    addSearchLog('Search[Kodik] OK count=' + list.length);
                    if (!list.length) {
                        oncomplite([]);
                        return;
                    }
                    var seen = {};
                    var cards = [];
                    list.forEach(function (it) {
                        if (!it) return;
                        var dedupKey = it.kinopoisk_id || it.imdb_id || (it.title + '_' + (it.year || ''));
                        if (seen[dedupKey]) return;
                        seen[dedupKey] = true;
                        var yr = it.year ? String(it.year) : '';
                        var isSer = Boolean(it.type && String(it.type).indexOf('serial') !== -1);
                        var poster = (it.material_data && it.material_data.poster_url) ? it.material_data.poster_url : '';
                        cards.push({
                            id: it.id,
                            kinopoisk_id: it.kinopoisk_id ? String(it.kinopoisk_id) : '',
                            imdb_id: it.imdb_id ? String(it.imdb_id) : '',
                            title: it.title || it.title_orig || '',
                            name: it.title || it.title_orig || '',
                            original_title: it.title_orig || '',
                            release_date: yr ? (yr + '-01-01') : '',
                            first_air_date: (isSer && yr) ? (yr + '-01-01') : '',
                            number_of_seasons: isSer ? 1 : 0,
                            img: poster,
                            poster_path: ''
                        });
                    });
                    oncomplite(cards.length ? [{ title: 'Kodik', results: cards.slice(0, 24) }] : []);
                }, function (err) {
                    addSearchLog('Search[Kodik] ERR: ' + formatErr(err));
                    oncomplite([]);
                });
            },
            onCancel: function () {
                kodikNet.clear();
            },
            params: {
                lazy: false,
                align_left: true,
                is_parser: true
            },
            onMore: function () {},
            onSelect: function (params, close) {
                openMovieCard(params && params.element, close);
            }
        });
        }

        // Скрываем лишние вкладки поиска (CUB и AI ассистент)
        var unwantedRe = /^(cub|ai([\s\-]|$)|ии([\s\-]|$))/i;
        function pruneUnwantedSearchTabs() {
            if (!getBoolSetting('letovkino_hide_cub_ai', true)) return;
            try {
                $('.search .selector, .search-sources .selector, .search-box__tabs .selector, .search-source__tab').each(function () {
                    var $el = $(this);
                    var txt = $el.text().trim();
                    if (txt && txt.length < 30 && unwantedRe.test(txt)) {
                        $el.remove();
                    }
                });
            } catch (e) {}
        }
        if (Lampa.Search && typeof Lampa.Search.open === 'function' && !Lampa.Search._kinoWrapped) {
            var origSearchOpen = Lampa.Search.open;
            Lampa.Search._kinoWrapped = true;
            Lampa.Search.open = function () {
                var res = origSearchOpen.apply(this, arguments);
                setTimeout(pruneUnwantedSearchTabs, 50);
                setTimeout(pruneUnwantedSearchTabs, 200);
                setTimeout(pruneUnwantedSearchTabs, 500);
                return res;
            };
        }
    }

    function registerSettings() {
        if (!window.Lampa || !Lampa.SettingsApi || !Lampa.SettingsApi.addComponent) return;

        Lampa.SettingsApi.addComponent({
            component: 'letovkino_settings',
            name: PLUGIN_NAME,
            icon: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
        });

        Lampa.SettingsApi.addParam({
            component: 'letovkino_settings',
            param: { type: 'button' },
            field: { name: '📋 Скопировать последний лог', description: 'Копирует лог последнего открытого фильма и глобального поиска' },
            onChange: function () {
                var txt = LAST_LOG_GETTER
                    ? LAST_LOG_GETTER()
                    : (['LetovKino v' + PLUGIN_VERSION].concat(GLOBAL_SEARCH_LOGS.length ? ['--- GLOBAL SEARCH ---'].concat(GLOBAL_SEARCH_LOGS) : ['Лог пока пуст']).join('\n'));
                copyText(txt);
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'letovkino_settings',
            param: { type: 'button' },
            field: { name: '🩺 Проверить источники (v' + PLUGIN_VERSION + ')', description: 'Быстрая проверка доступности серверов Filmix, wtch.ch, Z01, Kodik, AniLiberty' },
            onChange: function () {
                if (Lampa.Noty) Lampa.Noty.show('Проверка источников...');
                var net = new Lampa.Reguest();
                var checks = [
                    { name: 'Filmix', url: 'http://filmixapp.cyou/api/v2/catalog?page=1&user_dev_apk=2.0.1&user_dev_id=1234567890abcdef&user_dev_name=Android&user_dev_os=14&user_dev_token=&user_dev_vendor=Google' },
                    { name: 'wtch.ch (VK / Rutube / Rezka)', url: 'http://wtch.ch/externalids?id=438631&imdb_id=tt1160419&serial=0' },
                    { name: 'Z01 (ru.z01.online)', url: 'http://ru.z01.online/lite/veoveo?id=438631&imdb_id=tt1160419&kinopoisk_id=409424&serial=0&rjson=true' },
                    { name: 'Kodik', url: 'https://kodik-api.com/search?token=41dd95f84c21719b09d6c71182237a25&limit=1' },
                    { name: 'AniLiberty', url: 'https://anilibria.top/api/v1/anime/releases/latest?limit=1' }
                ];
                var results = new Array(checks.length);
                var done = 0;
                checks.forEach(function (chk, i) {
                    var t0 = Date.now();
                    var finished = false;
                    var finish = function (ok, note) {
                        if (finished) return;
                        finished = true;
                        var ms = Date.now() - t0;
                        results[i] = { title: (ok ? '✅ ' : '❌ ') + chk.name + ' (' + ms + ' мс' + (note ? ', ' + note : '') + ')' };
                        done++;
                        if (done === checks.length && Lampa.Select && Lampa.Select.show) {
                            Lampa.Select.show({
                                title: PLUGIN_NAME + ' v' + PLUGIN_VERSION + ' — Статус серверов',
                                items: results,
                                onSelect: function () { Lampa.Controller.toggle('settings_component'); },
                                onBack: function () { Lampa.Controller.toggle('settings_component'); }
                            });
                        }
                    };
                    setTimeout(function () { finish(false, 'таймаут'); }, 6000);
                    net.native(chk.url, function () { finish(true, ''); }, function () { finish(false, 'ошибка'); });
                });
            }
        });

        Lampa.SettingsApi.addParam({
            component: 'letovkino_settings',
            param: { name: 'letovkino_search_tabs', type: 'trigger', default: true },
            field: { name: 'Вкладки Filmix и Kodik в поиске', description: 'Добавлять вкладки в глобальный поиск Lampa (требуется перезапуск)' }
        });

        Lampa.SettingsApi.addParam({
            component: 'letovkino_settings',
            param: { name: 'letovkino_hide_cub_ai', type: 'trigger', default: true },
            field: { name: 'Скрывать CUB и AI-ассистент', description: 'Убирать лишние вкладки из окна глобального поиска' }
        });

        Lampa.SettingsApi.addParam({
            component: 'letovkino_settings',
            param: { type: 'title' },
            field: { name: 'Источники' }
        });

        SOURCES.forEach(function (src) {
            Lampa.SettingsApi.addParam({
                component: 'letovkino_settings',
                param: { name: 'letovkino_src_' + src.id, type: 'trigger', default: src.defaultEnabled !== false },
                field: { name: src.title }
            });
        });
    }

    function init() {
        injectStyles();
        Lampa.Component.add(PLUGIN_ID, KinoComponent);
        Lampa.Listener.follow('full', addButtonToCard);
        registerSettings();
        registerSearchSources();
        registerMenuFeed();

        if (Lampa.Manifest && Lampa.Manifest.plugins) {
            Lampa.Manifest.plugins.push({
                type: 'video',
                version: PLUGIN_VERSION,
                name: PLUGIN_NAME,
                description: 'Гибридный плагин онлайн-источников для Lampa',
                component: PLUGIN_ID
            });
        }

        try {
            if (Lampa.Storage && Lampa.Storage.get && Lampa.Storage.set) {
                var savedPlugins = Lampa.Storage.get('plugins', []);
                if (Array.isArray(savedPlugins)) {
                    var changed = false;
                    savedPlugins.forEach(function (p) {
                        if (p && typeof p.url === 'string' && (!p.name || p.name === 'Кино') &&
                            (p.url.indexOf('/kino') !== -1 || p.url.indexOf('kinohd') !== -1)) {
                            p.name = PLUGIN_NAME;
                            changed = true;
                        }
                    });
                    if (changed) Lampa.Storage.set('plugins', savedPlugins);
                }
            }
        } catch (e) {}
    }

    if (window.appready) {
        init();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') init();
        });
    }
})();
