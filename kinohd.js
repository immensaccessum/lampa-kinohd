(function () {
    'use strict';

    if (window.plugin_kinohd_ready) return;
    window.plugin_kinohd_ready = true;

    var PLUGIN_ID = 'kinohd_online';
    var PLUGIN_NAME = 'Кино HD';
    var PLUGIN_VERSION = '0.1.0';

    // =========================================================================
    // 1. Конфигурация источников (по аналогии с com.kinohd.global.services.*)
    // =========================================================================
    var SOURCES = [
        {
            id: 'filmix',
            title: 'Filmix',
            enabled: true,
            baseUrl: 'https://filmix.biz',
            /**
             * Парсер источника.
             * Должен вернуть Promise<Array<StreamItem>>
             * StreamItem = { title, quality, translation, url, season?, episode?, subtitles? }
             */
            parse: function (movie, network) {
                return new Promise(function (resolve, reject) {
                    var query = encodeURIComponent(movie.search_title);
                    var url = this.baseUrl + '/api/v2/search?story=' + query;

                    network.silent(url, function (data) {
                        // TODO: разобрать JSON-ответ Filmix и вернуть массив потоков
                        // Пример формата элемента:
                        // { title: movie.search_title, quality: '1080p', translation: 'Дубляж', url: 'https://...' }
                        resolve([]);
                    }, function (err) {
                        reject(err || 'Filmix: ошибка запроса');
                    });
                }.bind(this));
            }
        },
        {
            id: 'rezka',
            title: 'HDRezka',
            enabled: true,
            baseUrl: 'https://hdrezka.ag',
            parse: function (movie, network) {
                return new Promise(function (resolve, reject) {
                    var query = encodeURIComponent(movie.search_title);
                    var url = this.baseUrl + '/search/?do=search&subaction=search&q=' + query;

                    network.silent(url, function (html) {
                        // TODO: найти карточку в HTML, достать data-id и запросить ajax/get_cdn_series
                        resolve([]);
                    }, function (err) {
                        reject(err || 'HDRezka: ошибка запроса');
                    }, false, { dataType: 'text' });
                }.bind(this));
            }
        },
        {
            id: 'kinobase',
            title: 'Kinobase',
            enabled: true,
            baseUrl: 'https://kinobase.org',
            parse: function (movie, network) {
                return new Promise(function (resolve, reject) {
                    var query = encodeURIComponent(movie.search_title);
                    var url = this.baseUrl + '/search?query=' + query;

                    network.silent(url, function (html) {
                        // TODO: разобрать HTML и извлечь ссылки на потоки
                        resolve([]);
                    }, function (err) {
                        reject(err || 'Kinobase: ошибка запроса');
                    }, false, { dataType: 'text' });
                }.bind(this));
            }
        }
    ];

    // =========================================================================
    // 2. Вспомогательная нормализация данных карточки фильма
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
    // 3. Компонент экрана парсинга и выбора источников в Lampa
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
                    text += ' | Ошибок: ' + state.errors.length;
                }
            }
            header.text(text);
        };

        this.renderItems = function () {
            list.empty();

            if (!state.results.length && state.pending <= 0) {
                var empty = $('<div style="padding: 1.5em; opacity: 0.7;">Источники не вернули видео. Проверьте парсеры в SOURCES.</div>');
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
    // 4. Кнопка внутри карточки фильма + регистрация плагина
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
