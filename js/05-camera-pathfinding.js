// --- CAMERA FUNCTIONS ---
function updateCameraOffset() {
    const baseRadius = 43.0116; // sqrt(35^2 + 25^2)
    const defaultAngle = 0.9505; // atan2(35, 25)
    const verticalAngle = Math.PI / 2 - 0.01;
    const currentAngle = THREE.MathUtils.lerp(defaultAngle, verticalAngle, customCameraAngle);
    const horizontalAngle = Math.atan2(cameraOffset.x, cameraOffset.z);
    const radiusXZ = Math.cos(currentAngle) * baseRadius;
    cameraOffset.x = Math.sin(horizontalAngle) * radiusXZ;
    cameraOffset.y = Math.sin(currentAngle) * baseRadius;
    cameraOffset.z = Math.cos(horizontalAngle) * radiusXZ;
    updateCameraPosition();
}
function updateCameraPosition() {
    camera.position.copy(cameraLookAt).add(cameraOffset.clone().multiplyScalar(zoomFactor));
    const tHeight = getTerrainHeight(camera.position.x, camera.position.z);
    if (camera.position.y < tHeight + 1.5) {
        camera.position.y = tHeight + 1.5;
    }
    camera.lookAt(cameraLookAt);
}
// --- PATHFINDING ---
let pathGrid = [];
let clearanceGrid = new Uint8Array(0);
let rampGrid = new Uint8Array(0);
let regionGrid = new Uint16Array(0);
const keepRegions = new Set();
const keepRegionsByFaction = { red: new Set(), orange: new Set(), blue: new Set(), purple: new Set() };
function isRegionReachableForFaction(rId, faction) {
    if (rId === 0 || rId === 65535) return false;
    const fSet = faction && keepRegionsByFaction[faction];
    if (fSet && fSet.size > 0) return fSet.has(rId);
    return keepRegions.has(rId);
}
const keepFlowfields = { red: null, orange: null, blue: null, purple: null };
let hasRedKeepFlowfield = false;
function _ensureKeepFlowfieldSlot(fac) {
    if (!keepFlowfields[fac] || keepFlowfields[fac].integration.length !== MAP_CELLS) {
        keepFlowfields[fac] = {
            integration: new Uint16Array(MAP_CELLS),
            fx: new Float32Array(MAP_CELLS),
            fz: new Float32Array(MAP_CELLS),
            valid: false
        };
    }
    return keepFlowfields[fac];
}
function getKeepFlowfield(fac) {
    const key = fac === "redKeep" ? "red" : fac;
    return (key && keepFlowfields[key]) ? keepFlowfields[key] : null;
}
window.getKeepFlowfield = getKeepFlowfield;
class BinaryHeap {
    constructor(scoreFunction) {
        this.content = [];
        this.scoreFunction = scoreFunction;
    }
    push(element) {
        this.content.push(element);
        element.heapIndex = this.content.length - 1;
        this.bubbleUp(this.content.length - 1);
    }
    pop() {
        const result = this.content[0];
        const end = this.content.pop();
        if (this.content.length > 0) {
            this.content[0] = end;
            end.heapIndex = 0;
            this.sinkDown(0);
        }
        return result;
    }
    remove(node) {
        const i = node.heapIndex;
        if (this.content[i] !== node) return;
        const end = this.content.pop();
        if (i === this.content.length) return;
        this.content[i] = end;
        end.heapIndex = i;
        this.bubbleUp(i);
        this.sinkDown(i);
    }
    rescoreElement(node) {
        this.bubbleUp(node.heapIndex);
    }
    size() {
        return this.content.length;
    }
    bubbleUp(n) {
        const element = this.content[n];
        const score = this.scoreFunction(element);
        while (n > 0) {
            const parentN = Math.floor((n + 1) / 2) - 1;
            const parent = this.content[parentN];
            if (score >= this.scoreFunction(parent)) break;
            this.content[parentN] = element;
            element.heapIndex = parentN;
            this.content[n] = parent;
            parent.heapIndex = n;
            n = parentN;
        }
    }
    sinkDown(n) {
        const length = this.content.length;
        const element = this.content[n];
        const elemScore = this.scoreFunction(element);
        while (true) {
            const child2N = (n + 1) * 2;
            const child1N = child2N - 1;
            let swap = null;
            let child1Score;
            if (child1N < length) {
                const child1 = this.content[child1N];
                child1Score = this.scoreFunction(child1);
                if (child1Score < elemScore) swap = child1N;
            }
            if (child2N < length) {
                const child2 = this.content[child2N];
                const child2Score = this.scoreFunction(child2);
                if (child2Score < (swap == null ? elemScore : child1Score)) swap = child2N;
            }
            if (swap !== null) {
                this.content[n] = this.content[swap];
                this.content[swap].heapIndex = n;
                this.content[swap] = element;
                element.heapIndex = swap;
                n = swap;
            } else {
                break;
            }
        }
    }
}
const _REGION_DIRS_DX = [-1, 1, 0, 0, -1, 1, -1, 1, 0];
const _REGION_DIRS_DZ = [0, 0, -1, 1, -1, -1, 1, 1, 0];
let _regionVisitedSurfaces = new Uint8Array(0);
let _regionQueueX = new Int16Array(0);
let _regionQueueZ = new Int16Array(0);
let _regionQueueY = new Float64Array(0);
const _regionSingleSurf = [0];

let _flowQueueX = new Int16Array(0);
let _flowQueueZ = new Int16Array(0);
let _flowQueueY = new Float64Array(0);
const _FLOW_DIRS = [
    { dx: -1, dz: 0, cost: 10 }, { dx: 1, dz: 0, cost: 10 }, { dx: 0, dz: -1, cost: 10 }, { dx: 0, dz: 1, cost: 10 },
    { dx: -1, dz: -1, cost: 14 }, { dx: 1, dz: -1, cost: 14 }, { dx: -1, dz: 1, cost: 14 }, { dx: 1, dz: 1, cost: 14 }
];

let _losObstacleSAT = new Int32Array(0);
let _losSATPathVer = -1;
let _losSATBldgVer = -1;
const _losProbeUnit = { y: 10000, radius: 0.4 };
let activeSiegeTowerCells = new Map(); // st -> { idx, origSurfs, origRamp }

function reallocatePathfindingGrids() {
    pathGrid = new Array(MAP_CELLS).fill(null);
    clearanceGrid = new Uint8Array(MAP_CELLS);
    rampGrid = new Uint8Array(MAP_CELLS);
    regionGrid = new Uint16Array(MAP_CELLS);
    keepRegions.clear();
    for (let _kfi = 0; _kfi < ALL_FACTIONS.length; _kfi++) {
        const _kf = ALL_FACTIONS[_kfi];
        keepRegionsByFaction[_kf].clear();
        keepFlowfields[_kf] = null;
    }
    hasRedKeepFlowfield = false;
    _regionVisitedSurfaces = new Uint8Array(MAP_CELLS * 2);
    const qCap = MAP_CELLS * 4;
    _regionQueueX = new Int16Array(qCap);
    _regionQueueZ = new Int16Array(qCap);
    _regionQueueY = new Float64Array(qCap);
    _flowQueueX = new Int16Array(qCap);
    _flowQueueZ = new Int16Array(qCap);
    _flowQueueY = new Float64Array(qCap);
    _losObstacleSAT = new Int32Array(MAP_SAT_STRIDE * (MAP_HEIGHT + 1));
    _losSATPathVer = -1;
    _losSATBldgVer = -1;
    activeSiegeTowerCells.clear();
}
reallocatePathfindingGrids();
window.reallocatePathfindingGrids = reallocatePathfindingGrids;

function _ensureLosObstacleSAT() {
    if (buildingGridDirty) rebuildBuildingGrid();
    const pVer = window.__pathGridVersion || 0;
    const bVer = window.__buildingGridVersion || 0;
    if (_losSATPathVer === pVer && _losSATBldgVer === bVer) return;
    _losSATPathVer = pVer;
    _losSATBldgVer = bVer;
    for (let z = 0; z < MAP_HEIGHT; z++) {
        let rowSum = 0;
        const satRow = (z + 1) * MAP_SAT_STRIDE;
        const prevRow = z * MAP_SAT_STRIDE;
        const gRow = z * MAP_WIDTH;
        for (let x = 0; x < MAP_WIDTH; x++) {
            const idx = gRow + x;
            if (pathGrid[idx] !== null || (floorTileGrid[idx] && floorTileGrid[idx].length > 0)) {
                rowSum++;
            }
            _losObstacleSAT[satRow + x + 1] = _losObstacleSAT[prevRow + x + 1] + rowSum;
        }
    }
}

function _hasAnyObstacleInTileBox(x1, z1, x2, z2) {
    const minGX = Math.max(0, Math.floor(Math.min(x1, x2) + MAP_HALF_W) - 2);
    const maxGX = Math.min(MAP_MAX_X, Math.ceil(Math.max(x1, x2) + MAP_HALF_W) + 2);
    const minGZ = Math.max(0, Math.floor(Math.min(z1, z2) + MAP_HALF_H) - 2);
    const maxGZ = Math.min(MAP_MAX_Z, Math.ceil(Math.max(z1, z2) + MAP_HALF_H) + 2);
    if (minGX > maxGX || minGZ > maxGZ) return false;
    const xA = minGX;
    const xB = maxGX + 1;
    const zA = minGZ * MAP_SAT_STRIDE;
    const zB = (maxGZ + 1) * MAP_SAT_STRIDE;
    return (_losObstacleSAT[zB + xB] - _losObstacleSAT[zA + xB] - _losObstacleSAT[zB + xA] + _losObstacleSAT[zA + xA]) > 0;
}

function _isRegionDiagBlocked(cx, cz, cy) {
    const surfs = pathGrid[cz * MAP_WIDTH + cx];
    if (!surfs) {
        return Math.abs(getTerrainHeightInt(cx - MAP_HALF_W, cz - MAP_HALF_H) - cy) > 0.8;
    }
    for (let k = 0; k < surfs.length; k++) {
        if (Math.abs(surfs[k] - cy) <= 0.8) return false;
    }
    return true;
}

