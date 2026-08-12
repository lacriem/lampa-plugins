/**
 * cub_unlocker — разблокирует CUB-категории закладок
 * («Смотрю», «Просмотрено», «Запланировано», «Продолжение следует», «Брошено»)
 * для пользователей без аккаунта CUB (Lampac NextGen и др. кастомные серверы).
 *
 * Данные хранятся локально в localStorage, облачная синхронизация CUB не нужна.
 */
(function () {
    'use strict';

    var TAG = '[cub_unlocker]';

    function log() {
        var args = Array.prototype.slice.call(arguments);
        args.unshift(TAG);
        console.log.apply(console, args);
    }

    log('v1.0 загружен, window.appready =', window.appready);

    // Делаем CUB-статусы видимыми в интерфейсе
    window.lampa_settings = window.lampa_settings || {};
    window.lampa_settings.account_use = true;
    window.lampa_settings.account_sync = false;

    log('lampa_settings.account_use =', window.lampa_settings.account_use);
    log('lampa_settings.account_sync =', window.lampa_settings.account_sync);

    var patchApplied = false;
    var interceptCount = 0;

    function dumpState() {
        if (typeof Lampa === 'undefined') {
            log('Lampa ещё не определён');
            return;
        }
        log('--- состояние ---');
        log('Lampa.Storage  :', typeof Lampa.Storage);
        log('Lampa.Account  :', typeof Lampa.Account);
        if (Lampa.Account) {
            log('hasPremium     :', Lampa.Account.hasPremium ? Lampa.Account.hasPremium() : 'нет метода!');
            log('Permit.access  :', Lampa.Account.Permit ? Lampa.Account.Permit.access : 'нет Permits');
            log('Permit.sync    :', Lampa.Account.Permit ? Lampa.Account.Permit.sync : '?');
            log('Permit.token   :', Lampa.Account.Permit ? !!Lampa.Account.Permit.token : '?');
        }
        log('Storage.get(account_user):', Lampa.Storage ? JSON.stringify(Lampa.Storage.get('account_user', '{}')).substring(0, 80) : 'нет Storage');
        log('-----------------');
    }

    function patch() {
        if (patchApplied) {
            log('patch: уже применён, пропускаем');
            return;
        }

        log('patch: начало, перехватываем Storage.get...');

        if (!Lampa.Storage) {
            log('patch: ОШИБКА — Lampa.Storage не найден!');
            return;
        }
        if (typeof Lampa.Storage.get !== 'function') {
            log('patch: ОШИБКА — Lampa.Storage.get не функция, тип:', typeof Lampa.Storage.get);
            return;
        }

        var originalGet = Lampa.Storage.get;
        log('patch: оригинальный Storage.get захвачен, тип:', typeof originalGet);

        Lampa.Storage.get = function (name, empty) {
            if (name === 'account_user') {
                interceptCount++;
                if (interceptCount <= 5) {
                    log('Storage.get("account_user") перехвачен #' + interceptCount + ', возвращаю фейковый премиум');
                }
                return {
                    id: 'cub_unlocker',
                    premium: 4102444800000
                };
            }
            if (name === 'developer_nopremium') {
                log('Storage.get("developer_nopremium") перехвачен, возвращаю false');
                return false;
            }
            return originalGet.apply(this, arguments);
        };

        patchApplied = true;
        log('patch: ПРИМЕНЁН УСПЕШНО');

        // Проверяем что hasPremium теперь работает
        dumpState();
    }

    // Ждём появления Lampa
    var attempts = 0;
    var maxAttempts = 100; // 100 * 200ms = 20 секунд

    log('Запускаю polling ожидания Lampa...');

    var timer = setInterval(function () {
        attempts++;

        if (attempts === 1) {
            log('polling #1: typeof Lampa =', typeof Lampa, ', typeof window.Lampa =', typeof window.Lampa);
        }

        if (typeof Lampa !== 'undefined') {
            clearInterval(timer);
            log('polling: Lampa обнаружен через', attempts, 'попыток (', (attempts * 200), 'ms)');
            log('polling: window.appready =', window.appready);

            dumpState();

            if (window.appready) {
                log('polling: app уже готов, патчим сразу');
                patch();
                setTimeout(function () {
                    log('--- финальная проверка через 2 сек ---');
                    dumpState();
                }, 2000);
            } else {
                log('polling: app ещё не готов, ждём app:ready...');
                Lampa.Listener.follow('app', function (e) {
                    log('событие app:', e.type);
                    if (e.type === 'ready') {
                        log('app:ready получен, патчим!');
                        patch();
                        setTimeout(function () {
                            log('--- финальная проверка через 2 сек ---');
                            dumpState();
                        }, 2000);
                    }
                });
            }
        } else if (attempts >= maxAttempts) {
            clearInterval(timer);
            log('ТАЙМАУТ: Lampa не найден после', maxAttempts, 'попыток (', (maxAttempts * 200), 'ms)');
            log('  typeof Lampa  =', typeof Lampa);
            log('  typeof window.Lampa =', typeof window.Lampa);
        }
    }, 200);
})();
