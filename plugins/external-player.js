/**
 * external_player — запуск торрент-серий во внешнем плеере (VLC, PotPlayer, mpv и др.)
 * Только для ПК (браузер).
 *
 * Готовые схемы: vlc://, potplayer://, mpv://, mpc-hc://, mpc-be://, iina://
 * «Свой вариант» — вызовет prompt для ввода произвольной URL-схемы.
 */
(function () {
    'use strict';

    var TAG = '[ext_player]';

    function log() {
        var args = Array.prototype.slice.call(arguments);
        args.unshift(TAG);
        console.log.apply(console, args);
    }

    var PLAYERS = {
        vlc:       { name: 'VLC media player',       scheme: 'vlc:' },
        potplayer: { name: 'PotPlayer',               scheme: 'potplayer:' },
        mpv:       { name: 'mpv',                     scheme: 'mpv:' },
        mpc_hc:    { name: 'MPC-HC',                  scheme: 'mpc-hc:' },
        mpc_be:    { name: 'MPC-BE',                  scheme: 'mpc-be:' },
        iina:      { name: 'IINA (macOS)',            scheme: 'iina:' },
        custom:    { name: 'Свой вариант',            scheme: null  },
    };

    var pendingUrl = null;

    function getScheme() {
        var type = 'vlc';
        var scheme = '';
        var name = PLAYERS.vlc.name;

        try {
            type = Lampa.Storage.get('external_player_type', 'vlc');
        } catch (e) {}

        if (type === 'custom') {
            try {
                scheme = Lampa.Storage.get('external_player_custom_scheme', '');
            } catch (e) {}
            if (scheme) {
                name = scheme;
            } else {
                scheme = 'vlc:';
                name = PLAYERS.vlc.name;
            }
        } else {
            var player = PLAYERS[type] || PLAYERS.vlc;
            scheme = player.scheme;
            name = player.name;
        }

        return { scheme: scheme, name: name };
    }

    function openExternal(url) {
        var info = getScheme();
        var fullUrl = info.scheme + '//' + encodeURI(url);
        log('Открываю в', info.name, ':', fullUrl.substring(0, 120));

        Lampa.Noty.show('Открываем в ' + info.name);

        var a = document.createElement('a');
        a.href = fullUrl;
        a.target = '_blank';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
            document.body.removeChild(a);
        }, 100);
    }

    function showCustomPrompt() {
        var current = '';
        try {
            current = Lampa.Storage.get('external_player_custom_scheme', '');
        } catch (e) {}

        var input = prompt(
            'Введите URL-схему плеера\n' +
            'Примеры: vlc:, potplayer:, mpv:\n' +
            'К схеме добавится // и URL стрима.\n' +
            'Например: vlc:  →  vlc://http://...',
            current
        );

        if (input !== null && input !== undefined) {
            input = input.trim();
            Lampa.Storage.set('external_player_custom_scheme', input);
            Lampa.Noty.show('Схема сохранена: ' + (input || 'vlc: (по умолчанию)'));
            log('Кастомная схема сохранена:', input);
        }
    }

    function init() {
        log('init');

        // 1. Категория в настройках
        Lampa.SettingsApi.addComponent({
            component: 'external_player',
            icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 3H3c-1.11 0-2 .89-2 2v12a2 2 0 002 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5a2 2 0 00-2-2zm0 14H3V5h18v12zm-5-6l-7 4V7z"/></svg>',
            name: 'Внешний плеер'
        });

        // 2. Выбор плеера
        var selectValues = {};
        Object.keys(PLAYERS).forEach(function (key) {
            selectValues[key] = PLAYERS[key].name;
        });

        Lampa.SettingsApi.addParam({
            component: 'external_player',
            param: {
                name: 'external_player_type',
                type: 'select',
                values: selectValues,
                default: 'vlc'
            },
            field: {
                name: 'Плеер'
            },
            onChange: function (value) {
                if (value === 'custom') {
                    setTimeout(function () {
                        showCustomPrompt();
                    }, 300);
                }
            }
        });

        log('Настройки зарегистрированы');

        // 3. Меню в торрент-файле
        Lampa.Listener.follow('torrent_file', function (e) {
            if (e.type === 'onlong') {
                var info = getScheme();
                e.menu.push({
                    title: 'Внешний плеер (' + info.name + ')',
                    player: 'external_pc'
                });
            }
        });

        log('Меню торрент-файла зарегистрировано');

        // 4. Перехват runas
        var origRunas = Lampa.Player.runas;
        Lampa.Player.runas = function (need) {
            if (need === 'external_pc') {
                log('runas: external_pc');
                pendingUrl = '__pending__';
            }
            origRunas.apply(Lampa.Player, arguments);
        };

        // 5. Перехват play — ловим URL стрима
        var origPlay = Lampa.Player.play;
        Lampa.Player.play = function (data) {
            if (pendingUrl === '__pending__') {
                var url = data.url || '';
                url = url.replace('&preload', '&play');
                pendingUrl = url;
                log('play: захвачен URL', url ? url.substring(0, 100) : '(пустой)');
            }
            return origPlay.apply(Lampa.Player, arguments);
        };

        // 6. Аборт встроенного плеера + запуск внешнего
        Lampa.Player.listener.follow('create', function (e) {
            if (pendingUrl && pendingUrl !== '__pending__') {
                var url = pendingUrl;
                pendingUrl = null;

                log('create: абортим встроенный плеер');
                e.abort();
                openExternal(url);
            }
        });

        log('init готов');
    }

    // Ждём Lampa
    if (typeof Lampa !== 'undefined' && window.appready) {
        init();
    } else {
        var attempts = 0;
        var maxAttempts = 100;
        var timer = setInterval(function () {
            attempts++;
            if (typeof Lampa !== 'undefined') {
                clearInterval(timer);
                if (window.appready) {
                    init();
                } else {
                    Lampa.Listener.follow('app', function (e) {
                        if (e.type === 'ready') init();
                    });
                }
            } else if (attempts >= maxAttempts) {
                clearInterval(timer);
                log('Таймаут: Lampa не найден');
            }
        }, 200);
    }
})();