function updateRegionGrid() {
    window.__regionGridVersion = (window.__regionGridVersion || 0) + 1;
    regionGrid.fill(0);
    keepRegions.clear();
    for (let _kfi = 0; _kfi < ALL_FACTIONS.length; _kfi++) {
        keepRegionsByFaction[ALL_FACTIONS[_kfi]].clear();
    }
    
    _regionVisitedSurfaces.fill(0);
    
    let currentRegion = 1;

    for (let i = 0; i < MAP_CELLS; i++) {
        if (regionGrid[i] !== 0) continue;
        
        const sx = i % MAP_WIDTH;
        const sz = Math.floor(i / MAP_WIDTH);
        
        let sSurfs = pathGrid[sz * MAP_WIDTH + sx];
        if (sSurfs && (sSurfs.length === 0 || sSurfs.isBuilding)) {
            regionGrid[i] = 65535; // Impassable marker
            continue;
        }

        let sy = sSurfs ? sSurfs[0] : getTerrainHeightInt(sx - MAP_HALF_W, sz - MAP_HALF_H);

        _regionQueueX[0] = sx;
        _regionQueueZ[0] = sz;
        _regionQueueY[0] = sy;
        regionGrid[i] = currentRegion;
        _regionVisitedSurfaces[i * 2 + 0] = 1;
        let head = 0;
        let tail = 1;
        
        while (head < tail) {
            const currX = _regionQueueX[head];
            const currZ = _regionQueueZ[head];
            const currY = _regionQueueY[head];
            head++;
            const currIdx = currZ * MAP_WIDTH + currX;
            const isCurrRamp = rampGrid[currIdx];
            const currSurfs = pathGrid[currIdx];
            
            for (let d = 0; d < 9; d++) {
                const ddx = _REGION_DIRS_DX[d];
                const ddz = _REGION_DIRS_DZ[d];
                const nx = currX + ddx;
                const nz = currZ + ddz;
                
                if (nx < 0 || nx >= MAP_WIDTH || nz < 0 || nz >= MAP_HEIGHT) continue;
                const nIdx = nz * MAP_WIDTH + nx;
                
                let nSurfs = pathGrid[nIdx];
                if (nSurfs && nSurfs.length === 0) continue; 
                
                if (!nSurfs) {
                    _regionSingleSurf[0] = getTerrainHeightInt(nx - MAP_HALF_W, nz - MAP_HALF_H);
                    nSurfs = _regionSingleSurf;
                }
                let validStep = false;
                let targetY = 0;
                let targetS = 0;
                
                const isElevator = (ddx === 0 && ddz === 0);
                
                for (let s = 0; s < nSurfs.length; s++) {
                    if (isElevator) {
                        if (Math.abs(nSurfs[s] - currY) > 0.1) {
                            validStep = true;
                            targetY = nSurfs[s];
                            targetS = s;
                            break;
                        }
                    } else {
                        const isNextRamp = rampGrid[nIdx];
                        
                        let isValidRampDir = true;
                        if (isNextRamp && !isCurrRamp) {
                            if (isNextRamp === 1 && Math.abs(ddz) > 0) isValidRampDir = false;
                            if (isNextRamp === 2 && Math.abs(ddx) > 0) isValidRampDir = false;
                        } else if (!isNextRamp && isCurrRamp) {
                            if (isCurrRamp === 1 && Math.abs(ddz) > 0) isValidRampDir = false;
                            if (isCurrRamp === 2 && Math.abs(ddx) > 0) isValidRampDir = false;
                        }
                        
                        if (currSurfs && currSurfs.isTower && !currSurfs.isOpenGate && !pathGrid[nIdx]) {
                            let maxTowerY = -Infinity;
                            for (let ts = 0; ts < currSurfs.length; ts++) {
                                if (currSurfs[ts] > maxTowerY) maxTowerY = currSurfs[ts];
                            }
                            if (currY < maxTowerY - 0.1) continue;
                        }
                        let effectiveMaxJump = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : 0.8;
                        if (currSurfs && nSurfs) {
                            if ((currSurfs.isTower && nSurfs.isWall) || (currSurfs.isWall && nSurfs.isTower)) {
                                effectiveMaxJump = 999.0;
                            }
                        }
                        
                        if (isValidRampDir && Math.abs(nSurfs[s] - currY) <= effectiveMaxJump) {
                            validStep = true;
                            targetY = nSurfs[s];
                            targetS = s;
                            break;
                        }
                    }
                }
                
                if (!validStep) continue;
                
                if (_regionVisitedSurfaces[nIdx * 2 + targetS] === 1) continue;
                
                if (ddx !== 0 && ddz !== 0) {
                    const b1 = _isRegionDiagBlocked(nx, currZ, currY);
                    const b2 = _isRegionDiagBlocked(currX, nz, currY);
                    
                    const isWallJump = currY > getTerrainHeightInt(currX - MAP_HALF_W, currZ - MAP_HALF_H) + 0.5 && targetY > getTerrainHeightInt(nx - MAP_HALF_W, nz - MAP_HALF_H) + 0.5;
                    if ((b1 || b2) && !isWallJump) continue;
                }
                
                regionGrid[nIdx] = currentRegion;
                _regionVisitedSurfaces[nIdx * 2 + targetS] = 1;
                _regionQueueX[tail] = nx;
                _regionQueueZ[tail] = nz;
                _regionQueueY[tail] = targetY;
                tail++;
            }
        }
        currentRegion++;
    }

    for (let i = 0; i < entities.length; i++) {
        const k = entities[i];
        if (k.type !== "keep" || k.state === "dead" || k.isPlanned) continue;
        const r = (k.radius || 0.5) + 1.0;
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
            const px = Math.max(0, Math.min(MAP_MAX_X, Math.round(k.x + Math.cos(angle) * r) + MAP_HALF_W));
            const pz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(k.z + Math.sin(angle) * r) + MAP_HALF_H));
            const rId = regionGrid[pz * MAP_WIDTH + px];
            if (rId !== 0 && rId !== 65535) {
                keepRegions.add(rId);
                if (keepRegionsByFaction[k.faction]) keepRegionsByFaction[k.faction].add(rId);
            }
        }
    }
    if (typeof hasAnyWaveBots === "function" ? hasAnyWaveBots() : (typeof gameDifficulty === "undefined" || (gameDifficulty !== "pvp" && gameDifficulty !== "test"))) {
        updateKeepFlowfield();
    } else {
        for (let _kfi = 0; _kfi < ALL_FACTIONS.length; _kfi++) {
            if (keepFlowfields[ALL_FACTIONS[_kfi]]) keepFlowfields[ALL_FACTIONS[_kfi]].valid = false;
        }
        hasRedKeepFlowfield = false;
    }
}

function _buildSingleKeepFlowfield(targetFac) {
    const keepEnt = (typeof getFactionKeep === "function") ? getFactionKeep(targetFac) : null;
    if (!keepEnt) {
        if (keepFlowfields[targetFac]) keepFlowfields[targetFac].valid = false;
        return;
    }
    const slot = _ensureKeepFlowfieldSlot(targetFac);
    const integration = slot.integration;
    const fxArr = slot.fx;
    const fzArr = slot.fz;
    integration.fill(65535);
    fxArr.fill(0);
    fzArr.fill(0);

    let head = 0;
    let tail = 0;

    const kx = Math.max(0, Math.min(MAP_MAX_X, Math.round(keepEnt.x) + MAP_HALF_W));
    const kz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(keepEnt.z) + MAP_HALF_H));
    const ky = keepEnt.y !== undefined ? keepEnt.y : getTerrainHeight(keepEnt.x, keepEnt.z);

    // Seed perimeter cells of target Keep as distance 0
    for (let ox = -4; ox <= 4; ox++) {
        for (let oz = -4; oz <= 4; oz++) {
            const gx = kx + ox;
            const gz = kz + oz;
            if (gx < 0 || gx >= MAP_WIDTH || gz < 0 || gz >= MAP_HEIGHT) continue;
            const dCenter = Math.hypot(ox, oz);
            if (dCenter >= 2.0 && dCenter <= 4.5) {
                const gIdx = gz * MAP_WIDTH + gx;
                const surfs = pathGrid[gIdx];
                if (!surfs || (!surfs.isBuilding || surfs.isWall || surfs.isOpenGate)) {
                    const y = surfs ? surfs[0] : getTerrainHeightInt(gx - MAP_HALF_W, gz - MAP_HALF_H);
                    if (Math.abs(y - ky) <= 2.5) {
                        integration[gIdx] = 0;
                        _flowQueueX[tail] = gx;
                        _flowQueueZ[tail] = gz;
                        _flowQueueY[tail] = y;
                        tail++;
                    }
                }
            }
        }
    }

    if (tail === 0) {
        const gIdx = kz * MAP_WIDTH + kx;
        integration[gIdx] = 0;
        _flowQueueX[tail] = kx;
        _flowQueueZ[tail] = kz;
        _flowQueueY[tail] = ky;
        tail++;
    }

    const dirs = _FLOW_DIRS;
    let maxIters = Math.max(95000, MAP_CELLS * 2);
    while (head < tail && --maxIters > 0) {
        const cx = _flowQueueX[head];
        const cz = _flowQueueZ[head];
        const cy = _flowQueueY[head];
        const cIdx = cz * MAP_WIDTH + cx;
        const cCost = integration[cIdx];
        head++;

        for (let d = 0; d < 8; d++) {
            const nx = cx + dirs[d].dx;
            const nz = cz + dirs[d].dz;
            if (nx < 0 || nx >= MAP_WIDTH || nz < 0 || nz >= MAP_HEIGHT) continue;
            const nIdx = nz * MAP_WIDTH + nx;

            const nCost = cCost + dirs[d].cost;
            if (nCost >= integration[nIdx]) continue;

            let nSurfs = pathGrid[nIdx];
            if (nSurfs && (nSurfs.length === 0 || (nSurfs.isBuilding && !nSurfs.isWall && !nSurfs.isOpenGate))) continue;

            const targetY = nSurfs ? nSurfs[0] : getTerrainHeightInt(nx - MAP_HALF_W, nz - MAP_HALF_H);

            const isNextRamp = rampGrid[nIdx];
            const isCurrRamp = rampGrid[cIdx];
            let isValidRampDir = true;
            if (isNextRamp && !isCurrRamp) {
                if (isNextRamp === 1 && Math.abs(dirs[d].dz) > 0) isValidRampDir = false;
                if (isNextRamp === 2 && Math.abs(dirs[d].dx) > 0) isValidRampDir = false;
            } else if (!isNextRamp && isCurrRamp) {
                if (isCurrRamp === 1 && Math.abs(dirs[d].dz) > 0) isValidRampDir = false;
                if (isCurrRamp === 2 && Math.abs(dirs[d].dx) > 0) isValidRampDir = false;
            }
            if (!isValidRampDir) continue;

            const effectiveMaxJump = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : 0.8;
            if (Math.abs(targetY - cy) > effectiveMaxJump) continue;

            if (dirs[d].dx !== 0 && dirs[d].dz !== 0) {
                const s1 = pathGrid[cz * MAP_WIDTH + nx];
                const s2 = pathGrid[nz * MAP_WIDTH + cx];
                if ((s1 && (s1.length === 0 || (s1.isBuilding && !s1.isWall && !s1.isOpenGate))) ||
                    (s2 && (s2.length === 0 || (s2.isBuilding && !s2.isWall && !s2.isOpenGate)))) {
                    continue;
                }
            }

            integration[nIdx] = nCost;
            _flowQueueX[tail] = nx;
            _flowQueueZ[tail] = nz;
            _flowQueueY[tail] = targetY;
            tail++;
        }
    }

    for (let z = 0; z < MAP_HEIGHT; z++) {
        for (let x = 0; x < MAP_WIDTH; x++) {
            const idx = z * MAP_WIDTH + x;
            const cCost = integration[idx];
            if (cCost === 65535 || cCost === 0) continue;

            let minCost = cCost;
            let bestDx = 0;
            let bestDz = 0;

            for (let d = 0; d < 8; d++) {
                const nx = x + dirs[d].dx;
                const nz = z + dirs[d].dz;
                if (nx < 0 || nx >= MAP_WIDTH || nz < 0 || nz >= MAP_HEIGHT) continue;
                const nCost = integration[nz * MAP_WIDTH + nx];
                if (nCost < minCost) {
                    minCost = nCost;
                    bestDx = dirs[d].dx;
                    bestDz = dirs[d].dz;
                }
            }

            if (bestDx !== 0 || bestDz !== 0) {
                const len = Math.hypot(bestDx, bestDz);
                fxArr[idx] = bestDx / len;
                fzArr[idx] = bestDz / len;
            }
        }
    }

    slot.valid = true;
}

