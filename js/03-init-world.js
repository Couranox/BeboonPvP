// --- INITIALIZATION ---
function copyTextToClipboardSafe(text, btnEl, restoredLabel) {
    const flash = () => {
        if (!btnEl) return;
        const orig = restoredLabel || btnEl.dataset.origLabel || btnEl.innerText;
        btnEl.dataset.origLabel = orig;
        btnEl.innerText = "Copied!";
        setTimeout(() => { btnEl.innerText = orig; }, 1400);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        navigator.clipboard.writeText(text).then(flash).catch(() => {
            try {
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                document.execCommand("copy");
                document.body.removeChild(ta);
                flash();
            } catch (_) {}
        });
    } else {
        try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            flash();
        } catch (_) {}
    }
}
window.copyTextToClipboardSafe = copyTextToClipboardSafe;

function getCurrentCustomSpec() {
    const raw = (typeof window !== "undefined" && window.__currentCustomMapSpec)
        ? window.__currentCustomMapSpec
        : { width: 300, height: 300, redKeepX: -80, redKeepZ: -40 };
    return (typeof sanitizeCustomMapSpec === "function") ? sanitizeCustomMapSpec(raw) : raw;
}

function drawCustomMapPreview(canvasEl, specOverride) {
    const canvas = canvasEl || document.getElementById("custom-map-preview");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const spec = specOverride
        ? (typeof sanitizeCustomMapSpec === "function" ? sanitizeCustomMapSpec(specOverride) : specOverride)
        : getCurrentCustomSpec();
    const W = spec.width;
    const H = spec.height;
    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#2c241b";
    ctx.fillRect(0, 0, cw, ch);

    const pad = 8;
    const scale = Math.min((cw - pad * 2) / W, (ch - pad * 2) / H);
    const rw = W * scale;
    const rh = H * scale;
    const ox = (cw - rw) / 2;
    const oy = (ch - rh) / 2;

    // Terrain area
    ctx.fillStyle = "#4c8a4f";
    ctx.fillRect(ox, oy, rw, rh);
    ctx.strokeStyle = "#d7ccc8";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, rw, rh);

    // Safe keep margin guide (24u inside)
    const mPx = 24 * scale;
    if (rw > mPx * 2 && rh > mPx * 2) {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(ox + mPx, oy + mPx, rw - mPx * 2, rh - mPx * 2);
        ctx.restore();
    }

    // Center crosshairs
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.beginPath();
    ctx.moveTo(ox + rw / 2, oy);
    ctx.lineTo(ox + rw / 2, oy + rh);
    ctx.moveTo(ox, oy + rh / 2);
    ctx.lineTo(ox + rw, oy + rh / 2);
    ctx.stroke();

    const toX = (wx) => ox + (wx + W / 2) * scale;
    const toY = (wz) => oy + (wz + H / 2) * scale;
    const castleHalf = 22 * scale;

    // Red Keep + castle box
    const rx = toX(spec.redKeepX);
    const ry = toY(spec.redKeepZ);
    ctx.fillStyle = "rgba(214, 69, 69, 0.28)";
    ctx.fillRect(rx - castleHalf, ry - castleHalf, castleHalf * 2, castleHalf * 2);
    ctx.fillStyle = "#ff4444";
    ctx.beginPath();
    ctx.arc(rx, ry, Math.max(3, 4 * scale + 1.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Blue Keep (mirrored) + castle box
    const bx = toX(-spec.redKeepX);
    const by = toY(-spec.redKeepZ);
    ctx.fillStyle = "rgba(59, 111, 182, 0.28)";
    ctx.fillRect(bx - castleHalf, by - castleHalf, castleHalf * 2, castleHalf * 2);
    ctx.fillStyle = "#4477ff";
    ctx.beginPath();
    ctx.arc(bx, by, Math.max(3, 4 * scale + 1.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.stroke();

    canvas._previewRect = { ox, oy, rw, rh, W, H, scale };
}
window.drawCustomMapPreview = drawCustomMapPreview;

function syncMapCodeUI() {
    const mode = (typeof currentMapMode !== "undefined") ? currentMapMode : "standard";
    const seed = (typeof GameRNG !== "undefined" && GameRNG.getSeed) ? GameRNG.getSeed() : "133742";
    const spec = getCurrentCustomSpec();
    const code = (typeof formatMapCode === "function")
        ? formatMapCode(mode, seed, spec)
        : ((mode === "lane" ? "LANE-" : (mode === "custom" ? `CUSTOM-${spec.width}x${spec.height}-${spec.redKeepX}_${spec.redKeepZ}-` : "STD-")) + seed);

    const styleBtn = (id, active) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.style.borderColor = active ? "#ffd54f" : "#8b5a2b";
        el.style.boxShadow = active ? "0 0 0 2px #ffd54f, 0 2px 6px rgba(0,0,0,0.4)" : "none";
        el.style.opacity = active ? "1" : "0.78";
    };
    styleBtn("btn-map-standard", mode === "standard");
    styleBtn("btn-map-lane", mode === "lane");
    styleBtn("btn-map-custom", mode === "custom");

    const customPanel = document.getElementById("custom-map-controls");
    if (customPanel) customPanel.style.display = mode === "custom" ? "flex" : "none";
    const cwEl = document.getElementById("custom-map-w");
    const chEl = document.getElementById("custom-map-h");
    const kxEl = document.getElementById("custom-keep-x");
    const kzEl = document.getElementById("custom-keep-z");
    const blueLbl = document.getElementById("custom-blue-keep-label");
    if (cwEl) cwEl.value = spec.width;
    if (chEl) chEl.value = spec.height;
    if (kxEl) kxEl.value = spec.redKeepX;
    if (kzEl) kzEl.value = spec.redKeepZ;
    const blueX = spec.redKeepX === 0 ? 0 : -spec.redKeepX;
    const blueZ = spec.redKeepZ === 0 ? 0 : -spec.redKeepZ;
    if (blueLbl) blueLbl.innerText = `Blue Keep: (${blueX}, ${blueZ})`;
    if (mode === "custom") drawCustomMapPreview();

    const mapInput = document.getElementById("map-code-input");
    if (mapInput) mapInput.value = code;
    const pauseCode = document.getElementById("pause-map-code");
    if (pauseCode) pauseCode.innerText = code;
    const pvpModal = document.getElementById("pvp-lobby-modal");
    const pvpHidden = (!pvpModal || pvpModal.style.display === "none");
    if (pvpHidden) {
        const pvpModeSelect = document.getElementById("pvp-map-mode-select");
        if (pvpModeSelect) pvpModeSelect.value = mode;
        const pvpCustomBox = document.getElementById("pvp-custom-map-box");
        if (pvpCustomBox) pvpCustomBox.style.display = mode === "custom" ? "block" : "none";
        const pvpW = document.getElementById("pvp-custom-w");
        const pvpH = document.getElementById("pvp-custom-h");
        const pvpKX = document.getElementById("pvp-custom-kx");
        const pvpKZ = document.getElementById("pvp-custom-kz");
        const pvpBlue = document.getElementById("pvp-custom-blue-label");
        if (pvpW) pvpW.value = spec.width;
        if (pvpH) pvpH.value = spec.height;
        if (pvpKX) pvpKX.value = spec.redKeepX;
        if (pvpKZ) pvpKZ.value = spec.redKeepZ;
        if (pvpBlue) pvpBlue.innerText = `Blue: (${blueX}, ${blueZ})`;
        const pvpSeedInput = document.getElementById("pvp-seed-input");
        if (pvpSeedInput) pvpSeedInput.value = code;
    }
}
window.syncMapCodeUI = syncMapCodeUI;

function rebuildWorldPreview() {
    if (!scene) return;
    if (window.__forestInstancedMesh) {
        if (window.__forestInstancedMesh.parent) window.__forestInstancedMesh.parent.remove(window.__forestInstancedMesh);
        window.__forestInstancedMesh = null;
    }
    for (let i = 0; i < entities.length; i++) {
        const ent = entities[i];
        if (ent && ent.mesh) {
            scene.remove(ent.mesh);
            disposeHierarchy(ent.mesh);
        }
    }
    entities.length = 0;
    if (typeof resetPerformanceCaches === "function") resetPerformanceCaches();
    nextEntityId = 1;
    if (typeof generateTerrainHeightMap === "function") generateTerrainHeightMap();
    if (typeof buildTerrain === "function") buildTerrain();
    if (typeof spawnResourceDeposits === "function") spawnResourceDeposits();
    growForest();
    if (typeof syncMinimapCanvasSize === "function") syncMinimapCanvasSize();
    window.minimapTerrainDirty = true;
    window.minimapBgDirty = true;
    buildingGridDirty = true;
    needsPathGridUpdate = true;
    needsRegionGridUpdate = true;
    const cfg = (typeof getMapModeConfig === "function") ? getMapModeConfig() : { redKeep: { x: -80, z: -40 } };
    cameraLookAt.set(cfg.redKeep.x, getTerrainHeight(cfg.redKeep.x, cfg.redKeep.z), cfg.redKeep.z);
    if (typeof updateCameraPosition === "function") updateCameraPosition();
    syncMapCodeUI();
}
window.rebuildWorldPreview = rebuildWorldPreview;

function readCustomMapInputs() {
    const cwEl = document.getElementById("custom-map-w");
    const chEl = document.getElementById("custom-map-h");
    const kxEl = document.getElementById("custom-keep-x");
    const kzEl = document.getElementById("custom-keep-z");
    return sanitizeCustomMapSpec({
        width: cwEl ? parseInt(cwEl.value, 10) : 300,
        height: chEl ? parseInt(chEl.value, 10) : 300,
        redKeepX: kxEl ? parseInt(kxEl.value, 10) : -80,
        redKeepZ: kzEl ? parseInt(kzEl.value, 10) : -40
    });
}

function applyCustomInputsAndRebuild() {
    const spec = readCustomMapInputs();
    if (typeof setMapMode === "function") setMapMode("custom", spec);
    rebuildWorldPreview();
}

function applyStartScreenMapSelectionIfPending() {
    const mapInput = document.getElementById("map-code-input");
    if (!mapInput || typeof parseMapCode !== "function" || typeof setMapMode !== "function") return;
    const curSpec = getCurrentCustomSpec();
    const currentCode = formatMapCode(currentMapMode, GameRNG.getSeed(), curSpec);
    const entered = (mapInput.value || "").trim();
    if (currentMapMode === "custom") {
        const inputSpec = readCustomMapInputs();
        const specChanged = inputSpec.width !== curSpec.width || inputSpec.height !== curSpec.height ||
            inputSpec.redKeepX !== curSpec.redKeepX || inputSpec.redKeepZ !== curSpec.redKeepZ;
        if (specChanged && (!entered || entered.toUpperCase() === currentCode.toUpperCase())) {
            setMapMode("custom", inputSpec);
            rebuildWorldPreview();
            return;
        }
    }
    if (!entered || entered.toUpperCase() === currentCode.toUpperCase()) return;
    const parsed = parseMapCode(entered, currentMapMode, curSpec);
    setMapMode(parsed.mode, parsed.customSpec);
    GameRNG.setSeed(parsed.seed, true);
    rebuildWorldPreview();
}
window.applyStartScreenMapSelectionIfPending = applyStartScreenMapSelectionIfPending;

document.getElementById("btn-map-standard")?.addEventListener("click", () => {
    if (typeof setMapMode === "function") setMapMode("standard");
    rebuildWorldPreview();
});
document.getElementById("btn-map-lane")?.addEventListener("click", () => {
    if (typeof setMapMode === "function") setMapMode("lane");
    rebuildWorldPreview();
});
document.getElementById("btn-map-custom")?.addEventListener("click", () => {
    const spec = getCurrentCustomSpec();
    if (typeof setMapMode === "function") setMapMode("custom", spec);
    rebuildWorldPreview();
});
document.getElementById("btn-custom-apply")?.addEventListener("click", applyCustomInputsAndRebuild);
document.getElementById("btn-custom-center-keeps")?.addEventListener("click", () => {
    const cwEl = document.getElementById("custom-map-w");
    const chEl = document.getElementById("custom-map-h");
    const spec = sanitizeCustomMapSpec({
        width: cwEl ? parseInt(cwEl.value, 10) : 300,
        height: chEl ? parseInt(chEl.value, 10) : 300
    });
    if (typeof setMapMode === "function") setMapMode("custom", spec);
    rebuildWorldPreview();
});
["custom-map-w", "custom-map-h", "custom-keep-x", "custom-keep-z"].forEach(id => {
    document.getElementById(id)?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            applyCustomInputsAndRebuild();
        }
    });
    document.getElementById(id)?.addEventListener("change", () => {
        if (currentMapMode === "custom") applyCustomInputsAndRebuild();
    });
});
(function bindCustomMapPreviewPointer() {
    const canvas = document.getElementById("custom-map-preview");
    if (!canvas) return;
    let dragging = false;
    const pickAtEvent = (e, rebuildNow) => {
        const pr = canvas._previewRect;
        if (!pr || pr.scale <= 0) return;
        const rect = canvas.getBoundingClientRect();
        const px = (e.clientX - rect.left) * (canvas.width / (rect.width || canvas.width));
        const py = (e.clientY - rect.top) * (canvas.height / (rect.height || canvas.height));
        const wx = Math.round((px - pr.ox) / pr.scale - pr.W / 2);
        const wz = Math.round((py - pr.oy) / pr.scale - pr.H / 2);
        const spec = sanitizeCustomMapSpec({ width: pr.W, height: pr.H, redKeepX: wx, redKeepZ: wz });
        window.__currentCustomMapSpec = spec;
        const kxEl = document.getElementById("custom-keep-x");
        const kzEl = document.getElementById("custom-keep-z");
        const blueLbl = document.getElementById("custom-blue-keep-label");
        if (kxEl) kxEl.value = spec.redKeepX;
        if (kzEl) kzEl.value = spec.redKeepZ;
        if (blueLbl) blueLbl.innerText = `Blue Keep: (${spec.redKeepX === 0 ? 0 : -spec.redKeepX}, ${spec.redKeepZ === 0 ? 0 : -spec.redKeepZ})`;
        drawCustomMapPreview();
        if (rebuildNow) {
            setMapMode("custom", spec);
            rebuildWorldPreview();
        }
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
document.getElementById("btn-map-code-apply")?.addEventListener("click", () => {
    const mapInput = document.getElementById("map-code-input");
    const raw = mapInput ? mapInput.value : "";
    const parsed = parseMapCode(raw, currentMapMode, getCurrentCustomSpec());
    setMapMode(parsed.mode, parsed.customSpec);
    GameRNG.setSeed(parsed.seed, parsed.isCustom);
    rebuildWorldPreview();
});
document.getElementById("map-code-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        const parsed = parseMapCode(e.target.value, currentMapMode, getCurrentCustomSpec());
        setMapMode(parsed.mode, parsed.customSpec);
        GameRNG.setSeed(parsed.seed, parsed.isCustom);
        rebuildWorldPreview();
    }
});
document.getElementById("btn-map-code-copy")?.addEventListener("click", (e) => {
    const code = formatMapCode(currentMapMode, GameRNG.getSeed(), getCurrentCustomSpec());
    copyTextToClipboardSafe(code, e.currentTarget, "Copy Code");
});
document.getElementById("btn-map-code-random")?.addEventListener("click", () => {
    GameRNG.newRandomSeed();
    rebuildWorldPreview();
});
document.getElementById("btn-pause-copy-code")?.addEventListener("click", (e) => {
    const code = formatMapCode(currentMapMode, GameRNG.getSeed(), getCurrentCustomSpec());
    copyTextToClipboardSafe(code, e.currentTarget, "Copy");
});

document.getElementById("btn-test-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    applyStartScreenMapSelectionIfPending();
    gameDifficulty = "test";
    hardBotWaveCount = 0;
    setLocalFaction("red");
    resetFactionStates({ gold: 10000, food: 10000, wood: 10000, iron: 10000, stone: 10000, premium_food: 0, brew: 0, furniture: 0, gem: 0, fine_wares: 0 });
    document.getElementById("start-screen").style.display = "none";
    syncMapCodeUI();
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-easy-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    applyStartScreenMapSelectionIfPending();
    gameDifficulty = "easy";
    hardBotWaveCount = 1;
    setLocalFaction("red");
    resetFactionStates({ gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0, fine_wares: 0 });
    document.getElementById("start-screen").style.display = "none";
    syncMapCodeUI();
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-hard-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    applyStartScreenMapSelectionIfPending();
    gameDifficulty = "hard";
    hardBotWaveCount = 7;
    setLocalFaction("red");
    resetFactionStates({ gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0, fine_wares: 0 });
    document.getElementById("start-screen").style.display = "none";
    syncMapCodeUI();
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-medium-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    applyStartScreenMapSelectionIfPending();
    gameDifficulty = "medium";
    hardBotWaveCount = 3;
    setLocalFaction("red");
    resetFactionStates({ gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0, fine_wares: 0 });
    document.getElementById("start-screen").style.display = "none";
    syncMapCodeUI();
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-menu").addEventListener("click", () => {
    window.isPaused = true;
    document.getElementById("pause-menu").style.display = "flex";
    if (gameDifficulty === "pvp" && window.PvpNetwork && window.PvpNetwork.isConnected()) {
        window.PvpNetwork.sendPacket({ kind: "pause", paused: true });
    }
});
document.getElementById("btn-resume").addEventListener("click", () => {
    window.isPaused = false;
    document.getElementById("pause-menu").style.display = "none";
    if (gameDifficulty === "pvp" && window.PvpNetwork && window.PvpNetwork.isConnected()) {
        window.PvpNetwork.sendPacket({ kind: "pause", paused: false });
    }
});
document.getElementById("shadow-setting").addEventListener("change", (e) => {
    if (!renderer) return;
    const isEnabled = e.target.value === "on";
    if (renderer.shadowMap.enabled !== isEnabled) {
        renderer.shadowMap.enabled = isEnabled;
        scene.traverse((child) => {
            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(m => m.needsUpdate = true);
                } else {
                    child.material.needsUpdate = true;
                }
            }
        });
    }
});
document.getElementById("volume-slider").addEventListener("input", (e) => {
    let vol = parseFloat(e.target.value);
    window.musicVolume = vol;
    if (bgMusic) {
        bgMusic.volume = vol;
    }
});
const sfxVolumeSliderEl = document.getElementById("sfx-volume-slider");
if (sfxVolumeSliderEl) {
    sfxVolumeSliderEl.value = window.SFX ? window.SFX.getVolume() : 0.65;
    sfxVolumeSliderEl.addEventListener("input", (e) => {
        if (window.SFX) window.SFX.setVolume(parseFloat(e.target.value));
    });
    sfxVolumeSliderEl.addEventListener("change", () => {
        if (window.SFX) window.SFX.play("ui_click");
    });
}
const missSettingEl = document.getElementById("miss-setting");
if (missSettingEl) {
    missSettingEl.value = showMissIndicators ? "on" : "off";
    missSettingEl.addEventListener("change", (e) => {
        showMissIndicators = (e.target.value === "on");
        window.showMissIndicators = showMissIndicators;
        try { localStorage.setItem("setting_miss_indicators", e.target.value); } catch (_) {}
    });
}
const damageSettingEl = document.getElementById("damage-setting");
if (damageSettingEl) {
    damageSettingEl.value = showDamageIndicators ? "on" : "off";
    damageSettingEl.addEventListener("change", (e) => {
        showDamageIndicators = (e.target.value === "on");
        window.showDamageIndicators = showDamageIndicators;
        try { localStorage.setItem("setting_damage_indicators", e.target.value); } catch (_) {}
    });
}
document.getElementById("btn-restart-menu").addEventListener("click", () => {
    window.isPaused = false;
    document.getElementById("pause-menu").style.display = "none";
    restartGame();
});
document.getElementById("btn-how-to-play").addEventListener("click", () => {
    document.getElementById("pause-menu").style.display = "none";
    document.getElementById("how-to-play-menu").style.display = "flex";
});
document.getElementById("btn-close-how-to-play").addEventListener("click", () => {
    document.getElementById("how-to-play-menu").style.display = "none";
    document.getElementById("pause-menu").style.display = "flex";
});
document.getElementById("btn-buildings-list").addEventListener("click", () => {
    document.getElementById("pause-menu").style.display = "none";
    document.getElementById("buildings-list-menu").style.display = "flex";
});
document.getElementById("btn-close-buildings-list").addEventListener("click", () => {
    document.getElementById("buildings-list-menu").style.display = "none";
    document.getElementById("pause-menu").style.display = "flex";
});

