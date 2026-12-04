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
const pathGrid = new Array(300 * 300);
const clearanceGrid = new Uint8Array(90000);
const rampGrid = new Uint8Array(90000);
const regionGrid = new Uint16Array(90000);
const keepRegions = new Set();
const keepRegionsByFaction = { red: new Set(), blue: new Set() };
function isRegionReachableForFaction(rId, faction) {
    if (rId === 0 || rId === 65535) return false;
    const fSet = faction && keepRegionsByFaction[faction];
    if (fSet && fSet.size > 0) return fSet.has(rId);
    return keepRegions.has(rId);
}
const redKeepIntegrationField = new Uint16Array(90000);
const redKeepFlowfieldX = new Float32Array(90000);
const redKeepFlowfieldZ = new Float32Array(90000);
let hasRedKeepFlowfield = false;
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
function updateRegionGrid() {
    regionGrid.fill(0);
    keepRegions.clear();
    keepRegionsByFaction.red.clear();
    keepRegionsByFaction.blue.clear();
    
    const visitedSurfaces = new Uint8Array(90000 * 2);
    
    let currentRegion = 1;
    const dirs = [
        {dx: -1, dz: 0}, {dx: 1, dz: 0}, {dx: 0, dz: -1}, {dx: 0, dz: 1},
        {dx: -1, dz: -1}, {dx: 1, dz: -1}, {dx: -1, dz: 1}, {dx: 1, dz: 1},
        {dx: 0, dz: 0} // Elevator
    ];

    for (let i = 0; i < 90000; i++) {
        if (regionGrid[i] !== 0) continue;
        
        const sx = i % 300;
        const sz = Math.floor(i / 300);
        
        let sSurfs = pathGrid[sz * 300 + sx];
        if (sSurfs && (sSurfs.length === 0 || sSurfs.isBuilding)) {
            regionGrid[i] = 65535; // Impassable marker
            continue;
        }

        let sy = sSurfs ? sSurfs[0] : getTerrainHeight(sx - 150, sz - 150);

        const queue = [{x: sx, y: sy, z: sz}];
        regionGrid[i] = currentRegion;
        visitedSurfaces[i * 2 + 0] = 1;
        let head = 0;
        
        while (head < queue.length) {
            const curr = queue[head++];
            
            for (let d = 0; d < dirs.length; d++) {
                const nx = curr.x + dirs[d].dx;
                const nz = curr.z + dirs[d].dz;
                
                if (nx < 0 || nx >= 300 || nz < 0 || nz >= 300) continue;
                const nIdx = nz * 300 + nx;
                
                let nSurfs = pathGrid[nIdx];
                if (nSurfs && nSurfs.length === 0) continue; 
                
                if (!nSurfs) nSurfs = [ getTerrainHeight(nx - 150, nz - 150) ];
                let validStep = false;
                let targetY = 0;
                let targetS = 0;
                
                const isElevator = (dirs[d].dx === 0 && dirs[d].dz === 0);
                
                for (let s = 0; s < nSurfs.length; s++) {
                    if (isElevator) {
                        if (Math.abs(nSurfs[s] - curr.y) > 0.1) {
                            validStep = true;
                            targetY = nSurfs[s];
                            targetS = s;
                            break;
                        }
                    } else {
                        const currIdx = curr.z * 300 + curr.x;
                        const isNextRamp = rampGrid[nIdx];
                        const isCurrRamp = rampGrid[currIdx];
                        
                        let isValidRampDir = true;
                        if (isNextRamp && !isCurrRamp) {
                            if (isNextRamp === 1 && Math.abs(dirs[d].dz) > 0) isValidRampDir = false;
                            if (isNextRamp === 2 && Math.abs(dirs[d].dx) > 0) isValidRampDir = false;
                        } else if (!isNextRamp && isCurrRamp) {
                            if (isCurrRamp === 1 && Math.abs(dirs[d].dz) > 0) isValidRampDir = false;
                            if (isCurrRamp === 2 && Math.abs(dirs[d].dx) > 0) isValidRampDir = false;
                        }
                        
                        let effectiveMaxJump = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : 0.8;
                        const currSurfs = pathGrid[currIdx];
                        if (currSurfs && nSurfs) {
                            if ((currSurfs.isTower && nSurfs.isWall) || (currSurfs.isWall && nSurfs.isTower)) {
                                effectiveMaxJump = 999.0;
                            }
                        }
                        
                        if (isValidRampDir && Math.abs(nSurfs[s] - curr.y) <= effectiveMaxJump) {
                            validStep = true;
                            targetY = nSurfs[s];
                            targetS = s;
                            break;
                        }
                    }
                }
                
                if (!validStep) continue;
                
                if (visitedSurfaces[nIdx * 2 + targetS] === 1) continue;
                
                if (dirs[d].dx !== 0 && dirs[d].dz !== 0) {
                    const checkBlock = (cx, cz, cy) => {
                        let surfs = pathGrid[cz * 300 + cx];
                        if (!surfs) surfs = [ getTerrainHeight(cx - 150, cz - 150) ];
                        return !surfs.some(s => Math.abs(s - cy) <= 0.8);
                    };
                    const b1 = checkBlock(nx, curr.z, curr.y);
                    const b2 = checkBlock(curr.x, nz, curr.y);
                    
                    const isWallJump = curr.y > getTerrainHeight(curr.x - 150, curr.z - 150) + 0.5 && targetY > getTerrainHeight(nx - 150, nz - 150) + 0.5;
                    if ((b1 || b2) && !isWallJump) continue;
                }
                
                regionGrid[nIdx] = currentRegion;
                visitedSurfaces[nIdx * 2 + targetS] = 1;
                queue.push({x: nx, y: targetY, z: nz});
            }
        }
        currentRegion++;
    }

    const keeps = entities.filter(e => e.type === "keep" && e.state !== "dead" && !e.isPlanned);
    keeps.forEach(k => {
        const r = (k.radius || 0.5) + 1.0;
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
            const px = Math.max(0, Math.min(299, Math.round(k.x + Math.cos(angle) * r) + 150));
            const pz = Math.max(0, Math.min(299, Math.round(k.z + Math.sin(angle) * r) + 150));
            const rId = regionGrid[pz * 300 + px];
            if (rId !== 0 && rId !== 65535) {
                keepRegions.add(rId);
                if (keepRegionsByFaction[k.faction]) keepRegionsByFaction[k.faction].add(rId);
            }
        }
    });
    updateKeepFlowfield();
}

