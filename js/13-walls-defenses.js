// --- WALLS & DEFENSES LOGIC ---
function getWallPoints(startPt, endPt, mode, opts) {
    const pts = [];
    const sx = Math.round(startPt.x);
    const sz = Math.round(startPt.z);
    const ex = Math.round(endPt.x);
    const ez = Math.round(endPt.z);
    const thickness = (mode === "tower" || mode === "gatehouse")
        ? 1
        : ((opts && typeof opts.thickness === "number") ? opts.thickness : (parseInt(document.getElementById("wall-thickness")?.value) || 1));
    const addPt = (x, z) => {
        if (thickness === 1) {
            pts.push({x, z});
            return;
        }
        const rad = Math.floor(thickness / 2);
        const isEven = thickness % 2 === 0;
        let shouldTrim = false;
        if (thickness >= 3) {
            if (mode === "circle" || mode === "freehand") {
                shouldTrim = true;
            } else if (mode === "line" || mode === "ramp") {
                if (sx !== ex && sz !== ez) shouldTrim = true;
            }
        }
        for(let ox = -rad; ox <= rad; ox++) {
            for(let oz = -rad; oz <= rad; oz++) {
                if(isEven && (ox === rad || oz === rad)) continue;
                // Trim the corners of the square brush for thicknesses >= 3
                // This prevents diagonal walls and circles from becoming extra thick
                if (shouldTrim) {
                    if (!isEven && Math.abs(ox) === rad && Math.abs(oz) === rad) continue;
                    if (isEven && (ox === -rad || ox === rad - 1) && (oz === -rad || oz === rad - 1)) continue;
                }
                pts.push({x: x + ox, z: z + oz});
            }
        }
    };
    if (mode === "line" || mode === "ramp") {
        const steps = Math.max(1, Math.max(Math.abs(ex - sx), Math.abs(ez - sz)));
        for (let i = 0; i <= steps; i++) {
            addPt(Math.round(sx + (ex - sx) * (i / steps)), Math.round(sz + (ez - sz) * (i / steps)));
        }
    } else if (mode === "box") {
        const minX = Math.min(sx, ex);
        const maxX = Math.max(sx, ex);
        const minZ = Math.min(sz, ez);
        const maxZ = Math.max(sz, ez);
        for (let x = minX; x <= maxX; x++) {
            addPt(x, minZ);
            addPt(x, maxZ);
        }
        for (let z = minZ + 1; z <= maxZ - 1; z++) {
            addPt(minX, z);
            addPt(maxX, z);
        }
    } else if (mode === "circle") {
        const radius = Math.round(Math.hypot(ex - sx, ez - sz));
        for (let x = sx - radius; x <= sx + radius; x++) {
            for (let z = sz - radius; z <= sz + radius; z++) {
                if (Math.abs(Math.hypot(x - sx, z - sz) - radius) <= 0.5) {
                    addPt(x, z);
                }
            }
        }
    } else if (mode === "tower") {
        const radius = Math.max(1, Math.min(5, Math.round(Math.hypot(ex - sx, ez - sz))));
        for (let x = sx - radius; x <= sx + radius; x++) {
            for (let z = sz - radius; z <= sz + radius; z++) {
                if (Math.hypot(x - sx, z - sz) <= radius + 0.3) {
                    addPt(x, z);
                }
            }
        }
    } else if (mode === "freehand") {
        const fhPath = (opts && Array.isArray(opts.freehandPath)) ? opts.freehandPath : wallFreehandPath;
        const draggingNow = (opts && opts.hasFreehandPath !== undefined) ? opts.hasFreehandPath : isDragging;
        if (!draggingNow) {
            addPt(sx, sz);
        } else {
            for (let i = 0; i < fhPath.length - 1; i++) {
                const p1 = fhPath[i];
                const p2 = fhPath[i+1];
                const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
                const steps = Math.max(1, Math.ceil(dist * 2));
                for (let j = 0; j <= steps; j++) {
                    addPt(Math.round(p1.x + (p2.x - p1.x) * (j / steps)), Math.round(p1.z + (p2.z - p1.z) * (j / steps)));
                }
            }
            if (fhPath.length === 1) {
                addPt(Math.round(fhPath[0].x), Math.round(fhPath[0].z));
            }
        }
    }
    const unique = [];
    const seen = new Set();
    pts.forEach(p => {
        const k = `${p.x},${p.z}`;
        if (!seen.has(k)) {
            seen.add(k);
            unique.push(p);
        }
    });
    return unique;
}
let lastGhostUpdateKey = "";
let _wallGhostCacheVer = -1;
let _wallGhostOldWallMap = null;
let _wallGhostOverlapWallMap = null;
let _wallGhostBlockingBuildings = null;
let _wallGhostGatehouses = null;
let _wallGhostWallLike = null;

function _ensureWallGhostLookupCache() {
    if (buildingGridDirty) rebuildBuildingGrid();
    const ver = window.__buildingGridVersion || 0;
    if (_wallGhostCacheVer === ver && _wallGhostOldWallMap) return;
    _wallGhostCacheVer = ver;
    const oldWallMap = new Map();
    const overlapWallMap = new Map();
    const blockingBuildings = [];
    const gatehouses = [];
    const wallLike = [];
    for (let i = 0; i < entities.length; i++) {
        const o = entities[i];
        if (o.isDead || o.state === "dead") continue;
        if (BUILDING_TYPES[o.type] && o.type !== "keep" && o.type !== "gatehouse" && o.type !== "wall_column" && o.type !== "wall_ramp" && o.type !== "tower") {
            blockingBuildings.push(o);
        }
        if (o.type === "gatehouse" && !o.isPlanned) {
            gatehouses.push(o);
        }
        if (o.type === "wall_column" || o.type === "wall_ramp" || o.type === "gatehouse" || o.type === "tower") {
            wallLike.push(o);
        }
        if (o.isPlanned) continue;
        const k = `${o.x},${o.z}`;
        if (o.type === "wall_column" || o.type === "gatehouse") {
            oldWallMap.set(k, o);
        }
        if (o.type === "wall_column" || o.type === "wall_ramp" || o.type === "gatehouse") {
            overlapWallMap.set(k, o);
        }
        if (o.type === "tower" && o.footprint) {
            for (let j = 0; j < o.footprint.length; j++) {
                const fKey = `${o.footprint[j].x},${o.footprint[j].z}`;
                oldWallMap.set(fKey, o);
                overlapWallMap.set(fKey, o);
            }
        }
    }
    _wallGhostOldWallMap = oldWallMap;
    _wallGhostOverlapWallMap = overlapWallMap;
    _wallGhostBlockingBuildings = blockingBuildings;
    _wallGhostGatehouses = gatehouses;
    _wallGhostWallLike = wallLike;
}