document.getElementById("btn-pro-tips").addEventListener("click", () => {
    document.getElementById("pause-menu").style.display = "none";
    document.getElementById("pro-tips-menu").style.display = "flex";
});
document.getElementById("btn-close-pro-tips").addEventListener("click", () => {
    document.getElementById("pro-tips-menu").style.display = "none";
    document.getElementById("pause-menu").style.display = "flex";
});

function cacheBlueCastleSpawnTiles(cx, cz) {
    const tiles = [];
    for (let x = cx - 14; x <= cx + 14; x++) {
        for (let z = cz - 14; z <= cz + 14; z++) {
            const gx = x + MAP_HALF_W;
            const gz = z + MAP_HALF_H;
            if (gx < 0 || gx >= MAP_WIDTH || gz < 0 || gz >= MAP_HEIGHT) continue;
            const gridIdx = gz * MAP_WIDTH + gx;
            if (pathGrid && pathGrid[gridIdx] !== null) continue;
            
            let blocked = false;
            for (let i = 0; i < entities.length; i++) {
                const e = entities[i];
                if (e.faction === "blue" && e.baseSpeed === 0 && e.state !== "dead") {
                    const r = (e.radius || 1.0) + 0.8;
                    const dx = e.x - x;
                    const dz = e.z - z;
                    if (dx * dx + dz * dz < r * r) {
                        blocked = true;
                        break;
                    }
                }
            }
            if (!blocked) {
                tiles.push({ x, z });
            }
        }
    }
    if (tiles.length === 0) {
        tiles.push({ x: cx + 8, z: cz });
    }
    window.__blueCastleSpawnTiles = tiles;
}

