// --- MAP MODES & DYNAMIC DIMENSIONS ---
const MAP_MODES = {
    standard: {
        id: "standard",
        codePrefix: "STD",
        label: "Standard (300×300)",
        width: 300,
        height: 300,
        redKeep: { x: -80, z: -40 },
        blueKeep: { x: 80, z: 40 },
        keeps2v2: {
            red: { x: -80, z: -65 },
            orange: { x: -80, z: 65 },
            blue: { x: 80, z: 65 },
            purple: { x: 80, z: -65 }
        },
        mountainSpanX: 220,
        mountainSpanZ: 220,
        mountainMinR: 15,
        mountainMaxR: 25,
        mountainMinH: 10,
        mountainMaxH: 16,
        depositSpanX: 220,
        depositSpanZ: 220,
        forestHalfX: 120,
        forestHalfZ: 120,
        terrainSegX: 100,
        terrainSegZ: 100,
        textureRepeatX: 15,
        textureRepeatZ: 15,
        minimapWidth: 220,
        minimapHeight: 220
    },
    lane: {
        id: "lane",
        codePrefix: "LANE",
        label: "Long Corridor (500×100)",
        width: 500,
        height: 100,
        redKeep: { x: -200, z: 0 },
        blueKeep: { x: 200, z: 0 },
        keeps2v2: {
            red: { x: -210, z: 0 },
            orange: { x: -145, z: 0 },
            blue: { x: 210, z: 0 },
            purple: { x: 145, z: 0 }
        },
        mountainSpanX: 340,
        mountainSpanZ: 76,
        mountainMinR: 10,
        mountainMaxR: 16,
        mountainMinH: 9,
        mountainMaxH: 14,
        depositSpanX: 360,
        depositSpanZ: 76,
        forestHalfX: 230,
        forestHalfZ: 42,
        terrainSegX: 166,
        terrainSegZ: 34,
        textureRepeatX: 25,
        textureRepeatZ: 5,
        minimapWidth: 320,
        minimapHeight: 64
    }
};
window.MAP_MODES = MAP_MODES;

function buildCustomMapConfig(spec) {
    const s = (typeof sanitizeCustomMapSpec === "function")
        ? sanitizeCustomMapSpec(spec)
        : { width: 300, height: 300, redKeepX: -80, redKeepZ: -40 };
    const W = s.width;
    const H = s.height;
    const minDim = Math.min(W, H);
    const mmScale = Math.min(320 / W, 220 / H);
    return {
        id: "custom",
        codePrefix: "CUSTOM",
        label: `Custom (${W}×${H})`,
        width: W,
        height: H,
        redKeep: { x: s.redKeepX, z: s.redKeepZ },
        blueKeep: { x: s.redKeepX === 0 ? 0 : -s.redKeepX, z: s.redKeepZ === 0 ? 0 : -s.redKeepZ },
        keeps2v2: {
            red: { x: s.redKeepX, z: s.redKeepZ },
            orange: { x: s.orangeKeepX, z: s.orangeKeepZ },
            blue: { x: s.redKeepX === 0 ? 0 : -s.redKeepX, z: s.redKeepZ === 0 ? 0 : -s.redKeepZ },
            purple: { x: s.orangeKeepX === 0 ? 0 : -s.orangeKeepX, z: s.orangeKeepZ === 0 ? 0 : -s.orangeKeepZ }
        },
        mountainSpanX: Math.max(20, W - Math.min(120, Math.round(W * 0.28))),
        mountainSpanZ: Math.max(20, H - Math.min(120, Math.round(H * 0.28))),
        mountainMinR: Math.max(8, Math.min(15, Math.round(minDim * 0.10))),
        mountainMaxR: Math.max(12, Math.min(25, Math.round(minDim * 0.16))),
        mountainMinH: minDim <= 140 ? 9 : 10,
        mountainMaxH: minDim <= 140 ? 14 : 16,
        depositSpanX: Math.max(24, W - 28),
        depositSpanZ: Math.max(24, H - 28),
        forestHalfX: Math.max(20, (W / 2) - 16),
        forestHalfZ: Math.max(20, (H / 2) - 16),
        terrainSegX: Math.max(24, Math.min(200, Math.round(W / 3))),
        terrainSegZ: Math.max(24, Math.min(200, Math.round(H / 3))),
        textureRepeatX: Math.max(4, Math.round(W / 20)),
        textureRepeatZ: Math.max(4, Math.round(H / 20)),
        minimapWidth: Math.max(56, Math.round(W * mmScale)),
        minimapHeight: Math.max(56, Math.round(H * mmScale))
    };
}
window.buildCustomMapConfig = buildCustomMapConfig;

const _initCustomRaw = (typeof window !== "undefined" && window.__INITIAL_CUSTOM_MAP)
    ? window.__INITIAL_CUSTOM_MAP
    : { width: 300, height: 300, redKeepX: -80, redKeepZ: -40 };
const _initCustomSpec = (typeof sanitizeCustomMapSpec === "function")
    ? sanitizeCustomMapSpec(_initCustomRaw)
    : _initCustomRaw;
if (typeof window !== "undefined") {
    window.__currentCustomMapSpec = _initCustomSpec;
}
MAP_MODES.custom = buildCustomMapConfig(_initCustomSpec);

const SPATIAL_CELL_SIZE = 10;
let currentMapMode = (typeof window !== "undefined" && window.__INITIAL_MAP_MODE && MAP_MODES[window.__INITIAL_MAP_MODE])
    ? window.__INITIAL_MAP_MODE
    : "standard";
let MAP_WIDTH = MAP_MODES[currentMapMode].width;
let MAP_HEIGHT = MAP_MODES[currentMapMode].height;
let MAP_HALF_W = MAP_WIDTH / 2;
let MAP_HALF_H = MAP_HEIGHT / 2;
let MAP_MAX_X = MAP_WIDTH - 1;
let MAP_MAX_Z = MAP_HEIGHT - 1;
let MAP_CELLS = MAP_WIDTH * MAP_HEIGHT;
let MAP_SAT_STRIDE = MAP_WIDTH + 1;
let SPATIAL_WIDTH = Math.ceil(MAP_WIDTH / SPATIAL_CELL_SIZE);
let SPATIAL_HEIGHT = Math.ceil(MAP_HEIGHT / SPATIAL_CELL_SIZE);

function getMapModeConfig(modeId) {
    const key = modeId || currentMapMode;
    return MAP_MODES[key] || MAP_MODES.standard;
}
window.getMapModeConfig = getMapModeConfig;

function getMapKeepCoords(modeId, is2v2) {
    const cfg = getMapModeConfig(modeId);
    const want2v2 = (is2v2 !== undefined)
        ? Boolean(is2v2)
        : Boolean((typeof window !== "undefined" && window.__mapPreviewIs2v2) || (typeof window !== "undefined" && window.matchConfig && window.matchConfig.mode === "2v2"));
    if (want2v2 && cfg.keeps2v2) {
        return cfg.keeps2v2;
    }
    return { red: cfg.redKeep, blue: cfg.blueKeep };
}
window.getMapKeepCoords = getMapKeepCoords;

function getActiveKeepCoordList(modeId, is2v2) {
    const map = getMapKeepCoords(modeId, is2v2);
    const list = [];
    for (const fac in map) {
        if (map[fac]) list.push({ faction: fac, x: map[fac].x, z: map[fac].z });
    }
    return list;
}
window.getActiveKeepCoordList = getActiveKeepCoordList;

// --- SPATIAL HASH GRIDS ---
let unitGrid = [];
let buildingGrid = [];
let spatialGrid = []; // Used for trees and other static non-building objects
let floorTileGrid = [];
let crenBlockerGrid = [];
let unitCellFactionMask = new Uint8Array(0);
let buildingCellFactionMask = new Uint8Array(0);
let TERRAIN_HEIGHT_MAP = new Float32Array(0);
let buildingGridDirty = true; // Flag to rebuild buildingGrid when static objects change

