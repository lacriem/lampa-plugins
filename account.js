/*!
 * Lampa CUB Account Spoof (companion plugin)
 * -----------------------------------------
 * Makes Lampa and third-party plugins think that a CUB account is logged in:
 *
 *   Lampa.Account.Permit.access   -> true
 *   Lampa.Account.Permit.token    -> fake token
 *   Lampa.Account.Permit.account  -> fake account with profile
 *   Lampa.Account.Permit.user     -> virtual user with active premium
 *   Lampa.Storage.get('account_email') -> fake email (used by e.g. Skaz UI)
 *
 * This only spoofs local login state. It cannot make a third-party server
 * accept a fake token if that server verifies CUB tokens remotely or checks
 * its own paid subscription against the email.
 *
 * Designed to be used together with no-cub.js / cub-bookmarks-unlock.js:
 * the main plugin keeps CUB premium, removes ads and blocks CUB network calls,
 * while this plugin adds the "authorized account" state.
 */
(function () {
    'use strict';

    var FLAG = '__lampa_cub_account_spoof__';

    if (window[FLAG]) return;
    window[FLAG] = true;

    var CONFIG = {
        email: 'dnbsolo@gmail.com',
        token: 'local-cub-account-token',
        name: 'Local',
        premium: '2099-12-31T23:59:59.000Z'
    };

    function log() {
        try {
            if (!window.console || !console.log) return;

            var args = Array.prototype.slice.call(arguments);
            args.unshift('[AccountSpoof]');
            console.log.apply(console, args);
        } catch (e) {}
    }

    if (!window.Lampa) {
        var attempts = 0;
        var timer = setInterval(function () {
            attempts++;

            if (window.Lampa) {
                clearInterval(timer);
                start();
            } else if (attempts > 600) {
                clearInterval(timer);
            }
        }, 50);

        return;
    }

    start();

    function start() {
        var L = window.Lampa;

        if (!L || !L.Storage) return;

        var Storage = L.Storage;
        var settings = window.lampa_settings = window.lampa_settings || {};

        // Permit.access checks window.lampa_settings.account_use
        settings.account_use = true;

        var MOCK_ACCOUNT = {
            token: CONFIG.token,
            email: CONFIG.email,
            profile: {
                id: 1,
                name: CONFIG.name,
                icon: 'l_1',
                main: true,
                child: false
            }
        };

        var MOCK_USER = {
            id: 999999999,
            email: CONFIG.email,
            name: CONFIG.name,
            premium: CONFIG.premium
        };

        // Storage.get is read by Permit.account / Permit.token / Permit.profile /
        // Permit.user as well as by many third-party plugins
        var originalGet = Storage.get;

        Storage.get = function (name, empty) {
            if (name === 'account') return MOCK_ACCOUNT;
            if (name === 'account_email') return CONFIG.email;
            if (name === 'account_user') return MOCK_USER;

            return originalGet.apply(this, arguments);
        };

        // Also seed the real storage so direct localStorage readers and plugin
        // URL parameters (email=...) receive the fake account data
        function seed() {
            try {
                Storage.set('account', MOCK_ACCOUNT, true);
                Storage.set('account_email', CONFIG.email, true);
                Storage.set('account_user', MOCK_USER, true);
            } catch (e) {}
        }

        seed();
        setTimeout(seed, 0);
        setTimeout(seed, 500);
        setTimeout(seed, 2000);

        if (L.Listener && typeof L.Listener.follow === 'function') {
            L.Listener.follow('app', function (e) {
                if (e && e.type === 'ready') seed();
            });
        }

        log('fake CUB account active:', CONFIG.email);
    }
})();
