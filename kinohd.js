(function () {
    'use strict';

    if (window.plugin_kinohd_ready) return;
    window.plugin_kinohd_ready = true;

    var PLUGIN_ID = 'kinohd_online';
    var PLUGIN_NAME = 'Кино HD';
    var PLUGIN_VERSION = '0.2.2';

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

        // От большего качества к меньшему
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
    // 2. Конфигурация источников (по аналогии с com.kinohd.global.services.*)
    // =========================================================================
    var SOURCES = [
        {
            id: 'filmix',
            title: 'Filmix',
            enabled: true,
            parse: function (movie, network) {
                return new Promise(function (resolve, reject) {
                    var queries = [];
                    if (movie.original_title) queries.push(movie.original_title);
                    if (movie.search_title && movie.search_title !== movie.original_title) {
                        queries.push(movie.search_title);
                    }
                    if (!queries.length) {
                        reject('Пустое название фильма');
                        return;
                    }

                    function runSearch(idx) {
                        var query = encodeURIComponent(queries[idx]);
                        var searchUrl = FILMIX_API + '/search?story=' + query + '&' + FILMIX_DEV_PARAMS;

                        network.silent(searchUrl, function (rawSearch) {
                            var searchRes = safeJson(rawSearch);
                            var list = Array.isArray(searchRes) ? searchRes : [];
                            var best = pickBestFilmixMatch(list, movie);

                            if (!best || !best.id) {
                                if (idx + 1 < queries.length) {
                                    runSearch(idx + 1);
                                    return;
                                }
                                reject('Поиск пуст (тип: ' + typeof rawSearch + ', len: ' + list.length + ')');
                                return;
                            }

                            var postUrl = FILMIX_API + '/post/' + best.id + '?' + FILMIX_DEV_PARAMS;
                            network.silent(postUrl, function (rawPost) {
                                var post = safeJson(rawPost);
                                var streams = [];
                                var pl = post && post.player_links ? post.player_links : {};

                                // Фильмы
                                if (Array.isArray(pl.movie) && pl.movie.length) {
                                    pl.movie.forEach(function (entry) {
                                        if (!entry || !entry.link) return;
                                        var variants = expandFilmixLink(entry.link);
                                        variants.forEach(function (v) {
                                            streams.push({
                                                title: best.title || movie.search_title,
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
                                                    quality: topQ === 'auto' ? 'auto' : topQ + 'p',
                                                    translation: trName,
                                                    url: url
                                                });
                                            });
                                        });
                                    });
                                }

                                if (!streams.length) {
                                    reject('Пост #' + best.id + ' (' + (best.title || '') + ') без ссылок');
                                    return;
                                }

                                resolve(streams);
                            }, function (err) {
                                reject('post #' + best.id + ': ' + (err && err.status ? 'HTTP ' + err.status : String(err)));
                            });
                        }, function (err) {
                            if (idx + 1 < queries.length) {
                                runSearch(idx + 1);
                                return;
                            }
                            reject('search: ' + (err && err.status ? 'HTTP ' + err.status : String(err)));
                        });
                    }

                    runSearch(0);
                });
            }
        }
    ];

    // =========================================================================
    // 3. Вспомогательная нормализация данных карточки фильма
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
        var network = new Lampa.Reguest();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var html = $('<div></div>');
        var header = $('<div class="kinohd-status" style="padding: 1em 1.5em; opacity: 0.85;"></div>');
        var list = $('<div class="kinohd-list"></div>');

        var movie = normalizeMovie(object.movie);
        var state = {
            pending: 0,
            results: [],
            errors: []
        };
        var destroyed = false;

        this.create = function () {
            this.activity.loader(true);

            html.append(header);
            scroll.append(list);
            html.append(scroll.render());

            this.startParsing();
            return this.render();
        };

        this.startParsing = function () {
            var activeSources = SOURCES.filter(function (s) { return s.enabled; });
            state.pending = activeSources.length;
            state.results = [];
            state.errors = [];
            list.empty();

            this.updateStatus();

            if (!activeSources.length) {
                this.activity.loader(false);
                header.text('Нет включённых источников.');
                return;
            }

            activeSources.forEach(function (source) {
                source.parse(movie, network)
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
                        this.updateStatus();
                        this.renderItems();

                        if (state.pending <= 0) {
                            this.activity.loader(false);
                        }
                    }.bind(this));
            }.bind(this));
        };

        this.updateStatus = function () {
            var text = movie.search_title + (movie.year ? ' (' + movie.year + ')' : '') + ' — ';
            if (state.pending > 0) {
                text += 'парсинг источников... осталось: ' + state.pending + ', найдено: ' + state.results.length;
            } else {
                text += 'готово. Найдено потоков: ' + state.results.length;
                if (state.errors.length) {
                    text += ' | Ошибки: ' + state.errors.join('; ');
                }
            }
            header.text(text);
        };

        this.renderItems = function () {
            list.empty();

            if (!state.results.length && state.pending <= 0) {
                var msg = state.errors.length
                    ? 'Ошибки источников: ' + state.errors.join(' | ')
                    : 'Ничего не найдено по запросу «' + movie.search_title + '».';
                var empty = $('<div style="padding: 1.5em; opacity: 0.7;">' + msg + '</div>');
                list.append(empty);
                return;
            }

            state.results.forEach(function (item) {
                var row = $(
                    '<div class="selector" style="padding: 1em 1.5em; margin: 0.4em 1em; border-radius: 0.6em; background: rgba(255,255,255,0.08);">' +
                        '<div style="font-size: 1.15em; font-weight: 600;">' + (item.title || movie.search_title) + '</div>' +
                        '<div style="font-size: 0.9em; opacity: 0.75; margin-top: 0.3em;">' +
                            [item.source, item.translation, item.quality].filter(Boolean).join(' • ') +
                        '</div>' +
                    '</div>'
                );

                row.on('hover:enter', function () {
                    Lampa.Player.play({
                        title: item.title || movie.search_title,
                        url: item.url,
                        subtitles: item.subtitles || []
                    });
                    Lampa.Player.playlist(state.results.map(function (el) {
                        return {
                            title: el.title || movie.search_title,
                            url: el.url,
                            subtitles: el.subtitles || []
                        };
                    }));
                });

                row.on('hover:focus', function (e) {
                    scroll.update($(e.target), true);
                });

                list.append(row);
            });

            Lampa.Controller.enable('content');
        };

        this.start = function () {
            Lampa.Controller.add('content', {
                toggle: function () {
                    Lampa.Controller.collectionSet(scroll.render());
                    Lampa.Controller.collectionFocus(list.find('.selector').first()[0] || false, scroll.render());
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
                    Lampa.Activity.backward();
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