function reallocateTerrainAndSpatialGrids() {
    const spatialCount = SPATIAL_WIDTH * SPATIAL_HEIGHT;
    unitGrid = new Array(spatialCount);
    buildingGrid = new Array(spatialCount);
    spatialGrid = new Array(spatialCount);
    for (let i = 0; i < spatialCount; i++) {
        unitGrid[i] = [];
        buildingGrid[i] = [];
        spatialGrid[i] = [];
    }
    floorTileGrid = new Array(MAP_CELLS);
    for (let i = 0; i < MAP_CELLS; i++) {
        floorTileGrid[i] = [];
    }
    crenBlockerGrid = new Array(MAP_CELLS).fill(null);
    unitCellFactionMask = new Uint8Array(spatialCount);
    buildingCellFactionMask = new Uint8Array(spatialCount);
    TERRAIN_HEIGHT_MAP = new Float32Array(MAP_CELLS);
    buildingGridDirty = true;
}
reallocateTerrainAndSpatialGrids();

function syncMinimapCanvasSize() {
    if (typeof document === "undefined") return;
    const minimapCanvas = document.getElementById("minimap");
    if (!minimapCanvas) return;
    const cfg = getMapModeConfig();
    if (minimapCanvas.width !== cfg.minimapWidth || minimapCanvas.height !== cfg.minimapHeight) {
        minimapCanvas.width = cfg.minimapWidth;
        minimapCanvas.height = cfg.minimapHeight;
    }
    minimapCanvas.style.width = cfg.minimapWidth + "px";
    minimapCanvas.style.height = cfg.minimapHeight + "px";
}
window.syncMinimapCanvasSize = syncMinimapCanvasSize;

function setMapMode(modeId, customSpec) {
    const normalized = (typeof normalizeMapMode === "function")
        ? normalizeMapMode(modeId)
        : (MAP_MODES[modeId] ? modeId : "standard");
    if (normalized === "custom") {
        const sanitized = (typeof sanitizeCustomMapSpec === "function")
            ? sanitizeCustomMapSpec(customSpec || (typeof window !== "undefined" ? window.__currentCustomMapSpec : null))
            : (customSpec || { width: 300, height: 300, redKeepX: -80, redKeepZ: -40 });
        if (typeof window !== "undefined") {
            window.__currentCustomMapSpec = sanitized;
        }
        MAP_MODES.custom = buildCustomMapConfig(sanitized);
    }
    const cfg = MAP_MODES[normalized] || MAP_MODES.standard;
    currentMapMode = cfg.id;
    window.currentMapMode = currentMapMode;
    MAP_WIDTH = cfg.width;
    MAP_HEIGHT = cfg.height;
    MAP_HALF_W = MAP_WIDTH / 2;
    MAP_HALF_H = MAP_HEIGHT / 2;
    MAP_MAX_X = MAP_WIDTH - 1;
    MAP_MAX_Z = MAP_HEIGHT - 1;
    MAP_CELLS = MAP_WIDTH * MAP_HEIGHT;
    MAP_SAT_STRIDE = MAP_WIDTH + 1;
    SPATIAL_WIDTH = Math.ceil(MAP_WIDTH / SPATIAL_CELL_SIZE);
    SPATIAL_HEIGHT = Math.ceil(MAP_HEIGHT / SPATIAL_CELL_SIZE);

    reallocateTerrainAndSpatialGrids();
    if (typeof reallocatePathfindingGrids === "function") reallocatePathfindingGrids();
    if (typeof window.reallocateWallConstructionGrids === "function") window.reallocateWallConstructionGrids();
    syncMinimapCanvasSize();
    window.minimapTerrainDirty = true;
    window.minimapBgDirty = true;
    buildingGridDirty = true;
    if (typeof needsPathGridUpdate !== "undefined") needsPathGridUpdate = true;
    if (typeof needsRegionGridUpdate !== "undefined") needsRegionGridUpdate = true;
    return cfg;
}
window.currentMapMode = currentMapMode;
window.setMapMode = setMapMode;

function getSpatialCell(x, z) {
    const cx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
    const cz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
    return cz * SPATIAL_WIDTH + cx;
}
function clearUnitGrid() {
    for (let i = 0; i < unitGrid.length; i++) {
        unitGrid[i].length = 0;
    }
    unitCellFactionMask.fill(0);
}
function rebuildBuildingGrid() {
    for (let i = 0; i < buildingGrid.length; i++) {
        buildingGrid[i].length = 0;
    }
    for (let i = 0; i < spatialGrid.length; i++) {
        spatialGrid[i].length = 0;
    }
    for (let i = 0; i < floorTileGrid.length; i++) {
        if (floorTileGrid[i].length > 0) floorTileGrid[i].length = 0;
    }
    crenBlockerGrid.fill(null);
    buildingCellFactionMask.fill(0);
    for (let ei = 0; ei < entities.length; ei++) {
        const e = entities[ei];
        if (e.isDead || e.state === "dead") continue;
        if (e.type === "wall_column" || e.type === "gatehouse" || e.type === "keep" || e.type === "tower" || e.type === "tower_tile" || e.type === "wall_ramp" ||
           (e.baseSpeed === 0 && e.type !== "tree" && e.type !== "iron" && e.type !== "stone" && e.type !== "gold")) {
            // Buildings can span multiple cells. Add them to all cells they intersect.
            const hw = (e.dimX !== undefined ? e.dimX : (e.radius ? e.radius * 2 : 1)) / 2;
            const hd = (e.dimZ !== undefined ? e.dimZ : (e.radius ? e.radius * 2 : 1)) / 2;
            const fBit = (typeof getFactionBit === "function") ? getFactionBit(e.faction) : (e.faction === "red" ? 1 : (e.faction === "blue" ? 2 : 0));
            const minCellX = Math.max(0, Math.floor((e.x - hw - 1.0 + MAP_HALF_W) / SPATIAL_CELL_SIZE));
            const maxCellX = Math.min(SPATIAL_WIDTH - 1, Math.floor((e.x + hw + 1.0 + MAP_HALF_W) / SPATIAL_CELL_SIZE));
            const minCellZ = Math.max(0, Math.floor((e.z - hd - 1.0 + MAP_HALF_H) / SPATIAL_CELL_SIZE));
            const maxCellZ = Math.min(SPATIAL_HEIGHT - 1, Math.floor((e.z + hd + 1.0 + MAP_HALF_H) / SPATIAL_CELL_SIZE));
            for (let cz = minCellZ; cz <= maxCellZ; cz++) {
                const rowOff = cz * SPATIAL_WIDTH;
                for (let cx = minCellX; cx <= maxCellX; cx++) {
                    const cIdx = rowOff + cx;
                    buildingGrid[cIdx].push(e);
                    if (fBit) buildingCellFactionMask[cIdx] |= fBit;
                }
            }
            // Populate per-1x1-tile candidate list for getFloorHeight() preserving exact entities order
            if (e.type === "keep") {
                const minTX = Math.max(0, Math.floor(e.x - 3.5 + MAP_HALF_W));
                const maxTX = Math.min(MAP_MAX_X, Math.floor(e.x + 3.5 + MAP_HALF_W));
                const minTZ = Math.max(0, Math.floor(e.z - 3.5 + MAP_HALF_H));
                const maxTZ = Math.min(MAP_MAX_Z, Math.floor(e.z + 3.5 + MAP_HALF_H));
                for (let tz = minTZ; tz <= maxTZ; tz++) {
                    const rOff = tz * MAP_WIDTH;
                    for (let tx = minTX; tx <= maxTX; tx++) {
                        floorTileGrid[rOff + tx].push(e);
                    }
                }
            } else if (e.type !== "farm" && e.type !== "mine" && e.type !== "tower") {
                const minTX = Math.max(0, Math.floor(e.x - hw - 1.0 + MAP_HALF_W));
                const maxTX = Math.min(MAP_MAX_X, Math.floor(e.x + hw + 1.0 + MAP_HALF_W));
                const minTZ = Math.max(0, Math.floor(e.z - hd - 1.0 + MAP_HALF_H));
                const maxTZ = Math.min(MAP_MAX_Z, Math.floor(e.z + hd + 1.0 + MAP_HALF_H));
                for (let tz = minTZ; tz <= maxTZ; tz++) {
                    const rOff = tz * MAP_WIDTH;
                    for (let tx = minTX; tx <= maxTX; tx++) {
                        floorTileGrid[rOff + tx].push(e);
                    }
                }
            }
            if (e.type === "wall_column" && e.isCrenulated) {
                const rx = e.x + MAP_HALF_W;
                const rz = e.z + MAP_HALF_H;
                if (rx >= 0 && rx < MAP_WIDTH && rz >= 0 && rz < MAP_HEIGHT && (rx | 0) === rx && (rz | 0) === rz) {
                    const cIdx = rz * MAP_WIDTH + rx;
                    if (crenBlockerGrid[cIdx] === null) crenBlockerGrid[cIdx] = e;
                }
            } else if (e.type === "tower" && e.footprint) {
                if (!e._crenTileSet || e._crenTileMapW !== MAP_WIDTH || e._crenTileMapH !== MAP_HEIGHT) {
                    const set = new Set();
                    for (let fi = 0; fi < e.footprint.length; fi++) {
                        if (e.footprint[fi].isCren) {
                            set.add((e.footprint[fi].z + MAP_HALF_H) * MAP_WIDTH + (e.footprint[fi].x + MAP_HALF_W));
                        }
                    }
                    e._crenTileSet = set;
                    e._crenTileMapW = MAP_WIDTH;
                    e._crenTileMapH = MAP_HEIGHT;
                }
                for (let fi = 0; fi < e.footprint.length; fi++) {
                    const fp = e.footprint[fi];
                    if (fp.isCren) {
                        const rx = fp.x + MAP_HALF_W;
                        const rz = fp.z + MAP_HALF_H;
                        if (rx >= 0 && rx < MAP_WIDTH && rz >= 0 && rz < MAP_HEIGHT) {
                            const cIdx = rz * MAP_WIDTH + rx;
                            if (crenBlockerGrid[cIdx] === null) crenBlockerGrid[cIdx] = e;
                        }
                    }
                }
            }
        } else if (e.type === "tree") {
            const minCellX = Math.max(0, Math.floor((e.x - 1.0 + MAP_HALF_W) / SPATIAL_CELL_SIZE));
            const maxCellX = Math.min(SPATIAL_WIDTH - 1, Math.floor((e.x + 1.0 + MAP_HALF_W) / SPATIAL_CELL_SIZE));
            const minCellZ = Math.max(0, Math.floor((e.z - 1.0 + MAP_HALF_H) / SPATIAL_CELL_SIZE));
            const maxCellZ = Math.min(SPATIAL_HEIGHT - 1, Math.floor((e.z + 1.0 + MAP_HALF_H) / SPATIAL_CELL_SIZE));
            for (let cz = minCellZ; cz <= maxCellZ; cz++) {
                for (let cx = minCellX; cx <= maxCellX; cx++) {
                    spatialGrid[cz * SPATIAL_WIDTH + cx].push(e);
                }
            }
        }
    }
    buildingGridDirty = false;
    window.__raycastStructuresDirty = true;
    window.__buildingGridVersion = (window.__buildingGridVersion || 0) + 1;
}
let nextEntityId = 1;
window.__sharedGpuResources = new WeakSet();
function registerSharedGpuResource(res) {
    if (res && typeof res === "object") {
        window.__sharedGpuResources.add(res);
    }
    return res;
}
window.registerSharedGpuResource = registerSharedGpuResource;

