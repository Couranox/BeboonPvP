// ==========================================
// DETERMINISTIC SEEDED PRNG (cyrb128 + sfc32)
// ==========================================
const DEFAULT_MATCH_SEED = "133742";

function hashSeed128(seedInput) {
    const str = String(seedInput);
    let h1 = 1779033703;
    let h2 = 3144134277;
    let h3 = 1013904242;
    let h4 = 2773480762;
    for (let i = 0, k; i < str.length; i++) {
        k = str.charCodeAt(i);
        h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
        h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
        h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
        h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    h1 ^= (h2 ^ h3 ^ h4);
    h2 ^= h1;
    h3 ^= h1;
    h4 ^= h1;
    return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

function createSeededRNG(initialSeed, streamName) {
    let currentSeed = String(initialSeed);
    let a = 0;
    let b = 0;
    let c = 0;
    let d = 0;
    let calls = 0;

    function stepRaw() {
        a >>>= 0;
        b >>>= 0;
        c >>>= 0;
        d >>>= 0;
        let t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;
        return t >>> 0;
    }

    function reset(newSeed) {
        if (newSeed !== undefined && newSeed !== null) {
            currentSeed = String(newSeed);
        }
        const h = hashSeed128(currentSeed + "::" + streamName);
        a = h[0];
        b = h[1];
        c = h[2];
        d = h[3];
        calls = 0;
        for (let i = 0; i < 15; i++) {
            stepRaw();
        }
    }

    function next() {
        const t = stepRaw();
        calls++;
        return t / 4294967296;
    }

    function range(min, max) {
        return min + next() * (max - min);
    }

    function int(min, maxExclusive) {
        return min + Math.floor(next() * (maxExclusive - min));
    }

    function chance(p) {
        return next() < p;
    }

    function pick(arr) {
        if (!arr || arr.length === 0) return undefined;
        return arr[Math.floor(next() * arr.length)];
    }

    function angle() {
        return next() * Math.PI * 2;
    }

    function centered(span) {
        return (next() - 0.5) * span;
    }

    function getState() {
        return { a: a >>> 0, b: b >>> 0, c: c >>> 0, d: d >>> 0, calls: calls };
    }

    function setState(state) {
        if (!state) return;
        a = state.a >>> 0;
        b = state.b >>> 0;
        c = state.c >>> 0;
        d = state.d >>> 0;
        calls = state.calls | 0;
    }

    function getChecksum() {
        return ((a ^ b ^ c ^ d ^ calls) >>> 0);
    }

    function getCallCount() {
        return calls;
    }

    reset(initialSeed);

    return {
        next: next,
        range: range,
        int: int,
        chance: chance,
        pick: pick,
        angle: angle,
        centered: centered,
        reset: reset,
        getState: getState,
        setState: setState,
        getChecksum: getChecksum,
        getCallCount: getCallCount
    };
}

function generateRandomSeed(previousSeed) {
    let val = 0;
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        val = buf[0] >>> 0;
    } else {
        val = Date.now() >>> 0;
    }
    if (previousSeed !== undefined && String(val) === String(previousSeed)) {
        val = (val + 1) >>> 0;
    }
    return String(val);
}

const CUSTOM_MAP_MIN = 100;
const CUSTOM_MAP_MAX = 600;
const CUSTOM_MAP_MAX_CELLS = 300000;
const CUSTOM_KEEP_EDGE_MARGIN = 24;
const CUSTOM_KEEP_MIN_CENTER_DIST = 26;

const CUSTOM_KEEP_MIN_PAIR_DIST = 44;

function sanitizeCustomMapSpec(spec) {
    const src = (spec && typeof spec === "object") ? spec : {};
    let w = Number(src.width);
    let h = Number(src.height);
    if (!Number.isFinite(w)) w = 300;
    if (!Number.isFinite(h)) h = 300;
    w = Math.max(CUSTOM_MAP_MIN, Math.min(CUSTOM_MAP_MAX, Math.round(w / 2) * 2));
    h = Math.max(CUSTOM_MAP_MIN, Math.min(CUSTOM_MAP_MAX, Math.round(h / 2) * 2));
    if (w * h > CUSTOM_MAP_MAX_CELLS) {
        const scale = Math.sqrt(CUSTOM_MAP_MAX_CELLS / (w * h));
        w = Math.max(CUSTOM_MAP_MIN, Math.min(CUSTOM_MAP_MAX, Math.floor((w * scale) / 2) * 2));
        h = Math.max(CUSTOM_MAP_MIN, Math.min(CUSTOM_MAP_MAX, Math.floor((h * scale) / 2) * 2));
        while (w * h > CUSTOM_MAP_MAX_CELLS && (w > CUSTOM_MAP_MIN || h > CUSTOM_MAP_MIN)) {
            if (w >= h && w > CUSTOM_MAP_MIN) w -= 2;
            else if (h > CUSTOM_MAP_MIN) h -= 2;
            else break;
        }
    }

    const maxAbsX = Math.max(0, (w / 2) - CUSTOM_KEEP_EDGE_MARGIN);
    const maxAbsZ = Math.max(0, (h / 2) - CUSTOM_KEEP_EDGE_MARGIN);

    let rx = (src.redKeepX !== undefined && src.redKeepX !== null && src.redKeepX !== "") ? Number(src.redKeepX) : NaN;
    let rz = (src.redKeepZ !== undefined && src.redKeepZ !== null && src.redKeepZ !== "") ? Number(src.redKeepZ) : NaN;

    if (!Number.isFinite(rx) || !Number.isFinite(rz)) {
        if (w >= h) {
            rx = -Math.min(maxAbsX, Math.max(CUSTOM_KEEP_MIN_CENTER_DIST, Math.round((w / 2) - 50)));
            rz = 0;
        } else {
            rx = 0;
            rz = -Math.min(maxAbsZ, Math.max(CUSTOM_KEEP_MIN_CENTER_DIST, Math.round((h / 2) - 50)));
        }
    } else {
        rx = Math.max(-maxAbsX, Math.min(maxAbsX, Math.round(rx)));
        rz = Math.max(-maxAbsZ, Math.min(maxAbsZ, Math.round(rz)));
    }

    const dist = Math.hypot(rx, rz);
    if (dist < CUSTOM_KEEP_MIN_CENTER_DIST) {
        if (dist < 0.001) {
            if (w >= h) {
                rx = -Math.min(maxAbsX, CUSTOM_KEEP_MIN_CENTER_DIST);
                rz = 0;
            } else {
                rx = 0;
                rz = -Math.min(maxAbsZ, CUSTOM_KEEP_MIN_CENTER_DIST);
            }
        } else {
            const s = CUSTOM_KEEP_MIN_CENTER_DIST / dist;
            rx = Math.max(-maxAbsX, Math.min(maxAbsX, Math.round(rx * s)));
            rz = Math.max(-maxAbsZ, Math.min(maxAbsZ, Math.round(rz * s)));
            if (Math.hypot(rx, rz) < CUSTOM_KEEP_MIN_CENTER_DIST) {
                rx = -maxAbsX;
                rz = -maxAbsZ;
            }
        }
    }

    const hasSecondSlot = Boolean(
        src.hasSecondSlot ||
        (src.orangeKeepX !== undefined && src.orangeKeepX !== null && src.orangeKeepX !== "")
    );
    let ox = (src.orangeKeepX !== undefined && src.orangeKeepX !== null && src.orangeKeepX !== "") ? Number(src.orangeKeepX) : NaN;
    let oz = (src.orangeKeepZ !== undefined && src.orangeKeepZ !== null && src.orangeKeepZ !== "") ? Number(src.orangeKeepZ) : NaN;

    const clampX = (v) => Math.max(-maxAbsX, Math.min(maxAbsX, Math.round(v)));
    const clampZ = (v) => Math.max(-maxAbsZ, Math.min(maxAbsZ, Math.round(v)));
    const minPairDist = Math.max(24, Math.min(CUSTOM_KEEP_MIN_PAIR_DIST, Math.min(maxAbsX, maxAbsZ) * 0.9 || 24));
    const isOrangeValid = (cx, cz) => {
        const bx = rx === 0 ? 0 : -rx;
        const bz = rz === 0 ? 0 : -rz;
        return Math.hypot(cx, cz) >= CUSTOM_KEEP_MIN_CENTER_DIST &&
            Math.hypot(cx - rx, cz - rz) >= minPairDist &&
            Math.hypot(cx - bx, cz - bz) >= minPairDist;
    };

    if (!Number.isFinite(ox) || !Number.isFinite(oz)) {
        if (Math.abs(rz) >= 24 && isOrangeValid(rx, -rz)) {
            ox = rx;
            oz = -rz;
        } else {
            const stepX = rx <= 0 ? 55 : -55;
            const stepZ = rz <= 0 ? 55 : -55;
            const cands = [
                { x: clampX(rx), z: clampZ(rz === 0 ? Math.min(maxAbsZ, 55) : -rz) },
                { x: clampX(rx + stepX), z: clampZ(rz) },
                { x: clampX(-rx), z: clampZ(rz) },
                { x: clampX(rx), z: clampZ(rz + stepZ) },
                { x: clampX(rx), z: clampZ(rz - stepZ) },
                { x: clampX(-maxAbsX), z: clampZ(maxAbsZ) },
                { x: clampX(maxAbsX), z: clampZ(-maxAbsZ) }
            ];
            let picked = null;
            for (let ci = 0; ci < cands.length; ci++) {
                if (isOrangeValid(cands[ci].x, cands[ci].z)) { picked = cands[ci]; break; }
            }
            if (picked) { ox = picked.x; oz = picked.z; }
            else { ox = clampX(rx); oz = clampZ(rz === 0 ? maxAbsZ : -rz); }
        }
    } else {
        ox = clampX(ox);
        oz = clampZ(oz);
        if (!isOrangeValid(ox, oz)) {
            const bx = rx === 0 ? 0 : -rx;
            const bz = rz === 0 ? 0 : -rz;
            let best = null;
            let bestScore = Infinity;
            const steps = 12;
            const searchR = [minPairDist, minPairDist + 14, minPairDist + 30];
            for (let ri = 0; ri < searchR.length && !best; ri++) {
                for (let ai = 0; ai < steps; ai++) {
                    const ang = (ai / steps) * Math.PI * 2;
                    const cx = clampX(ox + Math.cos(ang) * searchR[ri]);
                    const cz = clampZ(oz + Math.sin(ang) * searchR[ri]);
                    if (isOrangeValid(cx, cz)) {
                        const d = Math.hypot(cx - ox, cz - oz);
                        if (d < bestScore) { bestScore = d; best = { x: cx, z: cz }; }
                    }
                }
            }
            if (best) {
                ox = best.x;
                oz = best.z;
            } else {
                const cands = [
                    { x: clampX(-maxAbsX), z: clampZ(maxAbsZ) },
                    { x: clampX(maxAbsX), z: clampZ(-maxAbsZ) },
                    { x: clampX(rx), z: clampZ(-rz) },
                    { x: clampX(-rx), z: clampZ(rz) }
                ];
                let fallback = cands[0];
                let fbScore = -1;
                for (let ci = 0; ci < cands.length; ci++) {
                    const s = Math.min(Math.hypot(cands[ci].x - rx, cands[ci].z - rz), Math.hypot(cands[ci].x - bx, cands[ci].z - bz));
                    if (s > fbScore) { fbScore = s; fallback = cands[ci]; }
                }
                ox = fallback.x;
                oz = fallback.z;
            }
        }
    }

    return { width: w, height: h, redKeepX: rx, redKeepZ: rz, orangeKeepX: ox, orangeKeepZ: oz, hasSecondSlot: hasSecondSlot };
}

function normalizeMapMode(mode) {
    if (typeof mode !== "string") return "standard";
    const m = mode.trim().toLowerCase();
    if (m === "custom" || m === "c") {
        return "custom";
    }
    if (m === "lane" || m === "corridor" || m === "500x100" || m === "long" || m === "long_corridor") {
        return "lane";
    }
    return "standard";
}

function formatMapCode(mode, seed, customSpec, is2v2) {
    const nm = normalizeMapMode(mode);
    const seedStr = String(seed !== undefined && seed !== null ? seed : DEFAULT_MATCH_SEED);
    if (nm === "custom") {
        const fallbackSpec = (typeof window !== "undefined" && window.__currentCustomMapSpec) ? window.__currentCustomMapSpec : null;
        const s = sanitizeCustomMapSpec(customSpec || fallbackSpec);
        const includeSecond = (is2v2 !== undefined) ? Boolean(is2v2) : Boolean(s.hasSecondSlot || (typeof window !== "undefined" && window.__mapPreviewIs2v2));
        if (includeSecond) {
            return `CUSTOM-${s.width}x${s.height}-${s.redKeepX}_${s.redKeepZ}-${s.orangeKeepX}_${s.orangeKeepZ}-${seedStr}`;
        }
        return `CUSTOM-${s.width}x${s.height}-${s.redKeepX}_${s.redKeepZ}-${seedStr}`;
    }
    const prefix = nm === "lane" ? "LANE" : "STD";
    return prefix + "-" + seedStr;
}

function parseMapCode(rawInput, fallbackMode, fallbackCustomSpec) {
    const defMode = normalizeMapMode(fallbackMode);
    const defCustom = (fallbackCustomSpec || (typeof window !== "undefined" && window.__currentCustomMapSpec) || null);
    if (rawInput === undefined || rawInput === null) {
        return { mode: defMode, seed: generateRandomSeed(), isCustom: false, customSpec: defMode === "custom" ? sanitizeCustomMapSpec(defCustom) : null };
    }
    const trimmed = String(rawInput).trim();
    if (!trimmed) {
        return { mode: defMode, seed: generateRandomSeed(), isCustom: false, customSpec: defMode === "custom" ? sanitizeCustomMapSpec(defCustom) : null };
    }
    // 2v2 full custom format: CUSTOM-<W>x<H>-<rx>_<rz>-<ox>_<oz>-<seed>
    const full2v2Match = trimmed.match(/^CUSTOM-(\d+)x(\d+)-(-?\d+)_(-?\d+)-(-?\d+)_(-?\d+)-(.+)$/i);
    if (full2v2Match) {
        const spec = sanitizeCustomMapSpec({
            width: parseInt(full2v2Match[1], 10),
            height: parseInt(full2v2Match[2], 10),
            redKeepX: parseInt(full2v2Match[3], 10),
            redKeepZ: parseInt(full2v2Match[4], 10),
            orangeKeepX: parseInt(full2v2Match[5], 10),
            orangeKeepZ: parseInt(full2v2Match[6], 10),
            hasSecondSlot: true
        });
        const rem = full2v2Match[7].trim();
        if (!rem || rem.toLowerCase() === "random") {
            return { mode: "custom", seed: generateRandomSeed(), isCustom: false, customSpec: spec, is2v2: true };
        }
        return { mode: "custom", seed: rem, isCustom: true, customSpec: spec, is2v2: true };
    }
    // Full custom format: CUSTOM-<W>x<H>-<rx>_<rz>-<seed>
    const fullCustomMatch = trimmed.match(/^CUSTOM-(\d+)x(\d+)-(-?\d+)_(-?\d+)-(.+)$/i);
    if (fullCustomMatch) {
        const spec = sanitizeCustomMapSpec({
            width: parseInt(fullCustomMatch[1], 10),
            height: parseInt(fullCustomMatch[2], 10),
            redKeepX: parseInt(fullCustomMatch[3], 10),
            redKeepZ: parseInt(fullCustomMatch[4], 10),
            hasSecondSlot: false
        });
        const rem = fullCustomMatch[5].trim();
        if (!rem || rem.toLowerCase() === "random") {
            return { mode: "custom", seed: generateRandomSeed(), isCustom: false, customSpec: spec };
        }
        return { mode: "custom", seed: rem, isCustom: true, customSpec: spec };
    }
    // Shorthand custom format: CUSTOM-<W>x<H>-<seed>
    const shortCustomMatch = trimmed.match(/^CUSTOM-(\d+)x(\d+)-(.+)$/i);
    if (shortCustomMatch) {
        const spec = sanitizeCustomMapSpec({
            width: parseInt(shortCustomMatch[1], 10),
            height: parseInt(shortCustomMatch[2], 10)
        });
        const rem = shortCustomMatch[3].trim();
        if (!rem || rem.toLowerCase() === "random") {
            return { mode: "custom", seed: generateRandomSeed(), isCustom: false, customSpec: spec };
        }
        return { mode: "custom", seed: rem, isCustom: true, customSpec: spec };
    }
    const upper = trimmed.toUpperCase();
    if (upper === "CUSTOM" || upper === "CUSTOM-") {
        return { mode: "custom", seed: generateRandomSeed(), isCustom: false, customSpec: sanitizeCustomMapSpec(defCustom) };
    }
    const lanePrefixes = ["LANE-", "CORRIDOR-", "500X100-"];
    for (let i = 0; i < lanePrefixes.length; i++) {
        const p = lanePrefixes[i];
        if (upper.startsWith(p)) {
            const rem = trimmed.slice(p.length).trim();
            if (!rem || rem.toLowerCase() === "random") {
                return { mode: "lane", seed: generateRandomSeed(), isCustom: false, customSpec: null };
            }
            return { mode: "lane", seed: rem, isCustom: true, customSpec: null };
        }
    }
    const stdPrefixes = ["STD-", "STANDARD-", "300X300-"];
    for (let i = 0; i < stdPrefixes.length; i++) {
        const p = stdPrefixes[i];
        if (upper.startsWith(p)) {
            const rem = trimmed.slice(p.length).trim();
            if (!rem || rem.toLowerCase() === "random") {
                return { mode: "standard", seed: generateRandomSeed(), isCustom: false, customSpec: null };
            }
            return { mode: "standard", seed: rem, isCustom: true, customSpec: null };
        }
    }
    if (trimmed.toLowerCase() === "random") {
        return { mode: defMode, seed: generateRandomSeed(), isCustom: false, customSpec: defMode === "custom" ? sanitizeCustomMapSpec(defCustom) : null };
    }
    return { mode: defMode, seed: trimmed, isCustom: true, customSpec: defMode === "custom" ? sanitizeCustomMapSpec(defCustom) : null };
}

function resolveInitialMatchSeed() {
    let raw = null;
    let rawMap = null;
    let urlCustom = null;
    if (typeof window !== "undefined") {
        if (window.__INITIAL_MAP_MODE !== undefined && window.__INITIAL_MAP_MODE !== null && window.__INITIAL_MAP_MODE !== "") {
            rawMap = String(window.__INITIAL_MAP_MODE);
        }
        if (window.__INITIAL_CUSTOM_MAP && typeof window.__INITIAL_CUSTOM_MAP === "object") {
            urlCustom = sanitizeCustomMapSpec(window.__INITIAL_CUSTOM_MAP);
        }
        if (window.__INITIAL_MATCH_SEED !== undefined && window.__INITIAL_MATCH_SEED !== null && window.__INITIAL_MATCH_SEED !== "") {
            const parsed = parseMapCode(window.__INITIAL_MATCH_SEED, rawMap || "standard", urlCustom);
            window.__INITIAL_MAP_MODE = parsed.mode;
            if (parsed.customSpec) window.__INITIAL_CUSTOM_MAP = parsed.customSpec;
            return { seed: parsed.seed, locked: true, mode: parsed.mode, customSpec: parsed.customSpec };
        }
        if (window.location && typeof window.location.search === "string") {
            const params = new URLSearchParams(window.location.search);
            const qMap = params.get("map");
            if (qMap !== null && qMap !== "") {
                rawMap = qMap;
            }
            const qw = params.get("w");
            const qh = params.get("h");
            if (qw !== null || qh !== null) {
                urlCustom = sanitizeCustomMapSpec({
                    width: qw !== null ? parseInt(qw, 10) : undefined,
                    height: qh !== null ? parseInt(qh, 10) : undefined,
                    redKeepX: params.get("kx") !== null ? parseInt(params.get("kx"), 10) : undefined,
                    redKeepZ: params.get("kz") !== null ? parseInt(params.get("kz"), 10) : undefined
                });
            }
            const qSeed = params.get("seed");
            if (qSeed !== null && qSeed !== "") {
                raw = qSeed;
            }
        }
    }
    const baseMode = normalizeMapMode(rawMap || "standard");
    if (raw === null) {
        if (typeof window !== "undefined") {
            window.__INITIAL_MAP_MODE = baseMode;
            if (baseMode === "custom" && urlCustom) window.__INITIAL_CUSTOM_MAP = urlCustom;
        }
        return { seed: generateRandomSeed(), locked: false, mode: baseMode, customSpec: baseMode === "custom" ? sanitizeCustomMapSpec(urlCustom) : null };
    }
    const parsed = parseMapCode(raw, baseMode, urlCustom);
    if (typeof window !== "undefined") {
        window.__INITIAL_MAP_MODE = parsed.mode;
        if (parsed.customSpec) window.__INITIAL_CUSTOM_MAP = parsed.customSpec;
    }
    return { seed: parsed.seed, locked: parsed.isCustom, mode: parsed.mode, customSpec: parsed.customSpec };
}

const GameRNG = (function() {
    const initial = resolveInitialMatchSeed();
    let matchSeed = initial.seed;
    let seedLocked = initial.locked;
    const streams = {
        terrain: createSeededRNG(matchSeed, "terrain"),
        deposits: createSeededRNG(matchSeed, "deposits"),
        forest: createSeededRNG(matchSeed, "forest"),
        sim: createSeededRNG(matchSeed, "sim"),
        names: createSeededRNG(matchSeed, "names"),
        vfx: createSeededRNG(matchSeed, "vfx")
    };

    function getSeed() {
        return matchSeed;
    }

    function isSeedLocked() {
        return seedLocked;
    }

    function setSeed(seed, locked) {
        matchSeed = String(seed);
        seedLocked = (locked !== false);
        Object.keys(streams).forEach(name => {
            streams[name].reset(matchSeed);
        });
    }

    function newRandomSeed() {
        const nextSeed = generateRandomSeed(matchSeed);
        setSeed(nextSeed, false);
        return nextSeed;
    }

    function resetStream(name) {
        if (streams[name]) {
            streams[name].reset(matchSeed);
        }
    }

    function resetSimulation() {
        streams.sim.reset(matchSeed);
        streams.names.reset(matchSeed);
        streams.vfx.reset(matchSeed);
    }

    function getSnapshot() {
        const streamStates = {};
        Object.keys(streams).forEach(name => {
            streamStates[name] = streams[name].getState();
        });
        return {
            seed: matchSeed,
            streams: streamStates
        };
    }

    function loadSnapshot(snapshot) {
        if (!snapshot) return;
        if (snapshot.seed !== undefined && snapshot.seed !== null) {
            matchSeed = String(snapshot.seed);
        }
        if (snapshot.streams) {
            Object.keys(streams).forEach(name => {
                if (snapshot.streams[name]) {
                    streams[name].setState(snapshot.streams[name]);
                }
            });
        }
    }

    function getSimChecksum() {
        return streams.sim.getChecksum();
    }

    return {
        terrain: streams.terrain,
        deposits: streams.deposits,
        forest: streams.forest,
        sim: streams.sim,
        names: streams.names,
        vfx: streams.vfx,
        getSeed: getSeed,
        isSeedLocked: isSeedLocked,
        setSeed: setSeed,
        newRandomSeed: newRandomSeed,
        generateRandomSeed: generateRandomSeed,
        resetStream: resetStream,
        resetSimulation: resetSimulation,
        getSnapshot: getSnapshot,
        loadSnapshot: loadSnapshot,
        getSimChecksum: getSimChecksum,
        normalizeMapMode: normalizeMapMode,
        sanitizeCustomMapSpec: sanitizeCustomMapSpec,
        formatMapCode: formatMapCode,
        parseMapCode: parseMapCode
    };
})();

if (typeof window !== "undefined") {
    window.GameRNG = GameRNG;
    window.normalizeMapMode = normalizeMapMode;
    window.sanitizeCustomMapSpec = sanitizeCustomMapSpec;
    window.formatMapCode = formatMapCode;
    window.parseMapCode = parseMapCode;
}
