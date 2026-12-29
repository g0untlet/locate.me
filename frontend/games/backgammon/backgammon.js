/* ==========================================================================
   locate.me – Backgammon easter egg
   Standalone, dependency-free Backgammon game. It imports nothing from the
   app and exposes nothing globally. Account identity is read best-effort from
   the same local storage keys as the other game score endpoint, but the game
   is fully playable offline and in 2-player local mode.
   ========================================================================== */
(function () {
    'use strict';

    /* ------------------------------------------------------------------
       Constants and tiny helpers
       ------------------------------------------------------------------ */
    const HUMAN = 'human';
    const AI = 'ai';
    const OPPONENT = { human: AI, ai: HUMAN };
    const HOME = {
        human: { start: 1, end: 6 },
        ai: { start: 19, end: 24 }
    };
    const DIR = { human: -1, ai: 1 };
    const START = {
        human: [[24, 2], [13, 5], [8, 3], [6, 5]],
        ai: [[1, 2], [12, 5], [17, 3], [19, 5]]
    };
    const DIE_PIPS = {
        1: [4],
        2: [0, 8],
        3: [0, 4, 8],
        4: [0, 2, 6, 8],
        5: [0, 2, 4, 6, 8],
        6: [0, 2, 3, 5, 6, 8]
    };
    const STORAGE_MUTED = 'locate-me.backgammon.muted';
    const STORAGE_HIGH = 'locate-me.backgammon.highscore';
    const GAME = 'backgammon';
    const DEMO_USER_ID = 'user123';
    const SESSION_KEY = 'locate-me.auth';
    const API_PATH = '/api';
    const MASTER_VOLUME = 0.2;
    const PENDING = '\u2014';

    function $(id) {
        return document.getElementById(id);
    }

    function other(player) {
        return OPPONENT[player];
    }

    function readStorage(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    function writeStorage(key, value) {
        try {
            window.localStorage.setItem(key, value);
        } catch (e) {
            /* Storage unavailable – the game still works for this session. */
        }
    }

    function readHighScore() {
        const value = parseInt(readStorage(STORAGE_HIGH) || '0', 10);
        return Number.isFinite(value) && value > 0 ? value : 0;
    }

    function randomDie() {
        if (window.crypto && window.crypto.getRandomValues) {
            const values = new Uint32Array(1);
            window.crypto.getRandomValues(values);
            return (values[0] % 6) + 1;
        }
        return Math.floor(Math.random() * 6) + 1;
    }

    function emptyPoints() {
        return Array.from({ length: 25 }, function () {
            return { owner: null, count: 0 };
        });
    }

    function setupPoints() {
        const points = emptyPoints();
        START.human.forEach(function (entry) {
            points[entry[0]] = { owner: HUMAN, count: entry[1] };
        });
        START.ai.forEach(function (entry) {
            points[entry[0]] = { owner: AI, count: entry[1] };
        });
        return points;
    }

    function cloneBoardFromState() {
        return {
            points: state.points.map(function (point) {
                return { owner: point.owner, count: point.count };
            }),
            bar: { human: state.bar.human, ai: state.bar.ai },
            off: { human: state.off.human, ai: state.off.ai }
        };
    }

    function cloneBoard(board) {
        return {
            points: board.points.map(function (point) {
                return { owner: point.owner, count: point.count };
            }),
            bar: { human: board.bar.human, ai: board.bar.ai },
            off: { human: board.off.human, ai: board.off.ai }
        };
    }

    function boardKey(board) {
        let key = '';
        for (let index = 1; index <= 24; index++) {
            const point = board.points[index];
            key += point.owner ? point.owner.charAt(0) + point.count : '0';
            key += '.';
        }
        return key + 'h' + board.bar.human + 'a' + board.bar.ai +
            'H' + board.off.human + 'A' + board.off.ai;
    }

    function isHome(player, point) {
        const home = HOME[player];
        return point >= home.start && point <= home.end;
    }

    function canLand(board, player, point) {
        if (point < 1 || point > 24) return false;
        const target = board.points[point];
        return target.count === 0 || target.owner === player || target.count === 1;
    }

    function wouldHit(board, player, point) {
        if (point < 1 || point > 24) return false;
        const target = board.points[point];
        return target.count === 1 && target.owner !== player;
    }

    function allInHome(board, player) {
        if (board.bar[player] > 0) return false;
        for (let index = 1; index <= 24; index++) {
            if (board.points[index].owner === player && !isHome(player, index)) {
                return false;
            }
        }
        return true;
    }

    function hasCheckersHigher(board, player, point) {
        for (let index = point + 1; index <= 6; index++) {
            if (board.points[index].owner === player && board.points[index].count > 0) {
                return true;
            }
        }
        return false;
    }

    function hasCheckersLower(board, player, point) {
        for (let index = 19; index < point; index++) {
            if (board.points[index].owner === player && board.points[index].count > 0) {
                return true;
            }
        }
        return false;
    }

    function pipCount(board, player) {
        let pips = board.bar[player] * 25;
        for (let index = 1; index <= 24; index++) {
            const point = board.points[index];
            if (point.owner !== player) continue;
            pips += point.count * (player === HUMAN ? index : 25 - index);
        }
        return pips;
    }

    function generateMoves(board, player, die) {
        const moves = [];
        if (board.off[player] >= 15) return moves;

        if (board.bar[player] > 0) {
            const to = player === HUMAN ? 25 - die : die;
            if (canLand(board, player, to)) {
                moves.push({
                    from: 'bar',
                    to: to,
                    die: die,
                    hit: wouldHit(board, player, to)
                });
            }
            return moves;
        }

        const homeStart = HOME[player].start;
        const homeEnd = HOME[player].end;
        const canOff = allInHome(board, player);

        for (let index = 1; index <= 24; index++) {
            const point = board.points[index];
            if (point.owner !== player || point.count <= 0) continue;

            const to = index + DIR[player] * die;
            if (to >= 1 && to <= 24) {
                if (canLand(board, player, to)) {
                    moves.push({
                        from: index,
                        to: to,
                        die: die,
                        hit: wouldHit(board, player, to)
                    });
                }
                continue;
            }

            if (!canOff || index < homeStart || index > homeEnd) continue;

            const distance = player === HUMAN ? index : 25 - index;
            const canBearOff = distance === die ||
                (distance < die && (player === HUMAN
                    ? !hasCheckersHigher(board, player, index)
                    : !hasCheckersLower(board, player, index)));

            if (canBearOff) {
                moves.push({
                    from: index,
                    to: 'off',
                    die: die,
                    hit: false
                });
            }
        }

        return moves;
    }

    function applyMoveToBoard(board, player, move) {
        const next = cloneBoard(board);

        if (move.from === 'bar') {
            next.bar[player] = Math.max(0, next.bar[player] - 1);
        } else {
            const source = next.points[move.from];
            source.count = Math.max(0, source.count - 1);
            if (source.count === 0) source.owner = null;
        }

        if (move.to === 'off') {
            next.off[player] += 1;
            return next;
        }

        const target = next.points[move.to];
        if (target.count === 1 && target.owner !== player) {
            next.bar[target.owner] += 1;
            target.count = 0;
            target.owner = null;
        }
        if (target.count === 0) target.owner = player;
        target.count += 1;
        return next;
    }

    function maxMoves(board, player, dice, memo) {
        if (!dice.length || board.off[player] >= 15) return 0;
        const cache = memo || new Map();
        const key = boardKey(board) + '|' + player + '|' + dice.slice().sort().join(',');
        if (cache.has(key)) return cache.get(key);

        let best = 0;
        const seenDice = new Set();
        for (let index = 0; index < dice.length; index++) {
            const die = dice[index];
            if (seenDice.has(die)) continue;
            seenDice.add(die);
            const moves = generateMoves(board, player, die);
            for (let m = 0; m < moves.length; m++) {
                const next = applyMoveToBoard(board, player, moves[m]);
                const rest = dice.slice(0, index).concat(dice.slice(index + 1));
                best = Math.max(best, 1 + maxMoves(next, player, rest, cache));
            }
        }

        cache.set(key, best);
        return best;
    }

    function getLegalMoves(board, player, dice) {
        if (!dice.length || board.off[player] >= 15) return [];
        const maximum = maxMoves(board, player, dice);
        if (!maximum) return [];

        const found = [];
        const seenDice = new Set();
        const seenMoves = new Set();

        for (let index = 0; index < dice.length; index++) {
            const die = dice[index];
            if (seenDice.has(die)) continue;
            seenDice.add(die);

            const moves = generateMoves(board, player, die);
            for (let m = 0; m < moves.length; m++) {
                const move = moves[m];
                const next = applyMoveToBoard(board, player, move);
                const rest = dice.slice(0, index).concat(dice.slice(index + 1));
                if (1 + maxMoves(next, player, rest) !== maximum) continue;
                const key = move.from + '|' + move.to + '|' + move.die;
                if (seenMoves.has(key)) continue;
                seenMoves.add(key);
                found.push(move);
            }
        }

        if (maximum === 1) {
            const diceWithMoves = new Set(found.map(function (move) { return move.die; }));
            if (diceWithMoves.size > 1) {
                const highest = Math.max.apply(null, Array.from(diceWithMoves));
                return found.filter(function (move) { return move.die === highest; });
            }
        }

        return found;
    }

    /* ------------------------------------------------------------------
       Quick game: deal a balanced mid-game position by replaying random legal
       turns through the same move generator the game uses, so every deal is a
       legal, plausible board (stacks, blots, the odd checker already off).
       ------------------------------------------------------------------ */
    function rollSet() {
        const first = randomDie();
        const second = randomDie();
        return first === second ? [first, first, first, first] : [first, second];
    }

    function dealRandomBoard(turns) {
        let board = {
            points: setupPoints(),
            bar: { human: 0, ai: 0 },
            off: { human: 0, ai: 0 }
        };
        let player = HUMAN;

        for (let turn = 0; turn < turns; turn++) {
            let remaining = rollSet();
            let guard = 0;
            while (remaining.length && guard < 8) {
                const moves = getLegalMoves(board, player, remaining);
                if (!moves.length) break;
                const move = moves[Math.floor(Math.random() * moves.length)];
                board = applyMoveToBoard(board, player, move);
                const dieIndex = remaining.indexOf(move.die);
                if (dieIndex >= 0) remaining.splice(dieIndex, 1);
                if (board.off[player] >= 15) return null;
                guard += 1;
            }
            player = other(player);
        }
        return board;
    }

    function dealQuickGame() {
        for (let attempt = 0; attempt < 60; attempt++) {
            const turns = 12 + Math.floor(Math.random() * 13);
            const board = dealRandomBoard(turns);
            if (!board) continue;
            /* A deal is only worth finishing when neither side sits on the bar,
               the game is not decided, both sides are still far from bearing
               off and the pip counts are close. */
            if (board.bar.human > 0 || board.bar.ai > 0) continue;
            if (board.off.human + board.off.ai > 8) continue;
            const humanPips = pipCount(board, HUMAN);
            const aiPips = pipCount(board, AI);
            if (humanPips < 40 || aiPips < 40) continue;
            if (Math.abs(humanPips - aiPips) > 25) continue;
            return { board: board, turns: turns, humanPips: humanPips, aiPips: aiPips };
        }
        return null;
    }

    function pipLeadText(humanPips, aiPips) {
        const diff = Math.abs(humanPips - aiPips);
        if (diff <= 4) return 'the pips are level';
        if (state.mode === 'ai') {
            return humanPips < aiPips
                ? 'you are ' + diff + ' pips ahead'
                : 'you are ' + diff + ' pips behind';
        }
        return (humanPips < aiPips ? 'P1 leads' : 'P2 leads') + ' by ' + diff + ' pips';
    }

    /* ------------------------------------------------------------------
       AI heuristic
       ------------------------------------------------------------------ */
    function evaluateBoard(board, player) {
        const opponent = other(player);
        let ownMade = 0;
        let ownBlots = 0;
        let homeMade = 0;
        let prime = 0;
        let run = 0;

        for (let index = 1; index <= 24; index++) {
            const point = board.points[index];
            if (point.owner === player && point.count >= 2) {
                ownMade += 1;
                if (isHome(player, index)) homeMade += 1;
                run += 1;
                prime += run;
            } else {
                run = 0;
                if (point.owner === player && point.count === 1) ownBlots += 1;
            }
        }

        const ownPips = pipCount(board, player);
        const opponentPips = pipCount(board, opponent);
        let score = 0;
        score += (board.off[player] - board.off[opponent]) * 55;
        score += (board.bar[opponent] - board.bar[player]) * 95;
        score += (opponentPips - ownPips) * 1.0;
        score += ownMade * 22;
        score += homeMade * 10;
        score += prime * 14;
        score -= ownBlots * 30;
        score -= board.bar[player] * 180;

        if (board.off[player] >= 15) score += 5000;
        if (board.off[opponent] >= 15) score -= 5000;
        return score;
    }

    function findBestSequence(board, player, dice) {
        const memo = new Map();

        function search(current, remaining) {
            if (!remaining.length || current.off[player] >= 15) {
                return { seq: [], score: evaluateBoard(current, player) };
            }
            const key = boardKey(current) + '|' + player + '|' + remaining.slice().sort().join(',');
            if (memo.has(key)) return memo.get(key);

            const moves = getLegalMoves(current, player, remaining);
            if (!moves.length) {
                const result = { seq: [], score: evaluateBoard(current, player) };
                memo.set(key, result);
                return result;
            }

            let best = null;
            const seen = new Set();
            for (let index = 0; index < moves.length; index++) {
                const move = moves[index];
                const moveKey = move.from + '|' + move.to + '|' + move.die;
                if (seen.has(moveKey)) continue;
                seen.add(moveKey);

                const next = applyMoveToBoard(current, player, move);
                const rest = remaining.slice();
                const dieIndex = rest.indexOf(move.die);
                if (dieIndex >= 0) rest.splice(dieIndex, 1);

                const child = search(next, rest);
                const candidate = {
                    seq: [move].concat(child.seq),
                    score: child.score + Math.random() * 0.01
                };
                if (!best || candidate.score > best.score) best = candidate;
            }

            memo.set(key, best);
            return best;
        }

        const result = search(board, dice);
        return result ? result.seq : [];
    }

    /* ------------------------------------------------------------------
       Highscore API (same endpoint as the other Easter eggs)
       ------------------------------------------------------------------ */
    function apiBase() {
        if (window.location.port === '8000') return 'http://localhost:8090';
        if (window.location.port === '8080') return 'http://localhost:8080';
        return '';
    }

    function activeUserId() {
        const saved = readStorage('userId');
        return saved && saved.trim() !== '' ? saved.trim() : DEMO_USER_ID;
    }

    function authToken() {
        let raw;
        try {
            raw = window.localStorage.getItem(SESSION_KEY);
        } catch (e) {
            return null;
        }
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
        if (session.userId.toLowerCase() !== activeUserId().toLowerCase()) return null;
        return session.token;
    }

    function highscoreRequest(method, body) {
        const headers = { Accept: 'application/json' };
        const token = authToken();
        if (token) headers.Authorization = 'Bearer ' + token;
        if (body) headers['Content-Type'] = 'application/json';

        const url = apiBase() + API_PATH + '/games/' + GAME +
            '/highscore?userId=' + encodeURIComponent(activeUserId());
        return fetch(url, {
            method: method,
            headers: headers,
            body: body ? JSON.stringify(body) : undefined,
            cache: 'no-store',
            credentials: 'omit'
        }).then(function (response) {
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
        });
    }

    function formatBest(score) {
        if (!score || score <= 0) return PENDING;
        const type = Math.floor(score / 1000);
        const margin = score % 1000;
        const labels = ['WIN', 'GAMMON', 'BACKGAMMON'];
        if (type < 1 || type > 3) return String(score);
        return labels[type - 1] + (margin > 0 ? ' · ' + margin : '');
    }

    /* ------------------------------------------------------------------
       DOM and state
       ------------------------------------------------------------------ */
    const app = $('bg-app');
    const board = $('bg-board');
    const boardWrap = $('bg-board-wrap');
    const turnDot = $('bg-turn-dot');
    const turnLabel = $('bg-turn-label');
    const statusEl = $('bg-status');
    const pipHumanEl = $('bg-pip-human');
    const pipAiEl = $('bg-pip-ai');
    const pipHumanLabelEl = $('bg-pip-label-human');
    const pipAiLabelEl = $('bg-pip-label-ai');
    const diceEl = $('bg-dice');
    const boardDiceEl = $('bg-board-dice');
    const flyLayer = $('bg-fly-layer');
    const remainingEl = $('bg-remaining');
    const bestEl = $('bg-best');
    const communityEl = $('bg-community');
    const communityHeroEl = $('bg-community-hero');
    const rollBtn = $('bg-roll');
    const undoBtn = $('bg-undo');
    const endBtn = $('bg-end');
    const newBtn = $('bg-new');
    const quickBtn = $('bg-quick');
    const modeAiBtn = $('bg-mode-ai');
    const modeLocalBtn = $('bg-mode-local');
    const muteBtn = $('bg-mute');
    const rotateBtn = $('bg-rotate');
    const fullscreenBtn = $('bg-fullscreen');
    const soundOn = muteBtn.querySelector('.bg-sound-on');
    const soundOff = muteBtn.querySelector('.bg-sound-off');
    const barAiEl = $('bg-bar-ai');
    const barHumanEl = $('bg-bar-human');
    const trayAiEl = $('bg-tray-ai');
    const trayHumanEl = $('bg-tray-human');
    const overlay = $('bg-overlay');
    const overlayKicker = $('bg-overlay-kicker');
    const overlayTitle = $('bg-overlay-title');
    const overlayText = $('bg-overlay-text');
    const overlayAction = $('bg-overlay-action');
    const announcer = $('bg-announcer');

    const motionQuery = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const state = {
        mode: 'ai',
        challenge: false,
        points: setupPoints(),
        bar: { human: 0, ai: 0 },
        off: { human: 0, ai: 0 },
        turn: HUMAN,
        phase: 'roll',
        dice: [],
        remaining: [],
        legalMoves: [],
        selected: null,
        history: [],
        status: 'Roll the dice to begin.',
        winner: null,
        result: null,
        newBest: false,
        high: readHighScore(),
        submittedHigh: 0,
        community: { score: null, nickname: null },
        muted: readStorage(STORAGE_MUTED) === '1',
        reducedMotion: motionQuery ? motionQuery.matches : false,
        audio: { ctx: null, master: null },
        aiToken: 0,
        aiTimer: null,
        autoTimer: null
    };

    const pointEls = {};
    const pointStacks = {};
    const barStacks = {};
    const barCounts = {};
    const trayCounts = {};
    let overlayActionFn = null;

    /* ------------------------------------------------------------------
       Sound
       ------------------------------------------------------------------ */
    function ensureAudio() {
        if (state.muted) return null;
        if (!state.audio.ctx) {
            const Ctor = window.AudioContext || window.webkitAudioContext;
            if (!Ctor) return null;
            try {
                const ctx = new Ctor();
                const master = ctx.createGain();
                master.gain.value = MASTER_VOLUME;
                master.connect(ctx.destination);
                state.audio.ctx = ctx;
                state.audio.master = master;
            } catch (e) {
                return null;
            }
        }
        if (state.audio.ctx.state === 'suspended') {
            state.audio.ctx.resume().catch(function () {});
        }
        return state.audio.ctx;
    }

    function tone(freq, options) {
        if (state.muted) return;
        const ctx = ensureAudio();
        if (!ctx || !state.audio.master) return;
        const opts = options || {};
        const duration = opts.dur == null ? 0.08 : opts.dur;
        const end = opts.end == null ? freq : opts.end;
        const type = opts.type || 'square';
        const volume = opts.vol == null ? 0.32 : opts.vol;
        const delay = opts.delay || 0;
        const start = ctx.currentTime + delay;

        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(Math.max(20, freq), start);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), start + duration);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain);
        gain.connect(state.audio.master);
        osc.start(start);
        osc.stop(start + duration + 0.03);
    }

    function noiseBurst(duration, volume, delay) {
        if (state.muted) return;
        const ctx = ensureAudio();
        if (!ctx || !state.audio.master) return;
        const start = ctx.currentTime + (delay || 0);
        const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let index = 0; index < data.length; index++) {
            data[index] = (Math.random() * 2 - 1) * (1 - index / data.length);
        }
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        source.buffer = buffer;
        gain.gain.value = volume;
        source.connect(gain);
        gain.connect(state.audio.master);
        source.start(start);
    }

    const sfx = {
        roll: function () {
            noiseBurst(0.10, 0.14, 0);
            noiseBurst(0.08, 0.10, 0.07);
            noiseBurst(0.07, 0.08, 0.14);
        },
        select: function () {
            tone(620, { end: 760, dur: 0.045, type: 'triangle', vol: 0.25 });
        },
        move: function () {
            tone(230, { end: 170, dur: 0.055, vol: 0.36 });
        },
        hit: function () {
            tone(150, { end: 65, dur: 0.20, type: 'sawtooth', vol: 0.4 });
            noiseBurst(0.08, 0.13, 0);
        },
        bearOff: function () {
            [660, 880].forEach(function (freq, index) {
                tone(freq, { dur: 0.12, type: 'triangle', vol: 0.3, delay: index * 0.07 });
            });
        },
        win: function () {
            [523, 659, 784, 1047].forEach(function (freq, index) {
                tone(freq, { dur: 0.16, type: 'square', vol: 0.3, delay: index * 0.09 });
            });
        }
    };

    function updateMuteButton() {
        muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
        const label = state.muted ? 'Unmute sound' : 'Mute sound';
        muteBtn.setAttribute('aria-label', label);
        muteBtn.title = label;
        soundOn.classList.toggle('hidden', state.muted);
        soundOff.classList.toggle('hidden', !state.muted);
    }

    function applyMute() {
        if (state.audio.master && state.audio.ctx) {
            state.audio.master.gain.setTargetAtTime(
                state.muted ? 0 : MASTER_VOLUME,
                state.audio.ctx.currentTime,
                0.01
            );
        }
    }

    muteBtn.addEventListener('click', function () {
        state.muted = !state.muted;
        writeStorage(STORAGE_MUTED, state.muted ? '1' : '0');
        if (!state.muted) {
            ensureAudio();
            applyMute();
            sfx.select();
        } else {
            applyMute();
        }
        updateMuteButton();
        announce(state.muted ? 'Sound muted.' : 'Sound on.');
    });

    document.addEventListener('pointerdown', function () {
        if (!state.muted) ensureAudio();
    }, { passive: true, once: true });

    /* ------------------------------------------------------------------
       Board construction and rendering
       ------------------------------------------------------------------ */
    const POINT_LAYOUT = [];
    [13, 14, 15, 16, 17, 18].forEach(function (point, index) {
        POINT_LAYOUT.push({ point: point, row: 1, col: index + 1 });
    });
    [19, 20, 21, 22, 23, 24].forEach(function (point, index) {
        POINT_LAYOUT.push({ point: point, row: 1, col: index + 8 });
    });
    [12, 11, 10, 9, 8, 7].forEach(function (point, index) {
        POINT_LAYOUT.push({ point: point, row: 2, col: index + 1 });
    });
    [6, 5, 4, 3, 2, 1].forEach(function (point, index) {
        POINT_LAYOUT.push({ point: point, row: 2, col: index + 8 });
    });

    function buildBoard() {
        POINT_LAYOUT.forEach(function (layout) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'bg-point ' +
                (layout.row === 1 ? 'bg-point--top' : 'bg-point--bottom') +
                ((layout.col % 2 === 0) ? ' bg-point--alt' : '');
            button.style.gridColumn = String(layout.col);
            button.style.gridRow = String(layout.row);
            button.dataset.point = String(layout.point);

            const number = document.createElement('span');
            number.className = 'bg-point-number';
            number.textContent = String(layout.point);

            const stack = document.createElement('span');
            stack.className = 'bg-stack';

            button.append(number, stack);
            button.addEventListener('click', function () {
                handlePointClick(layout.point);
            });
            board.appendChild(button);
            pointEls[layout.point] = button;
            pointStacks[layout.point] = stack;
        });

        [barAiEl, barHumanEl].forEach(function (barEl) {
            const owner = barEl === barAiEl ? AI : HUMAN;
            const stack = document.createElement('span');
            stack.className = 'bg-stack';
            const count = document.createElement('span');
            count.className = 'bg-bar-count';
            barEl.append(stack, count);
            barStacks[owner] = stack;
            barCounts[owner] = count;
            barEl.addEventListener('click', function () {
                handleBarClick(owner);
            });
        });

        [[trayAiEl, AI], [trayHumanEl, HUMAN]].forEach(function (entry) {
            const tray = entry[0];
            const owner = entry[1];
            const label = document.createElement('span');
            label.className = 'bg-tray-label';
            label.textContent = 'OFF';
            const count = document.createElement('span');
            count.className = 'bg-tray-count';
            tray.append(label, count);
            trayCounts[owner] = count;
            tray.addEventListener('click', function () {
                handleTrayClick(owner);
            });
        });
    }

    function playerName(player, short) {
        if (state.mode === 'local') {
            return player === HUMAN
                ? (short ? 'P1' : 'Player 1')
                : (short ? 'P2' : 'Player 2');
        }
        return player === HUMAN ? 'You' : 'AI';
    }

    function turnName() {
        return playerName(state.turn, false);
    }

    function turnHeading() {
        if (state.mode === 'ai') {
            return state.turn === HUMAN ? 'Your turn' : 'AI turn';
        }
        return playerName(state.turn, false) + ' turn';
    }

    function winnerHeadline(player) {
        if (state.mode === 'ai') {
            return player === HUMAN ? 'You win' : 'AI wins';
        }
        return playerName(player, false) + ' wins';
    }

    function possessiveName(player) {
        if (state.mode === 'ai') {
            return player === HUMAN ? 'Your' : 'AI';
        }
        return playerName(player, false);
    }

    function canAct() {
        if (state.phase === 'ai' || state.phase === 'gameover') return false;
        if (state.mode === 'ai' && state.turn !== HUMAN) return false;
        return true;
    }

    function currentLegalMoves() {
        if (state.phase !== 'move' && state.phase !== 'done' && state.phase !== 'nolegal') {
            return [];
        }
        return getLegalMoves(cloneBoardFromState(), state.turn, state.remaining);
    }

    function selectedMoves() {
        if (!state.selected || state.phase !== 'move') return [];
        return state.legalMoves.filter(function (move) {
            return state.selected.type === 'bar'
                ? move.from === 'bar'
                : move.from === state.selected.point;
        });
    }

    function renderStatus() {
        const humanPips = pipCount(cloneBoardFromState(), HUMAN);
        const aiPips = pipCount(cloneBoardFromState(), AI);
        pipHumanEl.textContent = String(humanPips);
        pipAiEl.textContent = String(aiPips);
        pipHumanLabelEl.textContent = state.mode === 'ai' ? 'YOU' : 'P1';
        pipAiLabelEl.textContent = state.mode === 'ai' ? 'AI' : 'P2';
        turnLabel.textContent = turnHeading();
        turnDot.classList.toggle('is-ai', state.turn === AI);
        statusEl.textContent = state.status;
        statusEl.title = state.status;
    }

    function makeDie(value, small, empty) {
        const die = document.createElement('span');
        die.className = 'bg-die' + (small ? ' bg-die--small' : '') + (empty ? ' is-empty' : '');
        if (empty) {
            die.setAttribute('aria-hidden', 'true');
            return die;
        }
        die.setAttribute('role', 'img');
        die.setAttribute('aria-label', 'Die ' + value);
        for (let index = 0; index < 9; index++) {
            const pip = document.createElement('span');
            if (DIE_PIPS[value].indexOf(index) !== -1) pip.className = 'is-pip';
            die.appendChild(pip);
        }
        return die;
    }

    function renderDice() {
        diceEl.replaceChildren();
        if (!state.dice.length) {
            diceEl.append(makeDie(0, false, true), makeDie(0, false, true));
            diceEl.setAttribute('aria-label', 'No dice rolled');
        } else {
            state.dice.forEach(function (value) {
                diceEl.appendChild(makeDie(value, false, false));
            });
            diceEl.setAttribute('aria-label', 'Rolled ' + state.dice.join(' and '));
        }

        remainingEl.replaceChildren();
        state.remaining.slice().sort().forEach(function (value) {
            const chip = document.createElement('span');
            chip.className = 'bg-die-chip';
            chip.textContent = String(value);
            remainingEl.appendChild(chip);
        });

        if (state.dice.length === 2 && state.dice[0] === state.dice[1] && state.remaining.length === 4) {
            const doubles = document.createElement('span');
            doubles.className = 'bg-doubles';
            doubles.textContent = 'DOUBLES ×4';
            remainingEl.appendChild(doubles);
        }
    }

    function renderRecords() {
        bestEl.textContent = formatBest(state.high);
        bestEl.title = state.high > 0 ? 'Personal best: ' + formatBest(state.high) : 'No personal best yet';
        communityEl.textContent = state.community.score === null
            ? PENDING
            : formatBest(state.community.score);
        communityEl.title = state.community.nickname
            ? 'Community best by ' + state.community.nickname
            : 'Community best';
        const hero = state.community.score !== null ? (state.community.nickname || 'anonymous') : '';
        communityHeroEl.textContent = hero || PENDING;
        communityHeroEl.title = hero || '';
        communityHeroEl.classList.toggle('is-pending', !hero);
    }

    function renderBoard() {
        const selected = state.selected;
        const moves = selectedMoves();
        const targets = new Set();
        let canOff = false;
        moves.forEach(function (move) {
            if (move.to === 'off') canOff = true;
            else targets.add(move.to);
        });

        for (let point = 1; point <= 24; point++) {
            const button = pointEls[point];
            const stack = pointStacks[point];
            const occupancy = state.points[point];
            stack.replaceChildren();

            for (let count = 0; count < occupancy.count; count++) {
                const checker = document.createElement('span');
                checker.className = 'bg-checker' + (occupancy.owner === AI ? ' bg-checker--ai' : '');
                stack.appendChild(checker);
            }
            /* Tall piles compress so they stay inside the point. */
            stack.classList.toggle('is-tight', occupancy.count >= 6 && occupancy.count < 9);
            stack.classList.toggle('is-tightest', occupancy.count >= 9);

            const isSelected = selected &&
                selected.type === 'point' && selected.point === point;
            button.classList.toggle('is-selected', Boolean(isSelected));
            button.classList.toggle('is-target', targets.has(point));
            button.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

            let label = 'Point ' + point + ', ';
            if (occupancy.count === 0) {
                label += 'empty';
            } else {
                label += occupancy.count + ' checkers, ' + playerName(occupancy.owner, false);
            }
            if (targets.has(point)) label += ', legal destination';
            if (isSelected) label += ', selected';
            button.setAttribute('aria-label', label);
            button.title = label;
        }

        [HUMAN, AI].forEach(function (player) {
            const barEl = player === HUMAN ? barHumanEl : barAiEl;
            const stack = barStacks[player];
            const countEl = barCounts[player];
            stack.replaceChildren();
            for (let index = 0; index < state.bar[player]; index++) {
                const checker = document.createElement('span');
                checker.className = 'bg-checker' + (player === AI ? ' bg-checker--ai' : '');
                stack.appendChild(checker);
            }
            countEl.textContent = state.bar[player] > 0 ? String(state.bar[player]) : '';
            countEl.classList.toggle('is-visible', state.bar[player] > 0);
            const isSelected = selected &&
                selected.type === 'bar' && player === state.turn;
            barEl.classList.toggle('is-selected', Boolean(isSelected));
            barEl.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
            let label = possessiveName(player) + ' bar, ' + state.bar[player] + ' checkers';
            if (isSelected) label += ', selected';
            barEl.setAttribute('aria-label', label);
        });

        const trayEls = { human: trayHumanEl, ai: trayAiEl };
        [HUMAN, AI].forEach(function (player) {
            const tray = trayEls[player];
            trayCounts[player].textContent = String(state.off[player]);
            const isTarget = canOff && state.turn === player;
            tray.classList.toggle('is-target', isTarget);
            const label = possessiveName(player) + ' bear-off tray, ' +
                state.off[player] + ' checkers' + (isTarget ? ', legal destination' : '');
            tray.setAttribute('aria-label', label);
        });
    }

    function renderControls() {
        const act = canAct();
        rollBtn.disabled = !(act && state.phase === 'roll');
        undoBtn.disabled = !(act && state.history.length > 0 &&
            (state.phase === 'move' || state.phase === 'done' || state.phase === 'nolegal'));
        endBtn.disabled = !(act && (state.phase === 'done' || state.phase === 'nolegal'));
        modeAiBtn.classList.toggle('is-active', state.mode === 'ai');
        modeLocalBtn.classList.toggle('is-active', state.mode === 'local');
        modeAiBtn.setAttribute('aria-pressed', state.mode === 'ai' ? 'true' : 'false');
        modeLocalBtn.setAttribute('aria-pressed', state.mode === 'local' ? 'true' : 'false');

        /* The dice on the board double as the roll control while rolling is
           allowed; in every other phase taps fall through to the points. */
        const canRoll = !rollBtn.disabled;
        boardDiceEl.classList.toggle('is-rollable', canRoll);
        boardDiceEl.setAttribute('aria-disabled', canRoll ? 'false' : 'true');
        boardDiceEl.tabIndex = canRoll ? 0 : -1;
    }

    /* ------------------------------------------------------------------
       Checker flight animation
       A ghost checker is placed in the board's fly layer at the source and
       animated to the destination; the real destination checker stays hidden
       until the ghost lands. Coordinates are summed from offsetLeft/offsetTop
       so they are also correct when the app is rotated (landscape mode).
       ------------------------------------------------------------------ */
    let pendingFlight = null;
    const activeFlights = [];

    function localCentre(el) {
        let x = 0;
        let y = 0;
        let node = el;
        while (node && node !== board) {
            x += node.offsetLeft;
            y += node.offsetTop;
            node = node.offsetParent;
        }
        return {
            x: x + (el.offsetWidth || 0) / 2,
            y: y + (el.offsetHeight || 0) / 2
        };
    }

    function topChecker(stack) {
        return stack && stack.lastElementChild ? stack.lastElementChild : null;
    }

    function captureFlight(move, player) {
        pendingFlight = null;
        if (state.reducedMotion || !flyLayer || !flyLayer.animate) return;
        const sourceStack = move.from === 'bar' ? barStacks[player] : pointStacks[move.from];
        const sourceEl = topChecker(sourceStack);
        if (!sourceEl) return;
        const flight = {
            from: localCentre(sourceEl),
            size: sourceEl.offsetWidth,
            player: player,
            to: move.to,
            hit: null
        };
        if (move.to !== 'off') {
            const target = state.points[move.to];
            if (target.count === 1 && target.owner && target.owner !== player) {
                const hitEl = topChecker(pointStacks[move.to]);
                if (hitEl) flight.hit = { from: localCentre(hitEl), player: target.owner };
            }
        }
        pendingFlight = flight;
    }

    function flyGhost(owner, from, to, size, revealEl, options) {
        const opts = options || {};
        const ghost = document.createElement('span');
        ghost.className = 'bg-checker bg-fly' + (owner === AI ? ' bg-checker--ai' : '');
        ghost.style.width = size + 'px';
        ghost.style.height = size + 'px';
        ghost.style.left = (from.x - size / 2) + 'px';
        ghost.style.top = (from.y - size / 2) + 'px';
        flyLayer.appendChild(ghost);

        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const endScale = opts.endScale || 1;
        const frames = [
            { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
            { transform: 'translate(' + (dx * 0.5) + 'px, ' + (dy * 0.5 - 6) + 'px) scale(1.12)', opacity: 1, offset: 0.5 },
            { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(' + endScale + ')', opacity: opts.fade ? 0.15 : 1 }
        ];
        const anim = ghost.animate(frames, {
            duration: opts.duration || 260,
            easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)',
            fill: 'forwards'
        });

        const entry = { ghost: ghost, anim: anim, revealEl: revealEl || null };
        activeFlights.push(entry);

        const cleanup = function (restore) {
            const index = activeFlights.indexOf(entry);
            if (index >= 0) activeFlights.splice(index, 1);
            if (restore && entry.revealEl) entry.revealEl.style.visibility = '';
            if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
        };
        anim.onfinish = function () { cleanup(true); };
        anim.oncancel = function () { cleanup(false); };
    }

    function clearActiveFlights() {
        activeFlights.slice().forEach(function (entry) {
            if (entry.revealEl) entry.revealEl.style.visibility = '';
            if (entry.anim && entry.anim.cancel) {
                try { entry.anim.cancel(); } catch (e) { /* ignore */ }
            }
            if (entry.ghost.parentNode) entry.ghost.parentNode.removeChild(entry.ghost);
        });
        activeFlights.length = 0;
    }

    function playFlight() {
        const flight = pendingFlight;
        pendingFlight = null;
        if (!flight || !flyLayer) return;

        let dest = null;
        let destEl = null;
        if (flight.to === 'off') {
            const tray = flight.player === HUMAN ? trayHumanEl : trayAiEl;
            dest = localCentre(tray);
        } else {
            destEl = topChecker(pointStacks[flight.to]);
            if (destEl) dest = localCentre(destEl);
        }
        if (!dest) return;

        const size = destEl ? destEl.offsetWidth : Math.max(flight.size, 14);
        if (destEl) destEl.style.visibility = 'hidden';
        flyGhost(flight.player, flight.from, dest, size, destEl, {
            fade: flight.to === 'off',
            endScale: flight.to === 'off' ? 0.55 : 1
        });

        if (flight.hit) {
            const barEl = topChecker(barStacks[flight.hit.player]);
            if (barEl) {
                const barDest = localCentre(barEl);
                const barSize = barEl.offsetWidth;
                barEl.style.visibility = 'hidden';
                flyGhost(flight.hit.player, flight.hit.from, barDest, barSize, barEl, {});
            }
        }
    }

    function render() {
        clearActiveFlights();
        state.legalMoves = currentLegalMoves();
        if (state.selected) {
            const moves = selectedMoves();
            if (!moves.length) state.selected = null;
        }
        renderStatus();
        renderDice();
        renderRecords();
        renderBoard();
        renderControls();
        playFlight();
    }

    function announce(text) {
        announcer.textContent = '';
        window.setTimeout(function () {
            announcer.textContent = text;
        }, 30);
    }

    /* ------------------------------------------------------------------
       Board sizing
       ------------------------------------------------------------------ */
    let resizeScheduled = false;
    let resizeObserver = null;

    function setupBoardSize() {
        const width = boardWrap.clientWidth;
        const height = boardWrap.clientHeight;
        if (!width || !height) return;

        /* Portrait gets a nearly square board (like classic mobile boards),
           the wide landscape composition keeps 1.55. Keyed off the wrapper so
           the rotated landscape mode picks the wide shape as well. */
        const aspect = width < height ? 1.05 : 1.55;
        const boardWidth = Math.max(1, Math.min(780, width, height * aspect));
        const boardHeight = boardWidth / aspect;
        board.style.width = Math.floor(boardWidth) + 'px';
        board.style.height = Math.floor(boardHeight) + 'px';
        board.style.setProperty('--bg-checker-size',
            Math.max(10, Math.min(44, boardWidth / 16)) + 'px');
    }

    function scheduleBoardSize() {
        if (resizeScheduled) return;
        resizeScheduled = true;
        window.requestAnimationFrame(function () {
            resizeScheduled = false;
            setupBoardSize();
        });
    }

    /* ------------------------------------------------------------------
       History and turn mechanics
       ------------------------------------------------------------------ */
    function clearTimers() {
        state.aiToken += 1;
        window.clearTimeout(state.aiTimer);
        window.clearTimeout(state.autoTimer);
        state.aiTimer = null;
        state.autoTimer = null;
    }

    function pushHistory() {
        state.history.push({
            points: state.points.map(function (point) {
                return { owner: point.owner, count: point.count };
            }),
            bar: { human: state.bar.human, ai: state.bar.ai },
            off: { human: state.off.human, ai: state.off.ai },
            remaining: state.remaining.slice(),
            phase: state.phase
        });
        if (state.history.length > 8) state.history.shift();
    }

    function applyMove(move, record) {
        if (record) pushHistory();
        const player = state.turn;

        if (move.from === 'bar') {
            state.bar[player] = Math.max(0, state.bar[player] - 1);
        } else {
            const source = state.points[move.from];
            source.count = Math.max(0, source.count - 1);
            if (source.count === 0) source.owner = null;
        }

        if (move.to === 'off') {
            state.off[player] += 1;
        } else {
            const target = state.points[move.to];
            if (target.count === 1 && target.owner !== player) {
                state.bar[target.owner] += 1;
                target.count = 0;
                target.owner = null;
            }
            if (target.count === 0) target.owner = player;
            target.count += 1;
        }

        const dieIndex = state.remaining.indexOf(move.die);
        if (dieIndex >= 0) state.remaining.splice(dieIndex, 1);
        state.selected = null;

        if (state.off[player] >= 15) {
            endGame(player);
            return true;
        }
        return false;
    }

    function scheduleAutoEnd(delay) {
        window.clearTimeout(state.autoTimer);
        state.autoTimer = window.setTimeout(function () {
            if (state.phase === 'gameover') return;
            endTurn();
        }, delay || 900);
    }

    function evaluateTurnState(message) {
        state.legalMoves = currentLegalMoves();

        if (state.remaining.length === 0) {
            state.phase = 'done';
            state.status = (message ? message + ' ' : '') + 'Turn complete — End Turn.';
            render();
            return;
        }

        if (state.legalMoves.length === 0) {
            state.phase = 'nolegal';
            state.status = (message ? message + ' ' : '') + 'No legal moves — turn passes.';
            render();
            scheduleAutoEnd(900);
            return;
        }

        state.phase = 'move';
        state.status = (message ? message + ' ' : '') + 'Tap a checker, then a highlighted point.';
        render();
    }

    function endTurn() {
        clearTimers();
        state.selected = null;
        state.history = [];
        state.dice = [];
        state.remaining = [];
        state.legalMoves = [];
        state.turn = other(state.turn);
        state.phase = 'roll';
        state.status = turnHeading() + ' — roll the dice.';
        render();
        if (state.mode === 'ai' && state.turn === AI) {
            startAiTurn();
        }
    }

    function rollDice() {
        if (state.phase !== 'roll') return;
        if (!canAct() && !(state.mode === 'ai' && state.turn === AI)) return;
        state.dice = [randomDie(), randomDie()];
        state.remaining = state.dice[0] === state.dice[1]
            ? [state.dice[0], state.dice[0], state.dice[0], state.dice[0]]
            : [state.dice[0], state.dice[1]];
        state.legalMoves = getLegalMoves(cloneBoardFromState(), state.turn, state.remaining);
        state.selected = null;
        state.history = [];
        state.phase = 'move';
        sfx.roll();

        if (state.legalMoves.length === 0) {
            state.phase = 'nolegal';
            state.status = turnName() + ' rolled ' + state.dice[0] + ' and ' +
                state.dice[1] + '. No legal moves — turn passes.';
            render();
            scheduleAutoEnd(900);
            return;
        }

        if (state.mode === 'ai' && state.turn === AI) {
            state.status = 'AI rolled ' + state.dice[0] + ' and ' + state.dice[1] +
                (state.remaining.length === 4 ? ' (doubles)' : '') + '.';
            render();
            runAiTurn();
            return;
        }

        state.status = turnName() + ' rolled ' + state.dice[0] + ' and ' + state.dice[1] +
            (state.remaining.length === 4 ? ' (doubles)' : '') +
            '. Tap a checker, then a highlighted point.';
        render();
    }

    function undoMove() {
        if (!canAct() || !state.history.length) return;
        const snapshot = state.history.pop();
        state.points = snapshot.points;
        state.bar = snapshot.bar;
        state.off = snapshot.off;
        state.remaining = snapshot.remaining;
        state.phase = 'move';
        state.selected = null;
        window.clearTimeout(state.autoTimer);
        state.autoTimer = null;
        state.legalMoves = currentLegalMoves();
        state.status = 'Move undone.';
        render();
    }

    function newGame(mode) {
        clearTimers();
        state.mode = mode || state.mode;
        state.challenge = false;
        state.points = setupPoints();
        state.bar = { human: 0, ai: 0 };
        state.off = { human: 0, ai: 0 };
        state.turn = HUMAN;
        state.phase = 'roll';
        state.dice = [];
        state.remaining = [];
        state.legalMoves = [];
        state.selected = null;
        state.history = [];
        state.winner = null;
        state.result = null;
        state.newBest = false;
        state.status = (state.mode === 'ai' ? 'Your turn' : 'Player 1 turn') + ' — roll the dice.';
        hideOverlay();
        render();
    }

    function newQuickGame(mode) {
        const deal = dealQuickGame();
        if (!deal) {
            /* Never leave the player without a game: fall back to the setup. */
            newGame(mode);
            return;
        }
        clearTimers();
        state.mode = mode || state.mode;
        state.challenge = true;
        state.points = deal.board.points;
        state.bar = deal.board.bar;
        state.off = deal.board.off;
        state.turn = HUMAN;
        state.phase = 'roll';
        state.dice = [];
        state.remaining = [];
        state.legalMoves = [];
        state.selected = null;
        state.history = [];
        state.winner = null;
        state.result = null;
        state.newBest = false;
        const lead = pipLeadText(deal.humanPips, deal.aiPips);
        state.status = 'Quick game — ' + deal.turns + ' turns in, ' + lead + '. Roll the dice.';
        hideOverlay();
        render();
        announce('Quick game dealt. ' + deal.turns + ' turns in, ' + lead + '. ' +
            turnHeading() + '.');
    }

    function setMode(mode) {
        if (state.mode === mode) {
            newGame(mode);
            return;
        }
        state.mode = mode;
        newGame(mode);
    }

    /* ------------------------------------------------------------------
       Human interaction
       ------------------------------------------------------------------ */
    function moveForTarget(point) {
        const moves = selectedMoves().filter(function (move) {
            return move.to === point;
        });
        return moves.length ? moves[0] : null;
    }

    function handlePointClick(point) {
        if (!canAct()) return;
        if (state.phase !== 'move') return;

        if (state.selected) {
            const targetMove = moveForTarget(point);
            if (targetMove) {
                applyHumanMove(targetMove);
                return;
            }
        }

        const occupancy = state.points[point];
        if (occupancy.owner === state.turn && occupancy.count > 0) {
            const moves = state.legalMoves.filter(function (move) {
                return move.from === point;
            });
            if (moves.length) {
                state.selected = { type: 'point', point: point };
                sfx.select();
                state.status = 'Tap a highlighted destination.';
                render();
                return;
            }
            state.selected = null;
            state.status = state.bar[state.turn] > 0
                ? 'You must enter your checker from the bar first.'
                : 'No legal move from that checker.';
            render();
            return;
        }

        state.selected = null;
        render();
    }

    function handleBarClick(owner) {
        if (!canAct() || owner !== state.turn || state.bar[owner] <= 0) return;
        if (state.phase !== 'move') return;
        const moves = state.legalMoves.filter(function (move) {
            return move.from === 'bar';
        });
        if (!moves.length) {
            state.status = 'No legal entry from the bar.';
            render();
            return;
        }
        state.selected = { type: 'bar' };
        sfx.select();
        state.status = 'Choose an entry point.';
        render();
    }

    function handleTrayClick(owner) {
        if (!canAct() || owner !== state.turn || state.phase !== 'move') return;
        if (!state.selected) {
            state.status = 'Select a checker first.';
            render();
            return;
        }
        const offMoves = selectedMoves().filter(function (move) {
            return move.to === 'off';
        });
        if (!offMoves.length) {
            state.status = 'That checker cannot bear off yet.';
            render();
            return;
        }
        offMoves.sort(function (a, b) { return a.die - b.die; });
        applyHumanMove(offMoves[0]);
    }

    function describeMove(move) {
        const from = move.from === 'bar' ? 'BAR' : String(move.from);
        const to = move.to === 'off' ? 'OFF' : String(move.to);
        return from + ' → ' + to;
    }

    function applyHumanMove(move) {
        const description = describeMove(move);
        const hit = move.to !== 'off' &&
            state.points[move.to].count === 1 &&
            state.points[move.to].owner !== state.turn;
        const off = move.to === 'off';
        const player = state.turn;
        captureFlight(move, player);
        const won = applyMove(move, true);

        if (won) {
            return;
        }

        if (hit) {
            sfx.hit();
            announce(playerName(player, false) + ' hit a checker.');
            evaluateTurnState(description + ' — hit!');
        } else if (off) {
            sfx.bearOff();
            evaluateTurnState(description + ' — bear off.');
        } else {
            sfx.move();
            evaluateTurnState(description + '.');
        }
    }

    /* ------------------------------------------------------------------
       AI turn
       ------------------------------------------------------------------ */
    function scheduleAi(fn, delay) {
        window.clearTimeout(state.aiTimer);
        const token = state.aiToken;
        state.aiTimer = window.setTimeout(function () {
            if (token !== state.aiToken) return;
            fn();
        }, delay);
    }

    function startAiTurn() {
        if (state.mode !== 'ai' || state.turn !== AI || state.phase === 'gameover') return;
        state.phase = 'roll';
        state.status = 'AI is thinking…';
        render();
        scheduleAi(function () {
            rollDice();
        }, 650);
    }

    function runAiTurn() {
        if (state.mode !== 'ai' || state.turn !== AI || state.phase === 'gameover') return;
        state.phase = 'ai';
        state.status = 'AI is thinking…';
        const sequence = findBestSequence(cloneBoardFromState(), AI, state.remaining);
        if (!sequence.length) {
            state.status = 'AI has no legal moves — turn passes.';
            render();
            scheduleAi(function () { endTurn(); }, 850);
            return;
        }
        render();
        scheduleAi(function () {
            executeAiSequence(sequence, 0);
        }, 420);
    }

    function executeAiSequence(sequence, index) {
        if (state.mode !== 'ai' || state.turn !== AI || state.phase === 'gameover') return;
        const token = state.aiToken;

        if (index >= sequence.length) {
            state.status = 'AI turn complete.';
            render();
            scheduleAi(function () { endTurn(); }, 550);
            return;
        }

        const move = sequence[index];
        const description = describeMove(move);
        const hit = move.to !== 'off' &&
            state.points[move.to].count === 1 &&
            state.points[move.to].owner !== AI;
        const off = move.to === 'off';
        captureFlight(move, state.turn);
        const won = applyMove(move, false);
        if (won) return;

        if (hit) {
            sfx.hit();
            state.status = 'AI ' + description + ' — hit!';
        } else if (off) {
            sfx.bearOff();
            state.status = 'AI ' + description + ' — bear off.';
        } else {
            sfx.move();
            state.status = 'AI ' + description + '.';
        }
        render();

        scheduleAi(function () {
            if (token !== state.aiToken) return;
            executeAiSequence(sequence, index + 1);
        }, 420);
    }

    /* ------------------------------------------------------------------
       Result and highscore
       ------------------------------------------------------------------ */
    function hasCheckerInHome(board, player, owner) {
        const home = HOME[player];
        for (let index = home.start; index <= home.end; index++) {
            if (board.points[index].owner === owner && board.points[index].count > 0) {
                return true;
            }
        }
        return false;
    }

    function detectResult(winner) {
        const board = cloneBoardFromState();
        const loser = other(winner);
        const loserOff = board.off[loser];
        const loserMargin = pipCount(board, loser);
        let type = 1;
        let label = 'Win';

        if (loserOff === 0) {
            const backgammon = board.bar[loser] > 0 ||
                hasCheckerInHome(board, winner, loser);
            if (backgammon) {
                type = 3;
                label = 'Backgammon';
            } else {
                type = 2;
                label = 'Gammon';
            }
        }

        return { type: type, label: label, margin: loserMargin };
    }

    function applyHighscore(payload, initial) {
        if (!payload) return;
        const personal = payload.personal;
        const best = payload.community;

        if (personal && typeof personal.score === 'number') {
            if (initial && state.high === 0) {
                state.high = personal.score;
                writeStorage(STORAGE_HIGH, String(state.high));
            } else if (personal.score > state.high) {
                state.high = personal.score;
                writeStorage(STORAGE_HIGH, String(state.high));
            }
        }
        if (best && typeof best.score === 'number' && best.score > 0) {
            state.community.score = best.score;
            state.community.nickname = (typeof best.nickname === 'string' && best.nickname !== '')
                ? best.nickname
                : 'anonymous';
        } else {
            state.community.score = null;
            state.community.nickname = null;
        }
        renderRecords();
    }

    function loadHighscore() {
        renderRecords();
        highscoreRequest('GET').then(function (payload) {
            applyHighscore(payload, true);
        }).catch(function () {
            /* Offline: keep the local best and show dashes. */
        });
    }

    function submitHighscore(score) {
        if (!(score > 0) || score <= state.submittedHigh) return;
        state.submittedHigh = score;
        highscoreRequest('POST', { score: score }).then(function (payload) {
            applyHighscore(payload, false);
        }).catch(function () {
            state.submittedHigh = 0;
        });
    }

    function endGame(winner) {
        clearTimers();
        state.phase = 'gameover';
        state.winner = winner;
        state.result = detectResult(winner);
        state.legalMoves = [];
        state.selected = null;

        const result = state.result;
        const winnerName = winnerHeadline(winner);
        const score = result.type * 1000 + result.margin;
        /* Quick games start mid-way, so a win says nothing about skill and a
           gammon would dwarf every full game: practice only, never scored. */
        const scored = state.mode === 'ai' && winner === HUMAN && !state.challenge;
        let newBest = false;

        if (scored) {
            const previous = state.high;
            if (score > state.high) {
                state.high = score;
                newBest = true;
                writeStorage(STORAGE_HIGH, String(state.high));
            }
            state.newBest = newBest;
            if (score > previous) submitHighscore(score);
        }

        render();
        sfx.win();

        let text = winnerName + ' — ' + result.label + '.';
        if (state.challenge) {
            text += ' Practice game — not counted.';
            if (result.margin > 0) text += ' ' + result.margin + ' pips left for the loser.';
        } else if (state.mode === 'ai' && winner === HUMAN) {
            text += ' Score: ' + formatBest(score) + '.';
            if (newBest) text += ' New personal best!';
            text += ' Community: ' + formatBest(state.community.score) +
                (state.community.nickname ? ' (' + state.community.nickname + ')' : '') + '.';
        } else if (result.margin > 0) {
            text += ' ' + result.margin + ' pips left for the loser.';
        }

        const kicker = state.mode === 'ai'
            ? (winner === HUMAN ? 'YOU WIN' : 'AI WINS')
            : 'GAME OVER';
        showOverlay(kicker, winnerName, text, 'PLAY AGAIN', function () {
            if (state.challenge) {
                newQuickGame(state.mode);
            } else {
                newGame(state.mode);
            }
        });
        announce(winnerName + '. ' + result.label + '.');
    }

    /* ------------------------------------------------------------------
       Overlay
       ------------------------------------------------------------------ */
    function showOverlay(kicker, title, text, actionLabel, action) {
        overlayKicker.textContent = kicker;
        overlayTitle.textContent = title;
        overlayText.textContent = text;
        overlayAction.textContent = actionLabel;
        overlayActionFn = action || null;
        overlay.hidden = false;
        overlayAction.focus({ preventScroll: true });
    }

    function hideOverlay() {
        if (overlay.contains(document.activeElement)) {
            document.activeElement.blur();
        }
        overlay.hidden = true;
        overlayActionFn = null;
    }

    overlayAction.addEventListener('click', function () {
        const action = overlayActionFn;
        if (action) action();
    });

    overlay.addEventListener('click', function (event) {
        if (event.target === overlay) hideOverlay();
    });

    /* ------------------------------------------------------------------
       Controls / fullscreen / sizing / init
       ------------------------------------------------------------------ */
    rollBtn.addEventListener('click', rollDice);
    boardDiceEl.addEventListener('click', function () {
        if (!rollBtn.disabled) rollDice();
    });
    boardDiceEl.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
        if (rollBtn.disabled) return;
        event.preventDefault();
        rollDice();
    });
    undoBtn.addEventListener('click', undoMove);
    endBtn.addEventListener('click', endTurn);
    newBtn.addEventListener('click', function () {
        newGame(state.mode);
    });
    quickBtn.addEventListener('click', function () {
        newQuickGame(state.mode);
    });
    modeAiBtn.addEventListener('click', function () {
        setMode('ai');
    });
    modeLocalBtn.addEventListener('click', function () {
        setMode('local');
    });

    /* ------------------------------------------------------------------
       Landscape board (rotate)
       The installed PWA is portrait-locked by manifest.json, so a real
       orientation change is not available on every client (iOS has no
       screen.orientation.lock at all). Instead the whole game screen is
       rotated into the portrait viewport with a CSS transform and laid out
       as a landscape composition. The mode is never persisted: it lives in
       this document only, so leaving Backgammon always restores portrait.
       ------------------------------------------------------------------ */
    const landscapeQuery = window.matchMedia
        ? window.matchMedia('(orientation: landscape)')
        : null;
    let landscapeMode = false;

    /* `100dvh` can report the large viewport while the browser UI is still
       visible (Chrome Android / iOS Safari), which pushed the footer out of
       sight. Measure the visual viewport instead and let the CSS use it. */
    function syncViewportHeight() {
        const viewport = window.visualViewport;
        const height = Math.round(viewport ? viewport.height : window.innerHeight);
        if (!height) return;
        document.documentElement.style.setProperty('--bg-vh', height + 'px');
    }

    function updateRotateButton() {
        const label = landscapeMode ? 'Rotate to portrait' : 'Rotate to landscape';
        rotateBtn.setAttribute('aria-pressed', landscapeMode ? 'true' : 'false');
        rotateBtn.setAttribute('aria-label', label);
        rotateBtn.title = label;
    }

    function syncRotateClass() {
        /* Only rotate when the viewport itself is portrait; a genuinely
           landscape viewport (browser tab, desktop, unlocked device) already
           provides the wide canvas and would be rotated twice. */
        const rotated = landscapeMode && !(landscapeQuery && landscapeQuery.matches);
        app.classList.toggle('is-rotated', rotated);
    }

    function setLandscapeMode(on) {
        landscapeMode = !!on;
        app.classList.toggle('is-landscape', landscapeMode);
        syncRotateClass();
        updateRotateButton();
        announce(landscapeMode ? 'Landscape board.' : 'Portrait board.');
        /* Measure synchronously: the class change above re-lays out the board
           wrapper, and reading clientWidth forces that layout. The scheduled
           pass then covers the transform settling on the next frame. */
        setupBoardSize();
        scheduleBoardSize();
    }

    function resyncLandscape() {
        if (!landscapeMode) return;
        syncRotateClass();
        setupBoardSize();
        scheduleBoardSize();
    }

    function initRotate() {
        if (!rotateBtn) return;
        rotateBtn.addEventListener('click', function () {
            setLandscapeMode(!landscapeMode);
        });
        updateRotateButton();

        const onChange = function () {
            resyncLandscape();
        };
        if (landscapeQuery && landscapeQuery.addEventListener) {
            landscapeQuery.addEventListener('change', onChange);
        } else if (landscapeQuery && landscapeQuery.addListener) {
            landscapeQuery.addListener(onChange);
        }
        /* No persistence on purpose: the mode lives in this document only, so
           leaving Backgammon always brings the app back in portrait. */
    }

    function initFullscreen() {
        if (!app.requestFullscreen || !document.fullscreenEnabled) {
            fullscreenBtn.hidden = true;
            return;
        }
        fullscreenBtn.addEventListener('click', function () {
            if (document.fullscreenElement) {
                document.exitFullscreen().catch(function () {});
            } else {
                app.requestFullscreen().catch(function () {});
            }
        });
        document.addEventListener('fullscreenchange', function () {
            const active = document.fullscreenElement === app;
            const label = active ? 'Exit fullscreen' : 'Enter fullscreen';
            fullscreenBtn.setAttribute('aria-label', label);
            fullscreenBtn.title = label;
            scheduleBoardSize();
        });
    }

    function initBackNavigation() {
        const backLink = document.querySelector('.bg-back');
        if (!backLink) return;
        backLink.addEventListener('click', function (event) {
            if (event.button !== 0 ||
                event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                return;
            }
            try {
                if (window.history.length <= 1) return;
                const referrer = document.referrer;
                if (!referrer || new URL(referrer).origin !== window.location.origin) return;
            } catch (e) {
                return;
            }
            event.preventDefault();
            window.history.back();
        });
    }

    window.addEventListener('resize', function () {
        syncViewportHeight();
        resyncLandscape();
        scheduleBoardSize();
    });
    window.addEventListener('orientationchange', function () {
        window.setTimeout(function () {
            syncViewportHeight();
            resyncLandscape();
            scheduleBoardSize();
        }, 150);
    });
    if (window.visualViewport) {
        /* The browser UI collapsing/expanding changes the visual viewport
           without a window resize on some browsers. */
        window.visualViewport.addEventListener('resize', function () {
            syncViewportHeight();
            scheduleBoardSize();
        });
    }

    function init() {
        buildBoard();
        syncViewportHeight();
        updateMuteButton();
        initRotate();
        initFullscreen();
        initBackNavigation();

        if (window.ResizeObserver) {
            resizeObserver = new ResizeObserver(scheduleBoardSize);
            resizeObserver.observe(boardWrap);
        }

        if (motionQuery && motionQuery.addEventListener) {
            motionQuery.addEventListener('change', function (event) {
                state.reducedMotion = event.matches;
            });
        }

        newGame('ai');
        setupBoardSize();
        loadHighscore();
        window.requestAnimationFrame(setupBoardSize);
    }

    init();
})();