// Store runtime object/entity references on Three.js userData as non-enumerable properties
// so Object3D.clone()/copy() (which runs JSON.stringify(source.userData)) never hits
// circular entity<->mesh references or triggers infinite Object3D.toJSON() recursion.
function setMeshUserDataRef(obj, key, value) {
    if (!obj) return;
    if (!obj.userData) obj.userData = {};
    Object.defineProperty(obj.userData, key, {
        value: value,
        writable: true,
        configurable: true,
        enumerable: false
    });
}
window.setMeshUserDataRef = setMeshUserDataRef;

const entityById = new Map();
window.entityById = entityById;
function getEntityById(id) {
    if (id === undefined || id === null) return null;
    if (entities.length === 0 && entityById.size > 0) entityById.clear();
    const hit = entityById.get(id);
    if (hit !== undefined) return hit;
    for (let i = 0; i < entities.length; i++) {
        if (entities[i].id === id) {
            entityById.set(id, entities[i]);
            return entities[i];
        }
    }
    return null;
}
window.getEntityById = getEntityById;

function sumObjectValues(obj) {
    if (!obj) return 0;
    let total = 0;
    for (let k in obj) {
        total += (obj[k] || 0);
    }
    return total;
}
window.sumObjectValues = sumObjectValues;

window.__pathGridVersion = 0;
window.__regionGridVersion = 0;
window.__pendingStaticEntities = [];
window.__raycastStructureMeshes = [];
window.__raycastStructuresDirty = true;

function enqueuePendingStaticEntity(ent) {
    if (!ent || ent.isDead || ent.state === "dead") return;
    if (ent.baseSpeed === 0 && ent.type !== "projectile" && !ent._staticQueued) {
        ent._staticQueued = true;
        window.__pendingStaticEntities.push(ent);
    }
}
window.enqueuePendingStaticEntity = enqueuePendingStaticEntity;

function resetPerformanceCaches() {
    entityById.clear();
    window.__unitGridPopulated = false;
    window.__pendingStaticEntities.length = 0;
    window.__raycastStructureMeshes.length = 0;
    window.__raycastStructuresDirty = true;
    window.__pathGridVersion = 0;
    window.__regionGridVersion = 0;
    window.minimapTerrainDirty = true;
    window.minimapBgDirty = true;
    window.__currentHorseStats = null;
    if (window.__activeSiegeTowers) window.__activeSiegeTowers.length = 0;
    if (typeof activeSiegeTowerCells !== "undefined") activeSiegeTowerCells.clear();
    if (typeof window.releaseAllPooledProjectiles === "function") window.releaseAllPooledProjectiles();
    if (typeof window.resetParticlePools === "function") window.resetParticlePools();
    if (window.__gameStateCache) {
        window.__gameStateCache._tick = -1;
        window.__gameStateCache.redKeep = null;
        window.__gameStateCache.blueKeep = null;
        window.__gameStateCache.redHouses.length = 0;
        window.__gameStateCache.blueHouses.length = 0;
        window.__gameStateCache.redBarracks.length = 0;
        window.__gameStateCache.blueBarracks.length = 0;
        window.__gameStateCache.stables.length = 0;
        window.__gameStateCache.plannedBuildings.length = 0;
        window.__gameStateCache.trees.length = 0;
        if (window.__gameStateCache.econBuildings) window.__gameStateCache.econBuildings.length = 0;
        if (window.__gameStateCache.loadhouses) window.__gameStateCache.loadhouses.length = 0;
        if (window.__gameStateCache.healthbarBuildings) window.__gameStateCache.healthbarBuildings.length = 0;
        for (let fi = 0; fi < ALL_FACTIONS.length; fi++) {
            const fac = ALL_FACTIONS[fi];
            if (window.__gameStateCache.keeps) window.__gameStateCache.keeps[fac] = null;
            if (window.__gameStateCache.houses && window.__gameStateCache.houses[fac]) window.__gameStateCache.houses[fac].length = 0;
            if (window.__gameStateCache.barracks && window.__gameStateCache.barracks[fac]) window.__gameStateCache.barracks[fac].length = 0;
            if (window.__gameStateCache.dropoffs && window.__gameStateCache.dropoffs[fac]) window.__gameStateCache.dropoffs[fac].length = 0;
            if (window.__gameStateCache.militaryDropoffs && window.__gameStateCache.militaryDropoffs[fac]) window.__gameStateCache.militaryDropoffs[fac].length = 0;
            if (window.__gameStateCache.allBarracks && window.__gameStateCache.allBarracks[fac]) window.__gameStateCache.allBarracks[fac].length = 0;
            if (window.__gameStateCache.markedForRepair && window.__gameStateCache.markedForRepair[fac]) window.__gameStateCache.markedForRepair[fac].length = 0;
        }
    }
}
window.resetPerformanceCaches = resetPerformanceCaches;

// --- 4-FACTION REGISTRY, TEAMS & MATCH CONFIGURATION ---
const ALL_FACTIONS = ["red", "orange", "blue", "purple"];
window.ALL_FACTIONS = ALL_FACTIONS;

