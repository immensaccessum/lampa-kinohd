(function () {
    'use strict';

    if (window.plugin_kinohd_loader_started) return;
    window.plugin_kinohd_loader_started = true;

    var REPO = 'immensaccessum/lampa-kinohd';
    var MANIFEST_URLS = [
        'https://raw.githubusercontent.com/' + REPO + '/main/version.json',
        'https://cdn.jsdelivr.net/gh/' + REPO + '@main/version.json',
        'https://fastly.jsdelivr.net/gh/' + REPO + '@main/version.json'
    ];

    function buildScriptUrls(ref) {
        var r = ref || 'main';
        var bust = '?t=' + Date.now();
        return [
            'https://cdn.jsdelivr.net/gh/' + REPO + '@' + r + '/kinohd.min.js' + bust,
            'https://fastly.jsdelivr.net/gh/' + REPO + '@' + r + '/kinohd.min.js' + bust,
            'https://gcore.jsdelivr.net/gh/' + REPO + '@' + r + '/kinohd.min.js' + bust,
            'https://raw.githubusercontent.com/' + REPO + '/' + r + '/kinohd.min.js' + bust
        ];
    }

    function loadScriptSequential(urls, idx) {
        if (idx >= urls.length) return;
        var s = document.createElement('script');
        s.src = urls[idx];
        s.async = true;
        s.onerror = function () {
            s.remove();
            loadScriptSequential(urls, idx + 1);
        };
        document.head.appendChild(s);
    }

    function fetchManifest(idx) {
        if (idx >= MANIFEST_URLS.length) {
            loadScriptSequential(buildScriptUrls('main'), 0);
            return;
        }
        var url = MANIFEST_URLS[idx] + '?t=' + Date.now();
        var xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.timeout = 5000;
        xhr.onload = function () {
            if (xhr.status >= 200 && xhr.status < 300) {
                try {
                    var data = JSON.parse(xhr.responseText);
                    var ref = (data && (data.ref || data.version)) ? (data.ref || 'main') : 'main';
                    loadScriptSequential(buildScriptUrls(ref), 0);
                    return;
                } catch (e) {}
            }
            fetchManifest(idx + 1);
        };
        xhr.onerror = xhr.ontimeout = function () {
            fetchManifest(idx + 1);
        };
        xhr.send();
    }

    fetchManifest(0);
})();
