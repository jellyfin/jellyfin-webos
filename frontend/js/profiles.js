/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * YouTube-style profile switcher for the Jellyfin webOS wrapper.
 * Runs inside the Jellyfin Web iframe, on the server origin.
 *
 * Jellyfin's own login screen is used once per account. The token from that
 * login is captured and kept on the TV; the picker then switches accounts
 * without asking for a password again.
 */
(function () {
    'use strict';
    if (window.__JFP_PROFILES_LOADED__) return;
    window.__JFP_PROFILES_LOADED__ = true;

    var ACCOUNTS_KEY = 'jellyfin_profiles_accounts';
    var CREDS_KEY = 'jellyfin_credentials';
    var ADDING_KEY = 'jellyfin_profiles_adding';
    var PICKED_KEY = 'jellyfin_profiles_picked';
    var appInfo = window.AppInfo || {};
    var serverOrigin = window.location.origin;
    var accounts = [];
    var selectedIndex = 0;
    var forcePicker = window.JFP_FORCE_PICKER === true;

    function authHeader(token) {
        var parts = ['Client="Jellyfin Profiles"', 'Device="LG TV"', 'DeviceId="' + (appInfo.deviceId || 'jellyfin-profiles') + '"', 'Version="' + (appInfo.appVersion || '0.1.0') + '"'];
        if (token) parts.push('Token="' + token + '"');
        return 'MediaBrowser ' + parts.join(', ');
    }

    function api(method, path, body, token, cb) {
        var xhr = new XMLHttpRequest();
        xhr.open(method, serverOrigin + path);
        xhr.setRequestHeader('Authorization', authHeader(token));
        if (token) xhr.setRequestHeader('X-MediaBrowser-Token', token);
        if (body) xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.timeout = 15000;
        xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4) return;
            var data = null;
            try { data = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (e) {}
            cb(xhr.status, data, xhr);
        };
        xhr.ontimeout = function () { cb(0, null, xhr); };
        xhr.onerror = function () { cb(0, null, xhr); };
        xhr.send(body ? JSON.stringify(body) : null);
    }

    function store(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    }
    function load(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    }
    function clear(key) {
        try { localStorage.removeItem(key); } catch (e) {}
    }

    function loadAccounts() {
        var list = load(ACCOUNTS_KEY);
        accounts = Array.isArray(list) ? list : [];
    }
    function saveAccounts() {
        store(ACCOUNTS_KEY, accounts);
    }

    function injectStyle() {
        if (document.getElementById('jfp-style')) return;
        var css = ''
            + '#jfp-overlay{position:fixed;top:0;left:0;width:100%;height:100%;z-index:2147483647;background:rgba(5,8,12,.96);overflow:auto;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px;box-sizing:border-box}'
            + '#jfp-overlay *{box-sizing:border-box}'
            + '#jfp-title{font-size:42px;font-weight:700;margin:0 0 10px;letter-spacing:.02em}'
            + '#jfp-sub{font-size:18px;color:#9aa4b2;margin:0 0 36px}'
            + '#jfp-grid{display:flex;flex-wrap:wrap;gap:28px;justify-content:center;max-width:1100px}'
            + '.jfp-card{width:180px;background:#171b21;border:3px solid transparent;border-radius:14px;padding:14px;margin:12px;cursor:pointer;text-align:center;transition:transform .12s,border-color .12s,background .12s}'
            + '.jfp-card:focus,.jfp-card.jfp-selected{outline:none;border-color:#00a4dc;background:#202733;transform:scale(1.04)}'
            + '.jfp-avatar{width:120px;height:120px;border-radius:50%;margin:0 auto 14px;background:#2a3442;display:flex;align-items:center;justify-content:center;font-size:44px;font-weight:700;color:#cfe8f7;overflow:hidden}'
            + '.jfp-avatar img{width:100%;height:100%;object-fit:cover}'
            + '.jfp-name{font-size:20px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
            + '.jfp-add .jfp-avatar{background:#0f2230;border:2px dashed #3b6b84;color:#7fd2f5;font-size:52px}'
            + '#jfp-hint{font-size:14px;color:#6f7b8a;margin-top:8px;text-align:center;max-width:520px}'
            + '#jfp-header-profile{display:inline-flex!important;align-items:center;gap:8px;margin-left:8px;padding:4px 10px 4px 4px!important;border-radius:999px!important;background:rgba(20,26,34,.7)!important;border:1px solid #3b4655!important;color:#cfe8f7!important;font-size:14px!important;min-width:0!important;height:40px!important;vertical-align:middle}'
            + '#jfp-header-profile:focus{outline:2px solid #00a4dc;outline-offset:2px}'
            + '.jfp-header-avatar{width:28px;height:28px;border-radius:50%;background:#2a3442;display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;overflow:hidden;flex:0 0 28px}'
            + '.jfp-header-avatar img{width:100%;height:100%;object-fit:cover}'
            + '.jfp-header-label{white-space:nowrap;max-width:120px;overflow:hidden;text-overflow:ellipsis}'
            + '#jfp-spinner{font-size:18px;color:#9aa4b2}';
        var style = document.createElement('style');
        style.id = 'jfp-style';
        style.textContent = css;
        document.head.appendChild(style);
    }

    function overlay(html) {
        injectStyle();
        var old = document.getElementById('jfp-overlay');
        if (old) old.remove();
        var div = document.createElement('div');
        div.id = 'jfp-overlay';
        div.innerHTML = html;
        document.body.appendChild(div);
        return div;
    }

    function hideOverlay() {
        var old = document.getElementById('jfp-overlay');
        if (old) old.remove();
        if (window.__jfpPickerKey) {
            window.removeEventListener('keydown', window.__jfpPickerKey, true);
            window.__jfpPickerKey = null;
        }
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
    }

    function initials(name) {
        return (name || '?').trim().charAt(0).toUpperCase();
    }

    function displayName(name) {
        name = (name || '').trim();
        return name ? name.charAt(0).toUpperCase() + name.slice(1) : '';
    }

    function accountImage(a) {
        return serverOrigin + '/Users/' + encodeURIComponent(a.userId) + '/Images/Primary?api_key=' + encodeURIComponent(a.token);
    }

    function currentCredentials() {
        var creds = load(CREDS_KEY);
        if (!creds || !creds.Servers || !creds.Servers.length) return null;
        var s = creds.Servers[0];
        return (s && s.AccessToken && s.UserId) ? s : null;
    }

    // Jellyfin Web has just completed its own login. Capture that token so the
    // account appears in the picker later.
    function captureCurrentAccount(creds, done) {
        loadAccounts();
        var existing = null;
        for (var i = 0; i < accounts.length; i++) {
            if (accounts[i].userId === creds.UserId) { existing = accounts[i]; break; }
        }
        if (existing) {
            existing.token = creds.AccessToken;
            existing.serverId = creds.Id;
            saveAccounts();
            done();
            return;
        }
        api('GET', '/Users/' + encodeURIComponent(creds.UserId), null, creds.AccessToken, function (status, data) {
            var name = (status === 200 && data && data.Name) ? data.Name : 'Profil';
            accounts.push({
                userId: creds.UserId,
                name: name,
                token: creds.AccessToken,
                serverId: creds.Id
            });
            saveAccounts();
            done();
        });
    }

    function renderPicker(message) {
        loadAccounts();
        var html = '<div id="jfp-title">Jellyfin</div><div id="jfp-sub">Ko gleda?</div><div id="jfp-grid">';
        for (var i = 0; i < accounts.length; i++) {
            var a = accounts[i];
            html += '<div class="jfp-card" tabindex="' + (i + 1) + '" data-index="' + i + '">' +
                '<div class="jfp-avatar"><img src="' + accountImage(a) + '" alt="" onerror="this.style.display=\'none\';this.parentNode.textContent=\'' + initials(a.name) + '\';"></div>' +
                '<div class="jfp-name">' + escapeHtml(displayName(a.name)) + '</div></div>';
        }
        html += '<div class="jfp-card jfp-add" tabindex="' + (accounts.length + 1) + '" data-index="add">' +
            '<div class="jfp-avatar">+</div><div class="jfp-name">Dodaj profil</div></div>';
        html += '</div><div id="jfp-hint">' + (message || (accounts.length ? 'Strelicama odaberi, OK za potvrdu.' : 'Dodaj prvi profil, zatim se prijavi.')) + '</div>';
        var el = overlay(html);
        var cards = el.querySelectorAll('.jfp-card');
        for (var j = 0; j < cards.length; j++) {
            cards[j].onclick = function () {
                var idx = this.getAttribute('data-index');
                if (idx === 'add') addAccount();
                else selectAccount(parseInt(idx, 10));
            };
        }
        selectedIndex = 0;
        if (cards.length) cards[0].focus();

        // Jellyfin Web has its own spatial-navigation key handler and the
        // overlay is not part of its focus graph. Intercept arrow/OK keys at
        // window capture before Jellyfin sees them.
        if (window.__jfpPickerKey) window.removeEventListener('keydown', window.__jfpPickerKey, true);
        window.__jfpPickerKey = function (e) {
            var code = e.keyCode || e.which;
            if (!document.getElementById('jfp-overlay')) return;
            if (code === 37 || code === 38) {
                selectedIndex = Math.max(0, selectedIndex - 1);
                cards[selectedIndex].focus();
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
            } else if (code === 39 || code === 40) {
                selectedIndex = Math.min(cards.length - 1, selectedIndex + 1);
                cards[selectedIndex].focus();
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
            } else if (code === 13 || code === 32) {
                cards[selectedIndex].click();
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
            }
        };
        window.addEventListener('keydown', window.__jfpPickerKey, true);
    }

    function addAccount() {
        // Let Jellyfin's own login screen handle authentication; the new token
        // will be captured automatically after the login.
        store(ADDING_KEY, true);
        clear(CREDS_KEY);
        hideOverlay();
        window.location.reload();
    }

    function selectAccount(index) {
        var a = accounts[index];
        if (!a) return;
        // Do not block selection on a validation request. Jellyfin Web will
        // either accept the saved token or show its login screen; the old
        // validation XHR could hang and leave the picker unresponsive.
        var creds = {
            Servers: [{
                Id: a.serverId,
                ManualAddress: serverOrigin,
                AccessToken: a.token,
                UserId: a.userId,
                DateLastAccessed: Date.now(),
                LastConnectionMode: 2
            }]
        };
        store(CREDS_KEY, creds);
        store(PICKED_KEY, Date.now());
        try { window.top.postMessage({ type: 'jfpProfileSelected' }, '*'); } catch (e) {}
        hideOverlay();
        window.location.reload();
    }

    // Put the profile control in Jellyfin's own header, next to the home/logo
    // controls. A body-level fixed button was invisible to the remote's
    // spatial navigation on webOS.
    function accountForCurrentUser() {
        var creds = currentCredentials();
        if (!creds) return null;
        loadAccounts();
        for (var i = 0; i < accounts.length; i++) {
            if (accounts[i].userId === creds.UserId) return accounts[i];
        }
        return null;
    }

    function headerMarkup(a) {
        var avatar = a
            ? '<span class="jfp-header-avatar"><img src="' + accountImage(a) + '" alt="" onerror="this.style.display=\'none\';this.parentNode.textContent=\'' + initials(a.name) + '\';"></span>'
            : '<span class="jfp-header-avatar">+</span>';
        var label = a ? displayName(a.name) : 'Profili';
        return avatar + '<span class="jfp-header-label">' + escapeHtml(label) + '</span>';
    }

    function addHeaderButton() {
        var a = accountForCurrentUser() || accounts[0] || null;
        var existing = document.getElementById('jfp-header-profile');
        if (existing) {
            existing.innerHTML = headerMarkup(a);
            existing.title = a ? 'Profili — ' + displayName(a.name) : 'Profili';
            return;
        }
        var header = document.querySelector('.headerLeft') || document.querySelector('.headerRight');
        if (!header) {
            setTimeout(addHeaderButton, 700);
            return;
        }
        var b = document.createElement('button');
        b.id = 'jfp-header-profile';
        b.type = 'button';
        b.className = 'headerButton headerButtonLeft paper-icon-button-light';
        b.title = a ? 'Profili — ' + displayName(a.name) : 'Profili';
        b.setAttribute('aria-label', 'Profili');
        b.innerHTML = headerMarkup(a);
        b.onclick = function (e) {
            if (e) { e.preventDefault(); e.stopPropagation(); }
            renderPicker('');
        };
        var home = header.querySelector('.headerHomeButton');
        if (home && home.parentNode === header) header.insertBefore(b, home.nextSibling);
        else header.insertBefore(b, header.firstChild);
        // Do not hijack .headerUserButton: it must keep Jellyfin's native
        // account/settings menu. The top-left profile chip is the switcher.
    }

    var lastCapture = '';

    function afterLogin() {
        var wasAdding = !!load(ADDING_KEY);
        clear(ADDING_KEY);
        if (wasAdding) {
            // The user came from "+ Dodaj profil": after the native login go
            // straight into the app, do not ask them to pick a profile again.
            addHeaderButton();
            return;
        }
        if (forcePicker || window.JFP_FORCE_PICKER === true) {
            renderPicker('');
        } else {
            addHeaderButton();
        }
    }

    // Jellyfin Web logs in inside the SPA, without a full page reload. Watch
    // its credentials so a fresh native login is added to the picker.
    function watchCredentials() {
        setInterval(function () {
            var creds = currentCredentials();
            if (!creds) return;
            var key = creds.UserId + ':' + creds.AccessToken;
            if (key === lastCapture) return;
            lastCapture = key;
            captureCurrentAccount(creds, afterLogin);
        }, 1000);
    }

    function init() {
        injectStyle();
        loadAccounts();
        var adding = !!load(ADDING_KEY);
        var pickedAt = Number(load(PICKED_KEY) || 0);
        var picked = pickedAt > 0;
        // Consume the marker on the reload immediately after profile selection;
        // a later app launch must show the picker again.
        if (pickedAt > 0) clear(PICKED_KEY);
        var creds = currentCredentials();

        // After the wrapper has selected a server, always show the YouTube-style
        // picker once — even when there is only one saved account. The marker
        // prevents the reload after a profile click from showing it again.
        if (forcePicker && !adding && !picked) {
            // Login may have just completed in Jellyfin Web; refresh that
            // account's token before drawing the picker.
            if (creds) {
                lastCapture = creds.UserId + ':' + creds.AccessToken;
                captureCurrentAccount(creds, function () { renderPicker(''); });
                watchCredentials();
                return;
            }
            if (accounts.length) {
                renderPicker('');
                watchCredentials();
                return;
            }
            // No saved account: Jellyfin's native login is the first step.
            watchCredentials();
            return;
        }

        if (adding) {
            watchCredentials();
            return;
        }

        if (creds) {
            lastCapture = creds.UserId + ':' + creds.AccessToken;
            addHeaderButton();
            captureCurrentAccount(creds, addHeaderButton);
            watchCredentials();
            return;
        }
        if (accounts.length) {
            renderPicker('');
        }
        // Watch even when a picker is already visible: a login completed in
        // the Jellyfin screen behind it must refresh the saved token.
        watchCredentials();
        addHeaderButton();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
