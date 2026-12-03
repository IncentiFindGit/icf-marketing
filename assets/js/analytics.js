// Analytics (icf-platform#6628): the app's PostHog project, loaded only after the
// visitor accepts the cookie notice. Same consent cookie and values as the app
// (icf_cookie_consent=accepted|declined); cookies are per host, so the app asks
// again on its own host. Until Accept nothing is fetched and nothing is stored.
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

    var started = false;

    function storedConsent() {
        var match = document.cookie.match(new RegExp('(?:^|;\\s*)' + CONSENT_COOKIE + '=([^;]*)'));
        return match ? match[1] : null;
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

    function scrubEvent(event) {
        if (!event) return event;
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
        if (started || storedConsent() !== 'accepted') return;
        started = true;
        var script = document.createElement('script');
        script.src = POSTHOG_SRC;
        script.integrity = POSTHOG_SRI;
        script.crossOrigin = 'anonymous';
        script.async = true;
        script.onload = function () {
            window.posthog.init(POSTHOG_KEY, {
                api_host: POSTHOG_HOST,
                capture_pageview: true,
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
                before_send: scrubEvent
            });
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