function buildBotCastle(cx, cz) {
    createEntity("keep", "blue", cx, cz);
    const pendingCastleMeshes = [];
    const spawnCastleBlock = (type, bx, bz, wHeight, isOuter) => {
        const e = createEntity(type, "blue", bx, bz, false, null, { skipInitialMesh: true });
        e.height = wHeight;
        e.originalHeight = wHeight;
        e.exactHeight = wHeight;
        if (type === "wall_column") {
            e.blocks = [{hp:100}, {hp:100}, {hp:100}];
        } else {
            e.dimY = wHeight;
        }
        e.health = 100 * wHeight;
        e.maxHp = 100 * wHeight;
        e.maxHealth = 100 * wHeight;
        e.isOuterWall = isOuter;
        pendingCastleMeshes.push(e);
    };
    // 3-thick towering walls
    const layers = [16, 17, 18];
    for (let layer of layers) {
        const isOuter = (layer === 18);
        const wHeight = 3;
        // Left wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            spawnCastleBlock(Math.abs(z - cz) <= 1 ? "gatehouse" : "wall_column", cx - layer, z, wHeight, isOuter);
        }
        // Right wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            spawnCastleBlock(Math.abs(z - cz) <= 1 ? "gatehouse" : "wall_column", cx + layer, z, wHeight, isOuter);
        }
        // Top wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            spawnCastleBlock(Math.abs(x - cx) <= 1 ? "gatehouse" : "wall_column", x, cz - layer, wHeight, isOuter);
        }
        // Bottom wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            spawnCastleBlock(Math.abs(x - cx) <= 1 ? "gatehouse" : "wall_column", x, cz + layer, wHeight, isOuter);
        }
    }
    rebuildBuildingGrid();
    for (let i = 0; i < pendingCastleMeshes.length; i++) {
        finalizeEntityMesh(pendingCastleMeshes[i]);
    }
    // 6 Houses (Left top and bottom)
    createEntity("house", "blue", cx - 8, cz - 8);
    createEntity("house", "blue", cx - 8, cz - 4);
    createEntity("house", "blue", cx - 4, cz - 8);
    createEntity("house", "blue", cx - 8, cz + 8);
    createEntity("house", "blue", cx - 8, cz + 4);
    createEntity("house", "blue", cx - 4, cz + 8);
    // 1 Barracks (Right bottom)
    createEntity("barracks", "blue", cx + 8, cz + 8);
    // 1 Siege Shop (Right top)
    createEntity("siegeshop", "blue", cx + 8, cz - 8);
    // Force path grid update so spawned units on walls are properly elevated
    updatePathGrid();
    updateRegionGrid();
    needsPathGridUpdate = false;
    needsRegionGridUpdate = false;
    cacheBlueCastleSpawnTiles(cx, cz);
    // Blue King + 10 Crossbowmen on keep
    const king = createEntity("king", "blue", cx, cz);
    king.y = getFloorHeight({y:10000}, cx, cz).y + 12; // on top of keep
    king.mesh.position.set(king.x, king.y, king.z);
    for (let i = 0; i < 10; i++) {
        const u = createEntity("soldier", "blue", cx + GameRNG.sim.centered(4), cz + GameRNG.sim.centered(4));
        u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
        const config = { weapon: "Crossbow", armors: ["cloth", "leather", "chain", "plate"], hasHorse: false };
        applyEquipmentStats(u, config);
    }
    // Longbowmen on walls (scattered on outer walls)
    for (let i = 0; i < 15; i++) {
        const walls = entities.filter(e => e.type === "wall_column" && e.faction === "blue" && e.isOuterWall);
        if (walls.length > 0) {
            const w = GameRNG.sim.pick(walls);
            const u = createEntity("soldier", "blue", w.x, w.z);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            const config = { weapon: "Longbow", armors: ["cloth", "leather"], hasHorse: false };
            applyEquipmentStats(u, config);
        }
    }
}

