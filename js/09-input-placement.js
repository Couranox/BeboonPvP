// --- BUILDING PLACEMENT CONTROLS ---
function startPlacement(type) {
    if (placementMode) cancelPlacement();
    wallDrawMode = null;
    clearWallGhosts();
    // Check Wood and Gold building costs
    const config = BUILDING_TYPES[type];
    const effCost = getEffectiveBuildingCost(type, localFaction);
    const fRes = getFactionResources(localFaction);
    if (config.material === "stone") {
        if (fRes.stone < effCost.cost) {
            showStatusLog("Missing Stone! Required: " + effCost.cost);
            if (typeof playSfx === "function") playSfx("ui_error");
            return;
        }
    } else {
        if (fRes.wood < effCost.cost) {
            showStatusLog("Missing Wood! Required: " + effCost.cost);
            if (typeof playSfx === "function") playSfx("ui_error");
            return;
        }
    }
    if (effCost.ironCost && fRes.iron < effCost.ironCost) {
        showStatusLog("Missing Iron! Required: " + effCost.ironCost);
        if (typeof playSfx === "function") playSfx("ui_error");
        return;
    }
    if (fRes.gold < effCost.goldCost) {
        showStatusLog("Missing Gold! Required: " + effCost.goldCost + "g");
        if (typeof playSfx === "function") playSfx("ui_error");
        return;
    }
    placementMode = type;
    const ghostGroup = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 });
    const w = config.dimX !== undefined ? config.dimX : (config.radius || 0.5) * 2;
    const d = config.dimZ !== undefined ? config.dimZ : (config.radius || 0.5) * 2;
    const h = config.height || 2.0;
    // Use a box that perfectly represents the actual collision bounds
    const box = new THREE.Mesh(getSharedGeo('BoxGeometry', w - 0.1, h, d - 0.1), mat);
    box.position.y = h / 2;
    ghostGroup.add(box);
    placementGhost = ghostGroup;
    scene.add(placementGhost);
    document.getElementById("placement-instructions").style.display = "block";
    updateSelectionHUD();
}
function cancelPlacement() {
    isBuildingDragging = false;
    buildingDragStart = null;
    buildingDragGhosts.forEach(g => {
        scene.remove(g);
        disposeHierarchy(g);
    });
    buildingDragGhosts = [];
    buildingDragLinePoints = [];
    if (placementGhost) {
        scene.remove(placementGhost);
        disposeHierarchy(placementGhost);
        placementGhost = null;
    }
    placementMode = null;
    document.getElementById("placement-instructions").style.display = "none";
    updateSelectionHUD();
}
function getSnappedPoint(pt, e, mode) {
    if (!pt) return null;
    let res = pt.clone();
    let isEvenX = false;
    let isEvenZ = false;
    if (mode && BUILDING_TYPES[mode]) {
        const config = BUILDING_TYPES[mode];
        const w = config.dimX !== undefined ? config.dimX : (config.radius || 0.5) * 2;
        const d = config.dimZ !== undefined ? config.dimZ : (config.radius || 0.5) * 2;
        isEvenX = (Math.round(w) % 2 === 0);
        isEvenZ = (Math.round(d) % 2 === 0);
    }
    if (e.altKey) {
        let bestDist = Infinity;
        let nearest = null;
        entities.forEach(ent => {
            if (ent.baseSpeed === 0 && ent.type !== "tree" && ent.type !== "iron" && ent.type !== "gold" && ent.type !== "stone") {
                const dist = Math.hypot(ent.x - pt.x, ent.z - pt.z);
                if (dist < bestDist) {
                    bestDist = dist;
                    nearest = ent;
                }
            }
        });
        if (nearest) {
            res.x = nearest.x + Math.round(pt.x - nearest.x);
            res.z = nearest.z + Math.round(pt.z - nearest.z);
        }
    } else if (!e.ctrlKey) {
        res.x = isEvenX ? Math.round(res.x - 0.5) + 0.5 : Math.round(res.x);
        res.z = isEvenZ ? Math.round(res.z - 0.5) + 0.5 : Math.round(res.z);
    }
    return res;
}
let _placementCheckStamp = 0;
function _isPlacementBlockedAt(pt, config, checkTowerFootprint) {
    if (buildingGridDirty) rebuildBuildingGrid();
    const hwX = config.dimX !== undefined ? config.dimX / 2 : config.radius || 0.5;
    const hwZ = config.dimZ !== undefined ? config.dimZ / 2 : config.radius || 0.5;
    const padX = hwX + 6.0;
    const padZ = hwZ + 6.0;
    const minCX = Math.max(0, Math.floor((pt.x - padX + MAP_HALF_W) / SPATIAL_CELL_SIZE));
    const maxCX = Math.min(SPATIAL_WIDTH - 1, Math.floor((pt.x + padX + MAP_HALF_W) / SPATIAL_CELL_SIZE));
    const minCZ = Math.max(0, Math.floor((pt.z - padZ + MAP_HALF_H) / SPATIAL_CELL_SIZE));
    const maxCZ = Math.min(SPATIAL_HEIGHT - 1, Math.floor((pt.z + padZ + MAP_HALF_H) / SPATIAL_CELL_SIZE));
    const stamp = ++_placementCheckStamp;
    for (let cz = minCZ; cz <= maxCZ; cz++) {
        for (let cx = minCX; cx <= maxCX; cx++) {
            const cIdx = cz * SPATIAL_WIDTH + cx;
            const lists = [buildingGrid[cIdx], spatialGrid[cIdx]];
            for (let li = 0; li < 2; li++) {
                const cell = lists[li];
                if (!cell) continue;
                for (let i = 0; i < cell.length; i++) {
                    const entity = cell[i];
                    if (entity._placeStamp === stamp || entity.isDead || entity.state === "dead" || entity.baseSpeed !== 0) continue;
                    entity._placeStamp = stamp;
                    const eHwX = entity.dimX !== undefined ? entity.dimX / 2 : entity.radius || 0.5;
                    const eHwZ = entity.dimZ !== undefined ? entity.dimZ / 2 : entity.radius || 0.5;
                    const dx = Math.abs(entity.x - pt.x);
                    const dz = Math.abs(entity.z - pt.z);
                    if (dx < hwX + eHwX - 0.05 && dz < hwZ + eHwZ - 0.05) {
                        if (checkTowerFootprint && entity.type === "tower" && entity.footprint) {
                            const overlaps = entity.footprint.some(f => Math.abs(f.x - pt.x) < hwX + 0.5 - 0.05 && Math.abs(f.z - pt.z) < hwZ + 0.5 - 0.05);
                            if (overlaps) return true;
                        } else {
                            return true;
                        }
                    }
                }
            }
        }
    }
    return false;
}
function handlePlacementGhostUpdate(e) {
    if (!placementMode) return;
    
    if (isBuildingDragging && buildingDragStart) {
        if (placementGhost) placementGhost.visible = false;
        
        let pt = getTerrainIntersection(e.clientX, e.clientY);
        pt = getSnappedPoint(pt, e, placementMode);
        if (!pt) return;
        
        const config = BUILDING_TYPES[placementMode];
        const spanX = config.dimX !== undefined ? config.dimX : (config.radius || 0.5) * 2;
        const spanZ = config.dimZ !== undefined ? config.dimZ : (config.radius || 0.5) * 2;
        
        const dx = pt.x - buildingDragStart.x;
        const dz = pt.z - buildingDragStart.z;
        
        let countX = Math.max(1, Math.floor(Math.abs(dx) / spanX) + 1);
        let countZ = Math.max(1, Math.floor(Math.abs(dz) / spanZ) + 1);
        
        // Safety cap to prevent too many models freezing the browser
        if (countX > 15) countX = 15;
        if (countZ > 15) countZ = 15;
        
        let totalCount = countX * countZ;
        
        // Limit count by affordance
        const effCost = getEffectiveBuildingCost(placementMode, localFaction);
        const ledger = getLedger(localFaction);
        let maxAffordable = totalCount;
        if (config.material === "stone" && effCost.cost) {
            maxAffordable = Math.floor(ledger.stone.spendable / effCost.cost);
        } else if (effCost.cost) {
            maxAffordable = Math.floor(ledger.wood.spendable / effCost.cost);
        } else if (effCost.goldCost) {
            maxAffordable = Math.floor(ledger.gold.spendable / effCost.goldCost);
        }
        if (totalCount > maxAffordable && maxAffordable > 0) totalCount = maxAffordable;
        
        buildingDragLinePoints = [];
        let dirX = Math.sign(dx) !== 0 ? Math.sign(dx) : 1;
        let dirZ = Math.sign(dz) !== 0 ? Math.sign(dz) : 1;
        
        let added = 0;
        for (let iZ = 0; iZ < countZ && added < totalCount; iZ++) {
            for (let iX = 0; iX < countX && added < totalCount; iX++) {
                let p = buildingDragStart.clone();
                p.x += iX * spanX * dirX;
                p.z += iZ * spanZ * dirZ;
                p.y = getTerrainHeight(p.x, p.z);
                buildingDragLinePoints.push(p);
                added++;
            }
        }
        
        while (buildingDragGhosts.length < buildingDragLinePoints.length) {
            const mockEnt = {
                type: placementMode,
                faction: localFaction,
                isPlanned: true,
                material: config.material,
                dimX: config.dimX,
                dimZ: config.dimZ,
                radius: config.radius,
                height: config.height
            };
            const ghost = buildEntityMesh(mockEnt);
            ghost.traverse(c => {
                if (c.material) {
                    c.material = c.material.clone();
                    c.material.transparent = true;
                    c.material.opacity = 0.6;
                    c.material.depthTest = false;
                }
            });
            scene.add(ghost);
            buildingDragGhosts.push(ghost);
        }
        while (buildingDragGhosts.length > buildingDragLinePoints.length) {
            let ghost = buildingDragGhosts.pop();
            scene.remove(ghost);
            disposeHierarchy(ghost);
        }
        
        for (let i = 0; i < buildingDragLinePoints.length; i++) {
            let p = buildingDragLinePoints[i];
            let ghost = buildingDragGhosts[i];
            ghost.position.set(p.x, p.y, p.z);
            
            // We just do simple checks for the ghost coloring inline for performance
            const isV = !_isPlacementBlockedAt(p, config, false);
            let isR = false;
            const bx = Math.max(0, Math.min(MAP_MAX_X, Math.round(p.x) + MAP_HALF_W));
            const bz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(p.z) + MAP_HALF_H));
            const checkRad = Math.ceil((config.dimX ? Math.max(config.dimX, config.dimZ) / 2 : (config.radius || 0.5)) + 1.5);
            if (isV) {
                for (let ox = -checkRad; ox <= checkRad && !isR; ox++) {
                    for (let oz = -checkRad; oz <= checkRad && !isR; oz++) {
                        if (bx+ox >= 0 && bx+ox < MAP_WIDTH && bz+oz >= 0 && bz+oz < MAP_HEIGHT) {
                            if (isRegionReachableForFaction(regionGrid[(bz+oz) * MAP_WIDTH + (bx+ox)], localFaction)) isR = true;
                        }
                    }
                }
            }
            ghost.traverse(child => {
                if (child.material) {
                    makeMaterialUnique(child);
                    if (!isV) child.material.color.setHex(0xff0000); // Red
                    else if (!isR) child.material.color.setHex(0xffa500); // Orange
                    else child.material.color.setHex(0x00ff00); // Green
                }
            });
            ghost.visible = true;
        }
        return;
    }
    if (!placementGhost) return;
    let pt = getTerrainIntersection(e.clientX, e.clientY);
    pt = getSnappedPoint(pt, e, placementMode);
    if (pt) {
        placementGhost.position.set(pt.x, getTerrainHeight(pt.x, pt.z), pt.z);
        const config = BUILDING_TYPES[placementMode];
        // 1. Collisions check
        let isValid = !_isPlacementBlockedAt(pt, config, true);
        // 2. Resource placement checks (Farms & Mines)
        if (placementMode === "farm") {
            const hasLand = isBuildingOnResource(pt.x, pt.z, config.radius, "fertile");
            // Farms can now be placed anywhere
        } else if (placementMode === "mine") {
            const goldDep = isBuildingOnResource(pt.x, pt.z, config.radius, "gold");
            const ironDep = isBuildingOnResource(pt.x, pt.z, config.radius, "iron");
            const stoneDep = isBuildingOnResource(pt.x, pt.z, config.radius, "stone");
            if (!goldDep && !ironDep && !stoneDep) isValid = false;
        }
        // 3. Slope check
        if (isValid && placementMode !== "wall_column" && placementMode !== "wall_ramp" && placementMode !== "gatehouse") {
            const hwX = config.dimX !== undefined ? config.dimX / 2 : config.radius || 0.5;
            const hwZ = config.dimZ !== undefined ? config.dimZ / 2 : config.radius || 0.5;
            const h1 = getTerrainHeight(pt.x - hwX, pt.z - hwZ);
            const h2 = getTerrainHeight(pt.x + hwX, pt.z - hwZ);
            const h3 = getTerrainHeight(pt.x - hwX, pt.z + hwZ);
            const h4 = getTerrainHeight(pt.x + hwX, pt.z + hwZ);
            const minH = Math.min(h1, h2, h3, h4);
            const maxH = Math.max(h1, h2, h3, h4);
            let maxAllowed = 1.0;
            if (placementMode === "mine") {
                const span = Math.max(hwX * 2, hwZ * 2);
                maxAllowed = span * Math.tan(40 * Math.PI / 180);
            }
            if (maxH - minH > maxAllowed) isValid = false;
        }
        let isReachable = false;
        if (isValid) {
            const bx = Math.max(0, Math.min(MAP_MAX_X, Math.round(pt.x) + MAP_HALF_W));
            const bz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(pt.z) + MAP_HALF_H));
            const checkRad = Math.ceil((config.dimX ? Math.max(config.dimX, config.dimZ) / 2 : (config.radius || 0.5)) + 1.5);
            for (let ox = -checkRad; ox <= checkRad && !isReachable; ox++) {
                for (let oz = -checkRad; oz <= checkRad && !isReachable; oz++) {
                    const cx = bx + ox;
                    const cz = bz + oz;
                    if (cx >= 0 && cx < MAP_WIDTH && cz >= 0 && cz < MAP_HEIGHT) {
                        const rId = regionGrid[cz * MAP_WIDTH + cx];
                        if (isRegionReachableForFaction(rId, localFaction)) isReachable = true;
                    }
                }
            }
        }
        placementGhost.traverse(child => {
            if (child.material) {
                makeMaterialUnique(child);
                if (!isValid) child.material.color.setHex(0xff0000); // Red
                else if (!isReachable) child.material.color.setHex(0xffa500); // Orange
                else if (placementMode === "farm" && !isBuildingOnResource(pt.x, pt.z, config.radius, "fertile")) child.material.color.setHex(0xffff00); // Yellow for barren farm
                else child.material.color.setHex(0x00ff00); // Green
            }
        });
    }
}
function tryPlaceBuildingAt(pt, mode, factionOverride, prodIdxOverride) {
    if (!pt || !mode || !BUILDING_TYPES[mode]) return;

    const ownerFac = factionOverride || localFaction;
    const isLocalOwner = (ownerFac === localFaction);
    const config = BUILDING_TYPES[mode];
    // Validate
    let isValid = !_isPlacementBlockedAt(pt, config, true);
    let targetDeposit = null;
    if (mode === "farm") {
            // Farms can be placed anywhere, fertility will be determined at creation
    } else if (mode === "mine") {
        const goldDep = isBuildingOnResource(pt.x, pt.z, config.radius, "gold");
        const ironDep = isBuildingOnResource(pt.x, pt.z, config.radius, "iron");
        const stoneDep = isBuildingOnResource(pt.x, pt.z, config.radius, "stone");
        targetDeposit = goldDep || ironDep || stoneDep;
        if (!targetDeposit) isValid = false;
    }
    let slopeTooSteep = false;
    if (isValid && mode !== "wall_column" && mode !== "wall_ramp" && mode !== "gatehouse") {
        const hwX = config.dimX !== undefined ? config.dimX / 2 : config.radius || 0.5;
        const hwZ = config.dimZ !== undefined ? config.dimZ / 2 : config.radius || 0.5;
        const h1 = getTerrainHeight(pt.x - hwX, pt.z - hwZ);
        const h2 = getTerrainHeight(pt.x + hwX, pt.z - hwZ);
        const h3 = getTerrainHeight(pt.x - hwX, pt.z + hwZ);
        const h4 = getTerrainHeight(pt.x + hwX, pt.z + hwZ);
        const minH = Math.min(h1, h2, h3, h4);
        const maxH = Math.max(h1, h2, h3, h4);
        let maxAllowed = 1.0;
        if (mode === "mine") {
            const span = Math.max(hwX * 2, hwZ * 2);
            maxAllowed = span * Math.tan(40 * Math.PI / 180);
        }
        if (maxH - minH > maxAllowed) {
            isValid = false;
            slopeTooSteep = true;
        }
    }
    if (!isValid) {
        if (isLocalOwner) {
            if (slopeTooSteep) showStatusLog("Terrain too steep here!");
            else showStatusLog("Invalid construction site!");
            if (typeof playSfx === "function") playSfx("ui_error");
        }
        return;
    }
    // Verify cost against spendable ledger (do not deduct immediately, peasants will fetch it)
    const fState = getFactionState(ownerFac);
    const fRes = fState.resources;
    const effCost = getEffectiveBuildingCost(mode, ownerFac);
    const ledger = getLedger(ownerFac);
    if (config.material === "stone") {
        if (effCost.cost && ledger.stone.spendable < effCost.cost) {
            if (isLocalOwner) {
                showStatusLog("Missing Stone! Required: " + effCost.cost);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        }
    } else {
        if (effCost.cost && ledger.wood.spendable < effCost.cost) {
            if (isLocalOwner) {
                showStatusLog("Missing Wood! Required: " + effCost.cost);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            return;
        }
    }
    if (effCost.goldCost && ledger.gold.spendable < effCost.goldCost) {
        if (isLocalOwner) {
            showStatusLog("Missing Gold! Required: " + effCost.goldCost);
            if (typeof playSfx === "function") playSfx("ui_error");
        }
        return;
    }
    if (effCost.ironCost && ledger.iron.spendable < effCost.ironCost) {
        if (isLocalOwner) {
            showStatusLog("Missing Iron! Required: " + effCost.ironCost);
            if (typeof playSfx === "function") playSfx("ui_error");
        }
        return;
    }
    if (!factionOverride && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({
            type: "place_buildings",
            mode: mode,
            points: [{ x: pt.x, z: pt.z }],
            prodIdx: fState.workshopPreferences[mode] || 0
        });
        const estMatLeft = (config.material === "stone" ? ledger.stone.spendable : ledger.wood.spendable) - (effCost.cost || 0);
        const estGoldLeft = ledger.gold.spendable - (effCost.goldCost || 0);
        const estIronLeft = ledger.iron.spendable - (effCost.ironCost || 0);
        const postCost = mode === "market" ? { cost: BUILDING_TYPES.market.cost || 0, goldCost: BUILDING_TYPES.market.goldCost || 0, ironCost: BUILDING_TYPES.market.ironCost || 0 } : effCost;
        if (estMatLeft < postCost.cost || estGoldLeft < postCost.goldCost || (postCost.ironCost && estIronLeft < postCost.ironCost)) {
            cancelPlacement();
        }
        currentCommandIndex++;
        return;
    }
    if (effCost.goldCost) fRes.gold -= effCost.goldCost;
    if (effCost.ironCost) fRes.iron -= effCost.ironCost;
    // Construct Planned Building
    const building = createEntity(mode, ownerFac, pt.x, pt.z, true);
    building.escrow = effCost.cost || effCost.goldCost || 0;
    building.resourcesNeededTotal = effCost.cost || effCost.goldCost || 0;
    building.paidGoldCost = effCost.goldCost || 0;
    building.paidIronCost = effCost.ironCost || 0;
    if (effCost.goldCost && !effCost.cost) {
        building.material = "gold";
    }
    if (WORKSHOP_PRODS[mode]) {
        building.activeProductIdx = (typeof prodIdxOverride === "number") ? prodIdxOverride : (fState.workshopPreferences[mode] || 0);
    }
    const facLabel = ownerFac === "blue" ? "Blue" : "Red";
    // If mine, store resource type
    if (mode === "mine" && targetDeposit) {
        building.mineResourceType = targetDeposit.type;
        if (isLocalOwner) showStatusLog("Planned " + facLabel + " Mine (" + targetDeposit.type.toUpperCase() + ")!");
    } else if (isLocalOwner) {
        showStatusLog("Planned " + facLabel + " " + config.name + "!");
    }
    if (isLocalOwner) {
        if (typeof playSfxAt === "function") playSfxAt("build_place", pt.x, pt.z);
        updateUI();
    }
    
    // Free building must be constructed manually (b.resourcesNeededTotal === 0 handles time)
    
    // Auto-cancel if we can't afford another one
    if (isLocalOwner && placementMode === mode) {
        const nextEffCost = getEffectiveBuildingCost(mode, ownerFac);
        const nextMatAvail = config.material === "stone" ? fRes.stone : fRes.wood;
        if (nextMatAvail < nextEffCost.cost || fRes.gold < nextEffCost.goldCost || (nextEffCost.ironCost && fRes.iron < nextEffCost.ironCost)) {
            cancelPlacement();
        }
    }
    currentCommandIndex++;
}

function tryPlaceBuilding(e) {
    let pt = getTerrainIntersection(e.clientX, e.clientY);
    pt = getSnappedPoint(pt, e, placementMode);
    tryPlaceBuildingAt(pt, placementMode);
}
// Toggle active product in workshop
function toggleWorkshopProduct(prodIdx, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        if (selectedEntities.length === 0 && placementMode && WORKSHOP_PRODS[placementMode]) {
            if (WORKSHOP_PRODS[placementMode].length > prodIdx) {
                window.PvpCommands.queue({ type: "set_workshop_prod", buildingIds: [], bType: placementMode, prodIdx: prodIdx });
            }
            return;
        }
        const ws = selectedEntities.filter(ent => ["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "stables"].includes(ent.type) && ent.faction === localFaction);
        if (ws.length > 0) {
            window.PvpCommands.queue({ type: "set_workshop_prod", buildingIds: ws.map(w => w.id), bType: ws[0].type, prodIdx: prodIdx });
        }
        return;
    }
    const ownerFac = faction || localFaction;
    const fState = getFactionState(ownerFac);
    if (ownerFac === localFaction && selectedEntities.length === 0 && placementMode && WORKSHOP_PRODS[placementMode]) {
        if (WORKSHOP_PRODS[placementMode].length > prodIdx) {
            fState.workshopPreferences[placementMode] = prodIdx;
            window.workshopPreferences = fState.workshopPreferences;
            showStatusLog("Planned " + placementMode + " set to: " + WORKSHOP_PRODS[placementMode][prodIdx].name);
            updateSelectionHUD();
        }
        return;
    }
    const workshops = selectedEntities.filter(ent => ["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "stables"].includes(ent.type) && ent.faction === ownerFac);
    if (workshops.length > 0) {
        workshops.forEach(b => {
            b.activeProductIdx = prodIdx;
            // Reset worker to fetch resources for the new product
            const worker = entities.find(p => p.type === "peasant" && p.workerBuilding === b);
            if (worker && ["worker_fetching", "worker_returning_to_shop", "worker_crafting", "worker_delivering_item"].includes(worker.state)) {
                worker.state = "shop_worker";
                worker.craftedItem = null;
                setEntitySimHidden(worker, false);
            }
        });
        const b = workshops[0];
        fState.workshopPreferences[b.type] = prodIdx;
        if (ownerFac === localFaction) {
            window.workshopPreferences = fState.workshopPreferences;
            showStatusLog("Workshop production set to: " + WORKSHOP_PRODS[b.type][prodIdx].name);
            updateSelectionHUD();
        }
    }
}
// Build Tab Toggles civilian vs military

if (typeof window.blueprintGeos === 'undefined') {
    window.blueprintGeos = {};
    window.getBPGeo = function(type) {
        if (!window.blueprintGeos[type]) {
            if (type === 'box') {
                window.blueprintGeos.box = getSharedGeo('BoxGeometry', 1, 1, 1);
            } else if (type === 'crenSlope') {
                const geo = new THREE.BoxGeometry(1.0, 0.5, 1.0);
                const pos = geo.attributes.position;
                for(let i=0; i<pos.count; i++) {
                    if (pos.getY(i) > 0) {
                        pos.setX(i, pos.getX(i) * 0.5);
                        pos.setZ(i, pos.getZ(i) * 0.5);
                    }
                }
                geo.computeVertexNormals();
                window.blueprintGeos.crenSlope = registerSharedGpuResource(geo);
            } else if (type === 'crenTop') {
                window.blueprintGeos.crenTop = getSharedGeo('BoxGeometry', 0.5, 1.0, 0.5);
            }
        }
        return window.blueprintGeos[type];
    };
    window.blueprintMaterials = {
        stone: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 })),
        wood: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xd2a679, transparent: true, opacity: 0.4 })),
        blocked: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.4 })),
        poor: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xff8c00, transparent: true, opacity: 0.4 })),
        overlap: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.4 })),
        delete: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xd32f2f, transparent: true, opacity: 0.5 }))
    };
    window.wallBlueprintPool = [];
    window.wallBlueprintPoolIdx = 0;
    window.getPooledBlueprintMesh = function() {
        if (window.wallBlueprintPoolIdx < window.wallBlueprintPool.length) {
            const obj = window.wallBlueprintPool[window.wallBlueprintPoolIdx++];
            obj.visible = true;
            obj.position.set(0, 0, 0);
            obj.rotation.set(0, 0, 0);
            obj.scale.set(1, 1, 1);
            obj.children[0].visible = true;
            obj.children[1].visible = true;
            obj.children[2].visible = true;
            obj.children.forEach(c => {
                c.position.set(0, 0, 0);
                c.rotation.set(0, 0, 0);
                c.scale.set(1, 1, 1);
                if (c.geometry && c.geometry.isCustomBlueprintGeo) {
                    c.geometry.dispose();
                    c.geometry = window.getBPGeo('box');
                }
            });
            return obj;
        }
        const group = new THREE.Group();
        group.isPooledBlueprint = true;
        
        const mainMesh = new THREE.Mesh(window.getBPGeo('box'), window.blueprintMaterials.stone);
        group.add(mainMesh);
        
        const crenSlopeMesh = new THREE.Mesh(window.getBPGeo('crenSlope'), window.blueprintMaterials.stone);
        crenSlopeMesh.name = "crenSlope";
        group.add(crenSlopeMesh);
        
        const crenTopMesh = new THREE.Mesh(window.getBPGeo('crenTop'), window.blueprintMaterials.stone);
        crenTopMesh.name = "crenTop";
        group.add(crenTopMesh);
        
        scene.add(group);
        window.wallBlueprintPool.push(group);
        window.wallBlueprintPoolIdx++;
        return group;
    };
    window.ghostUpdateTimer = null;
    window.latestGhostStart = null;
    window.latestGhostEnd = null;
    window.throttledUpdateWallGhosts = function(startPt, endPt) {
        if (!startPt || !endPt) return;
        window.latestGhostStart = startPt;
        window.latestGhostEnd = endPt;
        if (!window.ghostUpdateTimer) {
            window.ghostUpdateTimer = requestAnimationFrame(() => {
                window.ghostUpdateTimer = null;
                updateWallGhosts(window.latestGhostStart, window.latestGhostEnd);
            });
        }
    };
}

