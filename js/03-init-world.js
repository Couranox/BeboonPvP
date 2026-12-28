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

let _customPlacementSlot = "red";

function drawCustomMapPreview(canvasEl, specOverride, is2v2Override, activeSlotOverride) {
    const canvas = canvasEl || document.getElementById("custom-map-preview");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const spec = specOverride
        ? (typeof sanitizeCustomMapSpec === "function" ? sanitizeCustomMapSpec(specOverride) : specOverride)
        : getCurrentCustomSpec();
    const is2v2 = (is2v2Override !== undefined)
        ? Boolean(is2v2Override)
        : Boolean(canvas.id === "skirmish-custom-map-preview" || (canvas.id === "custom-map-preview" && window.__mapPreviewIs2v2));
    const activeSlot = activeSlotOverride || _customPlacementSlot;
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
    const drawKeepDot = (wx, wz, boxFill, dotCol, highlight, letter) => {
        const px = toX(wx);
        const py = toY(wz);
        ctx.fillStyle = boxFill;
        ctx.fillRect(px - castleHalf, py - castleHalf, castleHalf * 2, castleHalf * 2);
        ctx.fillStyle = dotCol;
        const dotR = Math.max(6, 4 * scale + 2.5);
        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = highlight ? "#ffd54f" : "#fff";
        ctx.lineWidth = highlight ? 2 : 1;
        ctx.stroke();
        if (letter) {
            ctx.fillStyle = "#fff";
            ctx.font = "bold 9px sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(letter, px, py + 0.5);
        }
        return { x: px, y: py };
    };

    // Red Keep + mirrored Blue Keep
    const redPx = drawKeepDot(spec.redKeepX, spec.redKeepZ, "rgba(214, 69, 69, 0.28)", "#ff4444", is2v2 && activeSlot === "red", "R");
    drawKeepDot(spec.redKeepX === 0 ? 0 : -spec.redKeepX, spec.redKeepZ === 0 ? 0 : -spec.redKeepZ, "rgba(59, 111, 182, 0.28)", "#4477ff", false, "B");

    // 2v2 Orange Keep + mirrored Purple Keep
    let orangePx = null;
    if (is2v2) {
        orangePx = drawKeepDot(spec.orangeKeepX, spec.orangeKeepZ, "rgba(245, 124, 0, 0.28)", "#ff9800", activeSlot === "orange", "O");
        drawKeepDot(spec.orangeKeepX === 0 ? 0 : -spec.orangeKeepX, spec.orangeKeepZ === 0 ? 0 : -spec.orangeKeepZ, "rgba(123, 31, 162, 0.28)", "#ba68c8", false, "P");
    }

    canvas._previewRect = { ox, oy, rw, rh, W, H, scale, redPx, orangePx };
}
window.drawCustomMapPreview = drawCustomMapPreview;

