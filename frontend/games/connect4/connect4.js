/* ==========================================================================
   locate.me – Connect 4 easter egg
   Standalone, dependency-free Connect 4 game. It imports nothing from the
   app and exposes nothing globally. Account identity is read best-effort from
   the same local storage keys as the game highscore endpoint, while the game
   stays fully playable offline and in 2-player local mode.
   ========================================================================== */
(function () {
    'use strict';

    /* ------------------------------------------------------------------
       Constants and tiny helpers
       ------------------------------------------------------------------ */
    const ROWS = 6;
    const COLS = 7;
    const EMPTY = 0;
    const P1 = 1;
    const P2 = 2;
    const AI = P2;
    const COLUMN_ORDER = [3, 2, 4, 1, 5, 0, 6];
    const STORAGE_MUTED = 'locate-me.connect4.muted';
    const STORAGE_HIGH = 'locate-me.connect4.highscore';
    const GAME = 'connect4';
    const DEMO_USER_ID = 'user123';
    const SESSION_KEY = 'locate-me.auth';
    const API_PATH = '/api';
    const MASTER_VOLUME = 0.2;
    const PENDING = '\u2014';
    const AI_DELAY = 340;
    const MIN_HUMAN_MOVES = 4;
    const MAX_HUMAN_MOVES = 21;
    const WIN_SCORE = 100000;

    const DIFFICULTY = {
        easy: { rank: 1, label: 'EASY', depth: 1, timeMs: 80 },
        medium: { rank: 2, label: 'MEDIUM', depth: 2, timeMs: 120 },
        hard: { rank: 3, label: 'HARD', depth: 7, timeMs: 380 }
    };
    const MEDIUM_BLOCK_CHANCE = 0.8;
    const MEDIUM_FALLBACK_CHANCE = 0.3;

    function $(id) {
        return document.getElementById(id);
    }

    function other(player) {
        return player === P1 ? P2 : P1;
    }

    function idx(col, row) {
        return col * ROWS + row;
    }

    function now() {
        return window.performance && typeof window.performance.now === 'function'
            ? window.performance.now()
            : Date.now();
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

    function createBoard() {
        return new Array(COLS * ROWS).fill(EMPTY);
    }

    function emptyHeights() {
        return new Array(COLS).fill(0);
    }

    function fullHeightsFromBoard(board) {
        const heights = emptyHeights();
        for (let col = 0; col < COLS; col++) {
            let count = 0;
            for (let row = 0; row < ROWS; row++) {
                if (board[idx(col, row)] !== EMPTY) count++;
            }
            heights[col] = count;
        }
        return heights;
    }

    /* ------------------------------------------------------------------
       Rules
       ------------------------------------------------------------------ */
    function applyMove(board, heights, col, player) {
        const row = heights[col];
        board[idx(col, row)] = player;
        heights[col] = row + 1;
        return row;
    }

    function undoMove(board, heights, col) {
        const row = heights[col] - 1;
        board[idx(col, row)] = EMPTY;
        heights[col] = row;
    }

    function orderedMoves(heights) {
        const moves = [];
        for (let i = 0; i < COLUMN_ORDER.length; i++) {
            const col = COLUMN_ORDER[i];
            if (heights[col] < ROWS) moves.push(col);
        }
        return moves;
    }

    function hasFour(board, col, row, player) {
        const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
        for (let d = 0; d < dirs.length; d++) {
            const dc = dirs[d][0];
            const dr = dirs[d][1];
            let count = 1;
            for (let sign = -1; sign <= 1; sign += 2) {
                let c = col + dc * sign;
                let r = row + dr * sign;
                while (c >= 0 && c < COLS && r >= 0 && r < ROWS &&
                    board[idx(c, r)] === player) {
                    count++;
                    c += dc * sign;
                    r += dr * sign;
                }
            }
            if (count >= 4) return true;
        }
        return false;
    }

    function winningLine(board, col, row, player) {
        const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
        for (let d = 0; d < dirs.length; d++) {
            const dc = dirs[d][0];
            const dr = dirs[d][1];
            const negative = [];
            let c = col - dc;
            let r = row - dr;
            while (c >= 0 && c < COLS && r >= 0 && r < ROWS &&
                board[idx(c, r)] === player) {
                negative.push({ c: c, r: r });
                c -= dc;
                r -= dr;
            }
            const positive = [];
            c = col + dc;
            r = row + dr;
            while (c >= 0 && c < COLS && r >= 0 && r < ROWS &&
                board[idx(c, r)] === player) {
                positive.push({ c: c, r: r });
                c += dc;
                r += dr;
            }
            negative.reverse();
            const line = negative.concat([{ c: col, r: row }], positive);
            if (line.length >= 4) {
                const lastIndex = negative.length;
                const start = Math.max(0, Math.min(lastIndex - 3, line.length - 4));
                return line.slice(start, start + 4);
            }
        }
        return null;
    }

    function immediateWins(board, heights, player) {
        const wins = [];
        for (let i = 0; i < COLUMN_ORDER.length; i++) {
            const col = COLUMN_ORDER[i];
            if (heights[col] >= ROWS) continue;
            const row = applyMove(board, heights, col, player);
            if (hasFour(board, col, row, player)) wins.push(col);
            undoMove(board, heights, col);
        }
        return wins;
    }

    /* ------------------------------------------------------------------
       AI: minimax with alpha-beta pruning and a window heuristic
       ------------------------------------------------------------------ */
    const WINDOWS = [];
    (function buildWindows() {
        // Horizontal
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c <= COLS - 4; c++) {
                WINDOWS.push([idx(c, r), idx(c + 1, r), idx(c + 2, r), idx(c + 3, r)]);
            }
        }
        // Vertical
        for (let c = 0; c < COLS; c++) {
            for (let r = 0; r <= ROWS - 4; r++) {
                WINDOWS.push([idx(c, r), idx(c, r + 1), idx(c, r + 2), idx(c, r + 3)]);
            }
        }
        // Diagonal up-right
        for (let c = 0; c <= COLS - 4; c++) {
            for (let r = 0; r <= ROWS - 4; r++) {
                WINDOWS.push([
                    idx(c, r), idx(c + 1, r + 1), idx(c + 2, r + 2), idx(c + 3, r + 3)
                ]);
            }
        }
        // Diagonal down-right
        for (let c = 0; c <= COLS - 4; c++) {
            for (let r = 3; r < ROWS; r++) {
                WINDOWS.push([
                    idx(c, r), idx(c + 1, r - 1), idx(c + 2, r - 2), idx(c + 3, r - 3)
                ]);
            }
        }
    })();

    function evaluateBoard(board) {
        let score = 0;
        for (let w = 0; w < WINDOWS.length; w++) {
            const windowCells = WINDOWS[w];
            let ai = 0;
            let human = 0;
            for (let i = 0; i < 4; i++) {
                const value = board[windowCells[i]];
                if (value === AI) ai++;
                else if (value === P1) human++;
            }
            if (ai > 0 && human > 0) continue;
            if (ai === 3) score += 60;
            else if (ai === 2) score += 8;
            else if (ai === 1) score += 1;
            else if (human === 3) score -= 85;
            else if (human === 2) score -= 11;
            else if (human === 1) score -= 1;
        }
        for (let r = 0; r < ROWS; r++) {
            const center = board[idx(3, r)];
            if (center === AI) score += 6;
            else if (center === P1) score -= 6;
        }
        return score;
    }

    function minimax(board, heights, depth, alpha, beta, maximizing, ply, ctx) {
        ctx.nodes++;
        if ((ctx.nodes & 255) === 0 && now() > ctx.deadline) {
            ctx.aborted = true;
            return 0;
        }
        if (depth <= 0) return evaluateBoard(board);

        const moves = orderedMoves(heights);
        if (moves.length === 0) return 0;

        if (maximizing) {
            let best = -Infinity;
            for (let i = 0; i < moves.length; i++) {
                const col = moves[i];
                const row = applyMove(board, heights, col, AI);
                let score;
                if (hasFour(board, col, row, AI)) {
                    score = WIN_SCORE - (ply + 1);
                } else {
                    score = minimax(board, heights, depth - 1, alpha, beta, false, ply + 1, ctx);
                }
                undoMove(board, heights, col);
                if (ctx.aborted) return 0;
                if (score > best) best = score;
                if (best > alpha) alpha = best;
                if (alpha >= beta) break;
            }
            return best;
        }

        let best = Infinity;
        for (let i = 0; i < moves.length; i++) {
            const col = moves[i];
            const row = applyMove(board, heights, col, P1);
            let score;
            if (hasFour(board, col, row, P1)) {
                score = -WIN_SCORE + (ply + 1);
            } else {
                score = minimax(board, heights, depth - 1, alpha, beta, true, ply + 1, ctx);
            }
            undoMove(board, heights, col);
            if (ctx.aborted) return 0;
            if (score < best) best = score;
            if (best < beta) beta = best;
            if (alpha >= beta) break;
        }
        return best;
    }

    function searchRoot(board, heights, depth, ctx) {
        const moves = orderedMoves(heights);
        let bestCol = moves.length > 0 ? moves[0] : -1;
        let bestScore = -Infinity;
        let alpha = -Infinity;
        let completed = true;

        for (let i = 0; i < moves.length; i++) {
            if (now() > ctx.deadline) {
                ctx.aborted = true;
                completed = false;
                break;
            }
            const col = moves[i];
            const row = applyMove(board, heights, col, AI);
            let score;
            if (hasFour(board, col, row, AI)) {
                score = WIN_SCORE - 1;
            } else if (depth <= 1) {
                score = evaluateBoard(board);
            } else {
                score = minimax(board, heights, depth - 1, alpha, Infinity, false, 1, ctx);
            }
            undoMove(board, heights, col);
            if (ctx.aborted) {
                completed = false;
                break;
            }
            if (score > bestScore) {
                bestScore = score;
                bestCol = col;
            }
            if (score > alpha) alpha = score;
        }
        return { col: bestCol, score: bestScore, aborted: !completed };
    }

    function searchMove(board, heights, difficulty) {
        const config = DIFFICULTY[difficulty];
        const legal = orderedMoves(heights);
        if (legal.length === 0) return -1;
        let bestCol = legal[0];
        const ctx = {
            deadline: now() + config.timeMs,
            nodes: 0,
            aborted: false
        };
        const workBoard = board.slice();
        const workHeights = heights.slice();

        for (let depth = 1; depth <= config.depth; depth++) {
            const result = searchRoot(workBoard, workHeights, depth, ctx);
            if (result.aborted || ctx.aborted || result.col < 0) break;
            bestCol = result.col;
            if (result.score >= WIN_SCORE - 100) break;
        }
        return bestCol;
    }

    function randomOf(list) {
        return list[Math.floor(Math.random() * list.length)];
    }

    function chooseMediumMove(board, heights, legal) {
        const wins = immediateWins(board, heights, AI);
        if (wins.length > 0) return randomOf(wins);

        const blocks = immediateWins(board, heights, P1);
        if (blocks.length > 0) {
            if (Math.random() < MEDIUM_BLOCK_CHANCE) return randomOf(blocks);
            const alternatives = legal.filter(function (col) {
                return blocks.indexOf(col) < 0;
            });
            return randomOf(alternatives.length > 0 ? alternatives : legal);
        }

        if (Math.random() < MEDIUM_FALLBACK_CHANCE) return randomOf(legal);
        return searchMove(board, heights, 'medium');
    }

    function chooseAiMove() {
        const board = state.board.slice();
        const heights = state.heights.slice();
        const legal = orderedMoves(heights);
        if (legal.length === 0) return -1;

        if (state.difficulty === 'easy') {
            const wins = immediateWins(board, heights, AI);
            if (wins.length > 0 && Math.random() < 0.7) return randomOf(wins);
            const blocks = immediateWins(board, heights, P1);
            if (blocks.length > 0 && Math.random() < 0.55) return randomOf(blocks);
            return randomOf(legal);
        }
        if (state.difficulty === 'medium') {
            return chooseMediumMove(board, heights, legal);
        }
        return searchMove(board, heights, state.difficulty);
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

    function computeScore(difficulty, humanMoves) {
        const config = DIFFICULTY[difficulty];
        const bonus = Math.max(0, MAX_HUMAN_MOVES - humanMoves) * 10;
        return config.rank * 1000 + bonus;
    }

    function formatBest(score) {
        if (!score || score <= 0) return PENDING;
        const tier = Math.floor(score / 1000);
        const tempo = score - tier * 1000;
        const labels = ['EASY', 'MEDIUM', 'HARD'];
        if (tier < 1 || tier > 3 || tempo < 0 || tempo > 170 || tempo % 10 !== 0) {
            return String(score);
        }
        const moves = MAX_HUMAN_MOVES - tempo / 10;
        return labels[tier - 1] + ' \u00b7 ' + moves + ' MOVES';
    }

    /* ------------------------------------------------------------------
       DOM and state
       ------------------------------------------------------------------ */
    const app = $('c4-app');
    const boardEl = $('c4-board');
    const boardWrap = $('c4-board-wrap');
    const turnDot = $('c4-turn-dot');
    const turnLabel = $('c4-turn-label');
    const statusEl = $('c4-status');
    const bestEl = $('c4-best');
    const communityEl = $('c4-community');
    const communityHeroEl = $('c4-community-hero');
    const scoreP1Label = $('c4-score-p1-label');
    const scoreOppLabel = $('c4-score-opp-label');
    const scoreP1El = $('c4-score-p1');
    const scoreOppEl = $('c4-score-opp');
    const scoreDrawsEl = $('c4-score-draws');
    const modeAiBtn = $('c4-mode-ai');
    const modeLocalBtn = $('c4-mode-local');
    const difficultyEl = $('c4-difficulty');
    const difficultyBtns = Array.prototype.slice.call(
        difficultyEl.querySelectorAll('[data-difficulty]')
    );
    const newBtn = $('c4-new');
    const muteBtn = $('c4-mute');
    const fullscreenBtn = $('c4-fullscreen');
    const soundOn = muteBtn.querySelector('.c4-sound-on');
    const soundOff = muteBtn.querySelector('.c4-sound-off');
    const overlay = $('c4-overlay');
    const overlayKicker = $('c4-overlay-kicker');
    const overlayTitle = $('c4-overlay-title');
    const overlayText = $('c4-overlay-text');
    const overlayAction = $('c4-overlay-action');
    const announcer = $('c4-announcer');

    const motionQuery = window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    const state = {
        mode: 'ai',
        difficulty: 'medium',
        board: createBoard(),
        heights: emptyHeights(),
        moves: 0,
        turn: P1,
        phase: 'playing',
        winner: 0,
        winCells: [],
        high: readHighScore(),
        submittedHigh: 0,
        newBestThisSession: false,
        community: { score: null, nickname: null },
        session: {
            ai: { p1: 0, opp: 0, draws: 0 },
            local: { p1: 0, opp: 0, draws: 0 }
        },
        muted: readStorage(STORAGE_MUTED) === '1',
        reducedMotion: motionQuery ? motionQuery.matches : false,
        audio: { ctx: null, master: null },
        gameToken: 0,
        moveTimer: 0,
        finishTimer: 0,
        aiTimer: 0,
        clackTimer: 0,
        boardSize: 0
    };

    const columnEls = [];
    const slotEls = [];
    let overlayActionFn = null;
    let resizeObserver = null;

    function announce(message) {
        announcer.textContent = '';
        window.setTimeout(function () {
            announcer.textContent = message;
        }, 20);
    }

    function setStatus(message) {
        statusEl.textContent = message;
    }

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

    function noiseBurst(duration, volume, delay, cutoff) {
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
        if (cutoff) {
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = cutoff;
            source.connect(filter);
            filter.connect(gain);
        } else {
            source.connect(gain);
        }
        gain.gain.value = volume;
        gain.connect(state.audio.master);
        source.start(start);
    }

    const sfx = {
        click: function () {
            tone(620, { end: 760, dur: 0.045, type: 'triangle', vol: 0.25 });
        },
        invalid: function () {
            tone(170, { end: 125, dur: 0.09, type: 'square', vol: 0.24 });
        },
        whoosh: function (durationMs) {
            const seconds = Math.max(0.08, durationMs / 1000);
            tone(540, { end: 210, dur: Math.min(0.18, seconds * 0.62), type: 'sine', vol: 0.16 });
            noiseBurst(0.07, 0.045, seconds * 0.35, 1400);
        },
        clack: function () {
            tone(165, { end: 92, dur: 0.07, type: 'square', vol: 0.36 });
            noiseBurst(0.035, 0.12, 0, 2600);
        },
        win: function () {
            [523, 659, 784, 1047].forEach(function (freq, index) {
                tone(freq, { dur: 0.16, type: 'square', vol: 0.3, delay: index * 0.09 });
            });
        },
        lose: function () {
            [392, 311, 247, 196].forEach(function (freq, index) {
                tone(freq, { dur: 0.18, type: 'triangle', vol: 0.25, delay: index * 0.11 });
            });
        },
        draw: function () {
            tone(392, { dur: 0.14, type: 'triangle', vol: 0.25 });
            tone(392, { dur: 0.14, type: 'triangle', vol: 0.25, delay: 0.16 });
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

    function playDropSound(durationMs) {
        sfx.whoosh(durationMs);
        if (state.clackTimer) {
            window.clearTimeout(state.clackTimer);
            state.clackTimer = 0;
        }
        state.clackTimer = window.setTimeout(function () {
            state.clackTimer = 0;
            sfx.clack();
        }, Math.max(30, durationMs - 25));
    }

    muteBtn.addEventListener('click', function () {
        state.muted = !state.muted;
        writeStorage(STORAGE_MUTED, state.muted ? '1' : '0');
        if (!state.muted) {
            ensureAudio();
            applyMute();
            sfx.click();
        } else {
            applyMute();
        }
        updateMuteButton();
        announce(state.muted ? 'Sound muted.' : 'Sound on.');
    });

    function unlockAudio() {
        if (!state.muted) ensureAudio();
    }
    document.addEventListener('pointerdown', unlockAudio, { passive: true, once: true });
    document.addEventListener('keydown', unlockAudio, { once: true });

    /* ------------------------------------------------------------------
       Board construction, sizing and rendering
       ------------------------------------------------------------------ */
    function buildBoard() {
        boardEl.textContent = '';
        for (let col = 0; col < COLS; col++) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'c4-column';
            button.dataset.col = String(col);
            const slots = new Array(ROWS);
            for (let row = ROWS - 1; row >= 0; row--) {
                const slot = document.createElement('span');
                slot.className = 'c4-slot';
                slot.dataset.row = String(row);
                button.appendChild(slot);
                slots[row] = slot;
            }
            slotEls.push(slots);
            columnEls.push(button);
            boardEl.appendChild(button);
        }
    }

    function syncViewportHeight() {
        const viewport = window.visualViewport;
        const height = Math.round(viewport ? viewport.height : window.innerHeight);
        if (!height) return;
        document.documentElement.style.setProperty('--c4-vh', height + 'px');
    }

    function setupBoardSize() {
        const widthAvail = boardWrap.clientWidth;
        const heightAvail = boardWrap.clientHeight;
        if (!widthAvail || !heightAvail) return;
        const next = Math.max(
            120,
            Math.floor(Math.min(widthAvail, heightAvail * (COLS / ROWS), 560))
        );
        if (next === state.boardSize) return;
        state.boardSize = next;
        boardEl.style.width = next + 'px';
    }

    function canAct() {
        if (state.phase !== 'playing') return false;
        if (state.mode === 'ai' && state.turn !== P1) return false;
        return true;
    }

    function updateTurn() {
        const p2Turn = state.turn === P2;
        turnDot.classList.toggle('is-p2', p2Turn);
        if (state.phase === 'gameover') {
            turnLabel.textContent = 'Game over';
            return;
        }
        if (state.mode === 'ai') {
            turnLabel.textContent = p2Turn ? "AI's turn" : 'Your turn';
        } else {
            turnLabel.textContent = p2Turn ? "Player 2's turn" : "Player 1's turn";
        }
    }

    function updateControls() {
        const aiMode = state.mode === 'ai';
        modeAiBtn.classList.toggle('is-active', aiMode);
        modeAiBtn.setAttribute('aria-pressed', aiMode ? 'true' : 'false');
        modeLocalBtn.classList.toggle('is-active', !aiMode);
        modeLocalBtn.setAttribute('aria-pressed', !aiMode ? 'true' : 'false');
        difficultyEl.hidden = !aiMode;
        difficultyBtns.forEach(function (button) {
            const active = button.dataset.difficulty === state.difficulty;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    }

    function updateRecords() {
        bestEl.textContent = formatBest(state.high);
        bestEl.title = state.high > 0 ? formatBest(state.high) : '';
        const hasCommunity = state.community.score !== null && state.community.score > 0;
        communityEl.textContent = hasCommunity ? formatBest(state.community.score) : PENDING;
        communityEl.title = hasCommunity && state.community.nickname
            ? 'Community best by ' + state.community.nickname
            : 'Community best';
        const hero = hasCommunity ? state.community.nickname : '';
        communityHeroEl.textContent = hero || PENDING;
        communityHeroEl.title = hero || '';
        communityHeroEl.classList.toggle('is-pending', !hero);
    }

    function updateScoreboard() {
        const bucket = state.session[state.mode];
        if (state.mode === 'ai') {
            scoreP1Label.textContent = 'YOU';
            scoreOppLabel.textContent = 'AI';
        } else {
            scoreP1Label.textContent = 'P1';
            scoreOppLabel.textContent = 'P2';
        }
        scoreP1El.textContent = String(bucket.p1);
        scoreOppEl.textContent = String(bucket.opp);
        scoreDrawsEl.textContent = String(bucket.draws);
    }

    function syncBoardState() {
        const locked = !canAct();
        boardEl.classList.toggle('is-locked', locked);
        const discName = state.turn === P1 ? 'red' : 'yellow';

        for (let col = 0; col < COLS; col++) {
            const column = columnEls[col];
            const height = state.heights[col];
            const full = height >= ROWS;
            column.classList.toggle('is-full', full);
            column.disabled = locked;
            column.setAttribute(
                'aria-label',
                full
                    ? 'Column ' + (col + 1) + ' is full'
                    : 'Drop ' + discName + ' disc in column ' + (col + 1)
            );
        }
    }

    function render() {
        updateTurn();
        updateControls();
        updateRecords();
        updateScoreboard();
        syncBoardState();
    }

    function clearBoardDom() {
        for (let col = 0; col < COLS; col++) {
            for (let row = 0; row < ROWS; row++) {
                slotEls[col][row].textContent = '';
            }
        }
    }

    function createDisc(player) {
        const disc = document.createElement('span');
        disc.className = 'c4-disc ' + (player === P1 ? 'is-red' : 'is-yellow');
        return disc;
    }

    function dropDuration(row) {
        const distance = ROWS - row;
        return 190 + distance * 28;
    }

    function placeDisc(col, row, player, durationMs, animate) {
        const slot = slotEls[col][row];
        slot.textContent = '';
        const disc = createDisc(player);
        if (animate) {
            const boardRect = boardEl.getBoundingClientRect();
            const slotRect = slot.getBoundingClientRect();
            const from = Math.min(0, Math.round(boardRect.top - slotRect.top - slotRect.height));
            disc.style.setProperty('--c4-drop-from', from + 'px');
            disc.style.setProperty('--c4-drop-ms', durationMs + 'ms');
            disc.classList.add('is-dropping');
            disc.addEventListener('animationend', function () {
                disc.classList.remove('is-dropping');
            }, { once: true });
        }
        slot.appendChild(disc);
    }

    function highlightWinning(cells) {
        if (!cells) return;
        cells.forEach(function (cell) {
            const disc = slotEls[cell.c][cell.r].querySelector('.c4-disc');
            if (disc) disc.classList.add('is-winning');
        });
    }

    /* ------------------------------------------------------------------
       Highscore state
       ------------------------------------------------------------------ */
    function applyHighscore(payload, initial) {
        if (!payload) return;
        const personal = payload.personal;
        const best = payload.community;

        if (personal && typeof personal.score === 'number') {
            // The first successful answer is authoritative for BEST, unless
            // this session already set a new best while the GET was in flight.
            if (initial && !state.newBestThisSession) {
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
        updateRecords();
    }

    function loadHighscore() {
        updateRecords();
        highscoreRequest('GET').then(function (payload) {
            applyHighscore(payload, true);
        }).catch(function () {
            /* Offline: keep the local best and show community dashes. */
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

    /* ------------------------------------------------------------------
       Turn flow
       ------------------------------------------------------------------ */
    function clearTimers() {
        if (state.moveTimer) {
            window.clearTimeout(state.moveTimer);
            state.moveTimer = 0;
        }
        if (state.finishTimer) {
            window.clearTimeout(state.finishTimer);
            state.finishTimer = 0;
        }
        if (state.aiTimer) {
            window.clearTimeout(state.aiTimer);
            state.aiTimer = 0;
        }
        if (state.clackTimer) {
            window.clearTimeout(state.clackTimer);
            state.clackTimer = 0;
        }
    }

    function scheduleAi() {
        if (state.aiTimer) {
            window.clearTimeout(state.aiTimer);
            state.aiTimer = 0;
        }
        state.phase = 'ai';
        const token = state.gameToken;
        setStatus('AI is thinking\u2026');
        render();
        state.aiTimer = window.setTimeout(function () {
            state.aiTimer = 0;
            if (token !== state.gameToken || state.phase !== 'ai') return;
            const col = chooseAiMove();
            if (col < 0) {
                endGame(0, null);
                return;
            }
            startDrop(col, AI, true);
        }, AI_DELAY);
    }

    function startDrop(col, player, byAi) {
        const token = state.gameToken;
        state.phase = 'dropping';
        const row = state.heights[col];
        state.board[idx(col, row)] = player;
        state.heights[col] = row + 1;
        state.moves++;

        const winning = winningLine(state.board, col, row, player);
        const draw = !winning && state.moves === COLS * ROWS;
        const animate = !state.reducedMotion;
        const duration = animate ? dropDuration(row) : 50;

        placeDisc(col, row, player, duration, animate);
        setStatus(byAi ? 'AI dropped in column ' + (col + 1) + '.' : 'Dropping\u2026');
        announce((byAi ? 'AI dropped' : 'Disc dropped') + ' in column ' + (col + 1) + '.');
        playDropSound(duration);
        render();

        state.moveTimer = window.setTimeout(function () {
            state.moveTimer = 0;
            if (token !== state.gameToken) return;
            if (winning) {
                highlightWinning(winning);
                state.finishTimer = window.setTimeout(function () {
                    state.finishTimer = 0;
                    if (token !== state.gameToken) return;
                    endGame(player, winning);
                }, state.reducedMotion ? 100 : 280);
                return;
            }
            if (draw) {
                endGame(0, null);
                return;
            }
            state.turn = other(player);
            if (state.mode === 'ai' && state.turn === AI) {
                scheduleAi();
                return;
            }
            state.phase = 'playing';
            setStatus(state.mode === 'ai' ? 'Your turn.' : "Player " + state.turn + "'s turn.");
            render();
        }, duration + 30);
    }

    function activateColumn(col) {
        if (!canAct()) return;
        if (col < 0 || col >= COLS) return;
        if (state.heights[col] >= ROWS) {
            setStatus('Column ' + (col + 1) + ' is full.');
            announce('Column ' + (col + 1) + ' is full.');
            sfx.invalid();
            return;
        }
        startDrop(col, state.turn, false);
    }

    function newGame() {
        clearTimers();
        state.gameToken++;
        state.board = createBoard();
        state.heights = emptyHeights();
        state.moves = 0;
        state.turn = P1;
        state.phase = 'playing';
        state.winner = 0;
        state.winCells = [];
        clearBoardDom();
        hideOverlay();
        setStatus(state.mode === 'ai' ? 'Your turn.' : "Player 1's turn.");
        render();
        setupBoardSize();
    }

    function setMode(mode) {
        if (mode !== 'ai' && mode !== 'local') return;
        if (state.mode === mode) return;
        state.mode = mode;
        sfx.click();
        newGame();
        announce(mode === 'ai' ? 'Playing against AI.' : 'Two player mode.');
    }

    function setDifficulty(difficulty) {
        if (!DIFFICULTY[difficulty] || state.difficulty === difficulty) return;
        state.difficulty = difficulty;
        sfx.click();
        render();
        announce('AI difficulty ' + DIFFICULTY[difficulty].label.toLowerCase() + '.');
    }

    function endGame(winner, winCells) {
        clearTimers();
        state.phase = 'gameover';
        state.winner = winner;
        state.winCells = winCells || [];
        if (winCells) highlightWinning(winCells);

        const bucket = state.session[state.mode];
        if (winner === P1) bucket.p1++;
        else if (winner === P2) bucket.opp++;
        else bucket.draws++;

        const aiMode = state.mode === 'ai';
        const scored = aiMode && winner === P1;
        const humanMoves = Math.ceil(state.moves / 2);
        const score = scored ? computeScore(state.difficulty, humanMoves) : 0;
        let newBest = false;

        if (scored) {
            if (score > state.high) {
                state.high = score;
                state.newBestThisSession = true;
                newBest = true;
                writeStorage(STORAGE_HIGH, String(state.high));
            }
            // Only submit a best achieved in this session. A local fallback
            // left by another identity is never uploaded on its own; a failed
            // submission is retried on the next scored game over.
            if (state.newBestThisSession && state.high > state.submittedHigh) {
                submitHighscore(state.high);
            }
        }

        let kicker;
        if (winner === EMPTY) kicker = 'DRAW';
        else if (aiMode) kicker = winner === P1 ? 'YOU WIN' : 'AI WINS';
        else kicker = winner === P1 ? 'PLAYER 1 WINS' : 'PLAYER 2 WINS';

        const winnerName = winner === EMPTY
            ? 'Draw'
            : aiMode
                ? (winner === P1 ? 'You' : 'AI')
                : (winner === P1 ? 'Player 1' : 'Player 2');
        const title = winner === EMPTY
            ? 'Draw'
            : (aiMode && winner === P1 ? 'You win' : winnerName + ' wins');

        let text;
        if (scored) {
            text = 'Won in ' + humanMoves + ' moves. Score: ' + formatBest(score) + '.';
            if (newBest) text += ' New personal best!';
            text += ' Community: ' + formatBest(state.community.score) +
                (state.community.nickname ? ' by ' + state.community.nickname : '') + '.';
        } else if (!aiMode) {
            text = 'Local practice game \u2014 not counted.';
        } else if (winner === EMPTY) {
            text = 'No score for a draw. Try again!';
        } else {
            text = 'No score for a loss. Try again!';
        }

        if (scored) setStatus('You win in ' + humanMoves + ' moves.');
        else if (winner === EMPTY) setStatus('Draw.');
        else if (aiMode) setStatus('AI wins.');
        else setStatus(winnerName + ' wins.');

        render();
        if (winner === EMPTY) sfx.draw();
        else if (aiMode && winner === AI) sfx.lose();
        else sfx.win();

        showOverlay(kicker, title, text, 'PLAY AGAIN', function () {
            sfx.click();
            newGame();
        });
        announce(kicker + '. ' + title + '.');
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
       Controls / fullscreen / navigation / init
       ------------------------------------------------------------------ */
    boardEl.addEventListener('click', function (event) {
        const column = event.target.closest ? event.target.closest('.c4-column') : null;
        if (!column) return;
        activateColumn(Number(column.dataset.col));
    });

    modeAiBtn.addEventListener('click', function () {
        setMode('ai');
    });
    modeLocalBtn.addEventListener('click', function () {
        setMode('local');
    });
    difficultyBtns.forEach(function (button) {
        button.addEventListener('click', function () {
            setDifficulty(button.dataset.difficulty);
        });
    });
    newBtn.addEventListener('click', function () {
        sfx.click();
        newGame();
    });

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
            syncViewportHeight();
            state.boardSize = 0;
            window.requestAnimationFrame(setupBoardSize);
        });
    }

    function initBackNavigation() {
        const backLink = document.querySelector('.c4-back');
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
        setupBoardSize();
    });
    window.addEventListener('orientationchange', function () {
        window.setTimeout(function () {
            syncViewportHeight();
            setupBoardSize();
        }, 150);
    });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', function () {
            syncViewportHeight();
            setupBoardSize();
        });
    }

    function init() {
        buildBoard();
        syncViewportHeight();
        updateMuteButton();
        initFullscreen();
        initBackNavigation();

        if (window.ResizeObserver) {
            resizeObserver = new ResizeObserver(function () {
                state.boardSize = 0;
                setupBoardSize();
            });
            resizeObserver.observe(boardWrap);
        }

        if (motionQuery && motionQuery.addEventListener) {
            motionQuery.addEventListener('change', function (event) {
                state.reducedMotion = event.matches;
            });
        }

        newGame();
        loadHighscore();
        window.requestAnimationFrame(setupBoardSize);
    }

    init();
})();