function updateKeepFlowfield(onlyFac) {
    try {
        if (onlyFac && isValidFaction(onlyFac)) {
            _buildSingleKeepFlowfield(onlyFac);
        } else {
            const alive = (typeof getAliveFactions === "function") ? getAliveFactions() : ["red", "blue"];
            const waveBots = alive.filter(f => typeof isBotFaction === "function" && isBotFaction(f) && getBotDifficulty(f) !== "test");
            for (let i = 0; i < alive.length; i++) {
                const targetFac = alive[i];
                let needed = false;
                for (let bi = 0; bi < waveBots.length; bi++) {
                    if (areEnemies(waveBots[bi], targetFac)) { needed = true; break; }
                }
                if (needed) {
                    _buildSingleKeepFlowfield(targetFac);
                } else if (keepFlowfields[targetFac]) {
                    keepFlowfields[targetFac].valid = false;
                }
            }
        }
        hasRedKeepFlowfield = Boolean(keepFlowfields.red && keepFlowfields.red.valid);
    } catch (err) {
        console.error("updateKeepFlowfield error:", err);
    }
}
function updatePathGrid() {
    window.__pathGridVersion = (window.__pathGridVersion || 0) + 1;
    pathGrid.fill(null);
    rampGrid.fill(0);
    for (let oi = 0; oi < entities.length; oi++) {
        const e = entities[oi];
        if (!((e.baseSpeed === 0 && e.type !== "farm" && e.type !== "mine") || e.type === "tree" || e.type === "iron" || e.type === "stone" || e.type === "gold")) continue;
        if (e.state === "dead" || e.isSimHidden || (!e.mesh && e.type !== "tree") || e.isPlanned) continue;
        const hw = (e.dimX || 1) / 2;
        const hd = (e.dimZ || 1) / 2;
        if (e.type !== "wall_column" && e.type !== "gatehouse" && e.type !== "tower" && e.type !== "wall_ramp" && e.type !== "tower_tile") {
            const isBuilding = e.type !== "tree" && e.type !== "iron" && e.type !== "stone" && e.type !== "gold";
            if (isBuilding) {
                // Buildings use box collision
                const bHwX = (e.dimX !== undefined ? e.dimX : ((e.radius || 0.5) * 2)) / 2;
                const bHwZ = (e.dimZ !== undefined ? e.dimZ : ((e.radius || 0.5) * 2)) / 2;
                const hwX = bHwX;
                const hwZ = bHwZ;
                const minX = Math.max(0, Math.floor(e.x - hwX + MAP_HALF_W));
                const maxX = Math.min(MAP_MAX_X, Math.ceil(e.x + hwX + MAP_HALF_W));
                const minZ = Math.max(0, Math.floor(e.z - hwZ + MAP_HALF_H));
                const maxZ = Math.min(MAP_MAX_Z, Math.ceil(e.z + hwZ + MAP_HALF_H));
                for (let x = minX; x <= maxX; x++) {
                    for (let z = minZ; z <= maxZ; z++) {
                        const cx = x - MAP_HALF_W;
                        const cz = z - MAP_HALF_H;
                        let inBounds = false;
                        if (e.type === "keep") {
                            const rdx = cx - Math.round(e.x);
                            const rdz = cz - Math.round(e.z);
                            inBounds = Math.abs(rdx) <= 1 && Math.abs(rdz) <= 1; // 3x3 core
                            if (Math.abs(rdx) === 2 && Math.abs(rdz) === 0) inBounds = true;
                            if (Math.abs(rdx) === 0 && Math.abs(rdz) === 2) inBounds = true;
                        } else {
                            inBounds = Math.abs(cx - e.x) <= hwX && Math.abs(cz - e.z) <= hwZ;
                        }
                        if (inBounds) {
                            if (e.type === "keep") {
                                const dx = cx - Math.round(e.x);
                                const dz = cz - Math.round(e.z);
                                const isFlipped = (Math.abs((e.rotationY !== undefined ? e.rotationY : (e.mesh ? e.mesh.rotation.y : 0)) - Math.PI) < 0.1);
                                const redDx = isFlipped ? -2 : 2;
                                const roofHeight = e.y + e.height;
                                const idx = z * MAP_WIDTH + x;
                                if (dx === redDx && dz === 0 && e.isOpen !== false) {
                                    pathGrid[idx] = [ getTerrainHeight(cx, cz), roofHeight ];
                                    pathGrid[idx].isBuilding = true;
                                    pathGrid[idx].isWall = true;
                                    pathGrid[idx].isKeep = true;
                                    rampGrid[idx] = 3;
                                } else {
                                    pathGrid[idx] = [ roofHeight ];
                                    pathGrid[idx].isBuilding = true;
                                    pathGrid[idx].isWall = true;
                                    pathGrid[idx].isKeep = true;
                                }
                            } else {
                                const idx = z * MAP_WIDTH + x;
                                pathGrid[idx] = [ e.y + (e.height || 2.0) ];
                                pathGrid[idx].isBuilding = true;
                            }
                        }
                    }
                }
            } else {
                if (e.type === "tree") {
                    // Decouple organic visual placement from pathing grid by snapping collision to single nearest grid cell
                    const px = Math.round(e.x) + MAP_HALF_W;
                    const pz = Math.round(e.z) + MAP_HALF_H;
                    if (px >= 0 && px < MAP_WIDTH && pz >= 0 && pz < MAP_HEIGHT) {
                        pathGrid[pz * MAP_WIDTH + px] = []; // Blocked completely
                        pathGrid[pz * MAP_WIDTH + px].isTree = true;
                    }
                } else {
                    // Other natural resources use cylinder collision
                    const r = (e.radius || 0.5) + 0.45;
                    const minX = Math.max(0, Math.floor(e.x - r + MAP_HALF_W));
                    const maxX = Math.min(MAP_MAX_X, Math.ceil(e.x + r + MAP_HALF_W));
                    const minZ = Math.max(0, Math.floor(e.z - r + MAP_HALF_H));
                    const maxZ = Math.min(MAP_MAX_Z, Math.ceil(e.z + r + MAP_HALF_H));
                    for (let x = minX; x <= maxX; x++) {
                        for (let z = minZ; z <= maxZ; z++) {
                            const cx = x - MAP_HALF_W;
                            const cz = z - MAP_HALF_H;
                            if (Math.hypot(cx - e.x, cz - e.z) < r) {
                                pathGrid[z * MAP_WIDTH + x] = []; // Blocked completely
                            }
                        }
                    }
                }
            }
        } else {
            if (e.type === "tower") {
                continue; // parent tower has no collision, child tiles handle it
            }
            const minX = Math.max(0, Math.round(e.x - hw + 0.01 + MAP_HALF_W));
            const maxX = Math.min(MAP_MAX_X, Math.round(e.x + hw - 0.01 + MAP_HALF_W));
            const minZ = Math.max(0, Math.round(e.z - hd + 0.01 + MAP_HALF_H));
            const maxZ = Math.min(MAP_MAX_Z, Math.round(e.z + hd - 0.01 + MAP_HALF_H));
            for (let x = minX; x <= maxX; x++) {
                for (let z = minZ; z <= maxZ; z++) {
                    const cx = x - MAP_HALF_W;
                    const cz = z - MAP_HALF_H;
                    let roofHeight = e.y + (e.type === "wall_column" && e.blocks && e.blocks.length > 0 ? e.blocks.length : e.height);
                    if (e.isRamp && (!e.blocks || e.blocks.length === e.originalHeight)) {
                        const dot = (cx - e.x) * e.rampDx + (cz - e.z) * e.rampDz;
                        const extraH = dot * Math.tan(e.rampSlope * Math.PI / 180);
                        roofHeight = e.y + e.exactHeight + extraH;
                        rampGrid[z * MAP_WIDTH + x] = Math.abs(e.rampDx) > 0.5 ? 1 : 2;
                    }
                    const idx = z * MAP_WIDTH + x;
                    let currentSurfs = pathGrid[idx] || [];
                    if ((e.type === "gatehouse" || e.type === "keep") && e.isOpen !== false) {
                        let groundY = getTerrainHeight(cx, cz);
                        if (!currentSurfs.includes(groundY)) currentSurfs.push(groundY);
                        if (!currentSurfs.includes(roofHeight)) currentSurfs.push(roofHeight);
                        for (let y = 2.0; y < e.height; y += 1.0) {
                            let nodeY = e.y + y;
                            if (!currentSurfs.includes(nodeY)) currentSurfs.push(nodeY);
                        }
                        rampGrid[idx] = 3;
                        currentSurfs.isOpenGate = true;
                        if (e.type === "gatehouse") currentSurfs.isTower = true;
                    } else if (e.type === "keep") {
                        if (!currentSurfs.includes(roofHeight)) currentSurfs.push(roofHeight);
                        currentSurfs.isOpenGate = false;
                    } else if (e.type === "gatehouse") {
                        if (!currentSurfs.includes(roofHeight)) currentSurfs.push(roofHeight);
                        currentSurfs.isOpenGate = false;
                        currentSurfs.isTower = true;
                    } else if (e.type === "tower_tile") {
                        if (!currentSurfs.includes(roofHeight)) currentSurfs.push(roofHeight);
                        for (let y = 2.0; y < e.height; y += 1.0) {
                            let nodeY = e.y + y;
                            if (!currentSurfs.includes(nodeY)) currentSurfs.push(nodeY);
                        }
                        rampGrid[idx] = 3;
                        currentSurfs.isTower = true;
                    } else {
                        if (!currentSurfs.includes(roofHeight)) currentSurfs.push(roofHeight);
                    }
                    currentSurfs.isBuilding = true;
                    currentSurfs.isWall = true;
                    pathGrid[idx] = currentSurfs;
                }
            }
        }
    }

    for (let z = 0; z < MAP_HEIGHT; z++) {
        for (let x = 0; x < MAP_WIDTH; x++) {
            const idx = z * MAP_WIDTH + x;
            const cell = pathGrid[idx];
            if (cell && (cell.length === 0 || (cell.isBuilding && !cell.isOpenGate) || cell.isTree)) {
                clearanceGrid[idx] = 0;
            } else {
                let minC = 255;
                if (x > 0) minC = Math.min(minC, clearanceGrid[idx - 1] + 1);
                if (z > 0) minC = Math.min(minC, clearanceGrid[idx - MAP_WIDTH] + 1);
                if (x > 0 && z > 0) minC = Math.min(minC, clearanceGrid[idx - MAP_WIDTH - 1] + 1);
                if (x < MAP_MAX_X && z > 0) minC = Math.min(minC, clearanceGrid[idx - MAP_WIDTH + 1] + 1);
                clearanceGrid[idx] = minC;
            }
        }
    }
    for (let z = MAP_MAX_Z; z >= 0; z--) {
        for (let x = MAP_MAX_X; x >= 0; x--) {
            const idx = z * MAP_WIDTH + x;
            let minC = clearanceGrid[idx];
            if (x < MAP_MAX_X) minC = Math.min(minC, clearanceGrid[idx + 1] + 1);
            if (z < MAP_MAX_Z) minC = Math.min(minC, clearanceGrid[idx + MAP_WIDTH] + 1);
            if (x < MAP_MAX_X && z < MAP_MAX_Z) minC = Math.min(minC, clearanceGrid[idx + MAP_WIDTH + 1] + 1);
            if (x > 0 && z < MAP_MAX_Z) minC = Math.min(minC, clearanceGrid[idx + MAP_WIDTH - 1] + 1);
            clearanceGrid[idx] = minC;
        }
    }
    updateSiegeTowersPathing(true);
}

