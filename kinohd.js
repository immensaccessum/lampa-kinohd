(function () {
    'use strict';

    if (window.plugin_kinohd_ready) return;
    window.plugin_kinohd_ready = true;

    var PLUGIN_ID = 'kinohd_online';
    var PLUGIN_NAME = 'Кино HD';
    var PLUGIN_VERSION = '0.4.0';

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
                Lampa.Noty.show('Не удалось скопировать (execCommand=false)');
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

            if (targetOrig && itemOrig && itemOrig === targetOrig) score += 50;
            if (targetTitle && itemTitle && itemTitle === targetTitle) score += 40;
            if (targetYear && item.year && Math.abs(parseInt(item.year, 10) - targetYear) <= 1) score += 20;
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

                    network.silent(url, function (html) {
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

                        network.silent(searchUrl, function (rawSearch) {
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

                            network.silent(postUrl, function (rawPost) {
                                var post = safeJson(rawPost);
                                var streams = [];
                                var pl = post && post.player_links ? post.player_links : {};
                                log('Filmix post OK: movie=' + (Array.isArray(pl.movie) ? pl.movie.length : 0) +
                                    ', playlist=' + (pl.playlist && typeof pl.playlist === 'object' ? Object.keys(pl.playlist).length : 0));

                                // Фильмы
                                if (Array.isArray(pl.movie) && pl.movie.length) {
                                    pl.movie.forEach(function (entry) {
                                        if (!entry || !entry.link) return;
                                        var variants = expandFilmixLink(entry.link);
                                        variants.forEach(function (v) {
                                            streams.push({
                                                title: best.title || movie.search_title,
                                                season: 0,
                                                episode: 0,
                                                quality: v.quality,
                                                translation: entry.translation || 'Оригинал',
                                                url: v.url
                                            });
                                        });
                                    });
                                }

                                // Сериалы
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

                                                var topQ = quals[0];
                                                var url = ep.link.indexOf('%s') !== -1
                                                    ? ep.link.replace('%s', String(topQ))
                                                    : ep.link;

                                                streams.push({
                                                    title: (best.title || movie.search_title) + ' — S' + seasonKey + 'E' + epKey,
                                                    season: seasonNum,
                                                    episode: parseInt(epKey, 10) || 0,
                                                    quality: topQ === 'auto' ? 'auto' : topQ + 'p',
                                                    translation: trName,
                                                    url: url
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
                            });
                        }, function (err) {
                            var eStr = formatErr(err);
                            log('Filmix search ERR: ' + eStr);
                            if (idx + 1 < queries.length) {
                                runSearch(idx + 1);
                                return;
                            }
                            reject('search: ' + eStr);
                        });
                    }

                    runSearch(0);
                });
            }
        }
    ];

    // =========================================================================
    // 3. Нормализация данных карточки фильма
    // =========================================================================
    function normalizeMovie(raw) {
        var movie = raw || {};
        var releaseDate = movie.release_date || movie.first_air_date || '';
        var year = releaseDate ? String(releaseDate).slice(0, 4) : '';
        var isSerial = Boolean(movie.number_of_seasons || movie.first_air_date);

        return {
            raw: movie,
            id: movie.id,
            imdb_id: movie.imdb_id || '',
            kinopoisk_id: movie.kinopoisk_id || '',
            search_title: movie.title || movie.name || '',
            original_title: movie.original_title || movie.original_name || '',
            year: year,
            is_serial: isSerial
        };
    }

    // =========================================================================
    // 4. Компонент экрана парсинга и выбора источников в Lampa
    // =========================================================================
    function KinoHDComponent(object) {
        var self = this;
        var network = new Lampa.Reguest();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var html = $('<div class="kinohd-root"></div>');
        var topBar = $(
            '<div class="kinohd-topbar" style="display: flex; align-items: center; justify-content: space-between; gap: 1em; padding: 0.8em 1.5em;">' +
                '<div class="kinohd-status" style="opacity: 0.9; font-size: 0.95em; flex: 1;"></div>' +
                '<div class="selector kinohd-copy-btn" style="padding: 0.5em 1em; border-radius: 0.5em; background: rgba(255,180,0,0.22); white-space: nowrap; font-size: 0.9em;">📋 Лог</div>' +
            '</div>'
        );
        var statusEl = topBar.find('.kinohd-status');
        var copyBtnEl = topBar.find('.kinohd-copy-btn');

        var movie = normalizeMovie(object.movie);
        var state = {
            pending: 0,
            results: [],
            errors: [],
            logs: [],
            selectedSeason: null // null = список сезонов (для сериалов) или фильмы
        };
        var destroyed = false;

        function addLog(line) {
            state.logs.push(line);
        }

        function getFullLog() {
            return [
                'KinoHD v' + PLUGIN_VERSION,
                'Movie: title="' + movie.search_title + '" orig="' + movie.original_title + '" year=' + movie.year + ' serial=' + movie.is_serial + ' id=' + movie.id,
                'Results: ' + state.results.length + ', Errors: ' + state.errors.length,
                '--- LOG ---'
            ].concat(state.logs).join('\n');
        }

        copyBtnEl.on('hover:enter click', function (e) {
            e.stopPropagation();
            copyText(getFullLog());
        });

        this.create = function () {
            this.activity.loader(true);

            html.append(topBar);
            html.append(scroll.render());
            scroll.minus(topBar);

            this.startParsing();
            return this.render();
        };

        this.startParsing = function () {
            var activeSources = SOURCES.filter(function (s) { return s.enabled; });
            state.pending = activeSources.length;
            state.results = [];
            state.errors = [];
            state.logs = [];
            state.selectedSeason = null;
            scroll.clear();

            this.updateStatus();

            if (!activeSources.length) {
                this.activity.loader(false);
                statusEl.text('Нет включённых источников.');
                return;
            }

            activeSources.forEach(function (source) {
                source.parse(movie, network, addLog)
                    .then(function (items) {
                        if (destroyed) return;
                        if (Array.isArray(items) && items.length) {
                            items.forEach(function (item) {
                                item.source = source.title;
                                state.results.push(item);
                            });
                        }
                    })
                    .catch(function (err) {
                        if (destroyed) return;
                        state.errors.push(source.title + ': ' + (err && err.message ? err.message : String(err)));
                    })
                    .finally(function () {
                        if (destroyed) return;
                        state.pending--;
                        self.updateStatus();
                        self.renderItems();

                        if (state.pending <= 0) {
                            self.activity.loader(false);
                        }
                    });
            });
        };

        this.updateStatus = function () {
            var text = 'v' + PLUGIN_VERSION + ' | ' + movie.search_title + (movie.year ? ' (' + movie.year + ')' : '') + ' — ';
            if (state.pending > 0) {
                text += 'парсинг... осталось: ' + state.pending + ', найдено: ' + state.results.length;
            } else {
                text += 'найдено: ' + state.results.length;
                if (state.selectedSeason !== null) {
                    text += ' | Сезон ' + state.selectedSeason;
                }
                if (state.errors.length) {
                    text += ' | Ошибки: ' + state.errors.length;
                }
            }
            statusEl.text(text);
        };

        this.getSeasonsMap = function () {
            var map = {};
            state.results.forEach(function (item) {
                if (item.season && item.season > 0) {
                    if (!map[item.season]) map[item.season] = [];
                    map[item.season].push(item);
                }
            });
            return map;
        };

        this.renderItems = function () {
            scroll.clear();
            scroll.reset();
            this.updateStatus();

            if (!state.results.length && state.pending <= 0) {
                var pre = $(
                    '<pre style="padding: 1em 1.5em; margin: 0.5em 1em; white-space: pre-wrap; word-break: break-all; font-size: 0.8em; opacity: 0.85; background: rgba(0,0,0,0.3); border-radius: 0.5em;"></pre>'
                );
                pre.text(getFullLog());
                scroll.append(pre);
                this.bindController();
                return;
            }

            var seasonsMap = this.getSeasonsMap();
            var seasonKeys = Object.keys(seasonsMap).map(Number).sort(function (a, b) { return a - b; });

            // Режим папок сезонов (если это сериал и сезон ещё не выбран)
            if (seasonKeys.length > 0 && state.selectedSeason === null) {
                seasonKeys.forEach(function (sNum) {
                    var eps = seasonsMap[sNum];
                    var sourcesList = [];
                    eps.forEach(function (e) {
                        if (sourcesList.indexOf(e.source) === -1) sourcesList.push(e.source);
                    });

                    var folder = $(
                        '<div class="selector" style="padding: 1em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.1);">' +
                            '<div style="font-size: 1.15em; font-weight: 600;">📁 Сезон ' + sNum + '</div>' +
                            '<div style="font-size: 0.9em; opacity: 0.75; margin-top: 0.25em;">' +
                                'Серий: ' + eps.length + ' • ' + sourcesList.join(', ') +
                            '</div>' +
                        '</div>'
                    );

                    folder.on('hover:enter', function () {
                        state.selectedSeason = sNum;
                        self.renderItems();
                    });

                    folder.on('hover:focus', function (e) {
                        scroll.update($(e.target), true);
                    });

                    scroll.append(folder);
                });

                this.bindController();
                return;
            }

            // Если выбран конкретный сезон — добавим кнопку «Назад к сезонам»
            var itemsToShow = state.results;
            if (state.selectedSeason !== null && seasonsMap[state.selectedSeason]) {
                itemsToShow = seasonsMap[state.selectedSeason];

                var backFolder = $(
                    '<div class="selector" style="padding: 0.9em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.15);">' +
                        '<div style="font-size: 1.05em; font-weight: 600;">⬅️ Все сезоны</div>' +
                    '</div>'
                );
                backFolder.on('hover:enter', function () {
                    state.selectedSeason = null;
                    self.renderItems();
                });
                backFolder.on('hover:focus', function (e) {
                    scroll.update($(e.target), true);
                });
                scroll.append(backFolder);
            }

            itemsToShow.forEach(function (item, idx) {
                var row = $(
                    '<div class="selector" style="padding: 1em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.08);">' +
                        '<div style="font-size: 1.1em; font-weight: 600;">' + (item.title || movie.search_title) + '</div>' +
                        '<div style="font-size: 0.88em; opacity: 0.75; margin-top: 0.3em;">' +
                            [item.source, item.translation, item.quality].filter(Boolean).join(' • ') +
                        '</div>' +
                    '</div>'
                );

                row.on('hover:enter', function () {
                    var playlist = itemsToShow.map(function (el) {
                        return {
                            title: el.title || movie.search_title,
                            url: el.url,
                            subtitles: el.subtitles || []
                        };
                    });
                    Lampa.Player.play(playlist[idx]);
                    Lampa.Player.playlist(playlist);
                });

                row.on('hover:focus', function (e) {
                    scroll.update($(e.target), true);
                });

                scroll.append(row);
            });

            this.bindController();
        };

        this.bindController = function () {
            Lampa.Controller.collectionSet(scroll.render());
            var first = scroll.render().find('.selector').first()[0] || false;
            Lampa.Controller.collectionFocus(first, scroll.render());
            Lampa.Controller.toggle('content');
        };

        this.start = function () {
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
                        self.renderItems();
                    } else {
                        Lampa.Activity.backward();
                    }
                }
            });

            Lampa.Controller.toggle('content');
        };

        this.pause = function () {};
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

        var container = e.object.activity.render().find('.full-start-new__buttons, .full-start__buttons').first();
        if (!container.length || container.find('.button--kinohd').length) return;

        var btn = $(
            '<div class="full-start__button selector button--kinohd">' +
                '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">' +
                    '<path d="M8 5v14l11-7z"/>' +
                '</svg>' +
                '<span>' + PLUGIN_NAME + '</span>' +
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

        container.append(btn);
    }

    function init() {
        Lampa.Component.add(PLUGIN_ID, KinoHDComponent);
        Lampa.Listener.follow('full', addButtonToCard);

        if (Lampa.Manifest && Lampa.Manifest.plugins) {
            Lampa.Manifest.plugins.push({
                type: 'video',
                version: PLUGIN_VERSION,
                name: PLUGIN_NAME,
                description: 'Клиентский парсер видео-источников по логике Кино HD',
                component: PLUGIN_ID
            });
        }
    }

    if (window.appready) {
        init();
    } else {
        Lampa.Listener.follow('app', function (e) {
            if (e.type === 'ready') init();
        });
    }
})();
