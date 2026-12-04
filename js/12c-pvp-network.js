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
        resources: { gold: 100, food: 100, wood: 100, stone: 100, iron: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0 },
        startingGearCount: 5
    },
    rich: {
        label: "Rich Start (1,000 Res + 250 Bread, 5 Gear)",
        resources: { gold: 1000, food: 1000, wood: 1000, stone: 1000, iron: 1000, premium_food: 250, brew: 0, furniture: 0, gem: 0 },
        startingGearCount: 5
    },
    warchest: {
        label: "War Chest (10,000 Res + 500 Bread, 10 Gear)",
        resources: { gold: 10000, food: 10000, wood: 10000, stone: 10000, iron: 10000, premium_food: 500, brew: 0, furniture: 0, gem: 0 },
        startingGearCount: 10
    }
};

// ==========================================
// LOCKSTEP SYNCHRONIZATION ENGINE
// ==========================================
const PvpLockstep = (function() {
    const TURN_TICKS = 3;          // 3 ticks @ 60 Hz = 50ms per network turn
    const INPUT_DELAY_TURNS = 2;   // 2 turns = 100ms command pipeline

    let active = false;
    let localOutbox = [];
    let turnBuffer = Object.create(null); // turn -> { red: [...] | null, blue: [...] | null }
    let localHashes = Object.create(null);
    let remoteHashes = Object.create(null);
    let lastCompletedTurn = -1;
    let lastCompletedHash = 0;
    let waitingSinceMs = 0;
    let desyncDetected = false;

    function ensureTurnSlot(turn) {
        if (!turnBuffer[turn]) {
            turnBuffer[turn] = { red: null, blue: null };
        }
        return turnBuffer[turn];
    }

    function startSession() {
        active = true;
        localOutbox = [];
        turnBuffer = Object.create(null);
        localHashes = Object.create(null);
        remoteHashes = Object.create(null);
        lastCompletedTurn = -1;
        lastCompletedHash = 0;
        waitingSinceMs = 0;
        desyncDetected = false;

        // Pre-seed pipeline turns 0 .. INPUT_DELAY_TURNS - 1 with empty turns on both peers
        for (let t = 0; t < INPUT_DELAY_TURNS; t++) {
            turnBuffer[t] = { red: [], blue: [] };
        }
        updateHudBadge();
    }

    function stopSession() {
        active = false;
        localOutbox = [];
        turnBuffer = Object.create(null);
        localHashes = Object.create(null);
        remoteHashes = Object.create(null);
        waitingSinceMs = 0;
        desyncDetected = false;
        updateHudBadge();
    }

    function isActive() {
        return active && gameDifficulty === "pvp";
    }

    function queueLocalCommand(cmd) {
        if (!active) return;
        localOutbox.push(cmd);
    }

    function receiveRemoteTurn(packet) {
        if (!active || !packet || typeof packet.turn !== "number") return;
        const remoteFac = localFaction === "red" ? "blue" : "red";
        const slot = ensureTurnSlot(packet.turn);
        if (!slot[remoteFac]) {
            slot[remoteFac] = Array.isArray(packet.cmds) ? packet.cmds : [];
        }
        if (typeof packet.hashTurn === "number" && packet.hashTurn >= 0 && typeof packet.hash === "number") {
            remoteHashes[packet.hashTurn] = packet.hash >>> 0;
            verifyTurnHash(packet.hashTurn);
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
            const qz = Math.round((e.z || 0) * 10) | 0;
            const qhp = Math.round(e.health || 0) | 0;
            h = Math.imul(h ^ (e.id + qx * 31 + qz * 97 + qhp * 131), 2654435761) >>> 0;
        }
        const rRed = getFactionResources("red");
        const rBlue = getFactionResources("blue");
        h = Math.imul(h ^ (aliveCount + ((rRed.gold | 0) * 17) + ((rBlue.gold | 0) * 29) + ((rRed.food | 0) * 43) + ((rBlue.food | 0) * 59)), 2654435761) >>> 0;
        return h >>> 0;
    }

    function canStepTick(currentSimTick) {
        if (!active) return true;
        if (currentSimTick % TURN_TICKS !== 0) return true;
        const turn = Math.floor(currentSimTick / TURN_TICKS);
        const slot = ensureTurnSlot(turn);

        // Ensure our scheduled packet for (turn + INPUT_DELAY_TURNS) has been emitted before waiting
        // Actually: we emit (turn + INPUT_DELAY_TURNS) as soon as we enter turn `turn` when ready,
        // AND if we are blocked waiting on `turn`, we already emitted `turn` back at `turn - INPUT_DELAY_TURNS`!
        const ready = Array.isArray(slot.red) && Array.isArray(slot.blue);
        if (!ready) {
            if (waitingSinceMs === 0) waitingSinceMs = performance.now();
            if (performance.now() - waitingSinceMs > 200) {
                updateHudBadge(true);
            }
            return false;
        }
        if (waitingSinceMs !== 0) {
            waitingSinceMs = 0;
            updateHudBadge(false);
        }
        return true;
    }

    function getMaxCatchupTicks() {
        if (!active) return MAX_SIM_TICKS_PER_FRAME;
        const curTurn = Math.floor(simTick / TURN_TICKS);
        const remoteFac = localFaction === "red" ? "blue" : "red";
        // If remote peer already sent turns well ahead of us, step slightly faster to catch up smoothly
        if (turnBuffer[curTurn + INPUT_DELAY_TURNS + 1] && Array.isArray(turnBuffer[curTurn + INPUT_DELAY_TURNS + 1][remoteFac])) {
            return 9;
        }
        return MAX_SIM_TICKS_PER_FRAME;
    }

    function onBeforeSimTick(currentSimTick) {
        if (!active || currentSimTick % TURN_TICKS !== 0) return;
        const turn = Math.floor(currentSimTick / TURN_TICKS);
        const targetTurn = turn + INPUT_DELAY_TURNS;
        const targetSlot = ensureTurnSlot(targetTurn);

        if (!targetSlot[localFaction]) {
            const outgoingCmds = localOutbox.length > 0 ? localOutbox.splice(0, localOutbox.length) : [];
            const sentHashTurn = lastCompletedTurn;
            const sentHash = lastCompletedHash;
            lastCompletedTurn = -1;
            targetSlot[localFaction] = outgoingCmds;
            if (window.PvpNetwork) {
                window.PvpNetwork.sendPacket({
                    kind: "turn",
                    turn: targetTurn,
                    cmds: outgoingCmds,
                    hashTurn: sentHashTurn,
                    hash: sentHash
                });
            }
        }

        const slot = ensureTurnSlot(turn);
        // Always execute RED commands first, then BLUE commands on both peers
        const redCmds = slot.red || [];
        const blueCmds = slot.blue || [];
        for (let i = 0; i < redCmds.length; i++) {
            const c = Object.assign({}, redCmds[i], { faction: "red" });
            window.PvpCommands.execute(c);
        }
        for (let i = 0; i < blueCmds.length; i++) {
            const c = Object.assign({}, blueCmds[i], { faction: "blue" });
            window.PvpCommands.execute(c);
        }

        // Cleanup old turn slots
        if (turn >= 4) {
            delete turnBuffer[turn - 4];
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

    // Background tab keepalive so alt-tabbing doesn't freeze opponent's simulation
    setInterval(function() {
        if (!active || !document.hidden || !isGameStarted || gameDifficulty !== "pvp" || window.isPaused || isGameOver) return;
        for (let i = 0; i < 3; i++) {
            if (!canStepTick(simTick)) break;
            stepSimulation(SIM_FIXED_DT);
        }
    }, 50);

    return {
        startSession: startSession,
        stopSession: stopSession,
        isActive: isActive,
        queueLocalCommand: queueLocalCommand,
        receiveRemoteTurn: receiveRemoteTurn,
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

    function sendPacket(obj) {
        if (!connected || !obj) return;
        try {
            if (transportType === "peerjs" && peerConn && peerConn.open) {
                peerConn.send(obj);
            } else if (transportType === "manual-webrtc" && manualDc && manualDc.readyState === "open") {
                manualDc.send(JSON.stringify(obj));
            } else if (transportType === "broadcast" && bcChannel) {
                bcChannel.postMessage({ sender: bcPeerId, payload: obj });
            }
        } catch (err) {
            console.warn("[PvP] sendPacket error:", err);
        }
    }

    function onTransportConnected(viaType) {
        if (connected) return;
        connected = true;
        transportType = viaType;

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
                startBtn.innerText = "⚔️ Start PvP Match!";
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
            case "ping":
                sendPacket({ kind: "pong", ts: msg.ts });
                break;
            case "pong":
                if (typeof msg.ts === "number") {
                    pingMs = Math.max(1, Math.round(performance.now() - msg.ts));
                    const pingSpan = document.getElementById("pvp-lobby-ping");
                    if (pingSpan) pingSpan.innerText = "Ping: " + pingMs + " ms";
                    PvpLockstep.updateHudBadge(false);
                }
                break;
            case "lobby_config":
                if (role === "guest" && msg.summary) {
                    const guestSummary = document.getElementById("pvp-guest-rules-summary");
                    if (guestSummary) guestSummary.innerText = "Host Rules: " + msg.summary;
                }
                break;
            case "match_start":
                if (role === "guest") {
                    launchPvpMatch(msg, "blue");
                }
                break;
            case "turn":
                PvpLockstep.receiveRemoteTurn(msg);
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

    function readHostLobbyConfig() {
        if (currentPresetKey !== "custom" && PVP_PRESETS[currentPresetKey]) {
            const p = PVP_PRESETS[currentPresetKey];
            return {
                presetKey: currentPresetKey,
                summary: p.label,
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
            gem: 0
        };
        const gear = Math.min(50, clampInt("pvp-res-gear", 5));
        return {
            presetKey: "custom",
            summary: `Custom (${res.gold}g, ${res.food} food, ${res.wood}w, ${res.stone}s, ${res.iron}i, ${gear} gear)`,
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
        conn.on("error", function() {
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
            } catch (_) {}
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
    function resetWorldForPvpSeed(seed, myFaction, resPreset, gearCount) {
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
            if (p.mesh) { scene.remove(p.mesh); disposeHierarchy(p.mesh); }
        });
        particleEffects.forEach(p => {
            if (p.mesh) { scene.remove(p.mesh); disposeHierarchy(p.mesh); }
            if (p.parts && Array.isArray(p.parts)) {
                p.parts.forEach(part => {
                    if (part && part.mesh) { scene.remove(part.mesh); disposeHierarchy(part.mesh); }
                });
            }
        });

        entities.length = 0;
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
    }

    function launchPvpMatch(startPayload, myFaction) {
        const lobbyModal = document.getElementById("pvp-lobby-modal");
        if (lobbyModal) lobbyModal.style.display = "none";
        const startScreen = document.getElementById("start-screen");
        if (startScreen) startScreen.style.display = "none";
        const gameOverScreen = document.getElementById("game-over-screen");
        if (gameOverScreen) gameOverScreen.style.display = "none";

        resetWorldForPvpSeed(
            startPayload.seed,
            myFaction,
            startPayload.resources,
            startPayload.startingGearCount
        );

        PvpLockstep.startSession();
        isGameStarted = true;
        startMusic();
        updateUI();
        updateSelectionHUD();

        const teamLabel = myFaction === "blue" ? "BLUE Kingdom (Northeast)" : "RED Kingdom (Southwest)";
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
        const seed = GameRNG.generateRandomSeed();
        const payload = {
            kind: "match_start",
            seed: seed,
            resources: cfg.resources,
            startingGearCount: cfg.startingGearCount
        };
        sendPacket(payload);
        launchPvpMatch(payload, "red");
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

    function bindLobbyEvents() {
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

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", bindLobbyEvents);
    } else {
        setTimeout(bindLobbyEvents, 0);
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