function updateKeepFlowfield() {
    try {
        const redKeep = (window.__gameStateCache ? window.__gameStateCache.redKeep : null) || 
                        entities.find(e => e.type === "keep" && e.faction === "red" && !e.isPlanned && e.state !== "dead");
        if (!redKeep) {
            hasRedKeepFlowfield = false;
            return;
        }

        redKeepIntegrationField.fill(65535);
        redKeepFlowfieldX.fill(0);
        redKeepFlowfieldZ.fill(0);

        const queueX = [];
        const queueZ = [];
        const queueY = [];
        let head = 0;

        const kx = Math.max(0, Math.min(299, Math.round(redKeep.x) + 150));
        const kz = Math.max(0, Math.min(299, Math.round(redKeep.z) + 150));
        const ky = redKeep.y !== undefined ? redKeep.y : getTerrainHeight(redKeep.x, redKeep.z);

        // Seed perimeter cells of player's Keep as distance 0
        for (let ox = -4; ox <= 4; ox++) {
            for (let oz = -4; oz <= 4; oz++) {
                const gx = kx + ox;
                const gz = kz + oz;
                if (gx < 0 || gx >= 300 || gz < 0 || gz >= 300) continue;
                const dCenter = Math.hypot(ox, oz);
                if (dCenter >= 2.0 && dCenter <= 4.5) {
                    const gIdx = gz * 300 + gx;
                    const surfs = pathGrid[gIdx];
                    if (!surfs || (!surfs.isBuilding || surfs.isWall || surfs.isOpenGate)) {
                        const y = surfs ? surfs[0] : getTerrainHeight(gx - 150, gz - 150);
                        if (Math.abs(y - ky) <= 2.5) {
                            redKeepIntegrationField[gIdx] = 0;
                            queueX.push(gx);
                            queueZ.push(gz);
                            queueY.push(y);
                        }
                    }
                }
            }
        }

        if (queueX.length === 0) {
            const gIdx = kz * 300 + kx;
            redKeepIntegrationField[gIdx] = 0;
            queueX.push(kx);
            queueZ.push(kz);
            queueY.push(ky);
        }

        const dirs = [
            {dx: -1, dz: 0, cost: 10}, {dx: 1, dz: 0, cost: 10}, {dx: 0, dz: -1, cost: 10}, {dx: 0, dz: 1, cost: 10},
            {dx: -1, dz: -1, cost: 14}, {dx: 1, dz: -1, cost: 14}, {dx: -1, dz: 1, cost: 14}, {dx: 1, dz: 1, cost: 14}
        ];

        let maxIters = 95000;
        while (head < queueX.length && --maxIters > 0) {
            const cx = queueX[head];
            const cz = queueZ[head];
            const cy = queueY[head];
            const cIdx = cz * 300 + cx;
            const cCost = redKeepIntegrationField[cIdx];
            head++;

            for (let d = 0; d < 8; d++) {
                const nx = cx + dirs[d].dx;
                const nz = cz + dirs[d].dz;
                if (nx < 0 || nx >= 300 || nz < 0 || nz >= 300) continue;
                const nIdx = nz * 300 + nx;

                const nCost = cCost + dirs[d].cost;
                if (nCost >= redKeepIntegrationField[nIdx]) continue;

                let nSurfs = pathGrid[nIdx];
                if (nSurfs && (nSurfs.length === 0 || (nSurfs.isBuilding && !nSurfs.isWall && !nSurfs.isOpenGate))) continue;

                const targetY = nSurfs ? nSurfs[0] : getTerrainHeight(nx - 150, nz - 150);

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
                    const s1 = pathGrid[cz * 300 + nx];
                    const s2 = pathGrid[nz * 300 + cx];
                    if ((s1 && (s1.length === 0 || (s1.isBuilding && !s1.isWall && !s1.isOpenGate))) ||
                        (s2 && (s2.length === 0 || (s2.isBuilding && !s2.isWall && !s2.isOpenGate)))) {
                        continue;
                    }
                }

                redKeepIntegrationField[nIdx] = nCost;
                queueX.push(nx);
                queueZ.push(nz);
                queueY.push(targetY);
            }
        }

        for (let z = 0; z < 300; z++) {
            for (let x = 0; x < 300; x++) {
                const idx = z * 300 + x;
                const cCost = redKeepIntegrationField[idx];
                if (cCost === 65535 || cCost === 0) continue;

                let minCost = cCost;
                let bestDx = 0;
                let bestDz = 0;

                for (let d = 0; d < 8; d++) {
                    const nx = x + dirs[d].dx;
                    const nz = z + dirs[d].dz;
                    if (nx < 0 || nx >= 300 || nz < 0 || nz >= 300) continue;
                    const nCost = redKeepIntegrationField[nz * 300 + nx];
                    if (nCost < minCost) {
                        minCost = nCost;
                        bestDx = dirs[d].dx;
                        bestDz = dirs[d].dz;
                    }
                }

                if (bestDx !== 0 || bestDz !== 0) {
                    const len = Math.hypot(bestDx, bestDz);
                    redKeepFlowfieldX[idx] = bestDx / len;
                    redKeepFlowfieldZ[idx] = bestDz / len;
                }
            }
        }

        hasRedKeepFlowfield = true;
    } catch (err) {
        console.error("updateKeepFlowfield error:", err);
    }
}
function updatePathGrid() {
    pathGrid.fill(null);
    rampGrid.fill(0);
    const allObstacles = entities.filter(e => (e.baseSpeed === 0 && e.type !== "farm" && e.type !== "mine") || e.type === "tree" || e.type === "iron" || e.type === "stone" || e.type === "gold");
    allObstacles.forEach(e => {
        if (e.state === "dead" || !e.mesh || !e.mesh.visible || e.isPlanned) return;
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
                const minX = Math.max(0, Math.floor(e.x - hwX + 150));
                const maxX = Math.min(299, Math.ceil(e.x + hwX + 150));
                const minZ = Math.max(0, Math.floor(e.z - hwZ + 150));
                const maxZ = Math.min(299, Math.ceil(e.z + hwZ + 150));
                for (let x = minX; x <= maxX; x++) {
                    for (let z = minZ; z <= maxZ; z++) {
                        const cx = x - 150;
                        const cz = z - 150;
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
                                const isFlipped = (e.mesh && Math.abs(e.mesh.rotation.y - Math.PI) < 0.1);
                                const redDx = isFlipped ? -2 : 2;
                                const roofHeight = e.y + e.height;
                                const idx = z * 300 + x;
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
                                const idx = z * 300 + x;
                                pathGrid[idx] = [ e.y + (e.height || 2.0) ];
                                pathGrid[idx].isBuilding = true;
                            }
                        }
                    }
                }
            } else {
                if (e.type === "tree") {
                    // Decouple organic visual placement from pathing grid by snapping collision to single nearest grid cell
                    const px = Math.round(e.x) + 150;
                    const pz = Math.round(e.z) + 150;
                    if (px >= 0 && px < 300 && pz >= 0 && pz < 300) {
                        pathGrid[pz * 300 + px] = []; // Blocked completely
                        pathGrid[pz * 300 + px].isTree = true;
                    }
                } else {
                    // Other natural resources use cylinder collision
                    const r = (e.radius || 0.5) + 0.45;
                    const minX = Math.max(0, Math.floor(e.x - r + 150));
                    const maxX = Math.min(299, Math.ceil(e.x + r + 150));
                    const minZ = Math.max(0, Math.floor(e.z - r + 150));
                    const maxZ = Math.min(299, Math.ceil(e.z + r + 150));
                    for (let x = minX; x <= maxX; x++) {
                        for (let z = minZ; z <= maxZ; z++) {
                            const cx = x - 150;
                            const cz = z - 150;
                            if (Math.hypot(cx - e.x, cz - e.z) < r) {
                                pathGrid[z * 300 + x] = []; // Blocked completely
                            }
                        }
                    }
                }
            }
        } else {
            if (e.type === "tower") {
                return; // parent tower has no collision, child tiles handle it
            }
            const minX = Math.max(0, Math.round(e.x - hw + 0.01 + 150));
            const maxX = Math.min(299, Math.round(e.x + hw - 0.01 + 150));
            const minZ = Math.max(0, Math.round(e.z - hd + 0.01 + 150));
            const maxZ = Math.min(299, Math.round(e.z + hd - 0.01 + 150));
            for (let x = minX; x <= maxX; x++) {
                for (let z = minZ; z <= maxZ; z++) {
                    const cx = x - 150;
                    const cz = z - 150;
                    let roofHeight = e.y + (e.type === "wall_column" && e.blocks && e.blocks.length > 0 ? e.blocks.length : e.height);
                    if (e.isRamp && (!e.blocks || e.blocks.length === e.originalHeight)) {
                        const dot = (cx - e.x) * e.rampDx + (cz - e.z) * e.rampDz;
                        const extraH = dot * Math.tan(e.rampSlope * Math.PI / 180);
                        roofHeight = e.y + e.exactHeight + extraH;
                        rampGrid[z * 300 + x] = Math.abs(e.rampDx) > 0.5 ? 1 : 2;
                    }
                    const idx = z * 300 + x;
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
    });

    for (let z = 0; z < 300; z++) {
        for (let x = 0; x < 300; x++) {
            const idx = z * 300 + x;
            const cell = pathGrid[idx];
            if (cell && (cell.length === 0 || (cell.isBuilding && !cell.isOpenGate) || cell.isTree)) {
                clearanceGrid[idx] = 0;
            } else {
                let minC = 255;
                if (x > 0) minC = Math.min(minC, clearanceGrid[idx - 1] + 1);
                if (z > 0) minC = Math.min(minC, clearanceGrid[idx - 300] + 1);
                if (x > 0 && z > 0) minC = Math.min(minC, clearanceGrid[idx - 301] + 1);
                if (x < 299 && z > 0) minC = Math.min(minC, clearanceGrid[idx - 299] + 1);
                clearanceGrid[idx] = minC;
            }
        }
    }
    for (let z = 299; z >= 0; z--) {
        for (let x = 299; x >= 0; x--) {
            const idx = z * 300 + x;
            let minC = clearanceGrid[idx];
            if (x < 299) minC = Math.min(minC, clearanceGrid[idx + 1] + 1);
            if (z < 299) minC = Math.min(minC, clearanceGrid[idx + 300] + 1);
            if (x < 299 && z < 299) minC = Math.min(minC, clearanceGrid[idx + 301] + 1);
            if (x > 0 && z < 299) minC = Math.min(minC, clearanceGrid[idx + 299] + 1);
            clearanceGrid[idx] = minC;
        }
    }
    updateSiegeTowersPathing(true);
}
let activeSiegeTowerCells = new Map(); // st -> { idx, origSurfs, origRamp }

