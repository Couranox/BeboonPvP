// ==========================================
// PVP NETWORKING (ROOM CODE + DIRECT WEBRTC + LOCKSTEP)
// ==========================================
// Provides:
// 1. 6-character Room Code Hosting & Joining over PeerJS WebRTC DataChannel
//    (plus automatic same-device BroadcastChannel so 2-tab testing works instantly even offline)
// 2. Manual Direct WebRTC Invite/Reply Code fallback (zero signaling server)
// 3. Deterministic 20 Hz Turn Lockstep (3 sim ticks = 50ms per turn, 2-turn input pipeline)

const PVP_ICE_SERVERS = (function() {
    const base = [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun.cloudflare.com:3478" }
    ];
    if (typeof window !== "undefined" && Array.isArray(window.__CUSTOM_ICE_SERVERS)) {
        return base.concat(window.__CUSTOM_ICE_SERVERS);
    }
    return base;
})();

const PVP_PRESETS = {
    standard: {
        label: "Standard (100 Res + 100 Bread, 5 Gear)",
        resources: { gold: 100, food: 100, wood: 100, stone: 100, iron: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0, fine_wares: 0 },
        startingGearCount: 5
    },
    rich: {
        label: "Rich Start (1,000 Res + 250 Bread, 5 Gear)",
        resources: { gold: 1000, food: 1000, wood: 1000, stone: 1000, iron: 1000, premium_food: 250, brew: 0, furniture: 0, gem: 0, fine_wares: 0 },
        startingGearCount: 5
    },
    warchest: {
        label: "War Chest (10,000 Res + 500 Bread, 10 Gear)",
        resources: { gold: 10000, food: 10000, wood: 10000, stone: 10000, iron: 10000, premium_food: 500, brew: 0, furniture: 0, gem: 0, fine_wares: 0 },
        startingGearCount: 10
    }
};

const PVP_BUILD_ID = "ksvp-perf-2026-12-v4";

function computeTerrainChecksum() {
    if (typeof TERRAIN_HEIGHT_MAP === "undefined" || !TERRAIN_HEIGHT_MAP) return 0;
    const u32 = new Uint32Array(TERRAIN_HEIGHT_MAP.buffer, TERRAIN_HEIGHT_MAP.byteOffset, TERRAIN_HEIGHT_MAP.byteLength >> 2);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < u32.length; i++) {
        h = Math.imul(h ^ u32[i], 16777619) >>> 0;
    }
    return h >>> 0;
}