const FACTION_META = {
    red:    { id: "red",    name: "Red",    team: 1, colorHex: 0xd32f2f, bannerHex: 0xb71c1c, cssHex: "#d32f2f", minimapBuildingHex: "#aa4444", minimapUnitHex: "#ff4444", bit: 1, shaderId: 1 },
    orange: { id: "orange", name: "Orange", team: 1, colorHex: 0xf57c00, bannerHex: 0xe65100, cssHex: "#f57c00", minimapBuildingHex: "#c66900", minimapUnitHex: "#ff9800", bit: 4, shaderId: 3 },
    blue:   { id: "blue",   name: "Blue",   team: 2, colorHex: 0x1976d2, bannerHex: 0x1565c0, cssHex: "#1976d2", minimapBuildingHex: "#4444aa", minimapUnitHex: "#4444ff", bit: 2, shaderId: 2 },
    purple: { id: "purple", name: "Purple", team: 2, colorHex: 0x7b1fa2, bannerHex: 0x4a148c, cssHex: "#7b1fa2", minimapBuildingHex: "#7b3fa2", minimapUnitHex: "#ba68c8", bit: 8, shaderId: 4 }
};
window.FACTION_META = FACTION_META;

function isValidFaction(f) {
    return Boolean(f && FACTION_META[f]);
}
function normalizeFaction(f) {
    return (f && FACTION_META[f]) ? f : "red";
}
function getFactionMeta(f) {
    return FACTION_META[normalizeFaction(f)];
}
function getFactionName(f) {
    return (f && FACTION_META[f]) ? FACTION_META[f].name : String(f || "Neutral");
}
function getFactionColorHex(f) {
    return (f && FACTION_META[f]) ? FACTION_META[f].colorHex : 0x757575;
}
function getFactionBannerColorHex(f) {
    return (f && FACTION_META[f]) ? FACTION_META[f].bannerHex : 0x616161;
}
function getFactionCssHex(f) {
    return (f && FACTION_META[f]) ? FACTION_META[f].cssHex : "#757575";
}
function getFactionBit(f) {
    return (f && FACTION_META[f]) ? FACTION_META[f].bit : 0;
}
function getFactionShaderId(f) {
    return (f && FACTION_META[f]) ? FACTION_META[f].shaderId : 0;
}

window.matchConfig = {
    mode: "1v1",
    slots: {
        red:    { faction: "red",    team: 1, controller: "human", botDifficulty: null,   eliminated: false },
        orange: { faction: "orange", team: 1, controller: "empty", botDifficulty: null,   eliminated: false },
        blue:   { faction: "blue",   team: 2, controller: "bot",   botDifficulty: "easy", eliminated: false },
        purple: { faction: "purple", team: 2, controller: "empty", botDifficulty: null,   eliminated: false }
    }
};
window.__mapPreviewIs2v2 = false;
window.__botCastleSpawnTiles = {};

function getFactionTeam(f) {
    if (!f || f === "neutral" || !FACTION_META[f]) return 0;
    const slot = window.matchConfig && window.matchConfig.slots && window.matchConfig.slots[f];
    return (slot && slot.team) ? slot.team : FACTION_META[f].team;
}
function areAllies(f1, f2) {
    if (!f1 || !f2 || f1 === "neutral" || f2 === "neutral") return false;
    const t1 = getFactionTeam(f1);
    return t1 > 0 && t1 === getFactionTeam(f2);
}
function areEnemies(f1, f2) {
    if (!f1 || !f2 || f1 === "neutral" || f2 === "neutral") return false;
    const t1 = getFactionTeam(f1);
    const t2 = getFactionTeam(f2);
    return t1 > 0 && t2 > 0 && t1 !== t2;
}
function getEnemyFactionMask(f) {
    if (!f || f === "neutral" || !FACTION_META[f]) return 15;
    let mask = 0;
    for (let i = 0; i < ALL_FACTIONS.length; i++) {
        const other = ALL_FACTIONS[i];
        if (areEnemies(f, other)) mask |= FACTION_META[other].bit;
    }
    return mask;
}
function getActiveFactions() {
    const slots = window.matchConfig && window.matchConfig.slots;
    if (!slots) return ["red", "blue"];
    const out = [];
    for (let i = 0; i < ALL_FACTIONS.length; i++) {
        const f = ALL_FACTIONS[i];
        if (slots[f] && slots[f].controller !== "empty") out.push(f);
    }
    return out;
}
function getAliveFactions() {
    const slots = window.matchConfig && window.matchConfig.slots;
    if (!slots) return ["red", "blue"];
    const out = [];
    for (let i = 0; i < ALL_FACTIONS.length; i++) {
        const f = ALL_FACTIONS[i];
        if (slots[f] && slots[f].controller !== "empty" && !slots[f].eliminated) out.push(f);
    }
    return out;
}
function isFactionActive(f) {
    const slot = window.matchConfig && window.matchConfig.slots && window.matchConfig.slots[f];
    return Boolean(slot && slot.controller !== "empty");
}
function isFactionEliminated(f) {
    const slot = window.matchConfig && window.matchConfig.slots && window.matchConfig.slots[f];
    return Boolean(!slot || slot.controller === "empty" || slot.eliminated);
}
function isBotFaction(f) {
    const slot = window.matchConfig && window.matchConfig.slots && window.matchConfig.slots[f];
    return Boolean(slot && slot.controller === "bot");
}
function getBotDifficulty(f) {
    const slot = window.matchConfig && window.matchConfig.slots && window.matchConfig.slots[f];
    return (slot && slot.controller === "bot") ? (slot.botDifficulty || "easy") : null;
}
function hasAnyWaveBots() {
    const alive = getAliveFactions();
    for (let i = 0; i < alive.length; i++) {
        const f = alive[i];
        if (isBotFaction(f) && getBotDifficulty(f) !== "test") return true;
    }
    return false;
}
function configureMatch1v1(diff) {
    const d = diff || "easy";
    const blueIsHuman = (d === "pvp");
    window.matchConfig = {
        mode: "1v1",
        slots: {
            red:    { faction: "red",    team: 1, controller: "human", botDifficulty: null, eliminated: false },
            orange: { faction: "orange", team: 1, controller: "empty", botDifficulty: null, eliminated: false },
            blue:   { faction: "blue",   team: 2, controller: blueIsHuman ? "human" : "bot", botDifficulty: blueIsHuman ? null : d, eliminated: false },
            purple: { faction: "purple", team: 2, controller: "empty", botDifficulty: null, eliminated: false }
        }
    };
}
function configureMatch2v2(slotSpecs) {
    const slots = {};
    for (let i = 0; i < ALL_FACTIONS.length; i++) {
        const f = ALL_FACTIONS[i];
        const spec = (slotSpecs && slotSpecs[f]) ? slotSpecs[f] : {};
        const controller = spec.controller || "empty";
        slots[f] = {
            faction: f,
            team: spec.team || FACTION_META[f].team,
            controller: controller,
            botDifficulty: controller === "bot" ? (spec.botDifficulty || "easy") : null,
            eliminated: false
        };
    }
    window.matchConfig = { mode: "2v2", slots: slots };
}
function getFactionKeep(fac) {
    if (!fac) return null;
    const gsc = window.__gameStateCache;
    if (gsc) {
        if (gsc.keeps && gsc.keeps[fac] !== undefined && gsc.keeps[fac] !== null) return gsc.keeps[fac];
        if (fac === "red" && gsc.redKeep) return gsc.redKeep;
        if (fac === "blue" && gsc.blueKeep) return gsc.blueKeep;
    }
    if (typeof entities !== "undefined") {
        for (let i = 0; i < entities.length; i++) {
            const e = entities[i];
            if (e.type === "keep" && e.faction === fac && !e.isPlanned && e.state !== "dead") return e;
        }
    }
    return null;
}