function getSiegeTowerPassengers(st) {
    if (!st || st.state === "dead") return [];
    const roofY = st.y + (st.height || 6.0);
    const rot = st.mesh ? st.mesh.rotation.y : (st.rotation || 0);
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
    const towerUnits = (window.__activeSiegeTowers && window.__activeSiegeTowers.length > 0) ? window.__activeSiegeTowers : entities.filter(e => e.type === "siege_tower" && e.state !== "dead" && !e.isPlanned);
    
    // 1. Clean up towers that died, were disbanded, or moved
    for (const [st, data] of activeSiegeTowerCells.entries()) {
        const currentGx = Math.round(st.x) + 150;
        const currentGz = Math.round(st.z) + 150;
        const currentIdx = currentGz * 300 + currentGx;
        if (forceFullRefresh || st.state === "dead" || !entities.includes(st) || data.idx !== currentIdx) {
            if (data.idx >= 0 && data.idx < 90000) {
                pathGrid[data.idx] = data.origSurfs;
                rampGrid[data.idx] = data.origRamp;
            }
            activeSiegeTowerCells.delete(st);
        }
    }

    // 2. Register active siege towers
    towerUnits.forEach(st => {
        const gx = Math.round(st.x) + 150;
        const gz = Math.round(st.z) + 150;
        if (gx < 0 || gx >= 300 || gz < 0 || gz >= 300) return;
        const idx = gz * 300 + gx;
        
        if (!activeSiegeTowerCells.has(st) || forceFullRefresh) {
            const origSurfs = pathGrid[idx];
            const origRamp = rampGrid[idx];
            activeSiegeTowerCells.set(st, { idx, origSurfs, origRamp });
        }
        
        const cellGroundY = getTerrainHeight(gx - 150, gz - 150);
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
            if (nx >= 0 && nx < 300 && nz >= 0 && nz < 300) {
                const nIdx = nz * 300 + nx;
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
    const isAssassin = unit && unit.weapon === "Assassin";
    const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(1, Math.ceil(dist * 5));
    let lastY = p1.y;
    for (let i = 1; i < steps; i++) {
        const cx = p1.x + (p2.x - p1.x) * (i / steps);
        const cz = p1.z + (p2.z - p1.z) * (i / steps);
        const fX = Math.round(cx - 0.4) + 150;
        const cX2 = Math.round(cx + 0.4) + 150;
        const fZ = Math.round(cz - 0.4) + 150;
        const cZ2 = Math.round(cz + 0.4) + 150;
        for (let x = fX; x <= cX2; x++) {
            for (let z = fZ; z <= cZ2; z++) {
                if (x >= 0 && x < 300 && z >= 0 && z < 300) {
                    let surfs = pathGrid[z * 300 + x];
                                        if (surfs && surfs.length === 0) {
                        if (!(isAssassin && surfs.isTree)) return false;
                    } else if (surfs && surfs.isBuilding && !surfs.isWall) {
                        return false;
                    } // Blocked by a solid building
                }
            }
        }
        let floorData = getFloorHeight({ y: 10000, radius: unit ? unit.radius : 0.4 }, cx, cz);
        let sy = floorData.y;
        
        if (lastY < 1.5) {
            const idxX = Math.round(cx) + 150;
            const idxZ = Math.round(cz) + 150;
            if (idxX >= 0 && idxX < 300 && idxZ >= 0 && idxZ < 300) {
                const surfs = pathGrid[idxZ * 300 + idxX];
                if (surfs && surfs.isOpenGate) sy = lastY;
            }
        }

        if (floorData.isRamp) {
            const dx = p2.x - p1.x;
            const dz = p2.z - p1.z;
            const dist = Math.hypot(dx, dz);
            if (dist > 0) {
                const dot = Math.abs((dx / dist) * floorData.rampDx + (dz / dist) * floorData.rampDz);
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
    const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(1, Math.ceil(dist * 5));
    let lastY = p1.y;
    for (let i = 1; i < steps; i++) {
        const cx = p1.x + (p2.x - p1.x) * (i / steps);
        const cz = p1.z + (p2.z - p1.z) * (i / steps);
        let floorData = getFloorHeight({ y: 10000, radius: p1.radius || 0.4 }, cx, cz);
        let sy = floorData.y;
        
        if (lastY < 1.5) {
            const idxX = Math.round(cx) + 150;
            const idxZ = Math.round(cz) + 150;
            if (idxX >= 0 && idxX < 300 && idxZ >= 0 && idxZ < 300) {
                const surfs = pathGrid[idxZ * 300 + idxX];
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
    for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const cx = attacker.x + (target.x - attacker.x) * t;
        const cz = attacker.z + (target.z - attacker.z) * t;
        const cy = startY + (endY - startY) * t;
        let floorData = getFloorHeight({ y: 10000 }, cx, cz);
        let blockHeight = floorData.y;
        const fX = Math.round(cx);
        const fZ = Math.round(cz);
        let wall = null;
        const cellIdx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((fX + 150) / SPATIAL_CELL_SIZE))) + Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((fZ + 150) / SPATIAL_CELL_SIZE))) * SPATIAL_WIDTH;
        const localBuildings = buildingGrid[cellIdx];
        if (localBuildings) {
            for (let b = 0; b < localBuildings.length; b++) {
                const e = localBuildings[b];
                if (!e.isDead) {
                    if (e.type === "wall_column" && e.isCrenulated && e.x === fX && e.z === fZ) {
                        wall = e;
                        break;
                    }
                    if (e.type === "tower" && e.footprint) {
                        const fp = e.footprint.find(p => p.x === fX && p.z === fZ);
                        if (fp && fp.isCren) {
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
            if (u.mesh.visible && !u.isPhasing && u !== unit && u.x !== undefined && u.z !== undefined && Math.hypot(u.x - tx, u.z - tz) < 15) {
                nearbyUnits.push(u);
            }
        }
    } else {
        // Fallback if activeUnits not provided
        for (let i = 0; i < entities.length; i++) {
            const u = entities[i];
            if (u && u.mesh.visible && u !== unit && u.baseSpeed > 0 && !u.isDead && u.x !== undefined && u.z !== undefined && Math.hypot(u.x - tx, u.z - tz) < 15) {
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
            if (nx < -150 || nx > 149 || nz < -150 || nz > 149) continue;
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
function findPath(unit, targetPos, targetRadius = 0) {
    if (unit) unit.pathBudgetExhausted = false;
    const isAssassin = unit && unit.weapon === "Assassin";
    let sx = Math.max(-150, Math.min(149, Math.round(unit.x)));
    let sz = Math.max(-150, Math.min(149, Math.round(unit.z)));
    let ex = Math.max(-150, Math.min(149, Math.round(targetPos.x)));
    let ez = Math.max(-150, Math.min(149, Math.round(targetPos.z)));
    let sy = unit.y;
    let sSurfaces = pathGrid[(sz + 150) * 300 + (sx + 150)];
    let roofJumpExitPoint = null;
    if (sSurfaces && (sSurfaces.length === 0 || (!isAssassin && sSurfaces.isBuilding && !sSurfaces.isWall))) {
        let bestDist = Infinity;
        let bestX = sx, bestZ = sz;
        let found = false;
        for(let r=1; r<=15 && !found; r++) {
            for(let dx=-r; dx<=r; dx++) {
                for(let dz=-r; dz<=r; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) === r) {
                        const nx = sx + dx, nz = sz + dz;
                        if (nx >= -150 && nx < 150 && nz >= -150 && nz < 150) {
                            let surf = pathGrid[(nz + 150) * 300 + (nx + 150)];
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
            const bSurf = pathGrid[(sz + 150) * 300 + (sx + 150)];
            sy = (bSurf && bSurf.length > 0) ? bSurf[0] : getTerrainHeight(sx, sz);
            roofJumpExitPoint = new THREE.Vector3(bestX, sy, bestZ);
        }
    }
    let tSurfaces = pathGrid[(ez + 150) * 300 + (ex + 150)];
    if (tSurfaces && (tSurfaces.length === 0 || (!isAssassin && tSurfaces.isBuilding && !tSurfaces.isWall))) {
        let bestDist = Infinity;
        let bestX = ex, bestZ = ez;
        let found = false;
        for(let r=1; r<=15 && !found; r++) {
            for(let dx=-r; dx<=r; dx++) {
                for(let dz=-r; dz<=r; dz++) {
                    if (Math.max(Math.abs(dx), Math.abs(dz)) === r) {
                        const nx = ex + dx, nz = ez + dz;
                        if (nx >= -150 && nx < 150 && nz >= -150 && nz < 150) {
                            let surf = pathGrid[(nz + 150) * 300 + (nx + 150)];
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
    const sIdx = (sz + 150) * 300 + (sx + 150);
    const eIdx = (ez + 150) * 300 + (ex + 150);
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
                        if (nx >= -150 && nx < 150 && nz >= -150 && nz < 150) {
                            const nIdx = (nz + 150) * 300 + (nx + 150);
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
                    if (cx >= -150 && cx < 150 && cz >= -150 && cz < 150) {
                        const idx = (cz + 150) * 300 + (cx + 150);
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
    const nodes = new Map();
    const openHeap = new BinaryHeap(n => n.f);
    const startNode = { x: sx, y: sy, z: sz, g: 0, f: 0, parent: null, closed: false };
    const startKey = (sz + 150) * 300 + (sx + 150) + Math.floor(sy * 10) * 90000;
    nodes.set(startKey, startNode);
    openHeap.push(startNode);
    let maxNodes = 15000;
    let bestNode = startNode;
    let bestH = Infinity;
    while (openHeap.size() > 0) {
        const isBudgetExhausted = window.pathNodesEvaluatedThisFrame !== undefined && window.pathNodesEvaluatedThisFrame > 150000;
        if (--maxNodes <= 0 || isBudgetExhausted) {
            const path = [];
            let curr = bestNode;
            while (curr && curr.parent) {
                path.push(new THREE.Vector3(curr.x, curr.y, curr.z));
                curr = curr.parent;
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
        const current = openHeap.pop();
        current.closed = true;
        
        const cdx = Math.abs(current.x - ex);
        const cdz = Math.abs(current.z - ez);
        const currentH = (cdx + cdz) - 0.586 * Math.min(cdx, cdz);
        if (currentH < bestH) {
            bestH = currentH;
            bestNode = current;
        }
        
        let yTolerance = Math.max(1.5, targetRadius);
        if (unit && unit.workerBuilding && (unit.workerBuilding.type === "wall_column" || unit.workerBuilding.type === "wall_ramp" || unit.workerBuilding.type === "gatehouse" || unit.workerBuilding.type === "tower" || unit.workerBuilding.type === "tower_tile")) {
            yTolerance = 12.0;
        }
        if ((targetRadius === 0 && current.x === ex && current.z === ez && Math.abs(current.y - targetPos.y) < 1.0) || (targetRadius > 0 && Math.hypot(current.x - targetPos.x, current.z - targetPos.z) <= targetRadius && Math.abs(current.y - targetPos.y) <= yTolerance)) {
            const path = [];
            let curr = current;
            while (curr.parent) {
                path.push(new THREE.Vector3(curr.x, curr.y, curr.z));
                curr = curr.parent;
            }
            if (targetRadius === 0) {
                if (path.length > 0) {
                    path[0].x = targetPos.x;
                    path[0].z = targetPos.z;
                } else {
                    path.push(new THREE.Vector3(targetPos.x, current.y, targetPos.z));
                }
            } else if (path.length === 0) {
                path.push(new THREE.Vector3(current.x, current.y, current.z));
            }
            path.reverse();
            if (roofJumpExitPoint) path.unshift(roofJumpExitPoint.clone());
            return smoothPath(path, unit);
        }
        const neighbors = [
            {x: current.x, z: current.z - 1, cost: 1},
            {x: current.x, z: current.z + 1, cost: 1},
            {x: current.x - 1, z: current.z, cost: 1},
            {x: current.x + 1, z: current.z, cost: 1},
            {x: current.x - 1, z: current.z - 1, cost: 1.414},
            {x: current.x + 1, z: current.z - 1, cost: 1.414},
            {x: current.x - 1, z: current.z + 1, cost: 1.414},
            {x: current.x + 1, z: current.z + 1, cost: 1.414},
            {x: current.x, z: current.z, cost: 0.5}
        ];
        for (let i = 0; i < neighbors.length; i++) {
            const nx = neighbors[i].x;
            const nz = neighbors[i].z;
            const dx = nx - current.x;
            const dz = nz - current.z;
            if (nx < -150 || nx >= 150 || nz < -150 || nz >= 150) continue;
            const idx = (nz + 150) * 300 + (nx + 150);
            const currIdx = (current.z + 150) * 300 + (current.x + 150);
            const isNextRamp = rampGrid[idx];
            const isCurrRamp = rampGrid[currIdx];
            if (isNextRamp && !isCurrRamp) {
                if (isNextRamp === 1 && Math.abs(dz) > 0) continue;
                if (isNextRamp === 2 && Math.abs(dx) > 0) continue;
            } else if (!isNextRamp && isCurrRamp) {
                if (isCurrRamp === 1 && Math.abs(dz) > 0) continue;
                if (isCurrRamp === 2 && Math.abs(dx) > 0) continue;
            }
                        let nSurfs = pathGrid[idx];
            if (!nSurfs) {
                nSurfs = [ getTerrainHeight(nx, nz) ];
            }
            if (nSurfs.length === 0) {
                if (unit && unit.weapon === "Assassin" && nSurfs.isTree) {
                    nSurfs = [ getTerrainHeight(nx, nz) ];
                } else {
                    continue;
                }
            }
            for (let s = 0; s < nSurfs.length; s++) {
                const ny = nSurfs[s];
                const isSiege = unit && unit.type && unit.type.startsWith("siege_");
                const isVerticalTeleport = (dx === 0 && dz === 0);
                
                let extraCost = 0;
                
                if (isVerticalTeleport) {
                    if (isSiege && !(nSurfs.isTower && !nSurfs.isOpenGate)) continue; // Siege units can only use tower elevators
                    const currentValid = nSurfs.some(y => Math.abs(y - current.y) < 0.8);
                    if (!currentValid) continue;
                    if (ny === current.y) continue;
                } else {
                    const c = clearanceGrid[idx];
                    if (c === 0) {
                        if (unit && unit.radius > 0.5) continue;
                    } else if (c === 1) {
                        extraCost += 0.5;
                        if (unit && unit.radius > 0.5) {
                            const wL = clearanceGrid[idx - 1] === 0;
                            const wR = clearanceGrid[idx + 1] === 0;
                            if (wL && wR) continue;
                            const wU = clearanceGrid[idx - 300] === 0;
                            const wD = clearanceGrid[idx + 300] === 0;
                            if (wU && wD) continue;
                            const wTL = clearanceGrid[idx - 301] === 0;
                            const wBR = clearanceGrid[idx + 301] === 0;
                            if (wTL && wBR) continue;
                            const wTR = clearanceGrid[idx - 299] === 0;
                            const wBL = clearanceGrid[idx + 299] === 0;
                            if (wTR && wBL) continue;
                        }
                    }

                    if (isSiege) {
                        const dist = Math.hypot(dx, dz);
                        let slopeLimit = Math.tan(15 * Math.PI / 180) * dist;
                        const cIdx = (current.z + 150) * 300 + (current.x + 150);
                        const isCBuilding = pathGrid[cIdx] && pathGrid[cIdx].isBuilding;
                        const isNBuilding = pathGrid[idx] && pathGrid[idx].isBuilding;
                        if (isCBuilding || isNBuilding) slopeLimit = Math.max(slopeLimit, 0.8);
                        if (Math.abs(ny - current.y) > slopeLimit) continue;
                    } else {
                        let maxJumpUp = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : 0.8;
                        const cIdx = (current.z + 150) * 300 + (current.x + 150);
                        const isBuilding = pathGrid[cIdx] && pathGrid[cIdx].isBuilding;
                        const isElevatedAboveGround = current.y > getTerrainHeight(current.x, current.z) + 0.5;
                        const isRoofDrop = ((isBuilding && !pathGrid[cIdx].isWall) || (isElevatedAboveGround && (!pathGrid[cIdx] || !pathGrid[cIdx].isWall))) ? 10.0 : 1.2;
                        let maxJumpDown = (isCurrRamp === 1 || isCurrRamp === 2 || isNextRamp === 1 || isNextRamp === 2) ? 1.6 : isRoofDrop;
                        const currSurfs = pathGrid[cIdx];
                        const nextSurfs = pathGrid[idx];
                        if (currSurfs) {
                            if (nextSurfs) {
                                const cElevated = current.y > getTerrainHeight(current.x, current.z) + 0.5;
                                const nElevated = ny > getTerrainHeight(nx, nz) + 0.5;
                                // Tower/Wall jump hacks removed to force A* to use elevator paths (just like Gatehouses)
                            }
                        }
                        if (unit && unit.weapon === "Assassin") {
                            maxJumpUp = 999;
                            maxJumpDown = 999;
                        }
                        if (ny > current.y && (ny - current.y) > maxJumpUp) continue;
                        if (ny < current.y && (current.y - ny) > maxJumpDown) continue;
                    }
                }
                if (neighbors[i].cost > 1.1) {
                    const checkBlock = (cx, cz, cy) => {
                        let surfs = pathGrid[(cz + 150) * 300 + (cx + 150)];
                        if (!surfs) surfs = [ getTerrainHeight(cx, cz) ];
                        if (surfs.length === 0) return true;
                        const cRamp = rampGrid[(cz + 150) * 300 + (cx + 150)];
                        let jumpUp = (isCurrRamp === 1 || isCurrRamp === 2 || cRamp === 1 || cRamp === 2) ? 1.6 : 0.8;
                        let jumpDown = (isCurrRamp === 1 || isCurrRamp === 2 || cRamp === 1 || cRamp === 2) ? 1.6 : 1.2;
                        if (unit && unit.weapon === "Assassin") {
                            jumpUp = 999;
                            jumpDown = 999;
                        }
                        return !surfs.some(y => (y - cy) <= jumpUp && (cy - y) <= jumpDown);
                    };
                    const b1 = checkBlock(nx, current.z, current.y);
                    const b2 = checkBlock(current.x, nz, current.y);
                    const isWallJump = current.y > getTerrainHeight(current.x, current.z) + 0.5 && ny > getTerrainHeight(nx, nz) + 0.5;
                    if ((b1 || b2) && !isWallJump) continue;
                }
                const key = (nz + 150) * 300 + (nx + 150) + Math.floor(ny * 10) * 90000;
                let neighbor = nodes.get(key);
                if (neighbor && neighbor.closed) continue;
                const gScore = current.g + neighbors[i].cost + extraCost;
                let visited = !!neighbor;
                if (!visited || gScore < neighbor.g) {
                    if (!visited) {
                        neighbor = { x: nx, y: ny, z: nz };
                        nodes.set(key, neighbor);
                    }
                    neighbor.parent = current;
                    neighbor.g = gScore;
                    const dx = Math.abs(nx - ex);
                    const dz = Math.abs(nz - ez);
                    const hScore = (dx + dz) - 0.586 * Math.min(dx, dz);
                    // Add a small tie-breaker to prefer straight lines
                    neighbor.f = neighbor.g + hScore * 1.001;
                    if (!visited) {
                        openHeap.push(neighbor);
                    } else {
                        openHeap.rescoreElement(neighbor);
                    }
                }
            }
        }
    }
    return null;
}
// --- TERRAIN INTERSECTION (RAYCASTING) ---
function getTerrainIntersection(mouseX, mouseY) {
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(
        (mouseX / window.innerWidth) * 2 - 1,
        -(mouseY / window.innerHeight) * 2 + 1
    );
    raycaster.setFromCamera(mouse, camera);
    const checkObjects = [terrainMesh];
    entities.forEach(e => {
        if (!e.isPlanned && !e.isDead && e.mesh && (e.type === "wall_column" || e.type === "gatehouse" || e.type === "keep" || e.type === "wall_ramp" || e.type === "tower_tile")) {
            checkObjects.push(e.mesh);
        }
    });
    const intersects = raycaster.intersectObjects(checkObjects, true).filter(h => !h.object.isCosmetic);
    if (intersects.length > 0) {
        const pt = intersects[0].point.clone();
        let root = intersects[0].object;
        while (root.parent && root.parent !== scene) {
            root = root.parent;
        }
        const hitEnt = entities.find(ent => ent.mesh === root);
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