function getSiegeTowerPassengers(st) {
    if (!st || st.state === "dead") return [];
    const roofY = st.y + (st.height || 6.0);
    const rot = st.rotationY !== undefined ? st.rotationY : (st.mesh ? st.mesh.rotation.y : (st.rotation || 0));
    const cosR = Math.cos(-rot);
    const sinR = Math.sin(-rot);
    const passengers = [];
    const allUnits = (window.__activeUnits || entities);
    for (let i = 0; i < allUnits.length; i++) {
        const u = allUnits[i];
        if (u === st || u.state === "dead" || !u.mesh) continue;
        if (Math.abs(u.y - roofY) <= 1.2 && Math.abs(u.x - st.x) <= 2.0 && Math.abs(u.z - st.z) <= 2.0) {
            const relX = u.x - st.x;
            const relZ = u.z - st.z;
            const localX = cosR * relX - sinR * relZ;
            const localZ = sinR * relX + cosR * relZ;
            if (Math.abs(localX) <= 1.05 && Math.abs(localZ) <= 1.25) {
                passengers.push(u);
            }
        }
    }
    return passengers;
}

function updateSiegeTowersPathing(forceFullRefresh = false) {
    if (typeof pathGrid === "undefined" || typeof rampGrid === "undefined") return;
    const towerUnits = window.__activeSiegeTowers || [];
    if (towerUnits.length === 0 && activeSiegeTowerCells.size === 0) return;
    
    // 1. Clean up towers that died, were disbanded, or moved
    for (const [st, data] of activeSiegeTowerCells.entries()) {
        const currentGx = Math.round(st.x) + MAP_HALF_W;
        const currentGz = Math.round(st.z) + MAP_HALF_H;
        const currentIdx = currentGz * MAP_WIDTH + currentGx;
        if (forceFullRefresh || st.isDead || st.state === "dead" || data.idx !== currentIdx) {
            if (data.idx >= 0 && data.idx < MAP_CELLS) {
                pathGrid[data.idx] = data.origSurfs;
                rampGrid[data.idx] = data.origRamp;
            }
            activeSiegeTowerCells.delete(st);
        }
    }

    // 2. Register active siege towers
    towerUnits.forEach(st => {
        const gx = Math.round(st.x) + MAP_HALF_W;
        const gz = Math.round(st.z) + MAP_HALF_H;
        if (gx < 0 || gx >= MAP_WIDTH || gz < 0 || gz >= MAP_HEIGHT) return;
        const idx = gz * MAP_WIDTH + gx;
        
        if (!activeSiegeTowerCells.has(st) || forceFullRefresh) {
            const origSurfs = pathGrid[idx];
            const origRamp = rampGrid[idx];
            activeSiegeTowerCells.set(st, { idx, origSurfs, origRamp });
        }
        
        const cellGroundY = getTerrainHeight(gx - MAP_HALF_W, gz - MAP_HALF_H);
        const roofHeight = st.y + (st.height || 6.0);
        let surfs = [ cellGroundY, roofHeight ];
        if (Math.abs(st.y - cellGroundY) > 0.1 && !surfs.includes(st.y)) {
            surfs.push(st.y);
        }
        for (let y = 2.0; y < roofHeight; y += 1.0) {
            surfs.push(st.y + y);
        }
        
        // Query 8 neighbors for adjacent walls/gatehouses/towers
        let adjacentWallRoofY = null;
        let hasAdjacentWall = false;
        const dirs = [ [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1] ];
        for (let d of dirs) {
            const nx = gx + d[0];
            const nz = gz + d[1];
            if (nx >= 0 && nx < MAP_WIDTH && nz >= 0 && nz < MAP_HEIGHT) {
                const nIdx = nz * MAP_WIDTH + nx;
                const nSurfs = pathGrid[nIdx];
                if (nSurfs && (nSurfs.isWall || nSurfs.isTower)) {
                    hasAdjacentWall = true;
                    const maxNY = Math.max(...nSurfs);
                    if (adjacentWallRoofY === null || maxNY > adjacentWallRoofY) {
                        adjacentWallRoofY = maxNY;
                    }
                }
            }
        }
        
        if (adjacentWallRoofY !== null && !surfs.includes(adjacentWallRoofY)) {
            surfs.push(adjacentWallRoofY);
        }
        st.hasAdjacentWall = hasAdjacentWall;
        
        // Control drawbridge / gangplank visual
        if (st.mesh) {
            const plank = st.mesh.getObjectByName("gangplank");
            if (plank) {
                const isMoving = (st.state === "moving" || st.state === "attacking") && st.targetPosition;
                const targetRot = (hasAdjacentWall || !isMoving) ? 1.4 : 0.0;
                plank.rotation.x += (targetRot - plank.rotation.x) * 0.15;
            }
        }
        
        surfs.isOpenGate = true;
        surfs.isTower = true;
        surfs.isWall = true;
        surfs.isBuilding = true;
        surfs.isSiegeTower = true;
        surfs.siegeTower = st;
        pathGrid[idx] = surfs;
        rampGrid[idx] = 3;
    });
}
function smoothPath(path, unit) {
    if (path.length <= 2) return path;
    const smoothed = [path[0]];
    let currentIdx = 0;
    while (currentIdx < path.length - 1) {
        let furthestVisible = currentIdx + 1;
        for (let i = currentIdx + 2; i < Math.min(path.length, currentIdx + 15); i++) {
            let containsElevator = false;
            for (let j = currentIdx; j < i; j++) {
                if (Math.abs(path[j+1].y - path[j].y) >= 0.8) {
                    containsElevator = true;
                    break;
                }
            }
            if (containsElevator) break;
            
            if (hasLineOfSight(path[currentIdx], path[i], unit)) {
                furthestVisible = i;
            }
        }
        smoothed.push(path[furthestVisible]);
        currentIdx = furthestVisible;
    }
    return smoothed;
}
function hasLineOfSight(p1, p2, unit) {
    if (p1.y !== undefined && p2.y !== undefined && Math.abs(p1.y - p2.y) > 0.8) return false;
    if (window.__terrainSafeForLoSShortcut && (!window.__activeSiegeTowers || window.__activeSiegeTowers.length === 0)) {
        const bMinX = -(MAP_HALF_W - 2), bMaxX = MAP_HALF_W - 2;
        const bMinZ = -(MAP_HALF_H - 2), bMaxZ = MAP_HALF_H - 2;
        if (p1.x >= bMinX && p1.x < bMaxX && p1.z >= bMinZ && p1.z < bMaxZ && p2.x >= bMinX && p2.x < bMaxX && p2.z >= bMinZ && p2.z < bMaxZ) {
            _ensureLosObstacleSAT();
            if (!_hasAnyObstacleInTileBox(p1.x, p1.z, p2.x, p2.z)) {
                const ty1 = getTerrainHeight(p1.x, p1.z);
                const ty2 = getTerrainHeight(p2.x, p2.z);
                if ((p1.y === undefined || Math.abs(p1.y - ty1) < 0.05) && (p2.y === undefined || Math.abs(p2.y - ty2) < 0.05)) {
                    return true;
                }
            }
        }
    }
    const isAssassin = unit && unit.weapon === "Assassin";
    const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(1, Math.ceil(dist * 5));
    let lastY = p1.y;
    _losProbeUnit.radius = unit ? unit.radius : 0.4;
    for (let i = 1; i < steps; i++) {
        const cx = p1.x + (p2.x - p1.x) * (i / steps);
        const cz = p1.z + (p2.z - p1.z) * (i / steps);
        const fX = Math.round(cx - 0.4) + MAP_HALF_W;
        const cX2 = Math.round(cx + 0.4) + MAP_HALF_W;
        const fZ = Math.round(cz - 0.4) + MAP_HALF_H;
        const cZ2 = Math.round(cz + 0.4) + MAP_HALF_H;
        for (let x = fX; x <= cX2; x++) {
            for (let z = fZ; z <= cZ2; z++) {
                if (x >= 0 && x < MAP_WIDTH && z >= 0 && z < MAP_HEIGHT) {
                    let surfs = pathGrid[z * MAP_WIDTH + x];
                    if (surfs && surfs.length === 0) {
                        if (!(isAssassin && surfs.isTree)) return false;
                    } else if (surfs && surfs.isBuilding && !surfs.isWall) {
                        return false;
                    } // Blocked by a solid building
                }
            }
        }
        let floorData = getFloorHeight(_losProbeUnit, cx, cz);
        let sy = floorData.y;
        
        if (lastY < 1.5) {
            const idxX = Math.round(cx) + MAP_HALF_W;
            const idxZ = Math.round(cz) + MAP_HALF_H;
            if (idxX >= 0 && idxX < MAP_WIDTH && idxZ >= 0 && idxZ < MAP_HEIGHT) {
                const surfs = pathGrid[idxZ * MAP_WIDTH + idxX];
                if (surfs && surfs.isOpenGate) sy = lastY;
            }
        }

        if (floorData.isRamp) {
            const dx = p2.x - p1.x;
            const dz = p2.z - p1.z;
            const rDist = Math.hypot(dx, dz);
            if (rDist > 0) {
                const dot = Math.abs((dx / rDist) * floorData.rampDx + (dz / rDist) * floorData.rampDz);
                if (dot < 0.999) {
                    return false; // Cannot string-pull across the side of a ramp
                }
            }
        }
        if (Math.abs(sy - lastY) > 0.8) {
            return false;
        }
        lastY = sy;
    }
    return true;
}
function hasMeleeLineOfSight(p1, p2) {
    if (p1 && p2 && p1.y !== undefined && p2.y !== undefined) {
        if (Math.abs(p2.y - p1.y) > 2.0) return false;
    }
    if (window.__terrainSafeForLoSShortcut && (!window.__activeSiegeTowers || window.__activeSiegeTowers.length === 0)) {
        const bMinX = -(MAP_HALF_W - 2), bMaxX = MAP_HALF_W - 2;
        const bMinZ = -(MAP_HALF_H - 2), bMaxZ = MAP_HALF_H - 2;
        if (p1.x >= bMinX && p1.x < bMaxX && p1.z >= bMinZ && p1.z < bMaxZ && p2.x >= bMinX && p2.x < bMaxX && p2.z >= bMinZ && p2.z < bMaxZ) {
            _ensureLosObstacleSAT();
            if (!_hasAnyObstacleInTileBox(p1.x, p1.z, p2.x, p2.z)) {
                const ty1 = getTerrainHeight(p1.x, p1.z);
                const ty2 = getTerrainHeight(p2.x, p2.z);
                if ((p1.y === undefined || Math.abs(p1.y - ty1) < 0.05) && (p2.y === undefined || Math.abs(p2.y - ty2) < 0.05)) {
                    return true;
                }
            }
        }
    }
    const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(1, Math.ceil(dist * 5));
    let lastY = p1.y;
    _losProbeUnit.radius = p1.radius || 0.4;
    for (let i = 1; i < steps; i++) {
        const cx = p1.x + (p2.x - p1.x) * (i / steps);
        const cz = p1.z + (p2.z - p1.z) * (i / steps);
        let floorData = getFloorHeight(_losProbeUnit, cx, cz);
        let sy = floorData.y;
        
        if (lastY < 1.5) {
            const idxX = Math.round(cx) + MAP_HALF_W;
            const idxZ = Math.round(cz) + MAP_HALF_H;
            if (idxX >= 0 && idxX < MAP_WIDTH && idxZ >= 0 && idxZ < MAP_HEIGHT) {
                const surfs = pathGrid[idxZ * MAP_WIDTH + idxX];
                if (surfs && surfs.isOpenGate) sy = lastY;
            }
        }

        if (Math.abs(sy - lastY) > 0.8) {
            let thw, thd;
            if (p2.dimX !== undefined) {
                thw = p2.dimX / 2;
                thd = p2.dimZ / 2;
            } else {
                thw = p2.radius || 0.5;
                thd = p2.radius || 0.5;
            }
            // Add margin to ignore corners of buildings the target or attacker is leaning against
            const isInsideTarget = Math.abs(cx - p2.x) <= (thw + 0.8) && Math.abs(cz - p2.z) <= (thd + 0.8);
            let ahw = p1.radius || 0.5;
            let ahd = p1.radius || 0.5;
            const isInsideAttacker = Math.abs(cx - p1.x) <= (ahw + 0.8) && Math.abs(cz - p1.z) <= (ahd + 0.8);
            if (!isInsideTarget && !isInsideAttacker) {
                return false;
            }
        }
        lastY = sy;
    }
    return true;
}
function hasProjectileLoS(attacker, target) {
    const startY = attacker.y + (attacker.height || 1.0) * 0.7;
    const endY = target.y + (target.height || 1.0) * 0.6;
    const dist = Math.hypot(target.x - attacker.x, target.z - attacker.z);
    if (dist === 0) return true;
    const steps = Math.max(2, Math.ceil(dist * 3));
    if (buildingGridDirty) rebuildBuildingGrid();
    _losProbeUnit.radius = 0.1;
    for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const cx = attacker.x + (target.x - attacker.x) * t;
        const cz = attacker.z + (target.z - attacker.z) * t;
        const cy = startY + (endY - startY) * t;
        let floorData = getFloorHeight(_losProbeUnit, cx, cz);
        let blockHeight = floorData.y;
        const fX = Math.round(cx);
        const fZ = Math.round(cz);
        const gx = fX + MAP_HALF_W;
        const gz = fZ + MAP_HALF_H;
        let wall = null;
        if (gx >= 0 && gx < MAP_WIDTH && gz >= 0 && gz < MAP_HEIGHT) {
            const cachedWall = crenBlockerGrid[gz * MAP_WIDTH + gx];
            if (cachedWall && !cachedWall.isDead) {
                wall = cachedWall;
            } else if (cachedWall && cachedWall.isDead) {
                const cellIdx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor(gx / SPATIAL_CELL_SIZE))) + Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor(gz / SPATIAL_CELL_SIZE))) * SPATIAL_WIDTH;
                const localBuildings = buildingGrid[cellIdx];
                if (localBuildings) {
                    const tileKey = gz * MAP_WIDTH + gx;
                    for (let b = 0; b < localBuildings.length; b++) {
                        const e = localBuildings[b];
                        if (!e.isDead) {
                            if (e.type === "wall_column" && e.isCrenulated && e.x === fX && e.z === fZ) {
                                wall = e;
                                break;
                            }
                            if (e.type === "tower" && e._crenTileSet && e._crenTileSet.has(tileKey)) {
                                wall = e;
                                break;
                            }
                        }
                    }
                }
            }
        } else {
            const cellIdx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((fX + MAP_HALF_W) / SPATIAL_CELL_SIZE))) + Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((fZ + MAP_HALF_H) / SPATIAL_CELL_SIZE))) * SPATIAL_WIDTH;
            const localBuildings = buildingGrid[cellIdx];
            if (localBuildings) {
                const tileKey = (fZ + MAP_HALF_H) * MAP_WIDTH + (fX + MAP_HALF_W);
                for (let b = 0; b < localBuildings.length; b++) {
                    const e = localBuildings[b];
                    if (!e.isDead) {
                        if (e.type === "wall_column" && e.isCrenulated && e.x === fX && e.z === fZ) {
                            wall = e;
                            break;
                        }
                        if (e.type === "tower" && (e._crenTileSet ? e._crenTileSet.has(tileKey) : (e.footprint && e.footprint.some(p => p.x === fX && p.z === fZ && p.isCren)))) {
                            wall = e;
                            break;
                        }
                    }
                }
            }
        }
        if (wall) {
            const actualH = wall.y + (wall.blocks ? wall.blocks.length : wall.height);
            blockHeight = Math.max(blockHeight, actualH + 1.0);
        }
        if (blockHeight > cy) {
            return false;
        }
    }
    return true;
}
function getUncrowdedNearbySpot(targetPos, unit, activeUnits) {
    if (!targetPos || targetPos.x === undefined || targetPos.z === undefined) return null;
    const tx = Math.round(targetPos.x);
    const tz = Math.round(targetPos.z);
    let nearbyUnits = [];
    if (activeUnits) {
        for (let i = 0; i < activeUnits.length; i++) {
            const u = activeUnits[i];
            if (!u.isSimHidden && !u.isPhasing && u !== unit && u.x !== undefined && u.z !== undefined && Math.hypot(u.x - tx, u.z - tz) < 15) {
                nearbyUnits.push(u);
            }
        }
    } else {
        // Fallback if activeUnits not provided
        for (let i = 0; i < entities.length; i++) {
            const u = entities[i];
            if (u && !u.isSimHidden && u !== unit && u.baseSpeed > 0 && !u.isDead && u.x !== undefined && u.z !== undefined && Math.hypot(u.x - tx, u.z - tz) < 15) {
                nearbyUnits.push(u);
            }
        }
    }
    const queue = [{x: tx, z: tz, dist: 0}];
    const visited = new Set([`${tx},${tz}`]);
    let iterations = 0;
    while (queue.length > 0) {
        iterations++;
        if (iterations > 300) return null; // Safe guard against freeze
        const curr = queue.shift();
        if (curr.dist > 0) {
            let crowdCount = 0;
            for (let i = 0; i < nearbyUnits.length; i++) {
                const u = nearbyUnits[i];
                if (Math.hypot(u.x - curr.x, u.z - curr.z) < 1.5) {
                    crowdCount++;
                }
            }
            if (crowdCount < 3) {
                const fHeight = getFloorHeight(unit, curr.x, curr.z);
                return new THREE.Vector3(curr.x, fHeight ? fHeight.y : 0, curr.z);
            }
        }
        if (curr.dist >= 3) continue; // Limit radius to 3 tiles (max ~49 tiles checked)
        const neighbors = [
            {dx: 1, dz: 0}, {dx: -1, dz: 0},
            {dx: 0, dz: 1}, {dx: 0, dz: -1}
        ];
        for (const n of neighbors) {
            const nx = curr.x + n.dx;
            const nz = curr.z + n.dz;
            if (nx < -MAP_HALF_W || nx >= MAP_HALF_W || nz < -MAP_HALF_H || nz >= MAP_HALF_H) continue;
            const key = `${nx},${nz}`;
            if (!visited.has(key)) {
                visited.add(key);
                const nFloor = getFloorHeight(unit, nx, nz);
                const currFloor = getFloorHeight(unit, curr.x, curr.z);
                if (nFloor && currFloor && Math.abs(nFloor.y - currFloor.y) <= 0.8) {
                    queue.push({x: nx, z: nz, dist: curr.dist + 1});
                }
            }
        }
    }
    return null;
}
const _ASTAR_DX = [0, 0, -1, 1, -1, 1, -1, 1, 0];
const _ASTAR_DZ = [-1, 1, 0, 0, -1, -1, 1, 1, 0];
const _ASTAR_COST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414, 0.5];
const _astarSingleSurf = [0];