function clearWallGhosts() {
    if (window.ghostUpdateTimer) {
        cancelAnimationFrame(window.ghostUpdateTimer);
        window.ghostUpdateTimer = null;
    }
    if (window.wallBlueprintPool) {
        for (let i = 0; i < window.wallBlueprintPoolIdx; i++) {
            const obj = window.wallBlueprintPool[i];
            obj.visible = false;
            obj.position.set(0, 0, 0);
            obj.rotation.set(0, 0, 0);
            obj.scale.set(1, 1, 1);
            obj.children.forEach(c => {
                c.position.set(0, 0, 0);
                c.rotation.set(0, 0, 0);
                c.scale.set(1, 1, 1);
                if (c.geometry && c.geometry.isCustomBlueprintGeo) {
                    c.geometry.dispose();
                    c.geometry = window.getBPGeo('box');
                }
            });
        }
        window.wallBlueprintPoolIdx = 0;
    }
    if (wallGhosts) {
        wallGhosts.forEach(m => {
            if (!m.isPooledBlueprint) {
                scene.remove(m);
                if (m.geometry) m.geometry.dispose();
            }
        });
        wallGhosts = [];
    }
    const tooltip = document.getElementById("wall-cost-tooltip");
    if (tooltip) tooltip.style.display = "none";
}
function showBuildTab(tabKey) {
    const tabRepair = document.getElementById("tab-repair");
    const tabCancel = document.getElementById("tab-cancel");
    const tabDemolish = document.getElementById("tab-demolish");

    if (tabKey === "repair") {
        isRepairMode = true;
        isCancelMode = false;
        wallDrawMode = null;
        document.body.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'32\' height=\'32\'><text y=\'24\' font-size=\'24\'>🔨</text></svg>") 16 16, pointer';
        showStatusLog("Repair mode active. Click or drag-select damaged structures.");
        if (typeof cancelPlacement === "function") cancelPlacement();
        clearWallGhosts();
        document.querySelectorAll(".hud-tabs .tab-btn").forEach(b => b.classList.remove("active"));
        if (tabRepair) tabRepair.classList.add("active");
        return;
    }
    if (tabKey === "cancel") {
        isCancelMode = true;
        isRepairMode = false;
        wallDrawMode = null;
        document.body.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'32\' height=\'32\'><text y=\'24\' font-size=\'24\'>🚫</text></svg>") 16 16, not-allowed';
        showStatusLog("Cancel mode active. Click or drag-select blueprints/repairs to cancel. Double-click Cancel to clear all.");
        if (typeof cancelPlacement === "function") cancelPlacement();
        clearWallGhosts();
        document.querySelectorAll(".hud-tabs .tab-btn").forEach(b => b.classList.remove("active"));
        if (tabCancel) tabCancel.classList.add("active");
        return;
    }
    if (tabKey === "demolish") {
        isRepairMode = false;
        isCancelMode = false;
        wallDrawMode = "delete_building";
        showStatusLog("Demolish mode active. Drag to delete any building/wall.");
        if (typeof cancelPlacement === "function") cancelPlacement();
        clearWallGhosts();
        document.body.style.cursor = "default";
        document.querySelectorAll(".hud-tabs .tab-btn").forEach(b => b.classList.remove("active"));
        if (tabDemolish) tabDemolish.classList.add("active");
        return;
    }
    isRepairMode = false;
    isCancelMode = false;
    document.body.style.cursor = "default";
    document.getElementById("tab-civilian").classList.remove("active");
    document.getElementById("tab-military").classList.remove("active");
    const tabWalls = document.getElementById("tab-walls");
    if (tabWalls) tabWalls.classList.remove("active");
    const tabLuxuries = document.getElementById("tab-luxuries");
    if (tabLuxuries) tabLuxuries.classList.remove("active");
    if (tabDemolish) tabDemolish.classList.remove("active");
    if (tabRepair) tabRepair.classList.remove("active");
    if (tabCancel) tabCancel.classList.remove("active");
    document.getElementById("group-civilian").style.display = "none";
    document.getElementById("group-military").style.display = "none";
    const groupWalls = document.getElementById("group-walls");
    if (groupWalls) groupWalls.style.display = "none";
    const groupLuxuries = document.getElementById("group-luxuries");
    if (groupLuxuries) groupLuxuries.style.display = "none";
    wallDrawMode = null;
    clearWallGhosts();
    if (typeof cancelPlacement === "function") cancelPlacement();
    if (tabKey === "civilian") {
        document.getElementById("tab-civilian").classList.add("active");
        document.getElementById("group-civilian").style.display = "flex";
    } else if (tabKey === "military") {
        document.getElementById("tab-military").classList.add("active");
        document.getElementById("group-military").style.display = "flex";
    } else if (tabKey === "luxuries") {
        if (tabLuxuries) tabLuxuries.classList.add("active");
        if (groupLuxuries) groupLuxuries.style.display = "flex";
    } else if (tabKey === "walls") {
        if (tabWalls) tabWalls.classList.add("active");
        if (groupWalls) groupWalls.style.display = "flex";
        // Auto-select freehand
        document.getElementById("btn-tool-freehand").click();
    }
}
// --- INPUT LISTENERS & SELECTION ---
function onMouseDown(e) {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (isGameOver || window.isPaused) return;
    if (e.target.tagName === 'BUTTON' || e.target.closest('#ui-layer') || e.target.closest('#selection-panel') || e.target.closest('#debug-overlay')) return;
    if (e.button === 0) { // Left click
        if (attackGroundMode) {
            attackGroundMode = false;
            document.body.style.cursor = "default";
            if (attackGroundIndicator) attackGroundIndicator.visible = false;
        }
        if (helpMode) {
            helpMode = false;
            document.body.style.cursor = "default";
        }
        if (isFightMoveQueued) {
            isFightMoveQueued = false;
            document.body.style.cursor = "default";
            if (fightMoveIndicator) fightMoveIndicator.visible = false;
        }
        if (isRightDrag) {
            isRightDrag = false;
            rightDragFightMove = false;
            if (rightDragLine) rightDragLine.visible = false;
            rightDragPath = [];
            isFightMoveQueued = false;
            return;
        }
        if (placementMode) {
            if (e.shiftKey) {
                let pt = getTerrainIntersection(e.clientX, e.clientY);
                buildingDragStart = getSnappedPoint(pt, e, placementMode);
                isBuildingDragging = true;
                if (buildingDragStart) {
                    buildingDragLinePoints = [buildingDragStart.clone()];
                } else {
                    buildingDragLinePoints = [];
                }
                if (placementGhost) placementGhost.visible = false;
                handlePlacementGhostUpdate(e);
            } else {
                tryPlaceBuilding(e);
            }
            return;
        }
        if (wallDrawMode) {
            const pt = getTerrainIntersection(e.clientX, e.clientY);
            if (pt) {
                isDragging = true;
                wallDrawStart = pt.clone();
                window.lastWallDrawEndPt = pt.clone();
                wallFreehandPath = [pt.clone()];
            }
            return;
        }
        isDragging = true;
        isFightMoveQueued = false;
        dragStart.set(e.clientX, e.clientY);
        const dragBox = document.getElementById("drag-box");
        dragBox.style.display = "none";
        dragBox.style.left = e.clientX + "px";
        dragBox.style.top = e.clientY + "px";
        dragBox.style.width = "0px";
        dragBox.style.height = "0px";
    } else if (e.button === 2) { // Right click
        if (isDragging) {
            isDragging = false;
            if (wallDrawMode) {
                wallDrawStart = null;
                clearWallGhosts();
            } else {
                document.getElementById("drag-box").style.display = "none";
            }
            return;
        }
        if (isRepairMode || isCancelMode) {
            isRepairMode = false;
            isCancelMode = false;
            document.body.style.cursor = "default";
            const tabRepair = document.getElementById("tab-repair");
            if (tabRepair) tabRepair.classList.remove("active");
            const tabCancel = document.getElementById("tab-cancel");
            if (tabCancel) tabCancel.classList.remove("active");
            showStatusLog("Repair/Cancel mode deactivated.");
            return;
        }
        if (placementMode) {
            cancelPlacement();
            return;
        }
        if (wallDrawMode) {
            wallDrawMode = null;
            clearWallGhosts();
            document.querySelectorAll("#group-walls button").forEach(b => b.classList.remove("active-prod"));
            return;
        }
        if (attackGroundMode) {
            attackGroundMode = false;
            document.body.style.cursor = "default";
            if (attackGroundIndicator) attackGroundIndicator.visible = false;
            const pt = getTerrainIntersection(e.clientX, e.clientY);
            if (pt) {
                let count = 0;
                const usePvpBatch = !!(window.PvpCommands && window.PvpCommands.beginOrderBatch && window.isPvpCommandMode && window.isPvpCommandMode());
                if (usePvpBatch) window.PvpCommands.beginOrderBatch();
                try {
                    selectedEntities.forEach(unit => {
                        const wStats = unit.weapon ? WEAPONS[unit.weapon] : null;
                        const isRanged = wStats && (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");
                        if (unit.faction === localFaction && ((unit.type.startsWith("siege_") && unit.type !== "siege_engineer" && unit.type !== "siege_shield" && unit.type !== "siege_tower") || isRanged)) {
                            let cmd = {
                                state: "attack_ground",
                                targetPosition: pt.clone(),
                                targetEntity: null,
                                savedFightMoveDest: null,
                                path: null,
                                pathCooldown: 0,
                                timeNearTarget: 0
                            };
                            if (unit.weapon === "Short Bow" || unit.weapon === "Longbow" || unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel" || unit.weapon === "Slinger" || unit.weapon === "Ram") {
                                cmd.timeStationary = 0;
                            }
                            enqueueOrExecute(unit, e, cmd);
                            count++;
                        }
                    });
                } finally {
                    if (usePvpBatch) window.PvpCommands.flushOrderBatch();
                }
                
                const milBldgs = selectedEntities.filter(b => b.faction === localFaction && ["barracks", "mercenary_post", "siegeshop"].includes(b.type));
                if (milBldgs.length > 0) {
                    if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                        window.PvpCommands.queue({
                            type: "set_rally",
                            buildingIds: milBldgs.map(b => b.id),
                            pt: { x: pt.x, y: pt.y, z: pt.z },
                            cmdState: "attack_ground",
                            targetEntityId: null
                        });
                    } else {
                        milBldgs.forEach(b => {
                            b.rallyPoint = pt.clone();
                            b.rallyCommand = {
                                state: "attack_ground",
                                targetPosition: pt.clone(),
                                targetEntity: null
                            };
                        });
                        showStatusLog("Attack Ground Rally point set!");
                    }
                } else {
                    showStatusLog(e.shiftKey ? "Queued Attack Ground!" : "Attack Ground commanded.");
                }
                if (typeof playSfx === "function") playSfx("order_attack");
            }
            return;
        }
        // Deselect if only buildings are selected, unless it's a military building (for rally points)
        if (selectedEntities.length > 0) {
            const hasMobileUnit = selectedEntities.some(ent => ent.baseSpeed > 0);
            const hasMilBldg = selectedEntities.some(ent => ent.faction === localFaction && ["barracks", "mercenary_post", "siegeshop"].includes(ent.type));
            if (!hasMobileUnit && !hasMilBldg) {
                selectedEntities.forEach(ent => {
                    if (ent.selectionRing) ent.selectionRing.visible = false;
                });
                selectedEntities = [];
                updateSelectionHUD();
                return;
            }
        }
        let pt = getTerrainIntersection(e.clientX, e.clientY);
        if (!pt) return;
        // Check if right-clicking an enemy
        let clickedEnemy = null;
        const raycaster = new THREE.Raycaster();
        const mouse = new THREE.Vector2(
            (e.clientX / window.innerWidth) * 2 - 1,
            -(e.clientY / window.innerHeight) * 2 + 1
        );
        raycaster.setFromCamera(mouse, camera);
        const checkMeshes = collectSpatialRayCandidates(raycaster.ray, {
            includeUnits: true,
            includeBuildings: true,
            includeTrees: true
        });
        const intersects = raycaster.intersectObjects(checkMeshes, true).filter(h => !h.object.isCosmetic);
        if (intersects.length > 0) {
            let root = intersects[0].object;
            while (root.parent && root.parent !== scene) {
                root = root.parent;
            }
            let hitEnt = (root.userData && root.userData.entity) || entities.find(ent => ent.mesh === root);
            
            // Redirect clicks from physics tiles to their parent tower
            if (hitEnt && hitEnt.type === "tower_tile" && hitEnt.parentId) {
                let parentTower = getEntityById(hitEnt.parentId);
                if (parentTower) hitEnt = parentTower;
            }

            if (helpMode) {
                if (hitEnt && hitEnt.state !== "dead") {
                    const mobileUnits = selectedEntities.filter(unit => unit.faction === localFaction && unit.baseSpeed > 0);
                    const milBldgs = selectedEntities.filter(b => b.faction === localFaction && ["barracks", "mercenary_post", "siegeshop"].includes(b.type));
                    
                    if (mobileUnits.length > 0) {
                        const usePvpBatch = !!(window.PvpCommands && window.PvpCommands.beginOrderBatch && window.isPvpCommandMode && window.isPvpCommandMode());
                        if (usePvpBatch) window.PvpCommands.beginOrderBatch();
                        try {
                            mobileUnits.forEach(unit => {
                                if (unit === hitEnt) return;
                                let cmd = {
                                    state: "help",
                                    helpTarget: hitEnt,
                                    targetPosition: null,
                                    targetEntity: null,
                                    fightMoveDestination: null
                                };
                                enqueueOrExecute(unit, e, cmd);
                            });
                        } finally {
                            if (usePvpBatch) window.PvpCommands.flushOrderBatch();
                        }
                        showStatusLog("Helping " + hitEnt.type);
                    }
                    if (milBldgs.length > 0) {
                        if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                            window.PvpCommands.queue({
                                type: "set_rally",
                                buildingIds: milBldgs.map(b => b.id),
                                pt: { x: pt.x, y: pt.y, z: pt.z },
                                cmdState: "help",
                                targetEntityId: hitEnt ? hitEnt.id : null
                            });
                        } else {
                            milBldgs.forEach(b => {
                                b.rallyPoint = pt.clone();
                                b.rallyCommand = {
                                    state: "help",
                                    targetPosition: pt.clone(),
                                    targetEntity: hitEnt
                                };
                            });
                            showStatusLog("Help Rally point set!");
                        }
                    }
                } else {
                    showStatusLog("Invalid help target.");
                }
                helpMode = false;
                document.body.style.cursor = "default";
                if (helpGroundIndicator) helpGroundIndicator.visible = false;
                return;
            }

            if (hitEnt && hitEnt.faction !== localFaction && !isFightMoveQueued) {
                if (hitEnt.type !== "tree" || selectedEntities.some(e => e.type === "king")) {
                    clickedEnemy = hitEnt;
                }
            } else if (hitEnt && hitEnt.faction === localFaction && hitEnt.isPlanned) {
                clickedEnemy = hitEnt;
            } else if (hitEnt && hitEnt.faction === localFaction && !hitEnt.isPlanned && canStructureBeRepaired(hitEnt, localFaction) && selectedEntities.some(e => e.type === "peasant")) {
                clickedEnemy = hitEnt;
            } else if (hitEnt && (hitEnt.type === "gatehouse" || hitEnt.type === "keep" || hitEnt.type === "tower" || hitEnt.type === "siege_tower")) {
                if (hitEnt.isPlanned) {
                    pt.y = getTerrainHeight(pt.x, pt.z);
                } else {
                    if (hitEnt.type === "siege_tower") {
                        pt.x = hitEnt.x;
                        pt.z = hitEnt.z;
                        const anySelectedOnTower = selectedEntities.some(u => Math.abs(u.y - (hitEnt.y + (hitEnt.height || 6.0))) <= 1.2 && Math.abs(u.x - hitEnt.x) <= 1.2 && Math.abs(u.z - hitEnt.z) <= 1.2);
                        if (anySelectedOnTower && intersects[0].point.y < hitEnt.y + (hitEnt.height || 6.0) - 1.2) {
                            pt.y = getTerrainHeight(hitEnt.x, hitEnt.z);
                        } else {
                            pt.y = hitEnt.y + (hitEnt.height || 6.0);
                        }
                    } else if (hitEnt.type === "tower" && hitEnt.childTiles) {
                        let closestTile = null;
                        let minDist = Infinity;
                        hitEnt.childTiles.forEach(tid => {
                            const tile = entities.find(e => e.id === tid);
                            if (tile) {
                                const d = Math.hypot(tile.x - intersects[0].point.x, tile.z - intersects[0].point.z);
                                if (d < minDist) { minDist = d; closestTile = tile; }
                            }
                        });
                        if (closestTile) {
                            pt.x = closestTile.x;
                            pt.z = closestTile.z;
                        } else {
                            pt.x = intersects[0].point.x;
                            pt.z = intersects[0].point.z;
                        }
                    } else {
                        pt.x = intersects[0].point.x;
                        pt.z = intersects[0].point.z;
                        let dx = hitEnt.x - pt.x;
                        let dz = hitEnt.z - pt.z;
                        let dist = Math.hypot(dx, dz);
                        if (dist > 0.05) {
                            pt.x += (dx / dist) * 0.1;
                            pt.z += (dz / dist) * 0.1;
                        }
                    }
                    pt.y = hitEnt.y + (hitEnt.height || 6.0);
                }
            } else if (hitEnt && (hitEnt.type === "wall_column" || hitEnt.type === "wall_ramp")) {
                if (!hitEnt.isPlanned) {
                    pt.x = intersects[0].point.x;
                    pt.z = intersects[0].point.z;
                    let dx = hitEnt.x - pt.x;
                    let dz = hitEnt.z - pt.z;
                    let dist = Math.hypot(dx, dz);
                    if (dist > 0.05) {
                        pt.x += (dx / dist) * 0.1;
                        pt.z += (dz / dist) * 0.1;
                    }
                    pt.y = hitEnt.y + (hitEnt.blocks ? hitEnt.blocks.length : hitEnt.height || 6.0);
                } else {
                    pt.y = getTerrainHeight(pt.x, pt.z);
                }
            }
        }
        const hasMobile = selectedEntities.some(unit => unit.faction === localFaction && unit.baseSpeed > 0);
        if (hasMobile) {
            isRightDrag = true;
            rightDragPath = [pt.clone()];
            rightDragTargetEntity = clickedEnemy;
            rightDragFightMove = isFightMoveQueued;
            if (!rightDragLine) {
                const geo = new THREE.BufferGeometry();
                const mat = new THREE.LineBasicMaterial({ color: rightDragFightMove ? 0xff0000 : 0x00ff00, linewidth: 2, depthTest: false, transparent: true, opacity: 0.8 });
                rightDragLine = new THREE.Line(geo, mat);
                rightDragLine.renderOrder = 999;
                rightDragLine.frustumCulled = false;
                scene.add(rightDragLine);
            }
            rightDragLine.material.color.setHex(rightDragFightMove ? 0xff0000 : 0x00ff00);
            rightDragLine.geometry.setFromPoints(rightDragPath);
            rightDragLine.visible = true;
        } else {
            const milBldgs = selectedEntities.filter(b => b.faction === localFaction && ["barracks", "mercenary_post", "siegeshop"].includes(b.type));
            if (milBldgs.length > 0) {
                let cmdState = "moving";
                if (isFightMoveQueued) cmdState = "fightmove";
                if (helpMode) cmdState = "help";
                
                if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                    window.PvpCommands.queue({
                        type: "set_rally",
                        buildingIds: milBldgs.map(b => b.id),
                        pt: { x: pt.x, y: pt.y, z: pt.z },
                        cmdState: cmdState,
                        targetEntityId: clickedEnemy ? clickedEnemy.id : null
                    });
                } else {
                    milBldgs.forEach(b => {
                        b.rallyPoint = pt.clone();
                        b.rallyCommand = {
                            state: cmdState,
                            targetPosition: pt.clone(),
                            targetEntity: clickedEnemy
                        };
                    });
                    showStatusLog(cmdState === "fightmove" ? "Fight Move Rally point set!" : (cmdState === "help" ? "Help Rally point set!" : "Rally point set!"));
                }
                if (typeof playSfx === "function") playSfx(cmdState === "fightmove" ? "order_attack" : "order_move");
                
                // Clear the queued modes after issuing
                isFightMoveQueued = false;
                helpMode = false;
                document.body.style.cursor = "default";
                if (fightMoveIndicator) fightMoveIndicator.visible = false;
                if (helpGroundIndicator) helpGroundIndicator.visible = false;
            }
        }
    }
}
let _hoverRaycastRafPending = false;
const _hoverRaycaster = new THREE.Raycaster();
const _hoverMouseVec = new THREE.Vector2();

