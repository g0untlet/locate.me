/* ==========================================================================
   locate.me – Sudoku easter egg
   Standalone vanilla Sudoku game. It imports nothing from the app and keeps
   all state in this document; account identity is read best-effort from the
   same local storage keys as the shared high-score endpoint.
   ========================================================================== */
(function () {
    'use strict';

    const STORAGE_MUTED = 'locate-me.sudoku.muted';
    const STORAGE_HIGH = 'locate-me.sudoku.highscore';
    const STORAGE_BESTS = 'locate-me.sudoku.bests';
    const GAME = 'sudoku';
    const MAX_HINTS = 3;
    const MAX_PERFORMANCE = 999;
    const MASTER_VOLUME = 0.18;
    const PENDING = '\u2014';
    const FLASH_MS = 560;
    const SOLVED_OVERLAY_DELAY = 480;

    const DIFFICULTY = {
        easy: { rank: 1, label: 'EASY' },
        medium: { rank: 2, label: 'MEDIUM' },
        hard: { rank: 3, label: 'HARD' }
    };
    const RANK_LABEL = { 1: 'EASY', 2: 'MEDIUM', 3: 'HARD' };

    function $(id) {
        return document.getElementById(id);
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

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function formatTime(totalSeconds) {
        const seconds = Math.max(0, Math.floor(totalSeconds));
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;
        return h > 0 ? h + ':' + pad2(m) + ':' + pad2(s) : pad2(m) + ':' + pad2(s);
    }

    function performanceScore(seconds, mistakes, hints) {
        const raw = 1000 - Math.floor(Math.max(0, seconds) / 2) - mistakes * 30 - hints * 100;
        return Math.max(1, Math.min(MAX_PERFORMANCE, raw));
    }

    function encodedScore(difficulty, seconds, mistakes, hints) {
        const rank = DIFFICULTY[difficulty] ? DIFFICULTY[difficulty].rank : 1;
        return rank * 1000 + performanceScore(seconds, mistakes, hints);
    }

    function decodeScore(score) {
        const value = Math.floor(Number(score) || 0);
        if (value <= 0) return null;
        const rank = Math.floor(value / 1000);
        const points = value % 1000;
        return { label: RANK_LABEL[rank] || '', points: points };
    }

    function formatRecord(score) {
        const decoded = decodeScore(score);
        if (!decoded) return PENDING;
        return (decoded.label ? decoded.label + ' \u00b7 ' : '') + decoded.points;
    }

    function readBestMap() {
        let parsed;
        try {
            parsed = JSON.parse(readStorage(STORAGE_BESTS) || '{}');
        } catch (e) {
            return {};
        }
        const map = {};
        if (!parsed || typeof parsed !== 'object') return map;
        Object.keys(DIFFICULTY).forEach(function (key) {
            const entry = parsed[key];
            if (entry && Number.isFinite(Number(entry.score)) && Number(entry.score) > 0) {
                map[key] = {
                    score: Math.floor(Number(entry.score)),
                    seconds: Math.max(0, Math.floor(Number(entry.seconds) || 0)),
                    mistakes: Math.max(0, Math.floor(Number(entry.mistakes) || 0)),
                    hints: Math.max(0, Math.floor(Number(entry.hints) || 0)),
                    achievedAt: typeof entry.achievedAt === 'string' ? entry.achievedAt : null
                };
            }
        });
        return map;
    }

    function localHighFromMap(map, storedHigh) {
        let high = Number.isFinite(storedHigh) && storedHigh > 0 ? Math.floor(storedHigh) : 0;
        Object.keys(map).forEach(function (key) {
            if (map[key] && map[key].score > high) high = map[key].score;
        });
        return high;
    }

    /* ------------------------------------------------------------------
       DOM
       ------------------------------------------------------------------ */
    const app = $('sd-app');
    const boardWrap = $('sd-board-wrap');
    const boardEl = $('sd-board');
    const bestEl = $('sd-best');
    const communityEl = $('sd-community');
    const heroEl = $('sd-community-hero');
    const difficultyEl = $('sd-difficulty');
    const difficultyBtns = Array.prototype.slice.call(document.querySelectorAll('[data-difficulty]'));
    const newBtn = $('sd-new');
    const timeEl = $('sd-time');
    const mistakesEl = $('sd-mistakes');
    const hintsEl = $('sd-hints');
    const scoreEl = $('sd-score');
    const mistakesStat = $('sd-mistakes-stat');
    const hintsStat = $('sd-hints-stat');
    const localBestEl = $('sd-local-best');
    const sourceEl = $('sd-source');
    const keypadEl = $('sd-keypad');
    const keyBtns = Array.prototype.slice.call(document.querySelectorAll('[data-digit]'));
    const leftEls = {};
    Array.prototype.slice.call(document.querySelectorAll('[data-left]')).forEach(function (el) {
        leftEls[el.dataset.left] = el;
    });
    const notesBtn = $('sd-notes');
    const undoBtn = $('sd-undo');
    const eraseBtn = $('sd-erase');
    const hintBtn = $('sd-hint');
    const hintCountEl = $('sd-hint-count');
    const muteBtn = $('sd-mute');
    const fullscreenBtn = $('sd-fullscreen');
    const soundOn = muteBtn.querySelector('.sd-sound-on');
    const soundOff = muteBtn.querySelector('.sd-sound-off');
    const overlay = $('sd-overlay');
    const overlayAction = $('sd-overlay-action');
    const overlayView = $('sd-overlay-view');
    const overlayText = $('sd-overlay-text');
    const resultTimeEl = $('sd-result-time');
    const resultMistakesEl = $('sd-result-mistakes');
    const resultScoreEl = $('sd-result-score');
    const announcer = $('sd-announcer');

    const cellEls = [];
    const valueEls = [];
    const noteEls = [];
    const altCells = [];

    const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    const state = {
        difficulty: 'easy',
        puzzle: [],
        solution: [],
        values: [],
        notes: [],
        notesMode: false,
        selected: -1,
        mistakes: 0,
        hintsUsed: 0,
        history: [],
        startedAt: 0,
        pausedAt: 0,
        pausedTotal: 0,
        completed: false,
        finalSeconds: 0,
        finalScore: 0,
        result: null,
        boardSize: 0,
        gameToken: 0,
        overlayTimer: 0,
        restoredFocus: null,
        high: 0,
        bests: {},
        community: { score: null, nickname: null },
        source: 'syncing',
        newBestThisSession: false,
        submittedHigh: 0,
        muted: readStorage(STORAGE_MUTED) === '1',
        reducedMotion: motionQuery ? motionQuery.matches : false,
        audio: { ctx: null, master: null }
    };

    const highscoreService = window.SudokuHighscores
        ? window.SudokuHighscores.create({ gameKey: GAME })
        : null;

    function announce(message) {
        if (!announcer) return;
        announcer.textContent = '';
        window.requestAnimationFrame(function () {
            announcer.textContent = message;
        });
    }

    /* ------------------------------------------------------------------
       Sound (Web Audio, synthesized)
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
        const duration = opts.dur == null ? 0.07 : opts.dur;
        const end = opts.end == null ? freq : opts.end;
        const type = opts.type || 'triangle';
        const volume = opts.vol == null ? 0.28 : opts.vol;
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

    const sfx = {
        select: function () {
            tone(560, { end: 640, dur: 0.035, type: 'triangle', vol: 0.18 });
        },
        click: function () {
            tone(420, { end: 500, dur: 0.04, type: 'triangle', vol: 0.2 });
        },
        place: function () {
            tone(440, { end: 560, dur: 0.055, type: 'triangle', vol: 0.26 });
            tone(660, { dur: 0.045, type: 'sine', vol: 0.18, delay: 0.035 });
        },
        note: function () {
            tone(880, { end: 940, dur: 0.035, type: 'sine', vol: 0.18 });
        },
        erase: function () {
            tone(360, { end: 250, dur: 0.06, type: 'triangle', vol: 0.2 });
        },
        undo: function () {
            tone(620, { end: 470, dur: 0.055, type: 'triangle', vol: 0.2 });
        },
        error: function () {
            tone(170, { end: 118, dur: 0.11, type: 'square', vol: 0.22 });
        },
        hint: function () {
            tone(620, { end: 780, dur: 0.06, type: 'triangle', vol: 0.22 });
            tone(930, { dur: 0.06, type: 'sine', vol: 0.18, delay: 0.06 });
        },
        unit: function () {
            tone(660, { dur: 0.1, type: 'triangle', vol: 0.22 });
            tone(880, { dur: 0.13, type: 'triangle', vol: 0.2, delay: 0.075 });
        },
        win: function () {
            [523, 659, 784, 1047, 1319].forEach(function (freq, index) {
                tone(freq, { dur: 0.16, type: 'triangle', vol: 0.24, delay: index * 0.085 });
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
       Timer
       ------------------------------------------------------------------ */
    function elapsedMs() {
        if (!state.startedAt) return 0;
        let paused = state.pausedTotal;
        if (state.pausedAt) paused += now() - state.pausedAt;
        return Math.max(0, now() - state.startedAt - paused);
    }

    function elapsedSeconds() {
        return state.completed ? state.finalSeconds : Math.floor(elapsedMs() / 1000);
    }

    function syncPauseState() {
        if (!state.startedAt) return;
        if (state.completed) {
            state.pausedAt = 0;
            return;
        }
        if (document.hidden && !state.pausedAt) {
            state.pausedAt = now();
        } else if (!document.hidden && state.pausedAt) {
            state.pausedTotal += now() - state.pausedAt;
            state.pausedAt = 0;
            updateHud();
        }
    }

    document.addEventListener('visibilitychange', syncPauseState);

    /* ------------------------------------------------------------------
       Board construction and rendering
       ------------------------------------------------------------------ */
    function buildBoard() {
        for (let i = 0; i < 81; i++) {
            const r = Math.floor(i / 9);
            const c = i % 9;
            const boxRow = Math.floor(r / 3);
            const boxCol = Math.floor(c / 3);
            const alt = (boxRow + boxCol) % 2 === 1;
            altCells[i] = alt;

            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'sd-cell' + (alt ? ' is-alt' : '');
            cell.setAttribute('role', 'gridcell');
            cell.setAttribute('data-index', String(i));
            cell.setAttribute('data-row', String(r));
            cell.setAttribute('data-col', String(c));
            cell.style.setProperty('--sd-cell-index', String(i));

            const value = document.createElement('span');
            value.className = 'sd-value';
            const notes = document.createElement('span');
            notes.className = 'sd-notes';
            const noteSpans = [];
            for (let k = 0; k < 9; k++) {
                const span = document.createElement('span');
                notes.appendChild(span);
                noteSpans.push(span);
            }
            cell.appendChild(value);
            cell.appendChild(notes);
            cell.addEventListener('click', (function (index) {
                return function () {
                    selectCell(index, false);
                    sfx.select();
                };
            })(i));
            boardEl.appendChild(cell);
            cellEls.push(cell);
            valueEls.push(value);
            noteEls.push(noteSpans);
        }
    }

    function computeConflicts() {
        const rows = Array.from({ length: 9 }, function () { return new Uint8Array(10); });
        const cols = Array.from({ length: 9 }, function () { return new Uint8Array(10); });
        const boxes = Array.from({ length: 9 }, function () { return new Uint8Array(10); });
        for (let i = 0; i < 81; i++) {
            const v = state.values[i];
            if (!v) continue;
            rows[Math.floor(i / 9)][v]++;
            cols[i % 9][v]++;
            boxes[Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3)][v]++;
        }
        const conflict = new Array(81).fill(false);
        for (let i = 0; i < 81; i++) {
            const v = state.values[i];
            if (!v) continue;
            const r = Math.floor(i / 9);
            const c = i % 9;
            const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
            if (rows[r][v] > 1 || cols[c][v] > 1 || boxes[b][v] > 1) conflict[i] = true;
        }
        return conflict;
    }

    function render() {
        const conflicts = computeConflicts();
        const selected = state.selected;
        const selectedRow = selected >= 0 ? Math.floor(selected / 9) : -1;
        const selectedCol = selected >= 0 ? selected % 9 : -1;
        const selectedBox = selected >= 0
            ? Math.floor(selectedRow / 3) * 3 + Math.floor(selectedCol / 3)
            : -1;
        const selectedValue = selected >= 0 ? state.values[selected] : 0;

        for (let i = 0; i < 81; i++) {
            const cell = cellEls[i];
            const value = state.values[i];
            const fixed = state.puzzle[i] !== 0;
            const r = Math.floor(i / 9);
            const c = i % 9;
            const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
            const isSelected = i === selected;
            const isPeer = !isSelected && selected >= 0 &&
                (r === selectedRow || c === selectedCol || b === selectedBox);
            const isSame = !isSelected && selectedValue > 0 && value === selectedValue;
            const isWrong = value > 0 && !fixed && value !== state.solution[i];

            let cls = 'sd-cell';
            if (altCells[i]) cls += ' is-alt';
            if (fixed) cls += ' is-fixed';
            if (value > 0 && !fixed) cls += ' is-user';
            if (isPeer) cls += ' is-peer';
            if (isSame) cls += ' is-same';
            if (isWrong) cls += ' is-wrong';
            if (conflicts[i]) cls += ' is-conflict';
            if (isSelected) cls += ' is-selected';
            cell.className = cls;
            cell.tabIndex = isSelected ? 0 : -1;
            cell.setAttribute('aria-selected', isSelected ? 'true' : 'false');

            valueEls[i].textContent = value > 0 ? String(value) : '';
            const noteMask = value > 0 ? 0 : (state.notes[i] || 0);
            const spans = noteEls[i];
            for (let k = 0; k < 9; k++) {
                spans[k].textContent = noteMask & (1 << k) ? String(k + 1) : '';
            }

            let label = 'Row ' + (r + 1) + ', column ' + (c + 1) + ': ';
            if (value > 0) {
                label += value + (fixed ? ', fixed' : (isWrong ? ', incorrect' : ''));
            } else {
                label += 'empty';
                if (noteMask) {
                    const list = [];
                    for (let k = 0; k < 9; k++) if (noteMask & (1 << k)) list.push(k + 1);
                    label += ', notes ' + list.join(' ');
                }
            }
            cell.setAttribute('aria-label', label);
        }

        // Keypad remaining counts.
        const counts = new Array(10).fill(0);
        for (let i = 0; i < 81; i++) {
            const v = state.values[i];
            if (v > 0) counts[v]++;
        }
        keyBtns.forEach(function (btn) {
            const digit = Number(btn.dataset.digit);
            const left = Math.max(0, 9 - counts[digit]);
            if (leftEls[digit]) leftEls[digit].textContent = String(left);
            btn.classList.toggle('is-done', left === 0);
            btn.setAttribute('aria-label', 'Digit ' + digit + ', ' + left + ' remaining');
        });

        difficultyBtns.forEach(function (btn) {
            const active = btn.dataset.difficulty === state.difficulty;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });

        notesBtn.setAttribute('aria-pressed', state.notesMode ? 'true' : 'false');
        notesBtn.classList.toggle('is-active', state.notesMode);
        notesBtn.disabled = state.completed;
        undoBtn.disabled = state.completed || state.history.length === 0;
        eraseBtn.disabled = state.completed;
        hintBtn.disabled = state.completed || state.hintsUsed >= MAX_HINTS;
        keyBtns.forEach(function (btn) { btn.disabled = state.completed; });
        const hintsLeft = Math.max(0, MAX_HINTS - state.hintsUsed);
        hintCountEl.textContent = String(hintsLeft);
        hintsEl.textContent = String(hintsLeft);
        hintsStat.classList.toggle('is-empty', hintsLeft === 0);
        mistakesEl.textContent = String(state.mistakes);
        mistakesStat.classList.toggle('is-alert', state.mistakes > 0);

        updateRecords();
        updateMeta();
        updateHud();
    }

    function updateHud() {
        const seconds = elapsedSeconds();
        timeEl.textContent = formatTime(seconds);
        if (state.completed) {
            scoreEl.textContent = String(state.finalScore % 1000);
            mistakesEl.textContent = String(state.mistakes);
            const left = Math.max(0, MAX_HINTS - state.hintsUsed);
            hintsEl.textContent = String(left);
            hintsStat.classList.toggle('is-empty', left === 0);
            mistakesStat.classList.toggle('is-alert', state.mistakes > 0);
            return;
        }
        scoreEl.textContent = String(performanceScore(seconds, state.mistakes, state.hintsUsed));
    }

    function updateRecords() {
        if (state.high > 0) {
            bestEl.textContent = formatRecord(state.high);
            bestEl.classList.remove('is-pending');
        } else {
            bestEl.textContent = PENDING;
            bestEl.classList.add('is-pending');
        }

        if (state.community && state.community.score) {
            communityEl.textContent = formatRecord(state.community.score);
            communityEl.classList.remove('is-pending');
            heroEl.textContent = state.community.nickname || 'anonymous';
            heroEl.classList.remove('is-pending');
        } else {
            communityEl.textContent = state.source === 'local' ? 'OFFLINE' : PENDING;
            communityEl.classList.add('is-pending');
            heroEl.textContent = PENDING;
            heroEl.classList.add('is-pending');
        }
    }

    function updateMeta() {
        const label = DIFFICULTY[state.difficulty].label;
        const best = state.bests[state.difficulty];
        localBestEl.textContent = best
            ? label + ' BEST \u00b7 ' + formatTime(best.seconds) + ' \u00b7 ' + (best.score % 1000)
            : label + ' BEST \u00b7 ' + PENDING;

        sourceEl.classList.toggle('is-local', state.source === 'local');
        if (state.source === 'remote') sourceEl.textContent = 'SYNCED';
        else if (state.source === 'local') sourceEl.textContent = 'LOCAL \u00b7 OFFLINE';
        else sourceEl.textContent = 'SYNCING';
    }

    /* ------------------------------------------------------------------
       Board sizing and fullscreen
       ------------------------------------------------------------------ */
    function syncViewportHeight() {
        const viewport = window.visualViewport;
        const height = Math.round(viewport ? viewport.height : window.innerHeight);
        if (!height) return;
        document.documentElement.style.setProperty('--sd-vh', height + 'px');
    }

    function setupBoardSize() {
        const widthAvail = boardWrap.clientWidth;
        const heightAvail = boardWrap.clientHeight;
        if (!widthAvail || !heightAvail) return;
        const next = Math.max(1, Math.floor(Math.min(widthAvail, heightAvail, 440)));
        if (next === state.boardSize) return;
        state.boardSize = next;
        boardEl.style.width = next + 'px';
        boardEl.style.height = next + 'px';
        boardEl.style.setProperty('--sd-board-size', next + 'px');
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
            syncViewportHeight();
            state.boardSize = 0;
            window.requestAnimationFrame(setupBoardSize);
        });
    }

    function initBackNavigation() {
        const backLink = document.querySelector('.sd-back');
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

    /* ------------------------------------------------------------------
       Game flow
       ------------------------------------------------------------------ */
    function pushHistory() {
        state.history.push({
            values: state.values.slice(),
            notes: state.notes.slice(),
            selected: state.selected
        });
        if (state.history.length > 300) state.history.shift();
    }

    function isSolved() {
        for (let i = 0; i < 81; i++) {
            if (state.values[i] !== state.solution[i]) return false;
        }
        return true;
    }

    function affectedUnits(index) {
        const units = window.SudokuEngine.UNITS;
        const r = Math.floor(index / 9);
        const c = index % 9;
        const b = Math.floor(r / 3) * 3 + Math.floor(c / 3);
        return [units[r], units[9 + c], units[18 + b]];
    }

    function unitDone(unit) {
        for (let k = 0; k < unit.length; k++) {
            const idx = unit[k];
            if (state.values[idx] !== state.solution[idx]) return false;
        }
        return true;
    }

    function affectedUnitState(index) {
        return affectedUnits(index).map(function (unit) { return unitDone(unit); });
    }

    function newlyCompletedCells(index, beforeFlags) {
        const units = affectedUnits(index);
        const seen = new Set();
        for (let u = 0; u < units.length; u++) {
            if (beforeFlags[u] || !unitDone(units[u])) continue;
            for (let k = 0; k < units[u].length; k++) seen.add(units[u][k]);
        }
        return Array.from(seen);
    }

    function flashCells(cells) {
        if (!cells || cells.length === 0) return;
        cells.forEach(function (index) {
            const cell = cellEls[index];
            if (!cell) return;
            cell.classList.remove('is-flash');
            cell.classList.add('is-flash');
            window.setTimeout(function () { cell.classList.remove('is-flash'); }, FLASH_MS + 40);
        });
    }

    function clearFlash() {
        for (let i = 0; i < cellEls.length; i++) cellEls[i].classList.remove('is-flash');
    }

    function selectCell(index, focus) {
        if (index < 0 || index > 80) return;
        const changed = state.selected !== index;
        state.selected = index;
        if (changed) render();
        if (focus && cellEls[index]) {
            try {
                cellEls[index].focus({ preventScroll: true });
            } catch (e) {
                cellEls[index].focus();
            }
        }
    }

    function moveSelection(dr, dc) {
        let row = state.selected >= 0 ? Math.floor(state.selected / 9) : 0;
        let col = state.selected >= 0 ? state.selected % 9 : 0;
        if (state.selected < 0) {
            row = 0;
            col = 0;
        } else {
            row = Math.min(8, Math.max(0, row + dr));
            col = Math.min(8, Math.max(0, col + dc));
        }
        selectCell(row * 9 + col, true);
        sfx.select();
    }

    function placeDigit(digit) {
        if (state.completed || state.selected < 0) return;
        const index = state.selected;
        if (state.puzzle[index] !== 0) return;

        if (state.notesMode) {
            if (state.values[index] !== 0) return;
            const bit = 1 << (digit - 1);
            if (state.notes[index] & bit) {
                pushHistory();
                state.notes[index] &= ~bit;
                sfx.note();
                render();
                return;
            }
            const peers = window.SudokuEngine.PEERS[index];
            for (let k = 0; k < peers.length; k++) {
                if (state.values[peers[k]] === digit) {
                    sfx.error();
                    announce('Note ' + digit + ' conflicts with a number in this row, column or box.');
                    return;
                }
            }
            pushHistory();
            state.notes[index] |= bit;
            sfx.note();
            render();
            return;
        }

        if (state.values[index] === digit) return;
        const beforeUnits = affectedUnitState(index);
        pushHistory();
        state.values[index] = digit;
        state.notes[index] = 0;

        const bit = 1 << (digit - 1);
        const peers = window.SudokuEngine.PEERS[index];
        for (let k = 0; k < peers.length; k++) {
            const peer = peers[k];
            if (state.values[peer] === 0) state.notes[peer] &= ~bit;
        }

        const correct = digit === state.solution[index];
        if (!correct) state.mistakes++;

        const solved = isSolved();
        const newly = newlyCompletedCells(index, beforeUnits);

        if (solved) {
            finishGame();
            render();
            flashCells(newly);
            sfx.win();
            scheduleSolvedState(newly);
        } else {
            render();
            flashCells(newly);
            if (!correct) {
                sfx.error();
                announce('Incorrect ' + digit + '. Mistakes: ' + state.mistakes + '.');
            } else if (newly.length > 0) {
                sfx.unit();
                announce('Number ' + digit + ' placed. Line or box complete.');
            } else {
                sfx.place();
            }
        }
    }

    function eraseCell() {
        if (state.completed || state.selected < 0) return;
        const index = state.selected;
        if (state.puzzle[index] !== 0) return;
        if (state.values[index] === 0 && state.notes[index] === 0) return;
        pushHistory();
        state.values[index] = 0;
        state.notes[index] = 0;
        sfx.erase();
        render();
    }

    function undo() {
        if (state.completed || state.history.length === 0) return;
        const snapshot = state.history.pop();
        state.values = snapshot.values;
        state.notes = snapshot.notes;
        if (snapshot.selected >= 0) state.selected = snapshot.selected;
        sfx.undo();
        render();
    }

    function useHint() {
        if (state.completed || state.hintsUsed >= MAX_HINTS) return;
        let target = -1;
        if (state.selected >= 0 &&
            state.puzzle[state.selected] === 0 &&
            state.values[state.selected] !== state.solution[state.selected]) {
            target = state.selected;
        }
        if (target === -1) {
            for (let i = 0; i < 81; i++) {
                if (state.puzzle[i] === 0 && state.values[i] !== state.solution[i]) {
                    target = i;
                    break;
                }
            }
        }
        if (target === -1) return;

        const value = state.solution[target];
        const beforeUnits = affectedUnitState(target);
        pushHistory();
        state.hintsUsed++;
        state.values[target] = value;
        state.notes[target] = 0;
        const bit = 1 << (value - 1);
        const peers = window.SudokuEngine.PEERS[target];
        for (let k = 0; k < peers.length; k++) {
            if (state.values[peers[k]] === 0) state.notes[peers[k]] &= ~bit;
        }
        state.selected = target;

        const solved = isSolved();
        const newly = newlyCompletedCells(target, beforeUnits);
        if (solved) {
            finishGame();
            render();
            flashCells(newly);
            sfx.win();
            scheduleSolvedState(newly);
        } else {
            render();
            flashCells(newly);
            sfx.hint();
            if (newly.length > 0) sfx.unit();
            announce('Hint placed: ' + value + '. ' + Math.max(0, MAX_HINTS - state.hintsUsed) + ' hints left.');
        }
    }

    function setNotesMode(next) {
        state.notesMode = next;
        sfx.click();
        render();
        announce(state.notesMode ? 'Notes mode on.' : 'Notes mode off.');
    }

    function clearTransientTimer() {
        if (state.overlayTimer) {
            window.clearTimeout(state.overlayTimer);
            state.overlayTimer = 0;
        }
    }

    function newGame() {
        clearTransientTimer();
        hideOverlay();
        state.gameToken++;
        const generated = window.SudokuEngine.generate(state.difficulty);
        state.puzzle = generated.puzzle.slice();
        state.solution = generated.solution.slice();
        state.values = generated.puzzle.slice();
        state.notes = new Array(81).fill(0);
        state.history = [];
        state.selected = -1;
        for (let i = 0; i < 81; i++) {
            if (state.puzzle[i] === 0) {
                state.selected = i;
                break;
            }
        }
        if (state.selected === -1) state.selected = 0;
        state.mistakes = 0;
        state.hintsUsed = 0;
        state.notesMode = false;
        state.completed = false;
        state.finalSeconds = 0;
        state.finalScore = 0;
        state.result = null;
        state.startedAt = now();
        state.pausedTotal = 0;
        state.pausedAt = document.hidden ? now() : 0;
        boardEl.classList.remove('is-solved');
        clearFlash();
        render();
        setupBoardSize();
        announce('New ' + DIFFICULTY[state.difficulty].label.toLowerCase() + ' Sudoku puzzle.');
    }

    function finishGame() {
        const finalSeconds = Math.floor(elapsedMs() / 1000);
        state.completed = true;
        state.notesMode = false;
        state.finalSeconds = finalSeconds;
        state.finalScore = encodedScore(
            state.difficulty,
            state.finalSeconds,
            state.mistakes,
            state.hintsUsed
        );
        state.pausedAt = 0;

        const previousBest = state.bests[state.difficulty];
        const localNewBest = !previousBest || state.finalScore > previousBest.score;
        if (localNewBest) {
            state.bests[state.difficulty] = {
                score: state.finalScore,
                seconds: state.finalSeconds,
                mistakes: state.mistakes,
                hints: state.hintsUsed,
                achievedAt: new Date().toISOString()
            };
            writeStorage(STORAGE_BESTS, JSON.stringify(state.bests));
        }

        const overallNewBest = state.finalScore > state.high;
        if (overallNewBest) {
            state.high = state.finalScore;
            state.newBestThisSession = true;
            writeStorage(STORAGE_HIGH, String(state.high));
        }

        state.result = {
            seconds: state.finalSeconds,
            score: state.finalScore,
            localNewBest: localNewBest,
            overallNewBest: overallNewBest
        };

        resultTimeEl.textContent = formatTime(state.finalSeconds);
        resultMistakesEl.textContent = String(state.mistakes);
        resultScoreEl.textContent = String(state.finalScore % 1000);
        updateOverlayText();

        if (state.newBestThisSession && state.high > state.submittedHigh) {
            submitHighscore(state.high);
        }

        announce('Puzzle solved in ' + formatTime(state.finalSeconds) + '. Score ' +
            (state.finalScore % 1000) + '.');
    }

    function scheduleSolvedState(newly) {
        boardEl.classList.add('is-solved');
        const token = state.gameToken;
        state.overlayTimer = window.setTimeout(function () {
            state.overlayTimer = 0;
            if (token !== state.gameToken || !state.completed) return;
            showOverlay();
        }, state.reducedMotion ? 0 : SOLVED_OVERLAY_DELAY);
        if (newly && newly.length) {
            // Keep the flash class cleanup independent from the overlay timer.
        }
    }

    /* ------------------------------------------------------------------
       Overlay
       ------------------------------------------------------------------ */
    function updateOverlayText() {
        if (!state.result) {
            overlayText.textContent = '';
            return;
        }
        const parts = [];
        if (state.result.overallNewBest) parts.push('New personal best!');
        else if (state.result.localNewBest) {
            parts.push('New ' + DIFFICULTY[state.difficulty].label.toLowerCase() + ' best!');
        }
        if (state.source === 'local') {
            parts.push('Saved on this device \u2014 community sync unavailable.');
        } else if (state.source === 'remote') {
            if (state.community && state.community.score) {
                parts.push('Community best: ' + formatRecord(state.community.score) +
                    ' by ' + (state.community.nickname || 'anonymous') + '.');
            } else {
                parts.push('High score synced.');
            }
        } else {
            parts.push('Syncing score\u2026');
        }
        overlayText.textContent = parts.join(' ');
    }

    function showOverlay() {
        state.restoredFocus = document.activeElement;
        overlay.hidden = false;
        window.requestAnimationFrame(function () {
            overlayAction.focus();
        });
    }

    function hideOverlay() {
        if (overlay.hidden) return;
        overlay.hidden = true;
        if (state.restoredFocus && typeof state.restoredFocus.focus === 'function' &&
            document.contains(state.restoredFocus)) {
            try {
                state.restoredFocus.focus({ preventScroll: true });
            } catch (e) {
                state.restoredFocus.focus();
            }
        }
        state.restoredFocus = null;
    }

    overlayAction.addEventListener('click', function () {
        sfx.click();
        newGame();
    });

    overlayView.addEventListener('click', function () {
        sfx.click();
        hideOverlay();
        newBtn.focus();
    });

    /* ------------------------------------------------------------------
       Highscores
       ------------------------------------------------------------------ */
    function applyHighscore(payload, initial) {
        if (!payload || payload.source !== 'remote') return;
        const personal = payload.personal;
        if (personal && typeof personal.score === 'number') {
            if (initial && !state.newBestThisSession) {
                state.high = personal.score;
                writeStorage(STORAGE_HIGH, String(state.high));
            } else if (personal.score > state.high) {
                state.high = personal.score;
                writeStorage(STORAGE_HIGH, String(state.high));
            }
        }
        if (payload.community && typeof payload.community.score === 'number' && payload.community.score > 0) {
            state.community = {
                score: payload.community.score,
                nickname: payload.community.nickname || 'anonymous'
            };
        } else {
            state.community = { score: null, nickname: null };
        }
    }

    function loadHighscore() {
        if (!highscoreService) {
            state.source = 'local';
            updateMeta();
            updateRecords();
            return;
        }
        state.source = 'syncing';
        updateMeta();
        updateRecords();
        highscoreService.getBoard().then(function (result) {
            if (result && result.source === 'remote') {
                state.source = 'remote';
                applyHighscore(result, true);
            } else {
                state.source = 'local';
            }
            updateMeta();
            updateRecords();
            updateOverlayText();
        });
    }

    function submitHighscore(score) {
        if (!highscoreService || !(score > 0) || score <= state.submittedHigh) return;
        state.submittedHigh = score;
        highscoreService.submit(score).then(function (result) {
            if (result && result.source === 'remote') {
                state.source = 'remote';
                applyHighscore(result, false);
            } else {
                state.source = 'local';
                state.submittedHigh = 0;
            }
            updateMeta();
            updateRecords();
            updateOverlayText();
        });
    }

    /* ------------------------------------------------------------------
       Controls / keyboard / init
       ------------------------------------------------------------------ */
    keypadEl.addEventListener('click', function (event) {
        const key = event.target.closest ? event.target.closest('.sd-key') : null;
        if (!key) return;
        placeDigit(Number(key.dataset.digit));
    });

    notesBtn.addEventListener('click', function () {
        setNotesMode(!state.notesMode);
    });
    undoBtn.addEventListener('click', function () {
        undo();
    });
    eraseBtn.addEventListener('click', function () {
        eraseCell();
    });
    hintBtn.addEventListener('click', function () {
        useHint();
    });

    newBtn.addEventListener('click', function () {
        sfx.click();
        newGame();
    });

    difficultyBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
            const next = btn.dataset.difficulty;
            if (!DIFFICULTY[next] || next === state.difficulty) return;
            state.difficulty = next;
            sfx.click();
            newGame();
        });
    });

    document.addEventListener('keydown', function (event) {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const target = event.target;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' || target.isContentEditable)) {
            return;
        }

        if (!overlay.hidden) {
            if (event.key === 'Escape') {
                event.preventDefault();
                hideOverlay();
                newBtn.focus();
            }
            return;
        }

        const outsideGame = target && target.closest &&
            target.closest('.sd-header, .sd-toolbar');
        if (outsideGame) return;

        if (event.key === 'ArrowUp') {
            event.preventDefault();
            moveSelection(-1, 0);
        } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            moveSelection(1, 0);
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            moveSelection(0, -1);
        } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            moveSelection(0, 1);
        } else if (/^[1-9]$/.test(event.key)) {
            event.preventDefault();
            placeDigit(Number(event.key));
        } else if (event.key === 'Backspace' || event.key === 'Delete') {
            event.preventDefault();
            eraseCell();
        } else if (event.key === 'n' || event.key === 'N') {
            event.preventDefault();
            setNotesMode(!state.notesMode);
        } else if (event.key === 'z' || event.key === 'Z') {
            event.preventDefault();
            undo();
        } else if (event.key === 'h' || event.key === 'H') {
            event.preventDefault();
            useHint();
        }
    });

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
    window.addEventListener('online', function () {
        if (state.source === 'local') loadHighscore();
    });

    function init() {
        buildBoard();
        const loadedBests = readBestMap();
        state.bests = loadedBests;
        const storedHigh = parseInt(readStorage(STORAGE_HIGH) || '0', 10);
        state.high = localHighFromMap(loadedBests, storedHigh);
        syncViewportHeight();
        updateMuteButton();
        initFullscreen();
        initBackNavigation();

        if (window.ResizeObserver) {
            const observer = new ResizeObserver(function () {
                state.boardSize = 0;
                setupBoardSize();
            });
            observer.observe(boardWrap);
        }
        if (motionQuery && motionQuery.addEventListener) {
            motionQuery.addEventListener('change', function (event) {
                state.reducedMotion = event.matches;
            });
        }

        newGame();
        loadHighscore();
        window.requestAnimationFrame(setupBoardSize);
        window.setInterval(function () {
            if (!state.completed) updateHud();
        }, 250);
    }

    init();
})();