function _isAstarDiagCornerBlocked(cx, cz, cy, isCurrRamp, isAssassinUnit) {
    const cIdx = (cz + MAP_HALF_H) * MAP_WIDTH + (cx + MAP_HALF_W);
    const surfs = pathGrid[cIdx];
    if (surfs && surfs.length === 0) return true;
    const cRamp = rampGrid[cIdx];
    const jumpUp = isAssassinUnit ? 999 : ((isCurrRamp === 1 || isCurrRamp === 2 || cRamp === 1 || cRamp === 2) ? 1.6 : 0.8);
    const jumpDown = isAssassinUnit ? 999 : ((isCurrRamp === 1 || isCurrRamp === 2 || cRamp === 1 || cRamp === 2) ? 1.6 : 1.2);
    if (!surfs) {
        const ty = getTerrainHeightInt(cx, cz);
        return !((ty - cy) <= jumpUp && (cy - ty) <= jumpDown);
    }
    for (let k = 0; k < surfs.length; k++) {
        const y = surfs[k];
        if ((y - cy) <= jumpUp && (cy - y) <= jumpDown) return false;
    }
    return true;
}

const _ASTAR_POOL_CAP = 131072;
const _ASTAR_HASH_CAP = 262144;
const _ASTAR_HASH_MASK = _ASTAR_HASH_CAP - 1;
const _astarX = new Int16Array(_ASTAR_POOL_CAP);
const _astarZ = new Int16Array(_ASTAR_POOL_CAP);
const _astarY = new Float64Array(_ASTAR_POOL_CAP);
const _astarG = new Float64Array(_ASTAR_POOL_CAP);
const _astarF = new Float64Array(_ASTAR_POOL_CAP);
const _astarParent = new Int32Array(_ASTAR_POOL_CAP);
const _astarClosed = new Uint8Array(_ASTAR_POOL_CAP);
const _astarHeapIdx = new Int32Array(_ASTAR_POOL_CAP);
const _astarHeap = new Int32Array(_ASTAR_POOL_CAP);
const _astarHashKeys = new Float64Array(_ASTAR_HASH_CAP);
const _astarHashNode = new Int32Array(_ASTAR_HASH_CAP);
const _astarHashStamp = new Uint32Array(_ASTAR_HASH_CAP);
let _astarSearchGen = 0;
let _astarHeapLen = 0;
let _astarPoolLen = 0;

