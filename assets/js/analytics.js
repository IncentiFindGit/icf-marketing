// Analytics (icf-platform#6628): the app's PostHog project, loaded only after the
// visitor accepts the cookie notice. Same consent cookie and values as the app
// (icf_cookie_consent=accepted|declined); cookies are per host, so the app asks
// again on its own host. Until Accept nothing is fetched and nothing is stored.
// PostHog keeps its state in this origin's localStorage only, never a cookie: the
// app's PostHog cookie sits on the parent domain and carries the app's own landing
// URLs (reset and share tokens), so the site must neither read nor write it.
(function () {
    var SITE = 'incentifind';
    var APP_HOST = 'app.incentifind.com';
    var PRIVACY_URL = '/tos.html';
    var CONSENT_COOKIE = 'icf_cookie_consent';
    var POSTHOG_KEY = 'phc_Ro5gKS7QGNqMBDv9PNiaVAFH8tfFsn0Uppm2cjzMFDv';
    var POSTHOG_HOST = 'https://us.i.posthog.com';
    // posthog-js 1.395.0, the app's version, pinned by hash so the CDN cannot change what runs.
    var POSTHOG_SRC = 'https://cdn.jsdelivr.net/npm/posthog-js@1.395.0/dist/array.no-external.js';
    var POSTHOG_SRI = 'sha384-Sn4q20zrdZDHuILpZWWz7ZiKHX9Otf3vpuyWL8gOD6r+x/bFr+vOt67AzGjKWZcV';

    var PERSISTENCE_NAME = 'icf_marketing';
    var started = false;

    function storedConsent() {
        var match = document.cookie.match(new RegExp('(?:^|;\\s*)' + CONSENT_COOKIE + '=([^;]*)'));
        return match ? match[1] : null;
    }

    function consentGiven() {
        return storedConsent() === 'accepted';
    }

    function rememberConsent(value) {
        document.cookie = CONSENT_COOKIE + '=' + value + '; path=/; expires=Fri, 31 Dec 9999 23:59:59 GMT; SameSite=Lax' +
            (location.protocol === 'https:' ? '; Secure' : '');
    }

    // A URL property keeps only its utm_* parameters: a link from an email or an ad can carry anything else.
    function scrubUrl(value) {
        var url;
        try { url = new URL(value); } catch (e) { return value; }
        var kept = new URLSearchParams();
        url.searchParams.forEach(function (v, k) { if (k.indexOf('utm_') === 0) kept.append(k, v); });
        var query = kept.toString();
        return url.origin + url.pathname + (query ? '?' + query : '');
    }

    // Consent withdrawn in another tab: stop capturing here and drop what PostHog stored.
    function stopAnalytics() {
        var posthog = window.posthog;
        if (posthog && posthog.__loaded && !posthog.has_opted_out_capturing()) posthog.opt_out_capturing();
        [localStorage, sessionStorage].forEach(function (store) {
            Object.keys(store).forEach(function (key) { if (key.indexOf('ph_' + PERSISTENCE_NAME) === 0) store.removeItem(key); });
        });
    }

    // Without working localStorage and sessionStorage, posthog-js falls back to a cookie,
    // which is where the app's PostHog state lives: no analytics on such a page.
    function storageWorks() {
        try {
            return [localStorage, sessionStorage].every(function (store) {
                store.setItem('icf_storage_probe', '1');
                var ok = store.getItem('icf_storage_probe') === '1';
                store.removeItem('icf_storage_probe');
                return ok;
            });
        } catch (e) {
            return false;
        }
    }

    function beforeSend(event) {
        if (!event) return event;
        if (!consentGiven()) {
            setTimeout(stopAnalytics, 0);
            return null;
        }
        [event.properties, event.$set, event.$set_once].forEach(function (props) {
            if (!props) return;
            Object.keys(props).forEach(function (key) {
                if (typeof props[key] === 'string' && /(url|referrer|href)$/i.test(key)) props[key] = scrubUrl(props[key]);
            });
        });
        return event;
    }

    // Re-reads the cookie rather than trusting the caller: a browser that refused the Accept write stored no consent.
    function startAnalytics() {
        if (started || !consentGiven() || !storageWorks()) return;
        started = true;
        var script = document.createElement('script');
        script.src = POSTHOG_SRC;
        script.integrity = POSTHOG_SRI;
        script.crossOrigin = 'anonymous';
        script.async = true;
        script.onload = function () {
            if (!consentGiven()) return;
            var posthog = window.posthog;
            posthog.init(POSTHOG_KEY, {
                api_host: POSTHOG_HOST,
                persistence: 'localStorage',
                persistence_name: PERSISTENCE_NAME,
                cross_subdomain_cookie: false,
                consent_persistence_name: 'icf_posthog_opt_out',
                opt_out_persistence_by_default: true,
                // Sent below, after opt-in: an opt-out left by an earlier Reject would swallow the automatic one.
                capture_pageview: false,
                capture_pageleave: false,
                // Pageviews and the CTA event below only: nothing reads the page, so no form field can be sent.
                autocapture: false,
                rageclick: false,
                capture_dead_clicks: false,
                enable_heatmaps: false,
                capture_performance: false,
                disable_session_recording: true,
                disable_surveys: true,
                // No remote config and no further scripts, so project settings cannot switch any of this back on.
                advanced_disable_flags: true,
                disable_external_dependency_loading: true,
                mask_all_text: true,
                mask_all_element_attributes: true,
                before_send: beforeSend
            });
            posthog.opt_in_capturing({ captureEventName: false });
            posthog.capture('$pageview', undefined, { send_instantly: true });
        };
        document.head.appendChild(script);
    }

    function ctaName(link) {
        var text = (link.textContent || '').replace(/\s+/g, ' ').trim();
        return (text || link.getAttribute('aria-label') || 'link').slice(0, 80);
    }

    document.addEventListener('click', function (event) {
        var link = event.target.closest && event.target.closest('a[href]');
        var posthog = window.posthog;
        if (!link || link.hostname !== APP_HOST || !posthog || !posthog.__loaded) return;
        if (!consentGiven()) return stopAnalytics();
        posthog.capture('marketing_cta_click', {
            site: SITE,
            page: location.pathname,
            cta: ctaName(link),
            // Not `utm_campaign`: PostHog already sets that from the page's own landing URL.
            link_utm_campaign: new URL(link.href).searchParams.get('utm_campaign')
        }, { send_instantly: true, transport: 'sendBeacon' });
    }, true);

    function showNotice() {
        var notice = document.createElement('section');
        notice.className = 'consent';
        notice.setAttribute('aria-label', 'Cookie notice');
        notice.innerHTML =
            '<p><strong>Analytics cookies.</strong> We would like to use PostHog to see how visitors use this site. ' +
            'Nothing is tracked unless you accept. <a href="' + PRIVACY_URL + '">Privacy policy</a></p>' +
            '<div class="consent-actions">' +
            '<button type="button" class="consent-btn consent-btn--line" data-consent="declined">Reject</button>' +
            '<button type="button" class="consent-btn consent-btn--solid" data-consent="accepted">Accept</button>' +
            '</div>';
        notice.addEventListener('click', function (event) {
            var button = event.target.closest('[data-consent]');
            if (!button) return;
            rememberConsent(button.getAttribute('data-consent'));
            notice.remove();
            startAnalytics();
        });
        document.body.appendChild(notice);
    }

    if (storedConsent() === null) showNotice();
    else startAnalytics();
})();