function _runHoverRaycastUpdate() {
    _hoverRaycastRafPending = false;
    if (isRightDrag || isDragging || placementMode || wallDrawMode) {
        if (wallTargetIndicator) wallTargetIndicator.visible = false;
        return;
    }
    if (wallTargetIndicator) wallTargetIndicator.visible = false;
    let hoveringEnemy = false;
    let hoveringBlueprint = false;
    let hoveringHelp = false;
    if (selectedEntities.some(ent => ent.faction === localFaction && ent.baseSpeed > 0)) {
        _hoverMouseVec.set(
            (window.mouseX / window.innerWidth) * 2 - 1,
            -(window.mouseY / window.innerHeight) * 2 + 1
        );
        _hoverRaycaster.setFromCamera(_hoverMouseVec, camera);
        // Enemy and Blueprint hover logic
        const hasKing = selectedEntities.some(e => e.type === "king");
        const hasPeasant = selectedEntities.some(e => e.type === "peasant");
        const checkMeshes = collectSpatialRayCandidates(_hoverRaycaster.ray, {
            includeUnits: true,
            includeBuildings: true,
            includeTrees: hasKing,
            filterFn: (ent) => (
                (ent.faction !== localFaction && ent.faction !== "neutral" && (ent.type !== "tree" || hasKing) && ent.type !== "stone" && ent.type !== "gold" && ent.type !== "iron") ||
                (ent.faction === localFaction && ent.isPlanned && hasPeasant) ||
                (ent.faction === localFaction && !ent.isPlanned && canStructureBeRepaired(ent, localFaction) && hasPeasant) ||
                (helpMode && ent.faction === localFaction)
            )
        });
        const intersects = _hoverRaycaster.intersectObjects(checkMeshes, true).filter(h => !h.object.isCosmetic);
        if (intersects.length > 0) {
            let root = intersects[0].object;
            while (root.parent && root.parent !== scene) {
                root = root.parent;
            }
            let hoveredEnt = (root.userData && root.userData.entity) || entities.find(ent => ent.mesh === root);
            if (hoveredEnt) hoveredEnt = getParentTowerIfTile(hoveredEnt);
            if (hoveredEnt) {
                if (helpMode && hoveredEnt.faction === localFaction) {
                    if (helpHoverIndicator) {
                        helpHoverIndicator.position.copy(hoveredEnt.mesh.position);
                        helpHoverIndicator.position.y += (hoveredEnt.height || 1.0) + 1.0;
                        helpHoverIndicator.quaternion.copy(camera.quaternion);
                        helpHoverIndicator.visible = true;
                    }
                    if (helpGroundIndicator) helpGroundIndicator.visible = false;
                    hoveringHelp = true;
                } else if (hoveredEnt.faction === localFaction && ((hoveredEnt.isPlanned && hasPeasant) || (!hoveredEnt.isPlanned && canStructureBeRepaired(hoveredEnt, localFaction) && hasPeasant))) {
                    hoveringBlueprint = true;
                } else if (hoveredEnt.faction !== localFaction && (hoveredEnt.type !== "tree" || hasKing)) {
                    enemyTargetIndicator.position.copy(hoveredEnt.mesh.position);
                    enemyTargetIndicator.position.y += (hoveredEnt.height || 1.0) + 1.0;
                    enemyTargetIndicator.quaternion.copy(camera.quaternion);
                    enemyTargetIndicator.visible = true;
                    hoveringEnemy = true;
                }
            }
        }
        // Wall hover logic
        if (!hoveringEnemy && !hoveringBlueprint && terrainMesh) {
            const wallMeshes = [];
            const seenWallMeshes = new Set();
            const tHit = _hoverRaycaster.intersectObject(terrainMesh);
            if (tHit.length > 0) {
                const tx = tHit[0].point.x;
                const tz = tHit[0].point.z;
                const cx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((tx + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
                const cz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((tz + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
                for (let dx = -3; dx <= 3; dx++) {
                    for (let dz = -3; dz <= 3; dz++) {
                        const cellX = cx + dx;
                        const cellZ = cz + dz;
                        if (cellX >= 0 && cellX < SPATIAL_WIDTH && cellZ >= 0 && cellZ < SPATIAL_HEIGHT) {
                            const localBuildings = buildingGrid[cellZ * SPATIAL_WIDTH + cellX];
                            if (localBuildings) {
                                for (let i = 0; i < localBuildings.length; i++) {
                                    const ent = localBuildings[i];
                                    if (!ent.isDead && !ent.isPlanned && ent.mesh && (ent.type === "wall_column" || ent.type === "wall_ramp" || ent.type === "gatehouse" || ent.type === "keep" || ent.type === "tower")) {
                                        if (!seenWallMeshes.has(ent.mesh)) {
                                            seenWallMeshes.add(ent.mesh);
                                            wallMeshes.push(ent.mesh);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if (wallMeshes.length > 0) {
                const wallHits = _hoverRaycaster.intersectObjects(wallMeshes, true).filter(h => !h.object.isCosmetic);
                if (wallHits.length > 0) {
                    wallTargetIndicator.position.copy(wallHits[0].point);
                    wallTargetIndicator.position.y += 0.2;
                    wallTargetIndicator.visible = true;
                }
            }
        }
    }
    if (!hoveringEnemy && enemyTargetIndicator) {
        enemyTargetIndicator.visible = false;
    }
    if (!hoveringHelp && helpHoverIndicator) {
        helpHoverIndicator.visible = false;
    }
    if (hoveringBlueprint) {
        document.body.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'32\' height=\'32\'><text y=\'24\' font-size=\'24\'>🔨</text></svg>") 16 16, pointer';
    } else if (hoveringHelp) {
        document.body.style.cursor = 'pointer';
    } else if (helpMode) {
        document.body.style.cursor = 'crosshair';
    } else if (isRepairMode) {
        document.body.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'32\' height=\'32\'><text y=\'24\' font-size=\'24\'>🔨</text></svg>") 16 16, pointer';
    } else if (isCancelMode) {
        document.body.style.cursor = 'url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'32\' height=\'32\'><text y=\'24\' font-size=\'24\'>🚫</text></svg>") 16 16, not-allowed';
    } else if (!attackGroundMode) {
        document.body.style.cursor = "default";
    }
}

function onMouseMove(e) {
    window.mouseX = e.clientX;
    window.mouseY = e.clientY;
    if (isRightDrag) {
        const pt = getTerrainIntersection(e.clientX, e.clientY);
        if (pt) {
            const last = rightDragPath[rightDragPath.length - 1];
            if (!last || Math.hypot(last.x - pt.x, last.z - pt.z) >= 1.0) {
                rightDragPath.push(pt.clone());
                if (rightDragLine) {
                    rightDragLine.geometry.setFromPoints(rightDragPath);
                    rightDragLine.geometry.attributes.position.needsUpdate = true;
                }
            }
        }
        return;
    }
    if (isDragging || placementMode || wallDrawMode) {
        if (wallTargetIndicator) wallTargetIndicator.visible = false;
    }
    if (attackGroundMode && attackGroundIndicator) {
        const pt = getTerrainIntersection(e.clientX, e.clientY);
        if (pt) {
            attackGroundIndicator.position.set(pt.x, pt.y + 0.1, pt.z);
            attackGroundIndicator.visible = true;
        } else {
            attackGroundIndicator.visible = false;
        }
    } else if (attackGroundIndicator) {
        attackGroundIndicator.visible = false;
    }
    
    if (helpMode && helpGroundIndicator) {
        const pt = getTerrainIntersection(e.clientX, e.clientY);
        if (pt) {
            helpGroundIndicator.position.set(pt.x, pt.y + 0.1, pt.z);
            helpGroundIndicator.visible = true;
        } else {
            helpGroundIndicator.visible = false;
        }
    } else if (helpGroundIndicator) {
        helpGroundIndicator.visible = false;
    }
    
    if (isFightMoveQueued && fightMoveIndicator) {
        const pt = getTerrainIntersection(e.clientX, e.clientY);
        if (pt) {
            fightMoveIndicator.position.set(pt.x, pt.y + 0.1, pt.z);
            fightMoveIndicator.visible = true;
        } else {
            fightMoveIndicator.visible = false;
        }
    } else if (fightMoveIndicator) {
        fightMoveIndicator.visible = false;
    }
    
    if (!isDragging && !placementMode && !wallDrawMode) {
        if (!_hoverRaycastRafPending) {
            _hoverRaycastRafPending = true;
            requestAnimationFrame(_runHoverRaycastUpdate);
        }
    }
    if (placementMode) {
        handlePlacementGhostUpdate(e);
        return;
    }
    if (!isDragging && wallDrawMode) {
        const pt = getTerrainIntersection(e.clientX, e.clientY);
        if (pt) {
            window.throttledUpdateWallGhosts(pt, pt);
        } else {
            clearWallGhosts();
            lastGhostUpdateKey = "";
        }
    }
    if (isDragging && wallDrawMode && wallDrawStart) {
        const pt = getTerrainIntersection(e.clientX, e.clientY);
        if (pt) {
            window.lastWallDrawEndPt = pt.clone();
            if (wallDrawMode === "freehand") {
                const last = wallFreehandPath[wallFreehandPath.length - 1];
                if (!last || Math.hypot(last.x - pt.x, last.z - pt.z) >= 0.5) {
                    wallFreehandPath.push(pt.clone());
                }
            }
            window.throttledUpdateWallGhosts(wallDrawStart, pt);
        }
        return;
    }
    if (isDragging) {
        dragEnd.set(e.clientX, e.clientY);
        const dragBox = document.getElementById("drag-box");
        dragBox.style.display = "block";
        const left = Math.min(dragStart.x, dragEnd.x);
        const top = Math.min(dragStart.y, dragEnd.y);
        const width = Math.abs(dragStart.x - dragEnd.x);
        const height = Math.abs(dragStart.y - dragEnd.y);
        dragBox.style.left = left + "px";
        dragBox.style.top = top + "px";
        dragBox.style.width = width + "px";
        dragBox.style.height = height + "px";
    }
}
function _findTowerTilesNear(tx, tz) {
    const out = [];
    if (typeof floorTileGrid === "undefined" || !floorTileGrid) return out;
    if (buildingGridDirty) rebuildBuildingGrid();
    const minX = Math.max(0, Math.floor(tx - 0.8 + MAP_HALF_W));
    const maxX = Math.min(MAP_MAX_X, Math.floor(tx + 0.8 + MAP_HALF_W));
    const minZ = Math.max(0, Math.floor(tz - 0.8 + MAP_HALF_H));
    const maxZ = Math.min(MAP_MAX_Z, Math.floor(tz + 0.8 + MAP_HALF_H));
    const seen = new Set();
    for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
            const list = floorTileGrid[gz * MAP_WIDTH + gx];
            if (!list) continue;
            for (let i = 0; i < list.length; i++) {
                const ent = list[i];
                if (ent.type === "tower_tile" && !ent.isDead && !ent.isPlanned && !seen.has(ent)) {
                    seen.add(ent);
                    if (Math.abs(tx - ent.x) <= 0.8 && Math.abs(tz - ent.z) <= 0.8) {
                        out.push(ent);
                    }
                }
            }
        }
    }
    return out;
}

function onMouseUp(e) {
    if (isBuildingDragging) {
        let pts = buildingDragLinePoints;
        if ((!pts || pts.length === 0) && buildingDragStart) {
            pts = [buildingDragStart.clone()];
        }
        if (pts && pts.length > 0 && placementMode) {
            if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                const fState = getFactionState(localFaction);
                window.PvpCommands.queue({
                    type: "place_buildings",
                    mode: placementMode,
                    points: pts.map(p => ({ x: p.x, z: p.z })),
                    prodIdx: fState.workshopPreferences[placementMode] || 0
                });
            } else {
                for (let p of pts) {
                    if (!placementMode) break; // Stop if we ran out of resources and cancelPlacement was called
                    tryPlaceBuildingAt(p, placementMode);
                }
                updateUI();
            }
        }
        isBuildingDragging = false;
        buildingDragStart = null;
        buildingDragGhosts.forEach(g => {
            scene.remove(g);
            disposeHierarchy(g);
        });
        buildingDragGhosts = [];
        buildingDragLinePoints = [];
        if (placementGhost) {
            placementGhost.visible = true;
            let curPt = getTerrainIntersection(e.clientX, e.clientY);
            curPt = getSnappedPoint(curPt, e, placementMode);
            if (curPt) placementGhost.position.set(curPt.x, curPt.y, curPt.z);
        }
        return;
    }
    if (isRightDrag) {
        isRightDrag = false;
        if (rightDragLine) {
            rightDragLine.visible = false;
        }
        let totalLength = 0;
        for (let i = 0; i < rightDragPath.length - 1; i++) {
            totalLength += Math.hypot(rightDragPath[i+1].x - rightDragPath[i].x, rightDragPath[i+1].z - rightDragPath[i].z);
        }
        const mobileUnits = selectedEntities.filter(unit => unit.faction === localFaction && unit.baseSpeed > 0);
        if (totalLength > 2.0 && mobileUnits.length > 1) {
            const spacing = totalLength / (mobileUnits.length - 1);
            let currentDist = 0;
            let pathIdx = 0;
            let currentSegDist = 0;
            const usedTileIds = new Set();
            const usePvpBatch = !!(window.PvpCommands && window.PvpCommands.beginOrderBatch && window.isPvpCommandMode && window.isPvpCommandMode());
            if (usePvpBatch) window.PvpCommands.beginOrderBatch();
            try {
            mobileUnits.forEach((unit, idx) => {
                let targetPos = rightDragPath[0].clone();
                if (idx === mobileUnits.length - 1) {
                    targetPos = rightDragPath[rightDragPath.length - 1].clone();
                } else if (idx > 0) {
                    const targetDist = idx * spacing;
                    while (pathIdx < rightDragPath.length - 1) {
                        const p1 = rightDragPath[pathIdx];
                        const p2 = rightDragPath[pathIdx + 1];
                        const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
                        if (currentDist + segLen >= targetDist) {
                            const t = (targetDist - currentDist) / segLen;
                            targetPos.x = p1.x + (p2.x - p1.x) * t;
                            targetPos.z = p1.z + (p2.z - p1.z) * t;
                            break;
                        } else {
                            currentDist += segLen;
                            pathIdx++;
                        }
                    }
                }
                // Check if targetPos is on or near a tower_tile
                const nearbyTiles = _findTowerTilesNear(targetPos.x, targetPos.z);
                if (nearbyTiles.length > 0) {
                    let bestTile = nearbyTiles.find(t => !usedTileIds.has(t.id));
                    if (!bestTile) {
                        let minDist = Infinity;
                        nearbyTiles.forEach(t => {
                            const d = Math.hypot(t.x - targetPos.x, t.z - targetPos.z);
                            if (d < minDist) { minDist = d; bestTile = t; }
                        });
                    }
                    if (bestTile) {
                        usedTileIds.add(bestTile.id);
                        targetPos.x = bestTile.x;
                        targetPos.z = bestTile.z;
                        targetPos.y = bestTile.y + (bestTile.height || 1.0);
                    }
                } else {
                    targetPos.y = getFloorHeight({radius: 0.1, y: 10000}, targetPos.x, targetPos.z).y;
                }
                let cmd = {
                    workerBuilding: null,
                    payloadResource: null,
                    intendedFetchAmount: 0,
                    state: "moving",
                    targetPosition: rightDragTargetEntity ? null : targetPos,
                    targetEntity: rightDragTargetEntity,
                    fightMoveDestination: null
                };
                if (rightDragTargetEntity) {
                    if (rightDragTargetEntity.faction === localFaction && rightDragTargetEntity.isPlanned && unit.type === "peasant") {
                        cmd.workerBuilding = rightDragTargetEntity;
                        let rType = rightDragTargetEntity.material || ((rightDragTargetEntity.type === "wall_column" || rightDragTargetEntity.type === "gatehouse" || rightDragTargetEntity.type === "wall_ramp") ? "stone" : "wood");
                        cmd.payloadResource = rType;
                        if (unit.payloadAmount > 0 && unit.payloadResource === rType) {
                            cmd.state = "constructing_delivering";
                            cmd.intendedFetchAmount = 0;
                            cmd.targetPosition = new THREE.Vector3(rightDragTargetEntity.x, getTerrainHeight(rightDragTargetEntity.x, rightDragTargetEntity.z), rightDragTargetEntity.z);
                        } else {
                            cmd.state = "constructing_fetching";
                            cmd.intendedFetchAmount = 20;
                            const keep = (window.__gameStateCache ? (unit.faction === 'red' ? window.__gameStateCache.redKeep : window.__gameStateCache.blueKeep) : null);
                            if (keep) {
                                cmd.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                            } else {
                                cmd.targetPosition = new THREE.Vector3(unit.x, getTerrainHeight(unit.x, unit.z), unit.z);
                            }
                        }
                        cmd.targetEntity = null;
                    } else if (rightDragTargetEntity.faction === localFaction && !rightDragTargetEntity.isPlanned && canStructureBeRepaired(rightDragTargetEntity, localFaction) && unit.type === "peasant") {
                        cmd.state = "repairing";
                        cmd.workerBuilding = rightDragTargetEntity;
                        cmd.repairFraction = 0;
                        if (!(window.isPvpCommandMode && window.isPvpCommandMode())) {
                            markStructureForRepair(rightDragTargetEntity);
                        }
                        cmd.targetPosition = new THREE.Vector3(rightDragTargetEntity.x, getTerrainHeight(rightDragTargetEntity.x, rightDragTargetEntity.z), rightDragTargetEntity.z);
                        cmd.targetEntity = null;
                    } else if (rightDragTargetEntity.faction !== localFaction) {
                        if (unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel") {
                            cmd.state = "attack_ground";
                            cmd.targetPosition = getPredictedTargetPosition(rightDragTargetEntity);
                            cmd.targetEntity = null;
                            cmd.timeStationary = 0;
                        } else if (unit.weapon === "Ram" && !isStructureEntity(rightDragTargetEntity)) {
                            cmd.state = "moving";
                            cmd.targetPosition = new THREE.Vector3(rightDragTargetEntity.x, getTerrainHeight(rightDragTargetEntity.x, rightDragTargetEntity.z), rightDragTargetEntity.z);
                            cmd.targetEntity = null;
                            cmd.timeStationary = 0;
                        } else {
                            cmd.state = "attacking";
                            if (unit.weapon === "Ram") cmd.timeStationary = 0;
                        }
                    } else {
                        cmd.state = "moving";
                    }
                } else if (rightDragFightMove) {
                    cmd.state = "fightmove";
                    cmd.fightMoveDestination = targetPos.clone();
                } else {
                    cmd.state = "moving";
                }
                enqueueOrExecute(unit, e, cmd);
            });
            } finally {
                if (usePvpBatch) window.PvpCommands.flushOrderBatch();
            }
            showStatusLog(rightDragFightMove ? (e.shiftKey ? "Queued Fight Move Formation!" : "Fight Move Formation issued!") : (e.shiftKey ? "Queued Formation command!" : "Formation command issued."));
        } else if (rightDragPath.length > 0) {
            const pt = (totalLength > 2.0 ? rightDragPath[rightDragPath.length - 1] : rightDragPath[0]).clone();
            
            // Check if pt is on a tower_tile
            const nearTilesPt = _findTowerTilesNear(pt.x, pt.z);
            const hitTile = nearTilesPt.length > 0 ? nearTilesPt[0] : null;
            if (hitTile) {
                pt.x = hitTile.x;
                pt.z = hitTile.z;
                pt.y = hitTile.y + (hitTile.height || 1.0);
            }

            // Pre-calculate centroid for formation offset mapping to prevent scrambling
            let centroidX = 0, centroidZ = 0;
            mobileUnits.forEach(u => { centroidX += u.x; centroidZ += u.z; });
            centroidX /= mobileUnits.length;
            centroidZ /= mobileUnits.length;
            mobileUnits.forEach(u => {
                u._formationOffset = { x: u.x - centroidX, z: u.z - centroidZ };
            });
            
            let formationSpots = [];
            if (!rightDragTargetEntity && mobileUnits.length > 1) {
                const gx = Math.max(0, Math.min(MAP_MAX_X, Math.round(pt.x) + MAP_HALF_W));
                const gz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(pt.z) + MAP_HALF_H));
                const surfs = pathGrid[gz * MAP_WIDTH + gx];
                const isOnSiegeTower = (window.__activeSiegeTowers || []).some(st => 
                    st.state !== "dead" && !st.isPlanned && 
                    Math.abs(pt.x - st.x) <= 2.0 && Math.abs(pt.z - st.z) <= 2.0 && 
                    Math.abs(pt.y - (st.y + (st.height || 6.0))) <= 1.5
                );
                const isOnWall = isOnSiegeTower || (Math.abs(pt.y - getTerrainHeight(pt.x, pt.z)) > 2.0 && surfs && surfs.length > 0 && surfs.some(s => Math.abs(s - pt.y) < 1.5));
                
                if (isOnWall) {
                    for (let i = 0; i < mobileUnits.length; i++) {
                        formationSpots.push(pt.clone());
                    }
                }
                
                // If not enough wall spots (or we clicked the ground), fill remainder with ground honeycomb
                if (formationSpots.length < mobileUnits.length) {
                    const spacing = 1.05;
                    const groundY = getTerrainHeight(pt.x, pt.z);
                    let hexIndex = 1;
                    
                    // If no wall spots were found at all, the center point goes on the ground
                    if (formationSpots.length === 0) {
                        let centerPt = pt.clone();
                        centerPt.y = groundY;
                        formationSpots.push(centerPt);
                    }
                    
                    while (formationSpots.length < mobileUnits.length) {
                        let finalPt = pt.clone();
                        let ring = 1;
                        while (1 + 3 * ring * (ring + 1) <= hexIndex) ring++;
                        const idxInRing = hexIndex - (1 + 3 * (ring - 1) * ring);
                        const segment = Math.floor(idxInRing / ring);
                        const step = idxInRing % ring;
                        const corners = [[ring, 0], [0, ring], [-ring, ring], [-ring, 0], [0, -ring], [ring, -ring]];
                        const dq = [-1, -1, 0, 1, 1, 0];
                        const dr = [1, 0, -1, -1, 0, 1];
                        const q = corners[segment][0] + step * dq[segment];
                        const r = corners[segment][1] + step * dr[segment];
                        
                        finalPt.x += spacing * (q + r / 2);
                        finalPt.z += spacing * (Math.sqrt(3) / 2) * r;
                        finalPt.y = getTerrainHeight(finalPt.x, finalPt.z);
                        
                        // Ensure this ground spot isn't clipping inside the wall/keep footprint
                        const gcx = Math.max(0, Math.min(MAP_MAX_X, Math.floor(finalPt.x) + MAP_HALF_W));
                        const gcz = Math.max(0, Math.min(MAP_MAX_Z, Math.floor(finalPt.z) + MAP_HALF_H));
                        const cSurfs = pathGrid[gcz * MAP_WIDTH + gcx];
                        const isBlocked = cSurfs && (cSurfs.isBuilding || cSurfs.isWall || cSurfs.length === 0);
                        
                        if (!isBlocked) {
                            formationSpots.push(finalPt);
                        }
                        
                        hexIndex++;
                        if (hexIndex > 5000) break; // safety
                    }
                }
            }
            
            const unassignedSpots = [...formationSpots];
            mobileUnits.forEach(u => {
                let bestIdx = -1;
                let bestDist = Infinity;
                for (let i = 0; i < unassignedSpots.length; i++) {
                    const spot = unassignedSpots[i];
                    const spotOffsetX = spot.x - pt.x;
                    const spotOffsetZ = spot.z - pt.z;
                    const dist = Math.hypot(u._formationOffset.x - spotOffsetX, u._formationOffset.z - spotOffsetZ);
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestIdx = i;
                    }
                }
                if (bestIdx !== -1) {
                    u._assignedSpot = unassignedSpots[bestIdx];
                    unassignedSpots.splice(bestIdx, 1);
                } else {
                    u._assignedSpot = pt.clone();
                }
            });
            
            const usePvpBatch = !!(window.PvpCommands && window.PvpCommands.beginOrderBatch && window.isPvpCommandMode && window.isPvpCommandMode());
            if (usePvpBatch) window.PvpCommands.beginOrderBatch();
            try {
            mobileUnits.forEach((unit, uIdx) => {
                let cmd = {
                    workerBuilding: null,
                    payloadResource: null,
                    intendedFetchAmount: 0,
                    state: "moving",
                    targetPosition: null,
                    targetEntity: null,
                    fightMoveDestination: null
                };
                if (rightDragTargetEntity) {
                    if (rightDragTargetEntity.faction === localFaction && rightDragTargetEntity.isPlanned && unit.type === "peasant") {
                        cmd.workerBuilding = rightDragTargetEntity;
                        let rType = rightDragTargetEntity.material || ((rightDragTargetEntity.type === "wall_column" || rightDragTargetEntity.type === "gatehouse" || rightDragTargetEntity.type === "wall_ramp") ? "stone" : "wood");
                        cmd.payloadResource = rType;
                        if (unit.payloadAmount > 0 && unit.payloadResource === rType) {
                            cmd.state = "constructing_delivering";
                            cmd.intendedFetchAmount = 0;
                            cmd.targetPosition = new THREE.Vector3(rightDragTargetEntity.x, getTerrainHeight(rightDragTargetEntity.x, rightDragTargetEntity.z), rightDragTargetEntity.z);
                        } else {
                            cmd.state = "constructing_fetching";
                            cmd.intendedFetchAmount = 20;
                            const keep = (window.__gameStateCache ? (unit.faction === 'red' ? window.__gameStateCache.redKeep : window.__gameStateCache.blueKeep) : null);
                            if (keep) {
                                cmd.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                            } else {
                                cmd.targetPosition = new THREE.Vector3(unit.x, getTerrainHeight(unit.x, unit.z), unit.z);
                            }
                        }
                    } else if (rightDragTargetEntity.faction === localFaction && !rightDragTargetEntity.isPlanned && canStructureBeRepaired(rightDragTargetEntity, localFaction) && unit.type === "peasant") {
                        cmd.state = "repairing";
                        cmd.workerBuilding = rightDragTargetEntity;
                        cmd.repairFraction = 0;
                        if (!(window.isPvpCommandMode && window.isPvpCommandMode())) {
                            markStructureForRepair(rightDragTargetEntity);
                        }
                        cmd.targetPosition = new THREE.Vector3(rightDragTargetEntity.x, getTerrainHeight(rightDragTargetEntity.x, rightDragTargetEntity.z), rightDragTargetEntity.z);
                        cmd.targetEntity = null;
                    } else if (rightDragTargetEntity.faction !== localFaction) {
                        if (unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel") {
                            cmd.state = "attack_ground";
                            cmd.targetPosition = getPredictedTargetPosition(rightDragTargetEntity);
                            cmd.timeStationary = 0;
                        } else if (unit.weapon === "Ram" && !isStructureEntity(rightDragTargetEntity)) {
                            cmd.state = "moving";
                            cmd.targetPosition = new THREE.Vector3(rightDragTargetEntity.x, getTerrainHeight(rightDragTargetEntity.x, rightDragTargetEntity.z), rightDragTargetEntity.z);
                            cmd.targetEntity = null;
                            cmd.timeStationary = 0;
                        } else {
                            cmd.targetEntity = rightDragTargetEntity;
                            cmd.state = "attacking";
                            if (unit.weapon === "Ram") cmd.timeStationary = 0;
                        }
                    } else {
                        cmd.targetPosition = pt.clone();
                        cmd.state = "moving";
                    }
                } else {
                    let finalPt = unit._assignedSpot || pt.clone();
                    cmd.targetPosition = finalPt;
                    if (rightDragFightMove) {
                        cmd.state = "fightmove";
                        cmd.fightMoveDestination = finalPt.clone();
                    } else {
                        cmd.state = "moving";
                    }
                }
                enqueueOrExecute(unit, e, cmd);
            });
            } finally {
                if (usePvpBatch) window.PvpCommands.flushOrderBatch();
            }
            if (rightDragFightMove) {
                showStatusLog("Fight Move issued!");
                if (typeof playSfx === "function") playSfx("order_attack");
            } else {
                if (rightDragTargetEntity && rightDragTargetEntity.faction === localFaction && rightDragTargetEntity.isPlanned) {
                    showStatusLog("Construct order issued!");
                    if (typeof playSfx === "function") playSfx("order_move");
                } else if (rightDragTargetEntity && rightDragTargetEntity.faction === localFaction && !rightDragTargetEntity.isPlanned && canStructureBeRepaired(rightDragTargetEntity, localFaction)) {
                    showStatusLog("Repair order issued!");
                    if (typeof playSfx === "function") playSfx("order_move");
                } else {
                    const isEnemyAttack = !!(rightDragTargetEntity && rightDragTargetEntity.faction !== localFaction);
                    showStatusLog(rightDragTargetEntity ? "Attack order issued!" : "Movement command issued.");
                    if (typeof playSfx === "function") playSfx(isEnemyAttack ? "order_attack" : "order_move");
                }
            }
        }
        rightDragFightMove = false;
        rightDragPath = [];
        if (isFightMoveQueued) {
            isFightMoveQueued = false;
            document.body.style.cursor = "default";
            if (fightMoveIndicator) fightMoveIndicator.visible = false;
        }
        return;
    }
    if (!isDragging) return;
    if (wallDrawMode && wallDrawStart) {
        const pt = getTerrainIntersection(e.clientX, e.clientY) || window.lastWallDrawEndPt;
        if (pt) {
            commitWallDraw(wallDrawStart, pt);
        }
        currentCommandIndex++;
        isDragging = false;
        wallDrawStart = null;
        if (pt) {
            window.throttledUpdateWallGhosts(pt, pt);
        } else {
            clearWallGhosts();
        }
        return;
    }
    isDragging = false;
    const dragBox = document.getElementById("drag-box");
    dragBox.style.display = "none";
    dragEnd.set(e.clientX, e.clientY);
    if (isRepairMode) {
        const left = Math.min(dragStart.x, dragEnd.x);
        const top = Math.min(dragStart.y, dragEnd.y);
        const right = Math.max(dragStart.x, dragEnd.x);
        const bottom = Math.max(dragStart.y, dragEnd.y);
        const boxWidth = right - left;
        const boxHeight = bottom - top;
        if (boxWidth < 5 && boxHeight < 5) {
            // Single Click
            const raycaster = new THREE.Raycaster();
            const mouse = new THREE.Vector2(
                (dragStart.x / window.innerWidth) * 2 - 1,
                -(dragStart.y / window.innerHeight) * 2 + 1
            );
            raycaster.setFromCamera(mouse, camera);
            const checkMeshes = collectSpatialRayCandidates(raycaster.ray, {
                includeUnits: true,
                includeBuildings: true,
                includeTrees: false
            });
            const intersects = raycaster.intersectObjects(checkMeshes, true).filter(h => !h.object.isCosmetic);
            if (intersects.length > 0) {
                let root = intersects[0].object;
                while (root.parent && root.parent !== scene) {
                    root = root.parent;
                }
                let clicked = (root.userData && root.userData.entity) || entities.find(ent => ent.mesh === root);
                if (clicked && clicked.type === "tower_tile" && clicked.parentId) {
                    const parentTower = getEntityById(clicked.parentId);
                    if (parentTower) clicked = parentTower;
                }
                if (clicked && canStructureBeRepaired(clicked)) {
                    if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                        window.PvpCommands.queue({ type: "mark_repair", entityIds: [clicked.id] });
                    } else {
                        markStructureForRepair(clicked);
                        const bName = (BUILDING_TYPES[clicked.type] && BUILDING_TYPES[clicked.type].name) ? BUILDING_TYPES[clicked.type].name : clicked.type;
                        showStatusLog(`Marked ${bName} for repair.`);
                    }
                } else if (clicked) {
                    showStatusLog("Structure does not need repair.");
                }
            }
        } else {
            // Drag box selection: undamaged buildings in the drag box will NOT be marked for repair
            let markedCount = 0;
            const repairIds = [];
            const seenIds = new Set();
            const candidates = entities.filter(ent => ent.state !== "dead" && !ent.isPlanned && ent.mesh && ent.mesh.visible);
            candidates.forEach(ent => {
                let targetEnt = ent;
                if (targetEnt.type === "tower_tile" && targetEnt.parentId) {
                    const pt = getEntityById(targetEnt.parentId);
                    if (pt) targetEnt = pt;
                }
                if (seenIds.has(targetEnt.id)) return;
                seenIds.add(targetEnt.id);
                const tempV = new THREE.Vector3(targetEnt.x, targetEnt.y !== undefined ? targetEnt.y : getTerrainHeight(targetEnt.x, targetEnt.z), targetEnt.z);
                tempV.project(camera);
                const screenX = (tempV.x * 0.5 + 0.5) * window.innerWidth;
                const screenY = (tempV.y * -0.5 + 0.5) * window.innerHeight;
                if (screenX >= left && screenX <= right && screenY >= top && screenY <= bottom) {
                    if (canStructureBeRepaired(targetEnt)) {
                        if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                            repairIds.push(targetEnt.id);
                        } else {
                            markStructureForRepair(targetEnt);
                        }
                        markedCount++;
                    }
                }
            });
            if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                if (repairIds.length > 0) window.PvpCommands.queue({ type: "mark_repair", entityIds: repairIds });
                else showStatusLog("No damaged structures in selection.");
            } else if (markedCount > 0) {
                showStatusLog(`Marked ${markedCount} damaged structure(s) for repair.`);
            } else {
                showStatusLog("No damaged structures in selection.");
            }
        }
        return;
    }
    if (isCancelMode) {
        const left = Math.min(dragStart.x, dragEnd.x);
        const top = Math.min(dragStart.y, dragEnd.y);
        const right = Math.max(dragStart.x, dragEnd.x);
        const bottom = Math.max(dragStart.y, dragEnd.y);
        const boxWidth = right - left;
        const boxHeight = bottom - top;
        if (boxWidth < 5 && boxHeight < 5) {
            // Single Click
            const raycaster = new THREE.Raycaster();
            const mouse = new THREE.Vector2(
                (dragStart.x / window.innerWidth) * 2 - 1,
                -(dragStart.y / window.innerHeight) * 2 + 1
            );
            raycaster.setFromCamera(mouse, camera);
            const checkMeshes = collectSpatialRayCandidates(raycaster.ray, {
                includeUnits: true,
                includeBuildings: true,
                includeTrees: false
            });
            const intersects = raycaster.intersectObjects(checkMeshes, true).filter(h => !h.object.isCosmetic);
            if (intersects.length > 0) {
                let root = intersects[0].object;
                while (root.parent && root.parent !== scene) {
                    root = root.parent;
                }
                let clicked = (root.userData && root.userData.entity) || entities.find(ent => ent.mesh === root);
                if (clicked && clicked.type === "tower_tile" && clicked.parentId) {
                    const parentTower = getEntityById(clicked.parentId);
                    if (parentTower) clicked = parentTower;
                }
                if (clicked) {
                    if (clicked.isPlanned && clicked.faction === localFaction) {
                        window.cancelPlannedBuilding(clicked.id);
                        showStatusLog("Blueprint canceled.");
                    } else if (clicked.isMarkedForRepair && clicked.faction === localFaction) {
                        if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                            window.PvpCommands.queue({ type: "cancel_bp_rep", cancelIds: [], unrepairIds: [clicked.id] });
                        } else {
                            unmarkStructureForRepair(clicked);
                        }
                        showStatusLog("Repair command canceled.");
                    } else {
                        showStatusLog("No active blueprint or repair order on this structure.");
                    }
                }
            }
        } else {
            // Drag box selection: cancel blueprints and repair orders inside box
            let bpCanceled = 0;
            let repCanceled = 0;
            const cancelIds = [];
            const unrepairIds = [];
            const seenIds = new Set();
            const candidates = entities.filter(ent => ent.state !== "dead" && ent.mesh && ent.mesh.visible);
            candidates.forEach(ent => {
                let targetEnt = ent;
                if (targetEnt.type === "tower_tile" && targetEnt.parentId) {
                    const pt = getEntityById(targetEnt.parentId);
                    if (pt) targetEnt = pt;
                }
                if (seenIds.has(targetEnt.id)) return;
                seenIds.add(targetEnt.id);
                const tempV = new THREE.Vector3(targetEnt.x, targetEnt.y !== undefined ? targetEnt.y : getTerrainHeight(targetEnt.x, targetEnt.z), targetEnt.z);
                tempV.project(camera);
                const screenX = (tempV.x * 0.5 + 0.5) * window.innerWidth;
                const screenY = (tempV.y * -0.5 + 0.5) * window.innerHeight;
                if (screenX >= left && screenX <= right && screenY >= top && screenY <= bottom) {
                    if (targetEnt.isPlanned && targetEnt.faction === localFaction) {
                        if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                            cancelIds.push(targetEnt.id);
                        } else {
                            window.cancelPlannedBuilding(targetEnt.id);
                        }
                        bpCanceled++;
                    } else if (targetEnt.isMarkedForRepair && targetEnt.faction === localFaction) {
                        if (window.isPvpCommandMode && window.isPvpCommandMode()) {
                            unrepairIds.push(targetEnt.id);
                        } else {
                            unmarkStructureForRepair(targetEnt);
                        }
                        repCanceled++;
                    }
                }
            });
            if (window.isPvpCommandMode && window.isPvpCommandMode() && (cancelIds.length > 0 || unrepairIds.length > 0)) {
                window.PvpCommands.queue({ type: "cancel_bp_rep", cancelIds: cancelIds, unrepairIds: unrepairIds });
            }
            if (bpCanceled > 0 || repCanceled > 0) {
                showStatusLog(`Canceled ${bpCanceled} blueprint(s) and ${repCanceled} repair order(s).`);
            } else {
                showStatusLog("No blueprints or repair orders in selection.");
            }
        }
        return;
    }
    if (!e.shiftKey) {
        selectedEntities.forEach(ent => {
            if (ent.selectionRing) ent.selectionRing.visible = false;
        });
    }
    const boxWidth = Math.abs(dragStart.x - dragEnd.x);
    const boxHeight = Math.abs(dragStart.y - dragEnd.y);
    if (boxWidth < 5 && boxHeight < 5) {
        // Single Click
        const raycaster = new THREE.Raycaster();
        const mouse = new THREE.Vector2(
            (dragStart.x / window.innerWidth) * 2 - 1,
            -(dragStart.y / window.innerHeight) * 2 + 1
        );
        raycaster.setFromCamera(mouse, camera);
        const checkMeshes = collectSpatialRayCandidates(raycaster.ray, {
            includeUnits: true,
            includeBuildings: true,
            includeTrees: true
        });
        const intersects = raycaster.intersectObjects(checkMeshes, true).filter(h => !h.object.isCosmetic);
        if (intersects.length > 0) {
            let root = intersects[0].object;
            while (root.parent && root.parent !== scene) {
                root = root.parent;
            }
            let clicked = (root.userData && root.userData.entity) || entities.find(ent => ent.mesh === root);
            if (clicked) clicked = getParentTowerIfTile(clicked);
            if (clicked) {
                ensureSelectionRing(clicked);
                const now = performance.now();
                const isDoubleClick = (clicked === window.lastClickedEntity && (now - window.lastClickTime < 300));
                window.lastClickedEntity = clicked;
                window.lastClickTime = now;
                if (isDoubleClick) {
                    // Select all of this type on screen (local player faction)
                    const onScreen = entities.filter(ent => {
                        if (ent.state === "dead" || ent.faction !== localFaction) return false;
                        if (!ent.mesh || !ent.mesh.visible) return false;
                        if (ent.type !== clicked.type) return false;
                        if (ent.weapon !== clicked.weapon) return false;
                        const tempV = new THREE.Vector3(ent.x, ent.y, ent.z);
                        tempV.project(camera);
                        return (tempV.x >= -1 && tempV.x <= 1 && tempV.y >= -1 && tempV.y <= 1 && tempV.z >= 0 && tempV.z <= 1);
                    });
                    if (!e.shiftKey) {
                        selectedEntities.forEach(ent => {
                            if (ent.selectionRing) ent.selectionRing.visible = false;
                        });
                        selectedEntities = [];
                    }
                    onScreen.forEach(ent => {
                        if (!selectedEntities.includes(ent)) {
                            selectedEntities.push(ent);
                            ensureSelectionRing(ent);
                            if (ent.selectionRing) ent.selectionRing.visible = true;
                        }
                    });
                } else if (e.shiftKey) {
                    if (!selectedEntities.includes(clicked)) {
                        selectedEntities.push(clicked);
                        ensureSelectionRing(clicked);
                        if (clicked.selectionRing) clicked.selectionRing.visible = true;
                    } else {
                        selectedEntities = selectedEntities.filter(ent => ent !== clicked);
                        if (clicked.selectionRing) clicked.selectionRing.visible = false;
                    }
                } else {
                    selectedEntities.forEach(ent => {
                        if (ent.selectionRing) ent.selectionRing.visible = false;
                    });
                    selectedEntities = [clicked];
                    ensureSelectionRing(clicked);
                    if (clicked.selectionRing) clicked.selectionRing.visible = true;
                }
            } else {
                if (!e.shiftKey) {
                    selectedEntities.forEach(ent => {
                        if (ent.selectionRing) ent.selectionRing.visible = false;
                    });
                    selectedEntities = [];
                }
            }
        } else {
            if (!e.shiftKey) {
                selectedEntities.forEach(ent => {
                    if (ent.selectionRing) ent.selectionRing.visible = false;
                });
                selectedEntities = [];
            }
        }
    } else {
        // Box Select
        const left = Math.min(dragStart.x, dragEnd.x);
        const top = Math.min(dragStart.y, dragEnd.y);
        const right = Math.max(dragStart.x, dragEnd.x);
        const bottom = Math.max(dragStart.y, dragEnd.y);
        if (!e.shiftKey) {
            selectedEntities.forEach(ent => {
                if (ent.selectionRing) ent.selectionRing.visible = false;
            });
            selectedEntities = [];
        }
        entities.forEach(ent => {
            if (ent.state === "dead" || ent.type === "tower_tile") return;
            if (!ent.mesh || !ent.mesh.visible) return;
            const tempV = new THREE.Vector3(ent.x, ent.y, ent.z);
            tempV.project(camera);
            const screenX = (tempV.x *  .5 + .5) * window.innerWidth;
            const screenY = (tempV.y * -.5 + .5) * window.innerHeight;
            if (screenX >= left && screenX <= right && screenY >= top && screenY <= bottom) {
                if (ent.faction === localFaction) {
                    let shouldSelect = false;
                    const isBuilding = !!BUILDING_TYPES[ent.type];
                    const isUnit = !isBuilding;
                    if (e.ctrlKey && e.altKey) {
                        if (isUnit) shouldSelect = true;
                    } else if (e.ctrlKey) {
                        if (ent.type === "peasant") shouldSelect = true;
                    } else if (e.altKey) {
                        if (isBuilding) shouldSelect = true;
                    } else {
                        if (isUnit && ent.type !== "peasant" && ent.type !== "king") shouldSelect = true;
                    }
                    if (shouldSelect) {
                        if (!selectedEntities.includes(ent)) {
                            selectedEntities.push(ent);
                        }
                        ensureSelectionRing(ent);
                        if (ent.selectionRing) ent.selectionRing.visible = true;
                    }
                }
            }
        });
    }
    updateSelectionHUD();
}
function onMouseWheel(e) {
    if (keysPressed["Space"]) {
        customCameraAngle = THREE.MathUtils.clamp(customCameraAngle - e.deltaY * 0.001, -3.0, 1.0);
        updateCameraOffset();
        spacebarScrolled = true;
    } else {
        zoomFactor = THREE.MathUtils.clamp(zoomFactor + e.deltaY * 0.0015 * Math.max(1.0, zoomFactor * 0.8), 0.15, 8.0);
        updateCameraPosition();
    }
}
function onKeyDown(e) {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT")) {
        return;
    }
    if (!isGameStarted) {
        return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.code === "KeyZ" || e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (!keysPressed["KeyZ"]) {
            undoLastBlueprint();
        }
        keysPressed["KeyZ"] = true;
        return;
    }
    if (e.code === "KeyX" && !keysPressed["KeyX"]) {
        if (window.isPvpCommandMode && window.isPvpCommandMode()) {
            const unitIds = selectedEntities
                .filter(ent => ent.faction === localFaction && (ent.baseSpeed > 0 || ent.type === "peasant") && ent.state !== "dead")
                .map(ent => ent.id);
            if (unitIds.length > 0) {
                window.PvpCommands.queue({ type: "stop_units", unitIds: unitIds });
            }
        } else {
            let stoppedCount = 0;
            selectedEntities.forEach(ent => {
                if (ent.faction === localFaction && (ent.baseSpeed > 0 || ent.type === "peasant") && ent.state !== "dead") {
                    ent.state = (ent.type === "peasant") ? "wander" : "idle";
                    ent.path = null;
                    ent.targetPosition = null;
                    ent.targetEntity = null;
                    ent.savedFightMoveDest = null;
                    ent.gatherTarget = null;
                    ent.buildTarget = null;
                    ent.workerBuilding = null;
                    ent.commandQueue = [];
                    stoppedCount++;
                }
            });
            if (stoppedCount > 0) {
                showStatusLog(`Stopped ${stoppedCount} unit(s).`);
            }
        }
    }
    if (e.code === "KeyG" && !keysPressed["KeyG"] && document.getElementById("btn-attack-ground").style.display !== "none") {
        attackGroundMode = !attackGroundMode;
        document.body.style.cursor = attackGroundMode ? "crosshair" : "default";
        if (attackGroundMode) {
            helpMode = false;
            if (helpGroundIndicator) helpGroundIndicator.visible = false;
            isFightMoveQueued = false;
            if (fightMoveIndicator) fightMoveIndicator.visible = false;
        }
        if (!attackGroundMode && attackGroundIndicator) attackGroundIndicator.visible = false;
    }
    if (e.code === "KeyH" && !keysPressed["KeyH"]) {
        helpMode = !helpMode;
        document.body.style.cursor = helpMode ? "crosshair" : "default";
        if (helpMode) {
            attackGroundMode = false;
            if (attackGroundIndicator) attackGroundIndicator.visible = false;
            isFightMoveQueued = false;
            if (fightMoveIndicator) fightMoveIndicator.visible = false;
        }
    }
    if (e.code === "Backquote" && !keysPressed["Backquote"]) {
        const playerKing = entities.find(ent => ent.type === "king" && ent.faction === localFaction && ent.state !== "dead");
        if (playerKing) {
            if (selectedEntities.length === 1 && selectedEntities[0] === playerKing) {
                cameraLookAt.x = playerKing.x;
                cameraLookAt.z = playerKing.z;
                updateCameraPosition();
            } else {
                selectedEntities.forEach(ent => {
                    if (ent.selectionRing) ent.selectionRing.visible = false;
                });
                selectedEntities = [playerKing];
                ensureSelectionRing(playerKing);
                if (playerKing.selectionRing) playerKing.selectionRing.visible = true;
                updateSelectionHUD();
            }
        }
    }
    if (e.code === "Space") {
        e.preventDefault();
        if (!keysPressed["Space"]) {
            spacebarScrolled = false;
        }
    }
    const selectBuildingHotkey = (type, name) => {
        const building = entities.find(ent => ent.type === type && ent.faction === localFaction && ent.state !== "dead" && !ent.isPlanned);
        if (building) {
            if (selectedEntities.length === 1 && selectedEntities[0] === building) {
                cameraLookAt.x = building.x;
                cameraLookAt.z = building.z;
                updateCameraPosition();
            } else {
                selectedEntities.forEach(ent => {
                    if (ent.selectionRing) ent.selectionRing.visible = false;
                });
                selectedEntities = [building];
                ensureSelectionRing(building);
                if (building.selectionRing) building.selectionRing.visible = true;
                updateSelectionHUD();
            }
        } else {
            showStatusLog(`No active ${name} found.`, "warning");
        }
    };
    if (e.code === "KeyM" && !keysPressed["KeyM"]) selectBuildingHotkey("market", "market");
    if (e.code === "KeyB" && !keysPressed["KeyB"]) selectBuildingHotkey("barracks", "barracks");
    if (e.code === "KeyV" && !keysPressed["KeyV"]) selectBuildingHotkey("siegeshop", "siege shop");
    if (e.code === "KeyK" && !keysPressed["KeyK"]) selectBuildingHotkey("keep", "keep");
    if (e.code === "KeyN" && !keysPressed["KeyN"]) selectBuildingHotkey("mercenary_post", "mercenary post");
    keysPressed[e.code] = true;
    if (e.code === "F3") {
        e.preventDefault();
        window.__perfOverlayVisible = !window.__perfOverlayVisible;
        const perfEl = document.getElementById("perf-overlay");
        if (perfEl) perfEl.style.display = window.__perfOverlayVisible ? "block" : "none";
        return;
    }
    if (e.code === "Escape") {
        if (window.isPaused) {
            window.isPaused = false;
            document.getElementById("pause-menu").style.display = "none";
            if (gameDifficulty === "pvp" && window.PvpNetwork && window.PvpNetwork.isConnected()) {
                window.PvpNetwork.sendPacket({ kind: "pause", paused: false });
            }
            return;
        }
        cancelPlacement();
        isFightMoveQueued = false;
        if (attackGroundMode) {
            attackGroundMode = false;
            document.body.style.cursor = "default";
            if (attackGroundIndicator) attackGroundIndicator.visible = false;
        }
        if (helpMode) {
            helpMode = false;
            document.body.style.cursor = "default";
        }
        if (isFightMoveQueued) {
            isFightMoveQueued = false;
            document.body.style.cursor = "default";
            if (fightMoveIndicator) fightMoveIndicator.visible = false;
        }
        if (wallDrawMode) {
            wallDrawMode = null;
            clearWallGhosts();
            document.querySelectorAll("#group-walls button").forEach(b => b.classList.remove("active-prod"));
        }
        if (selectedEntities.length > 0) {
            selectedEntities.forEach(ent => {
                if (ent.selectionRing) ent.selectionRing.visible = false;
            });
            selectedEntities = [];
            updateSelectionHUD();
        }
    }
    // F key queues Fight Move (attack-move)
    if (e.code === "KeyF") {
        const hasMobileUnit = selectedEntities.some(u => u.baseSpeed > 0 && u.faction === localFaction);
        const hasMilBldg = selectedEntities.some(ent => ent.faction === localFaction && ["barracks", "mercenary_post", "siegeshop"].includes(ent.type));
        if (hasMobileUnit || hasMilBldg) {
            isFightMoveQueued = true;
            if (attackGroundMode) {
                attackGroundMode = false;
                if (attackGroundIndicator) attackGroundIndicator.visible = false;
            }
            if (helpMode) {
                helpMode = false;
                if (helpGroundIndicator) helpGroundIndicator.visible = false;
            }
            document.body.style.cursor = "crosshair";
            showStatusLog("Fight-Move mode active. Click ground to attack-move.");
        }
    }
    // Camera Rotation
    if (e.code === "KeyQ") {
        cameraOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 4);
        updateCameraPosition();
    }
    if (e.code === "KeyE") {
        cameraOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
        updateCameraPosition();
    }
    // Control Groups
    if (e.code.startsWith("Digit")) {
        const num = parseInt(e.code.replace("Digit", ""));
        if (!isNaN(num) && num >= 0 && num <= 9) {
            if (e.ctrlKey || e.altKey) {
                // Override group
                controlGroups[num] = [...selectedEntities];
                showStatusLog(`Group ${num} saved (${selectedEntities.length} units).`);
            } else if (e.shiftKey) {
                // Add to group
                let added = 0;
                selectedEntities.forEach(ent => {
                    if (!controlGroups[num].includes(ent)) {
                        controlGroups[num].push(ent);
                        added++;
                    }
                });
                showStatusLog(`Added ${added} units to Group ${num}.`);
            } else {
                // Select group
                if (controlGroups[num].length > 0) {
                    // Filter out dead/missing entities
                    controlGroups[num] = controlGroups[num].filter(ent => ent.state !== "dead" && entities.includes(ent));
                    if (controlGroups[num].length > 0) {
                        const isAlreadySelected = selectedEntities.length === controlGroups[num].length &&
                            controlGroups[num].every(ent => selectedEntities.includes(ent));
                        if (isAlreadySelected) {
                            let cx = 0, cz = 0;
                            controlGroups[num].forEach(ent => {
                                cx += ent.x;
                                cz += ent.z;
                            });
                            cameraLookAt.x = cx / controlGroups[num].length;
                            cameraLookAt.z = cz / controlGroups[num].length;
                            cameraLookAt.y = getTerrainHeight(cameraLookAt.x, cameraLookAt.z);
                            updateCameraPosition();
                        } else {
                            isFightMoveQueued = false;
                            selectedEntities.forEach(ent => {
                                if (ent.selectionRing) ent.selectionRing.visible = false;
                            });
                            selectedEntities = [...controlGroups[num]];
                            selectedEntities.forEach(ent => {
                                if (ent.selectionRing) ent.selectionRing.visible = true;
                            });
                            updateSelectionHUD();
                        }
                    } else {
                        showStatusLog(`Group ${num} is empty.`);
                    }
                }
            }
        }
    }
}
function onKeyUp(e) {
    if (e.code === "Space") {
        if (!spacebarScrolled) {
            if (Math.abs(customCameraAngle - 0.0) > 0.01 && Math.abs(customCameraAngle - 1.0) > 0.01) {
                customCameraAngle = 0.0;
            } else {
                customCameraAngle = customCameraAngle < 0.5 ? 1.0 : 0.0;
            }
            updateCameraOffset();
        }
    }
    keysPressed[e.code] = false;
}
// --- KEYBOARD CAMERA MOVEMENT ---
function handleCameraMovement(deltaTime) {
    const forwardVec = new THREE.Vector3(-cameraOffset.x, 0, -cameraOffset.z).normalize();
    const rightVec = new THREE.Vector3(-forwardVec.z, 0, forwardVec.x);
    const step = panSpeed * zoomFactor * 60 * deltaTime;
    if (keysPressed["KeyW"] || keysPressed["ArrowUp"]) {
        cameraLookAt.addScaledVector(forwardVec, step);
    }
    if (keysPressed["KeyS"] || keysPressed["ArrowDown"]) {
        cameraLookAt.addScaledVector(forwardVec, -step);
    }
    if (keysPressed["KeyA"] || keysPressed["ArrowLeft"]) {
        cameraLookAt.addScaledVector(rightVec, -step);
    }
    if (keysPressed["KeyD"] || keysPressed["ArrowRight"]) {
        cameraLookAt.addScaledVector(rightVec, step);
    }
    cameraLookAt.x = THREE.MathUtils.clamp(cameraLookAt.x, -(MAP_HALF_W + 25), MAP_HALF_W + 25);
    cameraLookAt.z = THREE.MathUtils.clamp(cameraLookAt.z, -(MAP_HALF_H + 25), MAP_HALF_H + 25);
    cameraLookAt.y = getTerrainHeight(cameraLookAt.x, cameraLookAt.z);
    updateCameraPosition();
}