function _astarHeapSwap(aPos, bPos) {
    const aNode = _astarHeap[aPos];
    const bNode = _astarHeap[bPos];
    _astarHeap[aPos] = bNode;
    _astarHeap[bPos] = aNode;
    _astarHeapIdx[bNode] = aPos;
    _astarHeapIdx[aNode] = bPos;
}

function _astarHeapBubbleUp(n) {
    const element = _astarHeap[n];
    const score = _astarF[element];
    while (n > 0) {
        const parentN = ((n + 1) >> 1) - 1;
        const parent = _astarHeap[parentN];
        if (score >= _astarF[parent]) break;
        _astarHeap[parentN] = element;
        _astarHeapIdx[element] = parentN;
        _astarHeap[n] = parent;
        _astarHeapIdx[parent] = n;
        n = parentN;
    }
}

function _astarHeapSinkDown(n) {
    const length = _astarHeapLen;
    const element = _astarHeap[n];
    const elemScore = _astarF[element];
    while (true) {
        const child2N = (n + 1) << 1;
        const child1N = child2N - 1;
        let swap = -1;
        let child1Score = 0;
        if (child1N < length) {
            const child1 = _astarHeap[child1N];
            child1Score = _astarF[child1];
            if (child1Score < elemScore) swap = child1N;
        }
        if (child2N < length) {
            const child2 = _astarHeap[child2N];
            const child2Score = _astarF[child2];
            if (child2Score < (swap === -1 ? elemScore : child1Score)) swap = child2N;
        }
        if (swap !== -1) {
            const swapNode = _astarHeap[swap];
            _astarHeap[n] = swapNode;
            _astarHeapIdx[swapNode] = n;
            _astarHeap[swap] = element;
            _astarHeapIdx[element] = swap;
            n = swap;
        } else {
            break;
        }
    }
}

function _astarHeapPush(nodeIdx) {
    const pos = _astarHeapLen++;
    _astarHeap[pos] = nodeIdx;
    _astarHeapIdx[nodeIdx] = pos;
    _astarHeapBubbleUp(pos);
}

function _astarHeapPop() {
    const result = _astarHeap[0];
    const end = _astarHeap[--_astarHeapLen];
    if (_astarHeapLen > 0) {
        _astarHeap[0] = end;
        _astarHeapIdx[end] = 0;
        _astarHeapSinkDown(0);
    }
    return result;
}

function _astarFindOrInsertNode(key, nx, ny, nz, createIfMissing) {
    let slot = (Math.imul(key | 0, 2654435761) >>> 0) & _ASTAR_HASH_MASK;
    while (_astarHashStamp[slot] === _astarSearchGen) {
        if (_astarHashKeys[slot] === key) {
            return _astarHashNode[slot];
        }
        slot = (slot + 1) & _ASTAR_HASH_MASK;
    }
    if (!createIfMissing || _astarPoolLen >= _ASTAR_POOL_CAP) return -1;
    const nodeIdx = _astarPoolLen++;
    _astarHashStamp[slot] = _astarSearchGen;
    _astarHashKeys[slot] = key;
    _astarHashNode[slot] = nodeIdx;
    _astarX[nodeIdx] = nx;
    _astarY[nodeIdx] = ny;
    _astarZ[nodeIdx] = nz;
    _astarClosed[nodeIdx] = 0;
    _astarParent[nodeIdx] = -1;
    return nodeIdx;
}