function buildHardBotCastle(cx, cz) {
    createEntity("keep", "blue", cx, cz);
    const pendingCastleMeshes = [];
    const spawnHardWall = (type, bx, bz, h, mat, armorVal, isOuter) => {
        const e = createEntity(type, "blue", bx, bz, false, null, { skipInitialMesh: true });
        e.material = mat;
        e.armor = armorVal;
        e.height = h; e.originalHeight = h; e.exactHeight = h;
        if (type === "wall_column") {
            const blocks = new Array(h);
            for (let bi = 0; bi < h; bi++) blocks[bi] = { hp: 100 };
            e.blocks = blocks;
        } else {
            e.dimY = h;
        }
        e.health = 100 * h; e.maxHp = 100 * h; e.maxHealth = 100 * h;
        e.isOuterWall = isOuter;
        pendingCastleMeshes.push(e);
    };
    // 3-thick towering walls
    const layers = [16, 17, 18];
    const wHeight = 10;
    for (let layer of layers) {
        const isOuter = (layer === 18);
        // Left wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            spawnHardWall(Math.abs(z - cz) <= 1 ? "gatehouse" : "wall_column", cx - layer, z, wHeight, "stone", 9, isOuter);
        }
        // Right wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            spawnHardWall(Math.abs(z - cz) <= 1 ? "gatehouse" : "wall_column", cx + layer, z, wHeight, "stone", 9, isOuter);
        }
        // Top wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            spawnHardWall(Math.abs(x - cx) <= 1 ? "gatehouse" : "wall_column", x, cz - layer, wHeight, "stone", 9, isOuter);
        }
        // Bottom wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            spawnHardWall(Math.abs(x - cx) <= 1 ? "gatehouse" : "wall_column", x, cz + layer, wHeight, "stone", 9, isOuter);
        }
    }
    
    // 4 Corner Towers (9-wide, 13-high)
    const corners = [
        {x: cx - 18, z: cz - 18},
        {x: cx + 18, z: cz - 18},
        {x: cx - 18, z: cz + 18},
        {x: cx + 18, z: cz + 18}
    ];
    corners.forEach(c => {
        const t = createEntity("tower", "blue", c.x, c.z, false, null, { skipInitialMesh: true });
        t.material = "stone"; t.armor = 9; t.dimX = 9; t.dimZ = 9;
        t.dimY = 13; t.height = 13; t.radius = 4;
        t.footprint = [];
        for (let tx = c.x - 4; tx <= c.x + 4; tx++) {
            for (let tz = c.z - 4; tz <= c.z + 4; tz++) {
                const isCren = (tx === c.x - 4 || tx === c.x + 4 || tz === c.z - 4 || tz === c.z + 4);
                t.footprint.push({ x: tx, z: tz, isCren: isCren });
            }
        }
        t.maxHp = t.footprint.length * 13 * 100;
        t.maxHealth = t.maxHp; t.health = t.maxHp;
        t.childTiles = [];
        t.footprint.forEach(p => {
            const child = createEntity("tower_tile", "blue", p.x, p.z, false, null, { skipInitialMesh: true });
            child.parentId = t.id; child.material = "stone"; child.dimX = 1; child.dimY = 13; child.dimZ = 1; child.height = 13;
            child.maxHealth = t.maxHp; child.health = t.maxHp;
            pendingCastleMeshes.push(child);
            t.childTiles.push(child.id);
        });
        pendingCastleMeshes.push(t);
        // Rebuild grid for this corner tower so units spawn at the exact rooftop height while preserving creation & RNG order
        rebuildBuildingGrid();
        let spawnU = (type, wp, dx, dz, armorArr) => {
            let u = createEntity(type, "blue", c.x + dx, c.z + dz);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            if (wp) applyEquipmentStats(u, { weapon: wp, armors: armorArr || [], hasHorse: false });
        };
        spawnU("siege_catapult", null, -2, -2);
        spawnU("siege_ballista", null, 2, -2);
        spawnU("siege_mangonel", null, -2, 2);
        spawnU("siege_trebuchet", null, 2, 2);
        for(let i=0; i<5; i++) spawnU("soldier", "Shield", GameRNG.sim.centered(6), GameRNG.sim.centered(6), ["plate", "chain", "leather", "cloth"]);
        for(let i=0; i<10; i++) spawnU("soldier", "Crossbow", GameRNG.sim.centered(6), GameRNG.sim.centered(6), ["plate", "chain", "leather", "cloth"]);
    });

    // Central 20-high Tower for the King (3-wide)
    const kt = createEntity("tower", "blue", cx, cz, false, null, { skipInitialMesh: true });
    kt.material = "stone"; kt.armor = 9; kt.dimX = 3; kt.dimZ = 3;
    kt.dimY = 20; kt.height = 20; kt.radius = 1;
    kt.footprint = [];
    for (let tx = cx - 1; tx <= cx + 1; tx++) {
        for (let tz = cz - 1; tz <= cz + 1; tz++) {
            const isCren = (tx === cx - 1 || tx === cx + 1 || tz === cz - 1 || tz === cz + 1);
            kt.footprint.push({ x: tx, z: tz, isCren: isCren });
        }
    }
    kt.maxHp = kt.footprint.length * 20 * 100;
    kt.maxHealth = kt.maxHp; kt.health = kt.maxHp;
    kt.childTiles = [];
    kt.footprint.forEach(p => {
        const child = createEntity("tower_tile", "blue", p.x, p.z, false, null, { skipInitialMesh: true });
        child.parentId = kt.id; child.material = "stone"; child.dimX = 1; child.dimY = 20; child.dimZ = 1; child.height = 20;
        child.maxHealth = kt.maxHp; child.health = kt.maxHp;
        pendingCastleMeshes.push(child);
        kt.childTiles.push(child.id);
    });
    pendingCastleMeshes.push(kt);

    // 1-high wooden fence 10 units away (layer 28) with gates!
    const fenceLayer = 28;
    for (let x = cx - fenceLayer; x <= cx + fenceLayer; x++) {
        for (let z of [cz - fenceLayer, cz + fenceLayer]) {
            spawnHardWall(Math.abs(x - cx) <= 1 ? "gatehouse" : "wall_column", x, z, 1, "wood", 5, true);
        }
    }
    for (let z = cz - fenceLayer + 1; z <= cz + fenceLayer - 1; z++) {
        for (let x of [cx - fenceLayer, cx + fenceLayer]) {
            spawnHardWall(Math.abs(z - cz) <= 1 ? "gatehouse" : "wall_column", x, z, 1, "wood", 5, true);
        }
    }

    // Build all castle meshes in one pass after buildingGrid is populated
    rebuildBuildingGrid();
    for (let i = 0; i < pendingCastleMeshes.length; i++) {
        finalizeEntityMesh(pendingCastleMeshes[i]);
    }

    // 6 Houses (Left top and bottom)
    createEntity("house", "blue", cx - 8, cz - 8);
    createEntity("house", "blue", cx - 8, cz - 4);
    createEntity("house", "blue", cx - 4, cz - 8);
    createEntity("house", "blue", cx - 8, cz + 8);
    createEntity("house", "blue", cx - 8, cz + 4);
    createEntity("house", "blue", cx - 4, cz + 8);
    // 1 Barracks (Right bottom)
    createEntity("barracks", "blue", cx + 8, cz + 8);
    // 1 Siege Shop (Right top)
    createEntity("siegeshop", "blue", cx + 8, cz - 8);
    
    // Force path grid update so spawned units on walls are properly elevated
    updatePathGrid();
    updateRegionGrid();
    needsPathGridUpdate = false;
    needsRegionGridUpdate = false;
    cacheBlueCastleSpawnTiles(cx, cz);
    
    // Blue King on 20-high central tower, troops on the keep roof
    const king = createEntity("king", "blue", cx, cz);
    king.y = 10000; king.y = getFloorHeight(king, king.x, king.z).y;
    king.mesh.position.set(king.x, king.y, king.z);
    const redTarget = (typeof getMapModeConfig === "function") ? getMapModeConfig().redKeep : { x: -80, z: -40 };
    king.rotationY = Math.atan2(redTarget.x - king.x, redTarget.z - king.z);
    king.mesh.rotation.y = king.rotationY;
    king.speed = 0; // Lock the king in place so he doesn't wander off the tower
    
    const keepSpawns = [
        {x: 2.2, z: 2.2}, {x: -2.2, z: -2.2}, {x: 2.2, z: -2.2}, {x: -2.2, z: 2.2},
        {x: 2.2, z: 0.7}, {x: 2.2, z: -0.7},
        {x: -2.2, z: 0.7}, {x: -2.2, z: -0.7},
        {x: 0.7, z: 2.2}, {x: -0.7, z: 2.2},
        {x: 0.7, z: -2.2}, {x: -0.7, z: -2.2}
    ];
    
    for (let i = 0; i < 2; i++) {
        const pos = keepSpawns.shift();
        const rk = createEntity("soldier", "blue", cx + pos.x, cz + pos.z);
        rk.y = 10000; rk.y = getFloorHeight(rk, rk.x, rk.z).y;
        applyEquipmentStats(rk, { weapon: "RoyalKnight", armors: [], hasHorse: true });
    }
    
    for (let i = 0; i < 10; i++) {
        const pos = keepSpawns.shift();
        const u = createEntity("soldier", "blue", cx + pos.x, cz + pos.z);
        u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
        applyEquipmentStats(u, { weapon: "Crossbow", armors: ["cloth", "leather", "chain", "plate"], hasHorse: false });
    }
    
    // Longbowmen on walls
    for (let i = 0; i < 15; i++) {
        const walls = entities.filter(e => e.type === "wall_column" && e.faction === "blue" && e.isOuterWall);
        if (walls.length > 0) {
            const w = GameRNG.sim.pick(walls);
            const u = createEntity("soldier", "blue", w.x, w.z);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            applyEquipmentStats(u, { weapon: "Longbow", armors: ["cloth", "leather"], hasHorse: false });
        }
    }
}



