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

function resolveInitialMatchSeed() {
    let raw = null;
    if (typeof window !== "undefined") {
        if (window.__INITIAL_MATCH_SEED !== undefined && window.__INITIAL_MATCH_SEED !== null && window.__INITIAL_MATCH_SEED !== "") {
            return { seed: String(window.__INITIAL_MATCH_SEED), locked: true };
        }
        if (window.location && typeof window.location.search === "string") {
            const params = new URLSearchParams(window.location.search);
            const qSeed = params.get("seed");
            if (qSeed !== null && qSeed !== "") {
                raw = qSeed;
            }
        }
    }
    if (raw === null) {
        return { seed: generateRandomSeed(), locked: false };
    }
    if (raw.toLowerCase() === "random") {
        return { seed: generateRandomSeed(), locked: false };
    }
    return { seed: String(raw), locked: true };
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
        getSimChecksum: getSimChecksum
    };
})();

if (typeof window !== "undefined") {
    window.GameRNG = GameRNG;
}