function syncMapCodeUI() {
    const mode = (typeof currentMapMode !== "undefined") ? currentMapMode : "standard";
    const seed = (typeof GameRNG !== "undefined" && GameRNG.getSeed) ? GameRNG.getSeed() : "133742";
    const spec = getCurrentCustomSpec();
    const is2v2Preview = Boolean(window.__mapPreviewIs2v2);
    const code = (typeof formatMapCode === "function")
        ? formatMapCode(mode, seed, spec, is2v2Preview)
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
    const row2v2 = document.getElementById("custom-2v2-slot-row");
    if (row2v2) row2v2.style.display = is2v2Preview ? "flex" : "none";
    const toggle2v2Btn = document.getElementById("btn-custom-toggle-2v2");
    if (toggle2v2Btn) toggle2v2Btn.innerText = is2v2Preview ? "Mode: 2v2" : "Mode: 1v1";
    const placeSlotBtn = document.getElementById("btn-custom-place-slot");
    if (placeSlotBtn) {
        placeSlotBtn.style.display = is2v2Preview ? "inline-block" : "none";
        placeSlotBtn.innerText = _customPlacementSlot === "orange" ? "Placing: Orange" : "Placing: Red";
        placeSlotBtn.style.borderColor = _customPlacementSlot === "orange" ? "#f57c00" : "#d32f2f";
    }
    const cwEl = document.getElementById("custom-map-w");
    const chEl = document.getElementById("custom-map-h");
    const kxEl = document.getElementById("custom-keep-x");
    const kzEl = document.getElementById("custom-keep-z");
    const oxEl = document.getElementById("custom-orange-x");
    const ozEl = document.getElementById("custom-orange-z");
    const blueLbl = document.getElementById("custom-blue-keep-label");
    const purpleLbl = document.getElementById("custom-purple-keep-label");
    if (cwEl) cwEl.value = spec.width;
    if (chEl) chEl.value = spec.height;
    if (kxEl) kxEl.value = spec.redKeepX;
    if (kzEl) kzEl.value = spec.redKeepZ;
    if (oxEl) oxEl.value = spec.orangeKeepX;
    if (ozEl) ozEl.value = spec.orangeKeepZ;
    const blueX = spec.redKeepX === 0 ? 0 : -spec.redKeepX;
    const blueZ = spec.redKeepZ === 0 ? 0 : -spec.redKeepZ;
    const purpleX = spec.orangeKeepX === 0 ? 0 : -spec.orangeKeepX;
    const purpleZ = spec.orangeKeepZ === 0 ? 0 : -spec.orangeKeepZ;
    if (blueLbl) blueLbl.innerText = `Blue: (${blueX}, ${blueZ})`;
    if (purpleLbl) purpleLbl.innerText = `Purple: (${purpleX}, ${purpleZ})`;
    if (mode === "custom") drawCustomMapPreview();

    const mapInput = document.getElementById("map-code-input");
    if (mapInput) mapInput.value = code;
    const pauseCode = document.getElementById("pause-map-code");
    if (pauseCode) pauseCode.innerText = code;
    const skModeEl = document.getElementById("skirmish-map-mode-select");
    if (skModeEl) skModeEl.value = mode;
    const skCustomBox = document.getElementById("skirmish-custom-map-box");
    if (skCustomBox) skCustomBox.style.display = mode === "custom" ? "block" : "none";
    const skW = document.getElementById("skirmish-custom-w");
    const skH = document.getElementById("skirmish-custom-h");
    const skRX = document.getElementById("skirmish-custom-rx");
    const skRZ = document.getElementById("skirmish-custom-rz");
    const skOX = document.getElementById("skirmish-custom-ox");
    const skOZ = document.getElementById("skirmish-custom-oz");
    const skBlueLbl = document.getElementById("skirmish-custom-blue-label");
    const skPurpleLbl = document.getElementById("skirmish-custom-purple-label");
    if (skW) skW.value = spec.width;
    if (skH) skH.value = spec.height;
    if (skRX) skRX.value = spec.redKeepX;
    if (skRZ) skRZ.value = spec.redKeepZ;
    if (skOX) skOX.value = spec.orangeKeepX;
    if (skOZ) skOZ.value = spec.orangeKeepZ;
    if (skBlueLbl) skBlueLbl.innerText = `Blue: (${blueX}, ${blueZ})`;
    if (skPurpleLbl) skPurpleLbl.innerText = `Purple: (${purpleX}, ${purpleZ})`;
    const skPlaceRed = document.getElementById("btn-skirmish-place-red");
    const skPlaceOrange = document.getElementById("btn-skirmish-place-orange");
    if (skPlaceRed) {
        skPlaceRed.style.borderColor = _customPlacementSlot === "red" ? "#ffd54f" : "#8b5a2b";
        skPlaceRed.style.boxShadow = _customPlacementSlot === "red" ? "0 0 0 1px #ffd54f" : "none";
    }
    if (skPlaceOrange) {
        skPlaceOrange.style.borderColor = _customPlacementSlot === "orange" ? "#ffd54f" : "#8b5a2b";
        skPlaceOrange.style.boxShadow = _customPlacementSlot === "orange" ? "0 0 0 1px #ffd54f" : "none";
    }
    const skSeedInput = document.getElementById("skirmish-seed-input");
    if (skSeedInput) skSeedInput.value = formatMapCode(mode, seed, spec, true);
    if (mode === "custom") {
        const skCanvas = document.getElementById("skirmish-custom-map-preview");
        if (skCanvas) drawCustomMapPreview(skCanvas, spec, true);
    }
    const pvpModal = document.getElementById("pvp-lobby-modal");
    const pvpHidden = (!pvpModal || pvpModal.style.display === "none");
    if (pvpHidden) {
        const pvpFmtEl = document.getElementById("pvp-match-format-select");
        const pvpIs2v2 = Boolean(pvpFmtEl && pvpFmtEl.value === "2v2");
        const pvpModeSelect = document.getElementById("pvp-map-mode-select");
        if (pvpModeSelect) pvpModeSelect.value = mode;
        const pvpCustomBox = document.getElementById("pvp-custom-map-box");
        if (pvpCustomBox) pvpCustomBox.style.display = mode === "custom" ? "block" : "none";
        const pvpW = document.getElementById("pvp-custom-w");
        const pvpH = document.getElementById("pvp-custom-h");
        const pvpKX = document.getElementById("pvp-custom-kx");
        const pvpKZ = document.getElementById("pvp-custom-kz");
        const pvpOX = document.getElementById("pvp-custom-ox");
        const pvpOZ = document.getElementById("pvp-custom-oz");
        const pvpBlue = document.getElementById("pvp-custom-blue-label");
        const pvpPurple = document.getElementById("pvp-custom-purple-label");
        if (pvpW) pvpW.value = spec.width;
        if (pvpH) pvpH.value = spec.height;
        if (pvpKX) pvpKX.value = spec.redKeepX;
        if (pvpKZ) pvpKZ.value = spec.redKeepZ;
        if (pvpOX) pvpOX.value = spec.orangeKeepX;
        if (pvpOZ) pvpOZ.value = spec.orangeKeepZ;
        if (pvpBlue) pvpBlue.innerText = `Blue: (${blueX}, ${blueZ})`;
        if (pvpPurple) pvpPurple.innerText = `Purple: (${purpleX}, ${purpleZ})`;
        const pvpSeedInput = document.getElementById("pvp-seed-input");
        if (pvpSeedInput) pvpSeedInput.value = formatMapCode(mode, seed, spec, pvpIs2v2);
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
    const oxEl = document.getElementById("custom-orange-x");
    const ozEl = document.getElementById("custom-orange-z");
    const include2v2 = Boolean(window.__mapPreviewIs2v2);
    return sanitizeCustomMapSpec({
        width: cwEl ? parseInt(cwEl.value, 10) : 300,
        height: chEl ? parseInt(chEl.value, 10) : 300,
        redKeepX: kxEl ? parseInt(kxEl.value, 10) : -80,
        redKeepZ: kzEl ? parseInt(kzEl.value, 10) : -40,
        orangeKeepX: (include2v2 && oxEl) ? parseInt(oxEl.value, 10) : undefined,
        orangeKeepZ: (include2v2 && ozEl) ? parseInt(ozEl.value, 10) : undefined,
        hasSecondSlot: include2v2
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
            inputSpec.redKeepX !== curSpec.redKeepX || inputSpec.redKeepZ !== curSpec.redKeepZ ||
            (window.__mapPreviewIs2v2 && (inputSpec.orangeKeepX !== curSpec.orangeKeepX || inputSpec.orangeKeepZ !== curSpec.orangeKeepZ));
        if (specChanged && (!entered || entered.toUpperCase() === currentCode.toUpperCase())) {
            setMapMode("custom", inputSpec);
            rebuildWorldPreview();
            return;
        }
    }
    if (!entered || entered.toUpperCase() === currentCode.toUpperCase()) return;
    const parsed = parseMapCode(entered, currentMapMode, curSpec);
    if (parsed.is2v2) window.__mapPreviewIs2v2 = true;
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
document.getElementById("btn-custom-toggle-2v2")?.addEventListener("click", () => {
    window.__mapPreviewIs2v2 = !window.__mapPreviewIs2v2;
    if (!window.__mapPreviewIs2v2) _customPlacementSlot = "red";
    const spec = sanitizeCustomMapSpec({ ...getCurrentCustomSpec(), hasSecondSlot: window.__mapPreviewIs2v2 });
    setMapMode("custom", spec);
    rebuildWorldPreview();
});
document.getElementById("btn-custom-place-slot")?.addEventListener("click", () => {
    _customPlacementSlot = (_customPlacementSlot === "orange") ? "red" : "orange";
    syncMapCodeUI();
});
["custom-map-w", "custom-map-h", "custom-keep-x", "custom-keep-z", "custom-orange-x", "custom-orange-z"].forEach(id => {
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
        const cur = getCurrentCustomSpec();
        const is2v2 = Boolean(window.__mapPreviewIs2v2);
        const nextRaw = (is2v2 && _customPlacementSlot === "orange")
            ? { width: pr.W, height: pr.H, redKeepX: cur.redKeepX, redKeepZ: cur.redKeepZ, orangeKeepX: wx, orangeKeepZ: wz, hasSecondSlot: true }
            : { width: pr.W, height: pr.H, redKeepX: wx, redKeepZ: wz, orangeKeepX: is2v2 ? cur.orangeKeepX : undefined, orangeKeepZ: is2v2 ? cur.orangeKeepZ : undefined, hasSecondSlot: is2v2 };
        const spec = sanitizeCustomMapSpec(nextRaw);
        window.__currentCustomMapSpec = spec;
        const kxEl = document.getElementById("custom-keep-x");
        const kzEl = document.getElementById("custom-keep-z");
        const oxEl = document.getElementById("custom-orange-x");
        const ozEl = document.getElementById("custom-orange-z");
        const blueLbl = document.getElementById("custom-blue-keep-label");
        const purpleLbl = document.getElementById("custom-purple-keep-label");
        if (kxEl) kxEl.value = spec.redKeepX;
        if (kzEl) kzEl.value = spec.redKeepZ;
        if (oxEl) oxEl.value = spec.orangeKeepX;
        if (ozEl) ozEl.value = spec.orangeKeepZ;
        if (blueLbl) blueLbl.innerText = `Blue: (${spec.redKeepX === 0 ? 0 : -spec.redKeepX}, ${spec.redKeepZ === 0 ? 0 : -spec.redKeepZ})`;
        if (purpleLbl) purpleLbl.innerText = `Purple: (${spec.orangeKeepX === 0 ? 0 : -spec.orangeKeepX}, ${spec.orangeKeepZ === 0 ? 0 : -spec.orangeKeepZ})`;
        drawCustomMapPreview();
        if (rebuildNow) {
            setMapMode("custom", spec);
            rebuildWorldPreview();
        }
    };
    canvas.addEventListener("mousedown", (e) => {
        const pr = canvas._previewRect;
        if (pr && window.__mapPreviewIs2v2 && pr.redPx && pr.orangePx) {
            const rect = canvas.getBoundingClientRect();
            const px = (e.clientX - rect.left) * (canvas.width / (rect.width || canvas.width));
            const py = (e.clientY - rect.top) * (canvas.height / (rect.height || canvas.height));
            const dRed = Math.hypot(px - pr.redPx.x, py - pr.redPx.y);
            const dOrg = Math.hypot(px - pr.orangePx.x, py - pr.orangePx.y);
            if (dRed <= 12 || dOrg <= 12) {
                _customPlacementSlot = dOrg < dRed ? "orange" : "red";
                const placeSlotBtn = document.getElementById("btn-custom-place-slot");
                if (placeSlotBtn) {
                    placeSlotBtn.innerText = _customPlacementSlot === "orange" ? "Placing: Orange" : "Placing: Red";
                    placeSlotBtn.style.borderColor = _customPlacementSlot === "orange" ? "#f57c00" : "#d32f2f";
                }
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
document.getElementById("btn-map-code-apply")?.addEventListener("click", () => {
    const mapInput = document.getElementById("map-code-input");
    const raw = mapInput ? mapInput.value : "";
    const parsed = parseMapCode(raw, currentMapMode, getCurrentCustomSpec());
    if (parsed.is2v2) window.__mapPreviewIs2v2 = true;
    setMapMode(parsed.mode, parsed.customSpec);
    GameRNG.setSeed(parsed.seed, parsed.isCustom);
    rebuildWorldPreview();
});
document.getElementById("map-code-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        const parsed = parseMapCode(e.target.value, currentMapMode, getCurrentCustomSpec());
        if (parsed.is2v2) window.__mapPreviewIs2v2 = true;
        setMapMode(parsed.mode, parsed.customSpec);
        GameRNG.setSeed(parsed.seed, parsed.isCustom);
        rebuildWorldPreview();
    }
});
document.getElementById("btn-map-code-copy")?.addEventListener("click", (e) => {
    const code = formatMapCode(currentMapMode, GameRNG.getSeed(), getCurrentCustomSpec(), window.__mapPreviewIs2v2);
    copyTextToClipboardSafe(code, e.currentTarget, "Copy Code");
});
document.getElementById("btn-map-code-random")?.addEventListener("click", () => {
    GameRNG.newRandomSeed();
    rebuildWorldPreview();
});
document.getElementById("btn-pause-copy-code")?.addEventListener("click", (e) => {
    const code = formatMapCode(currentMapMode, GameRNG.getSeed(), getCurrentCustomSpec(), Boolean(window.matchConfig && window.matchConfig.mode === "2v2"));
    copyTextToClipboardSafe(code, e.currentTarget, "Copy");
});

document.getElementById("btn-test-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    window.__mapPreviewIs2v2 = false;
    configureMatch1v1("test");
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
    window.__mapPreviewIs2v2 = false;
    configureMatch1v1("easy");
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
    window.__mapPreviewIs2v2 = false;
    configureMatch1v1("hard");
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
    window.__mapPreviewIs2v2 = false;
    configureMatch1v1("medium");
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

// --- 2v2 SKIRMISH SETUP MODAL ---
(function initSkirmish2v2UI() {
    const modal = document.getElementById("skirmish-2v2-modal");
    const openBtn = document.getElementById("btn-2v2-mode");
    const closeBtn = document.getElementById("btn-2v2-close");
    const startBtn = document.getElementById("btn-2v2-start-match");
    const warnEl = document.getElementById("skirmish-2v2-warning");
    if (!modal || !openBtn || !startBtn) return;

    const roleIds = {
        red: "skirmish-role-red",
        orange: "skirmish-role-orange",
        blue: "skirmish-role-blue",
        purple: "skirmish-role-purple"
    };

    const readRoles = () => {
        const roles = {};
        ALL_FACTIONS.forEach(f => {
            const el = document.getElementById(roleIds[f]);
            roles[f] = el ? el.value : "empty";
        });
        return roles;
    };

    const validate = () => {
        const roles = readRoles();
        const t1Active = roles.red !== "empty" || roles.orange !== "empty";
        const t2Active = roles.blue !== "empty" || roles.purple !== "empty";
        const hasHuman = ALL_FACTIONS.some(f => roles[f] === "human");
        if (!hasHuman) {
            if (warnEl) { warnEl.innerText = "Pick one slot as You (Human)."; warnEl.style.display = "block"; }
            startBtn.disabled = true;
            return false;
        }
        if (!t1Active || !t2Active) {
            if (warnEl) { warnEl.innerText = "Each team needs at least one active player or bot."; warnEl.style.display = "block"; }
            startBtn.disabled = true;
            return false;
        }
        if (warnEl) warnEl.style.display = "none";
        startBtn.disabled = false;
        return true;
    };

    ALL_FACTIONS.forEach(f => {
        const el = document.getElementById(roleIds[f]);
        if (!el) return;
        el.addEventListener("change", () => {
            if (el.value === "human") {
                ALL_FACTIONS.forEach(other => {
                    if (other !== f) {
                        const oEl = document.getElementById(roleIds[other]);
                        if (oEl && oEl.value === "human") oEl.value = "medium";
                    }
                });
            }
            validate();
        });
    });

    const readSkirmishCustomInputs = () => {
        const wEl = document.getElementById("skirmish-custom-w");
        const hEl = document.getElementById("skirmish-custom-h");
        const rxEl = document.getElementById("skirmish-custom-rx");
        const rzEl = document.getElementById("skirmish-custom-rz");
        const oxEl = document.getElementById("skirmish-custom-ox");
        const ozEl = document.getElementById("skirmish-custom-oz");
        return sanitizeCustomMapSpec({
            width: wEl ? parseInt(wEl.value, 10) : 300,
            height: hEl ? parseInt(hEl.value, 10) : 300,
            redKeepX: rxEl ? parseInt(rxEl.value, 10) : -80,
            redKeepZ: rzEl ? parseInt(rzEl.value, 10) : -65,
            orangeKeepX: oxEl ? parseInt(oxEl.value, 10) : -80,
            orangeKeepZ: ozEl ? parseInt(ozEl.value, 10) : 65,
            hasSecondSlot: true
        });
    };

    const syncSkirmishMapUI = (specOverride) => {
        const mode = (typeof currentMapMode !== "undefined") ? currentMapMode : "standard";
        const seed = (typeof GameRNG !== "undefined" && GameRNG.getSeed) ? GameRNG.getSeed() : "133742";
        const spec = specOverride ? sanitizeCustomMapSpec({ ...specOverride, hasSecondSlot: true }) : sanitizeCustomMapSpec({ ...getCurrentCustomSpec(), hasSecondSlot: true });
        const modeEl = document.getElementById("skirmish-map-mode-select");
        if (modeEl) modeEl.value = mode;
        const boxEl = document.getElementById("skirmish-custom-map-box");
        if (boxEl) boxEl.style.display = mode === "custom" ? "block" : "none";
        const wEl = document.getElementById("skirmish-custom-w");
        const hEl = document.getElementById("skirmish-custom-h");
        const rxEl = document.getElementById("skirmish-custom-rx");
        const rzEl = document.getElementById("skirmish-custom-rz");
        const oxEl = document.getElementById("skirmish-custom-ox");
        const ozEl = document.getElementById("skirmish-custom-oz");
        const blueLbl = document.getElementById("skirmish-custom-blue-label");
        const purpleLbl = document.getElementById("skirmish-custom-purple-label");
        if (wEl) wEl.value = spec.width;
        if (hEl) hEl.value = spec.height;
        if (rxEl) rxEl.value = spec.redKeepX;
        if (rzEl) rzEl.value = spec.redKeepZ;
        if (oxEl) oxEl.value = spec.orangeKeepX;
        if (ozEl) ozEl.value = spec.orangeKeepZ;
        if (blueLbl) blueLbl.innerText = `Blue: (${spec.redKeepX === 0 ? 0 : -spec.redKeepX}, ${spec.redKeepZ === 0 ? 0 : -spec.redKeepZ})`;
        if (purpleLbl) purpleLbl.innerText = `Purple: (${spec.orangeKeepX === 0 ? 0 : -spec.orangeKeepX}, ${spec.orangeKeepZ === 0 ? 0 : -spec.orangeKeepZ})`;
        const placeRed = document.getElementById("btn-skirmish-place-red");
        const placeOrange = document.getElementById("btn-skirmish-place-orange");
        if (placeRed) {
            placeRed.style.borderColor = _customPlacementSlot === "red" ? "#ffd54f" : "#8b5a2b";
            placeRed.style.boxShadow = _customPlacementSlot === "red" ? "0 0 0 1px #ffd54f" : "none";
        }
        if (placeOrange) {
            placeOrange.style.borderColor = _customPlacementSlot === "orange" ? "#ffd54f" : "#8b5a2b";
            placeOrange.style.boxShadow = _customPlacementSlot === "orange" ? "0 0 0 1px #ffd54f" : "none";
        }
        const seedEl = document.getElementById("skirmish-seed-input");
        if (seedEl) seedEl.value = formatMapCode(mode, seed, spec, true);
        if (mode === "custom") {
            const canvas = document.getElementById("skirmish-custom-map-preview");
            if (canvas) drawCustomMapPreview(canvas, spec, true);
        }
    };

    const applySkirmishCustomInputs = () => {
        const spec = readSkirmishCustomInputs();
        window.__mapPreviewIs2v2 = true;
        setMapMode("custom", spec);
        rebuildWorldPreview();
        syncSkirmishMapUI(spec);
    };

    const applySkirmishSeedInputIfPending = () => {
        const seedEl = document.getElementById("skirmish-seed-input");
        if (!seedEl) return;
        const curSpec = getCurrentCustomSpec();
        const curCode = formatMapCode(currentMapMode, GameRNG.getSeed(), curSpec, true);
        const entered = (seedEl.value || "").trim();
        if (currentMapMode === "custom") {
            const inputSpec = readSkirmishCustomInputs();
            const changed = inputSpec.width !== curSpec.width || inputSpec.height !== curSpec.height ||
                inputSpec.redKeepX !== curSpec.redKeepX || inputSpec.redKeepZ !== curSpec.redKeepZ ||
                inputSpec.orangeKeepX !== curSpec.orangeKeepX || inputSpec.orangeKeepZ !== curSpec.orangeKeepZ;
            if (changed && (!entered || entered.toUpperCase() === curCode.toUpperCase())) {
                setMapMode("custom", inputSpec);
                return;
            }
        }
        if (!entered || entered.toUpperCase() === curCode.toUpperCase()) return;
        const parsed = parseMapCode(entered, currentMapMode, curSpec);
        const nextSpec = parsed.customSpec ? sanitizeCustomMapSpec({ ...parsed.customSpec, hasSecondSlot: true }) : null;
        setMapMode(parsed.mode, nextSpec);
        GameRNG.setSeed(parsed.seed, parsed.isCustom);
    };

    document.getElementById("skirmish-map-mode-select")?.addEventListener("change", (e) => {
        window.__mapPreviewIs2v2 = true;
        const nextMode = e.target.value;
        const spec = readSkirmishCustomInputs();
        setMapMode(nextMode, spec);
        rebuildWorldPreview();
        syncSkirmishMapUI(spec);
    });
    document.getElementById("skirmish-seed-input")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            const parsed = parseMapCode(e.target.value, currentMapMode, getCurrentCustomSpec());
            window.__mapPreviewIs2v2 = true;
            const nextSpec = parsed.customSpec ? sanitizeCustomMapSpec({ ...parsed.customSpec, hasSecondSlot: true }) : null;
            setMapMode(parsed.mode, nextSpec);
            GameRNG.setSeed(parsed.seed, parsed.isCustom);
            rebuildWorldPreview();
            syncSkirmishMapUI(nextSpec || undefined);
        }
    });
    document.getElementById("skirmish-seed-input")?.addEventListener("change", () => {
        applySkirmishSeedInputIfPending();
        rebuildWorldPreview();
        syncSkirmishMapUI();
    });
    document.getElementById("btn-skirmish-copy-seed")?.addEventListener("click", (e) => {
        const code = formatMapCode(currentMapMode, GameRNG.getSeed(), getCurrentCustomSpec(), true);
        copyTextToClipboardSafe(code, e.currentTarget, "Copy");
    });
    document.getElementById("btn-skirmish-random-seed")?.addEventListener("click", () => {
        GameRNG.newRandomSeed();
        rebuildWorldPreview();
        syncSkirmishMapUI();
    });
    ["skirmish-custom-w", "skirmish-custom-h", "skirmish-custom-rx", "skirmish-custom-rz", "skirmish-custom-ox", "skirmish-custom-oz"].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("keydown", (e) => {
            if (e.key === "Enter") { e.preventDefault(); applySkirmishCustomInputs(); }
        });
        el.addEventListener("change", () => {
            if (currentMapMode === "custom") applySkirmishCustomInputs();
        });
    });
    document.getElementById("btn-skirmish-place-red")?.addEventListener("click", () => {
        _customPlacementSlot = "red";
        syncSkirmishMapUI();
    });
    document.getElementById("btn-skirmish-place-orange")?.addEventListener("click", () => {
        _customPlacementSlot = "orange";
        syncSkirmishMapUI();
    });
    document.getElementById("btn-skirmish-custom-auto")?.addEventListener("click", () => {
        const wEl = document.getElementById("skirmish-custom-w");
        const hEl = document.getElementById("skirmish-custom-h");
        const W = wEl ? (parseInt(wEl.value, 10) || 300) : 300;
        const H = hEl ? (parseInt(hEl.value, 10) || 300) : 300;
        const maxAbsX = Math.max(0, (W / 2) - 24);
        const maxAbsZ = Math.max(0, (H / 2) - 24);
        const rx = -Math.min(maxAbsX, Math.round(W * 0.28));
        const rz = -Math.min(maxAbsZ, Math.round(H * 0.22));
        const spec = sanitizeCustomMapSpec({ width: W, height: H, redKeepX: rx, redKeepZ: rz, orangeKeepX: rx, orangeKeepZ: -rz, hasSecondSlot: true });
        window.__mapPreviewIs2v2 = true;
        setMapMode("custom", spec);
        rebuildWorldPreview();
        syncSkirmishMapUI(spec);
    });
    (function bindSkirmishCustomPreviewPointer() {
        const canvas = document.getElementById("skirmish-custom-map-preview");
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
            const cur = getCurrentCustomSpec();
            const nextRaw = (_customPlacementSlot === "orange")
                ? { width: pr.W, height: pr.H, redKeepX: cur.redKeepX, redKeepZ: cur.redKeepZ, orangeKeepX: wx, orangeKeepZ: wz, hasSecondSlot: true }
                : { width: pr.W, height: pr.H, redKeepX: wx, redKeepZ: wz, orangeKeepX: cur.orangeKeepX, orangeKeepZ: cur.orangeKeepZ, hasSecondSlot: true };
            const spec = sanitizeCustomMapSpec(nextRaw);
            window.__currentCustomMapSpec = spec;
            syncSkirmishMapUI(spec);
            if (rebuildNow) {
                window.__mapPreviewIs2v2 = true;
                setMapMode("custom", spec);
                rebuildWorldPreview();
            }
        };
        canvas.addEventListener("mousedown", (e) => {
            const pr = canvas._previewRect;
            if (pr && pr.redPx && pr.orangePx) {
                const rect = canvas.getBoundingClientRect();
                const px = (e.clientX - rect.left) * (canvas.width / (rect.width || canvas.width));
                const py = (e.clientY - rect.top) * (canvas.height / (rect.height || canvas.height));
                const dRed = Math.hypot(px - pr.redPx.x, py - pr.redPx.y);
                const dOrg = Math.hypot(px - pr.orangePx.x, py - pr.orangePx.y);
                if (dRed <= 12 || dOrg <= 12) {
                    _customPlacementSlot = dOrg < dRed ? "orange" : "red";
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

    openBtn.addEventListener("click", () => {
        window.__mapPreviewIs2v2 = true;
        validate();
        modal.style.display = "flex";
        syncSkirmishMapUI();
    });
    if (closeBtn) {
        closeBtn.addEventListener("click", () => {
            modal.style.display = "none";
        });
    }
    startBtn.addEventListener("click", () => {
        if (!validate()) return;
        if (window.PvpNetwork) window.PvpNetwork.disconnect();
        const roles = readRoles();
        let humanFac = "red";
        const slotSpecs = {};
        ALL_FACTIONS.forEach(f => {
            const val = roles[f];
            if (val === "human") {
                humanFac = f;
                slotSpecs[f] = { team: FACTION_META[f].team, controller: "human", botDifficulty: null };
            } else if (val === "empty") {
                slotSpecs[f] = { team: FACTION_META[f].team, controller: "empty", botDifficulty: null };
            } else {
                slotSpecs[f] = { team: FACTION_META[f].team, controller: "bot", botDifficulty: val };
            }
        });

        window.__mapPreviewIs2v2 = true;
        applySkirmishSeedInputIfPending();
        configureMatch2v2(slotSpecs);
        gameDifficulty = "2v2";

        const presetKey = (document.getElementById("skirmish-res-preset")?.value) || "standard";
        let resPreset = { gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0, fine_wares: 0 };
        let gearCount = 5;
        if (presetKey === "rich") {
            resPreset = { gold: 1000, food: 1000, wood: 1000, stone: 1000, iron: 1000, premium_food: 250, brew: 0, furniture: 0, gem: 0, fine_wares: 0 };
        } else if (presetKey === "warchest") {
            resPreset = { gold: 10000, food: 10000, wood: 10000, stone: 10000, iron: 10000, premium_food: 500, brew: 0, furniture: 0, gem: 0, fine_wares: 0 };
            gearCount = 10;
        } else if (presetKey === "test") {
            resPreset = { gold: 10000, food: 10000, wood: 10000, iron: 10000, stone: 10000, premium_food: 0, brew: 0, furniture: 0, gem: 0, fine_wares: 0 };
        }

        setLocalFaction(humanFac);
        resetFactionStates(resPreset, gearCount);
        rebuildWorldPreview();

        modal.style.display = "none";
        document.getElementById("start-screen").style.display = "none";
        syncMapCodeUI();
        createInitialBases();
        isGameStarted = true;
        startMusic();
    });
})();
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

function cacheBotCastleSpawnTiles(faction, cx, cz) {
    const fac = normalizeFaction(faction || "blue");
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
                if (e.faction === fac && e.baseSpeed === 0 && e.state !== "dead") {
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
        tiles.push({ x: cx + (cx <= 0 ? 8 : -8), z: cz });
    }
    if (!window.__botCastleSpawnTiles) window.__botCastleSpawnTiles = {};
    window.__botCastleSpawnTiles[fac] = tiles;
    if (fac === "blue") window.__blueCastleSpawnTiles = tiles;
}
function cacheBlueCastleSpawnTiles(cx, cz) {
    cacheBotCastleSpawnTiles("blue", cx, cz);
}

function _isCastleTileInBounds(bx, bz) {
    return Math.abs(bx) <= MAP_HALF_W - 2 && Math.abs(bz) <= MAP_HALF_H - 2;
}
function _buildExistingStaticTileSet() {
    const occupied = new Set();
    for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e.baseSpeed === 0 && e.state !== "dead" && e.type !== "tree") {
            occupied.add(Math.round(e.x) + "," + Math.round(e.z));
        }
    }
    return occupied;
}

function buildBotCastle(cx, cz, faction) {
    const fac = normalizeFaction(faction || "blue");
    const occupied = _buildExistingStaticTileSet();
    createEntity("keep", fac, cx, cz);
    occupied.add(Math.round(cx) + "," + Math.round(cz));
    const pendingCastleMeshes = [];
    const spawnCastleBlock = (type, bx, bz, wHeight, isOuter) => {
        if (!_isCastleTileInBounds(bx, bz)) return;
        const tKey = Math.round(bx) + "," + Math.round(bz);
        if (occupied.has(tKey)) return;
        occupied.add(tKey);
        const e = createEntity(type, fac, bx, bz, false, null, { skipInitialMesh: true });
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
    createEntity("house", fac, cx - 8, cz - 8);
    createEntity("house", fac, cx - 8, cz - 4);
    createEntity("house", fac, cx - 4, cz - 8);
    createEntity("house", fac, cx - 8, cz + 8);
    createEntity("house", fac, cx - 8, cz + 4);
    createEntity("house", fac, cx - 4, cz + 8);
    // 1 Barracks (Right bottom)
    createEntity("barracks", fac, cx + 8, cz + 8);
    // 1 Siege Shop (Right top)
    createEntity("siegeshop", fac, cx + 8, cz - 8);
    // Force path grid update so spawned units on walls are properly elevated
    updatePathGrid();
    updateRegionGrid();
    needsPathGridUpdate = false;
    needsRegionGridUpdate = false;
    cacheBotCastleSpawnTiles(fac, cx, cz);
    // King + 10 Crossbowmen on keep
    const king = createEntity("king", fac, cx, cz);
    king.y = getFloorHeight({y:10000}, cx, cz).y + 12; // on top of keep
    king.mesh.position.set(king.x, king.y, king.z);
    for (let i = 0; i < 10; i++) {
        const u = createEntity("soldier", fac, cx + GameRNG.sim.centered(4), cz + GameRNG.sim.centered(4));
        u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
        const config = { weapon: "Crossbow", armors: ["cloth", "leather", "chain", "plate"], hasHorse: false };
        applyEquipmentStats(u, config);
    }
    // Longbowmen on walls (scattered on outer walls)
    const walls = entities.filter(e => e.type === "wall_column" && e.faction === fac && e.isOuterWall);
    if (walls.length > 0) {
        for (let i = 0; i < 15; i++) {
            const w = GameRNG.sim.pick(walls);
            const u = createEntity("soldier", fac, w.x, w.z);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            const config = { weapon: "Longbow", armors: ["cloth", "leather"], hasHorse: false };
            applyEquipmentStats(u, config);
        }
    }
}

function buildHardBotCastle(cx, cz, faction) {
    const fac = normalizeFaction(faction || "blue");
    const occupied = _buildExistingStaticTileSet();
    createEntity("keep", fac, cx, cz);
    occupied.add(Math.round(cx) + "," + Math.round(cz));
    const pendingCastleMeshes = [];
    const spawnHardWall = (type, bx, bz, h, mat, armorVal, isOuter) => {
        if (!_isCastleTileInBounds(bx, bz)) return;
        const tKey = Math.round(bx) + "," + Math.round(bz);
        if (occupied.has(tKey)) return;
        occupied.add(tKey);
        const e = createEntity(type, fac, bx, bz, false, null, { skipInitialMesh: true });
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
        const footprint = [];
        for (let tx = c.x - 4; tx <= c.x + 4; tx++) {
            for (let tz = c.z - 4; tz <= c.z + 4; tz++) {
                if (!_isCastleTileInBounds(tx, tz)) continue;
                const isCren = (tx === c.x - 4 || tx === c.x + 4 || tz === c.z - 4 || tz === c.z + 4);
                footprint.push({ x: tx, z: tz, isCren: isCren });
            }
        }
        if (footprint.length === 0) return;
        const t = createEntity("tower", fac, c.x, c.z, false, null, { skipInitialMesh: true });
        t.material = "stone"; t.armor = 9; t.dimX = 9; t.dimZ = 9;
        t.dimY = 13; t.height = 13; t.radius = 4;
        t.footprint = footprint;
        t.maxHp = t.footprint.length * 13 * 100;
        t.maxHealth = t.maxHp; t.health = t.maxHp;
        t.childTiles = [];
        t.footprint.forEach(p => {
            const child = createEntity("tower_tile", fac, p.x, p.z, false, null, { skipInitialMesh: true });
            child.parentId = t.id; child.material = "stone"; child.dimX = 1; child.dimY = 13; child.dimZ = 1; child.height = 13;
            child.maxHealth = t.maxHp; child.health = t.maxHp;
            pendingCastleMeshes.push(child);
            t.childTiles.push(child.id);
            occupied.add(Math.round(p.x) + "," + Math.round(p.z));
        });
        pendingCastleMeshes.push(t);
        // Rebuild grid for this corner tower so units spawn at the exact rooftop height while preserving creation & RNG order
        rebuildBuildingGrid();
        let spawnU = (type, wp, dx, dz, armorArr) => {
            const sx = c.x + dx;
            const sz = c.z + dz;
            if (!_isCastleTileInBounds(sx, sz)) return;
            let u = createEntity(type, fac, sx, sz);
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
    const kt = createEntity("tower", fac, cx, cz, false, null, { skipInitialMesh: true });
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
        const child = createEntity("tower_tile", fac, p.x, p.z, false, null, { skipInitialMesh: true });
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
    createEntity("house", fac, cx - 8, cz - 8);
    createEntity("house", fac, cx - 8, cz - 4);
    createEntity("house", fac, cx - 4, cz - 8);
    createEntity("house", fac, cx - 8, cz + 8);
    createEntity("house", fac, cx - 8, cz + 4);
    createEntity("house", fac, cx - 4, cz + 8);
    // 1 Barracks (Right bottom)
    createEntity("barracks", fac, cx + 8, cz + 8);
    // 1 Siege Shop (Right top)
    createEntity("siegeshop", fac, cx + 8, cz - 8);
    
    // Force path grid update so spawned units on walls are properly elevated
    updatePathGrid();
    updateRegionGrid();
    needsPathGridUpdate = false;
    needsRegionGridUpdate = false;
    cacheBotCastleSpawnTiles(fac, cx, cz);
    
    // King on 20-high central tower, troops on the keep roof
    const king = createEntity("king", fac, cx, cz);
    king.y = 10000; king.y = getFloorHeight(king, king.x, king.z).y;
    king.mesh.position.set(king.x, king.y, king.z);
    // Orient King toward nearest enemy Keep
    let faceTarget = { x: -cx, z: -cz };
    let bestFaceDist = Infinity;
    const allKeepCoords = getActiveKeepCoordList();
    for (let ki = 0; ki < allKeepCoords.length; ki++) {
        const kc = allKeepCoords[ki];
        if (areEnemies(fac, kc.faction)) {
            const d = Math.hypot(kc.x - cx, kc.z - cz);
            if (d < bestFaceDist) { bestFaceDist = d; faceTarget = kc; }
        }
    }
    king.rotationY = Math.atan2(faceTarget.x - king.x, faceTarget.z - king.z);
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
        const rk = createEntity("soldier", fac, cx + pos.x, cz + pos.z);
        rk.y = 10000; rk.y = getFloorHeight(rk, rk.x, rk.z).y;
        applyEquipmentStats(rk, { weapon: "RoyalKnight", armors: [], hasHorse: true });
    }
    
    for (let i = 0; i < 10; i++) {
        const pos = keepSpawns.shift();
        const u = createEntity("soldier", fac, cx + pos.x, cz + pos.z);
        u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
        applyEquipmentStats(u, { weapon: "Crossbow", armors: ["cloth", "leather", "chain", "plate"], hasHorse: false });
    }
    
    // Longbowmen on walls
    const walls = entities.filter(e => e.type === "wall_column" && e.faction === fac && e.isOuterWall);
    if (walls.length > 0) {
        for (let i = 0; i < 15; i++) {
            const w = GameRNG.sim.pick(walls);
            const u = createEntity("soldier", fac, w.x, w.z);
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
            // Do not spawn immediately adjacent to any active Keep
            let tooCloseDep = false;
            if (attempts < 300) {
                const depKeepList = getActiveKeepCoordList();
                for (let ki = 0; ki < depKeepList.length; ki++) {
                    if (Math.hypot(x - depKeepList[ki].x, z - depKeepList[ki].z) < 30.0) {
                        tooCloseDep = true;
                        break;
                    }
                }
            }
            if (tooCloseDep) {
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
    // Spawn starting deposits for all active Keeps
    const keeps = getActiveKeepCoordList();
    keeps.forEach(keep => {
        const startDeps = [
            { type: "gold", color: 0xffb300 },
            { type: "iron", color: 0x7e57c2 },
            { type: "stone", color: 0x78909c },
            { type: "fertile", color: 0x388e3c }
        ];
        // Distribute evenly around the keep at distance 20-25 (clamped inside map bounds)
        startDeps.forEach((dep, idx) => {
            const angle = (idx * Math.PI * 2) / 4;
            const dist = 20 + GameRNG.deposits.next() * 5;
            const dx = Math.max(-(MAP_HALF_W - 6), Math.min(MAP_HALF_W - 6, keep.x + Math.cos(angle) * dist));
            const dz = Math.max(-(MAP_HALF_H - 6), Math.min(MAP_HALF_H - 6, keep.z + Math.sin(angle) * dist));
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
    const treeKeepList = getActiveKeepCoordList();
    for (let i = 0; i < treeCoords.length; i++) {
        const coord = treeCoords[i];
        let nearKeep = false;
        for (let ki = 0; ki < treeKeepList.length; ki++) {
            if (Math.hypot(coord.x - treeKeepList[ki].x, coord.z - treeKeepList[ki].z) < forbiddenRadius) {
                nearKeep = true;
                break;
            }
        }
        if (nearKeep) continue;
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
    const is2v2 = Boolean(window.matchConfig && window.matchConfig.mode === "2v2");
    const keepCoords = getMapKeepCoords(currentMapMode, is2v2);
    const activeFacs = getActiveFactions();
    window.__botCastleSpawnTiles = {};

    // Ensure matchConfig aligns when 1v1 modes launch directly
    if (!is2v2 && typeof configureMatch1v1 === "function" && (!window.matchConfig || !window.matchConfig.slots)) {
        configureMatch1v1(gameDifficulty);
    }

    for (let fi = 0; fi < activeFacs.length; fi++) {
        const fac = activeFacs[fi];
        const slot = (window.matchConfig && window.matchConfig.slots) ? window.matchConfig.slots[fac] : null;
        const pos = keepCoords[fac] || (fac === "blue" ? keepCoords.blue : keepCoords.red);
        if (!pos) continue;
        const kx = pos.x;
        const kz = pos.z;
        const isBot = slot ? (slot.controller === "bot") : (fac === "blue" && gameDifficulty !== "pvp");
        const botDiff = slot ? slot.botDifficulty : gameDifficulty;

        if (isBot && botDiff === "hard") {
            buildHardBotCastle(kx, kz, fac);
        } else if (isBot && (botDiff === "easy" || botDiff === "medium")) {
            buildBotCastle(kx, kz, fac);
        } else {
            const kEnt = createEntity("keep", fac, kx, kz);
            const flipDoor = (kx > 0);
            if (flipDoor) {
                kEnt.rotationY = Math.PI;
                kEnt.mesh.rotation.y = Math.PI;
            }
            const inwardX = kx <= 0 ? 1 : -1;
            const inwardZ = kz <= 0 ? 1 : -1;
            createEntity("king", fac, kx + inwardX * 5, kz + inwardZ * 5);
            if (isBot) {
                cacheBotCastleSpawnTiles(fac, kx, kz);
            }
        }
    }

    if (typeof resetBotStates === "function") resetBotStates();

    // Spawn 10 masked assassins per Hard bot targeting its nearest enemy King
    for (let fi = 0; fi < activeFacs.length; fi++) {
        const fac = activeFacs[fi];
        if (!isBotFaction(fac) || getBotDifficulty(fac) !== "hard") continue;
        const botPos = keepCoords[fac];
        if (!botPos) continue;
        let targetKing = null;
        let minDist = Infinity;
        for (let ei = 0; ei < entities.length; ei++) {
            const e = entities[ei];
            if (e.type === "king" && e.state !== "dead" && areEnemies(fac, e.faction)) {
                const d = Math.hypot(e.x - botPos.x, e.z - botPos.z);
                if (d < minDist) { minDist = d; targetKing = e; }
            }
        }
        if (!targetKing) continue;
        const targetPos = keepCoords[targetKing.faction] || { x: targetKing.x, z: targetKing.z };
        for (let i = 0; i < 10; i++) {
            let ax, az;
            if (currentMapMode === "lane") {
                const dist = 150 + GameRNG.sim.next() * 10;
                const dirSign = botPos.x >= targetPos.x ? 1 : -1;
                ax = Math.max(-(MAP_HALF_W - 10), Math.min(MAP_HALF_W - 10, targetPos.x + dirSign * dist));
                az = Math.max(-(MAP_HALF_H - 6), Math.min(MAP_HALF_H - 6, GameRNG.sim.centered(MAP_HEIGHT - 16)));
            } else if (currentMapMode === "custom" || is2v2) {
                const dxK = botPos.x - targetPos.x;
                const dzK = botPos.z - targetPos.z;
                const keepDist = Math.max(1, Math.hypot(dxK, dzK));
                const dirX = dxK / keepDist;
                const dirZ = dzK / keepDist;
                const perpX = -dirZ;
                const perpZ = dirX;
                const fwdDist = Math.min(150 + GameRNG.sim.next() * 10, Math.max(30, keepDist * 0.72));
                const latSpread = GameRNG.sim.centered(Math.max(24, Math.min(MAP_WIDTH, MAP_HEIGHT) - 16));
                ax = Math.max(-(MAP_HALF_W - 6), Math.min(MAP_HALF_W - 6, targetPos.x + dirX * fwdDist + perpX * latSpread));
                az = Math.max(-(MAP_HALF_H - 6), Math.min(MAP_HALF_H - 6, targetPos.z + dirZ * fwdDist + perpZ * latSpread));
            } else {
                const angle = GameRNG.sim.angle();
                const dist = 150 + GameRNG.sim.next() * 10;
                ax = Math.max(-(MAP_HALF_W - 6), Math.min(MAP_HALF_W - 6, targetPos.x + Math.cos(angle) * dist));
                az = Math.max(-(MAP_HALF_H - 6), Math.min(MAP_HALF_H - 6, targetPos.z + Math.sin(angle) * dist));
            }
            const assassin = createEntity("soldier", fac, ax, az);
            if (assassin) {
                assassin.killCount = 1; // Give them the mask
                applyEquipmentStats(assassin, { weapon: "Assassin", armors: ["cloth"], hasHorse: false });
                assassin.targetEntity = null;
                assassin.targetPosition = new THREE.Vector3(targetKing.x, targetKing.y, targetKing.z);
                assassin.fightMoveDestination = assassin.targetPosition.clone();
                assassin.state = "fightmove";
                assassin.path = null;
                assassin.pathCooldown = 0;
            }
        }
    }

    // Focus camera on local player's keep
    const localPos = keepCoords[localFaction] || keepCoords.red || { x: -80, z: -40 };
    cameraLookAt.set(localPos.x, getTerrainHeight(localPos.x, localPos.z), localPos.z);
    updateCameraPosition();
}