// ==========================================
// LOCKSTEP SYNCHRONIZATION ENGINE
// ==========================================
const PvpLockstep = (function() {
    const TURN_TICKS = 3;          // 3 ticks @ 60 Hz = 50ms per network turn
    const BASE_INPUT_DELAY_TURNS = 2;
    const SENT_TURN_HISTORY = 240; // 12s of sent turns retained for automatic NACK resend
    const TURN_REQ_INITIAL_MS = 450;
    const TURN_REQ_REPEAT_MS = 800;
    let inputDelayTurns = BASE_INPUT_DELAY_TURNS;   // Adaptive 2..6 turns (100ms..300ms pipeline)

    let active = false;
    let localOutbox = [];
    let turnBuffer = Object.create(null); // turn -> { red: [...] | null, blue: [...] | null }
    let sentTurns = Object.create(null);  // turn -> outgoing turn packet
    let lastSentTurn = -1;
    let localHashes = Object.create(null);
    let remoteHashes = Object.create(null);
    let verifiedHashTurns = Object.create(null);
    let lastCompletedTurn = -1;
    let lastCompletedHash = 0;
    let waitingSinceMs = 0;
    let lastTurnReqMs = 0;
    let lastPeerReqReplyMs = 0;
    let desyncDetected = false;
    let scheduledDelayCfg = null;
    let lastDelayChangeTurn = -100;

    function ensureTurnSlot(turn) {
        if (!turnBuffer[turn]) {
            turnBuffer[turn] = { red: null, blue: null };
        }
        return turnBuffer[turn];
    }

    function startSession() {
        active = true;
        inputDelayTurns = BASE_INPUT_DELAY_TURNS;
        scheduledDelayCfg = null;
        lastDelayChangeTurn = -100;
        localOutbox = [];
        turnBuffer = Object.create(null);
        sentTurns = Object.create(null);
        lastSentTurn = -1;
        localHashes = Object.create(null);
        remoteHashes = Object.create(null);
        verifiedHashTurns = Object.create(null);
        lastCompletedTurn = -1;
        lastCompletedHash = 0;
        waitingSinceMs = 0;
        lastTurnReqMs = 0;
        lastPeerReqReplyMs = 0;
        desyncDetected = false;

        // Pre-seed pipeline turns 0 .. BASE_INPUT_DELAY_TURNS - 1 with empty turns on both peers
        for (let t = 0; t < BASE_INPUT_DELAY_TURNS; t++) {
            turnBuffer[t] = { red: [], blue: [] };
        }
        updateHudBadge();
    }

    function stopSession() {
        active = false;
        inputDelayTurns = BASE_INPUT_DELAY_TURNS;
        scheduledDelayCfg = null;
        localOutbox = [];
        turnBuffer = Object.create(null);
        sentTurns = Object.create(null);
        lastSentTurn = -1;
        localHashes = Object.create(null);
        remoteHashes = Object.create(null);
        verifiedHashTurns = Object.create(null);
        waitingSinceMs = 0;
        lastTurnReqMs = 0;
        lastPeerReqReplyMs = 0;
        desyncDetected = false;
        updateHudBadge();
    }

    function isActive() {
        return active && gameDifficulty === "pvp";
    }

    function getInputDelayTurns() {
        return inputDelayTurns;
    }

    function queueLocalCommand(cmd) {
        if (!active) return;
        localOutbox.push(cmd);
    }

    function receiveRemoteTurn(packet) {
        if (!active || !packet || typeof packet.turn !== "number") return;
        const curTurn = Math.floor(simTick / TURN_TICKS);
        const remoteFac = localFaction === "red" ? "blue" : "red";
        if (packet.delayCfg && typeof packet.delayCfg.applyTurn === "number" && typeof packet.delayCfg.delayTurns === "number") {
            const applyT = packet.delayCfg.applyTurn | 0;
            if (applyT > curTurn) {
                scheduledDelayCfg = {
                    applyTurn: applyT,
                    delayTurns: Math.max(2, Math.min(6, packet.delayCfg.delayTurns | 0))
                };
            }
        }
        if (packet.turn >= curTurn) {
            const slot = ensureTurnSlot(packet.turn);
            if (!slot[remoteFac]) {
                slot[remoteFac] = Array.isArray(packet.cmds) ? packet.cmds : [];
            }
        }
        if (
            typeof packet.hashTurn === "number" &&
            packet.hashTurn >= 0 &&
            packet.hashTurn >= curTurn - SENT_TURN_HISTORY &&
            !verifiedHashTurns[packet.hashTurn] &&
            typeof packet.hash === "number"
        ) {
            remoteHashes[packet.hashTurn] = packet.hash >>> 0;
            verifyTurnHash(packet.hashTurn);
        }
    }

    function handleTurnRequest(reqTurn) {
        if (!active || typeof reqTurn !== "number" || !window.PvpNetwork || !window.PvpNetwork.isConnected()) return;
        const startT = reqTurn | 0;
        if (startT < 0) return;
        let resent = 0;
        const maxT = Math.min(lastSentTurn, startT + 7);
        for (let t = startT; t <= maxT; t++) {
            const pkt = sentTurns[t];
            if (pkt) {
                window.PvpNetwork.sendPacket(pkt);
                resent++;
            }
        }
        // If peer awaits a future turn we cannot produce yet because we are waiting on them at curTurn, request curTurn immediately
        const curTurn = Math.floor(simTick / TURN_TICKS);
        const curSlot = turnBuffer[curTurn];
        const remoteFac = localFaction === "red" ? "blue" : "red";
        if (resent === 0 && startT > lastSentTurn && (!curSlot || !Array.isArray(curSlot[remoteFac]))) {
            const now = performance.now();
            if (now - lastPeerReqReplyMs >= 250) {
                lastPeerReqReplyMs = now;
                window.PvpNetwork.sendPacket({ kind: "turn_req", turn: curTurn });
            }
        }
    }

    function verifyTurnHash(turn) {
        if (desyncDetected) return;
        if (localHashes[turn] === undefined || remoteHashes[turn] === undefined) return;
        const lh = localHashes[turn] >>> 0;
        const rh = remoteHashes[turn] >>> 0;
        if (lh !== rh) {
            desyncDetected = true;
            console.error("[PvP Lockstep] Desync detected at turn " + turn + ": local=" + lh + ", remote=" + rh);
            if (typeof showStatusLog === "function") {
                showStatusLog("Warning: PvP state desync detected at turn " + turn + "!");
            }
            updateHudBadge();
        } else {
            verifiedHashTurns[turn] = true;
            delete localHashes[turn];
            delete remoteHashes[turn];
        }
    }

    function computeStateHash() {
        let h = (simTick ^ GameRNG.getSimChecksum()) >>> 0;
        let aliveCount = 0;
        for (let i = 0; i < entities.length; i++) {
            const e = entities[i];
            if (e.isDead || e.state === "dead" || e.type === "tree") continue;
            aliveCount++;
            const qx = Math.round((e.x || 0) * 10) | 0;
            const qy = Math.round((e.y || 0) * 100) | 0;
            const qz = Math.round((e.z || 0) * 10) | 0;
            const qhp = Math.round(e.health || 0) | 0;
            const st = String(e.state || "");
            const stCode = st.length > 0 ? (st.charCodeAt(0) * 17 + st.charCodeAt(st.length - 1)) : 0;
            h = Math.imul(h ^ (e.id + qx * 31 + qy * 53 + qz * 97 + qhp * 131 + stCode * 193), 2654435761) >>> 0;
        }
        const rRed = getFactionResources("red");
        const rBlue = getFactionResources("blue");
        h = Math.imul(h ^ (
            aliveCount +
            ((rRed.gold | 0) * 17) + ((rBlue.gold | 0) * 29) +
            ((rRed.food | 0) * 43) + ((rBlue.food | 0) * 59) +
            ((rRed.wood | 0) * 71) + ((rBlue.wood | 0) * 83) +
            ((rRed.stone | 0) * 101) + ((rBlue.stone | 0) * 107) +
            ((rRed.iron | 0) * 113) + ((rBlue.iron | 0) * 127)
        ), 2654435761) >>> 0;
        return h >>> 0;
    }

    function canStepTick(currentSimTick) {
        if (!active) return true;
        if (currentSimTick % TURN_TICKS !== 0) return true;
        const turn = Math.floor(currentSimTick / TURN_TICKS);
        const slot = ensureTurnSlot(turn);

        const ready = Array.isArray(slot.red) && Array.isArray(slot.blue);
        if (!ready) {
            const now = performance.now();
            if (waitingSinceMs === 0) {
                waitingSinceMs = now;
                lastTurnReqMs = 0;
            }
            const waitedMs = now - waitingSinceMs;
            if (waitedMs > 200) {
                updateHudBadge(true);
            }
            const remoteFac = localFaction === "red" ? "blue" : "red";
            if (!Array.isArray(slot[remoteFac]) && waitedMs >= TURN_REQ_INITIAL_MS && (lastTurnReqMs === 0 || (now - lastTurnReqMs) >= TURN_REQ_REPEAT_MS)) {
                if (window.PvpNetwork && window.PvpNetwork.isConnected()) {
                    lastTurnReqMs = now;
                    window.PvpNetwork.sendPacket({ kind: "turn_req", turn: turn });
                }
            }
            return false;
        }
        if (waitingSinceMs !== 0) {
            waitingSinceMs = 0;
            lastTurnReqMs = 0;
            updateHudBadge(false);
        }
        return true;
    }

    function getMaxCatchupTicks() {
        if (!active) return MAX_SIM_TICKS_PER_FRAME;
        const curTurn = Math.floor(simTick / TURN_TICKS);
        const remoteFac = localFaction === "red" ? "blue" : "red";
        // If remote peer already sent turns well ahead of us, step slightly faster to catch up smoothly
        if (turnBuffer[curTurn + inputDelayTurns + 1] && Array.isArray(turnBuffer[curTurn + inputDelayTurns + 1][remoteFac])) {
            return 9;
        }
        return MAX_SIM_TICKS_PER_FRAME;
    }

    function _computeDesiredDelayForRtt(rttMs, curDelay) {
        if (rttMs === null || rttMs === undefined) return curDelay;
        if (rttMs > 380) return 6;
        if (rttMs > 300) return 5;
        if (rttMs > 220) return 4;
        if (rttMs > 150) return 3;
        if (rttMs < 105 && curDelay > 2) return Math.max(2, curDelay - 1);
        return curDelay;
    }

    function onBeforeSimTick(currentSimTick) {
        if (!active || currentSimTick % TURN_TICKS !== 0) return;
        const turn = Math.floor(currentSimTick / TURN_TICKS);
        if (scheduledDelayCfg && turn > scheduledDelayCfg.applyTurn) {
            scheduledDelayCfg = null;
        }
        if (scheduledDelayCfg && turn === scheduledDelayCfg.applyTurn) {
            const oldDelay = inputDelayTurns;
            const newDelay = scheduledDelayCfg.delayTurns;
            scheduledDelayCfg = null;
            if (newDelay !== oldDelay) {
                if (newDelay > oldDelay) {
                    for (let fillT = turn + oldDelay; fillT < turn + newDelay; fillT++) {
                        const fSlot = ensureTurnSlot(fillT);
                        if (!fSlot.red) fSlot.red = [];
                        if (!fSlot.blue) fSlot.blue = [];
                        if (!sentTurns[fillT]) {
                            sentTurns[fillT] = { kind: "turn", turn: fillT, cmds: [], hashTurn: -1, hash: 0, delayCfg: null };
                            if (fillT > lastSentTurn) lastSentTurn = fillT;
                        }
                    }
                }
                inputDelayTurns = newDelay;
                updateHudBadge(false);
            }
        }

        const targetTurn = turn + inputDelayTurns;
        const targetSlot = ensureTurnSlot(targetTurn);

        if (!targetSlot[localFaction]) {
            const outgoingCmds = localOutbox.length > 0 ? localOutbox.splice(0, localOutbox.length) : [];
            const sentHashTurn = lastCompletedTurn;
            const sentHash = lastCompletedHash;
            lastCompletedTurn = -1;
            targetSlot[localFaction] = outgoingCmds;

            let delayCfgOut = null;
            if (localFaction === "red" && !scheduledDelayCfg && (turn - lastDelayChangeTurn >= 40) && window.PvpNetwork) {
                const desiredDelay = _computeDesiredDelayForRtt(window.PvpNetwork.getPingMs(), inputDelayTurns);
                if (desiredDelay !== inputDelayTurns) {
                    const nextDelay = (desiredDelay < inputDelayTurns) ? (inputDelayTurns - 1) : desiredDelay;
                    delayCfgOut = { applyTurn: targetTurn + 2, delayTurns: nextDelay };
                    scheduledDelayCfg = delayCfgOut;
                    lastDelayChangeTurn = turn;
                }
            }

            const turnPacket = {
                kind: "turn",
                turn: targetTurn,
                cmds: outgoingCmds,
                hashTurn: sentHashTurn,
                hash: sentHash,
                delayCfg: delayCfgOut
            };
            sentTurns[targetTurn] = turnPacket;
            if (targetTurn > lastSentTurn) lastSentTurn = targetTurn;

            if (window.PvpNetwork) {
                window.PvpNetwork.sendPacket(turnPacket);
            }
        }

        const slot = ensureTurnSlot(turn);
        // Always execute RED commands first, then BLUE commands on both peers
        const redCmds = slot.red || [];
        const blueCmds = slot.blue || [];
        for (let i = 0; i < redCmds.length; i++) {
            const c = Object.assign({}, redCmds[i], { faction: "red" });
            try {
                window.PvpCommands.execute(c);
            } catch (err) {
                console.error("[PvP Lockstep] Red command error at turn " + turn + ":", err);
            }
        }
        for (let i = 0; i < blueCmds.length; i++) {
            const c = Object.assign({}, blueCmds[i], { faction: "blue" });
            try {
                window.PvpCommands.execute(c);
            } catch (err) {
                console.error("[PvP Lockstep] Blue command error at turn " + turn + ":", err);
            }
        }

        // Cleanup old turn slots and history buffers
        if (turn >= 4) {
            delete turnBuffer[turn - 4];
        }
        if (turn >= SENT_TURN_HISTORY) {
            const oldT = turn - SENT_TURN_HISTORY;
            delete sentTurns[oldT];
            delete localHashes[oldT];
            delete remoteHashes[oldT];
            delete verifiedHashTurns[oldT];
        }
    }

    function onAfterSimTick(completedSimTick) {
        if (!active || completedSimTick % TURN_TICKS !== 0) return;
        const completedTurn = Math.floor(completedSimTick / TURN_TICKS) - 1;
        if (completedTurn >= 0 && completedTurn % 20 === 0) {
            const h = computeStateHash();
            lastCompletedTurn = completedTurn;
            lastCompletedHash = h;
            localHashes[completedTurn] = h;
            verifyTurnHash(completedTurn);
        }
    }

    function updateHudBadge(isWaiting) {
        const badge = document.getElementById("pvp-hud-badge");
        if (!badge) return;
        if (!active || gameDifficulty !== "pvp") {
            badge.style.display = "none";
            return;
        }
        if (isWaiting === undefined) {
            isWaiting = (waitingSinceMs !== 0 && (performance.now() - waitingSinceMs) > 200);
        }
        badge.style.display = "inline-flex";
        const roleLabel = localFaction === "blue" ? "BLUE" : "RED";
        const roleColor = localFaction === "blue" ? "#64b5f6" : "#ef5350";
        const netConnected = window.PvpNetwork ? window.PvpNetwork.isConnected() : false;
        const rtt = window.PvpNetwork ? window.PvpNetwork.getPingMs() : null;

        if (!netConnected) {
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#ff8a80;">Opponent Disconnected</span>`;
        } else if (desyncDetected) {
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#ff5252;">DESYNC</span>`;
        } else if (isWaiting) {
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#ffd54f;">Syncing...</span>`;
        } else {
            const pingStr = rtt !== null ? `${rtt}ms` : "P2P";
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#a5d6a7;">${pingStr}</span>`;
        }
    }

    // Background tab keepalive so alt-tabbing doesn't freeze opponent's simulation.
    // Inline Blob Web Worker avoids Chrome's 1 Hz background-tab setInterval throttling, with safe fallback.
    let lastHiddenStepMs = 0;
    let hiddenSimAccumulator = 0;
    function _runHiddenLockstepPump() {
        if (!active || !document.hidden || !isGameStarted || gameDifficulty !== "pvp" || window.isPaused || isGameOver) {
            lastHiddenStepMs = 0;
            hiddenSimAccumulator = 0;
            return;
        }
        const now = performance.now();
        const dtSec = lastHiddenStepMs > 0 ? Math.min(Math.max((now - lastHiddenStepMs) / 1000, 0), 1.5) : 0.05;
        lastHiddenStepMs = now;
        hiddenSimAccumulator += dtSec;
        let steps = 0;
        while (hiddenSimAccumulator >= SIM_FIXED_DT && steps < 90) {
            if (!canStepTick(simTick)) {
                hiddenSimAccumulator = Math.min(hiddenSimAccumulator, SIM_FIXED_DT * 2);
                break;
            }
            stepSimulation(SIM_FIXED_DT);
            hiddenSimAccumulator -= SIM_FIXED_DT;
            steps++;
        }
        if (steps === 90 && hiddenSimAccumulator > SIM_FIXED_DT) {
            hiddenSimAccumulator = 0;
        }
        lastTime = now;
    }
    let _hiddenWorker = null;
    try {
        if (typeof Worker !== "undefined" && typeof Blob !== "undefined" && typeof URL !== "undefined" && URL.createObjectURL) {
            const wBlob = new Blob(["setInterval(function(){ postMessage(1); }, 25);"], { type: "application/javascript" });
            const wUrl = URL.createObjectURL(wBlob);
            _hiddenWorker = new Worker(wUrl);
            URL.revokeObjectURL(wUrl);
            _hiddenWorker.onmessage = _runHiddenLockstepPump;
        }
    } catch (_) {
        _hiddenWorker = null;
    }
    if (!_hiddenWorker) {
        setInterval(_runHiddenLockstepPump, 50);
    }

    return {
        startSession: startSession,
        getInputDelayTurns: getInputDelayTurns,
        stopSession: stopSession,
        isActive: isActive,
        queueLocalCommand: queueLocalCommand,
        receiveRemoteTurn: receiveRemoteTurn,
        handleTurnRequest: handleTurnRequest,
        canStepTick: canStepTick,
        getMaxCatchupTicks: getMaxCatchupTicks,
        onBeforeSimTick: onBeforeSimTick,
        onAfterSimTick: onAfterSimTick,
        updateHudBadge: updateHudBadge
    };
})();

