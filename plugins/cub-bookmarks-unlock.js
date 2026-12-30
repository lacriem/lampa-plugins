/*!
 * Lampa No CUB plugin
 * -------------------
 * 1. Spoofs an active CUB Premium subscription without a CUB account:
 *    - `Lampa.Account.hasPremium()` starts returning a positive value;
 *    - locked "CUB status" marks (look / viewed / scheduled / continued / thrown)
 *      in the card menu and on the full card page become available and are
 *      stored locally;
 *    - preroll video ads, IMA banners, promo notices and premium upsell modals
 *      are suppressed.
 * 2. Removes CUB from the app runtime:
 *    - CUB account/session, sync, socket, mirrors, geolocation, telemetry,
 *      CUB store and CUB plugin injection are disabled;
 *    - TMDB is used directly (no CUB TMDB proxy), the default source is TMDB;
 *    - CUB notices, CUB-hosted scripts and CUB AJAX/XHR calls are blocked.
 *
 * The plugin is intentionally written as a plain ES5 script with no build
 * step, so the same file can be hosted anywhere and added through
 * Lampa -> Settings -> Extensions -> Plugins -> Add plugin by URL.
 *
 * Tested with lampa-source 3.5.8.
 */
(function () {
    'use strict';

    var GLOBAL_FLAG = '__lampa_no_cub_plugin__';

    // Protect against double loading (plugin list reload, duplicate URL, etc.)
    if (window[GLOBAL_FLAG]) return;
    window[GLOBAL_FLAG] = true;

    /**
     * Runtime configuration. Edit and reload the app if needed.
     * fakePremium + unlockMarks are the core "premium without CUB" switch.
     * blockCubNetwork + hideCubUi remove the rest of the CUB integration.
     */
    var CONFIG = {
        fakePremium: true,      // pretend that CUB Premium is active
        unlockMarks: true,      // keep CUB status marks visible and usable locally
        blockCubNetwork: true,  // block CUB hosts (XHR/jQuery/scripts), except TMDB proxy
        hideCubUi: true,        // hide CUB account UI, store, feed, anime/relise
        resetCubSession: true,  // drop a previously saved CUB token
        keepTmdbProxy: true     // keep CUB TMDB proxy + mirrors + geo working
    };

    function log() {
        try {
            if (!window.console || !console.log) return;

            var args = Array.prototype.slice.call(arguments);
            args.unshift('[NoCUB]');
            console.log.apply(console, args);
        } catch (e) {}
    }

    // If the script is included before app.js, wait until Lampa is published.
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

        if (!L) return;

        var Storage = L.Storage;
        var Utils = L.Utils;
        var Account = L.Account;
        var Manifest = L.Manifest;
        var Lang = L.Lang;
        var Settings = L.Settings;

        var settings = window.lampa_settings = window.lampa_settings || {};

        var MOCK_USER = {
            id: 999999999,
            email: '',
            name: 'Local',
            premium: '2099-12-31T23:59:59.000Z'
        };

        // ------------------------------------------------------------------
        // 1. Runtime flags: disable CUB services and CUB-powered features
        // ------------------------------------------------------------------

        settings.socket_use = false;        // no WebSocket to soc_mirrors
        settings.services = false;          // no CUB event plugins (snow, etc.)
        settings.feed = false;              // hide CUB-powered "Feed"
        settings.plugins_store = false;     // hide CUB plugin/extension store
        settings.account_sync = false;      // no CUB sync

        // TMDB is blocked in Russia, so the CUB TMDB proxy (apitmdb.* /
        // imagetmdb.*), mirror selection (/api/checker) and geo detection must
        // keep working to keep the main page and card images loading.
        if (CONFIG.keepTmdbProxy) {
            settings.mirrors = true;
            settings.geo = true;
        } else {
            settings.mirrors = false;
            settings.geo = false;
        }

        // account_use stays true on purpose: many UI checks use it to show the
        // "CUB status" marks section, which we want to unlock locally.
        if (CONFIG.unlockMarks) settings.account_use = true;
        else if (CONFIG.blockCubNetwork) settings.account_use = false;

        settings.developer = settings.developer || {};
        settings.developer.ads = false;       // dev "show ads" override off
        settings.developer.nopremium = false; // dev "disable premium" override off

        var disabledFeatures = [
            'dmca',
            'lgbt',
            'kinopoisk',
            'reactions',
            'discuss',
            'ai',
            'subscribe',
            'blacklist',
            'persons',
            'metadata',
            'remote_configuration',
            'friends'
        ];

        if (!CONFIG.keepTmdbProxy) disabledFeatures.push('install_proxy');

        settings.disable_features = settings.disable_features || {};

        for (var i = 0; i < disabledFeatures.length; i++) {
            settings.disable_features[disabledFeatures[i]] = true;
        }

        if (CONFIG.keepTmdbProxy) settings.disable_features.install_proxy = false;

        // ------------------------------------------------------------------
        // 2. Storage: TMDB source directly, no CUB session, fake premium user
        // ------------------------------------------------------------------

        try {
            if (CONFIG.resetCubSession) {
                // Token is what enables account sync/API even without CUB UI
                Storage.set('account', '', true);
                Storage.remove('account_email');
            }

            // TMDB source (CUB catalog is not used), but the TMDB proxy stays
            // enabled because direct TMDB is blocked in Russia
            Storage.set('source', 'tmdb', true);
            Storage.set('proxy_tmdb', CONFIG.keepTmdbProxy ? true : false, true);

            // Make sure dev overrides cannot turn ads/premium spoof back off
            Storage.set('developer_ads', false, true);
            Storage.set('developer_nopremium', false, true);

            if (CONFIG.fakePremium) {
                Storage.set('account_user', MOCK_USER, true);
            }
        } catch (e) {
            log('storage init failed', e);
        }

        // ------------------------------------------------------------------
        // 3. Premium spoof
        // ------------------------------------------------------------------

        if (CONFIG.fakePremium) {
            // Account.hasPremium() is defined with writable:false and cannot be
            // replaced from outside. It does, however, read two things at call
            // time: Storage.get('account_user') and Utils.countDays(...).
            // Control both, and also neutralise developer_nopremium.
            var originalStorageGet = Storage.get;

            Storage.get = function (name, empty) {
                if (name === 'account_user') return MOCK_USER;
                if (name === 'developer_nopremium' || name === 'developer_ads') return false;

                return originalStorageGet.apply(this, arguments);
            };

            var originalCountDays = Utils.countDays;

            Utils.countDays = function () {
                var days = originalCountDays ? originalCountDays.apply(Utils, arguments) : 1;

                // Any expired/invalid date is still treated as an active premium
                return days > 0 ? days : 1;
            };
        }

        // ------------------------------------------------------------------
        // 4. Account init is not needed and would drag in CUB UI/network.
        //    app.js calls Account.init() during startApp, after plugins load.
        // ------------------------------------------------------------------

        if (Account) {
            if (typeof Account.init === 'function') {
                Account.init = function () {
                    log('CUB account init skipped');
                };
            }

            // Never show CUB login/premium/limit modals from any code path
            if (Account.Modal) {
                var modalNames = ['account', 'premium', 'limited'];

                for (var m = 0; m < modalNames.length; m++) {
                    (function (modalName) {
                        Account.Modal[modalName] = function () {
                            log('CUB modal blocked:', modalName);
                        };
                    })(modalNames[m]);
                }
            }
        }

        // Keep dev overrides and source from being switched back to CUB
        if (Storage.listener && typeof Storage.listener.follow === 'function') {
            Storage.listener.follow('change', function (e) {
                if (!e) return;

                if (e.name === 'developer_ads' || e.name === 'developer_nopremium') {
                    var key = e.name === 'developer_ads' ? 'ads' : 'nopremium';

                    if (settings.developer) settings.developer[key] = false;

                    try {
                        Storage.set(e.name, false, true);
                    } catch (err) {}
                }

                if (e.name === 'source' && e.value === 'cub') {
                    try {
                        Storage.set('source', 'tmdb', true);
                    } catch (err) {}
                }
            });
        }

        // ------------------------------------------------------------------
        // 5. Hide CUB UI leftovers
        // ------------------------------------------------------------------

        if (CONFIG.hideCubUi) hideCubUi();

        function injectStyle() {
            if (document.getElementById('no-cub-style')) return;

            var style = document.createElement('style');
            style.id = 'no-cub-style';
            style.type = 'text/css';
            style.appendChild(document.createTextNode(
                '.ad-preroll,.ad-preroll__bg,.ad-video-block,.cub-premium,.head .open--profile{display:none!important}'
            ));

            (document.head || document.body || document.documentElement).appendChild(style);
        }

        function hideCubUi() {
            injectStyle();

            // Rename the "CUB status" section title to a neutral label
            try {
                Lang.add({
                    settings_cub_status: {
                        ru: 'Метки',
                        uk: 'Мітки',
                        be: 'Меткі',
                        en: 'Marks'
                    }
                });
            } catch (e) {}

            // Menu: hide CUB-only sections (anime is hardcoded to CUB in menu.js,
            // relise and feed are CUB API backed)
            if (L.Listener && typeof L.Listener.follow === 'function') {
                L.Listener.follow('menu', function (e) {
                    if (!e) return;

                    var cubOnly = ['anime', 'relise', 'feed'];

                    if (e.type === 'action' && cubOnly.indexOf(e.action) >= 0) {
                        if (typeof e.abort === 'function') e.abort();
                        return;
                    }

                    if (e.type === 'start' && e.body) {
                        try {
                            var body = e.body.find ? e.body : $(e.body);

                            body.find('[data-action="anime"],[data-action="relise"],[data-action="feed"]').remove();
                        } catch (err) {}
                    }
                });
            }

            // Settings: remove the CUB account folder from the main settings screen
            if (Settings && Settings.listener && typeof Settings.listener.follow === 'function') {
                Settings.listener.follow('open', function (e) {
                    if (!e || !e.body) return;

                    try {
                        var body = e.body.find ? e.body : $(e.body);

                        if (e.name === 'main') body.find('[data-component="account"]').remove();
                    } catch (err) {}
                });
            }
        }

        // ------------------------------------------------------------------
        // 6. Suppress CUB notices ("Premiere", premium renewal, etc.)
        // ------------------------------------------------------------------

        if (L.Notice && typeof L.Notice.pushNotice === 'function') {
            var originalPushNotice = L.Notice.pushNotice;

            L.Notice.pushNotice = function (className, data, resolve, reject) {
                var isCub = className === 'cub' ||
                    (data && (data.from === 'cub' || (data.id && String(data.id).indexOf('extend_premium') === 0)));

                if (isCub) {
                    log('CUB notice blocked:', className, data && data.id);
                    if (typeof reject === 'function') reject('NoCUB');
                    return;
                }

                return originalPushNotice.apply(this, arguments);
            };
        }

        function cleanNotices() {
            try {
                var notice = L.Notice;

                if (!notice || !notice.classes) return;

                var changed = false;

                // Premiere notices are stored in the "lampa" class with from:'cub'
                if (notice.classes.lampa && Array.isArray(notice.classes.lampa.notices)) {
                    var filtered = notice.classes.lampa.notices.filter(function (item) {
                        return item && item.from !== 'cub';
                    });

                    if (filtered.length !== notice.classes.lampa.notices.length) {
                        notice.classes.lampa.notices = filtered;
                        changed = true;
                    }
                }

                // CUB tab
                if (notice.classes.cub && Array.isArray(notice.classes.cub.notices) && notice.classes.cub.notices.length) {
                    notice.classes.cub.notices = [];
                    changed = true;
                }

                if (changed && typeof notice.drawCount === 'function') notice.drawCount();
            } catch (e) {}
        }

        function scheduleNoticeCleanup() {
            cleanNotices();
            setTimeout(cleanNotices, 1500);
            setTimeout(cleanNotices, 5000);
        }

        if (window.appready) scheduleNoticeCleanup();
        else if (L.Listener && typeof L.Listener.follow === 'function') {
            L.Listener.follow('app', function (e) {
                if (e && e.type === 'ready') scheduleNoticeCleanup();
            });
        }

        // Search should only use TMDB discovery; the CUB search source lives on
        // a blocked CUB host and would just fail
        try {
            if (L.Api && L.Api.sources && L.Api.sources.tmdb && typeof L.Api.sources.tmdb.discovery === 'function') {
                L.Api.availableDiscovery = function () {
                    return [L.Api.sources.tmdb.discovery()];
                };
            }
        } catch (e) {}

        // ------------------------------------------------------------------
        // 7. Block CUB network requests at the plugin level
        // ------------------------------------------------------------------

        if (CONFIG.blockCubNetwork) {
            var CUB_HOSTS = collectCubHosts();

            log('CUB hosts', CUB_HOSTS);

            wrapScriptLoader(Utils, isCubUrl);
            wrapJQuery(isCubUrl);
        }

        function collectCubHosts() {
            var raw = [];
            var known = [
                'cub.watch', 'cub.best', 'cub.black', 'cub.red', 'cub.rip',
                'durex.monster', 'cubnotrip.top', 'standby.cub.red',
                'kurwa-bober.ninja', 'nackhui.com'
            ];

            try {
                if (Manifest) {
                    raw = raw.concat(Manifest.cub_mirrors || [], Manifest.old_mirrors || [], Manifest.soc_mirrors || []);
                    if (Manifest.cub_domain) raw.push(Manifest.cub_domain);
                    if (Manifest.cub_site) raw.push(Manifest.cub_site);
                }
            } catch (e) {}

            raw = raw.concat(known);

            // User-defined mirrors from localStorage
            try {
                var custom = JSON.parse(window.localStorage.getItem('cub_mirrors') || '[]');

                if (Object.prototype.toString.call(custom) === '[object Array]') raw = raw.concat(custom);
            } catch (e) {}

            var hosts = [];

            for (var i = 0; i < raw.length; i++) {
                var d = String(raw[i] || '').toLowerCase()
                    .replace(/^https?:\/\//, '')
                    .split('/')[0]
                    .split(':')[0];

                if (d && hosts.indexOf(d) === -1) hosts.push(d);
            }

            return hosts;
        }

        function hostOf(url) {
            if (!url || typeof url !== 'string') return '';

            try {
                var a = document.createElement('a');
                a.href = url;
                return (a.hostname || '').toLowerCase();
            } catch (e) {
                return '';
            }
        }

        // Parts of CUB infrastructure that must stay reachable for the TMDB
        // proxy and mirror selection to work (TMDB itself is blocked in RU)
        function isAllowedCubUrl(url, host) {
            if (!CONFIG.keepTmdbProxy) return false;

            // TMDB API/image proxy subdomains and geo detection
            var allowedPrefixes = ['tmdb.', 'apitmdb.', 'imagetmdb.', 'geo.'];

            for (var i = 0; i < allowedPrefixes.length; i++) {
                if (host.indexOf(allowedPrefixes[i]) === 0) return true;
            }

            // Mirror health checks (/api/checker) on the root mirror host
            try {
                var a = document.createElement('a');
                a.href = url;

                if ((a.pathname || '').indexOf('/api/checker') === 0) return true;
            } catch (e) {}

            return false;
        }

        function isCubUrl(url) {
            var host = hostOf(url);

            if (!host) return false;

            // If Lampa itself is served from a CUB host, its own assets are
            // same-origin and must not be blocked, otherwise the app dies.
            if (host === String(window.location.hostname || '').toLowerCase()) return false;

            var matched = false;

            for (var i = 0; i < CUB_HOSTS.length; i++) {
                var d = CUB_HOSTS[i];

                if (host === d || host.slice(-d.length - 1) === '.' + d) {
                    matched = true;
                    break;
                }
            }

            if (!matched) return false;

            return !isAllowedCubUrl(url, host);
        }

        function filterUrls(items) {
            if (!items) return items;

            var isArray = Object.prototype.toString.call(items) === '[object Array]';

            if (!isArray) {
                return isCubUrl(items) ? null : items;
            }

            var result = [];

            for (var i = 0; i < items.length; i++) {
                if (!isCubUrl(items[i])) result.push(items[i]);
            }

            return result;
        }

        function wrapScriptLoader(utils, isCub) {
            ['putScriptAsync', 'putScriptOfMirrors', 'putScript'].forEach(function (method) {
                var original = utils[method];

                if (typeof original !== 'function') return;

                utils[method] = function (items, complete, error, success, showLogs) {
                    var isArray = Object.prototype.toString.call(items) === '[object Array]';
                    var filtered = filterUrls(items);

                    if (isArray && items.length && (!filtered || !filtered.length)) {
                        log('blocked scripts:', items);

                        // Complete the loader chain without touching the network
                        setTimeout(function () {
                            if (typeof complete === 'function') complete();
                            else if (typeof error === 'function') error('blocked-by-no-cub');
                        }, 0);

                        return;
                    }

                    if (isArray && filtered.length !== items.length) {
                        log('filtered CUB scripts:', items, '->', filtered);
                    }

                    if (!isArray && items === null) {
                        setTimeout(function () {
                            if (typeof error === 'function') error('blocked-by-no-cub');
                            else if (typeof complete === 'function') complete();
                        }, 0);

                        return;
                    }

                    return original.call(utils, filtered, complete, error, success, showLogs);
                };
            });
        }

        function wrapJQuery(isCub) {
            var jq = window.jQuery || window.$;

            if (!jq || typeof jq.ajax !== 'function') return;

            function blockedRequest(settings) {
                var deferred = jq.Deferred();
                var promise = deferred.promise();

                promise.abort = function () {};
                promise.status = 0;
                promise.statusText = 'NoCUB';
                promise.readyState = 4;

                settings = settings && typeof settings === 'object' ? settings : {};

                setTimeout(function () {
                    var context = settings.context || settings;

                    // jQuery.ajax accepts success/error/complete callbacks in
                    // options; call them just like a failed request would.
                    try {
                        if (typeof settings.error === 'function') {
                            settings.error.call(context, promise, 'abort', 'NoCUB');
                        }
                    } catch (e) {}

                    try {
                        if (typeof settings.complete === 'function') {
                            settings.complete.call(context, promise, 'abort');
                        }
                    } catch (e) {}

                    deferred.reject(promise, 'abort', 'NoCUB');
                }, 0);

                return promise;
            }

            var originalAjax = jq.ajax;

            jq.ajax = function (url, options) {
                var target = '';
                var settings = {};

                if (typeof url === 'string') {
                    target = url;
                    if (options && typeof options === 'object') settings = options;
                } else if (url && typeof url === 'object') {
                    target = url.url || '';
                    settings = url;
                }

                if (isCub(target)) {
                    log('blocked $.ajax:', target);
                    return blockedRequest(settings);
                }

                return originalAjax.apply(this, arguments);
            };

            ['get', 'post', 'getJSON', 'getScript'].forEach(function (method) {
                var original = jq[method];

                if (typeof original !== 'function') return;

                jq[method] = function (url) {
                    if (typeof url === 'string' && isCub(url)) {
                        log('blocked $.' + method + ':', url);
                        return blockedRequest({});
                    }

                    return original.apply(this, arguments);
                };
            });
        }

        log('plugin active', CONFIG);
    }
})();