window.isValidFaction = isValidFaction;
window.normalizeFaction = normalizeFaction;
window.getFactionMeta = getFactionMeta;
window.getFactionName = getFactionName;
window.getFactionColorHex = getFactionColorHex;
window.getFactionBannerColorHex = getFactionBannerColorHex;
window.getFactionCssHex = getFactionCssHex;
window.getFactionBit = getFactionBit;
window.getFactionShaderId = getFactionShaderId;
window.getFactionTeam = getFactionTeam;
window.areAllies = areAllies;
window.areEnemies = areEnemies;
window.getEnemyFactionMask = getEnemyFactionMask;
window.getActiveFactions = getActiveFactions;
window.getAliveFactions = getAliveFactions;
window.isFactionActive = isFactionActive;
window.isFactionEliminated = isFactionEliminated;
window.isBotFaction = isBotFaction;
window.getBotDifficulty = getBotDifficulty;
window.hasAnyWaveBots = hasAnyWaveBots;
window.configureMatch1v1 = configureMatch1v1;
window.configureMatch2v2 = configureMatch2v2;
window.getFactionKeep = getFactionKeep;

// Resource Deposits on Map
const resourceDeposits = [];
// Local Viewer Faction & Per-Faction Economy State
let localFaction = "red";
window.localFaction = localFaction;

const STARTING_POOL_TEMPLATE = {
    "Spear": 5, "Pike": 5, "Halberd": 5, "Poleaxe": 5, "Axe": 5, "Sword": 5, "Mace": 5,
    "Short Bow": 5, "Longbow": 5, "Crossbow": 5,
    "cloth": 5, "leather": 5, "chain": 5, "plate": 5
};

function createResourceBucket(preset) {
    const base = {
        gold: 10000,
        food: 10000,
        wood: 10000,
        iron: 10000,
        stone: 10000,
        premium_food: 0,
        brew: 0,
        furniture: 0,
        gem: 0,
        fine_wares: 0
    };
    if (preset && typeof preset === "object") {
        for (let k in base) {
            if (preset[k] !== undefined) base[k] = Number(preset[k]) || 0;
        }
    }
    return base;
}

function createFactionState(preset) {
    return {
        resources: createResourceBucket(preset),
        startingPool: { ...STARTING_POOL_TEMPLATE },
        autoTradeSettings: {},
        workshopPreferences: {},
        armorLockState: false,
        foodTimer: 20.0,
        starvationTimer: 1.0
    };
}

const factionState = {
    red: createFactionState(),
    orange: createFactionState(),
    blue: createFactionState(),
    purple: createFactionState()
};
window.factionState = factionState;

let resources = factionState.red.resources;
let startingPool = factionState.red.startingPool;

function isEconomyFaction(faction) {
    if (!isValidFaction(faction)) return false;
    if (typeof window !== "undefined" && window.matchConfig && window.matchConfig.slots && window.matchConfig.slots[faction]) {
        const slot = window.matchConfig.slots[faction];
        if (slot.controller === "human") return true;
        if (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp" && window.matchConfig.mode === "1v1" && (faction === "red" || faction === "blue")) return true;
        return false;
    }
    return faction === "red" || (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp" && faction === "blue");
}

function getFactionState(faction) {
    return factionState[normalizeFaction(faction)];
}

function getFactionResources(faction) {
    return getFactionState(faction).resources;
}

function getFactionStartingPool(faction) {
    return getFactionState(faction).startingPool;
}

function syncLocalFactionAliases() {
    const fState = getFactionState(localFaction);
    resources = fState.resources;
    startingPool = fState.startingPool;
    window.localFaction = localFaction;
    window.autoTradeSettings = fState.autoTradeSettings;
    window.workshopPreferences = fState.workshopPreferences;
    window.armorLockState = fState.armorLockState;
    const lockBtn = typeof document !== "undefined" ? document.getElementById("btn-armor-lock") : null;
    if (lockBtn) {
        lockBtn.innerHTML = getIconSVG(fState.armorLockState ? "lock_closed" : "lock_open", "ui-icon");
    }
}

let _sharedHiddenHitboxMat = null;
function getSharedHiddenHitboxMaterial() {
    if (!_sharedHiddenHitboxMat) {
        _sharedHiddenHitboxMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ visible: false }));
    }
    return _sharedHiddenHitboxMat;
}
window.getSharedHiddenHitboxMaterial = getSharedHiddenHitboxMaterial;

function mergeStaticGeometries(parts) {
    if (!parts || parts.length === 0) return null;
    const bakedParts = [];
    let totalVerts = 0;
    const tmpMat4 = new THREE.Matrix4();
    const tmpNormMat3 = new THREE.Matrix3();
    const tmpVec = new THREE.Vector3();
    const tmpEuler = new THREE.Euler();
    const tmpQuat = new THREE.Quaternion();
    const tmpScale = new THREE.Vector3();
    const tmpPos = new THREE.Vector3();
    const tmpColor = new THREE.Color();

    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part || !part.geometry) continue;
        const srcGeo = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
        if (!srcGeo.attributes.normal) {
            if (part.geometry.index) {
                srcGeo.computeVertexNormals();
            } else {
                const cloneGeo = srcGeo.clone();
                cloneGeo.computeVertexNormals();
                // only needed if original didn't have normals
                part._tmpNormGeo = cloneGeo;
            }
        }
        const geo = part._tmpNormGeo || srcGeo;
        const posAttr = geo.attributes.position;
        if (!posAttr || posAttr.count === 0) {
            if (part.geometry.index) srcGeo.dispose();
            if (part._tmpNormGeo) { part._tmpNormGeo.dispose(); part._tmpNormGeo = null; }
            continue;
        }
        if (part.matrix) {
            tmpMat4.copy(part.matrix);
        } else {
            if (part.position) tmpPos.set(part.position[0] || 0, part.position[1] || 0, part.position[2] || 0);
            else tmpPos.set(0, 0, 0);
            if (part.rotation) tmpEuler.set(part.rotation[0] || 0, part.rotation[1] || 0, part.rotation[2] || 0);
            else tmpEuler.set(0, 0, 0);
            tmpQuat.setFromEuler(tmpEuler);
            if (part.scale) tmpScale.set(part.scale[0] !== undefined ? part.scale[0] : 1, part.scale[1] !== undefined ? part.scale[1] : 1, part.scale[2] !== undefined ? part.scale[2] : 1);
            else tmpScale.set(1, 1, 1);
            tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
        }
        tmpNormMat3.getNormalMatrix(tmpMat4);
        tmpColor.setHex(part.color !== undefined ? part.color : 0xffffff);
        bakedParts.push({
            geo,
            disposeTemp: !!(part.geometry.index || part._tmpNormGeo),
            mat4: tmpMat4.clone(),
            normMat3: tmpNormMat3.clone(),
            r: tmpColor.r,
            g: tmpColor.g,
            b: tmpColor.b
        });
        part._tmpNormGeo = null;
        totalVerts += posAttr.count;
    }

    if (totalVerts === 0) return null;
    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    let offset = 0;
    for (let i = 0; i < bakedParts.length; i++) {
        const bp = bakedParts[i];
        const pAttr = bp.geo.attributes.position;
        const nAttr = bp.geo.attributes.normal;
        const count = pAttr.count;
        for (let v = 0; v < count; v++) {
            tmpVec.fromBufferAttribute(pAttr, v).applyMatrix4(bp.mat4);
            const idx3 = (offset + v) * 3;
            positions[idx3] = tmpVec.x;
            positions[idx3 + 1] = tmpVec.y;
            positions[idx3 + 2] = tmpVec.z;
            if (nAttr) {
                tmpVec.fromBufferAttribute(nAttr, v).applyMatrix3(bp.normMat3).normalize();
                normals[idx3] = tmpVec.x;
                normals[idx3 + 1] = tmpVec.y;
                normals[idx3 + 2] = tmpVec.z;
            } else {
                normals[idx3] = 0;
                normals[idx3 + 1] = 1;
                normals[idx3 + 2] = 0;
            }
            colors[idx3] = bp.r;
            colors[idx3 + 1] = bp.g;
            colors[idx3 + 2] = bp.b;
        }
        offset += count;
        if (bp.disposeTemp) bp.geo.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return registerSharedGpuResource(merged);
}
window.mergeStaticGeometries = mergeStaticGeometries;

function setLocalFaction(faction) {
    localFaction = normalizeFaction(faction);
    syncLocalFactionAliases();
    if (typeof entities !== "undefined") {
        const ownMat = _getSharedSelRingMat("own");
        const allyMat = _getSharedSelRingMat("ally");
        const enemyMat = _getSharedSelRingMat("enemy");
        entities.forEach(ent => {
            if (ent && ent.selectionRing) {
                ent.selectionRing.material = (ent.faction === localFaction ? ownMat : (areAllies(ent.faction, localFaction) ? allyMat : enemyMat));
            }
        });
    }
}
window.setLocalFaction = setLocalFaction;

