// --- SPATIAL HASH GRIDS ---
const SPATIAL_CELL_SIZE = 10;
const SPATIAL_WIDTH = Math.ceil(300 / SPATIAL_CELL_SIZE);
const SPATIAL_HEIGHT = Math.ceil(300 / SPATIAL_CELL_SIZE);
const unitGrid = new Array(SPATIAL_WIDTH * SPATIAL_HEIGHT).fill(null).map(() => []);
const buildingGrid = new Array(SPATIAL_WIDTH * SPATIAL_HEIGHT).fill(null).map(() => []);
const spatialGrid = new Array(SPATIAL_WIDTH * SPATIAL_HEIGHT).fill(null).map(() => []); // Used for trees and other static non-building objects
let buildingGridDirty = true; // Flag to rebuild buildingGrid when static objects change
function getSpatialCell(x, z) {
    const cx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((x + 150) / SPATIAL_CELL_SIZE)));
    const cz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((z + 150) / SPATIAL_CELL_SIZE)));
    return cz * SPATIAL_WIDTH + cx;
}
function clearUnitGrid() {
    for (let i = 0; i < unitGrid.length; i++) {
        unitGrid[i].length = 0;
    }
}
function rebuildBuildingGrid() {
    for (let i = 0; i < buildingGrid.length; i++) {
        buildingGrid[i].length = 0;
    }
    for (let i = 0; i < spatialGrid.length; i++) {
        spatialGrid[i].length = 0;
    }
    entities.forEach(e => {
        if (e.isDead || e.state === "dead") return;
        if (e.type === "wall_column" || e.type === "gatehouse" || e.type === "keep" || e.type === "tower" || e.type === "tower_tile" || e.type === "wall_ramp" ||
           (e.baseSpeed === 0 && e.type !== "tree" && e.type !== "iron" && e.type !== "stone" && e.type !== "gold")) {
            // Buildings can span multiple cells. Add them to all cells they intersect.
            const hw = (e.dimX !== undefined ? e.dimX : (e.radius ? e.radius * 2 : 1)) / 2;
            const hd = (e.dimZ !== undefined ? e.dimZ : (e.radius ? e.radius * 2 : 1)) / 2;
            const minCellX = Math.max(0, Math.floor((e.x - hw - 1.0 + 150) / SPATIAL_CELL_SIZE));
            const maxCellX = Math.min(SPATIAL_WIDTH - 1, Math.floor((e.x + hw + 1.0 + 150) / SPATIAL_CELL_SIZE));
            const minCellZ = Math.max(0, Math.floor((e.z - hd - 1.0 + 150) / SPATIAL_CELL_SIZE));
            const maxCellZ = Math.min(SPATIAL_HEIGHT - 1, Math.floor((e.z + hd + 1.0 + 150) / SPATIAL_CELL_SIZE));
            for (let cz = minCellZ; cz <= maxCellZ; cz++) {
                for (let cx = minCellX; cx <= maxCellX; cx++) {
                    buildingGrid[cz * SPATIAL_WIDTH + cx].push(e);
                }
            }
        } else if (e.type === "tree") {
            const minCellX = Math.max(0, Math.floor((e.x - 1.0 + 150) / SPATIAL_CELL_SIZE));
            const maxCellX = Math.min(SPATIAL_WIDTH - 1, Math.floor((e.x + 1.0 + 150) / SPATIAL_CELL_SIZE));
            const minCellZ = Math.max(0, Math.floor((e.z - 1.0 + 150) / SPATIAL_CELL_SIZE));
            const maxCellZ = Math.min(SPATIAL_HEIGHT - 1, Math.floor((e.z + 1.0 + 150) / SPATIAL_CELL_SIZE));
            for (let cz = minCellZ; cz <= maxCellZ; cz++) {
                for (let cx = minCellX; cx <= maxCellX; cx++) {
                    spatialGrid[cz * SPATIAL_WIDTH + cx].push(e);
                }
            }
        }
    });
    buildingGridDirty = false;
}
let nextEntityId = 1;
// Resource Deposits on Map
const resourceDeposits = [];
// Local Viewer Faction & Per-Faction Economy State ("red" vs "blue")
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
        gem: 0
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
    blue: createFactionState()
};
window.factionState = factionState;

let resources = factionState.red.resources;
let startingPool = factionState.red.startingPool;

function isEconomyFaction(faction) {
    return faction === "red" || (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp" && faction === "blue");
}

function getFactionState(faction) {
    return factionState[faction === "blue" ? "blue" : "red"];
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
        lockBtn.innerText = fState.armorLockState ? "\uD83D\uDD12" : "\uD83D\uDD13";
    }
}