function findPath(unit, targetPos, targetRadius = 0) {
    if (unit) unit.pathBudgetExhausted = false;
    const isAssassin = unit && unit.weapon === "Assassin";
    let sx = Math.max(-MAP_HALF_W, Math.min(MAP_HALF_W - 1, Math.round(unit.x)));
    let sz = Math.max(-MAP_HALF_H, Math.min(MAP_HALF_H - 1, Math.round(unit.z)));
    let ex = Math.max(-MAP_HALF_W, Math.min(MAP_HALF_W - 1, Math.round(targetPos.x)));
    let ez = Math.max(-MAP_HALF_H, Math.min(MAP_HALF_H - 1, Math.round(targetPos.z)));
    let sy = unit.y;
    const _startFloor = (!isAssassin && unit) ? getFloorHeight(unit, unit.x, unit.z) : null;
    const _startedOnWall = !!(_startFloor && _startFloor.onWall);
    let sSurfaces = pathGrid[(sz + MAP_HALF_H) * MAP_WIDTH + (sx + MAP_HALF_W)];
    let roofJumpExitPoint = null;
    if (_startedOnWall && (!sSurfaces || !sSurfaces.isWall || !sSurfaces.some(s => Math.abs(s - sy) <= 1.6))) {
        let bestWallDist = Infinity;
        let bestWX = sx, bestWZ = sz, bestWY = sy;
        for (let r = 1; r <= 2; r++) {
            let foundW = false;
            for (let dx = -r; dx <= r; dx++) {
                for (let dz = -r; dz <= r; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
                    const nx = sx + dx, nz = sz + dz;
                    if (nx >= -MAP_HALF_W && nx < MAP_HALF_W && nz >= -MAP_HALF_H && nz < MAP_HALF_H) {
                        const wSurf = pathGrid[(nz + MAP_HALF_H) * MAP_WIDTH + (nx + MAP_HALF_W)];
                        if (wSurf && wSurf.length > 0 && wSurf.isWall) {
                            let matchedY = null;
                            let minYDiff = 1.6;
                            for (let si = 0; si < wSurf.length; si++) {
                                const yd = Math.abs(wSurf[si] - sy);
                                if (yd <= minYDiff) {
                                    minYDiff = yd;
                                    matchedY = wSurf[si];
                                }
                            }
                            if (matchedY !== null) {
                                const d = Math.hypot(nx - unit.x, nz - unit.z);
                                if (d < bestWallDist) {
                                    bestWallDist = d;
                                    bestWX = nx;
                                    bestWZ = nz;
                                    bestWY = matchedY;
                                    foundW = true;
                                }
                            }
                        }
                    }
                }
            }
            if (foundW) {
                sx = bestWX;
                sz = bestWZ;
                sy = bestWY;
                sSurfaces = pathGrid[(sz + MAP_HALF_H) * MAP_WIDTH + (sx + MAP_HALF_W)];
                if (Math.hypot(unit.x - sx, unit.z - sz) > 0.35) {
                    roofJumpExitPoint = new THREE.Vector3(sx, sy, sz);
                }
                break;
            }
        }
    }
    if (sSurfaces && (sSurfaces.length === 0 || (!isAssassin && sSurfaces.isBuilding && !sSurfaces.isWall))) {
        let bestDist = Infinity;
        let bestX = sx, bestZ = sz;
        let found = false;
        for(let r=1; r<=15 && !found; r++) {
            for(let dx=-r; dx<=r; dx++) {
                for(let dz=-r; dz<=r; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) === r) {
                        const nx = sx + dx, nz = sz + dz;
                        if (nx >= -MAP_HALF_W && nx < MAP_HALF_W && nz >= -MAP_HALF_H && nz < MAP_HALF_H) {
                            let surf = pathGrid[(nz + MAP_HALF_H) * MAP_WIDTH + (nx + MAP_HALF_W)];
                            if (!surf || (surf.length > 0 && (isAssassin || !(surf.isBuilding && !surf.isWall)))) {
                                let dist = Math.hypot(nx - ex, nz - ez);
                                if (dist < bestDist) {
                                    bestDist = dist;
                                    bestX = nx;
                                    bestZ = nz;
                                    found = true;
                                }
                            }
                        }
                    }
                }
            }
        }
        if (found) {
            sx = bestX;
            sz = bestZ;
            const bSurf = pathGrid[(sz + MAP_HALF_H) * MAP_WIDTH + (sx + MAP_HALF_W)];
            sy = (bSurf && bSurf.length > 0) ? bSurf[0] : getTerrainHeight(sx, sz);
            roofJumpExitPoint = new THREE.Vector3(bestX, sy, bestZ);
        }
    }
    let tSurfaces = pathGrid[(ez + MAP_HALF_H) * MAP_WIDTH + (ex + MAP_HALF_W)];
    if (tSurfaces && (tSurfaces.length === 0 || (!isAssassin && tSurfaces.isBuilding && !tSurfaces.isWall))) {
        let bestDist = Infinity;
        let bestX = ex, bestZ = ez;
        let found = false;
        for(let r=1; r<=15 && !found; r++) {
            for(let dx=-r; dx<=r; dx++) {
                for(let dz=-r; dz<=r; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) === r) {
                        const nx = ex + dx, nz = ez + dz;
                        if (nx >= -MAP_HALF_W && nx < MAP_HALF_W && nz >= -MAP_HALF_H && nz < MAP_HALF_H) {
                            let surf = pathGrid[(nz + MAP_HALF_H) * MAP_WIDTH + (nx + MAP_HALF_W)];
                            if (!surf || (surf.length > 0 && (isAssassin || !(surf.isBuilding && !surf.isWall)))) {
                                let dist = Math.hypot(nx - sx, nz - sz);
                                if (dist < bestDist) {
                                    bestDist = dist;
                                    bestX = nx;
                                    bestZ = nz;
                                    found = true;
                                }
                            }
                        }
                    }
                }
            }
        }
        if (found) {
            ex = bestX;
            ez = bestZ;
        }
        if (!found) return null;
    }
    if (sx === ex && sz === ez && Math.abs(sy - targetPos.y) < 1.5) {
        if (roofJumpExitPoint && Math.hypot(unit.x - sx, unit.z - sz) > 0.3) {
            return [roofJumpExitPoint];
        }
        return [];
    }
    const sIdx = (sz + MAP_HALF_H) * MAP_WIDTH + (sx + MAP_HALF_W);
    const eIdx = (ez + MAP_HALF_H) * MAP_WIDTH + (ex + MAP_HALF_W);
    let sRegion = regionGrid[sIdx];
    const eRegion = regionGrid[eIdx];
    if (unit && unit.workerBuilding) {
        const b = unit.workerBuilding;
        if (Math.hypot(b.x - unit.x, b.z - unit.z) <= (b.radius || (Math.max(b.dimX || 1, b.dimZ || 1) / 2)) + 0.5) {
            let foundSafeRegion = false;
            for (let r = 1; r <= 3 && !foundSafeRegion; r++) {
                for (let ox = -r; ox <= r && !foundSafeRegion; ox++) {
                    for (let oz = -r; oz <= r && !foundSafeRegion; oz++) {
                        if (Math.max(Math.abs(ox), Math.abs(oz)) !== r) continue;
                        const nx = sx + ox;
                        const nz = sz + oz;
                        if (nx >= -MAP_HALF_W && nx < MAP_HALF_W && nz >= -MAP_HALF_H && nz < MAP_HALF_H) {
                            const nIdx = (nz + MAP_HALF_H) * MAP_WIDTH + (nx + MAP_HALF_W);
                            if ((!pathGrid[nIdx] || (isAssassin || !(pathGrid[nIdx].isBuilding && !pathGrid[nIdx].isWall))) && regionGrid[nIdx] !== 65535 && regionGrid[nIdx] !== 0) {
                                sRegion = regionGrid[nIdx];
                                foundSafeRegion = true;
                            }
                        }
                    }
                }
            }
        }
    }
    if (!isAssassin && sRegion !== 0 && sRegion !== 65535 && sRegion !== eRegion) {
        let foundAlternative = false;
        let bestDist = Infinity;
        let bestX = ex;
        let bestZ = ez;
        for (let r = 1; r <= 8 && !foundAlternative; r++) {
            for (let ox = -r; ox <= r; ox++) {
                for (let oz = -r; oz <= r; oz++) {
                    if (Math.max(Math.abs(ox), Math.abs(oz)) !== r) continue;
                    const cx = ex + ox;
                    const cz = ez + oz;
                    if (cx >= -MAP_HALF_W && cx < MAP_HALF_W && cz >= -MAP_HALF_H && cz < MAP_HALF_H) {
                        const idx = (cz + MAP_HALF_H) * MAP_WIDTH + (cx + MAP_HALF_W);
                        if (regionGrid[idx] === sRegion) {
                            const dist = Math.hypot(ox, oz);
                            if (dist < bestDist) {
                                bestDist = dist;
                                bestX = cx;
                                bestZ = cz;
                                foundAlternative = true;
                            }
                        }
                    }
                }
            }
        }
        if (!foundAlternative || Math.hypot(unit.x - bestX, unit.z - bestZ) < 1.5) {
            return null;
        } else {
            ex = bestX;
            ez = bestZ;
            // Provide a fallback target radius if we found an alternative to prevent failure when the alternative is further than targetRadius
            if (targetRadius > 0) {
                targetRadius = Math.max(targetRadius, Math.hypot(ex - targetPos.x, ez - targetPos.z) + 0.1);
            }
        }
    }
    _astarSearchGen++;
    if (_astarSearchGen === 0 || _astarSearchGen >= 4294967290) {
        _astarHashStamp.fill(0);
        _astarSearchGen = 1;
    }
    _astarPoolLen = 0;
    _astarHeapLen = 0;
    const startKey = (sz + MAP_HALF_H) * MAP_WIDTH + (sx + MAP_HALF_W) + Math.floor(sy * 10) * MAP_CELLS;
    const startNodeIdx = _astarFindOrInsertNode(startKey, sx, sy, sz, true);
    _astarG[startNodeIdx] = 0;
    _astarF[startNodeIdx] = 0;
    _astarParent[startNodeIdx] = -1;
    _astarHeapPush(startNodeIdx);
    let maxNodes = 15000;
    let bestNodeIdx = startNodeIdx;
    let bestH = Infinity;
    while (_astarHeapLen > 0) {
        const isBudgetExhausted = window.pathNodesEvaluatedThisFrame !== undefined && window.pathNodesEvaluatedThisFrame > 150000;
        if (--maxNodes <= 0 || isBudgetExhausted) {
            const path = [];
            let currIdx2 = bestNodeIdx;
            while (currIdx2 !== -1 && _astarParent[currIdx2] !== -1) {
                path.push(new THREE.Vector3(_astarX[currIdx2], _astarY[currIdx2], _astarZ[currIdx2]));
                currIdx2 = _astarParent[currIdx2];
            }
            if (path.length > 0) {
                if (unit) unit.pathBudgetExhausted = false; // Prevents 2-frame lag loop
                path.reverse();
                if (roofJumpExitPoint) path.unshift(roofJumpExitPoint.clone());
                return path;
            }
            if (isBudgetExhausted && unit) unit.pathBudgetExhausted = true;
            return null;
        }
        if (window.pathNodesEvaluatedThisFrame !== undefined) {
            window.pathNodesEvaluatedThisFrame++;
        }
        const curNodeIdx = _astarHeapPop();
        _astarClosed[curNodeIdx] = 1;
        const curX = _astarX[curNodeIdx];
        const curY = _astarY[curNodeIdx];
        const curZ = _astarZ[curNodeIdx];
        const curG = _astarG[curNodeIdx];
        
        const cdx = Math.abs(curX - ex);
        const cdz = Math.abs(curZ - ez);
        const currentH = (cdx + cdz) - 0.586 * Math.min(cdx, cdz);
        if (currentH < bestH) {
            bestH = currentH;
            bestNodeIdx = curNodeIdx;
        }
        
        let yTolerance = Math.max(1.5, targetRadius);
        if (unit && unit.workerBuilding && (unit.workerBuilding.type === "wall_column" || unit.workerBuilding.type === "wall_ramp" || unit.workerBuilding.type === "gatehouse" || unit.workerBuilding.type === "tower" || unit.workerBuilding.type === "tower_tile")) {
            yTolerance = 12.0;
        }
        if ((targetRadius === 0 && curX === ex && curZ === ez && Math.abs(curY - targetPos.y) < 1.0) || (targetRadius > 0 && Math.hypot(curX - targetPos.x, curZ - targetPos.z) <= targetRadius && Math.abs(curY - targetPos.y) <= yTolerance)) {
            const path = [];
            let currIdx2 = curNodeIdx;
            while (_astarParent[currIdx2] !== -1) {
                path.push(new THREE.Vector3(_astarX[currIdx2], _astarY[currIdx2], _astarZ[currIdx2]));
                currIdx2 = _astarParent[currIdx2];
            }
            if (targetRadius === 0) {
                if (path.length > 0) {
                    path[0].x = targetPos.x;
                    path[0].z = targetPos.z;
                } else {
                    path.push(new THREE.Vector3(targetPos.x, curY, targetPos.z));
                }
            } else if (path.length === 0) {
                path.push(new THREE.Vector3(curX, curY, curZ));
            }
            path.reverse();
            if (roofJumpExitPoint) path.unshift(roofJumpExitPoint.clone());
            return smoothPath(path, unit);
        }
        const currIdx = (curZ + MAP_HALF_H) * MAP_WIDTH + (curX + MAP_HALF_W);
        const isCurrRamp = rampGrid[currIdx];
        const currSurfs = pathGrid[currIdx];
        const isCBuilding = currSurfs && currSurfs.isBuilding;
        const currTerrainY = getTerrainHeightInt(curX, curZ);
        const isElevatedAboveGround = curY > currTerrainY + 0.5;
        const isSiege = unit && unit.type && unit.type.startsWith("siege_");
        const isAssassinUnit = !!(unit && unit.weapon === "Assassin");

        for (let i = 0; i < 9; i++) {
            const dx = _ASTAR_DX[i];
            const dz = _ASTAR_DZ[i];
            const stepCost = _ASTAR_COST[i];
            const nx = curX + dx;
            const nz = curZ + dz;
            if (nx < -MAP_HALF_W || nx >= MAP_HALF_W || nz < -MAP_HALF_H || nz >= MAP_HALF_H) continue;
            const idx = (nz + MAP_HALF_H) * MAP_WIDTH + (nx + MAP_HALF_W);
            const isNextRamp = rampGrid[idx];
            if (isNextRamp && !isCurrRamp) {
                if (isNextRamp === 1 && Math.abs(dz) > 0) continue;
                if (isNextRamp === 2 && Math.abs(dx) > 0) continue;
            } else if (!isNextRamp && isCurrRamp) {
                if (isCurrRamp === 1 && Math.abs(dz) > 0) continue;
                if (isCurrRamp === 2 && Math.abs(dx) > 0) continue;
            }
            let nSurfs = pathGrid[idx];
            if (!nSurfs) {
                _astarSingleSurf[0] = getTerrainHeightInt(nx, nz);
                nSurfs = _astarSingleSurf;
            }
            if (nSurfs.length === 0) {
                if (isAssassinUnit && nSurfs.isTree) {
                    _astarSingleSurf[0] = getTerrainHeightInt(nx, nz);
                    nSurfs = _astarSingleSurf;
                } else {
                    continue;
                }
            }
            for (let s = 0; s < nSurfs.length; s++) {
                const ny = nSurfs[s];
                const isVerticalTeleport = (dx === 0 && dz === 0);
                
                let extraCost = 0;
                
                if (isVerticalTeleport) {
                    if (isSiege && !(nSurfs.isTower && !nSurfs.isOpenGate)) continue; // Siege units can only use tower elevators
                    let currentValid = false;
                    for (let cv = 0; cv < nSurfs.length; cv++) {
                        if (Math.abs(nSurfs[cv] - curY) < 0.8) { currentValid = true; break; }
                    }
                    if (!currentValid) continue;
                    if (ny === curY) continue;
                } else {
                    const c = clearanceGrid[idx];
                    if (c === 0) {
                        if (unit && unit.radius > 0.5) continue;
                    } else if (c === 1) {
                        extraCost += 0.5;
                        if (unit && unit.radius > 0.5 && nx > -MAP_HALF_W && nx < MAP_HALF_W - 1 && nz > -MAP_HALF_H && nz < MAP_HALF_H - 1) {
                            const wL = clearanceGrid[idx - 1] === 0;
                            const wR = clearanceGrid[idx + 1] === 0;
                            if (wL && wR) continue;
                            const wU = clearanceGrid[idx - MAP_WIDTH] === 0;
                            const wD = clearanceGrid[idx + MAP_WIDTH] === 0;
                            if (wU && wD) continue;
                            const wTL = clearanceGrid[idx - MAP_WIDTH - 1] === 0;
                            const wBR = clearanceGrid[idx + MAP_WIDTH + 1] === 0;
                            if (wTL && wBR) continue;
                            const wTR = clearanceGrid[idx - MAP_WIDTH + 1] === 0;
                            const wBL = clearanceGrid[idx + MAP_WIDTH - 1] === 0;
                            if (wTR && wBL) continue;
                        }
                    }

                    if (isSiege) {
                        const dist = Math.hypot(dx, dz);
                        let slopeLimit = Math.tan(15 * Math.PI / 180) * dist;
                        const isNBuilding = pathGrid[idx] && pathGrid[idx].isBuilding;
                        if (isCBuilding || isNBuilding) slopeLimit = Math.max(slopeLimit, 0.8);
                        if (Math.abs(ny - curY) > slopeLimit) continue;
                    } else {
                        if (currSurfs && currSurfs.isTower && !currSurfs.isOpenGate && !pathGrid[idx]) {
                            let maxTowerY = -Infinity;
                            for (let ts = 0; ts < currSurfs.length; ts++) {
                                if (currSurfs[ts] > maxTowerY) maxTowerY = currSurfs[ts];
                            }
                            if (curY < maxTowerY - 0.1) continue;
                        }
                        let maxJumpUp = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : 0.8;
                        const isRoofDrop = (!_startedOnWall && ((isCBuilding && !currSurfs.isWall) || (isElevatedAboveGround && (!currSurfs || !currSurfs.isWall)))) ? 10.0 : 1.2;
                        let maxJumpDown = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : isRoofDrop;
                        if (isAssassinUnit) {
                            maxJumpUp = 999;
                            maxJumpDown = 999;
                        }
                        if (ny > curY && (ny - curY) > maxJumpUp) continue;
                        if (ny < curY && (curY - ny) > maxJumpDown) continue;
                    }
                }
                if (stepCost > 1.1) {
                    const b1 = _isAstarDiagCornerBlocked(nx, curZ, curY, isCurrRamp, isAssassinUnit);
                    const b2 = _isAstarDiagCornerBlocked(curX, nz, curY, isCurrRamp, isAssassinUnit);
                    const isWallJump = isElevatedAboveGround && ny > getTerrainHeightInt(nx, nz) + 0.5;
                    if ((b1 || b2) && !isWallJump) continue;
                }
                const key = idx + Math.floor(ny * 10) * MAP_CELLS;
                const prevNodeIdx = _astarFindOrInsertNode(key, nx, ny, nz, false);
                if (prevNodeIdx !== -1 && _astarClosed[prevNodeIdx]) continue;
                const gScore = curG + stepCost + extraCost;
                const visited = (prevNodeIdx !== -1);
                if (!visited || gScore < _astarG[prevNodeIdx]) {
                    const nNodeIdx = visited ? prevNodeIdx : _astarFindOrInsertNode(key, nx, ny, nz, true);
                    if (nNodeIdx === -1) continue;
                    _astarParent[nNodeIdx] = curNodeIdx;
                    _astarG[nNodeIdx] = gScore;
                    const hdx = Math.abs(nx - ex);
                    const hdz = Math.abs(nz - ez);
                    const hScore = (hdx + hdz) - 0.586 * Math.min(hdx, hdz);
                    _astarF[nNodeIdx] = gScore + hScore * 1.001;
                    if (!visited) {
                        _astarHeapPush(nNodeIdx);
                    } else {
                        _astarHeapBubbleUp(_astarHeapIdx[nNodeIdx]);
                    }
                }
            }
        }
    }
    return null;
}
// --- TERRAIN INTERSECTION (RAYCASTING) ---
const _terrainRaycaster = new THREE.Raycaster();
const _terrainRayMouse = new THREE.Vector2();
const _raycastGroupStructures = [];
let _globalRayStamp = 0;