function setFactionResources(faction, preset) {
    const target = getFactionResources(faction);
    const next = createResourceBucket(preset);
    for (let k in next) {
        target[k] = next[k];
    }
}

function resetFactionStates(preset, startingGearCount) {
    const gearAmt = (startingGearCount !== undefined) ? startingGearCount : 5;
    ALL_FACTIONS.forEach(fac => {
        const st = factionState[fac];
        setFactionResources(fac, preset);
        for (let k in STARTING_POOL_TEMPLATE) {
            st.startingPool[k] = gearAmt;
        }
        st.autoTradeSettings = {};
        st.workshopPreferences = {};
        st.armorLockState = false;
        st.foodTimer = 20.0;
        st.starvationTimer = 1.0;
    });
    globalFoodTimer = 20.0;
    starvationTimer = 1.0;
    if (window.MatchStats) window.MatchStats.reset();
    syncLocalFactionAliases();
}
window.resetFactionStates = resetFactionStates;
// Selection State
let selectedEntities = [];
let controlGroups = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 0: [] };
let isDragging = false;
let attackGroundMode = false;
let helpMode = false;
let attackGroundIndicator = null;
let helpGroundIndicator = null;
let fightMoveIndicator = null;
let helpHoverIndicator = null;
let moveMarkersLine = null;
let rangeMarkersLine = null;
const dragStart = new THREE.Vector2();
const dragEnd = new THREE.Vector2();
let isRightDrag = false;
let rightDragPath = [];
let rightDragLine = null;
let rightDragTargetEntity = null;
let rightDragFightMove = false;
// Camera control State
let cameraOffset = new THREE.Vector3(0, 35, 25);
let cameraLookAt = new THREE.Vector3(0, 0, 0);
let customCameraAngle = 0.0;
let spacebarScrolled = false;
const keysPressed = {};
const panSpeed = 0.5;
let zoomFactor = 1.0;
// Placement State
let placementMode = null; // building type key
let placementGhost = null;
let buildingDragStart = null;
let buildingDragGhosts = [];
let buildingDragLinePoints = [];
let isBuildingDragging = false;
let wallTargetIndicator = null;
let enemyTargetIndicator = null;
// Fight Move Queue State
let isFightMoveQueued = false;
// Game state flags
let isGameOver = false;
let needsPathGridUpdate = false;
let needsRegionGridUpdate = false;
let currentCommandIndex = 0;
let soldierTrainingQueue = { "red": [], "orange": [], "blue": [], "purple": [] };
let siegeTrainingQueue = { "red": [], "orange": [], "blue": [], "purple": [] };
let gameWinner = null;
// Wall Drawing States
let wallDrawMode = null; // "freehand", "line", "box", "circle", "ramp", "gatehouse", "delete", or null
let wallDrawStart = null;
let wallGhosts = [];
let wallFreehandPath = [];

// Repair and Cancel Modes
let isRepairMode = false;
let isCancelMode = false;
let repairMarkerMaterial = null;

// Combat Indicators Settings (Miss: off by default, Damage: on by default)
let showMissIndicators = false;
let showDamageIndicators = true;
try {
    const _sm = localStorage.getItem("setting_miss_indicators");
    if (_sm !== null) showMissIndicators = (_sm === "on");
    const _sd = localStorage.getItem("setting_damage_indicators");
    if (_sd !== null) showDamageIndicators = (_sd !== "off");
} catch (_) {}
window.showMissIndicators = showMissIndicators;
window.showDamageIndicators = showDamageIndicators;

function getSharedRepairMarkerMaterial() {
    if (!repairMarkerMaterial) {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 64;
        const ctx = canvas.getContext("2d");
        ctx.beginPath();
        ctx.arc(32, 32, 28, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(46, 125, 50, 0.9)";
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        const texture = new THREE.CanvasTexture(canvas);
        drawIconToCanvas(ctx, "hammer", 14, 14, 36, 36, function() { texture.needsUpdate = true; });
        repairMarkerMaterial = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
        registerSharedGpuResource(texture);
        registerSharedGpuResource(repairMarkerMaterial);
    }
    return repairMarkerMaterial;
}

function getParentTowerIfTile(ent) {
    if (!ent || ent.type !== "tower_tile") return ent;
    if (ent.parentId) {
        const pt = getEntityById(ent.parentId);
        if (pt) return pt;
    }
    return entities.find(e => e.type === "tower" && ((e.childTiles && e.childTiles.includes(ent.id)) || Math.hypot(e.x - ent.x, e.z - ent.z) <= (e.radius || 2.0))) || ent;
}

let _sharedSelRingGeo = null;
let _sharedSelRingOwnMat = null;
let _sharedSelRingAllyMat = null;
let _sharedSelRingEnemyMat = null;
function _getSharedSelRingMat(relation) {
    if (relation === true || relation === "own") {
        if (!_sharedSelRingOwnMat) {
            _sharedSelRingOwnMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide }));
        }
        return _sharedSelRingOwnMat;
    }
    if (relation === "ally") {
        if (!_sharedSelRingAllyMat) {
            _sharedSelRingAllyMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0x00e5ff, side: THREE.DoubleSide }));
        }
        return _sharedSelRingAllyMat;
    }
    if (!_sharedSelRingEnemyMat) {
        _sharedSelRingEnemyMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xff0000, side: THREE.DoubleSide }));
    }
    return _sharedSelRingEnemyMat;
}

function ensureSelectionRing(entity) {
    if (!entity || !entity.mesh) return;
    if (entity.type === "tower_tile") return;
    if (entity.selectionRing && entity.mesh.children && entity.mesh.children.includes(entity.selectionRing)) return;
    const r = entity.type === "tower"
        ? Math.max(1.0, ((entity.dimX || (entity.radius ? entity.radius * 2 + 1 : 3)) / 2.0) + 0.3)
        : (entity.radius || 0.5);
    if (!_sharedSelRingGeo) {
        _sharedSelRingGeo = new THREE.RingGeometry(1.15, 1.3, 16);
        _sharedSelRingGeo.rotateX(-Math.PI / 2);
        registerSharedGpuResource(_sharedSelRingGeo);
    }
    const rel = entity.faction === localFaction ? "own" : (areAllies(entity.faction, localFaction) ? "ally" : "enemy");
    const ringMat = _getSharedSelRingMat(rel);
    entity.selectionRing = new THREE.Mesh(_sharedSelRingGeo, ringMat);
    entity.selectionRing.scale.set(r, 1, r);
    entity.selectionRing.visible = selectedEntities.includes(entity);
    entity.selectionRing.raycast = typeof _noopRaycast === "function" ? _noopRaycast : function() {};
    entity.selectionRing.position.y = 0.05;
    entity.mesh.add(entity.selectionRing);
}

function canStructureBeRepaired(ent, faction) {
    const ownerFac = faction || localFaction;
    if (!ent || ent.state === "dead" || ent.isPlanned || ent.faction !== ownerFac) return false;
    ent = getParentTowerIfTile(ent);
    if (ent.type === "tree" || ent.type === "iron" || ent.type === "stone" || ent.type === "gold") return false;
    const isStructure = isStructureEntity(ent) || ent.baseSpeed === 0;
    if (!isStructure) return false;
    const maxHp = ent.maxHealth || (BUILDING_TYPES[ent.type] ? BUILDING_TYPES[ent.type].maxHp : (ent.maxHp || 100));
    return (ent.health < maxHp);
}