function setLocalFaction(faction) {
    localFaction = (faction === "blue") ? "blue" : "red";
    syncLocalFactionAliases();
    if (typeof entities !== "undefined") {
        entities.forEach(ent => {
            if (ent && ent.selectionRing && ent.selectionRing.material) {
                ent.selectionRing.material.color.setHex(ent.faction === localFaction ? 0x00ff00 : 0xff0000);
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
    ["red", "blue"].forEach(fac => {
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
let soldierTrainingQueue = { "red": [], "blue": [] };
let siegeTrainingQueue = { "red": [], "blue": [] };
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
        ctx.font = "32px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("🔨", 32, 35);
        const texture = new THREE.CanvasTexture(canvas);
        repairMarkerMaterial = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
    }
    return repairMarkerMaterial;
}

function getParentTowerIfTile(ent) {
    if (!ent || ent.type !== "tower_tile") return ent;
    if (ent.parentId) {
        const pt = entities.find(e => e.id === ent.parentId);
        if (pt) return pt;
    }
    return entities.find(e => e.type === "tower" && ((e.childTiles && e.childTiles.includes(ent.id)) || Math.hypot(e.x - ent.x, e.z - ent.z) <= (e.radius || 2.0))) || ent;
}

function ensureSelectionRing(entity) {
    if (!entity || !entity.mesh) return;
    if (entity.type === "tower_tile") return;
    if (entity.selectionRing && entity.mesh.children && entity.mesh.children.includes(entity.selectionRing)) return;
    const r = entity.type === "tower"
        ? Math.max(1.0, ((entity.dimX || (entity.radius ? entity.radius * 2 + 1 : 3)) / 2.0) + 0.3)
        : (entity.radius || 0.5);
    const ringGeo = new THREE.RingGeometry(r * 1.15, r * 1.3, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
        color: entity.faction === localFaction ? 0x00ff00 : 0xff0000,
        side: THREE.DoubleSide,
        visible: selectedEntities.includes(entity)
    });
    entity.selectionRing = new THREE.Mesh(ringGeo, ringMat);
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

function markStructureForRepair(ent) {
    if (!ent || ent.state === "dead" || ent.isPlanned) return;
    ent = getParentTowerIfTile(ent);
    if (!canStructureBeRepaired(ent)) return;
    ent.isMarkedForRepair = true;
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
const TERRAIN_HEIGHT_MAP = new Float32Array(300 * 300);
function generateTerrainHeightMap() {
    GameRNG.resetStream("terrain");
    MOUNTAINS.length = 0;
    for (let i = 0; i < 3; i++) {
        let mx = GameRNG.terrain.centered(220);
        let mz = GameRNG.terrain.centered(220);
        if (Math.hypot(mx - (-80), mz - (-40)) < 40 || Math.hypot(mx - 80, mz - 40) < 40) {
            i--; continue;
        }
        const height = GameRNG.terrain.range(10, 16);
        const radius = GameRNG.terrain.range(15, 25);
        MOUNTAINS.push({ x: mx, z: mz, h: height, r: radius });
        MOUNTAINS.push({ x: -mx, z: -mz, h: height, r: radius });
    }
    for (let x = 0; x < 300; x++) {
        for (let z = 0; z < 300; z++) {
            const cx = x - 150;
            const cz = z - 150;
            let noise = Math.sin(cx * 0.04) * Math.sin(cz * 0.04) * 2.0 + Math.cos(cx * 0.08) * 0.5;
            for (let i = 0; i < MOUNTAINS.length; i++) {
                const m = MOUNTAINS[i];
                const distSq = (cx - m.x)*(cx - m.x) + (cz - m.z)*(cz - m.z);
                noise += m.h * Math.exp(-distSq / (m.r * m.r));
            }
            TERRAIN_HEIGHT_MAP[z * 300 + x] = noise;
        }
    }
}
generateTerrainHeightMap();
function getTerrainHeight(x, z) {
    const cx = x + 150;
    const cz = z + 150;
    if (cx < 0 || cx >= 299 || cz < 0 || cz >= 299) {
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
    const idx = fz * 300 + fx;
    const h00 = TERRAIN_HEIGHT_MAP[idx];
    const h10 = TERRAIN_HEIGHT_MAP[idx + 1];
    const h01 = TERRAIN_HEIGHT_MAP[idx + 300];
    const h11 = TERRAIN_HEIGHT_MAP[idx + 301];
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
    let floorHeight = getTerrainHeight(nextX, nextZ);
    let onWall = false;
    let onSiegeTower = false;
    let rampEntity = null;
    let ejectX = null;
    let ejectZ = null;

    if (buildingGridDirty) rebuildBuildingGrid();

    const cellIdx = getSpatialCell(nextX, nextZ);
    const localBuildings = buildingGrid[cellIdx];
    
    if (localBuildings) localBuildings.forEach(e => {
        if (e.isPlanned && e.resourcesDelivered === 0) return;
        const colRad = unit.radius || 0.1;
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
            
            if (nextX < e.x - hw - 1.0 || nextX > e.x + hw + 1.0 || nextZ < e.z - hd - 1.0 || nextZ > e.z + hd + 1.0) return;
            
            let isInside = false;
            let isTouching = false;
            let tDistSq = 0;
            const effColRad = Math.min(colRad, 0.4) * 1.5; // Increased to give leeway for units bumping on corners
            
            const clampX = Math.max(e.x - hw, Math.min(nextX, e.x + hw));
            const clampZ = Math.max(e.z - hd, Math.min(nextZ, e.z + hd));
            isInside = (clampX === nextX && clampZ === nextZ);
            const distSq = (nextX - clampX)**2 + (nextZ - clampZ)**2;
            isTouching = isInside || distSq < effColRad * effColRad;
            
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
                
                if (unit && typeof pathGrid !== "undefined") {
                    const unitGX = Math.round(unit.x) + 150;
                    const unitGZ = Math.round(unit.z) + 150;
                    if (unitGX >= 0 && unitGX < 300 && unitGZ >= 0 && unitGZ < 300) {
                        const unitSurfs = pathGrid[unitGZ * 300 + unitGX];
                        const gHeight = getTerrainHeight(unit.x, unit.z);
                        if (unit.y > gHeight + 0.5) {
                            // maxStep=999 hack removed, rely on elevators
                        }
                    }
                }
                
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
                        else if (typeof pathGrid !== "undefined") {
                            const unitGX = Math.round(unit.x) + 150;
                            const unitGZ = Math.round(unit.z) + 150;
                            if (unitGX >= 0 && unitGX < 300 && unitGZ >= 0 && unitGZ < 300) {
                                const unitSurfs = pathGrid[unitGZ * 300 + unitGX];
                                if (unitSurfs && unitSurfs.isWall) shouldEject = false;
                            }
                        }
                    }
                    
                    if ((e.type === "gatehouse" || e.type === "keep") && e.isOpen !== false) {
                        shouldEject = false;
                    }
                    if (shouldEject && isInside) {
                        if (e.type === "tower" && inCell) {
                            const dLeft = nextX - (inCell.x - 0.5);
                            const dRight = (inCell.x + 0.5) - nextX;
                            const dTop = nextZ - (inCell.z - 0.5);
                            const dBottom = (inCell.z + 0.5) - nextZ;
                            const minDist = Math.min(dLeft, dRight, dTop, dBottom);
                            if (minDist > 0.15) {
                                if (minDist === dLeft) ejectX = inCell.x - 0.5 - (colRad + 0.1);
                                else if (minDist === dRight) ejectX = inCell.x + 0.5 + (colRad + 0.1);
                                else if (minDist === dTop) ejectZ = inCell.z - 0.5 - (colRad + 0.1);
                                else ejectZ = inCell.z + 0.5 + (colRad + 0.1);
                            }
                        } else {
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
                        }
                    } else if (!shouldEject && (isInside || distSq < 0.04) && (e.type === "tower_tile" || e.type === "gatehouse" || e.type === "keep")) {
                        if (unit.y > floorHeight) {
                            floorHeight = unit.y; // Sustains current altitude for elevators/passages
                            onWall = true;
                        }
                    } else {
                        // (Comment obsolete: this block just sustains altitude, it doesn't hoist to roof)
                    }
                }
            }
        }
    });

    if (!onWall && unit && unit.y !== undefined) {
        // Fallback for microscopic diagonal gaps between blocks (only for walls)
        const bx = Math.floor(nextX);
        const bz = Math.floor(nextZ);
        for (let _i = 0; _i < 4; _i++) {
            const cx = bx + (_i % 2);
            const cz = bz + Math.floor(_i / 2);
            if (Math.hypot(cx - nextX, cz - nextZ) <= 0.55) {
                if (cx >= -150 && cx < 150 && cz >= -150 && cz < 150) {
                    let surfs = pathGrid[(cz + 150) * 300 + (cx + 150)];
                    if (surfs && surfs.length > 0 && surfs.isWall) {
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
                const rot = (st.mesh ? st.mesh.rotation.y : 0);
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
