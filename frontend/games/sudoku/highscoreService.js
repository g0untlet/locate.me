/* ==========================================================================
   locate.me – Sudoku easter egg
   Decoupled highscore adapter for the shared game high-score endpoint.

   Contract:
     GET  {endpoint}?userId=…          -> {personal, community}
     POST {endpoint}?userId=… {score}  -> same shape

   The endpoint defaults to the existing locate.me game high-score route and
   can be overridden with the <meta name="sudoku-highscore-endpoint"> tag or
   the `endpoint` option. Every failure resolves to a local/offline result —
   this adapter never rejects, so gameplay and scoring are never blocked.
   ========================================================================== */
(function (root, factory) {
    var api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.SudokuHighscores = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    const DEMO_USER_ID = 'user123';
    const SESSION_KEY = 'locate-me.auth';

    function apiBase() {
        if (typeof root.location === 'undefined') return '';
        if (root.location.port === '8000') return 'http://localhost:8090';
        if (root.location.port === '8080') return 'http://localhost:8080';
        return '';
    }

    function readStorage(storage, key) {
        try {
            return storage ? storage.getItem(key) : null;
        } catch (e) {
            return null;
        }
    }

    function activeUserId(storage) {
        const saved = readStorage(storage, 'userId');
        return saved && saved.trim() !== '' ? saved.trim() : DEMO_USER_ID;
    }

    function authToken(storage, userId) {
        const raw = readStorage(storage, SESSION_KEY);
        if (!raw) return null;
        let session;
        try {
            session = JSON.parse(raw);
        } catch (e) {
            return null;
        }
        if (!session ||
            typeof session.token !== 'string' || session.token === '' ||
            typeof session.userId !== 'string' || session.userId === '' ||
            typeof session.expiresAt !== 'string') {
            return null;
        }
        const expires = Date.parse(session.expiresAt);
        if (!Number.isFinite(expires) || expires <= Date.now()) return null;
        if (session.userId.toLowerCase() !== userId.toLowerCase()) return null;
        return session.token;
    }

    function defaultEndpoint(gameKey, apiPath) {
        if (typeof document !== 'undefined') {
            const meta = document.querySelector('meta[name="sudoku-highscore-endpoint"]');
            if (meta && meta.content && meta.content.trim() !== '') {
                return meta.content.trim();
            }
        }
        return apiBase() + apiPath + '/games/' + encodeURIComponent(gameKey) + '/highscore';
    }

    function normalize(payload, source) {
        if (!payload || typeof payload !== 'object') {
            throw new Error('Malformed highscore response');
        }
        const personalRaw = payload.personal && typeof payload.personal === 'object'
            ? payload.personal
            : {};
        const personalScore = Number.isFinite(Number(personalRaw.score))
            ? Math.max(0, Math.floor(Number(personalRaw.score)))
            : 0;
        const personal = {
            score: personalScore,
            achievedAt: typeof personalRaw.achievedAt === 'string' ? personalRaw.achievedAt : null,
            city: typeof personalRaw.city === 'string' && personalRaw.city !== '' ? personalRaw.city : null
        };

        const communityRaw = payload.community && typeof payload.community === 'object'
            ? payload.community
            : null;
        let community = null;
        const communityScore = communityRaw ? Number(communityRaw.score) : 0;
        if (communityRaw && Number.isFinite(communityScore) && communityScore > 0) {
            community = {
                score: Math.floor(communityScore),
                userId: typeof communityRaw.userId === 'string' ? communityRaw.userId : null,
                nickname: typeof communityRaw.nickname === 'string' && communityRaw.nickname.trim() !== ''
                    ? communityRaw.nickname
                    : 'anonymous',
                achievedAt: typeof communityRaw.achievedAt === 'string' ? communityRaw.achievedAt : null,
                city: typeof communityRaw.city === 'string' && communityRaw.city !== '' ? communityRaw.city : null
            };
        }

        return {
            source: source,
            offline: false,
            personal: personal,
            community: community
        };
    }

    function failure(error) {
        return {
            source: 'local',
            offline: true,
            pending: true,
            personal: null,
            community: null,
            error: error && error.message ? error.message : 'Unavailable'
        };
    }

    function create(options) {
        const opts = options || {};
        const storage = opts.storage !== undefined ? opts.storage : (typeof root.localStorage !== 'undefined' ? root.localStorage : null);
        const fetchImpl = opts.fetchImpl || (typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
        const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : 3500;
        const gameKey = typeof opts.gameKey === 'string' && opts.gameKey !== '' ? opts.gameKey : 'sudoku';
        const apiPath = typeof opts.apiPath === 'string' ? opts.apiPath : '/api';
        const fixedEndpoint = typeof opts.endpoint === 'string' && opts.endpoint.trim() !== ''
            ? opts.endpoint.trim()
            : null;

        function endpoint() {
            return fixedEndpoint || defaultEndpoint(gameKey, apiPath);
        }

        function identity() {
            if (typeof opts.identityProvider === 'function') {
                const supplied = opts.identityProvider();
                if (supplied && typeof supplied.userId === 'string') {
                    return {
                        userId: supplied.userId,
                        token: typeof supplied.token === 'string' ? supplied.token : null
                    };
                }
            }
            const userId = activeUserId(storage);
            return { userId: userId, token: authToken(storage, userId) };
        }

        function request(method, body) {
            if (!fetchImpl) return Promise.resolve(failure(new Error('Fetch unavailable')));
            const who = identity();
            const base = endpoint();
            const url = base + (base.indexOf('?') === -1 ? '?' : '&') +
                'userId=' + encodeURIComponent(who.userId);
            const headers = { Accept: 'application/json' };
            if (who.token) headers.Authorization = 'Bearer ' + who.token;
            if (body) headers['Content-Type'] = 'application/json';

            const controller = typeof root.AbortController === 'function' ? new root.AbortController() : null;
            let timer = 0;
            const timeout = new Promise(function (_, reject) {
                timer = root.setTimeout(function () {
                    if (controller) controller.abort();
                    reject(new Error('Request timed out'));
                }, timeoutMs);
            });
            const fetchOptions = {
                method: method,
                headers: headers,
                body: body ? JSON.stringify(body) : undefined,
                cache: 'no-store',
                credentials: 'omit'
            };
            if (controller) fetchOptions.signal = controller.signal;

            const call = Promise.resolve().then(function () {
                return fetchImpl(url, fetchOptions);
            }).then(function (response) {
                if (!response || !response.ok) {
                    throw new Error('HTTP ' + (response ? response.status : 'error'));
                }
                return response.json();
            });

            return Promise.race([call, timeout]).then(function (payload) {
                root.clearTimeout(timer);
                return normalize(payload, 'remote');
            }, function (error) {
                root.clearTimeout(timer);
                throw error;
            });
        }

        return {
            endpoint: endpoint,
            getBoard: function () {
                return request('GET').then(function (payload) {
                    return payload;
                }, function (error) {
                    return failure(error);
                });
            },
            submit: function (score) {
                const value = Math.floor(Number(score));
                if (!Number.isFinite(value) || value < 1 || value > 1000000000) {
                    return Promise.resolve(failure(new Error('Invalid score')));
                }
                return request('POST', { score: value }).then(function (payload) {
                    payload.accepted = true;
                    return payload;
                }, function (error) {
                    return failure(error);
                });
            }
        };
    }

    return {
        create: create,
        normalize: normalize,
        apiBase: apiBase
    };
});