function markStructureForRepair(ent, faction) {
    if (!ent || ent.state === "dead" || ent.isPlanned) return;
    ent = getParentTowerIfTile(ent);
    if (!canStructureBeRepaired(ent, faction || ent.faction)) return;
    ent.isMarkedForRepair = true;
    if (window.__gameStateCache && window.__gameStateCache.markedForRepair && isValidFaction(ent.faction)) {
        const arr = window.__gameStateCache.markedForRepair[ent.faction];
        if (arr && !arr.includes(ent)) arr.push(ent);
    }
    if (!ent.repairMarker && typeof scene !== "undefined" && scene) {
        const sprite = new THREE.Sprite(getSharedRepairMarkerMaterial());
        sprite.renderOrder = 999;
        const s = Math.max(1.2, Math.min(2.5, (ent.radius || 1.0) * 1.2));
        sprite.scale.set(s, s, 1);
        const y = (ent.y !== undefined ? ent.y : getTerrainHeight(ent.x, ent.z)) + (ent.height || 2.0) + 1.2;
        sprite.position.set(ent.x, y, ent.z);
        scene.add(sprite);
        ent.repairMarker = sprite;
    }
}

function unmarkStructureForRepair(ent) {
    if (!ent) return;
    ent = getParentTowerIfTile(ent);
    ent.isMarkedForRepair = false;
    if (ent.repairMarker) {
        if (typeof scene !== "undefined" && scene) scene.remove(ent.repairMarker);
        ent.repairMarker = null;
    }
    entities.forEach(p => {
        if (p.type === "peasant" && p.state === "repairing" && p.workerBuilding === ent) {
            p.workerBuilding = null;
            p.state = "wander";
            p.targetPosition = null;
            p.path = null;
            p.repairFraction = 0;
        }
    });
}

window.clearAllBlueprintsAndRepairs = function(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "clear_all_bp_rep" });
        return;
    }
    const ownerFac = faction || localFaction;
    let bpCount = 0;
    let repCount = 0;
    const planned = entities.filter(e => e.isPlanned && e.faction === ownerFac && e.state !== "dead");
    planned.forEach(b => {
        bpCount++;
        cancelPlannedBuilding(b.id, ownerFac);
    });
    const repairing = entities.filter(e => e.isMarkedForRepair && e.faction === ownerFac && e.state !== "dead");
    repairing.forEach(r => {
        repCount++;
        unmarkStructureForRepair(r);
    });
    if (ownerFac === localFaction) {
        showStatusLog(`Cleared all: ${bpCount} blueprint(s), ${repCount} repair order(s).`);
    }
};