window.PvpLockstep = PvpLockstep;

// ==========================================
// PEER-TO-PEER CONNECTION & LOBBY CONTROLLER
// ==========================================
const PvpNetwork = (function() {
    const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const PEER_PREFIX = "kspvp-v1-";

    let role = null;           // "host" | "guest" | null
    let roomCode = "";
    let transportType = null;  // "peerjs" | "broadcast" | "manual-webrtc" | null
    let connected = false;
    let pingMs = null;
    let pingInterval = null;

    // PeerJS state
    let peerInstance = null;
    let peerConn = null;

    // BroadcastChannel (instant same-PC 2-tab fallback using the same 6-char code)
    let bcChannel = null;
    const bcPeerId = (function() {
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
            const u = new Uint32Array(2);
            crypto.getRandomValues(u);
            return "tab-" + u[0].toString(36) + u[1].toString(36);
        }
        return "tab-" + String(performance.now()).replace(".", "");
    })();

    // Manual Direct WebRTC state (zero-server copy/paste fallback)
    let manualPc = null;
    let manualDc = null;

    // Transport-level JSON chunking (<= 6 KB slices so even quote-escaped PeerJS JSON stays well under 16 KiB WebRTC SCTP limits)
    const CHUNK_MAX_CHARS = 6000;
    const MAX_CHUNK_PARTS = 256;
    const CHUNK_TTL_MS = 30000;
    let nextChunkId = 1;
    let incomingChunks = Object.create(null);

    let currentPresetKey = "standard";

    function generateRoomCode() {
        let out = "";
        const arr = new Uint8Array(6);
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
            crypto.getRandomValues(arr);
            for (let i = 0; i < 6; i++) out += CODE_CHARS[arr[i] % CODE_CHARS.length];
        } else {
            for (let i = 0; i < 6; i++) out += CODE_CHARS[Math.floor(GameRNG.vfx.next() * CODE_CHARS.length)];
        }
        return out;
    }

    function normalizeCode(raw) {
        return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    }

    function setLobbyStatus(text, tone) {
        const el = document.getElementById("pvp-lobby-status");
        if (!el) return;
        el.innerText = text;
        if (tone === "ok") {
            el.style.background = "rgba(46, 125, 50, 0.16)";
            el.style.borderColor = "#2e7d32";
            el.style.color = "#1b5e20";
        } else if (tone === "error") {
            el.style.background = "rgba(198, 40, 40, 0.15)";
            el.style.borderColor = "#c62828";
            el.style.color = "#8e0000";
        } else {
            el.style.background = "rgba(139, 90, 43, 0.12)";
            el.style.borderColor = "#8b5a2b";
            el.style.color = "#4a3c31";
        }
    }

    function cleanupTransports() {
        connected = false;
        transportType = null;
        pingMs = null;
        incomingChunks = Object.create(null);
        if (pingInterval) {
            clearInterval(pingInterval);
            pingInterval = null;
        }
        if (peerConn) {
            try { peerConn.close(); } catch (_) {}
            peerConn = null;
        }
        if (peerInstance) {
            try { peerInstance.destroy(); } catch (_) {}
            peerInstance = null;
        }
        if (bcChannel) {
            try { bcChannel.close(); } catch (_) {}
            bcChannel = null;
        }
        if (manualDc) {
            try { manualDc.close(); } catch (_) {}
            manualDc = null;
        }
        if (manualPc) {
            try { manualPc.close(); } catch (_) {}
            manualPc = null;
        }
        const startBtn = document.getElementById("btn-pvp-start-match");
        if (startBtn) {
            startBtn.disabled = true;
            startBtn.innerText = "Start PvP Match (Waiting for Player 2...)";
        }
    }

    function disconnect() {
        if (connected) {
            sendPacket({ kind: "bye" });
        }
        cleanupTransports();
        role = null;
        roomCode = "";
        PvpLockstep.stopSession();
        if (window.__pvpLockedSeed) {
            window.__pvpLockedSeed = false;
            GameRNG.newRandomSeed();
        }
    }

    function _sendRawWireFrame(frameObj, preSerializedJson) {
        if (!connected || !frameObj) return false;
        try {
            if (transportType === "peerjs" && peerConn && peerConn.open) {
                peerConn.send(frameObj);
                return true;
            } else if (transportType === "manual-webrtc" && manualDc && manualDc.readyState === "open") {
                manualDc.send(preSerializedJson !== undefined ? preSerializedJson : JSON.stringify(frameObj));
                return true;
            } else if (transportType === "broadcast" && bcChannel) {
                bcChannel.postMessage({ sender: bcPeerId, payload: frameObj });
                return true;
            }
        } catch (err) {
            console.warn("[PvP] _sendRawWireFrame error:", err);
        }
        return false;
    }

    function sendPacket(obj) {
        if (!connected || !obj) return false;
        if (transportType === "broadcast") {
            return _sendRawWireFrame(obj);
        }
        let raw;
        try {
            raw = JSON.stringify(obj);
        } catch (err) {
            console.warn("[PvP] Packet serialization error:", err);
            return false;
        }
        if (raw.length <= CHUNK_MAX_CHARS) {
            return _sendRawWireFrame(obj, raw);
        }
        const total = Math.ceil(raw.length / CHUNK_MAX_CHARS);
        if (total > MAX_CHUNK_PARTS) {
            console.warn("[PvP] Packet exceeds max chunk parts (" + total + ").");
            return false;
        }
        const msgId = nextChunkId++;
        if (nextChunkId > 1000000000) nextChunkId = 1;
        for (let idx = 0; idx < total; idx++) {
            const slice = raw.slice(idx * CHUNK_MAX_CHARS, (idx + 1) * CHUNK_MAX_CHARS);
            if (!_sendRawWireFrame({ kind: "chunk", id: msgId, idx: idx, total: total, data: slice })) {
                return false;
            }
        }
        return true;
    }

    function _handleIncomingChunk(msg) {
        const id = msg.id;
        const idx = msg.idx | 0;
        const total = msg.total | 0;
        if (id === undefined || id === null || total <= 1 || total > MAX_CHUNK_PARTS || idx < 0 || idx >= total || typeof msg.data !== "string") {
            return;
        }
        const now = performance.now();
        for (const k in incomingChunks) {
            if (now - incomingChunks[k].ts > CHUNK_TTL_MS) {
                delete incomingChunks[k];
            }
        }
        let entry = incomingChunks[id];
        if (!entry) {
            entry = { total: total, count: 0, parts: new Array(total), ts: now };
            incomingChunks[id] = entry;
        } else if (entry.total !== total) {
            delete incomingChunks[id];
            return;
        }
        if (entry.parts[idx] === undefined) {
            entry.parts[idx] = msg.data;
            entry.count++;
            entry.ts = now;
        }
        if (entry.count === entry.total) {
            const fullJson = entry.parts.join("");
            delete incomingChunks[id];
            let parsed = null;
            try {
                parsed = JSON.parse(fullJson);
            } catch (err) {
                console.warn("[PvP] Reassembled chunk JSON parse error:", err);
                return;
            }
            if (parsed && parsed.kind !== "chunk") {
                handleIncomingPacket(parsed);
            }
        }
    }

    function onTransportConnected(viaType) {
        if (connected) return;
        connected = true;
        transportType = viaType;
        incomingChunks = Object.create(null);

        // Close unused secondary listeners cleanly
        if (viaType !== "broadcast" && bcChannel) {
            try { bcChannel.close(); } catch (_) {}
            bcChannel = null;
        }
        if (viaType !== "peerjs" && peerInstance) {
            try { peerInstance.destroy(); } catch (_) {}
            peerInstance = null;
        }

        const viaLabel = viaType === "broadcast" ? "Local Tab Link" : (viaType === "manual-webrtc" ? "Direct WebRTC" : "Online P2P");
        if (role === "host") {
            setLobbyStatus("Opponent joined via " + viaLabel + "! Ready to start match.", "ok");
            const startBtn = document.getElementById("btn-pvp-start-match");
            if (startBtn) {
                startBtn.disabled = false;
                startBtn.innerHTML = getIconSVG("swords_crossed") + " Start PvP Match!";
            }
            broadcastLobbyConfig();
        } else {
            setLobbyStatus("Connected to Host via " + viaLabel + "! Waiting for Host to start match...", "ok");
        }

        pingInterval = setInterval(function() {
            if (connected) {
                sendPacket({ kind: "ping", ts: performance.now() });
            }
        }, 1500);
        sendPacket({ kind: "hello", buildId: PVP_BUILD_ID, terrainHash: computeTerrainChecksum() });
        sendPacket({ kind: "ping", ts: performance.now() });
        PvpLockstep.updateHudBadge(false);
    }

    function onTransportDisconnected(reason) {
        if (!connected && !isGameStarted) return;
        connected = false;
        if (pingInterval) {
            clearInterval(pingInterval);
            pingInterval = null;
        }
        PvpLockstep.updateHudBadge(false);
        const msg = reason || "Opponent disconnected.";
        if (isGameStarted && gameDifficulty === "pvp" && !isGameOver) {
            if (typeof showStatusLog === "function") showStatusLog(msg);
        } else {
            setLobbyStatus(msg, "error");
            const startBtn = document.getElementById("btn-pvp-start-match");
            if (startBtn) {
                startBtn.disabled = true;
                startBtn.innerText = "Start PvP Match (Waiting for Player 2...)";
            }
        }
    }

    function handleIncomingPacket(msg) {
        if (!msg || typeof msg !== "object") return;
        switch (msg.kind) {
            case "chunk":
                _handleIncomingChunk(msg);
                break;
            case "ping":
                sendPacket({ kind: "pong", ts: msg.ts });
                break;
            case "pong":
                if (typeof msg.ts === "number") {
                    pingMs = Math.max(1, Math.round(performance.now() - msg.ts));
                    const pingSpan = document.getElementById("pvp-lobby-ping");
                    if (pingSpan) pingSpan.innerText = "Ping: " + pingMs + " ms";
                    PvpLockstep.updateHudBadge();
                }
                break;
            case "hello": {
                if (msg.buildId !== PVP_BUILD_ID) {
                    const startBtn = document.getElementById("btn-pvp-start-match");
                    if (startBtn) {
                        startBtn.disabled = true;
                        startBtn.innerText = "Version Mismatch";
                    }
                    onTransportDisconnected("Version mismatch! Ensure both browsers reloaded the latest game.");
                }
                break;
            }
            case "lobby_config":
                if (role === "guest" && msg.summary) {
                    const guestSummary = document.getElementById("pvp-guest-rules-summary");
                    if (guestSummary) guestSummary.innerText = "Host Rules: " + msg.summary;
                }
                break;
            case "match_start":
                if (role === "guest") {
                    if (msg.buildId !== PVP_BUILD_ID) {
                        onTransportDisconnected("Host game build mismatch! Refresh and reconnect.");
                        break;
                    }
                    launchPvpMatch(msg, "blue");
                }
                break;
            case "turn":
                PvpLockstep.receiveRemoteTurn(msg);
                break;
            case "turn_req":
                PvpLockstep.handleTurnRequest(msg.turn);
                break;
            case "pause":
                if (isGameStarted && gameDifficulty === "pvp") {
                    window.isPaused = !!msg.paused;
                    const pm = document.getElementById("pause-menu");
                    if (pm) pm.style.display = window.isPaused ? "flex" : "none";
                    if (typeof showStatusLog === "function") {
                        showStatusLog(window.isPaused ? "Match paused by opponent." : "Match resumed.");
                    }
                }
                break;
            case "bye":
                onTransportDisconnected("Opponent left the match.");
                break;
        }
    }

    function readPvpCustomMapInputs() {
        const wEl = document.getElementById("pvp-custom-w");
        const hEl = document.getElementById("pvp-custom-h");
        const kxEl = document.getElementById("pvp-custom-kx");
        const kzEl = document.getElementById("pvp-custom-kz");
        const raw = {
            width: wEl ? parseInt(wEl.value, 10) : 300,
            height: hEl ? parseInt(hEl.value, 10) : 300,
            redKeepX: kxEl ? parseInt(kxEl.value, 10) : -80,
            redKeepZ: kzEl ? parseInt(kzEl.value, 10) : -40
        };
        return (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
    }

    function readHostLobbyConfig() {
        const modeEl = document.getElementById("pvp-map-mode-select");
        const seedEl = document.getElementById("pvp-seed-input");
        const fallbackMode = (modeEl && modeEl.value) ? modeEl.value : ((typeof currentMapMode !== "undefined") ? currentMapMode : "standard");
        const fallbackCustom = readPvpCustomMapInputs();
        const rawSeed = seedEl ? (seedEl.value || "").trim() : "";
        const parsed = (typeof parseMapCode === "function")
            ? parseMapCode(rawSeed, fallbackMode, fallbackCustom)
            : { mode: fallbackMode, seed: rawSeed || GameRNG.generateRandomSeed(), isCustom: !!rawSeed, customSpec: fallbackMode === "custom" ? fallbackCustom : null };
        const customMap = parsed.mode === "custom"
            ? (parsed.customSpec || fallbackCustom)
            : null;
        const mapLabel = customMap
            ? `Custom (${customMap.width}×${customMap.height})`
            : ((typeof getMapModeConfig === "function") ? getMapModeConfig(parsed.mode).label : parsed.mode);
        if (currentPresetKey !== "custom" && PVP_PRESETS[currentPresetKey]) {
            const p = PVP_PRESETS[currentPresetKey];
            return {
                presetKey: currentPresetKey,
                mapMode: parsed.mode,
                customMap: customMap,
                seed: parsed.isCustom ? parsed.seed : null,
                summary: mapLabel + " | " + p.label,
                resources: Object.assign({}, p.resources),
                startingGearCount: p.startingGearCount
            };
        }
        const clampInt = (id, fallback) => {
            const v = parseInt(document.getElementById(id)?.value, 10);
            return isNaN(v) ? fallback : Math.max(0, Math.min(999999, v));
        };
        const res = {
            gold: clampInt("pvp-res-gold", 200),
            food: clampInt("pvp-res-food", 200),
            premium_food: clampInt("pvp-res-bread", 100),
            wood: clampInt("pvp-res-wood", 200),
            stone: clampInt("pvp-res-stone", 200),
            iron: clampInt("pvp-res-iron", 200),
            brew: 0,
            furniture: 0,
            gem: 0,
            fine_wares: 0
        };
        const gear = Math.min(50, clampInt("pvp-res-gear", 5));
        return {
            presetKey: "custom",
            mapMode: parsed.mode,
            customMap: customMap,
            seed: parsed.isCustom ? parsed.seed : null,
            summary: `${mapLabel} | Custom (${res.gold}g, ${res.food} food, ${res.wood}w, ${res.stone}s, ${res.iron}i, ${gear} gear)`,
            resources: res,
            startingGearCount: gear
        };
    }

    function broadcastLobbyConfig() {
        if (role !== "host" || !connected) return;
        const cfg = readHostLobbyConfig();
        sendPacket({ kind: "lobby_config", summary: cfg.summary });
    }

    // --- 1. ROOM CODE HOSTING & JOINING ---
    function setupBroadcastChannelForCode(code) {
        if (typeof BroadcastChannel === "undefined") return;
        try {
            bcChannel = new BroadcastChannel("kspvp-bc-" + code);
            bcChannel.onmessage = function(ev) {
                const data = ev.data;
                if (!data || data.sender === bcPeerId) return;
                if (data.handshake === "join_req" && role === "host" && !connected) {
                    bcChannel.postMessage({ sender: bcPeerId, handshake: "join_ack" });
                    onTransportConnected("broadcast");
                } else if (data.handshake === "join_ack" && role === "guest" && !connected) {
                    onTransportConnected("broadcast");
                } else if (data.payload && transportType === "broadcast") {
                    handleIncomingPacket(data.payload);
                }
            };
            if (role === "guest") {
                bcChannel.postMessage({ sender: bcPeerId, handshake: "join_req" });
            }
        } catch (_) {}
    }

    function hostRoom(retryCount) {
        cleanupTransports();
        role = "host";
        roomCode = generateRoomCode();
        const codeDisplay = document.getElementById("pvp-host-room-code");
        if (codeDisplay) codeDisplay.innerText = roomCode;
        const linkBtn = document.getElementById("btn-pvp-copy-link");
        if (linkBtn) {
            linkBtn.style.display = (location.protocol === "http:" || location.protocol === "https:") ? "inline-block" : "none";
        }

        setupBroadcastChannelForCode(roomCode);

        if (typeof Peer === "undefined") {
            setLobbyStatus("Room " + roomCode + " ready locally (same-PC tabs). Online broker script unavailable — use Manual Direct Code below for online play.", "info");
            return;
        }

        setLobbyStatus("Creating online room " + roomCode + "...", "info");
        try {
            peerInstance = new Peer(PEER_PREFIX + roomCode.toLowerCase(), {
                config: { iceServers: PVP_ICE_SERVERS }
            });
        } catch (err) {
            setLobbyStatus("Room " + roomCode + " ready locally. Use Manual Direct Code below if online broker is blocked.", "error");
            return;
        }

        peerInstance.on("open", function() {
            if (!connected) {
                setLobbyStatus("Room Created! Share code " + roomCode + " with your opponent.", "info");
            }
        });

        peerInstance.on("connection", function(conn) {
            if (connected) {
                try { conn.close(); } catch (_) {}
                return;
            }
            peerConn = conn;
            wirePeerConnection(conn);
        });

        peerInstance.on("error", function(err) {
            if (err && err.type === "unavailable-id" && (retryCount || 0) < 4) {
                hostRoom((retryCount || 0) + 1);
                return;
            }
            if (!connected) {
                setLobbyStatus("Online signaling notice (" + (err && err.type ? err.type : "network") + "). Same-PC tabs still work, or expand Manual Direct Code below.", "error");
            }
        });
    }

    function joinRoom(rawCode) {
        const code = normalizeCode(rawCode);
        if (code.length < 4) {
            setLobbyStatus("Please enter a valid Room Code from the Host.", "error");
            return;
        }
        cleanupTransports();
        role = "guest";
        roomCode = code;

        setLobbyStatus("Connecting to room " + code + "...", "info");
        setupBroadcastChannelForCode(code);

        if (typeof Peer === "undefined") {
            setLobbyStatus("Searching local tabs for " + code + " (online broker script unavailable — use Manual Direct Code for online play).", "error");
            return;
        }

        try {
            peerInstance = new Peer({
                config: { iceServers: PVP_ICE_SERVERS }
            });
        } catch (err) {
            setLobbyStatus("Could not initialize PeerJS. Try Manual Direct Code below.", "error");
            return;
        }

        peerInstance.on("open", function() {
            if (connected) return;
            const conn = peerInstance.connect(PEER_PREFIX + code.toLowerCase(), {
                reliable: true,
                serialization: "json"
            });
            peerConn = conn;
            wirePeerConnection(conn);
        });

        peerInstance.on("error", function(err) {
            if (connected) return;
            if (err && err.type === "peer-unavailable") {
                setLobbyStatus("Room " + code + " not found! Check the code and make sure the Host has their lobby open.", "error");
            } else {
                setLobbyStatus("Connection error (" + (err && err.type ? err.type : "network") + "). Check the code or try Manual Direct Code below.", "error");
            }
        });
    }

    function wirePeerConnection(conn) {
        conn.on("open", function() {
            onTransportConnected("peerjs");
        });
        conn.on("data", function(data) {
            handleIncomingPacket(data);
        });
        conn.on("close", function() {
            onTransportDisconnected("Opponent disconnected.");
        });
        conn.on("error", function(err) {
            console.warn("[PvP] Peer connection error:", err);
            if (!connected) {
                setLobbyStatus("Direct P2P connection failed (firewall/NAT). Try another network.", "error");
            }
        });
    }

    // --- 2. MANUAL ZERO-SERVER WEBRTC INVITE/REPLY FALLBACK ---
    function encodeManualBundle(obj) {
        return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
    }

    function decodeManualBundle(str) {
        const cleaned = String(str || "").trim();
        return JSON.parse(decodeURIComponent(escape(atob(cleaned))));
    }

    function gatherLocalDescription(pc) {
        return new Promise(function(resolve) {
            let settled = false;
            let hasCandidate = false;
            let shortTimer = null;
            const finish = function() {
                if (settled) return;
                settled = true;
                if (shortTimer) clearTimeout(shortTimer);
                resolve(pc.localDescription);
            };
            const hardTimeout = setTimeout(finish, 4000);
            pc.onicecandidate = function(ev) {
                if (ev.candidate) {
                    if (!hasCandidate) {
                        hasCandidate = true;
                        shortTimer = setTimeout(function() {
                            clearTimeout(hardTimeout);
                            finish();
                        }, 1200);
                    }
                } else {
                    clearTimeout(hardTimeout);
                    finish();
                }
            };
        });
    }

    function wireManualDataChannel(dc) {
        manualDc = dc;
        dc.onopen = function() {
            onTransportConnected("manual-webrtc");
        };
        dc.onmessage = function(ev) {
            try {
                handleIncomingPacket(JSON.parse(ev.data));
            } catch (err) {
                console.warn("[PvP] Manual DataChannel parse error:", err);
            }
        };
        dc.onerror = function(err) {
            console.warn("[PvP] Manual DataChannel error:", err);
        };
        dc.onclose = function() {
            onTransportDisconnected("Opponent disconnected.");
        };
    }

    async function createManualHostOffer() {
        cleanupTransports();
        role = "host";
        setLobbyStatus("Gathering network route for Direct Invite Code...", "info");
        try {
            manualPc = new RTCPeerConnection({ iceServers: PVP_ICE_SERVERS });
            const dc = manualPc.createDataChannel("kspvp", { ordered: true });
            wireManualDataChannel(dc);
            const offer = await manualPc.createOffer();
            await manualPc.setLocalDescription(offer);
            const desc = await gatherLocalDescription(manualPc);
            const code = encodeManualBundle({ t: "o", sdp: desc.sdp });
            const outEl = document.getElementById("pvp-manual-host-offer");
            if (outEl) outEl.value = code;
            setLobbyStatus("Direct Invite Code ready! Copy it to your friend, then paste their Reply Code below.", "info");
        } catch (err) {
            setLobbyStatus("Failed to create Direct Invite Code: " + err.message, "error");
        }
    }

    async function acceptManualHostAnswer(rawAnswer) {
        if (!manualPc || role !== "host") {
            setLobbyStatus("Generate a Direct Invite Code first before pasting a Reply Code.", "error");
            return;
        }
        try {
            const data = decodeManualBundle(rawAnswer);
            if (!data || data.t !== "a" || !data.sdp) throw new Error("Invalid Reply Code");
            await manualPc.setRemoteDescription({ type: "answer", sdp: data.sdp });
            setLobbyStatus("Linking directly to opponent...", "info");
        } catch (err) {
            setLobbyStatus("Invalid Reply Code. Make sure you pasted the Guest's Reply Code.", "error");
        }
    }

    async function createManualGuestAnswer(rawOffer) {
        cleanupTransports();
        role = "guest";
        try {
            const data = decodeManualBundle(rawOffer);
            if (!data || data.t !== "o" || !data.sdp) throw new Error("Invalid Invite Code");
            setLobbyStatus("Generating Reply Code...", "info");
            manualPc = new RTCPeerConnection({ iceServers: PVP_ICE_SERVERS });
            manualPc.ondatachannel = function(ev) {
                wireManualDataChannel(ev.channel);
            };
            await manualPc.setRemoteDescription({ type: "offer", sdp: data.sdp });
            const answer = await manualPc.createAnswer();
            await manualPc.setLocalDescription(answer);
            const desc = await gatherLocalDescription(manualPc);
            const replyCode = encodeManualBundle({ t: "a", sdp: desc.sdp });
            const outEl = document.getElementById("pvp-manual-guest-answer");
            if (outEl) outEl.value = replyCode;
            setLobbyStatus("Reply Code generated! Copy and send it back to the Host.", "info");
        } catch (err) {
            setLobbyStatus("Invalid Host Invite Code. Please copy the full code from Host.", "error");
        }
    }

    // --- 3. LAUNCH DETERMINISTIC PVP MATCH ---
    function resetWorldForPvpSeed(seed, myFaction, resPreset, gearCount, mapMode, customMap) {
        if (!scene && typeof init === "function") init();
        if (typeof window.setMapMode === "function") {
            window.setMapMode(mapMode || "standard", customMap);
        }
        entities.forEach(ent => {
            if (ent.mesh) { scene.remove(ent.mesh); disposeHierarchy(ent.mesh); }
            if (ent.repairMarker) { scene.remove(ent.repairMarker); ent.repairMarker = null; }
            if (ent.healthBar) {
                scene.remove(ent.healthBar);
                if (ent.healthBar.material) {
                    if (ent.healthBar.material.map) ent.healthBar.material.map.dispose();
                    ent.healthBar.material.dispose();
                }
                if (ent.healthTexture) ent.healthTexture.dispose();
            }
        });
        projectiles.forEach(p => {
            if (p.mesh) {
                if (typeof releasePooledProjectile === "function") releasePooledProjectile(p.mesh);
                else { scene.remove(p.mesh); disposeHierarchy(p.mesh); }
            }
        });
        particleEffects.forEach(p => {
            if (p.isFloatingText && p.mesh) {
                p.mesh.visible = false;
                if (p.mesh.userData && p.mesh.userData.floatPool && window.FLOATING_TEXT_POOL) {
                    window.FLOATING_TEXT_POOL.push(p.mesh.userData.floatPool);
                }
            } else {
                if (p.mesh) { scene.remove(p.mesh); disposeHierarchy(p.mesh); }
                if (p.parts && Array.isArray(p.parts)) {
                    p.parts.forEach(part => {
                        if (part && part.mesh) { scene.remove(part.mesh); disposeHierarchy(part.mesh); }
                    });
                }
            }
        });

        entities.length = 0;
        if (typeof resetPerformanceCaches === "function") resetPerformanceCaches();
        projectiles.length = 0;
        particleEffects.length = 0;
        selectedEntities.length = 0;
        soldierTrainingQueue = { red: [], blue: [] };
        siegeTrainingQueue = { red: [], blue: [] };
        controlGroups = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 0: [] };
        isDragging = false;
        isGameOver = false;
        gameWinner = null;
        nextEntityId = 1;
        currentCommandIndex = 0;
        zoomFactor = 1.0;
        isFightMoveQueued = false;
        window.isPaused = false;
        globalGameTime = 0;
        simTick = 0;
        gameFrameCount = 0;
        simAccumulator = 0;
        unreachableClearTimer = 3.0;
        window.autoTradeTimer = 0;
        waveReleaseQueue = [];
        cachedWaveTargets = null;
        if (typeof cancelPlacement === "function") cancelPlacement();

        gameDifficulty = "pvp";
        hardBotWaveCount = 0;
        window.__pvpLockedSeed = true;
        GameRNG.setSeed(seed, true);

        setLocalFaction(myFaction);
        resetFactionStates(resPreset, gearCount);

        generateTerrainHeightMap();
        buildTerrain();
        spawnResourceDeposits();
        growForest();

        window.minimapBgDirty = true;
        buildingGridDirty = true;
        needsPathGridUpdate = true;
        needsRegionGridUpdate = true;

        createInitialBases();
        updatePathGrid();
        updateRegionGrid();
        needsPathGridUpdate = false;
        needsRegionGridUpdate = false;
        if (typeof window.syncMapCodeUI === "function") window.syncMapCodeUI();
    }

    function launchPvpMatch(startPayload, myFaction) {
        const lobbyModal = document.getElementById("pvp-lobby-modal");
        if (lobbyModal) lobbyModal.style.display = "none";
        const startScreen = document.getElementById("start-screen");
        if (startScreen) startScreen.style.display = "none";
        const gameOverScreen = document.getElementById("game-over-screen");
        if (gameOverScreen) gameOverScreen.style.display = "none";

        const matchMode = (typeof normalizeMapMode === "function")
            ? normalizeMapMode(startPayload.mapMode || "standard")
            : (startPayload.mapMode || "standard");
        resetWorldForPvpSeed(
            startPayload.seed,
            myFaction,
            startPayload.resources,
            startPayload.startingGearCount,
            matchMode,
            startPayload.customMap || null
        );

        if (myFaction === "blue" && typeof startPayload.terrainHash === "number" && computeTerrainChecksum() !== startPayload.terrainHash) {
            onTransportDisconnected("Host map checksum mismatch! Refresh and reconnect.");
            return;
        }

        PvpLockstep.startSession();
        isGameStarted = true;
        startMusic();
        updateUI();
        updateSelectionHUD();

        const teamLabel = matchMode === "lane"
            ? (myFaction === "blue" ? "BLUE Kingdom (East)" : "RED Kingdom (West)")
            : (matchMode === "custom"
                ? (myFaction === "blue" ? "BLUE Kingdom" : "RED Kingdom")
                : (myFaction === "blue" ? "BLUE Kingdom (Northeast)" : "RED Kingdom (Southwest)"));
        if (typeof showStatusLog === "function") {
            showStatusLog("PvP Match Started! You command the " + teamLabel + ".");
        }
    }

    function hostStartMatch() {
        if (role !== "host" || !connected) {
            setLobbyStatus("Wait for an opponent to join before starting!", "error");
            return;
        }
        const cfg = readHostLobbyConfig();
        const seed = cfg.seed || GameRNG.generateRandomSeed();
        const matchMode = cfg.mapMode || "standard";
        const customMap = matchMode === "custom" ? cfg.customMap : null;

        const lobbyModal = document.getElementById("pvp-lobby-modal");
        if (lobbyModal) lobbyModal.style.display = "none";
        const startScreen = document.getElementById("start-screen");
        if (startScreen) startScreen.style.display = "none";
        const gameOverScreen = document.getElementById("game-over-screen");
        if (gameOverScreen) gameOverScreen.style.display = "none";

        resetWorldForPvpSeed(seed, "red", cfg.resources, cfg.startingGearCount, matchMode, customMap);
        const payload = {
            kind: "match_start",
            buildId: PVP_BUILD_ID,
            mapMode: matchMode,
            customMap: customMap,
            terrainHash: computeTerrainChecksum(),
            seed: seed,
            resources: cfg.resources,
            startingGearCount: cfg.startingGearCount
        };
        sendPacket(payload);

        PvpLockstep.startSession();
        isGameStarted = true;
        startMusic();
        updateUI();
        updateSelectionHUD();

        const teamLabel = matchMode === "lane"
            ? "RED Kingdom (West)"
            : (matchMode === "custom" ? "RED Kingdom" : "RED Kingdom (Southwest)");
        if (typeof showStatusLog === "function") {
            showStatusLog("PvP Match Started! You command the " + teamLabel + ".");
        }
    }

    // --- 4. UI WIRING FOR LOBBY MODAL ---
    function switchLobbyTab(tabName) {
        const hostPanel = document.getElementById("pvp-panel-host");
        const joinPanel = document.getElementById("pvp-panel-join");
        const tabHost = document.getElementById("btn-pvp-tab-host");
        const tabJoin = document.getElementById("btn-pvp-tab-join");
        if (tabName === "join") {
            if (hostPanel) hostPanel.style.display = "none";
            if (joinPanel) joinPanel.style.display = "block";
            if (tabHost) tabHost.classList.remove("active");
            if (tabJoin) tabJoin.classList.add("active");
            cleanupTransports();
            role = "guest";
            setLobbyStatus("Enter the 6-character Room Code from the Host and click Join.", "info");
        } else {
            if (hostPanel) hostPanel.style.display = "block";
            if (joinPanel) joinPanel.style.display = "none";
            if (tabHost) tabHost.classList.add("active");
            if (tabJoin) tabJoin.classList.remove("active");
            hostRoom(0);
        }
    }

    function openLobby(initialJoinCode) {
        const modal = document.getElementById("pvp-lobby-modal");
        if (!modal) return;
        const modeEl = document.getElementById("pvp-map-mode-select");
        const seedEl = document.getElementById("pvp-seed-input");
        const customBox = document.getElementById("pvp-custom-map-box");
        if (!initialJoinCode) {
            const curMode = (typeof currentMapMode !== "undefined") ? currentMapMode : "standard";
            const curSeed = (typeof GameRNG !== "undefined" && GameRNG.getSeed) ? GameRNG.getSeed() : "133742";
            const curSpec = (typeof window !== "undefined" && window.__currentCustomMapSpec)
                ? window.__currentCustomMapSpec
                : { width: 300, height: 300, redKeepX: -80, redKeepZ: -40 };
            if (modeEl) modeEl.value = curMode;
            if (customBox) customBox.style.display = curMode === "custom" ? "block" : "none";
            const wEl = document.getElementById("pvp-custom-w");
            const hEl = document.getElementById("pvp-custom-h");
            const kxEl = document.getElementById("pvp-custom-kx");
            const kzEl = document.getElementById("pvp-custom-kz");
            const blueLbl = document.getElementById("pvp-custom-blue-label");
            if (wEl) wEl.value = curSpec.width;
            if (hEl) hEl.value = curSpec.height;
            if (kxEl) kxEl.value = curSpec.redKeepX;
            if (kzEl) kzEl.value = curSpec.redKeepZ;
            if (blueLbl) blueLbl.innerText = `Blue: (${curSpec.redKeepX === 0 ? 0 : -curSpec.redKeepX}, ${curSpec.redKeepZ === 0 ? 0 : -curSpec.redKeepZ})`;
            if (seedEl && typeof formatMapCode === "function") seedEl.value = formatMapCode(curMode, curSeed, curSpec);
            if (curMode === "custom" && typeof window.drawCustomMapPreview === "function") {
                window.drawCustomMapPreview(document.getElementById("pvp-custom-map-preview"), curSpec);
            }
        }
        modal.style.display = "flex";
        if (initialJoinCode) {
            switchLobbyTab("join");
            const inp = document.getElementById("pvp-join-code-input");
            if (inp) inp.value = normalizeCode(initialJoinCode);
            joinRoom(initialJoinCode);
        } else {
            switchLobbyTab("host");
        }
    }

    function closeLobby() {
        disconnect();
        const modal = document.getElementById("pvp-lobby-modal");
        if (modal) modal.style.display = "none";
    }

    let lobbyEventsBound = false;
    function bindLobbyEvents() {
        if (lobbyEventsBound) return;
        lobbyEventsBound = true;
        const btnPlayPvp = document.getElementById("btn-pvp-mode");
        if (btnPlayPvp) btnPlayPvp.addEventListener("click", () => openLobby(null));

        const btnClose = document.getElementById("btn-pvp-close");
        if (btnClose) btnClose.addEventListener("click", closeLobby);

        const tabHost = document.getElementById("btn-pvp-tab-host");
        if (tabHost) tabHost.addEventListener("click", () => switchLobbyTab("host"));

        const tabJoin = document.getElementById("btn-pvp-tab-join");
        if (tabJoin) tabJoin.addEventListener("click", () => switchLobbyTab("join"));

        const btnCopyCode = document.getElementById("btn-pvp-copy-code");
        if (btnCopyCode) {
            btnCopyCode.addEventListener("click", () => {
                if (!roomCode) return;
                navigator.clipboard?.writeText(roomCode);
                btnCopyCode.innerText = "Copied!";
                setTimeout(() => { btnCopyCode.innerText = "Copy Code"; }, 1400);
            });
        }

        const btnCopyLink = document.getElementById("btn-pvp-copy-link");
        if (btnCopyLink) {
            btnCopyLink.addEventListener("click", () => {
                if (!roomCode) return;
                const url = new URL(window.location.href);
                url.searchParams.set("join", roomCode);
                navigator.clipboard?.writeText(url.toString());
                btnCopyLink.innerText = "Link Copied!";
                setTimeout(() => { btnCopyLink.innerText = "Copy Invite Link"; }, 1400);
            });
        }

        const btnNewCode = document.getElementById("btn-pvp-new-code");
        if (btnNewCode) btnNewCode.addEventListener("click", () => hostRoom(0));

        const presetSelect = document.getElementById("pvp-preset-select");
        if (presetSelect) {
            presetSelect.addEventListener("change", (e) => {
                currentPresetKey = e.target.value;
                const customBox = document.getElementById("pvp-custom-resources");
                if (customBox) customBox.style.display = currentPresetKey === "custom" ? "grid" : "none";
                broadcastLobbyConfig();
            });
        }

        const pvpMapModeSelect = document.getElementById("pvp-map-mode-select");
        const pvpSeedInput = document.getElementById("pvp-seed-input");
        const pvpCustomBox = document.getElementById("pvp-custom-map-box");
        const renderPvpCustomPreview = (spec) => {
            if (typeof window.drawCustomMapPreview !== "function") return;
            const canvas = document.getElementById("pvp-custom-map-preview");
            if (canvas) window.drawCustomMapPreview(canvas, spec || readPvpCustomMapInputs());
        };
        const writePvpCustomMapInputs = (spec) => {
            const wEl = document.getElementById("pvp-custom-w");
            const hEl = document.getElementById("pvp-custom-h");
            const kxEl = document.getElementById("pvp-custom-kx");
            const kzEl = document.getElementById("pvp-custom-kz");
            const blueLbl = document.getElementById("pvp-custom-blue-label");
            if (wEl) wEl.value = spec.width;
            if (hEl) hEl.value = spec.height;
            if (kxEl) kxEl.value = spec.redKeepX;
            if (kzEl) kzEl.value = spec.redKeepZ;
            if (blueLbl) blueLbl.innerText = `Blue: (${spec.redKeepX === 0 ? 0 : -spec.redKeepX}, ${spec.redKeepZ === 0 ? 0 : -spec.redKeepZ})`;
        };
        const syncPvpSeedFromCustom = () => {
            const spec = readPvpCustomMapInputs();
            writePvpCustomMapInputs(spec);
            if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                const parsed = parseMapCode(pvpSeedInput.value, "custom", spec);
                pvpSeedInput.value = formatMapCode("custom", parsed.seed, spec);
            }
            renderPvpCustomPreview(spec);
            broadcastLobbyConfig();
        };
        if (pvpMapModeSelect) {
            pvpMapModeSelect.addEventListener("change", (e) => {
                const mode = e.target.value;
                if (pvpCustomBox) pvpCustomBox.style.display = mode === "custom" ? "block" : "none";
                const spec = readPvpCustomMapInputs();
                if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                    const parsed = parseMapCode(pvpSeedInput.value, mode, spec);
                    if (parsed.isCustom) pvpSeedInput.value = formatMapCode(mode, parsed.seed, spec);
                }
                if (mode === "custom") renderPvpCustomPreview(spec);
                broadcastLobbyConfig();
            });
        }
        ["pvp-custom-w", "pvp-custom-h", "pvp-custom-kx", "pvp-custom-kz"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("change", syncPvpSeedFromCustom);
        });
        const btnPvpCenterKeeps = document.getElementById("btn-pvp-custom-center-keeps");
        if (btnPvpCenterKeeps) {
            btnPvpCenterKeeps.addEventListener("click", () => {
                const wEl = document.getElementById("pvp-custom-w");
                const hEl = document.getElementById("pvp-custom-h");
                const raw = {
                    width: wEl ? parseInt(wEl.value, 10) : 300,
                    height: hEl ? parseInt(hEl.value, 10) : 300
                };
                const spec = (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
                writePvpCustomMapInputs(spec);
                syncPvpSeedFromCustom();
            });
        }
        (function bindPvpCustomMapPreviewPointer() {
            const canvas = document.getElementById("pvp-custom-map-preview");
            if (!canvas) return;
            let dragging = false;
            const pickAtEvent = (e, shouldBroadcast) => {
                const pr = canvas._previewRect;
                if (!pr || pr.scale <= 0) return;
                const rect = canvas.getBoundingClientRect();
                const px = (e.clientX - rect.left) * (canvas.width / (rect.width || canvas.width));
                const py = (e.clientY - rect.top) * (canvas.height / (rect.height || canvas.height));
                const wx = Math.round((px - pr.ox) / pr.scale - pr.W / 2);
                const wz = Math.round((py - pr.oy) / pr.scale - pr.H / 2);
                const raw = { width: pr.W, height: pr.H, redKeepX: wx, redKeepZ: wz };
                const spec = (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
                writePvpCustomMapInputs(spec);
                if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                    const parsed = parseMapCode(pvpSeedInput.value, "custom", spec);
                    pvpSeedInput.value = formatMapCode("custom", parsed.seed, spec);
                }
                renderPvpCustomPreview(spec);
                if (shouldBroadcast) broadcastLobbyConfig();
            };
            canvas.addEventListener("mousedown", (e) => {
                dragging = true;
                pickAtEvent(e, false);
            });
            window.addEventListener("mousemove", (e) => {
                if (dragging) pickAtEvent(e, false);
            });
            window.addEventListener("mouseup", (e) => {
                if (!dragging) return;
                dragging = false;
                pickAtEvent(e, true);
            });
        })();
        if (pvpSeedInput) {
            pvpSeedInput.addEventListener("input", () => {
                if (pvpMapModeSelect && typeof parseMapCode === "function") {
                    const parsed = parseMapCode(pvpSeedInput.value, pvpMapModeSelect.value, readPvpCustomMapInputs());
                    if (pvpSeedInput.value.trim() && parsed.mode !== pvpMapModeSelect.value) {
                        pvpMapModeSelect.value = parsed.mode;
                        if (pvpCustomBox) pvpCustomBox.style.display = parsed.mode === "custom" ? "block" : "none";
                    }
                    if (parsed.customSpec) {
                        writePvpCustomMapInputs(parsed.customSpec);
                        renderPvpCustomPreview(parsed.customSpec);
                    }
                }
                broadcastLobbyConfig();
            });
        }
        const btnPvpCopySeed = document.getElementById("btn-pvp-copy-seed");
        if (btnPvpCopySeed) {
            btnPvpCopySeed.addEventListener("click", () => {
                const mode = pvpMapModeSelect ? pvpMapModeSelect.value : "standard";
                const raw = pvpSeedInput ? pvpSeedInput.value : "";
                const spec = readPvpCustomMapInputs();
                const parsed = typeof parseMapCode === "function" ? parseMapCode(raw, mode, spec) : { mode: mode, seed: raw || GameRNG.getSeed(), customSpec: spec };
                const code = typeof formatMapCode === "function" ? formatMapCode(parsed.mode, parsed.seed, parsed.customSpec || spec) : parsed.seed;
                if (typeof window.copyTextToClipboardSafe === "function") {
                    window.copyTextToClipboardSafe(code, btnPvpCopySeed, "Copy");
                }
            });
        }
        const btnPvpRandomSeed = document.getElementById("btn-pvp-random-seed");
        if (btnPvpRandomSeed) {
            btnPvpRandomSeed.addEventListener("click", () => {
                const mode = pvpMapModeSelect ? pvpMapModeSelect.value : "standard";
                const newSeed = GameRNG.generateRandomSeed();
                const spec = readPvpCustomMapInputs();
                if (pvpSeedInput) {
                    pvpSeedInput.value = typeof formatMapCode === "function" ? formatMapCode(mode, newSeed, spec) : newSeed;
                }
                broadcastLobbyConfig();
            });
        }

        ["pvp-res-gold", "pvp-res-food", "pvp-res-bread", "pvp-res-wood", "pvp-res-stone", "pvp-res-iron", "pvp-res-gear"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("input", broadcastLobbyConfig);
        });

        const btnJoin = document.getElementById("btn-pvp-join-room");
        const joinInput = document.getElementById("pvp-join-code-input");
        if (btnJoin) {
            btnJoin.addEventListener("click", () => joinRoom(joinInput ? joinInput.value : ""));
        }
        if (joinInput) {
            joinInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") joinRoom(joinInput.value);
            });
        }

        const btnStart = document.getElementById("btn-pvp-start-match");
        if (btnStart) btnStart.addEventListener("click", hostStartMatch);

        // Manual Direct WebRTC fallback buttons
        const btnManualToggle = document.getElementById("btn-pvp-toggle-manual");
        if (btnManualToggle) {
            btnManualToggle.addEventListener("click", () => {
                const box = document.getElementById("pvp-manual-box");
                if (box) box.style.display = box.style.display === "none" ? "block" : "none";
            });
        }
        const btnGenOffer = document.getElementById("btn-pvp-gen-offer");
        if (btnGenOffer) btnGenOffer.addEventListener("click", createManualHostOffer);

        const btnCopyOffer = document.getElementById("btn-pvp-copy-offer");
        if (btnCopyOffer) {
            btnCopyOffer.addEventListener("click", () => {
                const el = document.getElementById("pvp-manual-host-offer");
                if (el && el.value) {
                    navigator.clipboard?.writeText(el.value);
                    btnCopyOffer.innerText = "Copied!";
                    setTimeout(() => { btnCopyOffer.innerText = "Copy Invite"; }, 1400);
                }
            });
        }

        const btnAcceptAnswer = document.getElementById("btn-pvp-accept-answer");
        if (btnAcceptAnswer) {
            btnAcceptAnswer.addEventListener("click", () => {
                const el = document.getElementById("pvp-manual-host-answer-in");
                acceptManualHostAnswer(el ? el.value : "");
            });
        }

        const btnGenAnswer = document.getElementById("btn-pvp-gen-answer");
        if (btnGenAnswer) {
            btnGenAnswer.addEventListener("click", () => {
                const el = document.getElementById("pvp-manual-guest-offer-in");
                createManualGuestAnswer(el ? el.value : "");
            });
        }

        const btnCopyAnswer = document.getElementById("btn-pvp-copy-answer");
        if (btnCopyAnswer) {
            btnCopyAnswer.addEventListener("click", () => {
                const el = document.getElementById("pvp-manual-guest-answer");
                if (el && el.value) {
                    navigator.clipboard?.writeText(el.value);
                    btnCopyAnswer.innerText = "Copied!";
                    setTimeout(() => { btnCopyAnswer.innerText = "Copy Reply"; }, 1400);
                }
            });
        }

        // Auto-open PvP Join tab if URL has ?join=CODE
        try {
            const params = new URLSearchParams(window.location.search);
            const autoJoin = params.get("join");
            if (autoJoin && normalizeCode(autoJoin).length >= 4) {
                setTimeout(() => openLobby(autoJoin), 150);
            }
        } catch (_) {}
    }

    if (document.getElementById("btn-pvp-mode") || document.readyState !== "loading") {
        setTimeout(bindLobbyEvents, 0);
    } else {
        document.addEventListener("DOMContentLoaded", bindLobbyEvents);
    }

    return {
        openLobby: openLobby,
        closeLobby: closeLobby,
        disconnect: disconnect,
        sendPacket: sendPacket,
        isConnected: function() { return connected; },
        getPingMs: function() { return pingMs; }
    };
})();

window.PvpNetwork = PvpNetwork;
