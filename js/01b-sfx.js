// ==========================================
// HYBRID MODDABLE SFX ENGINE (Web Audio + sfx/ File Overrides)
// ==========================================
// Strictly presentation-only: uses a private local PRNG and never touches
// GameRNG streams, ensuring PvP lockstep determinism stays untouched.
(function() {
    "use strict";

    // --- PRIVATE LOCAL PRNG (xorshift32) ---
    let _rngState = ((Date.now() ^ 0x9e3779b9) >>> 0) || 0x12345678;
    function _sfxRand() {
        let x = _rngState;
        x ^= (x << 13);
        x ^= (x >>> 17);
        x ^= (x << 5);
        _rngState = (x >>> 0) || 0x12345678;
        return (_rngState >>> 0) / 4294967296;
    }
    function _randRange(min, max) {
        return min + (max - min) * _sfxRand();
    }
    function _clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    // --- VOLUME PERSISTENCE ---
    const VOL_STORAGE_KEY = "setting_sfx_volume";
    let _sfxVolume = 0.65;
    try {
        const saved = localStorage.getItem(VOL_STORAGE_KEY);
        if (saved !== null && saved !== "") {
            const parsed = parseFloat(saved);
            if (!Number.isNaN(parsed)) _sfxVolume = _clamp(parsed, 0, 1);
        }
    } catch (_) {}
    window.sfxVolume = _sfxVolume;

    // --- SOUND DEFINITIONS (24 IDs) ---
    const SFX_DEFS = {
        // UI / Orders (non-spatial, allowed while paused / on start screen)
        ui_click:          { volume: 0.42, cooldownMs: 45,  maxVoices: 3, maxDist: 0,   pitchMin: 0.96, pitchMax: 1.05, spatial: false, ui: true },
        ui_error:          { volume: 0.48, cooldownMs: 110, maxVoices: 2, maxDist: 0,   pitchMin: 0.97, pitchMax: 1.03, spatial: false, ui: true },
        order_move:        { volume: 0.22, cooldownMs: 140, maxVoices: 1, maxDist: 0,   pitchMin: 0.94, pitchMax: 1.06, spatial: false, ui: true },
        order_attack:      { volume: 0.48, cooldownMs: 80,  maxVoices: 2, maxDist: 0,   pitchMin: 0.95, pitchMax: 1.05, spatial: false, ui: true },
        coin:              { volume: 0.46, cooldownMs: 65,  maxVoices: 3, maxDist: 0,   pitchMin: 0.96, pitchMax: 1.08, spatial: false, ui: true },
        ready_chime:       { volume: 0.44, cooldownMs: 80,  maxVoices: 2, maxDist: 0,   pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: true },
        countdown_3:       { volume: 0.54, cooldownMs: 120, maxVoices: 2, maxDist: 0,   pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: true },
        countdown_2:       { volume: 0.56, cooldownMs: 120, maxVoices: 2, maxDist: 0,   pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: true },
        countdown_1:       { volume: 0.58, cooldownMs: 120, maxVoices: 2, maxDist: 0,   pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: true },
        countdown_go:      { volume: 0.66, cooldownMs: 200, maxVoices: 2, maxDist: 0,   pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: true },

        // Alerts / Game Over (non-spatial)
        wave_horn:         { volume: 0.62, cooldownMs: 1500, maxVoices: 1, maxDist: 0,  pitchMin: 0.98, pitchMax: 1.02, spatial: false, ui: false },
        victory:           { volume: 0.68, cooldownMs: 800,  maxVoices: 1, maxDist: 0,  pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: false, allowGameOver: true },
        defeat:            { volume: 0.64, cooldownMs: 800,  maxVoices: 1, maxDist: 0,  pitchMin: 1.0,  pitchMax: 1.0,  spatial: false, ui: false, allowGameOver: true },

        // Building (spatial)
        build_place:       { volume: 0.50, cooldownMs: 75,  maxVoices: 3, maxDist: 90,  pitchMin: 0.94, pitchMax: 1.07, spatial: true, ui: false },
        build_complete:    { volume: 0.52, cooldownMs: 160, maxVoices: 3, maxDist: 85,  pitchMin: 0.95, pitchMax: 1.05, spatial: true, ui: false },
        building_collapse: { volume: 0.72, cooldownMs: 140, maxVoices: 3, maxDist: 110, pitchMin: 0.88, pitchMax: 1.04, spatial: true, ui: false },

        // Training (spatial)
        unit_trained:      { volume: 0.46, cooldownMs: 220, maxVoices: 2, maxDist: 95,  pitchMin: 0.96, pitchMax: 1.05, spatial: true, ui: false },
        siege_trained:     { volume: 0.58, cooldownMs: 260, maxVoices: 2, maxDist: 95,  pitchMin: 0.95, pitchMax: 1.04, spatial: true, ui: false },

        // Economy (spatial, quiet close-range)
        chop_wood:         { volume: 0.28, cooldownMs: 240, maxVoices: 2, maxDist: 42,  pitchMin: 0.90, pitchMax: 1.12, spatial: true, ui: false },
        mine_hit:          { volume: 0.25, cooldownMs: 280, maxVoices: 2, maxDist: 42,  pitchMin: 0.92, pitchMax: 1.14, spatial: true, ui: false },

        // Combat (spatial)
        melee_clash:       { volume: 0.42, cooldownMs: 75,  maxVoices: 4, maxDist: 65,  pitchMin: 0.88, pitchMax: 1.16, spatial: true, ui: false },
        melee_heavy:       { volume: 0.50, cooldownMs: 85,  maxVoices: 4, maxDist: 68,  pitchMin: 0.88, pitchMax: 1.10, spatial: true, ui: false },
        bow_shoot:         { volume: 0.34, cooldownMs: 65,  maxVoices: 4, maxDist: 68,  pitchMin: 0.92, pitchMax: 1.12, spatial: true, ui: false },
        crossbow_shoot:    { volume: 0.42, cooldownMs: 75,  maxVoices: 4, maxDist: 72,  pitchMin: 0.92, pitchMax: 1.08, spatial: true, ui: false },
        arrow_hit:         { volume: 0.32, cooldownMs: 70,  maxVoices: 4, maxDist: 60,  pitchMin: 0.90, pitchMax: 1.15, spatial: true, ui: false },
        unit_death:        { volume: 0.30, cooldownMs: 120, maxVoices: 3, maxDist: 55,  pitchMin: 0.86, pitchMax: 1.14, spatial: true, ui: false },

        // Siege (spatial)
        siege_launch:      { volume: 0.56, cooldownMs: 120, maxVoices: 3, maxDist: 95,  pitchMin: 0.90, pitchMax: 1.06, spatial: true, ui: false },
        siege_impact:      { volume: 0.78, cooldownMs: 110, maxVoices: 4, maxDist: 115, pitchMin: 0.86, pitchMax: 1.05, spatial: true, ui: false },
        ram_hit:           { volume: 0.68, cooldownMs: 120, maxVoices: 3, maxDist: 90,  pitchMin: 0.90, pitchMax: 1.06, spatial: true, ui: false }
    };

    // --- AUDIO CONTEXT & BUS ---
    let _ctx = null;
    let _masterGain = null;
    let _compressor = null;
    let _whiteNoiseBuf = null;
    let _pinkNoiseBuf = null;
    let _unlocked = false;

    const MAX_GLOBAL_VOICES = 24;
    let _globalVoices = 0;
    const _voiceCounts = {};
    const _lastPlayedMs = {};
    let _lastUiSfxTime = -9999;

    // --- CUSTOM OVERRIDES ---
    let _manifestBasePath = "sfx/";
    const _overrides = {}; // id -> { files: [], volume?, pitchMin?, pitchMax?, cooldownMs?, maxVoices?, maxDist?, spatial? }
    const _bufferCache = new Map(); // url -> AudioBuffer | "loading" | "failed"
    const _audioElPool = new Map(); // url -> HTMLAudioElement[]
    const _failedElUrls = new Set();

    function _isFileProtocol() {
        return typeof location !== "undefined" && location.protocol === "file:";
    }

    function _buildNoiseBuffers(ctx) {
        const len = Math.max(1, Math.floor(ctx.sampleRate * 1.0));
        const white = ctx.createBuffer(1, len, ctx.sampleRate);
        const wData = white.getChannelData(0);
        for (let i = 0; i < len; i++) {
            wData[i] = _sfxRand() * 2 - 1;
        }
        _whiteNoiseBuf = white;

        const pink = ctx.createBuffer(1, len, ctx.sampleRate);
        const pData = pink.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
            const w = _sfxRand() * 2 - 1;
            b0 = 0.99886 * b0 + w * 0.0555179;
            b1 = 0.99332 * b1 + w * 0.0750759;
            b2 = 0.96900 * b2 + w * 0.1538520;
            b3 = 0.86650 * b3 + w * 0.3104856;
            b4 = 0.55000 * b4 + w * 0.5329522;
            b5 = -0.7616 * b5 - w * 0.0168980;
            pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
            b6 = w * 0.115926;
        }
        _pinkNoiseBuf = pink;
    }

    function _ensureContext() {
        if (!_ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            try {
                _ctx = new AC();
                _masterGain = _ctx.createGain();
                _masterGain.gain.value = _sfxVolume;
                _compressor = _ctx.createDynamicsCompressor();
                _compressor.threshold.value = -14;
                _compressor.knee.value = 18;
                _compressor.ratio.value = 6;
                _compressor.attack.value = 0.004;
                _compressor.release.value = 0.15;
                _masterGain.connect(_compressor);
                _compressor.connect(_ctx.destination);
                _buildNoiseBuffers(_ctx);
            } catch (_) {
                _ctx = null;
                return null;
            }
        }
        if (_ctx.state === "suspended") {
            _ctx.resume().catch(() => {});
        }
        return _ctx;
    }

    function _unlockAudio() {
        if (!_unlocked) {
            _unlocked = true;
            _ensureContext();
        } else if (_ctx && _ctx.state === "suspended") {
            _ctx.resume().catch(() => {});
        }
    }

    if (typeof window !== "undefined") {
        const unlockEvents = ["pointerdown", "keydown", "click"];
        for (let i = 0; i < unlockEvents.length; i++) {
            window.addEventListener(unlockEvents[i], _unlockAudio, { passive: true });
        }
    }

    // --- VOICE TRACKING HELPERS ---
    function _acquireVoice(id) {
        _globalVoices++;
        _voiceCounts[id] = (_voiceCounts[id] || 0) + 1;
        let released = false;
        return function release() {
            if (released) return;
            released = true;
            _globalVoices = Math.max(0, _globalVoices - 1);
            _voiceCounts[id] = Math.max(0, (_voiceCounts[id] || 1) - 1);
        };
    }

    function _createOutBus(ctx, gainVal, panVal) {
        const g = ctx.createGain();
        g.gain.value = _clamp(gainVal, 0, 2.0);
        if (typeof ctx.createStereoPanner === "function" && Math.abs(panVal) > 0.005) {
            const p = ctx.createStereoPanner();
            p.pan.value = _clamp(panVal, -0.85, 0.85);
            g.connect(p);
            p.connect(_masterGain);
        } else {
            g.connect(_masterGain);
        }
        return g;
    }

    function _playTone(ctx, dest, opts) {
        const t0 = opts.t !== undefined ? opts.t : ctx.currentTime;
        const dur = Math.max(0.01, opts.dur || 0.12);
        const osc = ctx.createOscillator();
        osc.type = opts.type || "triangle";
        const f0 = Math.max(20, opts.f0 || 440);
        osc.frequency.setValueAtTime(f0, t0);
        if (opts.f1 !== undefined) {
            const f1 = Math.max(20, opts.f1);
            if (opts.expFreq === false) osc.frequency.linearRampToValueAtTime(f1, t0 + dur);
            else osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
        }

        const env = ctx.createGain();
        const peak = Math.max(0.0005, opts.gain !== undefined ? opts.gain : 0.4);
        const atk = Math.min(dur * 0.45, opts.attack !== undefined ? opts.attack : 0.004);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + atk);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        let chain = osc;
        if (opts.filterType) {
            const flt = ctx.createBiquadFilter();
            flt.type = opts.filterType;
            flt.frequency.setValueAtTime(Math.max(40, opts.filterFreq || 1200), t0);
            if (opts.filterEnd !== undefined) {
                flt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.filterEnd), t0 + dur);
            }
            if (opts.q !== undefined) flt.Q.value = opts.q;
            chain.connect(flt);
            chain = flt;
        }
        chain.connect(env);
        env.connect(dest);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
        return osc;
    }

    function _playNoise(ctx, dest, opts) {
        const buf = opts.pink ? _pinkNoiseBuf : _whiteNoiseBuf;
        if (!buf) return null;
        const t0 = opts.t !== undefined ? opts.t : ctx.currentTime;
        const dur = Math.max(0.01, opts.dur || 0.12);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const offsetMax = Math.max(0, buf.duration - dur - 0.01);
        const offset = offsetMax > 0 ? _sfxRand() * offsetMax : 0;

        const env = ctx.createGain();
        const peak = Math.max(0.0005, opts.gain !== undefined ? opts.gain : 0.35);
        const atk = Math.min(dur * 0.45, opts.attack !== undefined ? opts.attack : 0.003);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + atk);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        let chain = src;
        if (opts.filterType) {
            const flt = ctx.createBiquadFilter();
            flt.type = opts.filterType;
            flt.frequency.setValueAtTime(Math.max(40, opts.filterFreq || 1500), t0);
            if (opts.filterEnd !== undefined) {
                flt.frequency.exponentialRampToValueAtTime(Math.max(40, opts.filterEnd), t0 + dur);
            }
            if (opts.q !== undefined) flt.Q.value = opts.q;
            chain.connect(flt);
            chain = flt;
        }
        chain.connect(env);
        env.connect(dest);
        src.start(t0, offset, dur + 0.02);
        src.stop(t0 + dur + 0.03);
        return src;
    }

    // --- PROCEDURAL SYNTHS (ALL 24 IDs) ---
    // Each returns the primary/longest AudioScheduledSourceNode so release() fires on ended.
    const SYNTHS = {
        ui_click(ctx, out, p) {
            _playNoise(ctx, out, { dur: 0.022, gain: 0.22, filterType: "bandpass", filterFreq: 2600 * p, q: 2.2 });
            return _playTone(ctx, out, { type: "triangle", f0: 760 * p, f1: 520 * p, dur: 0.045, gain: 0.22, attack: 0.002 });
        },
        ui_error(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 210 * p, f1: 180 * p, dur: 0.095, gain: 0.36, filterType: "lowpass", filterFreq: 680 });
            return _playTone(ctx, out, { t: t + 0.085, type: "triangle", f0: 158 * p, f1: 122 * p, dur: 0.14, gain: 0.36, filterType: "lowpass", filterFreq: 540 });
        },
        order_move(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.028, gain: 0.18, filterType: "bandpass", filterFreq: 900 * p, q: 1.1 });
            return _playTone(ctx, out, { t, type: "sine", f0: 210 * p, f1: 145 * p, dur: 0.048, gain: 0.22, attack: 0.004, filterType: "lowpass", filterFreq: 600 });
        },
        order_attack(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, dur: 0.05, gain: 0.26, filterType: "highpass", filterFreq: 2100 * p });
            _playTone(ctx, out, { t, type: "sawtooth", f0: 240 * p, f1: 150 * p, dur: 0.12, gain: 0.22, filterType: "lowpass", filterFreq: 950, filterEnd: 420 });
            return _playTone(ctx, out, { t: t + 0.025, type: "triangle", f0: 540 * p, f1: 310 * p, dur: 0.11, gain: 0.24 });
        },
        coin(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "sine", f0: 1320 * p, f1: 1320 * p, dur: 0.11, gain: 0.26, attack: 0.002 });
            _playTone(ctx, out, { t: t + 0.055, type: "sine", f0: 1760 * p, f1: 1760 * p, dur: 0.20, gain: 0.24, attack: 0.002 });
            return _playTone(ctx, out, { t: t + 0.055, type: "triangle", f0: 2640 * p, f1: 2620 * p, dur: 0.14, gain: 0.08, attack: 0.002 });
        },
        ready_chime(ctx, out) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "sine", f0: 523.25, f1: 523.25, dur: 0.18, gain: 0.28, attack: 0.008 });
            _playTone(ctx, out, { t: t + 0.075, type: "sine", f0: 659.25, f1: 659.25, dur: 0.28, gain: 0.30, attack: 0.008 });
            return _playTone(ctx, out, { t: t + 0.075, type: "triangle", f0: 1318.5, f1: 1318.5, dur: 0.18, gain: 0.08, attack: 0.006 });
        },
        countdown_3(ctx, out) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 1046.5, f1: 1046.5, dur: 0.20, gain: 0.10, attack: 0.006, filterType: "lowpass", filterFreq: 2600 });
            return _playTone(ctx, out, { t, type: "sine", f0: 523.25, f1: 523.25, dur: 0.32, gain: 0.38, attack: 0.008 });
        },
        countdown_2(ctx, out) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 1174.66, f1: 1174.66, dur: 0.20, gain: 0.11, attack: 0.006, filterType: "lowpass", filterFreq: 2800 });
            return _playTone(ctx, out, { t, type: "sine", f0: 587.33, f1: 587.33, dur: 0.32, gain: 0.40, attack: 0.008 });
        },
        countdown_1(ctx, out) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 1318.5, f1: 1318.5, dur: 0.24, gain: 0.12, attack: 0.006, filterType: "lowpass", filterFreq: 3000 });
            return _playTone(ctx, out, { t, type: "sine", f0: 659.25, f1: 659.25, dur: 0.36, gain: 0.42, attack: 0.008 });
        },
        countdown_go(ctx, out) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 523.25, f1: 523.25, dur: 0.62, gain: 0.24, attack: 0.01, filterType: "lowpass", filterFreq: 2400 });
            _playTone(ctx, out, { t, type: "triangle", f0: 659.25, f1: 659.25, dur: 0.64, gain: 0.24, attack: 0.012, filterType: "lowpass", filterFreq: 2600 });
            _playTone(ctx, out, { t, type: "triangle", f0: 783.99, f1: 783.99, dur: 0.66, gain: 0.26, attack: 0.015, filterType: "lowpass", filterFreq: 2800 });
            return _playTone(ctx, out, { t: t + 0.02, type: "sine", f0: 1046.5, f1: 1046.5, dur: 0.68, gain: 0.32, attack: 0.012 });
        },
        wave_horn(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "sawtooth", f0: 146 * p, f1: 155 * p, dur: 0.92, gain: 0.28, attack: 0.12, filterType: "lowpass", filterFreq: 420, filterEnd: 680 });
            _playTone(ctx, out, { t: t + 0.02, type: "sawtooth", f0: 220 * p, f1: 224 * p, dur: 0.88, gain: 0.18, attack: 0.14, filterType: "lowpass", filterFreq: 560, filterEnd: 780 });
            return _playTone(ctx, out, { t: t + 0.05, type: "triangle", f0: 110 * p, f1: 108 * p, dur: 1.05, gain: 0.26, attack: 0.15, filterType: "lowpass", filterFreq: 320 });
        },
        victory(ctx, out) {
            const t = ctx.currentTime;
            const notes = [261.63, 329.63, 392.0, 523.25];
            let last = null;
            for (let i = 0; i < notes.length; i++) {
                const start = t + i * 0.13;
                const dur = i === notes.length - 1 ? 0.95 : 0.34;
                _playTone(ctx, out, { t: start, type: "triangle", f0: notes[i], dur, gain: 0.30, attack: 0.02, filterType: "lowpass", filterFreq: 1800 });
                last = _playTone(ctx, out, { t: start, type: "sawtooth", f0: notes[i] * 0.5, dur, gain: 0.12, attack: 0.03, filterType: "lowpass", filterFreq: 780 });
            }
            return last;
        },
        defeat(ctx, out) {
            const t = ctx.currentTime;
            const notes = [220.0, 196.0, 174.61, 130.81];
            let last = null;
            for (let i = 0; i < notes.length; i++) {
                const start = t + i * 0.18;
                const dur = i === notes.length - 1 ? 1.05 : 0.40;
                _playTone(ctx, out, { t: start, type: "triangle", f0: notes[i], dur, gain: 0.28, attack: 0.03, filterType: "lowpass", filterFreq: 860 });
                last = _playTone(ctx, out, { t: start, type: "sawtooth", f0: notes[i] * 0.5, dur, gain: 0.11, attack: 0.04, filterType: "lowpass", filterFreq: 420 });
            }
            return last;
        },
        build_place(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.09, gain: 0.36, filterType: "lowpass", filterFreq: 950 * p, filterEnd: 320 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 165 * p, f1: 72 * p, dur: 0.12, gain: 0.42, attack: 0.004 });
        },
        build_complete(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 392 * p, dur: 0.18, gain: 0.26, attack: 0.01 });
            _playTone(ctx, out, { t: t + 0.09, type: "triangle", f0: 523.25 * p, dur: 0.26, gain: 0.28, attack: 0.01 });
            _playNoise(ctx, out, { t, dur: 0.06, gain: 0.18, filterType: "bandpass", filterFreq: 1400 * p, q: 1.5 });
            return _playTone(ctx, out, { t: t + 0.16, type: "sine", f0: 659.25 * p, dur: 0.34, gain: 0.22, attack: 0.01 });
        },
        building_collapse(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.62, gain: 0.62, attack: 0.01, filterType: "lowpass", filterFreq: 900 * p, filterEnd: 160 });
            _playNoise(ctx, out, { t: t + 0.04, dur: 0.42, gain: 0.30, filterType: "bandpass", filterFreq: 480 * p, filterEnd: 190, q: 0.8 });
            return _playTone(ctx, out, { t, type: "sine", f0: 95 * p, f1: 34 * p, dur: 0.48, gain: 0.56, attack: 0.008 });
        },
        unit_trained(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 330 * p, dur: 0.16, gain: 0.26, attack: 0.015, filterType: "lowpass", filterFreq: 1400 });
            return _playTone(ctx, out, { t: t + 0.09, type: "triangle", f0: 440 * p, dur: 0.32, gain: 0.28, attack: 0.02, filterType: "lowpass", filterFreq: 1600 });
        },
        siege_trained(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "sawtooth", f0: 130 * p, f1: 128 * p, dur: 0.34, gain: 0.24, attack: 0.04, filterType: "lowpass", filterFreq: 520 });
            _playTone(ctx, out, { t: t + 0.12, type: "triangle", f0: 196 * p, dur: 0.42, gain: 0.26, attack: 0.03, filterType: "lowpass", filterFreq: 760 });
            return _playNoise(ctx, out, { t, pink: true, dur: 0.18, gain: 0.26, filterType: "lowpass", filterFreq: 680 * p });
        },
        chop_wood(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.055, gain: 0.36, filterType: "bandpass", filterFreq: 760 * p, q: 1.5 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 210 * p, f1: 88 * p, dur: 0.075, gain: 0.34, attack: 0.002 });
        },
        mine_hit(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, dur: 0.035, gain: 0.24, filterType: "highpass", filterFreq: 2800 * p });
            _playTone(ctx, out, { t, type: "sine", f0: 1850 * p, f1: 1620 * p, dur: 0.12, gain: 0.22, attack: 0.002 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 980 * p, f1: 890 * p, dur: 0.09, gain: 0.16, attack: 0.002 });
        },
        melee_clash(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, dur: 0.065, gain: 0.30, filterType: "bandpass", filterFreq: 2900 * p, filterEnd: 1400 * p, q: 2.0 });
            _playTone(ctx, out, { t, type: "triangle", f0: 1450 * p, f1: 720 * p, dur: 0.08, gain: 0.22, attack: 0.001 });
            return _playTone(ctx, out, { t, type: "sine", f0: 260 * p, f1: 120 * p, dur: 0.06, gain: 0.16, attack: 0.002 });
        },
        melee_heavy(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.11, gain: 0.42, filterType: "bandpass", filterFreq: 1100 * p, filterEnd: 420 * p, q: 1.2 });
            _playTone(ctx, out, { t, type: "triangle", f0: 175 * p, f1: 68 * p, dur: 0.13, gain: 0.44, attack: 0.003 });
            return _playNoise(ctx, out, { t, dur: 0.05, gain: 0.22, filterType: "highpass", filterFreq: 2200 * p });
        },
        bow_shoot(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, dur: 0.085, gain: 0.26, filterType: "bandpass", filterFreq: 2400 * p, filterEnd: 900 * p, q: 1.3 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 290 * p, f1: 135 * p, dur: 0.09, gain: 0.24, attack: 0.002 });
        },
        crossbow_shoot(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, dur: 0.06, gain: 0.36, filterType: "highpass", filterFreq: 1700 * p });
            _playTone(ctx, out, { t, type: "sawtooth", f0: 360 * p, f1: 110 * p, dur: 0.09, gain: 0.22, attack: 0.001, filterType: "lowpass", filterFreq: 1400 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 190 * p, f1: 90 * p, dur: 0.075, gain: 0.28, attack: 0.002 });
        },
        arrow_hit(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.05, gain: 0.28, filterType: "bandpass", filterFreq: 1200 * p, q: 1.6 });
            return _playTone(ctx, out, { t, type: "sine", f0: 210 * p, f1: 82 * p, dur: 0.065, gain: 0.28, attack: 0.002 });
        },
        unit_death(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.14, gain: 0.24, filterType: "lowpass", filterFreq: 680 * p, filterEnd: 240 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 195 * p, f1: 82 * p, dur: 0.19, gain: 0.22, attack: 0.01, filterType: "lowpass", filterFreq: 520 });
        },
        siege_launch(ctx, out, p) {
            const t = ctx.currentTime;
            _playNoise(ctx, out, { t, pink: true, dur: 0.28, gain: 0.44, attack: 0.03, filterType: "bandpass", filterFreq: 340 * p, filterEnd: 820 * p, q: 1.1 });
            return _playTone(ctx, out, { t, type: "triangle", f0: 115 * p, f1: 62 * p, dur: 0.24, gain: 0.36, attack: 0.02 });
        },
        siege_impact(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "sine", f0: 120 * p, f1: 30 * p, dur: 0.42, gain: 0.68, attack: 0.004 });
            _playNoise(ctx, out, { t, pink: true, dur: 0.48, gain: 0.58, attack: 0.005, filterType: "lowpass", filterFreq: 1100 * p, filterEnd: 170 });
            return _playNoise(ctx, out, { t, dur: 0.18, gain: 0.28, filterType: "bandpass", filterFreq: 640 * p, filterEnd: 260, q: 0.9 });
        },
        ram_hit(ctx, out, p) {
            const t = ctx.currentTime;
            _playTone(ctx, out, { t, type: "triangle", f0: 128 * p, f1: 42 * p, dur: 0.28, gain: 0.62, attack: 0.003 });
            return _playNoise(ctx, out, { t, pink: true, dur: 0.20, gain: 0.46, filterType: "lowpass", filterFreq: 620 * p, filterEnd: 180 });
        }
    };

    // --- OVERRIDE LOADING & NORMALIZATION ---
    function _resolveUrl(filePath, basePath) {
        if (!filePath || typeof filePath !== "string") return "";
        if (/^(https?:|data:|blob:|\/|\.)/.test(filePath)) return filePath;
        const base = basePath !== undefined ? basePath : _manifestBasePath;
        if (!base) return filePath;
        return base.endsWith("/") ? (base + filePath) : (base + "/" + filePath);
    }

    function _prefetchBuffer(url) {
        if (_isFileProtocol() || _bufferCache.has(url)) return;
        if (typeof fetch !== "function") return;
        _bufferCache.set(url, "loading");
        fetch(url)
            .then(resp => {
                if (!resp.ok) throw new Error("HTTP " + resp.status);
                return resp.arrayBuffer();
            })
            .then(arr => {
                const ctx = _ensureContext();
                if (!ctx) throw new Error("No AudioContext");
                return ctx.decodeAudioData(arr);
            })
            .then(buf => {
                _bufferCache.set(url, buf);
            })
            .catch(() => {
                _bufferCache.set(url, "failed");
            });
    }

    function registerOverride(id, entry, basePath) {
        if (!id || !SFX_DEFS[id]) return false;
        if (entry === null || entry === undefined) {
            delete _overrides[id];
            return true;
        }
        let norm = null;
        if (typeof entry === "string") {
            norm = { files: [_resolveUrl(entry, basePath)] };
        } else if (Array.isArray(entry)) {
            const list = entry.filter(f => typeof f === "string" && f.length > 0).map(f => _resolveUrl(f, basePath));
            if (list.length === 0) return false;
            norm = { files: list };
        } else if (typeof entry === "object") {
            const rawFiles = Array.isArray(entry.files)
                ? entry.files
                : (typeof entry.file === "string" ? [entry.file] : []);
            const list = rawFiles.filter(f => typeof f === "string" && f.length > 0).map(f => _resolveUrl(f, basePath));
            norm = {
                files: list,
                volume: typeof entry.volume === "number" ? entry.volume : undefined,
                pitchMin: typeof entry.pitchMin === "number" ? entry.pitchMin : undefined,
                pitchMax: typeof entry.pitchMax === "number" ? entry.pitchMax : undefined,
                cooldownMs: typeof entry.cooldownMs === "number" ? entry.cooldownMs : undefined,
                maxVoices: typeof entry.maxVoices === "number" ? entry.maxVoices : undefined,
                maxDist: typeof entry.maxDist === "number" ? entry.maxDist : undefined,
                spatial: typeof entry.spatial === "boolean" ? entry.spatial : undefined
            };
        }
        if (!norm) return false;
        _overrides[id] = norm;
        if (!_isFileProtocol() && _ctx) {
            for (let i = 0; i < norm.files.length; i++) {
                _prefetchBuffer(norm.files[i]);
            }
        }
        return true;
    }

    function _applyManifestObj(obj) {
        if (!obj || typeof obj !== "object") return;
        const base = typeof obj.basePath === "string" ? obj.basePath : _manifestBasePath;
        if (typeof obj.basePath === "string") _manifestBasePath = obj.basePath;
        if (obj.sounds && typeof obj.sounds === "object") {
            const keys = Object.keys(obj.sounds);
            for (let i = 0; i < keys.length; i++) {
                const k = keys[i];
                registerOverride(k, obj.sounds[k], base);
            }
        }
    }

    function loadManifest(manifestObjOrUrl) {
        if (!manifestObjOrUrl) return Promise.resolve(false);
        if (typeof manifestObjOrUrl === "string") {
            if (_isFileProtocol() || typeof fetch !== "function") return Promise.resolve(false);
            return fetch(manifestObjOrUrl)
                .then(r => (r.ok ? r.json() : null))
                .then(data => {
                    if (data) {
                        _applyManifestObj(data);
                        return true;
                    }
                    return false;
                })
                .catch(() => false);
        }
        if (typeof manifestObjOrUrl === "object") {
            _applyManifestObj(manifestObjOrUrl);
            return Promise.resolve(true);
        }
        return Promise.resolve(false);
    }

    function _playOverrideFile(id, url, gainVal, panVal, pitch, releaseVoice) {
        if (_isFileProtocol()) {
            return _playAudioElement(id, url, gainVal, pitch, releaseVoice);
        }
        const cached = _bufferCache.get(url);
        if (cached && cached !== "loading" && cached !== "failed") {
            const ctx = _ensureContext();
            if (!ctx) return false;
            const out = _createOutBus(ctx, gainVal, panVal);
            const src = ctx.createBufferSource();
            src.buffer = cached;
            src.playbackRate.value = _clamp(pitch, 0.5, 2.0);
            src.connect(out);
            src.onended = releaseVoice;
            src.start(ctx.currentTime);
            return true;
        }
        if (cached === "failed") {
            return false;
        }
        if (!cached) {
            _prefetchBuffer(url);
        }
        return false;
    }

    function _playAudioElement(id, url, gainVal, pitch, releaseVoice) {
        if (_failedElUrls.has(url)) return false;
        let pool = _audioElPool.get(url);
        if (!pool) {
            pool = [];
            _audioElPool.set(url, pool);
        }
        let el = null;
        for (let i = 0; i < pool.length; i++) {
            if (pool[i].paused || pool[i].ended) {
                el = pool[i];
                break;
            }
        }
        if (!el && pool.length < 4) {
            el = new Audio(url);
            el.preload = "auto";
            el.addEventListener("error", () => {
                _failedElUrls.add(url);
            });
            pool.push(el);
        }
        if (!el) return false;
        try {
            el.currentTime = 0;
            el.volume = _clamp(gainVal * _sfxVolume, 0, 1);
            el.playbackRate = _clamp(pitch, 0.5, 2.0);
            const onDone = () => {
                el.removeEventListener("ended", onDone);
                el.removeEventListener("error", onDone);
                releaseVoice();
            };
            el.addEventListener("ended", onDone);
            el.addEventListener("error", onDone);
            const prom = el.play();
            if (prom && typeof prom.catch === "function") {
                prom.catch(() => {
                    onDone();
                });
            }
            return true;
        } catch (_) {
            releaseVoice();
            return false;
        }
    }

    // --- CORE PLAY FUNCTION ---
    function _getEffectiveDef(id) {
        const base = SFX_DEFS[id];
        if (!base) return null;
        const ov = _overrides[id];
        if (!ov) return base;
        return {
            volume: ov.volume !== undefined ? ov.volume : base.volume,
            cooldownMs: ov.cooldownMs !== undefined ? ov.cooldownMs : base.cooldownMs,
            maxVoices: ov.maxVoices !== undefined ? ov.maxVoices : base.maxVoices,
            maxDist: ov.maxDist !== undefined ? ov.maxDist : base.maxDist,
            pitchMin: ov.pitchMin !== undefined ? ov.pitchMin : base.pitchMin,
            pitchMax: ov.pitchMax !== undefined ? ov.pitchMax : base.pitchMax,
            spatial: ov.spatial !== undefined ? ov.spatial : base.spatial,
            ui: base.ui,
            allowGameOver: base.allowGameOver
        };
    }

    function play(id, opts) {
        const def = _getEffectiveDef(id);
        if (!def) return false;
        if (_sfxVolume <= 0.001) return false;
        const o = opts || {};
        const force = !!o.force;

        if (!force) {
            if (!def.ui && !def.allowGameOver) {
                if (typeof isGameStarted !== "undefined" && !isGameStarted) return false;
                if (typeof window !== "undefined" && window.isPaused) return false;
            }
        }

        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (!force) {
            const last = _lastPlayedMs[id];
            if (last !== undefined && (now - last) < def.cooldownMs) return false;
            if (_globalVoices >= MAX_GLOBAL_VOICES) return false;
            if ((_voiceCounts[id] || 0) >= def.maxVoices) return false;
        }

        let gainVal = def.volume * (o.volume !== undefined ? o.volume : 1.0);
        let panVal = 0;

        if (!force && def.spatial && o.x !== undefined && o.z !== undefined) {
            if (typeof cameraLookAt !== "undefined" && cameraLookAt) {
                const lx = cameraLookAt.x || 0;
                const lz = cameraLookAt.z || 0;
                const zf = Math.max(0.85, Math.min(1.6, typeof zoomFactor === "number" ? zoomFactor : 1.0));
                const effMaxDist = Math.max(1, def.maxDist * zf);
                const dx = o.x - lx;
                const dz = o.z - lz;
                const dist = Math.hypot(dx, dz);
                if (dist > effMaxDist) return false;
                const att = Math.pow(1 - dist / effMaxDist, 1.8);
                gainVal *= att;
                if (gainVal < 0.008) return false;

                if (typeof cameraOffset !== "undefined" && cameraOffset) {
                    const fx = -cameraOffset.x;
                    const fz = -cameraOffset.z;
                    const fLen = Math.hypot(fx, fz);
                    if (fLen > 0.001) {
                        const nfx = fx / fLen;
                        const nfz = fz / fLen;
                        const rx = -nfz;
                        const rz = nfx;
                        panVal = _clamp((dx * rx + dz * rz) / (effMaxDist * 0.65), -0.85, 0.85);
                    }
                }
            }
        }

        const ctx = _ensureContext();
        if (!ctx) return false;

        _lastPlayedMs[id] = now;
        if (def.ui) _lastUiSfxTime = now;

        const pitch = o.pitch !== undefined ? o.pitch : _randRange(def.pitchMin, def.pitchMax);
        const releaseVoice = _acquireVoice(id);

        // 1. Try custom file override first
        const ov = _overrides[id];
        if (ov && ov.files && ov.files.length > 0) {
            const idx = ov.files.length === 1 ? 0 : Math.floor(_sfxRand() * ov.files.length);
            const url = ov.files[idx];
            if (_playOverrideFile(id, url, gainVal, panVal, pitch, releaseVoice)) {
                return true;
            }
        }

        // 2. Fallback to procedural Web Audio synth
        const synth = SYNTHS[id];
        if (!synth) {
            releaseVoice();
            return false;
        }
        try {
            const out = _createOutBus(ctx, gainVal, panVal);
            const node = synth(ctx, out, pitch);
            if (node && "onended" in node) {
                node.onended = releaseVoice;
            } else {
                setTimeout(releaseVoice, 600);
            }
            return true;
        } catch (_) {
            releaseVoice();
            return false;
        }
    }

    function playAt(id, x, z, opts) {
        if (opts) {
            return play(id, { x: x, z: z, volume: opts.volume, pitch: opts.pitch, force: opts.force });
        }
        return play(id, { x: x, z: z });
    }

    function setVolume(v) {
        const parsed = parseFloat(v);
        if (Number.isNaN(parsed)) return _sfxVolume;
        _sfxVolume = _clamp(parsed, 0, 1);
        window.sfxVolume = _sfxVolume;
        if (_masterGain) {
            _masterGain.gain.value = _sfxVolume;
        }
        try {
            localStorage.setItem(VOL_STORAGE_KEY, String(_sfxVolume));
        } catch (_) {}
        return _sfxVolume;
    }

    function getVolume() {
        return _sfxVolume;
    }

    function listSounds() {
        const ids = Object.keys(SFX_DEFS);
        return ids.map(id => {
            const ov = _overrides[id];
            return {
                id: id,
                spatial: SFX_DEFS[id].spatial,
                maxDist: SFX_DEFS[id].maxDist,
                overridden: !!(ov && ov.files && ov.files.length > 0),
                files: ov && ov.files ? ov.files.slice() : []
            };
        });
    }

    function test(id) {
        _unlockAudio();
        return play(id, { force: true });
    }

    // --- LOAD INITIAL MANIFESTS ---
    if (typeof window !== "undefined" && window.SFX_MANIFEST) {
        _applyManifestObj(window.SFX_MANIFEST);
    }
    if (!_isFileProtocol() && typeof fetch === "function") {
        loadManifest("sfx/manifest.json");
    }

    // --- AUTOMATIC UI BUTTON CLICK FEEDBACK ---
    if (typeof document !== "undefined") {
        document.addEventListener("click", (e) => {
            const target = e.target;
            if (!target || typeof target.closest !== "function") return;
            const btn = target.closest("button, .action-btn, .wood-btn-gold, .tab-btn");
            if (!btn || btn.disabled) return;
            const now = typeof performance !== "undefined" ? performance.now() : Date.now();
            if ((now - _lastUiSfxTime) > 40) {
                play("ui_click");
            }
        }, false);
    }

    // --- PUBLIC EXPORTS ---
    window.SFX = {
        play: play,
        playAt: playAt,
        setVolume: setVolume,
        getVolume: getVolume,
        registerOverride: registerOverride,
        loadManifest: loadManifest,
        listSounds: listSounds,
        test: test
    };
    window.playSfx = play;
    window.playSfxAt = playAt;
})();