// --- TERRAIN HEIGHT FUNCTION (2.5D) ---
const MOUNTAINS = [];
function generateTerrainHeightMap() {
    const cfg = getMapModeConfig();
    GameRNG.resetStream("terrain");
    MOUNTAINS.length = 0;
    const keepList = getActiveKeepCoordList();
    let attempts = 0;
    for (let i = 0; i < 3; i++) {
        attempts++;
        let mx = GameRNG.terrain.centered(cfg.mountainSpanX);
        let mz = GameRNG.terrain.centered(cfg.mountainSpanZ);
        let tooClose = false;
        if (attempts < 200) {
            for (let ki = 0; ki < keepList.length; ki++) {
                if (Math.hypot(mx - keepList[ki].x, mz - keepList[ki].z) < 40) {
                    tooClose = true;
                    break;
                }
            }
        }
        if (tooClose) {
            i--; continue;
        }
        const height = GameRNG.terrain.range(cfg.mountainMinH, cfg.mountainMaxH);
        const radius = GameRNG.terrain.range(cfg.mountainMinR, cfg.mountainMaxR);
        MOUNTAINS.push({ x: mx, z: mz, h: height, r: radius });
        MOUNTAINS.push({ x: -mx, z: -mz, h: height, r: radius });
    }
    for (let x = 0; x < MAP_WIDTH; x++) {
        for (let z = 0; z < MAP_HEIGHT; z++) {
            const cx = x - MAP_HALF_W;
            const cz = z - MAP_HALF_H;
            let noise = Math.sin(cx * 0.04) * Math.sin(cz * 0.04) * 2.0 + Math.cos(cx * 0.08) * 0.5;
            for (let i = 0; i < MOUNTAINS.length; i++) {
                const m = MOUNTAINS[i];
                const distSq = (cx - m.x)*(cx - m.x) + (cz - m.z)*(cz - m.z);
                noise += m.h * Math.exp(-distSq / (m.r * m.r));
            }
            TERRAIN_HEIGHT_MAP[z * MAP_WIDTH + x] = noise;
        }
    }
    let maxGrad = 0;
    for (let z = 0; z < MAP_MAX_Z; z++) {
        const row = z * MAP_WIDTH;
        for (let x = 0; x < MAP_MAX_X; x++) {
            const h00 = TERRAIN_HEIGHT_MAP[row + x];
            const gx = Math.abs(TERRAIN_HEIGHT_MAP[row + x + 1] - h00);
            const gz = Math.abs(TERRAIN_HEIGHT_MAP[row + MAP_WIDTH + x] - h00);
            const g = gx + gz;
            if (g > maxGrad) maxGrad = g;
        }
    }
    window.__terrainSafeForLoSShortcut = (0.2 * maxGrad < 0.72);
    window.minimapTerrainDirty = true;
    window.minimapBgDirty = true;
}
generateTerrainHeightMap();
function getTerrainHeightInt(ix, iz) {
    const cx = ix + MAP_HALF_W;
    const cz = iz + MAP_HALF_H;
    if (cx >= 0 && cx < MAP_MAX_X && cz >= 0 && cz < MAP_MAX_Z) {
        return TERRAIN_HEIGHT_MAP[cz * MAP_WIDTH + cx];
    }
    return getTerrainHeight(ix, iz);
}
function getTerrainHeight(x, z) {
    const cx = x + MAP_HALF_W;
    const cz = z + MAP_HALF_H;
    if (cx < 0 || cx >= MAP_MAX_X || cz < 0 || cz >= MAP_MAX_Z) {
        let noise = Math.sin(x * 0.04) * Math.sin(z * 0.04) * 2.0 + Math.cos(x * 0.08) * 0.5;
        for (let i = 0; i < MOUNTAINS.length; i++) {
            const m = MOUNTAINS[i];
            const distSq = (x - m.x)*(x - m.x) + (z - m.z)*(z - m.z);
            noise += m.h * Math.exp(-distSq / (m.r * m.r));
        }
        return noise;
    }
    const fx = Math.floor(cx);
    const fz = Math.floor(cz);
    const rx = cx - fx;
    const rz = cz - fz;
    const idx = fz * MAP_WIDTH + fx;
    const h00 = TERRAIN_HEIGHT_MAP[idx];
    const h10 = TERRAIN_HEIGHT_MAP[idx + 1];
    const h01 = TERRAIN_HEIGHT_MAP[idx + MAP_WIDTH];
    const h11 = TERRAIN_HEIGHT_MAP[idx + MAP_WIDTH + 1];
    const h0 = h00 * (1 - rx) + h10 * rx;
    const h1 = h01 * (1 - rx) + h11 * rx;
    return h0 * (1 - rz) + h1 * rz;
}
let gameFrameCount = 0;
let currentCollisionFrame = -1;
let cachedCollisionBuildings = [];
const _sharedFloorResult = { y: 0, onWall: false, isRamp: false, rampDx: 0, rampDz: 0, ejectX: null, ejectZ: null, onSiegeTower: false };
window.__activeSiegeTowers = [];
function getFloorHeight(unit, nextX, nextZ) {
    const terrainHeight = getTerrainHeight(nextX, nextZ);
    let floorHeight = terrainHeight;
    let onWall = false;
    let hasTowerElevatorOverhang = false;
    let onSiegeTower = false;
    let rampEntity = null;
    let ejectX = null;
    let ejectZ = null;

    if (buildingGridDirty) rebuildBuildingGrid();

    const tGX = Math.floor(nextX + MAP_HALF_W);
    const tGZ = Math.floor(nextZ + MAP_HALF_H);
    const localBuildings = (tGX >= 0 && tGX < MAP_WIDTH && tGZ >= 0 && tGZ < MAP_HEIGHT)
        ? floorTileGrid[tGZ * MAP_WIDTH + tGX]
        : buildingGrid[getSpatialCell(nextX, nextZ)];
    
    if (localBuildings && localBuildings.length > 0) {
        const colRad = unit.radius || 0.1;
        const unitGX = (unit && typeof pathGrid !== "undefined") ? Math.round(unit.x) + MAP_HALF_W : -1;
        const unitGZ = (unit && typeof pathGrid !== "undefined") ? Math.round(unit.z) + MAP_HALF_H : -1;
        const unitInPathBounds = (unitGX >= 0 && unitGX < MAP_WIDTH && unitGZ >= 0 && unitGZ < MAP_HEIGHT);
        const effColRad = Math.min(colRad, 0.4) * 1.5; // Increased to give leeway for units bumping on corners
        const effColRadSq = effColRad * effColRad;
        for (let bi = 0; bi < localBuildings.length; bi++) {
            const e = localBuildings[bi];
            if (e.isDead || e.state === "dead") continue;
            if (e.isPlanned && e.resourcesDelivered === 0) continue;
            if (e.type === "keep") {
                const absX = Math.abs(nextX - e.x);
                const absZ = Math.abs(nextZ - e.z);
                const pad = Math.min(colRad, 0.4) * 0.9;
                if (absX <= 2.5 + pad && absZ <= 2.5 + pad) {
                    if (unit.y >= e.y + e.height - 0.8 || (unit && unit.weapon === "Assassin")) {
                        if (e.y + e.height > floorHeight) {
                            floorHeight = e.y + e.height;
                            onWall = true;
                        }
                    }
                }
            } else if (e.type !== "farm" && e.type !== "mine" && e.type !== "tower") {
                const hw = (e.dimX !== undefined ? e.dimX : ((e.radius || 0.5) * 2)) / 2;
                const hd = (e.dimZ !== undefined ? e.dimZ : ((e.radius || 0.5) * 2)) / 2;
                
                if (nextX < e.x - hw - 1.0 || nextX > e.x + hw + 1.0 || nextZ < e.z - hd - 1.0 || nextZ > e.z + hd + 1.0) continue;
                
                const clampX = Math.max(e.x - hw, Math.min(nextX, e.x + hw));
                const clampZ = Math.max(e.z - hd, Math.min(nextZ, e.z + hd));
                const isInside = (clampX === nextX && clampZ === nextZ);
                const distSq = (nextX - clampX)**2 + (nextZ - clampZ)**2;
                const isTouching = isInside || distSq < effColRadSq;
                
                if (isTouching) {
                    let roofHeight = e.y + (e.type === "wall_column" && e.blocks && e.blocks.length > 0 ? e.blocks.length : (e.height || 2.0));
                    let currentIsRamp = false;
                    
                    if (e.isRamp && (!e.blocks || e.blocks.length === e.originalHeight)) {
                        const dot = (nextX - e.x) * e.rampDx + (nextZ - e.z) * e.rampDz;
                        const extraH = dot * Math.tan(e.rampSlope * Math.PI / 180);
                        roofHeight = e.y + e.exactHeight + extraH;
                        currentIsRamp = true;
                    }
                    
                    let maxStep = currentIsRamp ? 1.6 : 0.8;
                    if (unit && unit.weapon === "Assassin") maxStep = 999.0;
                    
                    if (unit.y >= roofHeight - maxStep) {
                        if (roofHeight > floorHeight) {
                            floorHeight = roofHeight;
                            if (e.type === "wall_column" || e.type === "gatehouse" || e.type === "keep" || e.type === "tower_tile") {
                                onWall = true;
                                if (currentIsRamp) rampEntity = e;
                                else rampEntity = null;
                            }
                        }
                    } else {
                        let shouldEject = true;
                        
                        if (e.type === "tower_tile" || e.type === "tower") {
                            if (unit.y > getTerrainHeight(unit.x, unit.z) + 0.5) shouldEject = false;
                            else if (unitInPathBounds) {
                                const unitSurfs = pathGrid[unitGZ * MAP_WIDTH + unitGX];
                                if (unitSurfs && unitSurfs.isWall) shouldEject = false;
                            }
                        }
                        
                        if ((e.type === "gatehouse" || e.type === "keep") && e.isOpen !== false) {
                            shouldEject = false;
                        }
                        if (shouldEject && isInside) {
                            const dLeft = nextX - (e.x - hw);
                            const dRight = (e.x + hw) - nextX;
                            const dTop = nextZ - (e.z - hd);
                            const dBottom = (e.z + hd) - nextZ;
                            const minDist = Math.min(dLeft, dRight, dTop, dBottom);
                            if (minDist > 0.15) {
                                if (minDist === dLeft) ejectX = e.x - hw - (colRad + 0.1);
                                else if (minDist === dRight) ejectX = e.x + hw + (colRad + 0.1);
                                else if (minDist === dTop) ejectZ = e.z - hd - (colRad + 0.1);
                                else ejectZ = e.z + hd + (colRad + 0.1);
                            }
                        } else if (!shouldEject && (isInside || distSq < 0.04) && (e.type === "tower_tile" || e.type === "gatehouse" || e.type === "keep")) {
                            if (unit.y > floorHeight) {
                                floorHeight = unit.y; // Sustains current altitude for elevators/passages
                                onWall = true;
                            }
                        } else if (!shouldEject && e.type === "tower_tile" && distSq < effColRadSq && unit.y > terrainHeight + 0.5) {
                            hasTowerElevatorOverhang = true;
                        }
                    }
                }
            }
        }
    }

    if (!onWall && hasTowerElevatorOverhang && unit.y > floorHeight) {
        floorHeight = unit.y;
        onWall = true;
    }

    if (!onWall && unit && unit.y !== undefined) {
        // Fallback for microscopic diagonal gaps between blocks (only for walls)
        const bx = Math.floor(nextX);
        const bz = Math.floor(nextZ);
        for (let _i = 0; _i < 4; _i++) {
            const cx = bx + (_i & 1);
            const cz = bz + (_i >> 1);
            if (cx >= -MAP_HALF_W && cx < MAP_HALF_W && cz >= -MAP_HALF_H && cz < MAP_HALF_H) {
                let surfs = pathGrid[(cz + MAP_HALF_H) * MAP_WIDTH + (cx + MAP_HALF_W)];
                if (surfs && surfs.length > 0 && surfs.isWall) {
                    if (Math.hypot(cx - nextX, cz - nextZ) <= 0.55) {
                        for (let i = 0; i < surfs.length; i++) {
                            if (surfs[i] > floorHeight && (unit.y === 10000 || Math.abs(surfs[i] - unit.y) <= 0.8)) {
                                floorHeight = surfs[i];
                                onWall = true;
                            }
                        }
                    }
                }
            }
        }
    }

    const activeSiegeTowers = window.__activeSiegeTowers;
    if (activeSiegeTowers && activeSiegeTowers.length > 0) {
        for (let i = 0; i < activeSiegeTowers.length; i++) {
            const st = activeSiegeTowers[i];
            if (st.type === "siege_tower" && st.state !== "dead" && !st.isPlanned) {
                if (Math.abs(nextX - st.x) > 2.0 || Math.abs(nextZ - st.z) > 2.0) continue;
                const rot = (st.rotationY !== undefined ? st.rotationY : (st.mesh ? st.mesh.rotation.y : 0));
                const relX = nextX - st.x;
                const relZ = nextZ - st.z;
                const cosR = Math.cos(-rot);
                const sinR = Math.sin(-rot);
                const localX = cosR * relX - sinR * relZ;
                const localZ = sinR * relX + cosR * relZ;
                if (Math.abs(localX) <= 1.05 && Math.abs(localZ) <= 1.25) {
                    const roofHeight = st.y + (st.height || 6.0);
                    if (unit && unit.y >= roofHeight - 1.2) {
                        if (roofHeight > floorHeight) {
                            floorHeight = roofHeight;
                            onWall = true;
                            onSiegeTower = true;
                            ejectX = null;
                            ejectZ = null;
                        }
                    }
                }
            }
        }
    }

    _sharedFloorResult.y = floorHeight;
    _sharedFloorResult.onWall = onWall;
    _sharedFloorResult.onSiegeTower = onSiegeTower;
    _sharedFloorResult.isRamp = !!rampEntity;
    _sharedFloorResult.rampDx = rampEntity ? rampEntity.rampDx : 0;
    _sharedFloorResult.rampDz = rampEntity ? rampEntity.rampDz : 0;
    _sharedFloorResult.ejectX = ejectX;
    _sharedFloorResult.ejectZ = ejectZ;
    return _sharedFloorResult;
}
