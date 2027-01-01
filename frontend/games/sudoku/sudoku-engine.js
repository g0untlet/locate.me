/* ==========================================================================
   locate.me – Sudoku easter egg
   Standalone puzzle engine: completed-grid generation, symmetric clue digging,
   uniqueness counting and a human-technique difficulty rater.

   Classic script on purpose: the game folder runs directly from disk without
   a server. It exposes one local namespace and imports nothing from the app.
   ========================================================================== */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.SudokuEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    const SIZE = 9;
    const CELLS = 81;
    const ALL = 0x1FF; // bits 0..8 for digits 1..9

    const ROW_OF = new Int8Array(CELLS);
    const COL_OF = new Int8Array(CELLS);
    const BOX_OF = new Int8Array(CELLS);
    const UNITS = [];
    const PEERS = [];

    for (let i = 0; i < CELLS; i++) {
        const r = Math.floor(i / SIZE);
        const c = i % SIZE;
        ROW_OF[i] = r;
        COL_OF[i] = c;
        BOX_OF[i] = Math.floor(r / 3) * 3 + Math.floor(c / 3);
    }
    for (let r = 0; r < SIZE; r++) {
        const row = [];
        for (let c = 0; c < SIZE; c++) row.push(r * SIZE + c);
        UNITS.push(row);
    }
    for (let c = 0; c < SIZE; c++) {
        const col = [];
        for (let r = 0; r < SIZE; r++) col.push(r * SIZE + c);
        UNITS.push(col);
    }
    for (let b = 0; b < SIZE; b++) {
        const box = [];
        const r0 = Math.floor(b / 3) * 3;
        const c0 = (b % 3) * 3;
        for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) box.push((r0 + r) * SIZE + c0 + c);
        }
        UNITS.push(box);
    }
    for (let i = 0; i < CELLS; i++) {
        const peerSet = new Set();
        for (let u = 0; u < UNITS.length; u++) {
            const unit = UNITS[u];
            if (unit.indexOf(i) === -1) continue;
            for (let k = 0; k < unit.length; k++) {
                if (unit[k] !== i) peerSet.add(unit[k]);
            }
        }
        PEERS.push(Array.from(peerSet));
    }

    const DIFFICULTY = {
        easy: { rank: 1, label: 'EASY', targetClues: 40, level: 1 },
        medium: { rank: 2, label: 'MEDIUM', targetClues: 34, level: 1, minHiddenSingles: 2 },
        hard: { rank: 3, label: 'HARD', targetClues: 26, level: 3 }
    };

    function shuffle(list) {
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = list[i];
            list[i] = list[j];
            list[j] = tmp;
        }
        return list;
    }

    function bitCount(mask) {
        let count = 0;
        while (mask) {
            mask &= mask - 1;
            count++;
        }
        return count;
    }

    function bitDigit(bit) {
        return Math.log2(bit) + 1;
    }

    /* ------------------------------------------------------------------
       Completed grid: a canonical pattern with shuffled bands, rows,
       stacks, columns and digit labels. Always a valid full solution.
       ------------------------------------------------------------------ */
    function randomSolution() {
        const bands = shuffle([0, 1, 2]);
        const stacks = shuffle([0, 1, 2]);
        const rowOrder = [];
        const colOrder = [];
        for (let b = 0; b < 3; b++) {
            const rows = shuffle([0, 1, 2]);
            for (let r = 0; r < 3; r++) rowOrder.push(bands[b] * 3 + rows[r]);
        }
        for (let s = 0; s < 3; s++) {
            const cols = shuffle([0, 1, 2]);
            for (let c = 0; c < 3; c++) colOrder.push(stacks[s] * 3 + cols[c]);
        }
        const digitMap = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        const grid = new Array(CELLS);
        for (let r = 0; r < SIZE; r++) {
            for (let c = 0; c < SIZE; c++) {
                const base = (rowOrder[r] * 3 + Math.floor(rowOrder[r] / 3) + colOrder[c]) % 9;
                grid[r * SIZE + c] = digitMap[base];
            }
        }
        return grid;
    }

    /* ------------------------------------------------------------------
       Exact solution counter with MRV and bit masks. Stops at `limit`.
       ------------------------------------------------------------------ */
    function countSolutions(values, limit) {
        const grid = values.slice();
        const rows = new Array(9).fill(0);
        const cols = new Array(9).fill(0);
        const boxes = new Array(9).fill(0);
        for (let i = 0; i < CELLS; i++) {
            const v = grid[i];
            if (v === 0) continue;
            if (v < 1 || v > 9) return 0;
            const bit = 1 << (v - 1);
            const r = ROW_OF[i];
            const c = COL_OF[i];
            const b = BOX_OF[i];
            if ((rows[r] & bit) || (cols[c] & bit) || (boxes[b] & bit)) return 0;
            rows[r] |= bit;
            cols[c] |= bit;
            boxes[b] |= bit;
        }

        function search() {
            let bestIndex = -1;
            let bestMask = 0;
            let bestCount = 10;
            for (let i = 0; i < CELLS; i++) {
                if (grid[i] !== 0) continue;
                const mask = ALL & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
                if (mask === 0) return 0;
                const count = bitCount(mask);
                if (count < bestCount) {
                    bestCount = count;
                    bestIndex = i;
                    bestMask = mask;
                    if (count === 1) break;
                }
            }
            if (bestIndex === -1) return 1;

            let total = 0;
            const r = ROW_OF[bestIndex];
            const c = COL_OF[bestIndex];
            const b = BOX_OF[bestIndex];
            let mask = bestMask;
            while (mask) {
                const bit = mask & -mask;
                mask ^= bit;
                grid[bestIndex] = bitDigit(bit);
                rows[r] |= bit;
                cols[c] |= bit;
                boxes[b] |= bit;
                total += search();
                grid[bestIndex] = 0;
                rows[r] ^= bit;
                cols[c] ^= bit;
                boxes[b] ^= bit;
                if (total >= limit) return total;
            }
            return total;
        }

        return search();
    }

    function hasUniqueSolution(values) {
        return countSolutions(values, 2) === 1;
    }

    function isValidSolution(values) {
        if (!values || values.length !== CELLS) return false;
        const seen = new Array(9).fill(0);
        for (let u = 0; u < UNITS.length; u++) {
            seen.fill(0);
            for (let k = 0; k < UNITS[u].length; k++) {
                const v = values[UNITS[u][k]];
                if (v < 1 || v > 9 || seen[v]) return false;
                seen[v] = 1;
            }
        }
        return true;
    }

    /* ------------------------------------------------------------------
       Digging: remove 180°-symmetric pairs first, then single cells, while
       keeping exactly one solution and never going below the target clues.
       ------------------------------------------------------------------ */
    function digPuzzle(solution, targetClues) {
        const grid = solution.slice();
        let clues = CELLS;
        const pairs = shuffle(Array.from({ length: 41 }, function (_, i) { return i; }));
        for (let p = 0; p < pairs.length; p++) {
            const a = pairs[p];
            const b = 80 - a;
            if (a === b) {
                if (clues - 1 < targetClues) continue;
                if (grid[a] === 0) continue;
                const removed = grid[a];
                grid[a] = 0;
                if (hasUniqueSolution(grid)) clues--;
                else grid[a] = removed;
            } else {
                if (clues - 2 < targetClues) continue;
                if (grid[a] === 0 || grid[b] === 0) continue;
                const ra = grid[a];
                const rb = grid[b];
                grid[a] = 0;
                grid[b] = 0;
                if (hasUniqueSolution(grid)) clues -= 2;
                else {
                    grid[a] = ra;
                    grid[b] = rb;
                }
            }
        }
        if (clues > targetClues) {
            const cells = shuffle(Array.from({ length: CELLS }, function (_, i) { return i; }));
            for (let k = 0; k < cells.length && clues > targetClues; k++) {
                const i = cells[k];
                if (grid[i] === 0) continue;
                const removed = grid[i];
                grid[i] = 0;
                if (hasUniqueSolution(grid)) clues--;
                else grid[i] = removed;
            }
        }
        return { grid: grid, clues: clues };
    }

    /* ------------------------------------------------------------------
       Human-technique solver. Returns the highest technique level needed
       (1 singles, 2 locked candidates, 3 pairs) or null when the puzzle
       cannot be completed with these techniques alone.
       ------------------------------------------------------------------ */
    function computeCandidates(grid) {
        const cand = new Array(CELLS).fill(0);
        const rows = new Array(9).fill(0);
        const cols = new Array(9).fill(0);
        const boxes = new Array(9).fill(0);
        for (let i = 0; i < CELLS; i++) {
            const v = grid[i];
            if (v === 0) continue;
            const bit = 1 << (v - 1);
            const r = ROW_OF[i];
            const c = COL_OF[i];
            const b = BOX_OF[i];
            if ((rows[r] & bit) || (cols[c] & bit) || (boxes[b] & bit)) return null;
            rows[r] |= bit;
            cols[c] |= bit;
            boxes[b] |= bit;
        }
        for (let i = 0; i < CELLS; i++) {
            if (grid[i] !== 0) continue;
            const mask = ALL & ~(rows[ROW_OF[i]] | cols[COL_OF[i]] | boxes[BOX_OF[i]]);
            if (mask === 0) return null;
            cand[i] = mask;
        }
        return cand;
    }

    function place(grid, cand, index, digit) {
        grid[index] = digit;
        cand[index] = 0;
        const bit = 1 << (digit - 1);
        const peers = PEERS[index];
        for (let k = 0; k < peers.length; k++) {
            const p = peers[k];
            if (grid[p] !== 0) continue;
            cand[p] &= ~bit;
            if (cand[p] === 0) return false;
        }
        return true;
    }

    function eliminate(cand, index, mask, grid) {
        if (grid[index] !== 0) return false;
        const next = cand[index] & ~mask;
        if (next === cand[index]) return false;
        cand[index] = next;
        return true;
    }

    function logicalSolveStats(start) {
        const grid = start.slice();
        const cand = computeCandidates(grid);
        if (!cand) return null;
        let level = 1;
        let nakedSingles = 0;
        let hiddenSingles = 0;

        function solved() {
            for (let i = 0; i < CELLS; i++) if (grid[i] === 0) return false;
            return true;
        }

        function result() {
            return {
                level: level,
                nakedSingles: nakedSingles,
                hiddenSingles: hiddenSingles
            };
        }

        for (let guard = 0; guard < 400; guard++) {
            if (solved()) return result();

            // Level 1a: naked singles.
            let placed = false;
            for (let i = 0; i < CELLS; i++) {
                if (grid[i] !== 0) continue;
                if (bitCount(cand[i]) === 1) {
                    if (!place(grid, cand, i, bitDigit(cand[i]))) return null;
                    nakedSingles++;
                    placed = true;
                    break;
                }
            }
            if (placed) continue;

            // Level 1b: hidden singles in every unit.
            for (let u = 0; u < UNITS.length && !placed; u++) {
                const unit = UNITS[u];
                for (let d = 1; d <= 9 && !placed; d++) {
                    const bit = 1 << (d - 1);
                    let where = -1;
                    let count = 0;
                    for (let k = 0; k < unit.length; k++) {
                        const idx = unit[k];
                        if (grid[idx] === 0 && (cand[idx] & bit)) {
                            where = idx;
                            count++;
                            if (count > 1) break;
                        }
                    }
                    if (count === 1 && grid[where] === 0) {
                        if (!place(grid, cand, where, d)) return null;
                        hiddenSingles++;
                        placed = true;
                    }
                }
            }
            if (placed) continue;

            // Level 2: locked candidates (pointing and claiming).
            let changed = false;
            for (let b = 0; b < 9 && !changed; b++) {
                const box = UNITS[18 + b];
                for (let d = 1; d <= 9 && !changed; d++) {
                    const bit = 1 << (d - 1);
                    let row = -1;
                    let col = -1;
                    let count = 0;
                    let sameRow = true;
                    let sameCol = true;
                    for (let k = 0; k < box.length; k++) {
                        const idx = box[k];
                        if (grid[idx] === 0 && (cand[idx] & bit)) {
                            if (row === -1) row = ROW_OF[idx];
                            else if (ROW_OF[idx] !== row) sameRow = false;
                            if (col === -1) col = COL_OF[idx];
                            else if (COL_OF[idx] !== col) sameCol = false;
                            count++;
                        }
                    }
                    if (count === 0) continue;
                    if (count > 1 && sameRow) {
                        for (let c = 0; c < 9; c++) {
                            const idx = row * 9 + c;
                            if (BOX_OF[idx] !== b && eliminate(cand, idx, bit, grid)) {
                                if (cand[idx] === 0) return null;
                                changed = true;
                            }
                        }
                    }
                    if (!changed && count > 1 && sameCol) {
                        for (let r = 0; r < 9; r++) {
                            const idx = r * 9 + col;
                            if (BOX_OF[idx] !== b && eliminate(cand, idx, bit, grid)) {
                                if (cand[idx] === 0) return null;
                                changed = true;
                            }
                        }
                    }
                }
            }
            if (!changed) {
                // Claiming: in a line a digit confined to one box.
                for (let u = 0; u < 18 && !changed; u++) {
                    const unit = UNITS[u];
                    for (let d = 1; d <= 9 && !changed; d++) {
                        const bit = 1 << (d - 1);
                        let box = -1;
                        let count = 0;
                        let sameBox = true;
                        for (let k = 0; k < unit.length; k++) {
                            const idx = unit[k];
                            if (grid[idx] === 0 && (cand[idx] & bit)) {
                                if (box === -1) box = BOX_OF[idx];
                                else if (BOX_OF[idx] !== box) sameBox = false;
                                count++;
                            }
                        }
                        if (count > 1 && sameBox) {
                            const cells = UNITS[18 + box];
                            const lineRow = ROW_OF[unit[0]];
                            const lineCol = COL_OF[unit[0]];
                            for (let k = 0; k < cells.length; k++) {
                                const idx = cells[k];
                                const outside = u < 9 ? ROW_OF[idx] !== lineRow : COL_OF[idx] !== lineCol;
                                if (outside && eliminate(cand, idx, bit, grid)) {
                                    if (cand[idx] === 0) return null;
                                    changed = true;
                                }
                            }
                        }
                    }
                }
            }
            if (changed) {
                if (level < 2) level = 2;
                continue;
            }

            // Level 3: naked pairs and hidden pairs.
            for (let u = 0; u < UNITS.length && !changed; u++) {
                const unit = UNITS[u];
                const pairCells = [];
                for (let k = 0; k < unit.length; k++) {
                    const idx = unit[k];
                    if (grid[idx] === 0 && bitCount(cand[idx]) === 2) {
                        pairCells.push(idx);
                    }
                }
                for (let a = 0; a < pairCells.length && !changed; a++) {
                    for (let b = a + 1; b < pairCells.length && !changed; b++) {
                        if (cand[pairCells[a]] !== cand[pairCells[b]]) continue;
                        const mask = cand[pairCells[a]];
                        for (let k = 0; k < unit.length; k++) {
                            const idx = unit[k];
                            if (idx === pairCells[a] || idx === pairCells[b] || grid[idx] !== 0) continue;
                            if (eliminate(cand, idx, mask, grid)) {
                                if (cand[idx] === 0) return null;
                                changed = true;
                            }
                        }
                    }
                }
            }
            if (!changed) {
                for (let u = 0; u < UNITS.length && !changed; u++) {
                    const unit = UNITS[u];
                    const positions = new Array(10).fill(0);
                    for (let d = 1; d <= 9; d++) {
                        const bit = 1 << (d - 1);
                        let mask = 0;
                        for (let k = 0; k < unit.length; k++) {
                            const idx = unit[k];
                            if (grid[idx] === 0 && (cand[idx] & bit)) mask |= 1 << k;
                        }
                        positions[d] = mask;
                    }
                    for (let d1 = 1; d1 <= 9 && !changed; d1++) {
                        for (let d2 = d1 + 1; d2 <= 9 && !changed; d2++) {
                            const mask = positions[d1];
                            if (!mask || mask !== positions[d2] || bitCount(mask) !== 2) continue;
                            const keep = (1 << (d1 - 1)) | (1 << (d2 - 1));
                            for (let k = 0; k < unit.length; k++) {
                                if (!(mask & (1 << k))) continue;
                                const idx = unit[k];
                                const next = cand[idx] & keep;
                                if (next !== cand[idx]) {
                                    cand[idx] = next;
                                    changed = true;
                                }
                            }
                        }
                    }
                }
            }
            if (changed) {
                if (level < 3) level = 3;
                continue;
            }
            return null;
        }
        return null;
    }

    function logicalSolve(values) {
        const stats = logicalSolveStats(values);
        return stats ? stats.level : null;
    }

    /* ------------------------------------------------------------------
       Public generation. Retries until the puzzle matches both the
       requested clue target and the intended human technique level.
       ------------------------------------------------------------------ */
    function generate(difficulty) {
        const spec = DIFFICULTY[difficulty] || DIFFICULTY.easy;
        let fallback = null;
        const attempts = 300;
        for (let attempt = 0; attempt < attempts; attempt++) {
            const solution = randomSolution();
            const dug = digPuzzle(solution, spec.targetClues);
            const stats = logicalSolveStats(dug.grid);
            const level = stats ? stats.level : null;
            const candidate = {
                puzzle: dug.grid,
                solution: solution,
                clues: dug.clues,
                level: level,
                stats: stats,
                difficulty: difficulty
            };
            const passesTechnique = level === spec.level &&
                (!spec.minHiddenSingles || (stats && stats.hiddenSingles >= spec.minHiddenSingles));
            if (passesTechnique) return candidate;
            if (!fallback && level !== null) fallback = candidate;
        }
        if (fallback) {
            fallback.difficulty = difficulty;
            return fallback;
        }
        // Extremely unlikely: return a valid uniquely solvable board.
        const solution = randomSolution();
        const dug = digPuzzle(solution, spec.targetClues + 6);
        return {
            puzzle: dug.grid,
            solution: solution,
            clues: dug.clues,
            level: 1,
            difficulty: difficulty
        };
    }

    return {
        DIFFICULTY: DIFFICULTY,
        generate: generate,
        countSolutions: countSolutions,
        hasUniqueSolution: hasUniqueSolution,
        isValidSolution: isValidSolution,
        logicalSolve: logicalSolve,
        logicalSolveStats: logicalSolveStats,
        randomSolution: randomSolution,
        UNITS: UNITS,
        PEERS: PEERS
    };
});