function updateWallGhosts(startPt, endPt) {
    const hVal = parseInt(document.getElementById("wall-height")?.value, 10);
    const height = isNaN(hVal) ? 3 : hVal;
    const slopeDeg = parseInt(document.getElementById("wall-slope")?.value) || 0;
    const sx = Math.round(startPt.x), sz = Math.round(startPt.z);
    const ex = Math.round(endPt.x), ez = Math.round(endPt.z);
    const materialElem = document.querySelector('input[name="wall-material"]:checked');
    const material = materialElem ? materialElem.value : "stone";
    const crenulatedElem = document.getElementById("chk-wall-crenulated");
    const doCrenulate = crenulatedElem ? crenulatedElem.checked : false;
    const thickness = parseInt(document.getElementById("wall-thickness")?.value) || 1;
    let key = `${wallDrawMode}_${sx}_${sz}_${ex}_${ez}_${height}_${slopeDeg}_${material}_${doCrenulate}_${thickness}`;
    if (wallDrawMode === "freehand") key += `_${wallFreehandPath.length}`;
    if (key === lastGhostUpdateKey && wallGhosts.length > 0) return;
    lastGhostUpdateKey = key;
    clearWallGhosts();

    _ensureWallGhostLookupCache();
    const oldWallMap = _wallGhostOldWallMap;
    const overlapWallMap = _wallGhostOverlapWallMap;
    const blockingBuildings = _wallGhostBlockingBuildings;
    const gatehouses = _wallGhostGatehouses;

    const baseMat = window.blueprintMaterials[material] || window.blueprintMaterials.stone;

    if (wallDrawMode === "delete" || wallDrawMode === "delete_building") {
        const minX = Math.min(Math.round(startPt.x), Math.round(endPt.x));
        const maxX = Math.max(Math.round(startPt.x), Math.round(endPt.x));
        const minZ = Math.min(Math.round(startPt.z), Math.round(endPt.z));
        const maxZ = Math.max(Math.round(startPt.z), Math.round(endPt.z));
        const dimX = Math.max(1, maxX - minX + 1);
        const dimZ = Math.max(1, maxZ - minZ + 1);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(dimX, 0.5, dimZ), window.blueprintMaterials.delete);
        const cx = minX + dimX/2 - 0.5;
        const cz = minZ + dimZ/2 - 0.5;
        const cy = getFloorHeight({faction: localFaction, y:100}, cx, cz).y;
        mesh.position.set(cx, cy + 0.25, cz);
        scene.add(mesh);
        wallGhosts.push(mesh);
        return;
    }

    const pts = getWallPoints(startPt, endPt, wallDrawMode);
    const ptSet = new Set(pts.map(p => `${p.x},${p.z}`));
    pts.forEach(p => {
        const isInner = ptSet.has(`${p.x},${p.z-1}`) && ptSet.has(`${p.x},${p.z+1}`) && ptSet.has(`${p.x-1},${p.z}`) && ptSet.has(`${p.x+1},${p.z}`);
        p.isOuter = !isInner;
        p.isCren = (doCrenulate || wallDrawMode === 'tower') && p.isOuter && wallDrawMode !== 'gatehouse';
    });

    if (wallDrawMode === "gatehouse" || wallDrawMode === "tower") {
        let minX = Math.min(Math.round(startPt.x), Math.round(endPt.x));
        let maxX = Math.max(Math.round(startPt.x), Math.round(endPt.x));
        let minZ = Math.min(Math.round(startPt.z), Math.round(endPt.z));
        let maxZ = Math.max(Math.round(startPt.z), Math.round(endPt.z));
        if (wallDrawMode === "tower") {
            const radius = Math.max(1, Math.min(5, Math.round(Math.hypot(Math.round(endPt.x) - Math.round(startPt.x), Math.round(endPt.z) - Math.round(startPt.z)))));
            minX = Math.round(startPt.x) - radius;
            maxX = Math.round(startPt.x) + radius;
            minZ = Math.round(startPt.z) - radius;
            maxZ = Math.round(startPt.z) + radius;
        }
        const isBlocked = blockingBuildings.some(o => {
            const hw = (o.dimX !== undefined ? o.dimX : ((o.radius || 0.5) * 2)) / 2;
            const hd = (o.dimZ !== undefined ? o.dimZ : ((o.radius || 0.5) * 2)) / 2;
            if (o.type === "tower" && o.footprint) {
                return pts.some(p => o.footprint.some(f => Math.abs(f.x - p.x) < 0.5 && Math.abs(f.z - p.z) < 0.5));
            } else if (wallDrawMode === "tower") {
                return pts.some(p => Math.abs(o.x - p.x) < hw + 0.5 - 0.05 && Math.abs(o.z - p.z) < hd + 0.5 - 0.05);
            }
            return Math.max(minX - 0.5, o.x - hw) < Math.min(maxX + 0.5, o.x + hw) - 0.05 &&
                   Math.max(minZ - 0.5, o.z - hd) < Math.min(maxZ + 0.5, o.z + hd) - 0.05;
        });
        const allOverlaps = _wallGhostWallLike.filter(o => {
            if (o.type === "tower" && o.footprint) {
                return pts.some(p => o.footprint.some(f => Math.abs(f.x - p.x) < 0.5 && Math.abs(f.z - p.z) < 0.5));
            }
            return o.x >= minX - 0.5 && o.x <= maxX + 0.5 && o.z >= minZ - 0.5 && o.z <= maxZ + 0.5;
        });
        let totalCost = 0;
        const dimX = Math.max(1, maxX - minX + 1);
        const dimZ = Math.max(1, maxZ - minZ + 1);
        if (wallDrawMode === "tower") {
            totalCost = pts.length * (height + 2) * 2;
        } else {
            totalCost = dimX * height * dimZ * 2;
        }
        const ledger = getLedger(localFaction);
        const available = material === "stone" ? ledger.stone.spendable : ledger.wood.spendable;
        let isPoor = false;
        let finalMat = baseMat;
        if (isBlocked) {
            finalMat = window.blueprintMaterials.blocked;
        } else if (totalCost > available) {
            finalMat = window.blueprintMaterials.poor;
            isPoor = true;
        } else if (allOverlaps.length > 0) {
            finalMat = window.blueprintMaterials.overlap;
        }
        
        const tooltip = document.getElementById("wall-cost-tooltip");
        if (tooltip) {
            tooltip.style.display = "block";
            tooltip.style.left = (window.mouseX + 15) + "px";
            tooltip.style.top = (window.mouseY + 15) + "px";
            tooltip.style.color = isPoor ? "#ff5252" : "white";
            tooltip.innerHTML = `Cost: ${totalCost} ${material === "stone" ? "Stone" : "Wood"}`;
        }

        if (wallDrawMode === "tower") {
            pts.forEach(p => {
                const finalObj = window.getPooledBlueprintMesh();
                const mainMesh = finalObj.children[0];
                mainMesh.geometry = window.getBPGeo('box');
                mainMesh.scale.set(1.0, height + 2, 1.0);
                mainMesh.material = finalMat;
                mainMesh.position.set(0, 0, 0);
                mainMesh.rotation.set(0, 0, 0);
                finalObj.children[1].visible = false;
                finalObj.children[2].visible = false;
                const groundY = getTerrainHeight(p.x, p.z);
                finalObj.position.set(p.x, groundY + (height + 2)/2, p.z);
                wallGhosts.push(finalObj);
            });
            return;
        }
        
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(dimX, height, dimZ), finalMat);
        const cx = minX + dimX/2 - 0.5;
        const cz = minZ + dimZ/2 - 0.5;
        const cy = getFloorHeight({faction: localFaction, y:100}, cx, cz).y;
        mesh.position.set(cx, cy + height/2, cz);
        scene.add(mesh);
        wallGhosts.push(mesh);
        return;
    }

    const startRamp = { x: Math.round(startPt.x), z: Math.round(startPt.z) };
    const endRamp = { x: Math.round(endPt.x), z: Math.round(endPt.z) };
    const totalDist = Math.hypot(endRamp.x - startRamp.x, endRamp.z - startRamp.z);
    let dirX = 0, dirZ = 0;
    if (totalDist > 0) {
        dirX = (endRamp.x - startRamp.x) / totalDist;
        dirZ = (endRamp.z - startRamp.z) / totalDist;
    }
    const pivotX = startRamp.x - dirX * 0.5;
    const pivotZ = startRamp.z - dirZ * 0.5;
    let existingHeight = 0;
    
    const startOldWall = oldWallMap.get(`${startRamp.x},${startRamp.z}`);
    if (startOldWall) {
        existingHeight = startOldWall.type === "wall_column" && startOldWall.blocks ? startOldWall.blocks.length : startOldWall.height;
    }
    const startRoofY = getTerrainHeight(startRamp.x, startRamp.z) + Math.max(height, existingHeight);
    
    let endExistingHeight = -1;
    const endOldWallEntity = entities.find(o => (o.type === "wall_column" || o.type === "gatehouse") && !o.isPlanned && Math.hypot(o.x - endRamp.x, o.z - endRamp.z) < 1.5);
    if (endOldWallEntity) {
        endExistingHeight = endOldWallEntity.type === "wall_column" && endOldWallEntity.blocks ? endOldWallEntity.blocks.length : endOldWallEntity.height;
    }

    let totalCost = pts.reduce((sum, p) => {
        let actualH = height;
        if (wallDrawMode === "ramp") {
            const relativeDist = (p.x - startRamp.x)*dirX + (p.z - startRamp.z)*dirZ;
            if (relativeDist < -0.1) {
                p.skip = true;
                return sum;
            }
            const dist = (p.x - pivotX)*dirX + (p.z - pivotZ)*dirZ;
            const dh = Math.tan(Math.abs(slopeDeg) * -1 * Math.PI / 180) * dist;
            const exactRoofY = startRoofY + dh;
            const floorY = getTerrainHeight(p.x, p.z);
            if (exactRoofY <= floorY) actualH = 0;
            else if (Math.abs(dist - totalDist) < 0.5 && endExistingHeight >= 0 && Math.abs((exactRoofY - floorY) - endExistingHeight) <= 1.0) actualH = endExistingHeight;
            else actualH = exactRoofY - floorY;
        } else if (height === 0) {
            actualH = 0.1;
        }
        return sum + Math.max(1, Math.round(actualH) + (p.isCren ? 1 : 0));
    }, 0);

    const ledger = getLedger(localFaction);
    const available = material === "stone" ? ledger.stone.spendable : ledger.wood.spendable;
    let isPoor = false;
    if (totalCost > available) {
        isPoor = true;
    }
    
    const tooltip = document.getElementById("wall-cost-tooltip");
    if (tooltip) {
        tooltip.style.display = "block";
        tooltip.style.left = (window.mouseX + 15) + "px";
        tooltip.style.top = (window.mouseY + 15) + "px";
        tooltip.style.color = isPoor ? "#ff5252" : "white";
        tooltip.innerHTML = `Cost: ${totalCost} ${material === "stone" ? "Stone" : "Wood"}`;
    }

    pts.forEach(p => {
        if (p.skip) return;
        const blockingBuilding = blockingBuildings.find(o => {
            if (o.type === "tower" && o.footprint) {
                return o.footprint.some(f => Math.abs(f.x - p.x) < 0.5 && Math.abs(f.z - p.z) < 0.5);
            }
            const hw = (o.dimX !== undefined ? o.dimX : ((o.radius || 0.5) * 2)) / 2;
            const hd = (o.dimZ !== undefined ? o.dimZ : ((o.radius || 0.5) * 2)) / 2;
            return p.x >= o.x - hw && p.x <= o.x + hw && p.z >= o.z - hd && p.z <= o.z + hd;
        });
        const blockingGatehouse = gatehouses.find(o => {
            const hw = (o.dimX !== undefined ? o.dimX : ((o.radius || 0.5) * 2)) / 2;
            const hd = (o.dimZ !== undefined ? o.dimZ : ((o.radius || 0.5) * 2)) / 2;
            return p.x >= o.x - hw && p.x <= o.x + hw && p.z >= o.z - hd && p.z <= o.z + hd;
        });
        
        let actualH = height;
        let isBlockRamp = false;
        let exactRoofY = startRoofY;
        let isSidewalk = false;
        
        if (wallDrawMode === "ramp") {
            const relativeDist = (p.x - startRamp.x)*dirX + (p.z - startRamp.z)*dirZ;
            if (relativeDist < -0.1) return;
            const dist = (p.x - pivotX)*dirX + (p.z - pivotZ)*dirZ;
            const dh = Math.tan(Math.abs(slopeDeg) * -1 * Math.PI / 180) * dist;
            exactRoofY = startRoofY + dh;
            const floorY = getTerrainHeight(p.x, p.z);
            if (exactRoofY <= floorY) {
                isSidewalk = true;
                actualH = 0;
                isBlockRamp = true;
            } else if (Math.abs(dist - totalDist) < 0.5 && endExistingHeight >= 0 && Math.abs((exactRoofY - floorY) - endExistingHeight) <= 1.0) {
                actualH = endExistingHeight;
            } else {
                actualH = exactRoofY - floorY;
                isBlockRamp = true;
            }
        } else if (height === 0) {
            isSidewalk = true;
            actualH = 0.1;
        }

        const finalObj = window.getPooledBlueprintMesh();
        const mainMesh = finalObj.children[0];
        const crenSlopeMesh = finalObj.children[1];
        const crenTopMesh = finalObj.children[2];
        
        let baseH = isBlockRamp ? Math.max(3.0, actualH + 2.0) : actualH;
        
        if (isSidewalk) {
            const geo = new THREE.BoxGeometry(1.0, 0.2, 1.0);
            geo.isCustomBlueprintGeo = true;
            const pos = geo.attributes.position;
            const floorY = getTerrainHeight(p.x, p.z);
            for (let i = 0; i < pos.count; i++) {
                const vx = pos.getX(i);
                const vz = pos.getZ(i);
                const terrainY = getTerrainHeight(p.x + vx, p.z + vz);
                pos.setY(i, (terrainY - floorY) + (pos.getY(i) > 0 ? 0.2 : 0));
            }
            geo.computeVertexNormals();
            mainMesh.geometry = geo;
            mainMesh.scale.set(1, 1, 1);
        } else {
            if (actualH <= 0.11 && !isBlockRamp) {
                mainMesh.geometry = window.getBPGeo('box');
                mainMesh.scale.set(1.0, 0.2, 1.0);
            } else {
                if (isBlockRamp) {
                    const geo = new THREE.BoxGeometry(1.05, baseH + 0.05, 1.05);
                    geo.isCustomBlueprintGeo = true;
                    const pos = geo.attributes.position;
                    for (let i = 0; i < pos.count; i++) {
                        if (pos.getY(i) > 0) {
                            const vx = pos.getX(i);
                            const vz = pos.getZ(i);
                            const dot = vx * dirX + vz * dirZ;
                            const extraH = dot * Math.tan(Math.abs(slopeDeg) * -1 * Math.PI / 180);
                            const desiredLocalY = (actualH / 2) + extraH;
                            pos.setY(i, desiredLocalY);
                        }
                    }
                    geo.computeVertexNormals();
                    mainMesh.geometry = geo;
                    mainMesh.scale.set(1, 1, 1);
                } else {
                    mainMesh.geometry = window.getBPGeo('box');
                    mainMesh.scale.set(1.05, baseH + 0.05, 1.05);
                }
            }
        }

        let pMat = baseMat;
        if (blockingBuilding || blockingGatehouse) {
            pMat = window.blueprintMaterials.blocked;
        } else if (isPoor) {
            pMat = window.blueprintMaterials.poor;
        } else if (oldWallMap.has(`${p.x},${p.z}`)) {
            pMat = window.blueprintMaterials.overlap;
        } else if (overlapWallMap.has(`${p.x},${p.z}`)) {
            pMat = window.blueprintMaterials.overlap;
        }

        mainMesh.material = pMat;
        
        if (p.isCren && !isBlockRamp && actualH > 0) {
            crenSlopeMesh.visible = true;
            crenTopMesh.visible = true;
            crenSlopeMesh.material = pMat;
            crenTopMesh.material = pMat;
            
            mainMesh.position.y = actualH/2;
            crenSlopeMesh.position.y = actualH + 0.25;
            crenTopMesh.position.y = actualH + 0.5;
        } else {
            crenSlopeMesh.visible = false;
            crenTopMesh.visible = false;
            if (actualH <= 0.11) mainMesh.position.y = 0;
            else mainMesh.position.y = actualH/2;
        }
        
        if (actualH === 0 && !isSidewalk) {
            finalObj.position.set(p.x, getTerrainHeight(p.x, p.z), p.z);
        } else {
            const cy = getTerrainHeight(p.x, p.z);
            finalObj.position.set(p.x, cy, p.z);
        }
        wallGhosts.push(finalObj);
    });
}
function commitWallDraw(startPt, endPt, opts, faction) {
    const ownerFac = faction || localFaction;
    const prevNextId = nextEntityId;
    const isLocalOwner = (ownerFac === localFaction);
    const materialElem = document.querySelector('input[name="wall-material"]:checked');
    const crenulatedElem = document.getElementById("chk-wall-crenulated");
    const hValDom = parseInt(document.getElementById("wall-height")?.value, 10);
    const resolvedOpts = opts || {
        mode: wallDrawMode,
        thickness: parseInt(document.getElementById("wall-thickness")?.value, 10) || 1,
        material: materialElem ? materialElem.value : "stone",
        doCrenulate: crenulatedElem ? !!crenulatedElem.checked : false,
        height: isNaN(hValDom) ? 3 : hValDom,
        slopeDeg: parseInt(document.getElementById("wall-slope")?.value, 10) || -45,
        freehandPath: (wallDrawMode === "freehand" && Array.isArray(wallFreehandPath))
            ? wallFreehandPath.map(p => ({ x: p.x, z: p.z }))
            : [],
        hasFreehandPath: !!isDragging
    };
    const drawMode = resolvedOpts.mode;
    if (!drawMode) return;

    if (!opts && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const q = v => Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
        const netOpts = Object.assign({}, resolvedOpts);
        if (Array.isArray(resolvedOpts.freehandPath) && resolvedOpts.freehandPath.length > 0) {
            netOpts.freehandPath = resolvedOpts.freehandPath.map(p => ({ x: q(p.x), z: q(p.z) }));
        }
        window.PvpCommands.queue({
            type: "wall_draw",
            startPt: { x: q(startPt.x), z: q(startPt.z) },
            endPt: { x: q(endPt.x), z: q(endPt.z) },
            opts: netOpts
        });
        return;
    }

    if (drawMode === "delete_building" || drawMode === "delete") {
        const minX = Math.min(startPt.x, endPt.x);
        const maxX = Math.max(startPt.x, endPt.x);
        const minZ = Math.min(startPt.z, endPt.z);
        const maxZ = Math.max(startPt.z, endPt.z);
        let toDelete = [];
        if (drawMode === "delete") {
            toDelete = entities.filter(e =>
                e.faction === ownerFac && (e.type === "wall_column" || e.type === "gatehouse" || e.type === "tower") &&
                e.x >= minX - e.radius && e.x <= maxX + e.radius &&
                e.z >= minZ - e.radius && e.z <= maxZ + e.radius
            );
        } else {
            toDelete = entities.filter(e =>
                e.faction === ownerFac && e.baseSpeed === 0 && e.type !== "tree" && e.type !== "iron" && e.type !== "stone" && e.type !== "gold" && e.type !== "keep" &&
                e.x >= minX - e.radius && e.x <= maxX + e.radius &&
                e.z >= minZ - e.radius && e.z <= maxZ + e.radius
            );
        }
        const fRes = getFactionResources(ownerFac);
        toDelete.forEach(e => {
            if (!e.isPlanned) {
                let hpRatio = e.health / (e.maxHealth || 1);
                if (isNaN(hpRatio) || hpRatio < 0) hpRatio = 0;
                const factor = 0.5 * hpRatio;
                if (e.type === "wall_column" || e.type === "gatehouse" || e.type === "wall_ramp" || e.type === "tower") {
                    const cost = e.resourcesNeededTotal || 1;
                    const rType = e.material || "stone";
                    fRes[rType] += Math.floor(cost * factor);
                } else if (BUILDING_TYPES[e.type]) {
                    let rType = e.material || ((e.type === "wall_column" || e.type === "gatehouse" || e.type === "wall_ramp" || e.type === "tower") ? "stone" : "wood");
                    const matCost = e.resourcesNeededTotal !== undefined ? e.resourcesNeededTotal : (BUILDING_TYPES[e.type].cost || 0);
                    const gCost = e.paidGoldCost !== undefined ? e.paidGoldCost : (BUILDING_TYPES[e.type].goldCost || 0);
                    const iCost = e.paidIronCost !== undefined ? e.paidIronCost : (BUILDING_TYPES[e.type].ironCost || 0);
                    fRes[rType] += Math.floor(matCost * factor);
                    const goldRefundAmt = Math.floor(gCost * factor);
                    fRes.gold += goldRefundAmt;
                    if (goldRefundAmt > 0 && window.MatchStats) window.MatchStats.recordGoldRefunded(ownerFac, "construction", goldRefundAmt);
                    if (iCost) {
                        fRes.iron += Math.floor(iCost * factor);
                    }
                }
            }
            triggerDeath(e, null);
        });
        if (isLocalOwner) updateUI();
        return;
    }
    const pts = getWallPoints(startPt, endPt, drawMode, resolvedOpts);
    const material = resolvedOpts.material || "stone";
    const doCrenulate = !!resolvedOpts.doCrenulate;
    const ptSet = new Set(pts.map(p => `${p.x},${p.z}`));
    pts.forEach(p => {
        const isInner = ptSet.has(`${p.x},${p.z-1}`) && ptSet.has(`${p.x},${p.z+1}`) && ptSet.has(`${p.x-1},${p.z}`) && ptSet.has(`${p.x+1},${p.z}`);
        p.isOuter = !isInner;
        p.isCren = (doCrenulate || drawMode === 'tower') && p.isOuter && drawMode !== 'gatehouse';
    });
    // Check costs
    let totalCost = 0;
    const height = (typeof resolvedOpts.height === "number" && !isNaN(resolvedOpts.height)) ? resolvedOpts.height : 3;
    if (drawMode === "gatehouse" || drawMode === "tower") {
        let minX = Math.min(Math.round(startPt.x), Math.round(endPt.x));
        let maxX = Math.max(Math.round(startPt.x), Math.round(endPt.x));
        let minZ = Math.min(Math.round(startPt.z), Math.round(endPt.z));
        let maxZ = Math.max(Math.round(startPt.z), Math.round(endPt.z));
        if (drawMode === "tower") {
            const radius = Math.max(1, Math.min(5, Math.round(Math.hypot(Math.round(endPt.x) - Math.round(startPt.x), Math.round(endPt.z) - Math.round(startPt.z)))));
            minX = Math.round(startPt.x) - radius;
            maxX = Math.round(startPt.x) + radius;
            minZ = Math.round(startPt.z) - radius;
            maxZ = Math.round(startPt.z) + radius;
        }
        const blockingBuildings = entities.filter(o => BUILDING_TYPES[o.type] && o.type !== "keep" && o.type !== "wall_column" && o.type !== "wall_ramp" && o.type !== "gatehouse" && o.type !== "tower");
        const isBlocked = blockingBuildings.some(o => {
            const hw = (o.dimX !== undefined ? o.dimX : ((o.radius || 0.5) * 2)) / 2;
            const hd = (o.dimZ !== undefined ? o.dimZ : ((o.radius || 0.5) * 2)) / 2;
            if (o.type === "tower" && o.footprint) {
                return pts.some(p => o.footprint.some(f => Math.abs(f.x - p.x) < 0.5 && Math.abs(f.z - p.z) < 0.5));
            } else if (drawMode === "tower") {
                return pts.some(p => Math.abs(o.x - p.x) < hw + 0.5 - 0.05 && Math.abs(o.z - p.z) < hd + 0.5 - 0.05);
            }
            return Math.max(minX - 0.5, o.x - hw) < Math.min(maxX + 0.5, o.x + hw) - 0.05 &&
                   Math.max(minZ - 0.5, o.z - hd) < Math.min(maxZ + 0.5, o.z + hd) - 0.05;
        });
        
        const dimX = Math.max(1, maxX - minX + 1);
        const dimZ = Math.max(1, maxZ - minZ + 1);
        let allOverlaps = [];
        if (drawMode === "gatehouse") {
            allOverlaps = entities.filter(o => {
                if (!(o.type === "wall_column" || o.type === "wall_ramp" || o.type === "gatehouse")) return false;
                return o.x >= minX - 0.5 && o.x <= maxX + 0.5 && o.z >= minZ - 0.5 && o.z <= maxZ + 0.5;
            });
        } else if (drawMode === "tower") {
            const cx = minX + dimX/2 - 0.5;
            const cz = minZ + dimZ/2 - 0.5;
            const identicalTower = entities.find(o => o.type === "tower" && Math.abs(o.x - cx) < 0.1 && Math.abs(o.z - cz) < 0.1 && Math.abs(o.dimX - dimX) < 0.1);
            if (identicalTower) {
                if (isLocalOwner) {
                    showStatusLog(`Cannot stack identical towers!`);
                    if (typeof playSfx === "function") playSfx("ui_error");
                }
                return;
            }
        }
        
        if (isBlocked) {
            if (isLocalOwner) {
                showStatusLog(`Cannot place ${drawMode} over buildings!`);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        }
        if (drawMode === "tower") {
            totalCost = pts.length * (height + 2) * 2;
        } else {
            totalCost = dimX * height * dimZ * 2;
        }
        const ledger = getLedger(ownerFac);
        if (material === "stone" && ledger.stone.spendable < totalCost) {
            if (isLocalOwner) {
                showStatusLog("Missing Stone! Required: " + totalCost);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        } else if (material === "wood" && ledger.wood.spendable < totalCost) {
            if (isLocalOwner) {
                showStatusLog("Missing Wood! Required: " + totalCost);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        }
        const cx = minX + dimX/2 - 0.5;
        const cz = minZ + dimZ/2 - 0.5;
        const plannedOverlaps = allOverlaps.filter(o => o.isPlanned && o.faction === ownerFac);
        const builtOverlaps = allOverlaps.filter(o => !o.isPlanned && o.faction === ownerFac);
        plannedOverlaps.forEach(o => cancelPlannedBuilding(o.id, ownerFac));
        const e = createEntity(drawMode === "tower" ? "tower" : "gatehouse", ownerFac, cx, cz, true, null, { skipInitialMesh: true });
        e.material = material;
        e.armor = material === "wood" ? 5 : 9;
        e.resourcesNeededTotal = totalCost;
        e.escrow = 0;
        if (builtOverlaps.length > 0) {
            e.replacesEntityIds = builtOverlaps.map(o => o.id);
        }
        e.dimX = dimX;
        e.dimY = drawMode === "tower" ? height + 2 : height;
        e.height = e.dimY;
        e.dimZ = dimZ;
        if (drawMode === "tower") {
            e.radius = (dimX - 1) / 2;
            e.footprint = pts.map(p => ({ x: p.x, z: p.z, isCren: p.isCren }));
            e.maxHp = pts.length * e.height * 100;
            e.childTiles = [];
            pts.forEach(p => {
                const child = createEntity("tower_tile", ownerFac, p.x, p.z, true, null, { skipInitialMesh: true });
                child.parentId = e.id;
                child.material = material;
                child.dimX = 1;
                child.dimY = e.height;
                child.dimZ = 1;
                child.height = e.height;
                child.maxHealth = e.maxHp;
                child.health = e.maxHp;
                finalizeEntityMesh(child);
                e.childTiles.push(child.id);
            });
        } else {
            e.isOpen = true;
            e.maxHp = dimX * height * dimZ * 50;
        }
        e.maxHealth = e.maxHp;
        e.health = 1;
        finalizeEntityMesh(e);
    } else {
        // Pre-calculate heights to determine accurate total cost for ramps
        const slopeDeg = resolvedOpts.slopeDeg || -45;
        const startRamp = { x: Math.round(startPt.x), z: Math.round(startPt.z) };
        const endRamp = { x: Math.round(endPt.x), z: Math.round(endPt.z) };
        const totalDist = Math.hypot(endRamp.x - startRamp.x, endRamp.z - startRamp.z);
        let dirX = 0, dirZ = 0;
        if (totalDist > 0) {
            dirX = (endRamp.x - startRamp.x) / totalDist;
            dirZ = (endRamp.z - startRamp.z) / totalDist;
        }
        const pivotX = startRamp.x - dirX * 0.5;
        const pivotZ = startRamp.z - dirZ * 0.5;
        let existingHeight = 0;
        const startOldWall = entities.find(o => (o.type === "wall_column" || o.type === "gatehouse") && !o.isPlanned && Math.hypot(o.x - startRamp.x, o.z - startRamp.z) < 0.5);
        if (startOldWall) {
            existingHeight = startOldWall.type === "wall_column" && startOldWall.blocks ? startOldWall.blocks.length : startOldWall.height;
        }
        const startRoofY = getTerrainHeight(startRamp.x, startRamp.z) + Math.max(height, existingHeight);
        let endExistingHeight = -1;
        const endOldWall = entities.find(o => (o.type === "wall_column" || o.type === "gatehouse") && !o.isPlanned && Math.hypot(o.x - endRamp.x, o.z - endRamp.z) < 1.5);
        if (endOldWall) {
            endExistingHeight = endOldWall.type === "wall_column" && endOldWall.blocks ? endOldWall.blocks.length : endOldWall.height;
        }
        pts.forEach(p => {
            p.actualH = height;
            p.exactRoofY = startRoofY;
            if (drawMode === "ramp") {
                const relativeDist = (p.x - startRamp.x)*dirX + (p.z - startRamp.z)*dirZ;
                if (relativeDist < -0.1) {
                    p.skip = true;
                    return;
                }
                const dist = (p.x - pivotX)*dirX + (p.z - pivotZ)*dirZ;
                const dh = Math.tan(Math.abs(slopeDeg) * -1 * Math.PI / 180) * dist;
                p.exactRoofY = startRoofY + dh;
                const floorY = getTerrainHeight(p.x, p.z);
                if (p.exactRoofY <= floorY) {
                    p.actualH = 0;
                } else if (Math.abs(dist - totalDist) < 0.5 && endExistingHeight >= 0 && Math.abs((p.exactRoofY - floorY) - endExistingHeight) <= 1.0) {
                    p.actualH = endExistingHeight;
                } else {
                    p.actualH = p.exactRoofY - floorY;
                }
                if (p.exactRoofY < floorY - 0.5) p.skip = true;
            } else if (height === 0) {
                p.actualH = 0.1;
            }
        });
        let totalCost = pts.reduce((sum, p) => {
            if (p.skip) return sum;
            return sum + Math.max(1, Math.round(p.actualH) + (p.isCren ? 1 : 0));
        }, 0);
        const ledger = getLedger(ownerFac);
        if (material === "stone" && ledger.stone.spendable < totalCost) {
            if (isLocalOwner) {
                showStatusLog("Missing Stone! Required: " + totalCost);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        } else if (material === "wood" && ledger.wood.spendable < totalCost) {
            if (isLocalOwner) {
                showStatusLog("Missing Wood! Required: " + totalCost);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        }
        const blockingBuildings = [];
        const oldWallMap = new Map();
        for (let ei = 0; ei < entities.length; ei++) {
            const o = entities[ei];
            if (o.isDead || o.state === "dead") continue;
            if (BUILDING_TYPES[o.type] && o.type !== "keep" && o.type !== "wall_column" && o.type !== "wall_ramp" && o.type !== "gatehouse" && o.type !== "tower") {
                blockingBuildings.push(o);
            }
            if (!o.isPlanned) {
                if (o.type === "wall_column" || o.type === "gatehouse") {
                    oldWallMap.set(`${o.x},${o.z}`, o);
                } else if (o.type === "tower" && o.footprint) {
                    for (let fi = 0; fi < o.footprint.length; fi++) {
                        oldWallMap.set(`${o.footprint[fi].x},${o.footprint[fi].z}`, o);
                    }
                }
            }
        }
        pts.forEach(p => {
            const blockingBuilding = blockingBuildings.find(o => {
                if (o.type === "tower" && o.footprint) {
                    return o.footprint.some(f => Math.abs(f.x - p.x) < 0.5 && Math.abs(f.z - p.z) < 0.5);
                }
                const hw = (o.dimX !== undefined ? o.dimX : ((o.radius || 0.5) * 2)) / 2;
                const hd = (o.dimZ !== undefined ? o.dimZ : ((o.radius || 0.5) * 2)) / 2;
                return p.x >= o.x - hw && p.x <= o.x + hw && p.z >= o.z - hd && p.z <= o.z + hd;
            });
            if (blockingBuilding) return;
            const oldWall = oldWallMap.get(`${p.x},${p.z}`);
            let exactRoofY = p.exactRoofY;
            let actualH = p.actualH;
            let isBlockRamp = false;
            let isSidewalk = false;
            if (p.skip) return;
            if (drawMode === "ramp") {
                if (actualH === 0 && exactRoofY <= getTerrainHeight(p.x, p.z)) {
                    isSidewalk = true;
                    isBlockRamp = true;
                } else {
                    isBlockRamp = true;
                }
            } else if (height === 0) {
                isSidewalk = true;
            }
            const e = createEntity("wall_column", ownerFac, p.x, p.z, true, null, { skipInitialMesh: true });
            const wallCost = Math.max(1, Math.round(p.actualH) + (p.isCren ? 1 : 0));
            e.material = material;
            e.isCrenulated = p.isCren;
            e.resourcesNeededTotal = wallCost;
            e.escrow = 0;
            if (oldWall && oldWall.type !== 'tower' && oldWall.faction === ownerFac) e.replacesEntityId = oldWall.id;
            if (isBlockRamp) {
                e.height = actualH <= 0 ? 0 : Math.max(1, Math.round(actualH));
                e.exactHeight = actualH;
                e.originalHeight = e.height;
                e.isRamp = true;
                e.rampDx = dirX;
                e.rampDz = dirZ;
                e.rampSlope = Math.abs(slopeDeg) * -1;
            } else {
                e.height = actualH;
                e.exactHeight = actualH;
                e.originalHeight = actualH;
                e.isRamp = false;
            }
            e.blocks = [];
            for(let i=0; i<Math.floor(e.height); i++) e.blocks.push({ hp: 100 });
            e.maxHp = Math.max(100, e.height * 100);
            e.maxHealth = e.maxHp;
            e.health = 1;
            e.armor = material === "wood" ? 5 : 9;
            finalizeEntityMesh(e);
        });
    }
    if (typeof window.__stampFactionBuildCommandIndex === "function") {
        window.__stampFactionBuildCommandIndex(prevNextId, ownerFac);
    }
    if (isLocalOwner) {
        updateUI();
        showStatusLog("Wall plans placed!");
        if (typeof playSfxAt === "function") playSfxAt("build_place", startPt.x, startPt.z);
    }
}
window.toggleGatehouse = function(id, mode, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const gate = entities.find(e => e.id === id);
        if (gate && gate.faction === localFaction && (gate.type === "gatehouse" || gate.type === "keep")) {
            const toToggle = (selectedEntities.length > 1 && selectedEntities.includes(gate))
                ? selectedEntities.filter(g => g.faction === localFaction && g.type === gate.type)
                : [gate];
            window.PvpCommands.queue({ type: "toggle_gatehouse", entityIds: toToggle.map(g => g.id), mode: mode });
        }
        return;
    }
    const ownerFac = faction || localFaction;
    const gate = entities.find(e => e.id === id);
    if (gate && gate.faction === ownerFac && (gate.type === "gatehouse" || gate.type === "keep")) {
        const toToggle = (ownerFac === localFaction && selectedEntities.length > 1 && selectedEntities.includes(gate)) ? selectedEntities.filter(g => g.faction === ownerFac) : [gate];
        toToggle.forEach(g => {
            if (g.type === gate.type && g.faction === ownerFac) {
                g.gateMode = mode;
                let shouldBeOpen = g.isOpen;
                if (g.isZzz) {
                    shouldBeOpen = true;
                } else {
                    if (mode === "OPEN") shouldBeOpen = true;
                    else if (mode === "CLOSED") shouldBeOpen = false;
                    else if (mode === "AUTO") {
                        const enemyNear = entities.some(en => areEnemies(en.faction, g.faction) && en.state !== "dead" && Math.hypot(en.x - g.x, en.z - g.z) <= 7);
                        shouldBeOpen = !enemyNear;
                    }
                }
                if (g.isOpen !== shouldBeOpen) {
                    g.isOpen = shouldBeOpen;
                    const door = g.mesh.getObjectByName("gatehouseDoor");
                    if (door) door.visible = !shouldBeOpen;
                    needsPathGridUpdate = true;
                    needsRegionGridUpdate = true;
                }
            }
        });
        if (ownerFac === localFaction) updateSelectionHUD();
    }
}
window.toggleLoadhouseHorse = function(id, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const house = entities.find(e => e.id === id);
        if (house && house.faction === localFaction && house.type === "loadhouse") {
            const toToggle = (selectedEntities.length > 1 && selectedEntities.includes(house))
                ? selectedEntities.filter(h => h.faction === localFaction && h.type === "loadhouse")
                : [house];
            window.PvpCommands.queue({ type: "toggle_loadhouse_horse", entityIds: toToggle.map(h => h.id) });
        }
        return;
    }
    const ownerFac = faction || localFaction;
    const house = entities.find(e => e.id === id);
    if (house && house.faction === ownerFac && house.type === "loadhouse") {
        const toToggle = (ownerFac === localFaction && selectedEntities.length > 1 && selectedEntities.includes(house)) ? selectedEntities.filter(h => h.faction === ownerFac) : [house];
        const newWantsHorse = house.wantsHorse === false ? true : false;
        toToggle.forEach(h => {
            if (h.type === house.type && h.faction === ownerFac) {
                h.wantsHorse = newWantsHorse;
            }
        });
        if (ownerFac === localFaction) updateSelectionHUD();
    }
}
function isUnitInOrOnGate(unit, e) {
    if (!unit || unit.state === "dead") return false;
    const hwX = (e.dimX || 1) / 2;
    const hwZ = (e.dimZ || 1) / 2;
    const roofHeight = e.y + (e.height || e.dimY || 1.0);
    const dx = Math.abs(unit.x - e.x);
    const dz = Math.abs(unit.z - e.z);

    // 1. Check if unit is ON the gatehouse (elevated on the roof / wall-walk)
    const roofThreshold = Math.max(e.y + 0.5, roofHeight - 0.8);
    const isOnRoof = (unit.y >= roofThreshold) || (unit.onWall && unit.y >= roofHeight - 1.2);
    if (isOnRoof) {
        // Must be on the top surface footprint (with slight boundary tolerance for crenellations/edges)
        if (dx <= hwX + 0.15 && dz <= hwZ + 0.15) {
            return true;
        }
    }

    // 2. Check if unit is IN the gatehouse (ground level passage / tunnel)
    const isAtPassageLevel = (unit.y < roofThreshold) && (unit.y >= e.y - 0.5);
    if (isAtPassageLevel) {
        // Ground units can only enter/be inside the passage if the gate permits entry (open or currently disabled)
        if (e.isOpen !== false || e.isZzz) {
            // Must be genuinely inside the passage between corner pillars, not pushing against exterior walls/threshold
            const maxPassageX = Math.max(0.15, hwX - 0.25);
            const maxPassageZ = Math.max(0.15, hwZ - 0.25);
            if (dx <= maxPassageX && dz <= maxPassageZ) {
                return true;
            }
        }
    }

    return false;
}
function updateDefenses(deltaTime) {
    entities.forEach(e => {
        if ((e.type === "gatehouse" || e.type === "keep") && !e.isDead && !e.isPlanned) {
            
            if (e.type === "gatehouse") {
                e.zzzCooldown = (e.zzzCooldown || 0) - deltaTime;
                
                let allyOnGate = false;
                let enemyOnGate = false;
                
                const hwX = (e.dimX || 1) / 2;
                const hwZ = (e.dimZ || 1) / 2;
                const queryRadius = Math.hypot(hwX, hwZ) + 0.5;
                
                getEntitiesInSplashRadius(e.x, e.z, queryRadius).forEach(hit => {
                    const unit = hit.ent;
                    if ((unit.type === "peasant" || unit.type === "soldier" || unit.type === "king") && unit.state !== "dead") {
                        if (isUnitInOrOnGate(unit, e)) {
                            if (areAllies(unit.faction, e.faction)) {
                                allyOnGate = true;
                            } else if (areEnemies(unit.faction, e.faction)) {
                                if (!(unit.weapon === "Spy" && unit.isDisguised)) {
                                    enemyOnGate = true;
                                }
                            }
                        }
                    }
                });
                
                if (e.zzzCooldown <= 0) {
                    if (allyOnGate && !enemyOnGate && e.isZzz) {
                        e.isZzz = false;
                        if (window.applyZzzTint) window.applyZzzTint(e, false);
                        e.zzzCooldown = 1.0;
                    } else if (enemyOnGate && !allyOnGate && !e.isZzz) {
                        e.isZzz = true;
                        if (window.applyZzzTint) window.applyZzzTint(e, true);
                        e.zzzCooldown = 1.0;
                        
                        const activePeasants = entities.filter(p => p.type === "peasant");
                        activePeasants.forEach(p => {
                            if (p.workerBuilding === e) {
                                p.workerBuilding = null;
                                p.state = "wander";
                                p.targetPosition = null;
                                p.path = null;
                            }
                        });
                    }
                }
            }

            e.gateMode = e.gateMode || "AUTO";
            let shouldBeOpen = e.isOpen;
            
            if (e.isZzz) {
                shouldBeOpen = true;
            } else {
                if (e.gateMode === "OPEN") {
                    shouldBeOpen = true;
                } else if (e.gateMode === "CLOSED") {
                    shouldBeOpen = false;
                } else if (e.gateMode === "AUTO") {
                    const checkRadius = e.isOpen ? 7 : 10;
                    const enemyNear = getEntitiesInSplashRadius(e.x, e.z, checkRadius).some(hit => {
                        const en = hit.ent;
                        return (en.type === "peasant" || en.type === "soldier" || en.type === "king") && areEnemies(en.faction, e.faction) && en.state !== "dead" && !(en.weapon === "Spy" && en.isDisguised);
                    });
                    let desiredOpen = !enemyNear;
                    if (desiredOpen !== e.isOpen) {
                        e.gateToggleTimer = (e.gateToggleTimer || 0) + deltaTime;
                        if (!desiredOpen || e.gateToggleTimer > 3.0) {
                            shouldBeOpen = desiredOpen;
                            e.gateToggleTimer = 0;
                        }
                    } else {
                        e.gateToggleTimer = 0;
                    }
                }
            }
            
            if (e.isOpen !== shouldBeOpen) {
                e.isOpen = shouldBeOpen;
                const door = e.mesh.getObjectByName("gatehouseDoor");
                if (door) door.visible = !shouldBeOpen;
                needsPathGridUpdate = true;
                needsRegionGridUpdate = true;
                if (selectedEntities.includes(e)) window.selectionHudNeedsUpdate = true;
            }
        }
    });
}


if (document.getElementById("game-container") || document.readyState === "complete" || document.readyState === "interactive") {
    setTimeout(init, 1);
} else {
    document.addEventListener("DOMContentLoaded", init);
}
