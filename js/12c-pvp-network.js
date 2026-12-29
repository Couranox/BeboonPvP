// ==========================================
// PVP NETWORKING (ROOM CODE + DIRECT WEBRTC + LOCKSTEP)
// ==========================================
// Supports both 1v1 and 2v2 (2-4 humans via Host-Star relay + deterministic bots)
// 1. 6-character Room Code Hosting & Joining over PeerJS WebRTC DataChannel
//    (plus automatic same-device BroadcastChannel so multi-tab testing works offline)
// 2. Manual Direct WebRTC Invite/Reply Code fallback (2-player zero signaling server)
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
    },
    test: {
        label: "Sandbox (10,000 Res, 5 Gear)",
        resources: { gold: 10000, food: 10000, wood: 10000, stone: 10000, iron: 10000, premium_food: 0, brew: 0, furniture: 0, gem: 0, fine_wares: 0 },
        startingGearCount: 5
    }
};

const PVP_BUILD_ID = "ksvp-2v2-2026-12-v6";
const PVP_GUEST_KEYS = ["p2", "p3", "p4"];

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
// LOCKSTEP SYNCHRONIZATION ENGINE (N-PLAYER)
// ==========================================
const PvpLockstep = (function() {
    const TURN_TICKS = 3;          // 3 ticks @ 60 Hz = 50ms per network turn
    const BASE_INPUT_DELAY_TURNS = 2;
    const SENT_TURN_HISTORY = 240; // 12s of sent turns retained for automatic NACK resend
    const TURN_REQ_INITIAL_MS = 450;
    const TURN_REQ_REPEAT_MS = 800;
    let inputDelayTurns = BASE_INPUT_DELAY_TURNS;   // Adaptive 2..6 turns (100ms..300ms pipeline)

    let active = false;
    let activeHumanFactions = ["red", "blue"];
    let hostFaction = "red";
    let localOutbox = [];
    let turnBuffer = Object.create(null);  // turn -> { [fac]: cmds[] | null }
    let sentTurns = Object.create(null);   // turn -> local outgoing turn packet
    let knownTurns = Object.create(null);  // turn -> { [fac]: full turn packet } (for Host relay resends)
    let lastSentTurn = -1;
    let localHashes = Object.create(null);
    let remoteHashes = Object.create(null); // hashTurn -> { [fac]: hash }
    let verifiedHashTurns = Object.create(null);
    let lastCompletedTurn = -1;
    let lastCompletedHash = 0;
    let waitingSinceMs = 0;
    let lastTurnReqMs = 0;
    let lastPeerReqReplyMs = 0;
    let desyncDetected = false;
    let scheduledDelayCfg = null;
    let lastDelayChangeTurn = -100;

    function canonicalizeFactions(list) {
        const base = (typeof ALL_FACTIONS !== "undefined") ? ALL_FACTIONS : ["red", "orange", "blue", "purple"];
        if (!Array.isArray(list) || list.length === 0) return ["red", "blue"];
        const set = new Set(list);
        const out = base.filter(f => set.has(f));
        return out.length > 0 ? out : ["red", "blue"];
    }

    function ensureTurnSlot(turn) {
        if (!turnBuffer[turn]) {
            const slot = {};
            for (let i = 0; i < activeHumanFactions.length; i++) {
                slot[activeHumanFactions[i]] = null;
            }
            turnBuffer[turn] = slot;
        }
        return turnBuffer[turn];
    }

    function archiveTurnPacket(turn, fac, pkt) {
        if (!knownTurns[turn]) knownTurns[turn] = {};
        knownTurns[turn][fac] = pkt;
    }

    function startSession(humanFactions, hostFac) {
        active = true;
        activeHumanFactions = canonicalizeFactions(humanFactions);
        hostFaction = (hostFac && activeHumanFactions.includes(hostFac)) ? hostFac : activeHumanFactions[0];
        inputDelayTurns = BASE_INPUT_DELAY_TURNS;
        scheduledDelayCfg = null;
        lastDelayChangeTurn = -100;
        localOutbox = [];
        turnBuffer = Object.create(null);
        sentTurns = Object.create(null);
        knownTurns = Object.create(null);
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

        // Pre-seed pipeline turns 0 .. BASE_INPUT_DELAY_TURNS - 1 with empty turns on all peers
        for (let t = 0; t < BASE_INPUT_DELAY_TURNS; t++) {
            const slot = {};
            for (let i = 0; i < activeHumanFactions.length; i++) {
                slot[activeHumanFactions[i]] = [];
            }
            turnBuffer[t] = slot;
        }
        updateHudBadge();
    }

    function stopSession() {
        active = false;
        activeHumanFactions = ["red", "blue"];
        hostFaction = "red";
        inputDelayTurns = BASE_INPUT_DELAY_TURNS;
        scheduledDelayCfg = null;
        localOutbox = [];
        turnBuffer = Object.create(null);
        sentTurns = Object.create(null);
        knownTurns = Object.create(null);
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

    function getActiveHumanFactions() {
        return activeHumanFactions.slice();
    }

    function queueLocalCommand(cmd) {
        if (!active) return;
        localOutbox.push(cmd);
    }

    function receiveRemoteTurn(packet) {
        if (!active || !packet || typeof packet.turn !== "number") return;
        const curTurn = Math.floor(simTick / TURN_TICKS);
        let senderFac = null;
        if (packet.faction && activeHumanFactions.includes(packet.faction)) {
            senderFac = packet.faction;
        } else {
            senderFac = activeHumanFactions.find(f => f !== localFaction) || null;
        }
        if (!senderFac || senderFac === localFaction) return;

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
            if (!Array.isArray(slot[senderFac])) {
                slot[senderFac] = Array.isArray(packet.cmds) ? packet.cmds : [];
            }
            const normalizedPkt = packet.faction ? packet : Object.assign({}, packet, { faction: senderFac });
            archiveTurnPacket(packet.turn, senderFac, normalizedPkt);
            if (packet.turn > lastSentTurn) lastSentTurn = packet.turn;
        }
        if (
            typeof packet.hashTurn === "number" &&
            packet.hashTurn >= 0 &&
            packet.hashTurn >= curTurn - SENT_TURN_HISTORY &&
            !verifiedHashTurns[packet.hashTurn] &&
            typeof packet.hash === "number"
        ) {
            if (!remoteHashes[packet.hashTurn]) remoteHashes[packet.hashTurn] = {};
            remoteHashes[packet.hashTurn][senderFac] = packet.hash >>> 0;
            verifyTurnHash(packet.hashTurn);
        }
    }

    function handleTurnRequest(reqTurn, missingFacs, replyFn) {
        if (!active || typeof reqTurn !== "number" || !window.PvpNetwork || !window.PvpNetwork.isConnected()) return;
        const startT = reqTurn | 0;
        if (startT < 0) return;
        const sendOut = (typeof replyFn === "function") ? replyFn : (pkt) => window.PvpNetwork.sendPacket(pkt);
        const wantSet = Array.isArray(missingFacs) && missingFacs.length > 0 ? new Set(missingFacs) : null;
        let resent = 0;
        const maxT = Math.min(lastSentTurn, startT + 7);
        for (let t = startT; t <= maxT; t++) {
            const cache = knownTurns[t];
            if (cache) {
                for (const fac in cache) {
                    if (wantSet && !wantSet.has(fac)) continue;
                    sendOut(cache[fac]);
                    resent++;
                }
            } else if (sentTurns[t] && (!wantSet || wantSet.has(localFaction))) {
                sendOut(sentTurns[t]);
                resent++;
            }
        }
        // Deadlock prevention: if peer awaits a future turn we can't produce yet because we're waiting at curTurn, request curTurn immediately
        const curTurn = Math.floor(simTick / TURN_TICKS);
        const curSlot = turnBuffer[curTurn];
        const missingLocal = [];
        for (let i = 0; i < activeHumanFactions.length; i++) {
            const f = activeHumanFactions[i];
            if (f !== localFaction && (!curSlot || !Array.isArray(curSlot[f]))) missingLocal.push(f);
        }
        if (resent === 0 && startT > lastSentTurn && missingLocal.length > 0) {
            const now = performance.now();
            if (now - lastPeerReqReplyMs >= 250) {
                lastPeerReqReplyMs = now;
                window.PvpNetwork.sendPacket({ kind: "turn_req", turn: curTurn, missing: missingLocal });
            }
        }
    }

    function verifyTurnHash(turn) {
        if (desyncDetected) return;
        if (localHashes[turn] === undefined || !remoteHashes[turn]) return;
        const lh = localHashes[turn] >>> 0;
        const rMap = remoteHashes[turn];
        let matchedAll = true;
        for (let i = 0; i < activeHumanFactions.length; i++) {
            const f = activeHumanFactions[i];
            if (f === localFaction) continue;
            if (rMap[f] === undefined) {
                matchedAll = false;
                continue;
            }
            const rh = rMap[f] >>> 0;
            if (lh !== rh) {
                desyncDetected = true;
                console.error("[PvP Lockstep] Desync detected at turn " + turn + " vs " + f + ": local=" + lh + ", remote=" + rh);
                if (typeof showStatusLog === "function") {
                    showStatusLog("Warning: PvP state desync detected at turn " + turn + "!");
                }
                updateHudBadge();
                return;
            }
        }
        if (matchedAll) {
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
        let resMix = aliveCount | 0;
        const facList = (typeof ALL_FACTIONS !== "undefined") ? ALL_FACTIONS : ["red", "orange", "blue", "purple"];
        const primes = [17, 29, 43, 59, 71, 83, 101, 107, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179];
        for (let fi = 0; fi < facList.length; fi++) {
            const f = facList[fi];
            if (typeof isFactionActive === "function" && !isFactionActive(f)) continue;
            const r = getFactionResources(f);
            const pBase = fi * 5;
            resMix = (resMix +
                Math.imul(r.gold | 0, primes[pBase]) +
                Math.imul(r.food | 0, primes[pBase + 1]) +
                Math.imul(r.wood | 0, primes[pBase + 2]) +
                Math.imul(r.stone | 0, primes[pBase + 3]) +
                Math.imul(r.iron | 0, primes[pBase + 4])
            ) | 0;
        }
        h = Math.imul(h ^ resMix, 2654435761) >>> 0;
        return h >>> 0;
    }

    function canStepTick(currentSimTick) {
        if (!active) return true;
        if (currentSimTick % TURN_TICKS !== 0) return true;
        const turn = Math.floor(currentSimTick / TURN_TICKS);
        const slot = ensureTurnSlot(turn);

        let ready = true;
        const missing = [];
        for (let i = 0; i < activeHumanFactions.length; i++) {
            const f = activeHumanFactions[i];
            if (!Array.isArray(slot[f])) {
                ready = false;
                if (f !== localFaction) missing.push(f);
            }
        }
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
            if (missing.length > 0 && waitedMs >= TURN_REQ_INITIAL_MS && (lastTurnReqMs === 0 || (now - lastTurnReqMs) >= TURN_REQ_REPEAT_MS)) {
                if (window.PvpNetwork && window.PvpNetwork.isConnected()) {
                    lastTurnReqMs = now;
                    window.PvpNetwork.sendPacket({ kind: "turn_req", turn: turn, missing: missing });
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
        const futureSlot = turnBuffer[curTurn + inputDelayTurns + 1];
        if (!futureSlot) return MAX_SIM_TICKS_PER_FRAME;
        for (let i = 0; i < activeHumanFactions.length; i++) {
            const f = activeHumanFactions[i];
            if (f !== localFaction && !Array.isArray(futureSlot[f])) return MAX_SIM_TICKS_PER_FRAME;
        }
        return 9;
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
                        for (let i = 0; i < activeHumanFactions.length; i++) {
                            const f = activeHumanFactions[i];
                            if (!fSlot[f]) fSlot[f] = [];
                        }
                        if (!sentTurns[fillT]) {
                            const fillPkt = { kind: "turn", faction: localFaction, turn: fillT, cmds: [], hashTurn: -1, hash: 0, delayCfg: null };
                            sentTurns[fillT] = fillPkt;
                            archiveTurnPacket(fillT, localFaction, fillPkt);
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
            if (localFaction === hostFaction && !scheduledDelayCfg && (turn - lastDelayChangeTurn >= 40) && window.PvpNetwork) {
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
                faction: localFaction,
                turn: targetTurn,
                cmds: outgoingCmds,
                hashTurn: sentHashTurn,
                hash: sentHash,
                delayCfg: delayCfgOut
            };
            sentTurns[targetTurn] = turnPacket;
            archiveTurnPacket(targetTurn, localFaction, turnPacket);
            if (targetTurn > lastSentTurn) lastSentTurn = targetTurn;

            if (window.PvpNetwork) {
                window.PvpNetwork.sendPacket(turnPacket);
            }
        }

        const slot = ensureTurnSlot(turn);
        // Execute commands in deterministic canonical faction order on every peer
        for (let fi = 0; fi < activeHumanFactions.length; fi++) {
            const f = activeHumanFactions[fi];
            const cmds = slot[f] || [];
            for (let i = 0; i < cmds.length; i++) {
                const c = Object.assign({}, cmds[i], { faction: f });
                try {
                    window.PvpCommands.execute(c);
                } catch (err) {
                    console.error("[PvP Lockstep] " + f + " command error at turn " + turn + ":", err);
                }
            }
        }

        // Cleanup old turn slots and history buffers
        if (turn >= 4) {
            delete turnBuffer[turn - 4];
        }
        if (turn >= SENT_TURN_HISTORY) {
            const oldT = turn - SENT_TURN_HISTORY;
            delete sentTurns[oldT];
            delete knownTurns[oldT];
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
        const roleLabel = (typeof getFactionName === "function") ? getFactionName(localFaction).toUpperCase() : String(localFaction || "RED").toUpperCase();
        const roleColor = (typeof getFactionCssHex === "function") ? getFactionCssHex(localFaction) : (localFaction === "blue" ? "#64b5f6" : "#ef5350");
        const netConnected = window.PvpNetwork ? window.PvpNetwork.isConnected() : false;
        const rtt = window.PvpNetwork ? window.PvpNetwork.getPingMs() : null;

        if (!netConnected) {
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#ff8a80;">Peer Disconnected</span>`;
        } else if (desyncDetected) {
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#ff5252;">DESYNC</span>`;
        } else if (isWaiting) {
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#ffd54f;">Syncing...</span>`;
        } else {
            const pingStr = rtt !== null ? `${rtt}ms` : "P2P";
            badge.innerHTML = `<span style="color:${roleColor};font-weight:700;">${roleLabel}</span>&nbsp;•&nbsp;<span style="color:#a5d6a7;">${pingStr}</span>`;
        }
    }

    // Background tab keepalive so alt-tabbing doesn't freeze peers' simulation.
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
        getActiveHumanFactions: getActiveHumanFactions,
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
// HOST-STAR P2P CONNECTION & LOBBY CONTROLLER
// ==========================================
const PvpNetwork = (function() {
    const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const PEER_PREFIX = "kspvp-v1-";

    let role = null;           // "host" | "guest" | null
    let roomCode = "";
    let transportType = null;  // Guest transport: "peerjs" | "broadcast" | "manual-webrtc" | null
    let connected = false;     // Guest connected flag
    let pingMs = null;         // Guest RTT to Host
    let myGuestKey = "p2";     // Guest's assigned key from Host ("p2" | "p3" | "p4")
    let pingInterval = null;

    // Host multi-guest map: guestKey -> { key, transport, conn, dc, bcSenderId, pingMs, incomingChunks }
    let guestLinks = Object.create(null);

    // PeerJS state
    let peerInstance = null;
    let peerConn = null;       // Guest-side connection to Host

    // BroadcastChannel (same-PC multi-tab fallback using the same 6-char code)
    let bcChannel = null;
    const bcPeerId = (function() {
        if (typeof crypto !== "undefined" && crypto.getRandomValues) {
            const u = new Uint32Array(2);
            crypto.getRandomValues(u);
            return "tab-" + u[0].toString(36) + u[1].toString(36);
        }
        return "tab-" + String(performance.now()).replace(".", "");
    })();

    // Manual Direct WebRTC state (2-player zero-server copy/paste fallback)
    let manualPc = null;
    let manualDc = null;

    // Transport-level JSON chunking (<= 6 KB slices)
    const CHUNK_MAX_CHARS = 6000;
    const MAX_CHUNK_PARTS = 256;
    const CHUNK_TTL_MS = 30000;
    let nextChunkId = 1;
    let guestIncomingChunks = Object.create(null);

    let currentPresetKey = "standard";
    let _pvpCustomPlacementSlot = "red";
    let hostReady = false;
    let localGuestReady = false;
    let overrideReady = false;
    let countdownActive = false;
    let countdownSeq = 0;
    let countdownTimers = [];
    let countdownFadeTimer = null;

    function _playUiTone(id) {
        if (typeof playSfx === "function") playSfx(id);
    }

    function _clearCountdownTimers() {
        for (let i = 0; i < countdownTimers.length; i++) {
            clearTimeout(countdownTimers[i]);
        }
        countdownTimers.length = 0;
    }

    function _hideCountdownOverlay() {
        if (countdownFadeTimer) {
            clearTimeout(countdownFadeTimer);
            countdownFadeTimer = null;
        }
        const ov = document.getElementById("pvp-countdown-overlay");
        if (ov) ov.style.display = "none";
    }

    function _showCountdownOverlay(val, subtitleText, canCancel) {
        if (countdownFadeTimer) {
            clearTimeout(countdownFadeTimer);
            countdownFadeTimer = null;
        }
        const ov = document.getElementById("pvp-countdown-overlay");
        const sub = document.getElementById("pvp-countdown-subtitle");
        const num = document.getElementById("pvp-countdown-number");
        const cancelBtn = document.getElementById("btn-pvp-countdown-cancel");
        if (sub && subtitleText) sub.innerText = subtitleText;
        if (num) {
            const isGo = (val === "FIGHT!" || val === 0);
            num.innerText = isGo ? "FIGHT!" : String(val);
            num.classList.toggle("is-go", isGo);
            num.classList.remove("is-pop");
            void num.offsetWidth;
            num.classList.add("is-pop");
        }
        if (cancelBtn) cancelBtn.style.display = canCancel ? "inline-block" : "none";
        if (ov) ov.style.display = "flex";
    }

    function _cancelCountdown(reason, broadcast) {
        const wasActive = countdownActive;
        _clearCountdownTimers();
        countdownActive = false;
        countdownSeq++;
        _hideCountdownOverlay();
        if (broadcast && role === "host" && isAnyConnected()) {
            sendPacket({ kind: "countdown_cancel", seq: countdownSeq, reason: reason || "Countdown cancelled." });
        }
        if (wasActive && reason) {
            _playUiTone("ui_error");
            if (role === "host") updateHostLobbyState(reason);
            else setLobbyStatus(reason, "info");
        } else if (role === "host" && wasActive) {
            updateHostLobbyState();
        }
    }

    function _syncReadyButton(btnId, isReady, disabled) {
        const btn = document.getElementById(btnId);
        if (!btn) return;
        btn.disabled = Boolean(disabled);
        btn.classList.toggle("is-ready", Boolean(isReady));
        btn.innerText = isReady ? "✓ Ready (Click to Unready)" : "Mark Ready";
    }

    function _buildReadyMap() {
        const readyMap = { host: Boolean(hostReady) };
        const connectedByGuest = {};
        for (let i = 0; i < PVP_GUEST_KEYS.length; i++) {
            const gk = PVP_GUEST_KEYS[i];
            const link = guestLinks[gk];
            connectedByGuest[gk] = Boolean(link);
            readyMap[gk] = Boolean(link && link.ready);
        }
        return { readyMap, connectedByGuest };
    }

    function _renderReadyRoster(containerId, hostFac, requiredGuests, assignedByGuest, readyMap, connectedByGuest) {
        const el = document.getElementById(containerId);
        if (!el) return;
        const req = Array.isArray(requiredGuests) ? requiredGuests : ["p2"];
        const parts = [];
        const makeChip = (fac, label, isConn, isReady) => {
            const fName = (fac && typeof getFactionName === "function") ? getFactionName(fac) : "";
            const hex = (fac && typeof getFactionCssHex === "function") ? getFactionCssHex(fac) : "#6d4c41";
            const cls = !isConn ? "is-disconnected" : (isReady ? "is-ready" : "is-waiting");
            const status = !isConn ? "Not Joined" : (isReady ? "✓ Ready" : "Waiting");
            const namePart = fName ? `${fName} (${label})` : label;
            return `<span class="pvp-ready-chip ${cls}"><span class="skirmish-swatch" style="background:${hex};margin-right:2px;width:10px;height:10px;"></span>${namePart}: ${status}</span>`;
        };
        parts.push(makeChip(hostFac || "red", "Host", true, Boolean(readyMap && readyMap.host)));
        for (let i = 0; i < req.length; i++) {
            const gk = req[i];
            const fac = (assignedByGuest && assignedByGuest[gk]) || null;
            const isConn = Boolean(connectedByGuest && connectedByGuest[gk]);
            const isReady = Boolean(readyMap && readyMap[gk]);
            parts.push(makeChip(fac, _formatGuestLabel(gk), isConn, isReady));
        }
        el.innerHTML = parts.join("");
    }

    function _resetReadyOnRuleChange() {
        if (countdownActive) {
            _cancelCountdown("Settings changed — countdown cancelled.", true);
        }
        hostReady = false;
        _syncReadyButton("btn-pvp-host-ready", false, false);
        for (const k in guestLinks) {
            guestLinks[k].ready = false;
        }
    }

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

    function getConnectedGuestKeys() {
        return Object.keys(guestLinks);
    }

    function isAnyConnected() {
        if (role === "host") return Object.keys(guestLinks).length > 0;
        return connected;
    }

    function getEffectivePingMs() {
        if (role === "host") {
            let maxRtt = null;
            for (const k in guestLinks) {
                const p = guestLinks[k].pingMs;
                if (typeof p === "number" && (maxRtt === null || p > maxRtt)) maxRtt = p;
            }
            return maxRtt;
        }
        return pingMs;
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

    function updateLobbyPingPill() {
        const pingSpan = document.getElementById("pvp-lobby-ping");
        if (!pingSpan) return;
        const p = getEffectivePingMs();
        if (p !== null) {
            pingSpan.innerText = (role === "host" && getConnectedGuestKeys().length > 1 ? "Max Ping: " : "Ping: ") + p + " ms";
        } else {
            pingSpan.innerText = "P2P Ready";
        }
    }

    function _formatGuestLabel(gk) {
        if (gk === "p2") return "Player 2";
        if (gk === "p3") return "Player 3";
        if (gk === "p4") return "Player 4";
        return String(gk || "Guest").toUpperCase();
    }

    function _getMatchFormat() {
        const el = document.getElementById("pvp-match-format-select");
        return (el && el.value === "2v2") ? "2v2" : "1v1";
    }

    function _ensurePingTimer() {
        if (pingInterval) return;
        pingInterval = setInterval(function() {
            if (isAnyConnected()) {
                sendPacket({ kind: "ping", ts: performance.now() });
            }
        }, 1500);
    }

    function cleanupTransports() {
        _cancelCountdown(null, false);
        connected = false;
        transportType = null;
        pingMs = null;
        myGuestKey = "p2";
        hostReady = false;
        localGuestReady = false;
        guestIncomingChunks = Object.create(null);
        if (pingInterval) {
            clearInterval(pingInterval);
            pingInterval = null;
        }
        for (const k in guestLinks) {
            const g = guestLinks[k];
            if (g.conn) { try { g.conn.close(); } catch (_) {} }
            if (g.dc) { try { g.dc.close(); } catch (_) {} }
        }
        guestLinks = Object.create(null);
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
        _syncReadyButton("btn-pvp-host-ready", false, false);
        _syncReadyButton("btn-pvp-guest-ready", false, true);
        const guestRoster = document.getElementById("pvp-guest-ready-roster");
        if (guestRoster) guestRoster.innerHTML = "";
        const badgeEl = document.getElementById("pvp-guest-slot-badge");
        if (badgeEl) badgeEl.innerText = "";
        const startBtn = document.getElementById("btn-pvp-start-match");
        if (startBtn) {
            startBtn.disabled = true;
            startBtn.innerText = "Start PvP Match (Waiting for Player 2...)";
        }
    }

    function disconnect() {
        if (isAnyConnected()) {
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

    function _sendRawToGuest(guestEntry, frameObj, preSerializedJson) {
        if (!guestEntry || !frameObj) return false;
        try {
            if (guestEntry.transport === "peerjs" && guestEntry.conn && guestEntry.conn.open) {
                guestEntry.conn.send(frameObj);
                return true;
            } else if (guestEntry.transport === "manual-webrtc" && guestEntry.dc && guestEntry.dc.readyState === "open") {
                guestEntry.dc.send(preSerializedJson !== undefined ? preSerializedJson : JSON.stringify(frameObj));
                return true;
            } else if (guestEntry.transport === "broadcast" && bcChannel) {
                bcChannel.postMessage({ sender: bcPeerId, target: guestEntry.bcSenderId, payload: frameObj });
                return true;
            }
        } catch (err) {
            console.warn("[PvP] _sendRawToGuest error:", err);
        }
        return false;
    }

    function _sendToGuest(guestEntry, obj) {
        if (!guestEntry || !obj) return false;
        if (guestEntry.transport === "broadcast") {
            return _sendRawToGuest(guestEntry, obj);
        }
        let raw;
        try {
            raw = JSON.stringify(obj);
        } catch (err) {
            console.warn("[PvP] Packet serialization error:", err);
            return false;
        }
        if (raw.length <= CHUNK_MAX_CHARS) {
            return _sendRawToGuest(guestEntry, obj, raw);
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
            if (!_sendRawToGuest(guestEntry, { kind: "chunk", id: msgId, idx: idx, total: total, data: slice })) {
                return false;
            }
        }
        return true;
    }

    function _sendRawGuestFrame(frameObj, preSerializedJson) {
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
            console.warn("[PvP] _sendRawGuestFrame error:", err);
        }
        return false;
    }

    function sendPacket(obj, excludeGuestKey) {
        if (!obj) return false;
        if (role === "host") {
            let anySent = false;
            for (const k in guestLinks) {
                if (excludeGuestKey && k === excludeGuestKey) continue;
                if (_sendToGuest(guestLinks[k], obj)) anySent = true;
            }
            return anySent;
        }
        if (!connected) return false;
        if (transportType === "broadcast") {
            return _sendRawGuestFrame(obj);
        }
        let raw;
        try {
            raw = JSON.stringify(obj);
        } catch (err) {
            console.warn("[PvP] Packet serialization error:", err);
            return false;
        }
        if (raw.length <= CHUNK_MAX_CHARS) {
            return _sendRawGuestFrame(obj, raw);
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
            if (!_sendRawGuestFrame({ kind: "chunk", id: msgId, idx: idx, total: total, data: slice })) {
                return false;
            }
        }
        return true;
    }

    function _handleIncomingChunk(msg, fromGuestKey) {
        const id = msg.id;
        const idx = msg.idx | 0;
        const total = msg.total | 0;
        if (id === undefined || id === null || total <= 1 || total > MAX_CHUNK_PARTS || idx < 0 || idx >= total || typeof msg.data !== "string") {
            return;
        }
        const bucket = (role === "host" && fromGuestKey && guestLinks[fromGuestKey])
            ? guestLinks[fromGuestKey].incomingChunks
            : guestIncomingChunks;
        const now = performance.now();
        for (const k in bucket) {
            if (now - bucket[k].ts > CHUNK_TTL_MS) {
                delete bucket[k];
            }
        }
        let entry = bucket[id];
        if (!entry) {
            entry = { total: total, count: 0, parts: new Array(total), ts: now };
            bucket[id] = entry;
        } else if (entry.total !== total) {
            delete bucket[id];
            return;
        }
        if (entry.parts[idx] === undefined) {
            entry.parts[idx] = msg.data;
            entry.count++;
            entry.ts = now;
        }
        if (entry.count === entry.total) {
            const fullJson = entry.parts.join("");
            delete bucket[id];
            let parsed = null;
            try {
                parsed = JSON.parse(fullJson);
            } catch (err) {
                console.warn("[PvP] Reassembled chunk JSON parse error:", err);
                return;
            }
            if (parsed && parsed.kind !== "chunk") {
                handleIncomingPacket(parsed, fromGuestKey);
            }
        }
    }

    function _allocateGuestKey() {
        const cfg = readHostLobbyConfig();
        const req = cfg.requiredGuests || ["p2"];
        for (let i = 0; i < req.length; i++) {
            if (!guestLinks[req[i]]) return req[i];
        }
        const maxGuests = (cfg.matchFormat === "2v2") ? 3 : 1;
        if (getConnectedGuestKeys().length >= maxGuests) return null;
        for (let i = 0; i < PVP_GUEST_KEYS.length; i++) {
            if (!guestLinks[PVP_GUEST_KEYS[i]]) return PVP_GUEST_KEYS[i];
        }
        return null;
    }

    function onHostGuestConnected(guestKey, viaType, handles) {
        const entry = {
            key: guestKey,
            transport: viaType,
            conn: handles.conn || null,
            dc: handles.dc || null,
            bcSenderId: handles.bcSenderId || null,
            pingMs: null,
            ready: false,
            incomingChunks: Object.create(null)
        };
        guestLinks[guestKey] = entry;
        _ensurePingTimer();
        _sendToGuest(entry, { kind: "welcome", guestKey: guestKey, buildId: PVP_BUILD_ID });
        _sendToGuest(entry, { kind: "hello", buildId: PVP_BUILD_ID, terrainHash: computeTerrainChecksum() });
        _sendToGuest(entry, { kind: "ping", ts: performance.now() });
        updateHostLobbyState();
        broadcastLobbyConfig();
        PvpLockstep.updateHudBadge(false);
        return entry;
    }

    function onHostGuestDisconnected(guestKey, reason) {
        const had = Boolean(guestLinks[guestKey]);
        delete guestLinks[guestKey];
        if (!had) return;
        updateLobbyPingPill();
        PvpLockstep.updateHudBadge(false);
        const label = _formatGuestLabel(guestKey);
        if (countdownActive && !isGameStarted) {
            _cancelCountdown((reason || (label + " disconnected.")) + " Countdown cancelled.", true);
        }
        if (isGameStarted && gameDifficulty === "pvp" && !isGameOver) {
            if (typeof showStatusLog === "function") showStatusLog(reason || (label + " disconnected."));
        } else {
            updateHostLobbyState(reason || (label + " disconnected."));
            broadcastLobbyConfig();
        }
    }

    function onGuestConnected(viaType) {
        if (connected) return;
        connected = true;
        transportType = viaType;
        localGuestReady = false;
        guestIncomingChunks = Object.create(null);

        if (viaType !== "broadcast" && bcChannel) {
            try { bcChannel.close(); } catch (_) {}
            bcChannel = null;
        }
        if (viaType !== "peerjs" && peerInstance) {
            try { peerInstance.destroy(); } catch (_) {}
            peerInstance = null;
        }

        const viaLabel = viaType === "broadcast" ? "Local Tab Link" : (viaType === "manual-webrtc" ? "Direct WebRTC" : "Online P2P");
        setLobbyStatus("Connected to Host via " + viaLabel + "! Click Mark Ready when set.", "ok");
        _syncReadyButton("btn-pvp-guest-ready", false, false);
        _ensurePingTimer();
        sendPacket({ kind: "hello", buildId: PVP_BUILD_ID, terrainHash: computeTerrainChecksum() });
        sendPacket({ kind: "ping", ts: performance.now() });
        PvpLockstep.updateHudBadge(false);
    }

    function onGuestDisconnected(reason) {
        if (!connected && !isGameStarted) return;
        _cancelCountdown(null, false);
        connected = false;
        localGuestReady = false;
        _syncReadyButton("btn-pvp-guest-ready", false, true);
        if (pingInterval) {
            clearInterval(pingInterval);
            pingInterval = null;
        }
        PvpLockstep.updateHudBadge(false);
        const msg = reason || "Host disconnected.";
        if (isGameStarted && gameDifficulty === "pvp" && !isGameOver) {
            if (typeof showStatusLog === "function") showStatusLog(msg);
        } else {
            setLobbyStatus(msg, "error");
        }
    }

    function handleIncomingPacket(msg, fromGuestKey) {
        if (!msg || typeof msg !== "object") return;
        switch (msg.kind) {
            case "chunk":
                _handleIncomingChunk(msg, fromGuestKey);
                break;
            case "welcome":
                if (role === "guest" && msg.guestKey) {
                    myGuestKey = msg.guestKey;
                }
                break;
            case "ping":
                if (role === "host" && fromGuestKey && guestLinks[fromGuestKey]) {
                    _sendToGuest(guestLinks[fromGuestKey], { kind: "pong", ts: msg.ts });
                } else {
                    sendPacket({ kind: "pong", ts: msg.ts });
                }
                break;
            case "pong":
                if (typeof msg.ts === "number") {
                    const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
                    if (role === "host" && fromGuestKey && guestLinks[fromGuestKey]) {
                        guestLinks[fromGuestKey].pingMs = rtt;
                    } else {
                        pingMs = rtt;
                    }
                    updateLobbyPingPill();
                    PvpLockstep.updateHudBadge();
                }
                break;
            case "hello": {
                if (msg.buildId !== PVP_BUILD_ID) {
                    if (role === "host" && fromGuestKey) {
                        onHostGuestDisconnected(fromGuestKey, "Version mismatch from " + _formatGuestLabel(fromGuestKey) + "! Ensure all browsers reloaded.");
                    } else {
                        onGuestDisconnected("Version mismatch! Ensure all browsers reloaded the latest game.");
                    }
                }
                break;
            }
            case "set_ready":
                if (role === "host" && fromGuestKey && guestLinks[fromGuestKey]) {
                    const nextReady = Boolean(msg.ready);
                    const changed = guestLinks[fromGuestKey].ready !== nextReady;
                    guestLinks[fromGuestKey].ready = nextReady;
                    if (changed && nextReady) _playUiTone("ready_chime");
                    if (countdownActive && !nextReady && !overrideReady) {
                        _cancelCountdown(_formatGuestLabel(fromGuestKey) + " unreadied — countdown cancelled.", true);
                    }
                    broadcastLobbyConfig();
                }
                break;
            case "countdown_start":
                if (role === "guest") {
                    const assignedFac = (msg.assignedByGuest && msg.assignedByGuest[myGuestKey]) || null;
                    const teamNum = assignedFac && ((msg.teamByFaction && msg.teamByFaction[assignedFac]) || (typeof FACTION_META !== "undefined" && FACTION_META[assignedFac] ? FACTION_META[assignedFac].team : 1));
                    const subTxt = assignedFac && typeof getFactionName === "function"
                        ? `Starting as ${getFactionName(assignedFac)} (Team ${teamNum})`
                        : "Match Starting!";
                    countdownActive = true;
                    _showCountdownOverlay(msg.value || 3, subTxt, false);
                    _playUiTone("countdown_3");
                }
                break;
            case "countdown_tick":
                if (role === "guest" && (msg.value === 2 || msg.value === 1)) {
                    _showCountdownOverlay(msg.value, null, false);
                    _playUiTone(msg.value === 2 ? "countdown_2" : "countdown_1");
                }
                break;
            case "countdown_cancel":
                if (role === "guest") {
                    _cancelCountdown(msg.reason || "Countdown cancelled by Host.", false);
                }
                break;
            case "lobby_config":
                if (role === "guest") {
                    const guestSummary = document.getElementById("pvp-guest-rules-summary");
                    if (guestSummary && msg.summary) guestSummary.innerText = "Host Rules: " + msg.summary;
                    const badgeEl = document.getElementById("pvp-guest-slot-badge");
                    if (badgeEl) {
                        const assignedFac = (msg.assignedByGuest && msg.assignedByGuest[myGuestKey]) || null;
                        if (assignedFac && typeof getFactionName === "function") {
                            const teamNum = (msg.teamByFaction && msg.teamByFaction[assignedFac]) || (typeof FACTION_META !== "undefined" && FACTION_META[assignedFac] ? FACTION_META[assignedFac].team : 1);
                            const hex = (typeof getFactionCssHex === "function") ? getFactionCssHex(assignedFac) : "#3e2723";
                            badgeEl.innerHTML = `Your Slot: <span style="color:${hex};">${_formatGuestLabel(myGuestKey)} — ${getFactionName(assignedFac)} (Team ${teamNum})</span>`;
                        } else if (assignedFac === null && msg.matchFormat === "2v2") {
                            badgeEl.innerHTML = `<span style="color:#c62828;">${_formatGuestLabel(myGuestKey)} has no slot assigned yet — ask Host to pick ${_formatGuestLabel(myGuestKey)}.</span>`;
                        } else {
                            badgeEl.innerText = "";
                        }
                    }
                    if (msg.readyMap) {
                        localGuestReady = Boolean(msg.readyMap[myGuestKey]);
                        _syncReadyButton("btn-pvp-guest-ready", localGuestReady, !connected);
                        _renderReadyRoster(
                            "pvp-guest-ready-roster",
                            msg.hostFaction || "red",
                            msg.requiredGuests || ["p2"],
                            msg.assignedByGuest || { p2: "blue" },
                            msg.readyMap,
                            msg.connectedByGuest || {}
                        );
                    }
                }
                break;
            case "match_start":
                if (role === "guest") {
                    if (msg.buildId !== PVP_BUILD_ID) {
                        onGuestDisconnected("Host game build mismatch! Refresh and reconnect.");
                        break;
                    }
                    launchPvpMatch(msg);
                }
                break;
            case "turn":
                PvpLockstep.receiveRemoteTurn(msg);
                if (role === "host" && fromGuestKey) {
                    sendPacket(msg, fromGuestKey);
                }
                break;
            case "turn_req": {
                const replyFn = (role === "host" && fromGuestKey && guestLinks[fromGuestKey])
                    ? (pkt) => _sendToGuest(guestLinks[fromGuestKey], pkt)
                    : null;
                PvpLockstep.handleTurnRequest(msg.turn, msg.missing, replyFn);
                break;
            }
            case "pause":
                if (isGameStarted && gameDifficulty === "pvp") {
                    window.isPaused = !!msg.paused;
                    const pm = document.getElementById("pause-menu");
                    if (pm) pm.style.display = window.isPaused ? "flex" : "none";
                    if (typeof showStatusLog === "function") {
                        showStatusLog(window.isPaused ? "Match paused by a player." : "Match resumed.");
                    }
                    if (role === "host" && fromGuestKey) {
                        sendPacket({ kind: "pause", paused: !!msg.paused }, fromGuestKey);
                    }
                }
                break;
            case "bye":
                if (role === "host" && fromGuestKey) {
                    onHostGuestDisconnected(fromGuestKey, _formatGuestLabel(fromGuestKey) + " left the match.");
                } else {
                    onGuestDisconnected("Host left the match.");
                }
                break;
        }
    }

    function readPvpCustomMapInputs() {
        const is2v2 = (_getMatchFormat() === "2v2");
        const wEl = document.getElementById("pvp-custom-w");
        const hEl = document.getElementById("pvp-custom-h");
        const kxEl = document.getElementById("pvp-custom-kx");
        const kzEl = document.getElementById("pvp-custom-kz");
        const oxEl = document.getElementById("pvp-custom-ox");
        const ozEl = document.getElementById("pvp-custom-oz");
        const raw = {
            width: wEl ? parseInt(wEl.value, 10) : 300,
            height: hEl ? parseInt(hEl.value, 10) : 300,
            redKeepX: kxEl ? parseInt(kxEl.value, 10) : -80,
            redKeepZ: kzEl ? parseInt(kzEl.value, 10) : -40,
            orangeKeepX: (is2v2 && oxEl) ? parseInt(oxEl.value, 10) : undefined,
            orangeKeepZ: (is2v2 && ozEl) ? parseInt(ozEl.value, 10) : undefined,
            hasSecondSlot: is2v2
        };
        return (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
    }

    function readHostLobbyConfig() {
        const matchFormat = _getMatchFormat();
        const is2v2 = (matchFormat === "2v2");
        const modeEl = document.getElementById("pvp-map-mode-select");
        const seedEl = document.getElementById("pvp-seed-input");
        const fallbackMode = (modeEl && modeEl.value) ? modeEl.value : ((typeof currentMapMode !== "undefined") ? currentMapMode : "standard");
        const fallbackCustom = readPvpCustomMapInputs();
        const rawSeed = seedEl ? (seedEl.value || "").trim() : "";
        const parsed = (typeof parseMapCode === "function")
            ? parseMapCode(rawSeed, fallbackMode, fallbackCustom)
            : { mode: fallbackMode, seed: rawSeed || GameRNG.generateRandomSeed(), isCustom: !!rawSeed, customSpec: fallbackMode === "custom" ? fallbackCustom : null };
        const customMap = parsed.mode === "custom"
            ? (typeof sanitizeCustomMapSpec === "function" ? sanitizeCustomMapSpec(Object.assign({}, parsed.customSpec || fallbackCustom, { hasSecondSlot: is2v2 })) : (parsed.customSpec || fallbackCustom))
            : null;
        const mapLabel = customMap
            ? `Custom (${customMap.width}×${customMap.height})`
            : ((typeof getMapModeConfig === "function") ? getMapModeConfig(parsed.mode).label : parsed.mode);

        // Build slot assignments
        let hostFaction = "red";
        const assignedByGuest = {};
        const requiredGuests = [];
        const humanFactions = [];
        const matchSlots = {};
        const teamByFaction = {};
        let validationError = null;

        if (!is2v2) {
            matchSlots.red    = { faction: "red",    team: 1, controller: "human", botDifficulty: null };
            matchSlots.orange = { faction: "orange", team: 1, controller: "empty", botDifficulty: null };
            matchSlots.blue   = { faction: "blue",   team: 2, controller: "human", botDifficulty: null };
            matchSlots.purple = { faction: "purple", team: 2, controller: "empty", botDifficulty: null };
            assignedByGuest.p2 = "blue";
            requiredGuests.push("p2");
            humanFactions.push("red", "blue");
            teamByFaction.red = 1; teamByFaction.orange = 1; teamByFaction.blue = 2; teamByFaction.purple = 2;
        } else {
            const slotIds = { red: "pvp-slot-red", orange: "pvp-slot-orange", blue: "pvp-slot-blue", purple: "pvp-slot-purple" };
            const facList = (typeof ALL_FACTIONS !== "undefined") ? ALL_FACTIONS : ["red", "orange", "blue", "purple"];
            let hostCount = 0;
            let t1Active = false;
            let t2Active = false;
            for (let i = 0; i < facList.length; i++) {
                const f = facList[i];
                const team = (typeof FACTION_META !== "undefined" && FACTION_META[f]) ? FACTION_META[f].team : (f === "red" || f === "orange" ? 1 : 2);
                teamByFaction[f] = team;
                const val = document.getElementById(slotIds[f])?.value || "empty";
                if (val === "host") {
                    hostCount++;
                    hostFaction = f;
                    humanFactions.push(f);
                    matchSlots[f] = { faction: f, team: team, controller: "human", botDifficulty: null };
                    if (team === 1) t1Active = true; else t2Active = true;
                } else if (PVP_GUEST_KEYS.includes(val)) {
                    assignedByGuest[val] = f;
                    requiredGuests.push(val);
                    humanFactions.push(f);
                    matchSlots[f] = { faction: f, team: team, controller: "human", botDifficulty: null };
                    if (team === 1) t1Active = true; else t2Active = true;
                } else if (val === "empty") {
                    matchSlots[f] = { faction: f, team: team, controller: "empty", botDifficulty: null };
                } else {
                    matchSlots[f] = { faction: f, team: team, controller: "bot", botDifficulty: val };
                    if (team === 1) t1Active = true; else t2Active = true;
                }
            }
            if (hostCount !== 1) validationError = "Assign exactly one slot to Host (You).";
            else if (requiredGuests.length === 0) validationError = "Assign at least one Guest slot (Player 2–4) for Online PvP.";
            else if (!t1Active || !t2Active) validationError = "Each team needs at least one active player or bot.";
        }

        const roleLabelFor = (f) => {
            if (f === hostFaction) return "Host";
            for (const gk in assignedByGuest) {
                if (assignedByGuest[gk] === f) return gk.toUpperCase();
            }
            const s = matchSlots[f];
            if (!s || s.controller === "empty") return "Empty";
            return s.botDifficulty.charAt(0).toUpperCase() + s.botDifficulty.slice(1);
        };
        const formatDesc = is2v2
            ? `2v2 (T1: R=${roleLabelFor("red")}, O=${roleLabelFor("orange")} vs T2: B=${roleLabelFor("blue")}, P=${roleLabelFor("purple")})`
            : "1v1";

        let resObj, gearCount, resLabel;
        if (currentPresetKey !== "custom" && PVP_PRESETS[currentPresetKey]) {
            const p = PVP_PRESETS[currentPresetKey];
            resObj = Object.assign({}, p.resources);
            gearCount = p.startingGearCount;
            resLabel = p.label;
        } else {
            const clampInt = (id, fallback) => {
                const v = parseInt(document.getElementById(id)?.value, 10);
                return isNaN(v) ? fallback : Math.max(0, Math.min(999999, v));
            };
            resObj = {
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
            gearCount = Math.min(50, clampInt("pvp-res-gear", 5));
            resLabel = `Custom (${resObj.gold}g, ${resObj.food} food, ${resObj.wood}w, ${resObj.stone}s, ${resObj.iron}i, ${gearCount} gear)`;
        }

        return {
            matchFormat: matchFormat,
            matchSlots: matchSlots,
            hostFaction: hostFaction,
            assignedByGuest: assignedByGuest,
            requiredGuests: requiredGuests,
            humanFactions: humanFactions,
            teamByFaction: teamByFaction,
            validationError: validationError,
            presetKey: currentPresetKey,
            mapMode: parsed.mode,
            customMap: customMap,
            seed: parsed.isCustom ? parsed.seed : null,
            summary: `${formatDesc} | ${mapLabel} | ${resLabel}`,
            resources: resObj,
            startingGearCount: gearCount
        };
    }

    function updateHostLobbyState(statusOverride) {
        if (role !== "host") return;
        const cfg = readHostLobbyConfig();
        const { readyMap, connectedByGuest } = _buildReadyMap();
        _renderReadyRoster("pvp-host-ready-roster", cfg.hostFaction, cfg.requiredGuests, cfg.assignedByGuest, readyMap, connectedByGuest);
        _syncReadyButton("btn-pvp-host-ready", hostReady, false);

        const warnEl = document.getElementById("pvp-2v2-slot-warning");
        if (warnEl) {
            if (cfg.matchFormat === "2v2" && cfg.validationError) {
                warnEl.innerText = cfg.validationError;
                warnEl.style.display = "block";
            } else {
                warnEl.style.display = "none";
            }
        }
        const missingGuests = cfg.requiredGuests.filter(k => !guestLinks[k]);
        const joinedCount = cfg.requiredGuests.length - missingGuests.length;
        const totalReq = cfg.requiredGuests.length;
        const unreadyList = [];
        if (!hostReady) unreadyList.push("Host");
        for (let i = 0; i < cfg.requiredGuests.length; i++) {
            const gk = cfg.requiredGuests[i];
            if (guestLinks[gk] && !guestLinks[gk].ready) unreadyList.push(_formatGuestLabel(gk));
        }

        const startBtn = document.getElementById("btn-pvp-start-match");
        if (startBtn) {
            if (countdownActive) {
                startBtn.disabled = false;
                startBtn.innerText = "Cancel Countdown";
            } else if (cfg.validationError) {
                startBtn.disabled = true;
                startBtn.innerText = "Fix Slot Assignments to Start";
            } else if (missingGuests.length > 0) {
                startBtn.disabled = true;
                const waitStr = missingGuests.map(_formatGuestLabel).join(", ");
                startBtn.innerText = `Start PvP Match (${joinedCount}/${totalReq} Joined — Waiting for ${waitStr}...)`;
            } else if (unreadyList.length > 0 && !overrideReady) {
                startBtn.disabled = true;
                startBtn.innerText = `Waiting for Ready: ${unreadyList.join(", ")}`;
            } else if (unreadyList.length > 0 && overrideReady) {
                startBtn.disabled = false;
                startBtn.innerHTML = getIconSVG("swords_crossed") + " Launch Match Now (Override)";
            } else {
                startBtn.disabled = false;
                startBtn.innerHTML = getIconSVG("swords_crossed") + (cfg.matchFormat === "2v2" ? " Start 2v2 PvP Match!" : " Start PvP Match!");
            }
        }
        if (statusOverride) {
            setLobbyStatus(statusOverride, "error");
        } else if (countdownActive) {
            setLobbyStatus("Match starting in countdown...", "ok");
        } else if (totalReq > 0 && missingGuests.length === 0) {
            if (unreadyList.length === 0) {
                setLobbyStatus("All players READY! Launch when set.", "ok");
            } else if (overrideReady) {
                setLobbyStatus("Override enabled — ready to launch regardless of READY state.", "info");
            } else {
                setLobbyStatus(`All ${totalReq} guest(s) connected. Waiting for READY: ${unreadyList.join(", ")}.`, "info");
            }
        } else if (joinedCount > 0) {
            const waitStr = missingGuests.map(_formatGuestLabel).join(", ");
            setLobbyStatus(`${joinedCount}/${totalReq} guest(s) connected. Waiting for ${waitStr}...`, "info");
        } else if (roomCode) {
            setLobbyStatus(`Room Created! Share code ${roomCode} with your friend(s).`, "info");
        }
    }

    function broadcastLobbyConfig() {
        if (role !== "host") return;
        updateHostLobbyState();
        if (!isAnyConnected()) return;
        const cfg = readHostLobbyConfig();
        const { readyMap, connectedByGuest } = _buildReadyMap();
        sendPacket({
            kind: "lobby_config",
            matchFormat: cfg.matchFormat,
            summary: cfg.summary,
            hostFaction: cfg.hostFaction,
            requiredGuests: cfg.requiredGuests,
            assignedByGuest: cfg.assignedByGuest,
            teamByFaction: cfg.teamByFaction,
            readyMap: readyMap,
            connectedByGuest: connectedByGuest
        });
    }

    // --- 1. ROOM CODE HOSTING & JOINING ---
    function setupBroadcastChannelForCode(code) {
        if (typeof BroadcastChannel === "undefined") return;
        try {
            bcChannel = new BroadcastChannel("kspvp-bc-" + code);
            bcChannel.onmessage = function(ev) {
                const data = ev.data;
                if (!data || data.sender === bcPeerId) return;
                if (data.target && data.target !== bcPeerId) return;
                if (data.handshake === "join_req" && role === "host") {
                    // Check if already registered
                    for (const k in guestLinks) {
                        if (guestLinks[k].bcSenderId === data.sender) return;
                    }
                    const gk = _allocateGuestKey();
                    if (!gk) return;
                    bcChannel.postMessage({ sender: bcPeerId, target: data.sender, handshake: "join_ack", guestKey: gk });
                    onHostGuestConnected(gk, "broadcast", { bcSenderId: data.sender });
                } else if (data.handshake === "join_ack" && role === "guest" && !connected) {
                    if (data.guestKey) myGuestKey = data.guestKey;
                    onGuestConnected("broadcast");
                } else if (data.payload) {
                    if (role === "host") {
                        let fromKey = null;
                        for (const k in guestLinks) {
                            if (guestLinks[k].transport === "broadcast" && guestLinks[k].bcSenderId === data.sender) {
                                fromKey = k;
                                break;
                            }
                        }
                        if (fromKey) handleIncomingPacket(data.payload, fromKey);
                    } else if (transportType === "broadcast") {
                        handleIncomingPacket(data.payload, null);
                    }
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
        updateHostLobbyState();

        if (typeof Peer === "undefined") {
            setLobbyStatus("Room " + roomCode + " ready locally (same-PC tabs). Online broker script unavailable — use Manual Direct Code below for 2-player online play.", "info");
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
            updateHostLobbyState();
        });

        peerInstance.on("connection", function(conn) {
            const gk = _allocateGuestKey();
            if (!gk) {
                try { conn.close(); } catch (_) {}
                return;
            }
            wireHostPeerConnection(gk, conn);
        });

        peerInstance.on("error", function(err) {
            if (err && err.type === "unavailable-id" && (retryCount || 0) < 4) {
                hostRoom((retryCount || 0) + 1);
                return;
            }
            if (!isAnyConnected()) {
                setLobbyStatus("Online signaling notice (" + (err && err.type ? err.type : "network") + "). Same-PC tabs still work, or expand Manual Direct Code below.", "error");
            }
        });
    }

    function wireHostPeerConnection(guestKey, conn) {
        let registered = false;
        conn.on("open", function() {
            if (registered) return;
            registered = true;
            onHostGuestConnected(guestKey, "peerjs", { conn: conn });
        });
        conn.on("data", function(data) {
            handleIncomingPacket(data, guestKey);
        });
        conn.on("close", function() {
            onHostGuestDisconnected(guestKey, _formatGuestLabel(guestKey) + " disconnected.");
        });
        conn.on("error", function(err) {
            console.warn("[PvP] Host guest connection error (" + guestKey + "):", err);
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
            setLobbyStatus("Searching local tabs for " + code + " (online broker script unavailable — use Manual Direct Code for 2-player online play).", "error");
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
            wireGuestPeerConnection(conn);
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

    function wireGuestPeerConnection(conn) {
        conn.on("open", function() {
            onGuestConnected("peerjs");
        });
        conn.on("data", function(data) {
            handleIncomingPacket(data, null);
        });
        conn.on("close", function() {
            onGuestDisconnected("Host disconnected.");
        });
        conn.on("error", function(err) {
            console.warn("[PvP] Peer connection error:", err);
            if (!connected) {
                setLobbyStatus("Direct P2P connection failed (firewall/NAT). Try another network.", "error");
            }
        });
    }

    // --- 2. MANUAL ZERO-SERVER WEBRTC INVITE/REPLY FALLBACK (2-PLAYER) ---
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
            if (role === "host") {
                onHostGuestConnected("p2", "manual-webrtc", { dc: dc });
            } else {
                myGuestKey = "p2";
                onGuestConnected("manual-webrtc");
            }
        };
        dc.onmessage = function(ev) {
            try {
                handleIncomingPacket(JSON.parse(ev.data), role === "host" ? "p2" : null);
            } catch (err) {
                console.warn("[PvP] Manual DataChannel parse error:", err);
            }
        };
        dc.onerror = function(err) {
            console.warn("[PvP] Manual DataChannel error:", err);
        };
        dc.onclose = function() {
            if (role === "host") onHostGuestDisconnected("p2", "Player 2 disconnected.");
            else onGuestDisconnected("Host disconnected.");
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

    // --- 3. LAUNCH DETERMINISTIC 1v1 / 2v2 PVP MATCH ---
    function resetWorldForPvpSeed(seed, myFaction, resPreset, gearCount, mapMode, customMap, matchFormat, matchSlots) {
        if (!scene && typeof init === "function") init();
        const is2v2 = (matchFormat === "2v2" && matchSlots);
        window.__mapPreviewIs2v2 = Boolean(is2v2);
        if (is2v2 && typeof configureMatch2v2 === "function") {
            configureMatch2v2(matchSlots);
        } else if (typeof configureMatch1v1 === "function") {
            configureMatch1v1("pvp");
        }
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
        soldierTrainingQueue = { red: [], orange: [], blue: [], purple: [] };
        siegeTrainingQueue = { red: [], orange: [], blue: [], purple: [] };
        controlGroups = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 0: [] };
        window.__botCastleSpawnTiles = {};
        const specBanner = document.getElementById("spectate-banner");
        if (specBanner) specBanner.style.display = "none";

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
        if (typeof resetBotStates === "function") resetBotStates();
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

    function launchPvpMatch(startPayload) {
        _clearCountdownTimers();
        countdownActive = false;
        const lobbyModal = document.getElementById("pvp-lobby-modal");
        if (lobbyModal) lobbyModal.style.display = "none";
        const startScreen = document.getElementById("start-screen");
        if (startScreen) startScreen.style.display = "none";
        const gameOverScreen = document.getElementById("game-over-screen");
        if (gameOverScreen) gameOverScreen.style.display = "none";

        const myFaction = (startPayload.assignedByGuest && startPayload.assignedByGuest[myGuestKey]) || "blue";
        const matchFormat = startPayload.matchFormat === "2v2" ? "2v2" : "1v1";
        const matchMode = (typeof normalizeMapMode === "function")
            ? normalizeMapMode(startPayload.mapMode || "standard")
            : (startPayload.mapMode || "standard");

        resetWorldForPvpSeed(
            startPayload.seed,
            myFaction,
            startPayload.resources,
            startPayload.startingGearCount,
            matchMode,
            startPayload.customMap || null,
            matchFormat,
            startPayload.matchSlots || null
        );

        if (typeof startPayload.terrainHash === "number" && computeTerrainChecksum() !== startPayload.terrainHash) {
            _hideCountdownOverlay();
            onGuestDisconnected("Host map checksum mismatch! Refresh and reconnect.");
            return;
        }

        const humans = startPayload.humanFactions || ["red", "blue"];
        const hostFac = startPayload.hostFaction || "red";
        window.__pvpRoleLabels = {};
        window.__pvpRoleLabels[hostFac] = "Host";
        if (startPayload.assignedByGuest) {
            for (const gk in startPayload.assignedByGuest) {
                const gFac = startPayload.assignedByGuest[gk];
                if (gFac) window.__pvpRoleLabels[gFac] = "Player " + gk.slice(1);
            }
        }
        PvpLockstep.startSession(humans, hostFac);
        isGameStarted = true;
        startMusic();
        updateUI();
        updateSelectionHUD();

        const fName = (typeof getFactionName === "function") ? getFactionName(myFaction).toUpperCase() : myFaction.toUpperCase();
        const tNum = (typeof getFactionTeam === "function") ? getFactionTeam(myFaction) : (myFaction === "blue" ? 2 : 1);
        if (typeof showStatusLog === "function") {
            showStatusLog(`PvP Match Started! You command the ${fName} Kingdom (Team ${tNum}).`);
        }

        _showCountdownOverlay("FIGHT!", `${fName} Kingdom (Team ${tNum})`, false);
        _playUiTone("countdown_go");
        countdownFadeTimer = setTimeout(_hideCountdownOverlay, 650);
    }

    function _executeHostMatchLaunch() {
        const cfg = readHostLobbyConfig();
        if (cfg.validationError) {
            setLobbyStatus(cfg.validationError, "error");
            return;
        }
        const missingGuests = cfg.requiredGuests.filter(k => !guestLinks[k]);
        if (missingGuests.length > 0) {
            setLobbyStatus("Waiting for " + missingGuests.map(_formatGuestLabel).join(", ") + " to join!", "error");
            return;
        }
        const seed = cfg.seed || GameRNG.generateRandomSeed();
        const matchMode = cfg.mapMode || "standard";
        const customMap = matchMode === "custom" ? cfg.customMap : null;

        const lobbyModal = document.getElementById("pvp-lobby-modal");
        if (lobbyModal) lobbyModal.style.display = "none";
        const startScreen = document.getElementById("start-screen");
        if (startScreen) startScreen.style.display = "none";
        const gameOverScreen = document.getElementById("game-over-screen");
        if (gameOverScreen) gameOverScreen.style.display = "none";

        resetWorldForPvpSeed(seed, cfg.hostFaction, cfg.resources, cfg.startingGearCount, matchMode, customMap, cfg.matchFormat, cfg.matchSlots);
        const payload = {
            kind: "match_start",
            buildId: PVP_BUILD_ID,
            matchFormat: cfg.matchFormat,
            matchSlots: cfg.matchSlots,
            humanFactions: cfg.humanFactions,
            hostFaction: cfg.hostFaction,
            assignedByGuest: cfg.assignedByGuest,
            mapMode: matchMode,
            customMap: customMap,
            terrainHash: computeTerrainChecksum(),
            seed: seed,
            resources: cfg.resources,
            startingGearCount: cfg.startingGearCount
        };
        sendPacket(payload);

        window.__pvpRoleLabels = {};
        window.__pvpRoleLabels[cfg.hostFaction] = "Host";
        if (cfg.assignedByGuest) {
            for (const gk in cfg.assignedByGuest) {
                const gFac = cfg.assignedByGuest[gk];
                if (gFac) window.__pvpRoleLabels[gFac] = "Player " + gk.slice(1);
            }
        }
        PvpLockstep.startSession(cfg.humanFactions, cfg.hostFaction);
        isGameStarted = true;
        startMusic();
        updateUI();
        updateSelectionHUD();

        const fName = (typeof getFactionName === "function") ? getFactionName(cfg.hostFaction).toUpperCase() : cfg.hostFaction.toUpperCase();
        const tNum = (typeof getFactionTeam === "function") ? getFactionTeam(cfg.hostFaction) : 1;
        if (typeof showStatusLog === "function") {
            showStatusLog(`PvP Match Started! You command the ${fName} Kingdom (Team ${tNum}).`);
        }

        _showCountdownOverlay("FIGHT!", `${fName} Kingdom (Team ${tNum})`, false);
        _playUiTone("countdown_go");
        countdownFadeTimer = setTimeout(_hideCountdownOverlay, 650);
    }

    function hostStartMatch() {
        if (role !== "host") return;
        if (countdownActive) {
            _cancelCountdown("Countdown cancelled by Host.", true);
            return;
        }
        const cfg = readHostLobbyConfig();
        if (cfg.validationError) {
            setLobbyStatus(cfg.validationError, "error");
            return;
        }
        const missingGuests = cfg.requiredGuests.filter(k => !guestLinks[k]);
        if (missingGuests.length > 0) {
            setLobbyStatus("Waiting for " + missingGuests.map(_formatGuestLabel).join(", ") + " to join!", "error");
            return;
        }
        const unreadyList = [];
        if (!hostReady) unreadyList.push("Host");
        for (let i = 0; i < cfg.requiredGuests.length; i++) {
            const gk = cfg.requiredGuests[i];
            if (guestLinks[gk] && !guestLinks[gk].ready) unreadyList.push(_formatGuestLabel(gk));
        }
        if (unreadyList.length > 0 && !overrideReady) {
            _playUiTone("ui_error");
            setLobbyStatus("Waiting for READY: " + unreadyList.join(", ") + " (or enable Override).", "error");
            return;
        }

        // Synchronized 3-2-1 countdown with ascending chimes
        _clearCountdownTimers();
        countdownActive = true;
        const seq = ++countdownSeq;
        const fName = (typeof getFactionName === "function") ? getFactionName(cfg.hostFaction) : cfg.hostFaction;
        const tNum = cfg.teamByFaction[cfg.hostFaction] || 1;
        updateHostLobbyState();
        _showCountdownOverlay(3, `Starting as ${fName} (Team ${tNum})`, true);
        _playUiTone("countdown_3");
        sendPacket({
            kind: "countdown_start",
            seq: seq,
            value: 3,
            assignedByGuest: cfg.assignedByGuest,
            hostFaction: cfg.hostFaction,
            teamByFaction: cfg.teamByFaction
        });

        countdownTimers.push(setTimeout(() => {
            if (!countdownActive || seq !== countdownSeq) return;
            _showCountdownOverlay(2, null, true);
            _playUiTone("countdown_2");
            sendPacket({ kind: "countdown_tick", seq: seq, value: 2 });
        }, 1000));

        countdownTimers.push(setTimeout(() => {
            if (!countdownActive || seq !== countdownSeq) return;
            _showCountdownOverlay(1, null, true);
            _playUiTone("countdown_1");
            sendPacket({ kind: "countdown_tick", seq: seq, value: 1 });
        }, 2000));

        countdownTimers.push(setTimeout(() => {
            if (!countdownActive || seq !== countdownSeq) return;
            _clearCountdownTimers();
            countdownActive = false;
            _executeHostMatchLaunch();
        }, 3000));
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

    function _renderPvpCustomPreview(spec) {
        if (typeof window.drawCustomMapPreview !== "function") return;
        const canvas = document.getElementById("pvp-custom-map-preview");
        const is2v2 = (_getMatchFormat() === "2v2");
        if (canvas) window.drawCustomMapPreview(canvas, spec || readPvpCustomMapInputs(), is2v2, _pvpCustomPlacementSlot);
    }

    function _writePvpCustomMapInputs(spec) {
        const wEl = document.getElementById("pvp-custom-w");
        const hEl = document.getElementById("pvp-custom-h");
        const kxEl = document.getElementById("pvp-custom-kx");
        const kzEl = document.getElementById("pvp-custom-kz");
        const oxEl = document.getElementById("pvp-custom-ox");
        const ozEl = document.getElementById("pvp-custom-oz");
        const blueLbl = document.getElementById("pvp-custom-blue-label");
        const purpleLbl = document.getElementById("pvp-custom-purple-label");
        if (wEl) wEl.value = spec.width;
        if (hEl) hEl.value = spec.height;
        if (kxEl) kxEl.value = spec.redKeepX;
        if (kzEl) kzEl.value = spec.redKeepZ;
        if (oxEl && spec.orangeKeepX !== undefined) oxEl.value = spec.orangeKeepX;
        if (ozEl && spec.orangeKeepZ !== undefined) ozEl.value = spec.orangeKeepZ;
        if (blueLbl) blueLbl.innerText = `Blue: (${spec.redKeepX === 0 ? 0 : -spec.redKeepX}, ${spec.redKeepZ === 0 ? 0 : -spec.redKeepZ})`;
        if (purpleLbl && spec.orangeKeepX !== undefined) purpleLbl.innerText = `Purple: (${spec.orangeKeepX === 0 ? 0 : -spec.orangeKeepX}, ${spec.orangeKeepZ === 0 ? 0 : -spec.orangeKeepZ})`;
        const pRed = document.getElementById("btn-pvp-place-red");
        const pOrg = document.getElementById("btn-pvp-place-orange");
        if (pRed) {
            pRed.style.borderColor = _pvpCustomPlacementSlot === "red" ? "#ffd54f" : "#8b5a2b";
            pRed.style.boxShadow = _pvpCustomPlacementSlot === "red" ? "0 0 0 1px #ffd54f" : "none";
        }
        if (pOrg) {
            pOrg.style.borderColor = _pvpCustomPlacementSlot === "orange" ? "#ffd54f" : "#8b5a2b";
            pOrg.style.boxShadow = _pvpCustomPlacementSlot === "orange" ? "0 0 0 1px #ffd54f" : "none";
        }
    }

    function _syncPvpFormatUI() {
        const is2v2 = (_getMatchFormat() === "2v2");
        const slotsBox = document.getElementById("pvp-2v2-slots-box");
        if (slotsBox) slotsBox.style.display = is2v2 ? "block" : "none";
        const row2v2 = document.getElementById("pvp-custom-2v2-row");
        if (row2v2) row2v2.style.display = is2v2 ? "flex" : "none";
        const pRed = document.getElementById("btn-pvp-place-red");
        const pOrg = document.getElementById("btn-pvp-place-orange");
        if (pRed) pRed.style.display = is2v2 ? "inline-block" : "none";
        if (pOrg) pOrg.style.display = is2v2 ? "inline-block" : "none";
        const centerBtn = document.getElementById("btn-pvp-custom-center-keeps");
        if (centerBtn) centerBtn.innerText = is2v2 ? "Auto 4 Corners" : "Auto 50/50 Ends";
        if (!is2v2) _pvpCustomPlacementSlot = "red";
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
            const curSpecRaw = (typeof window !== "undefined" && window.__currentCustomMapSpec)
                ? window.__currentCustomMapSpec
                : { width: 300, height: 300, redKeepX: -80, redKeepZ: -40 };
            const is2v2 = (_getMatchFormat() === "2v2");
            const curSpec = (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(Object.assign({}, curSpecRaw, { hasSecondSlot: is2v2 })) : curSpecRaw;
            _syncPvpFormatUI();
            if (modeEl) modeEl.value = curMode;
            if (customBox) customBox.style.display = curMode === "custom" ? "block" : "none";
            _writePvpCustomMapInputs(curSpec);
            if (seedEl && typeof formatMapCode === "function") seedEl.value = formatMapCode(curMode, curSeed, curSpec, is2v2);
            if (curMode === "custom") _renderPvpCustomPreview(curSpec);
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
                if (typeof window.copyTextToClipboardSafe === "function") {
                    window.copyTextToClipboardSafe(roomCode, btnCopyCode, "Copy Code");
                }
            });
        }

        const btnCopyLink = document.getElementById("btn-pvp-copy-link");
        if (btnCopyLink) {
            btnCopyLink.addEventListener("click", () => {
                if (!roomCode) return;
                const url = new URL(window.location.href);
                url.searchParams.set("join", roomCode);
                if (typeof window.copyTextToClipboardSafe === "function") {
                    window.copyTextToClipboardSafe(url.toString(), btnCopyLink, "Copy Invite Link");
                }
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
                _resetReadyOnRuleChange();
                broadcastLobbyConfig();
            });
        }

        const btnHostReady = document.getElementById("btn-pvp-host-ready");
        if (btnHostReady) {
            btnHostReady.addEventListener("click", () => {
                hostReady = !hostReady;
                if (hostReady) _playUiTone("ready_chime");
                if (!hostReady && countdownActive && !overrideReady) {
                    _cancelCountdown("Host unreadied — countdown cancelled.", true);
                }
                broadcastLobbyConfig();
            });
        }

        const overrideChk = document.getElementById("pvp-override-ready");
        if (overrideChk) {
            overrideChk.addEventListener("change", (e) => {
                overrideReady = Boolean(e.target.checked);
                updateHostLobbyState();
            });
        }

        const btnGuestReady = document.getElementById("btn-pvp-guest-ready");
        if (btnGuestReady) {
            btnGuestReady.addEventListener("click", () => {
                if (role !== "guest" || !connected) return;
                localGuestReady = !localGuestReady;
                if (localGuestReady) _playUiTone("ready_chime");
                _syncReadyButton("btn-pvp-guest-ready", localGuestReady, false);
                sendPacket({ kind: "set_ready", ready: localGuestReady });
            });
        }

        const btnCancelCountdown = document.getElementById("btn-pvp-countdown-cancel");
        if (btnCancelCountdown) {
            btnCancelCountdown.addEventListener("click", () => {
                if (role === "host" && countdownActive) {
                    _cancelCountdown("Countdown cancelled by Host.", true);
                }
            });
        }

        const pvpFormatSelect = document.getElementById("pvp-match-format-select");
        const pvpMapModeSelect = document.getElementById("pvp-map-mode-select");
        const pvpSeedInput = document.getElementById("pvp-seed-input");
        const pvpCustomBox = document.getElementById("pvp-custom-map-box");

        const syncPvpSeedFromCustom = () => {
            const is2v2 = (_getMatchFormat() === "2v2");
            const spec = readPvpCustomMapInputs();
            _writePvpCustomMapInputs(spec);
            if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                const parsed = parseMapCode(pvpSeedInput.value, "custom", spec);
                pvpSeedInput.value = formatMapCode("custom", parsed.seed, spec, is2v2);
            }
            _renderPvpCustomPreview(spec);
            _resetReadyOnRuleChange();
            broadcastLobbyConfig();
        };

        if (pvpFormatSelect) {
            pvpFormatSelect.addEventListener("change", () => {
                _syncPvpFormatUI();
                const is2v2 = (_getMatchFormat() === "2v2");
                const mode = pvpMapModeSelect ? pvpMapModeSelect.value : "standard";
                const spec = readPvpCustomMapInputs();
                _writePvpCustomMapInputs(spec);
                if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                    const parsed = parseMapCode(pvpSeedInput.value, mode, spec);
                    pvpSeedInput.value = formatMapCode(mode, parsed.seed, spec, is2v2);
                }
                if (mode === "custom") _renderPvpCustomPreview(spec);
                _resetReadyOnRuleChange();
                broadcastLobbyConfig();
            });
        }

        const pvpSlotIds = ["pvp-slot-red", "pvp-slot-orange", "pvp-slot-blue", "pvp-slot-purple"];
        pvpSlotIds.forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener("change", () => {
                const v = el.value;
                if (v === "host" || PVP_GUEST_KEYS.includes(v)) {
                    pvpSlotIds.forEach(otherId => {
                        if (otherId !== id) {
                            const oEl = document.getElementById(otherId);
                            if (oEl && oEl.value === v) oEl.value = "medium";
                        }
                    });
                }
                _resetReadyOnRuleChange();
                broadcastLobbyConfig();
            });
        });

        if (pvpMapModeSelect) {
            pvpMapModeSelect.addEventListener("change", (e) => {
                const mode = e.target.value;
                const is2v2 = (_getMatchFormat() === "2v2");
                if (pvpCustomBox) pvpCustomBox.style.display = mode === "custom" ? "block" : "none";
                const spec = readPvpCustomMapInputs();
                if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                    const parsed = parseMapCode(pvpSeedInput.value, mode, spec);
                    if (parsed.isCustom) pvpSeedInput.value = formatMapCode(mode, parsed.seed, spec, is2v2);
                }
                if (mode === "custom") _renderPvpCustomPreview(spec);
                _resetReadyOnRuleChange();
                broadcastLobbyConfig();
            });
        }
        ["pvp-custom-w", "pvp-custom-h", "pvp-custom-kx", "pvp-custom-kz", "pvp-custom-ox", "pvp-custom-oz"].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener("change", syncPvpSeedFromCustom);
        });
        document.getElementById("btn-pvp-place-red")?.addEventListener("click", () => {
            _pvpCustomPlacementSlot = "red";
            const spec = readPvpCustomMapInputs();
            _writePvpCustomMapInputs(spec);
            _renderPvpCustomPreview(spec);
        });
        document.getElementById("btn-pvp-place-orange")?.addEventListener("click", () => {
            _pvpCustomPlacementSlot = "orange";
            const spec = readPvpCustomMapInputs();
            _writePvpCustomMapInputs(spec);
            _renderPvpCustomPreview(spec);
        });
        const btnPvpCenterKeeps = document.getElementById("btn-pvp-custom-center-keeps");
        if (btnPvpCenterKeeps) {
            btnPvpCenterKeeps.addEventListener("click", () => {
                const wEl = document.getElementById("pvp-custom-w");
                const hEl = document.getElementById("pvp-custom-h");
                const W = wEl ? (parseInt(wEl.value, 10) || 300) : 300;
                const H = hEl ? (parseInt(hEl.value, 10) || 300) : 300;
                const is2v2 = (_getMatchFormat() === "2v2");
                let raw;
                if (is2v2) {
                    const maxAbsX = Math.max(0, (W / 2) - 24);
                    const maxAbsZ = Math.max(0, (H / 2) - 24);
                    const rx = -Math.min(maxAbsX, Math.round(W * 0.28));
                    const rz = -Math.min(maxAbsZ, Math.round(H * 0.22));
                    raw = { width: W, height: H, redKeepX: rx, redKeepZ: rz, orangeKeepX: rx, orangeKeepZ: -rz, hasSecondSlot: true };
                } else {
                    raw = { width: W, height: H };
                }
                const spec = (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
                _writePvpCustomMapInputs(spec);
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
                const is2v2 = (_getMatchFormat() === "2v2");
                const cur = readPvpCustomMapInputs();
                const raw = (is2v2 && _pvpCustomPlacementSlot === "orange")
                    ? { width: pr.W, height: pr.H, redKeepX: cur.redKeepX, redKeepZ: cur.redKeepZ, orangeKeepX: wx, orangeKeepZ: wz, hasSecondSlot: true }
                    : { width: pr.W, height: pr.H, redKeepX: wx, redKeepZ: wz, orangeKeepX: is2v2 ? cur.orangeKeepX : undefined, orangeKeepZ: is2v2 ? cur.orangeKeepZ : undefined, hasSecondSlot: is2v2 };
                const spec = (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
                _writePvpCustomMapInputs(spec);
                if (pvpSeedInput && typeof parseMapCode === "function" && typeof formatMapCode === "function") {
                    const parsed = parseMapCode(pvpSeedInput.value, "custom", spec);
                    pvpSeedInput.value = formatMapCode("custom", parsed.seed, spec, is2v2);
                }
                _renderPvpCustomPreview(spec);
                if (shouldBroadcast) broadcastLobbyConfig();
            };
            canvas.addEventListener("mousedown", (e) => {
                const pr = canvas._previewRect;
                const is2v2 = (_getMatchFormat() === "2v2");
                if (pr && is2v2 && pr.redPx && pr.orangePx) {
                    const rect = canvas.getBoundingClientRect();
                    const px = (e.clientX - rect.left) * (canvas.width / (rect.width || canvas.width));
                    const py = (e.clientY - rect.top) * (canvas.height / (rect.height || canvas.height));
                    const dRed = Math.hypot(px - pr.redPx.x, py - pr.redPx.y);
                    const dOrg = Math.hypot(px - pr.orangePx.x, py - pr.orangePx.y);
                    if (dRed <= 12 || dOrg <= 12) {
                        _pvpCustomPlacementSlot = dOrg < dRed ? "orange" : "red";
                    }
                }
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
                    if (parsed.is2v2 && pvpFormatSelect && pvpFormatSelect.value !== "2v2") {
                        pvpFormatSelect.value = "2v2";
                        _syncPvpFormatUI();
                    }
                    if (parsed.customSpec) {
                        _writePvpCustomMapInputs(parsed.customSpec);
                        _renderPvpCustomPreview(parsed.customSpec);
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
                const is2v2 = (_getMatchFormat() === "2v2");
                const parsed = typeof parseMapCode === "function" ? parseMapCode(raw, mode, spec) : { mode: mode, seed: raw || GameRNG.getSeed(), customSpec: spec };
                const code = typeof formatMapCode === "function" ? formatMapCode(parsed.mode, parsed.seed, parsed.customSpec || spec, is2v2) : parsed.seed;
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
                const is2v2 = (_getMatchFormat() === "2v2");
                if (pvpSeedInput) {
                    pvpSeedInput.value = typeof formatMapCode === "function" ? formatMapCode(mode, newSeed, spec, is2v2) : newSeed;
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
                if (el && el.value && typeof window.copyTextToClipboardSafe === "function") {
                    window.copyTextToClipboardSafe(el.value, btnCopyOffer, "Copy Invite");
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
                if (el && el.value && typeof window.copyTextToClipboardSafe === "function") {
                    window.copyTextToClipboardSafe(el.value, btnCopyAnswer, "Copy Reply");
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
        isConnected: isAnyConnected,
        getPingMs: getEffectivePingMs,
        getConnectedGuestKeys: getConnectedGuestKeys
    };
})();

window.PvpNetwork = PvpNetwork;