function disposeHierarchy(node) {
    if (!node) return;
    const sharedSet = window.__sharedGpuResources;
    node.traverse((child) => {
        if (child.isMesh || child.isSprite || child.isLine || child.isPoints) {
            if (child.geometry && (!sharedSet || !sharedSet.has(child.geometry))) {
                child.geometry.dispose();
            }
            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(mat => {
                        if (!mat) return;
                        if (mat.map && (!sharedSet || !sharedSet.has(mat.map))) mat.map.dispose();
                        if (!sharedSet || !sharedSet.has(mat)) mat.dispose();
                    });
                } else {
                    const mat = child.material;
                    if (mat.map && (!sharedSet || !sharedSet.has(mat.map))) mat.map.dispose();
                    if (!sharedSet || !sharedSet.has(mat)) mat.dispose();
                }
            }
        }
    });
}

function init() {
    if (scene) return;
    const container = document.getElementById("game-container");
    // Create Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb2ebf2);
    scene.fog = new THREE.FogExp2(0xb2ebf2, 0.0015);
    // Create Camera
    camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 1000);
    updateCameraPosition();
    // Create Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    wallTargetIndicator = new THREE.Mesh(
        new THREE.TorusGeometry(0.8, 0.1, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    wallTargetIndicator.rotation.x = Math.PI / 2;
    wallTargetIndicator.visible = false;
    scene.add(wallTargetIndicator);
    attackGroundIndicator = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    attackGroundIndicator.rotation.x = -Math.PI / 2;
    attackGroundIndicator.visible = false;
    const crossHair1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 2.8), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
    const crossHair2 = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.2), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
    attackGroundIndicator.add(crossHair1);
    attackGroundIndicator.add(crossHair2);
    scene.add(attackGroundIndicator);
    
    helpGroundIndicator = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0x0088ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    helpGroundIndicator.rotation.x = -Math.PI / 2;
    helpGroundIndicator.visible = false;
    const hPlus1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.5), new THREE.MeshBasicMaterial({ color: 0x0088ff }));
    const hPlus2 = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.3), new THREE.MeshBasicMaterial({ color: 0x0088ff }));
    helpGroundIndicator.add(hPlus1);
    helpGroundIndicator.add(hPlus2);
    scene.add(helpGroundIndicator);
    
    helpHoverIndicator = new THREE.Group();
    const hCross1 = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 1.2), new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    const hCross2 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.15), new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    hCross1.rotation.z = Math.PI / 4;
    hCross2.rotation.z = Math.PI / 4;
    helpHoverIndicator.add(hCross1);
    helpHoverIndicator.add(hCross2);
    helpHoverIndicator.visible = false;
    scene.add(helpHoverIndicator);
    fightMoveIndicator = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    fightMoveIndicator.rotation.x = -Math.PI / 2;
    fightMoveIndicator.visible = false;
    const sword1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 2.5), new THREE.MeshBasicMaterial({ color: 0xffaa00 }));
    sword1.rotation.z = Math.PI / 4;
    const sword2 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 2.5), new THREE.MeshBasicMaterial({ color: 0xffaa00 }));
    sword2.rotation.z = -Math.PI / 4;
    fightMoveIndicator.add(sword1);
    fightMoveIndicator.add(sword2);
    scene.add(fightMoveIndicator);
    const moveMarkersGeo = new THREE.BufferGeometry();
    const moveMarkersMat = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.6 });
    moveMarkersLine = new THREE.LineSegments(moveMarkersGeo, moveMarkersMat);
    moveMarkersLine.renderOrder = 998;
    moveMarkersLine.frustumCulled = false;
    scene.add(moveMarkersLine);
    const rangeMarkersGeo = new THREE.BufferGeometry();
    const rangeMarkersMat = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.6 });
    rangeMarkersLine = new THREE.LineSegments(rangeMarkersGeo, rangeMarkersMat);
    rangeMarkersLine.renderOrder = 998;
    rangeMarkersLine.frustumCulled = false;
    scene.add(rangeMarkersLine);
    enemyTargetIndicator = new THREE.Group();
    const eCrossHair1 = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 1.2), new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    const eCrossHair2 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.15), new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    eCrossHair1.rotation.z = Math.PI / 4;
    eCrossHair2.rotation.z = Math.PI / 4;
    enemyTargetIndicator.add(eCrossHair1);
    enemyTargetIndicator.add(eCrossHair2);
    enemyTargetIndicator.visible = false;
    scene.add(enemyTargetIndicator);
    // Lighting
    ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
    scene.add(ambientLight);
    directionalLight = new THREE.DirectionalLight(0xfffaed, 0.85);
    directionalLight.position.set(50, 80, 40);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 250;
    const d = 120;
    directionalLight.shadow.camera.left = -d;
    directionalLight.shadow.camera.right = d;
    directionalLight.shadow.camera.top = d;
    directionalLight.shadow.camera.bottom = -d;
    directionalLight.shadow.bias = -0.0005;
    scene.add(directionalLight);
    scene.add(directionalLight.target);
    let _lastShadowHalfSpan = 120;
    window.updateShadowCameraFrustum = function() {
        if (!directionalLight || !directionalLight.shadow || typeof cameraLookAt === "undefined") return;
        const zf = (typeof zoomFactor !== "undefined") ? zoomFactor : 1.0;
        const halfSpan = Math.max(36, Math.min(120, Math.round(38 * zf)));
        const worldSpan = halfSpan * 2.0;
        const texel = worldSpan / 2048.0;
        const focusY = (typeof getTerrainHeight === "function") ? getTerrainHeight(cameraLookAt.x, cameraLookAt.z) : (cameraLookAt.y || 0);
        const snapX = Math.round(cameraLookAt.x / texel) * texel;
        const snapZ = Math.round(cameraLookAt.z / texel) * texel;
        directionalLight.target.position.set(snapX, focusY, snapZ);
        directionalLight.target.updateMatrixWorld();
        directionalLight.position.set(snapX + 50, focusY + 80, snapZ + 40);
        if (Math.abs(halfSpan - _lastShadowHalfSpan) >= 2) {
            _lastShadowHalfSpan = halfSpan;
            const sc = directionalLight.shadow.camera;
            sc.left = -halfSpan;
            sc.right = halfSpan;
            sc.top = halfSpan;
            sc.bottom = -halfSpan;
            sc.updateProjectionMatrix();
        }
    };
    // Build Terrain
    if (typeof syncMinimapCanvasSize === "function") syncMinimapCanvasSize();
    buildTerrain();
    // Spawn Plentiful Resource Deposits (4-5 of each)
    spawnResourceDeposits();
    // (Bases are now created when the user clicks a difficulty button)
    // Setup Procedural Trees (add to entities as harvestable objects)
    growForest();
    syncMapCodeUI();
    // Event Listeners
    window.addEventListener("resize", onWindowResize);