function _isRaycastStructureEnt(e) {
    if (e.isPlanned) return false;
    const t = e.type;
    return t === "wall_column" || t === "wall_ramp" || t === "tower_tile" || t === "gatehouse" || t === "keep";
}

function collectSpatialRayCandidates(ray, options) {
    const out = (options && options.out) ? options.out : [];
    out.length = 0;
    if (!ray || typeof buildingGrid === "undefined" || typeof unitGrid === "undefined") return out;
    if (buildingGridDirty) rebuildBuildingGrid();

    const minY = -5, maxY = 45;
    const o = ray.origin;
    const d = ray.direction;
    let tMin = 0;
    let tMax = 600;
    if (Math.abs(d.y) > 1e-6) {
        let t1 = (minY - o.y) / d.y;
        let t2 = (maxY - o.y) / d.y;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMax < tMin) return out;
    } else if (o.y < minY || o.y > maxY) {
        return out;
    }

    const x0 = o.x + d.x * tMin;
    const z0 = o.z + d.z * tMin;
    const x1 = o.x + d.x * tMax;
    const z1 = o.z + d.z * tMax;

    const includeUnits = !options || options.includeUnits !== false;
    const includeBuildings = !options || options.includeBuildings !== false;
    const includeTrees = options ? !!options.includeTrees : false;
    const filterFn = options ? options.filterFn : null;
    const stamp = ++_globalRayStamp;

    if (includeUnits && !window.__unitGridPopulated) {
        const unitSrc = window.__activeUnits || entities;
        for (let i = 0; i < unitSrc.length; i++) {
            const ent = unitSrc[i];
            if (!ent || ent._rayStamp === stamp || ent.state === "dead" || ent.isSimHidden || !ent.mesh) continue;
            ent._rayStamp = stamp;
            if (!filterFn || filterFn(ent)) out.push(ent.mesh);
        }
    }

    const useUnitGrid = includeUnits && !!window.__unitGridPopulated;
    const visitCell = (cx, cz) => {
        if (cx < 0 || cx >= SPATIAL_WIDTH || cz < 0 || cz >= SPATIAL_HEIGHT) return;
        const cIdx = cz * SPATIAL_WIDTH + cx;
        if (useUnitGrid) {
            const uCell = unitGrid[cIdx];
            if (uCell) {
                for (let i = 0; i < uCell.length; i++) {
                    const ent = uCell[i];
                    if (ent._rayStamp === stamp || ent.state === "dead" || ent.isSimHidden || !ent.mesh) continue;
                    ent._rayStamp = stamp;
                    if (!filterFn || filterFn(ent)) out.push(ent.mesh);
                }
            }
        }
        if (includeBuildings) {
            const bCell = buildingGrid[cIdx];
            if (bCell) {
                for (let i = 0; i < bCell.length; i++) {
                    const ent = bCell[i];
                    if (ent._rayStamp === stamp || ent.state === "dead" || ent.isSimHidden || !ent.mesh) continue;
                    ent._rayStamp = stamp;
                    if (!filterFn || filterFn(ent)) out.push(ent.mesh);
                }
            }
        }
        if (includeTrees) {
            const sCell = spatialGrid[cIdx];
            if (sCell) {
                for (let i = 0; i < sCell.length; i++) {
                    const ent = sCell[i];
                    if (ent._rayStamp === stamp || ent.state === "dead" || ent.isSimHidden || !ent.mesh) continue;
                    ent._rayStamp = stamp;
                    if (!filterFn || filterFn(ent)) out.push(ent.mesh);
                }
            }
        }
    };

    const minCX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((Math.min(x0, x1) + MAP_HALF_W) / SPATIAL_CELL_SIZE) - 1));
    const maxCX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((Math.max(x0, x1) + MAP_HALF_W) / SPATIAL_CELL_SIZE) + 1));
    const minCZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((Math.min(z0, z1) + MAP_HALF_H) / SPATIAL_CELL_SIZE) - 1));
    const maxCZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((Math.max(z0, z1) + MAP_HALF_H) / SPATIAL_CELL_SIZE) + 1));

    const spanX = maxCX - minCX + 1;
    const spanZ = maxCZ - minCZ + 1;
    if (spanX * spanZ <= 36) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
            for (let cx = minCX; cx <= maxCX; cx++) {
                visitCell(cx, cz);
            }
        }
    } else {
        const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 5));
        for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const wx = x0 + (x1 - x0) * t;
            const wz = z0 + (z1 - z0) * t;
            const cx = Math.floor((wx + MAP_HALF_W) / SPATIAL_CELL_SIZE);
            const cz = Math.floor((wz + MAP_HALF_H) / SPATIAL_CELL_SIZE);
            for (let dz = -1; dz <= 1; dz++) {
                for (let dx = -1; dx <= 1; dx++) {
                    visitCell(cx + dx, cz + dz);
                }
            }
        }
    }
    return out;
}
window.collectSpatialRayCandidates = collectSpatialRayCandidates;

function _ensureRaycastStructureCache() {
    if (!window.__raycastStructuresDirty && !buildingGridDirty) return;
    const flatMeshes = window.__raycastStructureMeshes;
    flatMeshes.length = 0;
    _raycastGroupStructures.length = 0;
    for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e.isPlanned || e.isDead || e.state === "dead" || !e.mesh) continue;
        const t = e.type;
        if (t === "wall_column" || t === "wall_ramp" || t === "tower_tile") {
            e.mesh.traverse(c => {
                if (c.isMesh && !c.isCosmetic) {
                    flatMeshes.push(c);
                }
            });
        } else if (t === "gatehouse" || t === "keep") {
            _raycastGroupStructures.push(e.mesh);
        }
    }
    window.__raycastStructuresDirty = false;
}

const _terrainStructScratch = [];
function getTerrainIntersection(mouseX, mouseY) {
    _terrainRayMouse.set(
        (mouseX / window.innerWidth) * 2 - 1,
        -(mouseY / window.innerHeight) * 2 + 1
    );
    _terrainRaycaster.setFromCamera(_terrainRayMouse, camera);

    const hits = [];
    if (terrainMesh) {
        _terrainRaycaster.intersectObject(terrainMesh, true, hits);
    }
    const candidates = collectSpatialRayCandidates(_terrainRaycaster.ray, {
        includeUnits: false,
        includeBuildings: true,
        includeTrees: false,
        filterFn: _isRaycastStructureEnt,
        out: _terrainStructScratch
    });
    if (candidates.length > 0) {
        _terrainRaycaster.intersectObjects(candidates, true, hits);
    }
    if (hits.length > 1) {
        hits.sort((a, b) => a.distance - b.distance);
    }
    let bestHit = null;
    for (let i = 0; i < hits.length; i++) {
        if (!hits[i].object.isCosmetic) {
            bestHit = hits[i];
            break;
        }
    }
    if (bestHit) {
        const pt = bestHit.point.clone();
        let root = bestHit.object;
        while (root.parent && root.parent !== scene) {
            root = root.parent;
        }
        const hitEnt = (root !== terrainMesh)
            ? ((root.userData && root.userData.entity) || entities.find(ent => ent.mesh === root))
            : null;
        if (hitEnt) {
            if (hitEnt.type === "tower_tile") {
                pt.x = hitEnt.x;
                pt.z = hitEnt.z;
                pt.y = hitEnt.y + (hitEnt.height || 1.0);
            } else if (hitEnt.type !== "tree" && hitEnt.type !== "stone" && hitEnt.type !== "iron" && hitEnt.type !== "gold") {
                const dx = hitEnt.x - pt.x;
                const dz = hitEnt.z - pt.z;
                const dist = Math.hypot(dx, dz);
                if (dist > 0) {
                    pt.x += (dx / dist) * 0.1;
                    pt.z += (dz / dist) * 0.1;
                }
            }
        }
        return pt;
    }
    return null;
}