const minimapCanvas = document.getElementById("minimap");
if (minimapCanvas) {
    minimapCanvas.addEventListener("mousedown", (e) => {
        const rect = minimapCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const rw = rect.width || minimapCanvas.width || 1;
        const rh = rect.height || minimapCanvas.height || 1;
        
        const worldX = (x / rw) * MAP_WIDTH - MAP_HALF_W;
        const worldZ = (y / rh) * MAP_HEIGHT - MAP_HALF_H;
        
        cameraLookAt.x = worldX;
        cameraLookAt.z = worldZ;
        cameraLookAt.y = typeof getTerrainHeight === "function" ? getTerrainHeight(worldX, worldZ) : 0;
    });
    let isMinimapDragging = false;
    minimapCanvas.addEventListener("mousedown", (e) => {
        isMinimapDragging = true;
    });
    window.addEventListener("mouseup", (e) => {
        isMinimapDragging = false;
    });
    window.addEventListener("mousemove", (e) => {
        if (isMinimapDragging) {
            const rect = minimapCanvas.getBoundingClientRect();
            const rw = rect.width || minimapCanvas.width || 1;
            const rh = rect.height || minimapCanvas.height || 1;
            let x = e.clientX - rect.left;
            let y = e.clientY - rect.top;
            x = Math.max(0, Math.min(x, rw));
            y = Math.max(0, Math.min(y, rh));
            
            const worldX = (x / rw) * MAP_WIDTH - MAP_HALF_W;
            const worldZ = (y / rh) * MAP_HEIGHT - MAP_HALF_H;
            
            cameraLookAt.x = worldX;
            cameraLookAt.z = worldZ;
            cameraLookAt.y = typeof getTerrainHeight === "function" ? getTerrainHeight(worldX, worldZ) : 0;
        }
    });

}

    container.addEventListener("mousedown", onMouseDown);
    container.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    container.addEventListener("wheel", onMouseWheel);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    container.addEventListener("contextmenu", (e) => e.preventDefault());
    // Setup Sliders
    const tSlider = document.getElementById("wall-thickness");
    if(tSlider) tSlider.addEventListener("input", (e) => document.getElementById("lbl-wall-thickness").innerText = e.target.value);
    const hSlider = document.getElementById("wall-height");
    if(hSlider) hSlider.addEventListener("input", (e) => document.getElementById("lbl-wall-height").innerText = e.target.value);
    const sSlider = document.getElementById("wall-slope");
    if(sSlider) sSlider.addEventListener("input", (e) => document.getElementById("lbl-wall-slope").innerText = e.target.value);

    // Setup Slider Adjustment Buttons
    const adjustSlider = (sliderId, labelId, deltaMultiplier) => {
        const slider = document.getElementById(sliderId);
        if (slider) {
            const step = parseInt(slider.step, 10) || 1;
            let newVal = parseInt(slider.value, 10) + (deltaMultiplier * step);
            const min = parseInt(slider.min, 10);
            const max = parseInt(slider.max, 10);
            if (newVal < min) newVal = min;
            if (newVal > max) newVal = max;
            slider.value = newVal;
            document.getElementById(labelId).innerText = newVal;
            if (typeof lastGhostUpdateKey !== 'undefined') lastGhostUpdateKey = "";
        }
    };
    document.getElementById("btn-thick-minus")?.addEventListener("click", () => adjustSlider("wall-thickness", "lbl-wall-thickness", -1));
    document.getElementById("btn-thick-plus")?.addEventListener("click", () => adjustSlider("wall-thickness", "lbl-wall-thickness", 1));
    document.getElementById("btn-height-minus")?.addEventListener("click", () => adjustSlider("wall-height", "lbl-wall-height", -1));
    document.getElementById("btn-height-plus")?.addEventListener("click", () => adjustSlider("wall-height", "lbl-wall-height", 1));
    document.getElementById("btn-slope-minus")?.addEventListener("click", () => adjustSlider("wall-slope", "lbl-wall-slope", -1));
    document.getElementById("btn-slope-plus")?.addEventListener("click", () => adjustSlider("wall-slope", "lbl-wall-slope", 1));
    // Setup UI Tab Buttons
    document.getElementById("tab-civilian").addEventListener("click", () => showBuildTab("civilian"));
    document.getElementById("tab-military").addEventListener("click", () => showBuildTab("military"));
    document.getElementById("tab-walls").addEventListener("click", () => showBuildTab("walls"));
    const tabLuxuries = document.getElementById("tab-luxuries");
    if (tabLuxuries) tabLuxuries.addEventListener("click", () => showBuildTab("luxuries"));
    const tabRepair = document.getElementById("tab-repair");
    if (tabRepair) {
        tabRepair.addEventListener("click", () => showBuildTab("repair"));
    }
    const tabCancel = document.getElementById("tab-cancel");
    if (tabCancel) {
        tabCancel.addEventListener("click", () => showBuildTab("cancel"));
        tabCancel.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            clearAllBlueprintsAndRepairs();
        });
    }
    const tabDemolish = document.getElementById("tab-demolish");
    if (tabDemolish) {
        tabDemolish.addEventListener("click", () => showBuildTab("demolish"));
    }
    const btnUndo = document.getElementById("btn-undo");
    if (btnUndo) {
        btnUndo.addEventListener("click", () => undoLastBlueprint());
    }
    // Setup Wall Tools
    const wallTools = ["freehand", "line", "box", "circle", "ramp", "delete"];
    wallTools.forEach(t => {
        document.getElementById(`btn-tool-${t}`).addEventListener("click", () => {
            wallDrawMode = t;
            placementMode = null;
            if (placementGhost) placementGhost.visible = false;
            // Highlight active tool
            wallTools.forEach(tt => document.getElementById(`btn-tool-${tt}`).classList.remove("active-prod"));
            document.getElementById("btn-build-gatehouse").classList.remove("active-prod");
            document.getElementById("btn-build-tower").classList.remove("active-prod");
            document.getElementById(`btn-tool-${t}`).classList.add("active-prod");
        });
    });
    document.getElementById("btn-build-gatehouse").addEventListener("click", () => {
        wallDrawMode = "gatehouse";
        placementMode = null;
        if (placementGhost) placementGhost.visible = false;
        wallTools.forEach(tt => document.getElementById(`btn-tool-${tt}`).classList.remove("active-prod"));
        document.getElementById("btn-build-tower").classList.remove("active-prod");
        document.getElementById("btn-build-gatehouse").classList.add("active-prod");
    });
    document.getElementById("btn-build-tower").addEventListener("click", () => {
        wallDrawMode = "tower";
        placementMode = null;
        if (placementGhost) placementGhost.visible = false;
        wallTools.forEach(tt => document.getElementById(`btn-tool-${tt}`).classList.remove("active-prod"));
        document.getElementById("btn-build-gatehouse").classList.remove("active-prod");
        document.getElementById("btn-build-tower").classList.add("active-prod");
    });
    // Setup GUI Button Handlers
    const civilianKeys = ["house", "farm", "stables", "woodcutter", "mine", "market", "loadhouse"];
    civilianKeys.forEach(k => {
        document.getElementById(`btn-build-${k}`).addEventListener("click", () => startPlacement(k));
    });
    const luxuryKeys = ["bakery", "brewery", "carpenter", "jeweler", "whitesmith"];
    luxuryKeys.forEach(k => {
        document.getElementById(`btn-build-${k}`).addEventListener("click", () => startPlacement(k));
    });
    const militaryKeys = ["barracks", "mercenary_post", "siegeshop", "poleturner", "gruntshop", "blacksmith", "knightarms", "fletcher", "tailor", "armorer"];
    militaryKeys.forEach(k => {
        document.getElementById(`btn-build-${k}`).addEventListener("click", () => startPlacement(k));
    });
    const weaponsToTrain = ["Spear", "Pike", "Halberd", "Poleaxe", "Axe", "Sword", "Mace", "ShortBow", "Longbow", "Crossbow"];
    weaponsToTrain.forEach(w => {
        const actualWeapon = w === "ShortBow" ? "Short Bow" : w;
        document.getElementById(`btn-train-${w}`).addEventListener("click", (e) => trainUnitFromSelectedBarracks(actualWeapon, e));
    });
    document.getElementById("btn-train-RoyalKnight").addEventListener("click", (e) => trainMercenary("RoyalKnight", e));
    document.getElementById("btn-train-Grunt").addEventListener("click", (e) => trainMercenary("Grunt", e));
    document.getElementById("btn-train-Thug").addEventListener("click", (e) => trainMercenary("Thug", e));
    document.getElementById("btn-train-Brute").addEventListener("click", (e) => trainMercenary("Brute", e));
    document.getElementById("btn-train-Slinger").addEventListener("click", (e) => trainMercenary("Slinger", e));
    document.getElementById("btn-train-Spy").addEventListener("click", (e) => trainMercenary("Spy", e));
    document.getElementById("btn-train-Assassin").addEventListener("click", (e) => trainMercenary("Assassin", e));
    document.getElementById("btn-train-Doppelsoldner").addEventListener("click", (e) => trainMercenary("Doppelsoldner", e));
    const siegeToTrain = ["Shield", "Ballista", "Catapult", "Mangonel", "Trebuchet", "Ram", "SiegeTower"];
    siegeToTrain.forEach(w => {
        document.getElementById(`btn-train-${w}`).addEventListener("click", (e) => trainSiegeUnitFromSelectedShop(w, e));
    });
    document.getElementById("btn-restart").addEventListener("click", restartGame);
    const btnCancelQueue = document.getElementById("btn-cancel-military-queue");
    if (btnCancelQueue) btnCancelQueue.addEventListener("click", () => window.cancelMilitaryQueue(localFaction));
    const btnCancelSiegeQueue = document.getElementById("btn-cancel-siege-queue");
    if (btnCancelSiegeQueue) btnCancelSiegeQueue.addEventListener("click", () => window.cancelSiegeQueue(localFaction));
    const btnAttackGround = document.getElementById("btn-attack-ground");
    if (btnAttackGround) btnAttackGround.addEventListener("click", () => {
        attackGroundMode = !attackGroundMode;
        if (attackGroundMode) {
            document.body.style.cursor = "crosshair";
        } else {
            document.body.style.cursor = "default";
            if (attackGroundIndicator) attackGroundIndicator.visible = false;
        }
    });
    // Setup Toggle Buttons for Workshops
    document.getElementById("btn-product-1").addEventListener("click", () => toggleWorkshopProduct(0));
    document.getElementById("btn-product-2").addEventListener("click", () => toggleWorkshopProduct(1));
    // Set initial UI
    updateUI();
    // Start Game Loop
    needsPathGridUpdate = true;
    needsRegionGridUpdate = true;
    requestAnimationFrame(gameLoop);
}
// --- TERRAIN BUILDER ---
function buildTerrain() {
    if (terrainMesh) {
        scene.remove(terrainMesh);
        disposeHierarchy(terrainMesh);
        terrainMesh = null;
    }
    const cfg = getMapModeConfig();
    const geometry = new THREE.PlaneGeometry(MAP_WIDTH, MAP_HEIGHT, cfg.terrainSegX, cfg.terrainSegZ);
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = -pos.getY(i);
        const y = getTerrainHeight(x, z);
        pos.setZ(i, y);
    }
    geometry.computeVertexNormals();
    geometry.rotateX(-Math.PI / 2);
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = "#f0f0f0";
    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            if ((i + j) % 2 === 0) {
                ctx.fillRect(i * 64, j * 64, 64, 64);
            }
        }
    }
    GameRNG.resetStream("vfx");
    ctx.fillStyle = "#e0e0e0";
    for (let i = 0; i < 400; i++) {
        const rx = GameRNG.vfx.next() * 512;
        const ry = GameRNG.vfx.next() * 512;
        ctx.fillRect(rx, ry, 2 + GameRNG.vfx.next()*2, 2 + GameRNG.vfx.next()*2);
    }
    // Assign vertex colors based on steepness (normal.y)
    const colors = [];
    const colorGrass = new THREE.Color(0x4caf50); // Lush green
    const colorDeadGrass = new THREE.Color(0xd2b48c); // Tan / dead grass
    const colorDirt = new THREE.Color(0x8d6e63);  // Dirt brown
    const colorStone = new THREE.Color(0x78909c); // Slate grey
    const norms = geometry.attributes.normal;
    for (let i = 0; i < norms.count; i++) {
        const ny = norms.getY(i);
        let finalColor = new THREE.Color();
        if (ny >= 0.996) { // ~5 degrees or flatter
            finalColor.copy(colorGrass);
        } else if (ny >= 0.95) { // ~5 to ~18 degrees
            const t = (ny - 0.95) / (0.996 - 0.95);
            finalColor.copy(colorDeadGrass).lerp(colorGrass, Math.pow(t, 4.0)); // curve it so it favors tan heavily to show building placement limits
        } else if (ny >= 0.8) { // ~18 to ~36 degrees
            const t = (ny - 0.8) / (0.95 - 0.8);
            finalColor.copy(colorDirt).lerp(colorDeadGrass, t);
        } else { // > 36 degrees
            const t = Math.max(0, (ny - 0.5) / (0.8 - 0.5));
            finalColor.copy(colorStone).lerp(colorDirt, t);
        }
        colors.push(finalColor.r, finalColor.g, finalColor.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(cfg.textureRepeatX, cfg.textureRepeatZ);
    const material = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.9,
        metalness: 0.15,
        flatShading: true,
        vertexColors: true
    });
    terrainMesh = new THREE.Mesh(geometry, material);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);
}
// --- VISUAL RESOURCE DEPOSITS SPARK ---
function spawnResourceDeposits() {
    GameRNG.resetStream("deposits");
    for (let i = 0; i < resourceDeposits.length; i++) {
        if (resourceDeposits[i] && resourceDeposits[i].mesh) {
            scene.remove(resourceDeposits[i].mesh);
            disposeHierarchy(resourceDeposits[i].mesh);
        }
    }
    resourceDeposits.length = 0;
    // Generate circular deposits on the field
    const configs = [
        { type: "fertile", color: 0x388e3c, radius: 11, count: 6 }, // lush forest-green
        { type: "iron",    color: 0x7e57c2, radius: 4,  count: 6 }, // metallic purple-grey
        { type: "stone",   color: 0x78909c, radius: 4,  count: 6 }, // slate grey
        { type: "gold",    color: 0xffb300, radius: 3.5, count: 6 }  // glittering gold
    ];
    const mapCfg = getMapModeConfig();
    configs.forEach(cfg => {
        let attempts = 0;
        for (let i = 0; i < cfg.count; i += 2) {
            attempts++;
            // Distribute widely across map boundaries
            let x = (GameRNG.deposits.next() - 0.5) * mapCfg.depositSpanX;
            let z = (GameRNG.deposits.next() - 0.5) * mapCfg.depositSpanZ;
            // Do not spawn immediately adjacent to Red Keep or Blue Keep
            if (attempts < 300 && (
                Math.hypot(x - mapCfg.redKeep.x, z - mapCfg.redKeep.z) < 30.0 ||
                Math.hypot(x - mapCfg.blueKeep.x, z - mapCfg.blueKeep.z) < 30.0
            )) {
                i -= 2;
                continue;
            }
            const points = [
                { x: x, z: z },
                { x: -x, z: -z }
            ];
            points.forEach(pt => {
                // Create flat draped circle mesh
                const mesh = createDepositMesh(pt.x, pt.z, cfg.radius, cfg.color);
                scene.add(mesh);
                resourceDeposits.push({
                    type: cfg.type,
                    x: pt.x,
                    z: pt.z,
                    radius: cfg.radius,
                    mesh: mesh
                });
            });
        }
    });
    // Spawn starting deposits for Red Keep and Blue Keep
    const keeps = [ mapCfg.redKeep, mapCfg.blueKeep ];
    keeps.forEach(keep => {
        const startDeps = [
            { type: "gold", color: 0xffb300 },
            { type: "iron", color: 0x7e57c2 },
            { type: "stone", color: 0x78909c },
            { type: "fertile", color: 0x388e3c }
        ];
        // Distribute evenly around the keep at distance 20-25
        startDeps.forEach((dep, idx) => {
            const angle = (idx * Math.PI * 2) / 4;
            const dist = 20 + GameRNG.deposits.next() * 5;
            const dx = keep.x + Math.cos(angle) * dist;
            const dz = keep.z + Math.sin(angle) * dist;
            const r = 2.0; // small enough for exactly 1 building
            const mesh = createDepositMesh(dx, dz, r, dep.color);
            scene.add(mesh);
            resourceDeposits.push({
                type: dep.type,
                x: dx,
                z: dz,
                radius: r,
                mesh: mesh
            });
        });
    });
    window.minimapTerrainDirty = true;
    window.minimapBgDirty = true;
}
function createDepositMesh(x, z, radius, color) {
    const geo = new THREE.CircleGeometry(radius, 16);
    geo.rotateX(-Math.PI / 2);
    // Drape vertices over terrain height
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + x;
        const vz = pos.getZ(i) + z;
        const vy = getTerrainHeight(vx, vz) + 0.03; // slightly above terrain
        pos.setY(i, vy - getTerrainHeight(x, z));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, getTerrainHeight(x, z), z);
    return mesh;
}
// Check if building matches deposit type at 75% coverage
function isBuildingOnResource(bx, bz, bRadius, resourceType) {
    // Math approximation: 75% coverage if distance to center is within (DepositRadius - 0.5 * BuildingRadius)
    for (let i = 0; i < resourceDeposits.length; i++) {
        const dep = resourceDeposits[i];
        if (dep.type === resourceType) {
            const dist = Math.hypot(dep.x - bx, dep.z - bz);
            if (dist <= (dep.radius - bRadius * 0.5)) {
                return dep; // Valid overlap! Return deposit reference
            }
        }
    }
    return null;
}
// --- PROCEDURAL TREES (WOOD RESOURCE) ---
function growForest() {
    GameRNG.resetStream("forest");
    const mapCfg = getMapModeConfig();
    const forbiddenRadius = 15;
    const halfX = mapCfg.forestHalfX;
    const halfZ = mapCfg.forestHalfZ;
    const treeCoords = [];
    // Scattered trees (mirrored, so we generate half)
    for (let i = 0; i < 40; i++) {
        let x = (GameRNG.forest.next() - 0.5) * halfX * 2;
        let z = (GameRNG.forest.next() - 0.5) * halfZ * 2;
        treeCoords.push({ x: x, z: z });
        treeCoords.push({ x: -x, z: -z });
    }
    // Forest clusters (mirrored, so we generate half)
    const forestCount = 5;
    for (let f = 0; f < forestCount; f++) {
        let fx = (GameRNG.forest.next() - 0.5) * halfX * 2;
        let fz = (GameRNG.forest.next() - 0.5) * halfZ * 2;
        for (let t = 0; t < 25; t++) {
            const angle = GameRNG.forest.next() * Math.PI * 2;
            const r = GameRNG.forest.next() * GameRNG.forest.next() * 18;
            let tx = Math.max(-halfX, Math.min(halfX, fx + Math.cos(angle) * r));
            let tz = Math.max(-halfZ, Math.min(halfZ, fz + Math.sin(angle) * r));
            treeCoords.push({ x: tx, z: tz });
            treeCoords.push({ x: -tx, z: -tz });
        }
    }
    if (window.__forestInstancedMesh) {
        if (window.__forestInstancedMesh.parent) window.__forestInstancedMesh.parent.remove(window.__forestInstancedMesh);
        window.__forestInstancedMesh = null;
    }
    const validTreeCoords = [];
    for (let i = 0; i < treeCoords.length; i++) {
        const coord = treeCoords[i];
        const distToRed = Math.hypot(coord.x - mapCfg.redKeep.x, coord.z - mapCfg.redKeep.z);
        const distToBlue = Math.hypot(coord.x - mapCfg.blueKeep.x, coord.z - mapCfg.blueKeep.z);
        if (distToRed < forbiddenRadius || distToBlue < forbiddenRadius) continue;
        validTreeCoords.push(coord);
    }

    if (validTreeCoords.length > 0) {
        const sharedTrunkGeo = getSharedGeo('CylinderGeometry', 0.18, 0.25, 1.8, 5);
        const sharedCone1Geo = getSharedGeo('ConeGeometry', 0.8, 1.5, 5);
        const sharedCone2Geo = getSharedGeo('ConeGeometry', 0.6, 1.2, 5);
        const mergedTreeGeo = mergeStaticGeometries([
            { geometry: sharedTrunkGeo, position: [0, 0.9, 0], color: 0x5d4037 },
            { geometry: sharedCone1Geo, position: [0, 1.9, 0], color: 0x2e7d32 },
            { geometry: sharedCone2Geo, position: [0, 2.7, 0], color: 0x2e7d32 }
        ]);
        const treeInstMat = registerSharedGpuResource(new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.88,
            flatShading: true
        }));
        const forestInstMesh = new THREE.InstancedMesh(mergedTreeGeo, treeInstMat, validTreeCoords.length);
        forestInstMesh.castShadow = true;
        forestInstMesh.receiveShadow = true;
        forestInstMesh.frustumCulled = false;
        forestInstMesh.raycast = typeof _noopRaycast === "function" ? _noopRaycast : function() {};

        const hitGeo = getSharedGeo('CylinderGeometry', 0.65, 0.75, 3.8, 6);
        const hitMat = getSharedHiddenHitboxMaterial();
        const dummyMat = new THREE.Matrix4();
        for (let idx = 0; idx < validTreeCoords.length; idx++) {
            const x = validTreeCoords[idx].x;
            const z = validTreeCoords[idx].z;
            const y = getTerrainHeight(x, z);
            dummyMat.makeTranslation(x, y, z);
            forestInstMesh.setMatrixAt(idx, dummyMat);

            const treeGroup = new THREE.Group();
            const hitBox = new THREE.Mesh(hitGeo, hitMat);
            hitBox.position.y = 1.9;
            treeGroup.add(hitBox);
            treeGroup.position.set(x, y, z);
            scene.add(treeGroup);

            const id = nextEntityId++;
            const treeEntity = {
                id: id,
                type: "tree",
                faction: "neutral",
                baseSpeed: 0,
                x: x,
                z: z,
                y: y,
                radius: 0.5,
                height: 3.2,
                health: 400,
                maxHealth: 400,
                armor: 5,
                state: "idle",
                isSimHidden: false,
                mesh: treeGroup,
                _forestInstanceId: idx
            };
            setMeshUserDataRef(treeGroup, "entity", treeEntity);
            entities.push(treeEntity);
            entityById.set(treeEntity.id, treeEntity);
            enqueuePendingStaticEntity(treeEntity);
        }
        forestInstMesh.instanceMatrix.needsUpdate = true;
        scene.add(forestInstMesh);
        window.__forestInstancedMesh = forestInstMesh;
    }
}
// --- CREATE INITIAL BASES ---
function createInitialBases() {
    if (!scene) init();
    GameRNG.resetSimulation();
    const mapCfg = getMapModeConfig();
    // Red Base (Player 1)
    const redKeepX = mapCfg.redKeep.x;
    const redKeepZ = mapCfg.redKeep.z;
    const redKeepY = getTerrainHeight(redKeepX, redKeepZ);
    const redKeep = createEntity("keep", "red", redKeepX, redKeepZ);
    // Blue Base coords
    const blueKeepX = mapCfg.blueKeep.x;
    const blueKeepZ = mapCfg.blueKeep.z;
    const blueKeepY = getTerrainHeight(blueKeepX, blueKeepZ);
    const redFlipped = (currentMapMode === "custom" && redKeepX > blueKeepX);
    if (redFlipped) {
        redKeep.rotationY = Math.PI;
        redKeep.mesh.rotation.y = Math.PI;
    }
    const inwardSignX = redKeepX <= blueKeepX ? 1 : -1;
    const inwardSignZ = redKeepZ <= blueKeepZ ? 1 : -1;
    // Spawn red King
    if (currentMapMode === "custom") {
        createEntity("king", "red", redKeepX + inwardSignX * 5, redKeepZ + inwardSignZ * 5);
    } else {
        createEntity("king", "red", redKeepX + 5, redKeepZ + 5);
    }
    if (gameDifficulty === "pvp") {
        const blueKeep = createEntity("keep", "blue", blueKeepX, blueKeepZ);
        if (!redFlipped) {
            blueKeep.rotationY = Math.PI;
            blueKeep.mesh.rotation.y = Math.PI; // Flip door toward map center (symmetric with Red Keep)
        }
        if (currentMapMode === "custom") {
            createEntity("king", "blue", blueKeepX - inwardSignX * 5, blueKeepZ - inwardSignZ * 5);
        } else {
            createEntity("king", "blue", blueKeepX - 5, blueKeepZ - 5);
        }
    } else if (gameDifficulty === "hard") {
        buildHardBotCastle(blueKeepX, blueKeepZ);
    } else if (gameDifficulty !== "test") {
        buildBotCastle(blueKeepX, blueKeepZ);
    } else {
        const blueKeep = createEntity("keep", "blue", blueKeepX, blueKeepZ);
        if (!redFlipped) {
            blueKeep.rotationY = Math.PI;
            blueKeep.mesh.rotation.y = Math.PI; // Flip door to the left side
        }
        // Spawn blue King
        if (currentMapMode === "custom") {
            createEntity("king", "blue", blueKeepX - inwardSignX * 5, blueKeepZ - inwardSignZ * 5);
        } else {
            createEntity("king", "blue", blueKeepX - 5, blueKeepZ - 5);
        }
        cacheBlueCastleSpawnTiles(blueKeepX, blueKeepZ);
    }
    
    // Spawn 10 masked assassins on Hard Mode to attack the player's king early
    if (gameDifficulty === "hard") {
        const playerKing = entities.find(e => e.type === "king" && e.faction === "red");
        if (playerKing) {
            for (let i = 0; i < 10; i++) {
                let ax, az;
                if (currentMapMode === "lane") {
                    const dist = 150 + GameRNG.sim.next() * 10;
                    ax = Math.min(MAP_HALF_W - 10, redKeepX + dist);
                    az = Math.max(-(MAP_HALF_H - 6), Math.min(MAP_HALF_H - 6, GameRNG.sim.centered(MAP_HEIGHT - 16)));
                } else if (currentMapMode === "custom") {
                    const dxK = blueKeepX - redKeepX;
                    const dzK = blueKeepZ - redKeepZ;
                    const keepDist = Math.max(1, Math.hypot(dxK, dzK));
                    const dirX = dxK / keepDist;
                    const dirZ = dzK / keepDist;
                    const perpX = -dirZ;
                    const perpZ = dirX;
                    const fwdDist = Math.min(150 + GameRNG.sim.next() * 10, Math.max(30, keepDist * 0.72));
                    const latSpread = GameRNG.sim.centered(Math.max(24, Math.min(MAP_WIDTH, MAP_HEIGHT) - 16));
                    ax = Math.max(-(MAP_HALF_W - 6), Math.min(MAP_HALF_W - 6, redKeepX + dirX * fwdDist + perpX * latSpread));
                    az = Math.max(-(MAP_HALF_H - 6), Math.min(MAP_HALF_H - 6, redKeepZ + dirZ * fwdDist + perpZ * latSpread));
                } else {
                    const angle = GameRNG.sim.angle();
                    const dist = 150 + GameRNG.sim.next() * 10;
                    ax = redKeepX + Math.cos(angle) * dist;
                    az = redKeepZ + Math.sin(angle) * dist;
                }
                
                const assassin = createEntity("soldier", "blue", ax, az);
                if (assassin) {
                    assassin.killCount = 1; // Give them the mask
                    applyEquipmentStats(assassin, { weapon: "Assassin", armors: ["cloth"], hasHorse: false });
                    assassin.targetEntity = null;
                    assassin.targetPosition = new THREE.Vector3(playerKing.x, playerKing.y, playerKing.z);
                    assassin.fightMoveDestination = assassin.targetPosition.clone();
                    assassin.state = "fightmove";
                    assassin.path = null;
                    assassin.pathCooldown = 0;
                }
            }
        }
    }

    // Adjust camera initial focus on local player's keep
    if (localFaction === "blue") {
        cameraLookAt.set(blueKeepX, blueKeepY, blueKeepZ);
    } else {
        cameraLookAt.set(redKeepX, redKeepY, redKeepZ);
    }
    updateCameraPosition();
}
