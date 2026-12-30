// --- SPAWNING LOGIC (PEASANTS) ---
function handleSpawning(deltaTime) {
    entities.forEach(entity => {
        if (entity.state === "dead" || entity.isPlanned || entity.isZzz) return;
        if (entity.type === "keep" || entity.type === "house") {
            const config = BUILDING_TYPES[entity.type];
            entity.spawnedPeasants = entity.spawnedPeasants.filter(p => !p.isDead);
            if (entity.spawnedPeasants.length < config.peasantCap) {
                entity.spawnTimer += deltaTime;
                if (entity.spawnTimer >= 8.0) {
                    let spawnPt = null;
                    for (let attempts = 0; attempts < 10; attempts++) {
                        const angle = GameRNG.sim.angle();
                        const dist = (entity.radius || 0.5) + 1.5;
                        const px = entity.x + Math.cos(angle) * dist;
                        const pz = entity.z + Math.sin(angle) * dist;
                        const cx = Math.floor(px) + MAP_HALF_W;
                        const cz = Math.floor(pz) + MAP_HALF_H;
                        if (cx >= 0 && cx < MAP_WIDTH && cz >= 0 && cz < MAP_HEIGHT) {
                            const pg = pathGrid[cz * MAP_WIDTH + cx];
                            if (!pg || (pg.length !== 0 && !pg.isBuilding)) {
                                spawnPt = {x: px, z: pz};
                                break;
                            }
                        }
                    }
                    if (spawnPt) {
                        if (isEconomyFaction(entity.faction)) {
                            const fRes = getFactionResources(entity.faction);
                            let totalFood = (fRes.premium_food || 0) + (fRes.food || 0);
                            let totalPeasants = entities.filter(e => e.faction === entity.faction && e.type === "peasant" && e.state !== "dead").length;
                            if (totalFood < 10) {
                                if (totalPeasants === 0 && entity.type === "keep") {
                                    // First peasant spawns for free at the Keep
                                    entity.spawnTimer = 0;
                                    const p = createEntity("peasant", entity.faction, spawnPt.x, spawnPt.z, false, entity);
                                    p.state = "wander";
                                    if (window.MatchStats) window.MatchStats.recordPeasantSpawned(entity.faction);
                                    if (entity.faction === localFaction) showStatusLog("Emergency Peasant spawned for free at Keep!");
                                    updateUI();
                                } else {
                                    // Insufficient food to spawn peasant
                                    entity.spawnTimer = 7.0; // Retry next second
                                }
                            } else {
                                let needed = 10;
                                let premiumToUse = Math.min(needed, fRes.premium_food || 0);
                                if (premiumToUse > 0) {
                                    fRes.gold += premiumToUse * 1;
                                    if (window.MatchStats) window.MatchStats.recordLuxuryConsumed(entity.faction, "premium_food", premiumToUse, premiumToUse * 1);
                                    spawnFloatingText("+" + (premiumToUse * 1) + " Gold", entity.x, entity.y + 4.0, entity.z, 0xffd700);
                                }
                                if (fRes.premium_food !== undefined) {
                                    fRes.premium_food -= premiumToUse;
                                }
                                needed -= premiumToUse;
                                fRes.food -= needed;
                                entity.spawnTimer = 0;
                                const p = createEntity("peasant", entity.faction, spawnPt.x, spawnPt.z, false, entity);
                                p.state = "wander";
                                if (window.MatchStats) window.MatchStats.recordPeasantSpawned(entity.faction);
                                if (entity.faction === localFaction) showStatusLog("Peasant spawned at " + config.name + "!");
                                updateUI();
                            }
                        } else {
                            // AI factions don't use resources for peasants in the same way, or just bypass it here
                            entity.spawnTimer = 0;
                            const p = createEntity("peasant", entity.faction, spawnPt.x, spawnPt.z, false, entity);
                            p.state = "wander";
                            if (window.MatchStats) window.MatchStats.recordPeasantSpawned(entity.faction);
                            updateUI();
                        }
                    } else {
                        // Could not find spawn point, try again later
                        entity.spawnTimer = 7.0; // Retry in 1 second
                    }
                }
            } else {
                entity.spawnTimer = 0;
            }
        }
    });
}
// --- PEASANT WANDER AI ---
function handlePeasantWander(entity, deltaTime) {
    if (entity.type !== "peasant" || entity.state !== "wander") return;
    if (entity.isWagon) {
        const wagonTotal = entity.wagon ? Object.values(entity.wagon).reduce((s, v) => s + v, 0) : 0;
        if (wagonTotal === 0) {
            revertWagonToPeasant(entity, true);
            return;
        }
        const keep = getFactionKeep(entity.faction);
        let hasKeepGoods = false;
        let hasBarracksGoods = false;
        for (let key in entity.wagon) {
            if (entity.wagon[key] > 0) {
                if (["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(key)) hasKeepGoods = true;
                else hasBarracksGoods = true;
            }
        }
        if (hasKeepGoods && keep) {
            const dist = Math.hypot(entity.x - keep.x, entity.z - keep.z);
            if (dist <= 6.0) {
                ["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].forEach(res => {
                    if (entity.wagon[res] > 0) {
                        if (isEconomyFaction(entity.faction)) {
                            const fRes = getFactionResources(entity.faction);
                            fRes[res] += entity.wagon[res];
                        }
                        spawnFloatingText("+" + entity.wagon[res] + " " + res.toUpperCase(), keep.x, keep.y + 4.0, keep.z, 0xffffff);
                        entity.wagon[res] = 0;
                    }
                });
                entity.targetPosition = null;
                entity.path = null;
                const remTotal = Object.values(entity.wagon).reduce((s, v) => s + v, 0);
                if (remTotal === 0) {
                    revertWagonToPeasant(entity, true);
                    return;
                }
            } else {
                if (!entity.targetPosition) {
                    const shiftDist = 5.5;
                    const dx = entity.x - keep.x;
                    const dz = entity.z - keep.z;
                    const distToKeepTrue = Math.max(0.1, dist);
                    const tx = keep.x + (dx / distToKeepTrue) * shiftDist;
                    const tz = keep.z + (dz / distToKeepTrue) * shiftDist;
                    entity.targetPosition = new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
                }
                return;
            }
        }
        if (hasBarracksGoods) {
            const barracks = findNearestBarracks(entity.x, entity.z, entity.faction);
            const dest = barracks || keep;
            if (dest) {
                const dist = Math.hypot(entity.x - dest.x, entity.z - dest.z);
                if (dist <= 6.0) {
                    for (let key in entity.wagon) {
                        if (entity.wagon[key] > 0) {
                            if (dest.inventory) dest.inventory[key] = (dest.inventory[key] || 0) + entity.wagon[key];
                            spawnFloatingText("+" + entity.wagon[key] + " " + key, dest.x, dest.y + 3.0, dest.z, 0xffffff);
                            entity.wagon[key] = 0;
                        }
                    }
                    entity.targetPosition = null;
                    entity.path = null;
                    revertWagonToPeasant(entity, true);
                    return;
                } else {
                    if (!entity.targetPosition) {
                        entity.targetPosition = new THREE.Vector3(dest.x, getTerrainHeight(dest.x, dest.z), dest.z);
                    }
                    return;
                }
            } else {
                revertWagonToPeasant(entity, true);
                return;
            }
        }
    }
    if ((entity.payloadAmount && entity.payloadAmount > 0) || entity.craftedItem || entity.disbandGoods) {
        const keep = getFactionKeep(entity.faction);
        if (entity.disbandGoods) {
            const barracks = findNearestBarracks(entity.x, entity.z, entity.faction);
            const dest = barracks || keep;
            if (dest) {
                const dist = Math.hypot(entity.x - dest.x, entity.z - dest.z);
                if (dist <= 6.0) {
                    if (dest.inventory) {
                        if (entity.disbandGoods.weapon) dest.inventory[entity.disbandGoods.weapon] = (dest.inventory[entity.disbandGoods.weapon] || 0) + 1;
                        if (entity.disbandGoods.armors) {
                            entity.disbandGoods.armors.forEach(a => {
                                dest.inventory[a] = (dest.inventory[a] || 0) + 1;
                            });
                        }
                        if (entity.disbandGoods.hasHorse) {
                            dest.inventory["horse"] = (dest.inventory["horse"] || 0) + 1;
                        }
                    }
                    spawnFloatingText("Disband gear returned", dest.x, dest.y + 3.0, dest.z, 0xffffff);
                    entity.disbandGoods = null;
                    entity.targetPosition = null;
                    entity.path = null;
                } else {
                    if (!entity.targetPosition) {
                        entity.targetPosition = new THREE.Vector3(dest.x, getTerrainHeight(dest.x, dest.z), dest.z);
                    }
                    return;
                }
            }
        }
        if (keep && ((entity.payloadAmount && entity.payloadAmount > 0) || entity.craftedItem)) {
            const dx = entity.x - keep.x;
            const dz = entity.z - keep.z;
            const distToKeepTrue = Math.hypot(dx, dz);
            if (distToKeepTrue <= 6.0) {
                const fRes = getFactionResources(entity.faction);
                const normPayloadKey = entity.payloadResource ? entity.payloadResource.toLowerCase().replace(/\s+/g, "_") : "";
                if (normPayloadKey && ["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(normPayloadKey)) {
                    if (isEconomyFaction(entity.faction)) fRes[normPayloadKey] = (fRes[normPayloadKey] || 0) + entity.payloadAmount;
                    spawnFloatingText("+" + entity.payloadAmount + " " + normPayloadKey.toUpperCase(), keep.x, keep.y + 4.0, keep.z, 0xffffff);
                } else if (entity.craftedItem && entity.payloadAmount > 0) {
                    if (isEconomyFaction(entity.faction)) {
                        const cKey = entity.craftedItem.toLowerCase().replace(/\s+/g, "_");
                        const isLux = ["premium_food", "brew", "furniture", "gem", "fine_wares"].includes(cKey);
                        const targetDrop = (isLux ? findNearestDropoff(entity.x, entity.z, entity.faction) : findNearestMilitaryDropoff(entity.x, entity.z, entity.faction)) || keep;
                        if (targetDrop.type === "barracks" && !isLux) {
                            targetDrop.inventory[entity.craftedItem] = (targetDrop.inventory[entity.craftedItem] || 0) + entity.payloadAmount;
                        } else if (targetDrop.type === "loadhouse") {
                            targetDrop.storage = targetDrop.storage || {};
                            const sKey = isLux ? cKey : entity.craftedItem;
                            targetDrop.storage[sKey] = (targetDrop.storage[sKey] || 0) + entity.payloadAmount;
                        } else if (targetDrop.type === "keep") {
                            if (fRes[cKey] !== undefined) fRes[cKey] += entity.payloadAmount;
                        }
                    }
                    spawnFloatingText("+" + entity.payloadAmount + " " + entity.craftedItem, keep.x, keep.y + 4.0, keep.z, 0xd4af37);
                } else if (entity.payloadAmount > 0) {
                    const rKey = (entity.payloadResource || "wood").toLowerCase().replace(/\s+/g, "_");
                    if (isEconomyFaction(entity.faction)) fRes[rKey] = (fRes[rKey] || 0) + entity.payloadAmount;
                    spawnFloatingText("+" + entity.payloadAmount + " " + rKey.toUpperCase(), keep.x, keep.y + 4.0, keep.z, 0xffffff);
                }
                entity.payloadAmount = 0;
                entity.payloadResource = null;
                entity.craftedItem = null;
                entity.targetPosition = null;
                entity.path = null;
            } else {
                if (!entity.targetPosition) {
                    const shiftDist = 5.5; // Offset so it doesn't path into the unpathable center of the keep
                    const tx = keep.x + (dx / distToKeepTrue) * shiftDist;
                    const tz = keep.z + (dz / distToKeepTrue) * shiftDist;
                    entity.targetPosition = new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
                    entity.wanderMoveTime = 120.0;
                }
                return;
            }
        }
    }
    if (!entity.homeBuilding || entity.homeBuilding.state === "dead") return;
    entity.wanderTimer -= deltaTime;
    const distToTarget = entity.targetPosition ? Math.hypot(entity.x - entity.targetPosition.x, entity.z - entity.targetPosition.z) : 0;
    // Stop moving if arrived, OR if they've been trying to move for 1.0 seconds to prevent jitter
    if (entity.targetPosition) {
        entity.wanderMoveTime = (entity.wanderMoveTime || 0) - deltaTime;
        if (distToTarget < 0.2 || entity.wanderMoveTime <= 0) {
            entity.targetPosition = null;
            entity.path = null;
        }
    }
    // Pick a new random point within 2 units of home every 1-10s
    if (!entity.targetPosition && entity.wanderTimer <= 0) {
        entity.wanderTimer = 1.0 + GameRNG.sim.next() * 9.0; // 1 to 10 seconds wait
        entity.wanderMoveTime = 1.0; // Walk for exactly 1 second
        let tx, tz;
        if (Math.hypot(entity.x - entity.homeBuilding.x, entity.z - entity.homeBuilding.z) > 5.0) {
            // Wander towards home
            const dx = entity.homeBuilding.x - entity.x;
            const dz = entity.homeBuilding.z - entity.z;
            const dist = Math.hypot(dx, dz);
            // Move up to 2 units towards home
            const moveDist = 1.0 + GameRNG.sim.next() * 1.0;
            tx = entity.x + (dx / dist) * moveDist;
            tz = entity.z + (dz / dist) * moveDist;
        } else {
            // Wander around home
            const wanderRadius = GameRNG.sim.next() * 2.0;
            const angle = GameRNG.sim.angle();
            tx = entity.homeBuilding.x + Math.cos(angle) * wanderRadius;
            tz = entity.homeBuilding.z + Math.sin(angle) * wanderRadius;
        }
        entity.targetPosition = new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
    }
}
function _getPlannedWallSortCat(e) {
    if (e.type === "gatehouse") return 4;
    if (e.type === "wall_ramp") return 3;
    if (e.type === "tower" || e.type === "tower_tile") return 2;
    if (e.type === "wall_column") return 1;
    return 0;
}

function _sortPlannedWallsInPlace(plannedWalls, keep) {
    if (plannedWalls.length <= 1) return;
    if (keep) {
        for (let i = 0; i < plannedWalls.length; i++) {
            const w = plannedWalls[i];
            if (w.type === "wall_column") {
                w._sortRDist = Math.round(Math.hypot(w.x - keep.x, w.z - keep.z));
                w._sortAng = Math.atan2(w.z - keep.z, w.x - keep.x);
            }
        }
    }
    plannedWalls.sort((a, b) => {
        const cA = _getPlannedWallSortCat(a);
        const cB = _getPlannedWallSortCat(b);
        if (cA !== cB) return cB - cA;
        const idxA = a.commandIndex || 0;
        const idxB = b.commandIndex || 0;
        if (idxA !== idxB) return idxA - idxB;
        if (a.type === "wall_ramp" && b.type === "wall_ramp") return (b.height || 0) - (a.height || 0);
        if (a.type === "wall_column" && b.type === "wall_column" && keep) {
            if (a._sortRDist !== b._sortRDist) return b._sortRDist - a._sortRDist;
            return a._sortAng - b._sortAng;
        }
        return 0;
    });
}

const _plannedWallsCache = { red: null, orange: null, blue: null, purple: null };
const _plannedWallsIndexMap = { red: null, orange: null, blue: null, purple: null };
const _plannedWallsCacheTick = { red: -1, orange: -1, blue: -1, purple: -1 };
function invalidatePlannedWallsCache(faction) {
    if (isValidFaction(faction)) {
        _plannedWallsCacheTick[faction] = -1;
    } else {
        for (let i = 0; i < ALL_FACTIONS.length; i++) {
            _plannedWallsCacheTick[ALL_FACTIONS[i]] = -1;
        }
    }
}
window.invalidatePlannedWallsCache = invalidatePlannedWallsCache;

function _getSortedPlannedWallsForFaction(faction) {
    const fKey = normalizeFaction(faction);
    if (_plannedWallsCacheTick[fKey] === simTick && _plannedWallsCache[fKey] !== null) {
        return { walls: _plannedWallsCache[fKey], indexMap: _plannedWallsIndexMap[fKey] };
    }
    const plannedSrc = (window.__gameStateCache && window.__gameStateCache.plannedBuildings && window.__gameStateCache._tick === simTick)
        ? window.__gameStateCache.plannedBuildings
        : entities;
    const plannedWalls = [];
    for (let i = 0; i < plannedSrc.length; i++) {
        const e = plannedSrc[i];
        if (e.faction === fKey && e.isPlanned && e.state !== "dead" && !e.isUnreachable && (e.type === "wall_column" || e.type === "gatehouse" || e.type === "wall_ramp" || e.type === "tower")) {
            plannedWalls.push(e);
        }
    }
    const keep = getFactionKeep(fKey);
    _sortPlannedWallsInPlace(plannedWalls, keep);
    const wallIndexMap = new Map();
    for (let i = 0; i < plannedWalls.length; i++) {
        wallIndexMap.set(plannedWalls[i], i);
    }
    _plannedWallsCache[fKey] = plannedWalls;
    _plannedWallsIndexMap[fKey] = wallIndexMap;
    _plannedWallsCacheTick[fKey] = simTick;
    return { walls: plannedWalls, indexMap: wallIndexMap };
}

function buildCarriedMap(faction, skipUnit = null) {
    const carriedMap = new Map();
    const cached = _getSortedPlannedWallsForFaction(faction);
    const plannedWalls = cached.walls;
    const wallIndexMap = cached.indexMap;
    const unitSrc = (window.__activeUnits && window.__gameStateCache && window.__gameStateCache._tick === simTick)
        ? window.__activeUnits
        : entities;
    for (let ui = 0; ui < unitSrc.length; ui++) {
        const p = unitSrc[ui];
        if (p.type === "peasant" && p.faction === faction && p !== skipUnit && p.state !== "dead" && !p.isDead && (p.state === "constructing_fetching" || p.state === "constructing_delivering") && p.workerBuilding && p.workerBuilding.state !== "dead" && p.workerBuilding.isPlanned) {
            let cap = (p.payloadAmount || 0) + (p.intendedFetchAmount || 0);
            const wb = p.workerBuilding;
            if (wb.type === "wall_column" || wb.type === "gatehouse" || wb.type === "wall_ramp" || wb.type === "tower") {
                const startIndex = wallIndexMap.get(wb);
                if (startIndex !== undefined) {
                    const pType = p.payloadResource || wb.material || "stone";
                    for (let i = startIndex; i < plannedWalls.length && cap > 0; i++) {
                        const w = plannedWalls[i];
                        const wType = w.material || "stone";
                        if (wType !== pType) continue;
                        const wCost = w.resourcesNeededTotal - w.resourcesDelivered - (carriedMap.get(w) || 0);
                        if (wCost > 0) {
                            const take = Math.min(cap, wCost);
                            carriedMap.set(w, (carriedMap.get(w) || 0) + take);
                            cap -= take;
                        }
                    }
                }
            } else {
                carriedMap.set(wb, (carriedMap.get(wb) || 0) + cap);
            }
        }
    }
    return carriedMap;
}
function findNextChainedWall(unit, isFetching = false, fallbackRef = null) {
    const cached = _getSortedPlannedWallsForFaction(unit.faction);
    const allSorted = cached.walls;
    const plannedWalls = [];
    for (let i = 0; i < allSorted.length; i++) {
        const e = allSorted[i];
        if (!e.isPlanned || e.isUnreachable || e.state === "dead") continue;
        const eType = e.material || "stone";
        if (unit.payloadResource && eType !== unit.payloadResource) continue;
        plannedWalls.push(e);
    }
    if (plannedWalls.length > 0) {
        const keep = getFactionKeep(unit.faction);
        let currentlyCarriedMap = buildCarriedMap(unit.faction, unit);
        let bestWall = null;
        let bestScore = -Infinity;
        const refX = unit.workerBuilding ? unit.workerBuilding.x : (fallbackRef ? fallbackRef.x : unit.x);
        const refZ = unit.workerBuilding ? unit.workerBuilding.z : (fallbackRef ? fallbackRef.z : unit.z);
        for (let i = 0; i < plannedWalls.length; i++) {
            const w = plannedWalls[i];
            const needed = w.resourcesNeededTotal - w.resourcesDelivered;
            if (needed <= 0) continue;
            const distToRef = Math.hypot(w.x - refX, w.z - refZ);
            const distToKeep = keep ? Math.hypot(w.x - keep.x, w.z - keep.z) : 0;
            let score = distToKeep - distToRef;
            
            // Prioritize gatehouses, ramps, and towers slightly by adding to their score
            if (w.type === "gatehouse") score += 1000;
            else if (w.type === "wall_ramp") score += 500;
            else if (w.type === "tower" || w.type === "tower_tile") score += 250;
            
            // We ignore isClaimed entirely to prevent wandering. The workers will naturally clump up, 
            // which perfectly synergizes with the new resource pooling/stealing mechanic.
            if (score > bestScore) {
                bestScore = score;
                bestWall = w;
            }
        }
        if (bestWall) {
            if (!isFetching) {
                let cost = bestWall.resourcesNeededTotal - bestWall.resourcesDelivered;
                if (unit.payloadAmount <= cost) { // Steal if building this wall would leave them with 0 stone
                    let needed = 20 - unit.payloadAmount; // Fill up their payload to max (20)
                    const unitSrc = (window.__activeUnits && window.__gameStateCache && window.__gameStateCache._tick === simTick)
                        ? window.__activeUnits
                        : entities;
                    const donors = [];
                    for (let di = 0; di < unitSrc.length; di++) {
                        const e = unitSrc[di];
                        if (
                            e !== unit &&
                            e.faction === unit.faction &&
                            e.state === "constructing_delivering" &&
                            e.payloadResource === unit.payloadResource &&
                            e.payloadAmount > 0 &&
                            e.workerBuilding &&
                            (e.workerBuilding.type === "wall_column" || e.workerBuilding.type === "gatehouse" || e.workerBuilding.type === "wall_ramp" || e.workerBuilding.type === "tower")
                        ) {
                            donors.push(e);
                        }
                    }
                    donors.sort((a, b) => b.payloadAmount - a.payloadAmount);
                    for (let donor of donors) {
                        let take = Math.min(donor.payloadAmount, needed);
                        donor.payloadAmount -= take;
                        unit.payloadAmount += take;
                        needed -= take;
                        if (donor.payloadAmount === 0) {
                            donor.state = "constructing_fetching";
                            if (donor.workerBuilding) {
                                let dRemaining = (donor.workerBuilding.resourcesNeededTotal || 0) - donor.workerBuilding.resourcesDelivered;
                                donor.intendedFetchAmount = Math.min(20, dRemaining > 0 ? dRemaining : 20);
                                donor.payloadResource = donor.workerBuilding.material || ((donor.workerBuilding.type === "wall_column" || donor.workerBuilding.type === "gatehouse" || donor.workerBuilding.type === "wall_ramp" || donor.workerBuilding.type === "tower") ? "stone" : "wood");
                            } else {
                                donor.intendedFetchAmount = 20;
                            }
                            if (keep) donor.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                            donor.path = null;
                        }
                        if (needed <= 0) break;
                    }
                }
                if (unit.payloadAmount <= 0) {
                    return false;
                }
            }
            unit.workerBuilding = bestWall;
            if (isFetching) {
                unit.state = "constructing_fetching";
                unit.intendedFetchAmount = 20;
                unit.payloadResource = bestWall.material || ((bestWall.type === "wall_column" || bestWall.type === "gatehouse" || bestWall.type === "wall_ramp" || bestWall.type === "tower") ? "stone" : "wood");
                if (keep) {
                    unit.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                } else {
                    unit.state = "wander";
                }
            } else {
                unit.state = "constructing_delivering";
                unit.targetPosition = new THREE.Vector3(bestWall.x, getTerrainHeight(bestWall.x, bestWall.z), bestWall.z);
            }
            unit.path = null;
            return true;
        }
    }
    return false;
}
function consumeBlueprintResources(b) {
    if (!b.isPlanned) return;
    let rType = b.material || ((b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp") ? "stone" : "wood");
    b.escrow = 0;
    entities.forEach(p => {
        if (p.workerBuilding === b) {
            p.workerBuilding = null;
            if (p.state === "constructing_fetching" || p.state === "constructing_delivering" || p.state === "constructing") {
                if (p.payloadAmount > 0 && (b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp" || b.type === "tower" || b.type === "tower_tile") && findNextChainedWall(p, false, b)) {
                    return; // Successfully chained because they still have payload
                }
                if (p.payloadAmount > 0) {
                    p.state = "returning_payload";
                    p.payloadResource = rType;
                    const keep = getFactionKeep(p.faction);
                    if (keep) p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                } else {
                    p.intendedFetchAmount = 0;
                    p.state = "wander";
                }
                p.path = null;
            }
        }
    });
}
function refundBlueprintResources(b) {
    if (!b.isPlanned) return;
    const fRes = getFactionResources(b.faction);
    let rType = b.material || ((b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp") ? "stone" : "wood");
    b.escrow = 0;
    if (b.resourcesDelivered > 0) {
        if (isEconomyFaction(b.faction)) fRes[rType] += b.resourcesDelivered;
        b.resourcesDelivered = 0;
    }
    const config = BUILDING_TYPES[b.type];
    if (config && isEconomyFaction(b.faction)) {
        const goldRefund = b.paidGoldCost !== undefined ? b.paidGoldCost : (config.goldCost || 0);
        const ironRefund = b.paidIronCost !== undefined ? b.paidIronCost : (config.ironCost || 0);
        if (goldRefund) {
            fRes.gold += goldRefund;
            if (window.MatchStats) window.MatchStats.recordGoldRefunded(b.faction, "construction", goldRefund);
        }
        if (ironRefund) fRes.iron += ironRefund;
    }
    entities.forEach(p => {
        if (p.workerBuilding === b) {
            p.workerBuilding = null;
            if (p.state === "constructing_fetching" || p.state === "constructing_delivering" || p.state === "constructing") {
                if (p.payloadAmount > 0) {
                    p.state = "returning_payload";
                    p.payloadResource = rType;
                    const keep = getFactionKeep(p.faction);
                    if (keep) p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                } else {
                    p.intendedFetchAmount = 0;
                    p.state = "wander";
                }
                p.path = null;
            }
        }
    });
}
function completeBuilding(b) {
    if (b.replacesEntityId) {
        const oldE = getEntityById(b.replacesEntityId);
        if (oldE) {
            let rType = oldE.material || ((oldE.type === "wall_column" || oldE.type === "gatehouse" || oldE.type === "wall_ramp") ? "stone" : "wood");
            let refund = oldE.resourcesNeededTotal ? Math.floor(oldE.resourcesNeededTotal / 2) : 0;
            if (isEconomyFaction(oldE.faction)) getFactionResources(oldE.faction)[rType] += refund;
            triggerDeath(oldE, null);
        }
    }
    if (b.replacesEntityIds) {
        b.replacesEntityIds.forEach(id => {
            const oldE = getEntityById(id);
            if (oldE) {
                let rType = oldE.material || ((oldE.type === "wall_column" || oldE.type === "gatehouse" || oldE.type === "wall_ramp") ? "stone" : "wood");
                let refund = oldE.resourcesNeededTotal ? Math.floor(oldE.resourcesNeededTotal / 2) : 0;
                if (isEconomyFaction(oldE.faction)) getFactionResources(oldE.faction)[rType] += refund;
                triggerDeath(oldE, null);
            }
        });
    }
    b.health = b.maxHealth;
    b.constructionProgress = 1.0;
    needsPathGridUpdate = true;
    needsRegionGridUpdate = true;
    consumeBlueprintResources(b);
    b.isPlanned = false;
    if (window.MatchStats) window.MatchStats.recordBuildingCompleted(b);
    window.minimapBgDirty = true;
    invalidatePlannedWallsCache(b.faction);
    if (b.type === "tower" && b.childTiles) {
        b.childTiles.forEach(tileId => {
            let tile = getEntityById(tileId);
            if (tile) {
                tile.isPlanned = false;
                tile._staticQueued = false;
                enqueuePendingStaticEntity(tile);
            }
        });
    }
    if (b.type === "wall_column" || b.type === "gatehouse" || b.type === "tower") {
        if (b.mesh) {
            if (b.selectionRing) b.mesh.remove(b.selectionRing);
            scene.remove(b.mesh);
            disposeHierarchy(b.mesh);
        }
        b.mesh = buildEntityMesh(b);
        if (b.selectionRing) b.mesh.add(b.selectionRing);
        b.mesh.position.set(b.x, b.y, b.z);
        scene.add(b.mesh);
        updateWallNeighborsAround([{x: b.x, z: b.z}]);
    } else {
        b.mesh.traverse(child => {
            if (child.material) {
                child.material.transparent = false;
                child.material.opacity = 1.0;
                child.material.needsUpdate = true;
            }
        });
        b.mesh.scale.y = 1.0;
        b._staticQueued = false;
        enqueuePendingStaticEntity(b);
    }
    buildingGridDirty = true;
    showStatusLog(b.faction.toUpperCase() + " " + b.type + " constructed!");
        updateUI();
}
const _MASS_CARRYING_STATES = new Set(["returning_payload", "gather_returning", "constructing_fetching", "worker_fetching", "woodcutter_delivering", "miner_delivering", "farmer_walking_to_keep", "loadhouse_peasant_delivering", "loadhouse_peasant_fetching"]);
const _MASS_WORK_STATES = new Set(["constructing_delivering", "repairing", "woodcutter_walking_to_tree", "miner_returning", "farmer_walking_to_farm", "worker_returning_to_shop", "worker_returning_to_shop_with_materials"]);
const _REPAIR_STONE_TYPES = new Set(["wall_column", "gatehouse", "wall_ramp", "tower", "barracks", "keep"]);
const _REPAIR_WALL_REACH_TYPES = new Set(["wall_column", "wall_ramp", "gatehouse", "tower", "tower_tile"]);
const _CONSTRUCT_FETCH_RADIUS_STATES = new Set(["constructing_fetching", "returning_payload", "wagon_delivering", "loadhouse_peasant_delivering", "loadhouse_peasant_fetching", "worker_fetching", "worker_delivering_item", "woodcutter_delivering", "miner_delivering", "farmer_walking_to_keep"]);
const _CONSTRUCT_DELIVER_RADIUS_STATES = new Set(["constructing_delivering", "repairing", "training", "siege_training", "worker_returning_to_shop", "worker_returning_to_shop_with_materials", "woodcutter_walking_to_hut", "miner_returning", "farmer_walking_to_farm", "loadhouse_worker", "loadhouse_fetching_horse", "going_home", "miner", "farmer", "shop_worker", "market_worker"]);

const _pushResultScratch = { dx: 0, dz: 0, rejX: 0, rejZ: 0 };
function isUnitOnAnySiegeTower(u, activeSiegeTowers) {
    if (!activeSiegeTowers || activeSiegeTowers.length === 0) return false;
    for (let t = 0; t < activeSiegeTowers.length; t++) {
        const st = activeSiegeTowers[t];
        if (st.state !== "dead" && !st.isPlanned && Math.abs(u.x - st.x) <= 2.0 && Math.abs(u.z - st.z) <= 2.0 && Math.abs(u.y - (st.y + (st.height || 6.0))) <= 1.2) {
            return true;
        }
    }
    return false;
}
function resolveUnitPush(u, px, pz, dt, activeSiegeTowers, out) {
    const bSpeed = u.baseSpeed !== undefined ? u.baseSpeed : 1.0;
    const limit = bSpeed * dt * 1.05;
    const pMag = Math.hypot(px, pz);
    if (pMag < 0.0001) {
        out.dx = px; out.dz = pz; out.rejX = 0; out.rejZ = 0;
        return;
    }
    const pathX = u.x - u._frameStartX;
    const pathZ = u.z - u._frameStartZ;
    const pathMag = Math.hypot(pathX, pathZ);
    let rX = 0, rZ = 0;
    if (pathMag > 0.0001) {
        const dirX = pathX / pathMag;
        const dirZ = pathZ / pathMag;
        const pushParallel = px * dirX + pz * dirZ;
        if (pushParallel > 0) {
            const budget = Math.max(0, limit - pathMag);
            if (pushParallel > budget) {
                const excess = pushParallel - budget;
                const eX = dirX * excess;
                const eZ = dirZ * excess;
                rX += eX; rZ += eZ;
                px -= eX; pz -= eZ;
            }
        }
    }
    let idleMult = 5.0;
    const isOnSiegeTower = u.y >= 4.5 && isUnitOnAnySiegeTower(u, activeSiegeTowers);
    if (isOnSiegeTower) {
        idleMult = 0.8;
    } else if (!isEconomyFaction(u.faction) || u.state === "attacking" || u.state === "fightmove") {
        idleMult = 0.5;
    } else if (u.type && (u.type.startsWith("siege") || u.type === "king" || (u.type === "soldier" && u.weapon === "RoyalKnight"))) {
        idleMult = 0.1;
    } else if (isEconomyFaction(u.faction) && u.type === "peasant" && (u.state === "idle" || u.state === "wander" || u.state === "going_home")) {
        idleMult = 15.0;
    }
    const isAimless = (isEconomyFaction(u.faction) && u.type === "peasant" && (u.state === "idle" || u.state === "wander" || u.state === "going_home"));
    const maxLat = limit * ((pathMag > 0.0001 && !isAimless) ? 2.5 : idleMult);
    const curMag = Math.hypot(px, pz);
    if (curMag > maxLat) {
        const scale = maxLat / curMag;
        rX += px * (1 - scale);
        rZ += pz * (1 - scale);
        px *= scale;
        pz *= scale;
    }
    out.dx = px; out.dz = pz; out.rejX = rX; out.rejZ = rZ;
}

function getUnitMass(u) {
    let mass = 1.0;
    const isBotFaction = !isEconomyFaction(u.faction);

    if (u.type === "peasant") {
        if (isBotFaction) {
            mass = (u.maxHealth || 50) + ((u.baseSpeed || 2.5) * 100);
        } else {
            const state = u.state;
            if (state === "idle" || state === "wander" || state === "going_home") {
                mass = 0.001;
            } else if (_MASS_CARRYING_STATES.has(state)) {
                mass = 5;
            } else if (_MASS_WORK_STATES.has(state)) {
                mass = 200;
            } else if (state === "training" || state === "siege_training") {
                mass = 400; // Weighed heavily (like soldiers) so normal peasants yield to them
            } else {
                mass = 20;
            }
        }
    } else if (u.type === "soldier" || u.type === "mercenary") {
        mass = (u.maxHealth || 100) + ((u.baseSpeed || 2.5) * 100);
        if (!isBotFaction && (u.state === "idle" || u.state === "wander")) {
            mass = 5;
        }
    } else if (u.type && u.type.startsWith("siege")) {
        mass = 2000;
    } else if (u.type === "king") {
        if (!isBotFaction && (u.state === "idle" || u.state === "wander")) {
            mass = 1;
        } else {
            mass = 5000;
        }
    } else {
        // Fallback for any other type
        mass = (u.maxHealth || 100) + ((u.baseSpeed || 2.5) * 100);
    }
    return mass;
}
const __sharedLocalBuildings = new Set();
const __BASE_OFFSETS_4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const __BASE_OFFSETS_8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7], [-0.7, 0.7], [0.7, -0.7]];

function _isValidElevatorTarget(targetX, targetY, targetZ, unitY) {
    if (targetY === undefined || typeof pathGrid === "undefined" || typeof rampGrid === "undefined") return false;
    const tGX = Math.round(targetX) + MAP_HALF_W;
    const tGZ = Math.round(targetZ) + MAP_HALF_H;
    if (tGX < 0 || tGX >= MAP_WIDTH || tGZ < 0 || tGZ >= MAP_HEIGHT) return false;
    const tIdx = tGZ * MAP_WIDTH + tGX;
    const tSurfs = pathGrid[tIdx];
    if (!tSurfs || tSurfs.length === 0) return false;
    if (rampGrid[tIdx] !== 3 && !tSurfs.isOpenGate) return false;
    let hasTargetSurf = false;
    let hasCurrentSurf = false;
    for (let i = 0; i < tSurfs.length; i++) {
        if (Math.abs(tSurfs[i] - targetY) <= 0.85) hasTargetSurf = true;
        if (Math.abs(tSurfs[i] - unitY) <= 1.65) hasCurrentSurf = true;
    }
    return hasTargetSurf && hasCurrentSurf;
}

function _isUnitPathStillValid(unit) {
    const path = unit.path;
    if (!path || path.length === 0) return false;
    const isAssassin = unit.weapon === "Assassin";
    const ux = Math.round(unit.x) + MAP_HALF_W;
    const uz = Math.round(unit.z) + MAP_HALF_H;
    if (ux >= 0 && ux < MAP_WIDTH && uz >= 0 && uz < MAP_HEIGHT) {
        const uSurfs = pathGrid[uz * MAP_WIDTH + ux];
        if (uSurfs && (uSurfs.length === 0 || (!isAssassin && uSurfs.isBuilding && !uSurfs.isWall))) {
            return false;
        }
    }
    for (let k = 0; k < path.length; k++) {
        const p1 = (k === 0) ? unit : path[k - 1];
        const p2 = path[k];
        const gx = Math.round(p2.x) + MAP_HALF_W;
        const gz = Math.round(p2.z) + MAP_HALF_H;
        if (gx < 0 || gx >= MAP_WIDTH || gz < 0 || gz >= MAP_HEIGHT) return false;
        const idx = gz * MAP_WIDTH + gx;
        const surfs = pathGrid[idx];
        if (surfs) {
            if (surfs.length === 0) {
                if (!(isAssassin && surfs.isTree)) return false;
            } else if (!isAssassin && surfs.isBuilding && !surfs.isWall) {
                return false;
            } else if (!isAssassin) {
                let hasNearSurf = false;
                for (let s = 0; s < surfs.length; s++) {
                    if (Math.abs(surfs[s] - p2.y) <= 1.6) { hasNearSurf = true; break; }
                }
                if (!hasNearSurf) return false;
            }
        }
        const segDist = Math.hypot(p2.x - p1.x, p2.z - p1.z);
        const segDy = Math.abs((p2.y !== undefined ? p2.y : unit.y) - (p1.y !== undefined ? p1.y : unit.y));
        if (segDist < 0.5 && segDy >= 0.5) {
            if (!_isValidElevatorTarget(p2.x, p2.y, p2.z, p1.y !== undefined ? p1.y : unit.y)) return false;
        } else if (segDist > 1.5 && segDy <= 0.8) {
            if (!hasLineOfSight(p1, p2, unit)) return false;
        }
    }
    return true;
}

function handleMovementAndCollisions(deltaTime, activeUnits, buildings) {
    clearUnitGrid();
    const activeSiegeTowers = [];
    activeUnits.forEach(unit => {
        if (unit.isSimHidden || unit.state === "dead") return;
        const cellIdx = getSpatialCell(unit.x, unit.z);
        unitGrid[cellIdx].push(unit);
        const _uFBit = getFactionBit(unit.faction);
        if (_uFBit) unitCellFactionMask[cellIdx] |= _uFBit;
        if (unit.type === "siege_tower" && !unit.isPlanned) {
            unit._towerFrameStartX = unit.x;
            unit._towerFrameStartZ = unit.z;
            unit._towerFrameStartY = unit.y;
            unit._towerFrameStartRot = unit.rotationY !== undefined ? unit.rotationY : (unit.mesh ? unit.mesh.rotation.y : (unit.rotation || 0));
            activeSiegeTowers.push(unit);
        }
    });
    window.__unitGridPopulated = true;
    window.__activeSiegeTowers = activeSiegeTowers;
    // 1. Steering
    activeUnits.forEach(unit => {
        if (unit.isSimHidden || unit.state === "dead") return;
        if (unit.isMounting) {
            unit.mountTimer -= deltaTime;
            
            if (!unit.mountBarGroup) {
                unit.mountBarGroup = new THREE.Group();
                unit.mountBarGroup.name = "mountBarGroup";
                const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.2), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }));
                const fg = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.2), new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide }));
                fg.position.z = 0.01;
                fg.name = "mountProgress";
                unit.mountBarGroup.add(bg);
                unit.mountBarGroup.add(fg);
                unit.mountBarGroup.position.set(0, 2.5, 0);
                unit.mesh.add(unit.mountBarGroup);
            }
            if (unit.mountBarGroup) {
                unit.mountBarGroup.quaternion.copy(camera.quaternion);
                const progress = Math.max(0, 1.0 - (unit.mountTimer / 10.0));
                const fg = unit.mountBarGroup.getObjectByName("mountProgress");
                if (fg) {
                    fg.scale.x = progress;
                    fg.position.x = -0.75 + (0.75 * progress);
                }
            }

            if (unit.mountTimer <= 0) {
                unit.isMounting = false;
                unit.hasHorse = true;
                if (unit.weapon === "RoyalKnight") {
                    unit.speed = 2.0 + 1.625;
                    unit.baseSpeed = unit.speed;
                } else if (unit.type === "king") {
                    unit.speed = 2.0 + 1.625;
                    unit.baseSpeed = unit.speed;
                }
                updateUnitToSoldierMesh(unit);
                window.uiNeedsUpdate = true;
            }
            return; // Skip steering/movement while mounting
        } else if (unit.mountBarGroup) {
            unit.mesh.remove(unit.mountBarGroup);
            unit.mountBarGroup = null;
        }
        
        if (unit.pathCooldown && unit.pathCooldown > 0) unit.pathCooldown--;
        if (unit.state === "constructing_fetching" || unit.state === "constructing_delivering") {
            if (!unit.workerBuilding || unit.workerBuilding.state === "dead" || !unit.workerBuilding.isPlanned) {
                let reassigned = false;
                if ((unit.workerBuilding && (unit.workerBuilding.type === "wall_column" || unit.workerBuilding.type === "gatehouse" || unit.workerBuilding.type === "wall_ramp" || unit.workerBuilding.type === "tower" || unit.workerBuilding.type === "tower_tile")) || unit._v2WallWorker) {
                    reassigned = findNextChainedWall(unit, !(unit.payloadAmount > 0));
                }
                if (!reassigned) {
                    if (unit.payloadAmount > 0 || (unit.state === "constructing_fetching" && unit.payloadAmount > 0)) {
                        unit.state = "returning_payload";
                        const keep = getFactionKeep(unit.faction);
                        if (keep) unit.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                    } else {
                        if (unit.homeBuilding && unit.homeBuilding.state !== "dead") {
                            unit.state = "going_home";
                            unit.targetPosition = new THREE.Vector3(unit.homeBuilding.x, getTerrainHeight(unit.homeBuilding.x, unit.homeBuilding.z), unit.homeBuilding.z);
                        } else {
                            unit.state = "wander";
                        }
                        unit.payloadAmount = 0;
                    }
                    unit.intendedFetchAmount = 0;
                    unit.workerBuilding = null;
                    unit.path = null;
                }
            } else if (unit.targetPosition) {
                const distToTarget = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
                if (unit.state === "constructing_fetching" && distToTarget <= 6.0) {
                    if (typeof window.__onPeasantKeepConstructionPickup === "function") {
                        window.__onPeasantKeepConstructionPickup(unit);
                    }
                    if (!unit.workerBuilding || !unit.workerBuilding.isPlanned || unit.workerBuilding.state === "dead") {
                        unit.state = (unit.wanderTimer && unit.wanderTimer > 0) ? "idle" : "wander";
                        unit.workerBuilding = null;
                        unit._v2Ticket = null;
                        unit._v2Unbound = false;
                        unit._v2WallWorker = false;
                        unit._v2ManualTarget = null;
                        unit.targetPosition = null;
                        unit.intendedFetchAmount = 0;
                        unit.path = null;
                        return;
                    }
                    const fRes = getFactionResources(unit.faction);
                    let rType = unit.payloadResource || "wood";
                    if (fRes[rType] >= unit.intendedFetchAmount) {
                        fRes[rType] -= unit.intendedFetchAmount;
                        unit.payloadAmount = (unit.payloadAmount || 0) + unit.intendedFetchAmount;
                    } else {
                        unit.payloadAmount = (unit.payloadAmount || 0) + fRes[rType];
                        fRes[rType] = 0;
                    }
                    unit.intendedFetchAmount = 0;
                    if (unit.payloadAmount > 0) {
                        unit.state = "constructing_delivering";
                        unit.targetPosition = new THREE.Vector3(unit.workerBuilding.x, getTerrainHeight(unit.workerBuilding.x, unit.workerBuilding.z), unit.workerBuilding.z);
                    } else {
                        unit.state = "wander";
                        unit.workerBuilding = null;
                        unit.targetPosition = null;
                    }
                    unit.path = null;
                } else if (unit.state === "constructing_delivering") {
                    const b = unit.workerBuilding;
                    let reach = b ? (b.radius || Math.max(b.dimX || 1, b.dimZ || 1) / 2) + 2.0 : 2.5;
                    if (b && (b.type === "wall_column" || b.type === "wall_ramp" || b.type === "gatehouse" || b.type === "tower" || b.type === "tower_tile")) reach += 3.0; // Extra build range
                    const __trueDist = b ? Math.hypot(unit.x - b.x, unit.z - b.z) : distToTarget;
                    const __readyToDump = (__trueDist <= reach) && (
                        typeof window.__shouldHoldForUmbrellaGlide !== "function" ||
                        !window.__shouldHoldForUmbrellaGlide(unit, b, __trueDist, reach)
                    );
                    if (__readyToDump) {
                        if (b && typeof window.__deliverFortificationTicket === "function" && (b.type === "wall_column" || b.type === "wall_ramp" || b.type === "gatehouse" || b.type === "tower")) {
                            window.__deliverFortificationTicket(unit, b);
                            return;
                        }
                        let amountToDeliver = Math.min(unit.payloadAmount, (b.resourcesNeededTotal || 0) - b.resourcesDelivered);
                        b.resourcesDelivered += amountToDeliver;
                        unit.payloadAmount -= amountToDeliver;
                        if (b.resourcesNeededTotal === 0) {
                            b.constructionProgress += (deltaTime / 10.0);
                        } else {
                            b.constructionProgress = (b.resourcesDelivered / b.resourcesNeededTotal);
                        }
                        b.health = Math.max(1, b.maxHealth * b.constructionProgress);
                    if (b.mesh && b.type !== "wall_column" && b.type !== "gatehouse") {
                        b.mesh.scale.y = Math.max(0.1, Math.min(1.0, b.constructionProgress));
                    }
                    if ((b.resourcesNeededTotal > 0 && b.resourcesDelivered >= b.resourcesNeededTotal) || b.constructionProgress >= 1.0) {
                        completeBuilding(b);
                    } else if (b.resourcesDelivered < b.resourcesNeededTotal) {
                        if (typeof window.__onPeasantPartialDeliveryExhausted === "function") {
                            window.__onPeasantPartialDeliveryExhausted(unit, b);
                            return;
                        }
                        unit.state = "constructing_fetching";
                        const remainingNeeded = (b.resourcesNeededTotal || 0) - b.resourcesDelivered;
                        unit.intendedFetchAmount = Math.min(20, remainingNeeded);
                        unit.payloadResource = b.material || ((b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp" || b.type === "tower") ? "stone" : "wood");
                        const keep = getFactionKeep(unit.faction);
                        if (keep) {
                            unit.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                        }
                        unit.path = null;
                        return;
                    }
                    } else {
                        if (unit.path && unit.path.length > 0 && unit._pathGridVer !== window.__pathGridVersion) {
                            if (_isUnitPathStillValid(unit)) {
                                unit._pathGridVer = window.__pathGridVersion;
                            } else {
                                unit.path = null;
                            }
                        }
                        if (!unit.path || unit.path.length === 0) {
                            if (!unit.pathCooldown || unit.pathCooldown <= 0) {
                                const path = findPath(unit, unit.targetPosition, reach - 0.8);
                                if (path) {
                                    unit.path = path;
                                    unit._pathGridVer = window.__pathGridVersion;
                                    unit.pathCooldown = 15;
                                    unit.repathTimer = 0;
                                    unit.pathFailures = 0;
                                } else {
                                    unit.pathCooldown = unit.pathBudgetExhausted ? 1 : 30 + Math.floor(GameRNG.sim.next() * 30);
                                    unit.pathFailures = (unit.pathFailures || 0) + 1;
                                    if (unit.pathFailures > 10) {
                                        unit.state = "wander";
                                        unit.workerBuilding = null;
                                        unit.targetPosition = null;
                                        unit.pathFailures = 0;
                                        return;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        if (unit.state === "returning_payload") {
            if (unit.targetPosition) {
                const distToTarget = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
                if (distToTarget <= 6.0) {
                    const fRes = getFactionResources(unit.faction);
                    if (unit.craftedItem && unit.payloadAmount > 0) {
                        const fallbackKeep = getFactionKeep(unit.faction);
                        const cKey = unit.craftedItem.toLowerCase().replace(/\s+/g, "_");
                        const isLux = ["premium_food", "brew", "furniture", "gem", "fine_wares"].includes(cKey);
                        const targetDrop = unit.targetBuilding || (isEconomyFaction(unit.faction) ? ((isLux ? findNearestDropoff(unit.x, unit.z, unit.faction) : findNearestMilitaryDropoff(unit.x, unit.z, unit.faction)) || fallbackKeep) : null);
                        if (targetDrop) {
                            if (targetDrop.type === "barracks" && targetDrop.inventory && !isLux) {
                                targetDrop.inventory[unit.craftedItem] = (targetDrop.inventory[unit.craftedItem] || 0) + unit.payloadAmount;
                            } else if (targetDrop.type === "loadhouse" && targetDrop.storage) {
                                const sKey = isLux ? cKey : unit.craftedItem;
                                targetDrop.storage[sKey] = (targetDrop.storage[sKey] || 0) + unit.payloadAmount;
                            } else {
                                if (isEconomyFaction(unit.faction) && fRes[cKey] !== undefined) fRes[cKey] += unit.payloadAmount;
                            }
                        }
                        spawnFloatingText("+" + unit.payloadAmount + " " + unit.craftedItem, unit.x, unit.y + 3.0, unit.z, 0xd4af37);
                        unit.craftedItem = null;
                        unit.payloadAmount = 0;
                        unit.payloadResource = null;
                    } else if (unit.payloadAmount > 0) {
                        let rType = (unit.payloadResource || "wood").toLowerCase().replace(/\s+/g, "_");
                        if (isEconomyFaction(unit.faction)) {
                            fRes[rType] = (fRes[rType] || 0) + unit.payloadAmount;
                            spawnFloatingText("+" + unit.payloadAmount + " " + rType.toUpperCase(), unit.x, unit.y + 4.0, unit.z, 0xffffff);
                        }
                        unit.payloadAmount = 0;
                        unit.payloadResource = null;
                    }

                    if (unit.disbandGoods && unit.targetBuilding) {
                        const b = unit.targetBuilding;
                        if (b.state !== "dead" && b.inventory) {
                            if (unit.disbandGoods.weapon) b.inventory[unit.disbandGoods.weapon] = (b.inventory[unit.disbandGoods.weapon] || 0) + 1;
                            if (unit.disbandGoods.armors) {
                                unit.disbandGoods.armors.forEach(a => {
                                    b.inventory[a] = (b.inventory[a] || 0) + 1;
                                });
                            }
                            if (unit.disbandGoods.hasHorse) {
                                b.inventory["horse"] = (b.inventory["horse"] || 0) + 1;
                            }
                        }
                        unit.disbandGoods = null;
                        unit.targetBuilding = null;
                    }

                    if (unit.homeBuilding && unit.homeBuilding.state !== "dead") {
                        unit.state = "going_home";
                        unit.targetPosition = new THREE.Vector3(unit.homeBuilding.x, getTerrainHeight(unit.homeBuilding.x, unit.homeBuilding.z), unit.homeBuilding.z);
                    } else {
                        unit.state = "wander";
                        unit.targetPosition = null;
                    }
                    unit.path = null;
                }
            } else {
                unit.state = "wander";
            }
        }
        if (unit.state === "going_home") {
            if (unit.targetPosition && unit.homeBuilding && unit.homeBuilding.state !== "dead") {
                const distToTarget = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
                const hb = unit.homeBuilding;
                if (distToTarget <= (hb.radius || (Math.max(hb.dimX || 1, hb.dimZ || 1) / 2)) + 1.5) {
                    unit.state = "wander";
                    unit.targetPosition = null;
                    unit.path = null;
                    window.uiNeedsUpdate = true;
                }
            } else {
                unit.state = "wander";
                unit.targetPosition = null;
                unit.path = null;
                window.uiNeedsUpdate = true;
            }
        }
        if (unit.state === "training" && unit.targetPosition) {
            const b = unit.targetBarracks;
            const reach = b ? (b.radius || Math.max(b.dimX || 1, b.dimZ || 1) / 2) + 3.0 : 3.5;
            const distToTarget = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
            if (distToTarget <= reach) {
                convertPeasantToSoldier(unit, b);
                if (!b.rallyPoint) {
                    unit.targetPosition = null;
                }
                unit.path = null;
            }
        }
        if (unit.state === "siege_training" && unit.targetPosition) {
            const b = unit.targetSiegeShop;
            const reach = b ? (b.radius || Math.max(b.dimX || 1, b.dimZ || 1) / 2) + 3.0 : 3.5;
            const distToTarget = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
            if (distToTarget <= reach) {
                convertPeasantToSiegeUnit(unit, b);
                unit.targetPosition = null;
                unit.path = null;
            }
        }
        if (unit.state === "repairing") {
            const b = unit.workerBuilding;
            if (!b || b.state === "dead" || b.isDead || b.isPlanned || !b.isMarkedForRepair) {
                unit.state = "wander";
                unit.workerBuilding = null;
                unit.targetPosition = null;
                unit.path = null;
            } else {
                const maxHp = b.maxHealth || (BUILDING_TYPES[b.type] ? BUILDING_TYPES[b.type].maxHp : (b.maxHp || 100));
                if (b.health >= maxHp) {
                    b.health = maxHp;
                    unmarkStructureForRepair(b);
                    unit.state = "wander";
                    unit.workerBuilding = null;
                    unit.targetPosition = null;
                    unit.path = null;
                } else {
                    if (!unit.targetPosition) {
                        unit.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                    }
                    let reach = (b.radius || Math.max(b.dimX || 1, b.dimZ || 1) / 2) + 2.0;
                    if (_REPAIR_WALL_REACH_TYPES.has(b.type)) reach += 3.0;

                    let distToTarget = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
                    if (b.childTiles && b.childTiles.length > 0) {
                        let minChildDist = Infinity;
                        for (let ci = 0; ci < b.childTiles.length; ci++) {
                            const tile = getEntityById(b.childTiles[ci]);
                            if (tile) {
                                const d = Math.hypot(unit.x - tile.x, unit.z - tile.z);
                                if (d < minChildDist) minChildDist = d;
                            }
                        }
                        distToTarget = Math.min(distToTarget, minChildDist);
                    }

                    if (distToTarget <= reach) {
                        unit.path = null;
                        unit.rotationY = Math.atan2(b.x - unit.x, b.z - unit.z);
                        if (unit.mesh) {
                            unit.mesh.rotation.y = unit.rotationY;
                        }
                        const keep = getFactionKeep(unit.faction);
                        let keepDist = 0;
                        if (keep) {
                            keepDist = Math.hypot(b.x - keep.x, b.z - keep.z);
                        }
                        const distFactor = Math.max(1.0, keepDist / 15.0);
                        const unitCost = Math.max(1, b.type === "keep" ? 252 : (b.type === "tower" ? Math.max(2, Math.round(maxHp / 50)) : (b.resourcesNeededTotal || (BUILDING_TYPES[b.type] ? (BUILDING_TYPES[b.type].cost || 10) : 10))));
                        let rType = b.material || (["wall_column", "gatehouse", "wall_ramp", "tower", "barracks", "keep"].includes(b.type) ? "stone" : "wood");
                        const kingHpRate = (maxHp / unitCost) * (20 / distFactor);
                        const peasantHpRate = 0.25 * kingHpRate;
                        const hpNeeded = maxHp - b.health;
                        const targetHpGain = Math.min(hpNeeded, peasantHpRate * deltaTime);
                        const halfResPerHp = 0.5 * (unitCost / maxHp);
                        const resNeeded = targetHpGain * halfResPerHp;
                        
                        const ironCostTotal = (BUILDING_TYPES[b.type] && BUILDING_TYPES[b.type].ironCost) ? BUILDING_TYPES[b.type].ironCost : 0;
                        const ironNeeded = ironCostTotal > 0 ? targetHpGain * 0.5 * (ironCostTotal / maxHp) : 0;

                        const fRes = getFactionResources(unit.faction);
                        const resAvailable = (fRes[rType] || 0);
                        const ironAvailable = ironCostTotal > 0 ? (fRes.iron || 0) : Infinity;

                        if (resAvailable > 0 && ironAvailable > 0) {
                            unit.repairFraction = (unit.repairFraction || 0) + resNeeded;
                            if (ironNeeded > 0) {
                                unit.ironRepairFraction = (unit.ironRepairFraction || 0) + ironNeeded;
                            }
                            let deductInt = Math.floor(unit.repairFraction);
                            if (deductInt > 0) {
                                let toDeduct = Math.min(resAvailable, deductInt);
                                fRes[rType] -= toDeduct;
                                unit.repairFraction -= toDeduct;
                                if (unit.faction === localFaction) window.uiNeedsUpdate = true;
                            }
                            if (ironNeeded > 0 && unit.ironRepairFraction >= 1) {
                                let deductIron = Math.floor(unit.ironRepairFraction);
                                let toDeductIron = Math.min(fRes.iron, deductIron);
                                fRes.iron -= toDeductIron;
                                unit.ironRepairFraction -= toDeductIron;
                                if (unit.faction === localFaction) window.uiNeedsUpdate = true;
                            }
                            b.health = Math.min(maxHp, b.health + targetHpGain);
                            if (unit.faction === localFaction) window.uiNeedsUpdate = true;

                            if (b.type === "wall_column" && b.blocks) {
                                const expectedBlocks = Math.min(Math.floor((b.maxHealth || 100) / 100), Math.ceil(b.health / 100));
                                if (expectedBlocks > b.blocks.length) {
                                    while (b.blocks.length < expectedBlocks) {
                                        b.blocks.push({ hp: 100 });
                                    }
                                    b.height = b.blocks.length;
                                    if (b.mesh) {
                                        if (b.selectionRing) b.mesh.remove(b.selectionRing);
                                        scene.remove(b.mesh);
                                        disposeHierarchy(b.mesh);
                                    }
                                    b.mesh = buildEntityMesh(b);
                                    if (b.selectionRing) b.mesh.add(b.selectionRing);
                                    b.mesh.position.set(b.x, b.y, b.z);
                                    scene.add(b.mesh);
                                    b._staticQueued = false;
                                    if (typeof enqueuePendingStaticEntity === "function") enqueuePendingStaticEntity(b);
                                    window.__raycastStructuresDirty = true;
                                    needsPathGridUpdate = true;
                                    needsRegionGridUpdate = true;
                                    if (!b.originalHeight || b.blocks.length >= b.originalHeight) {
                                        if (typeof updateWallNeighborsAround === "function") updateWallNeighborsAround([{ x: b.x, z: b.z }]);
                                    }
                                }
                            }

                            if (b.health >= maxHp) {
                                b.health = maxHp;
                                unmarkStructureForRepair(b);
                                if (unit.faction === localFaction) showStatusLog((b.name || b.type.toUpperCase()) + " fully repaired!");
                                unit.state = "wander";
                                unit.workerBuilding = null;
                                unit.targetPosition = null;
                                unit.path = null;
                            }
                        } else if (resAvailable <= 0) {
                            if (unit._lastResWarnTime === undefined || globalGameTime - unit._lastResWarnTime > 5.0) {
                                unit._lastResWarnTime = globalGameTime;
                                if (unit.faction === localFaction) showStatusLog(`Repairs stalled: Not enough ${rType}!`);
                            }
                        }
                    }
                }
            }
        }
        let isMovingThisFrame = false;
        // Don't steer if miner/worker is inside a mine/shop
        if (unit.state === "crafting" || unit.isSimHidden) {
            return;
        }
        if (unit.targetPosition) {
            let pathRadius = 0;
            if (_CONSTRUCT_FETCH_RADIUS_STATES.has(unit.state)) {
                pathRadius = 4.0;
            } else if (_CONSTRUCT_DELIVER_RADIUS_STATES.has(unit.state)) {
                const b = unit.workerBuilding || unit.targetBarracks || unit.targetSiegeShop || unit.homeBuilding;
                pathRadius = b ? (b.radius || Math.max(b.dimX || 1, b.dimZ || 1) / 2) + 1.0 : 2.0;
                if ((unit.state === "constructing_delivering" || unit.state === "repairing") && b && (b.type === "wall_column" || b.type === "wall_ramp" || b.type === "gatehouse" || b.type === "tower" || b.type === "tower_tile")) {
                    pathRadius += 3.0; // Extra build range
                }
            } else if (unit.state === "woodcutter_walking_to_tree") {
                const t = unit.targetTree;
                pathRadius = t ? (t.radius || 0.5) + 1.0 : 1.5;
            } else if ((unit.state === "attacking" && unit.targetEntity) || unit.state === "attack_ground") {
                const wStats = (unit.weapon && WEAPONS[unit.weapon]) ? WEAPONS[unit.weapon] : { range: 0.9 };
                const tRad = unit.targetEntity ? (unit.targetEntity.radius || 1.0) : 0.1;
                const isRanged = (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");
                let ty = unit.targetEntity ? (unit.targetEntity.y !== undefined ? unit.targetEntity.y : getTerrainHeight(unit.targetEntity.x, unit.targetEntity.z)) : (unit.targetPosition ? (unit.targetPosition.y !== undefined ? unit.targetPosition.y : getTerrainHeight(unit.targetPosition.x, unit.targetPosition.z)) : unit.y);
                const heightAdv = isRanged ? Math.max(0, unit.y - ty) : 0;
                let effectiveRange = unit.type === "siege_tower" ? 1.4 : wStats.range;
                if (isRanged) {
                    const attackRange = wStats.range + heightAdv + unit.radius + tRad;
                    const dy = Math.abs(ty - unit.y);
                    if (attackRange > dy) {
                        effectiveRange = Math.max(0.1, Math.sqrt(attackRange * attackRange - dy * dy) - unit.radius - tRad);
                    } else {
                        effectiveRange = 0.1;
                    }
                }
                pathRadius = unit.state === "attack_ground" ? Math.max(0.1, effectiveRange - 1.0) : (tRad + (effectiveRange * 0.5));
                if (unit.type === "siege_tower") {
                    pathRadius = tRad + (unit.radius || 0.9) + 0.3;
                }
            }
            let pathEndsTooFar = false;
            if (unit.path && unit.path.length > 0 && unit.targetEntity && unit.targetEntity.baseSpeed > 0) {
                const lastNode = unit.path[unit.path.length - 1];
                if (lastNode && unit.targetPosition && lastNode.x !== undefined && unit.targetPosition.x !== undefined) {
                    pathEndsTooFar = Math.hypot(lastNode.x - unit.targetPosition.x, lastNode.z - unit.targetPosition.z) > Math.max(1.5, pathRadius + 0.5);
                }
            }
            const _ffTargetFac = unit.useFlowfield === "redKeep" ? "red" : unit.useFlowfield;
            const _activeFF = (_ffTargetFac && typeof getKeepFlowfield === "function") ? getKeepFlowfield(_ffTargetFac) : null;
            const isFlowfieldActive = (Boolean(_activeFF && _activeFF.valid) && unit.state === "fightmove" && (!unit.targetEntity || unit.targetEntity.state === "dead"));
            let distToFlowKeep = 999;
            if (isFlowfieldActive) {
                const _flowKeep = getFactionKeep(_ffTargetFac);
                distToFlowKeep = _flowKeep ? Math.hypot(_flowKeep.x - unit.x, _flowKeep.z - unit.z) : 999;
                if (distToFlowKeep <= 20.0) {
                    unit.useFlowfield = null; // Drop flowfield and switch to tactical local A* near target base
                }
            }

            if (!unit.path || unit.path.length === 0 || pathEndsTooFar) {
                let shouldFindPath = true;
                if (unit.pathCooldown && unit.pathCooldown > 0) {
                    shouldFindPath = false;
                }
                if (isFlowfieldActive && distToFlowKeep > 20.0) {
                    const fcx = Math.max(0, Math.min(MAP_MAX_X, Math.round(unit.x) + MAP_HALF_W));
                    const fcz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(unit.z) + MAP_HALF_H));
                    const fcIdx = fcz * MAP_WIDTH + fcx;
                    if (_activeFF.fx[fcIdx] !== 0 || _activeFF.fz[fcIdx] !== 0) {
                        shouldFindPath = false; // Bypass heavy A* completely!
                    }
                }
                if (shouldFindPath) {
                    unit.path = findPath(unit, unit.targetPosition, pathRadius);
                    unit.pathCooldown = unit.path ? 15 : 60 + Math.floor(GameRNG.sim.next() * 60);
                    unit.repathTimer = 0;
                    if (!unit.path) {
                        if (unit.pathBudgetExhausted) {
                            unit.pathFailures = (unit.pathFailures || 0) + 1;
                            if (unit.pathFailures > 10 && unit.type === "peasant" && WORKER_STATES.has(unit.state)) {
                                unit.state = "wander";
                                unit.workerBuilding = null;
                                unit.targetPosition = null;
                                unit.pathFailures = 0;
                                return;
                            }
                            unit.pathCooldown = 2;
                            return;
                        }
                        let isClose = false;
                        if (unit.targetPosition) {
                            const dist = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
                            if (dist <= Math.max(2.0, (pathRadius || 0) + 1.0)) {
                                isClose = true;
                                unit.pathFails = [];
                            }
                        }
                        if (!isClose) {
                            const sx = Math.max(0, Math.min(MAP_MAX_X, Math.round(unit.x) + MAP_HALF_W));
                            const sz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(unit.z) + MAP_HALF_H));
                            if (regionGrid[sz * MAP_WIDTH + sx] === 65535) {
                                unit.stuckCount = 4;
                                unit.progressFrames = 999;
                            } else if (!STUCK_RETAIN_STATES.has(unit.state)) {
                                unit.targetPosition = null;
                                if (unit.state === "moving" || unit.state === "fightmove") {
                                    if (!processNextCommand(unit)) unit.state = (unit.type === "peasant") ? "wander" : "idle";
                                }
                            }
                            if (unit.state === "training" && unit.trainingConfig && unit.targetBarracks) {
                                if (!soldierTrainingQueue[unit.faction]) soldierTrainingQueue[unit.faction] = [];
                                soldierTrainingQueue[unit.faction].unshift({
                                    barracksId: unit.targetBarracks.id,
                                    weapon: unit.trainingConfig.weapon,
                                    armors: unit.trainingConfig.armors,
                                    hasHorse: unit.trainingConfig.hasHorse,
                                    goldCost: unit.trainingConfig.goldCost || 0
                                });
                                unit.targetBarracks = null;
                                unit.trainingConfig = null;
                                unit.state = "wander";
                            }
                            if (unit.state === "siege_training" && unit.trainingConfig && unit.targetSiegeShop) {
                                const sq = siegeTrainingQueue[unit.faction];
                                if (sq) {
                                    const order = sq.find(q => q.shopId === unit.targetSiegeShop.id && q.type === unit.trainingConfig.type);
                                    if (order && order.peasantsDispatched > 0) {
                                        order.peasantsDispatched--;
                                    }
                                }
                                unit.targetSiegeShop = null;
                                unit.trainingConfig = null;
                                unit.state = "wander";
                            }
                            if (window.abortWorkerWithZzz) {
                                if (unit.pathBudgetExhausted) { unit.pathCooldown = 15; return; }
                                if (!unit.pathFails) unit.pathFails = [];
                                unit.pathFails.push(gameFrameCount);
                                unit.pathFails = unit.pathFails.filter(frame => gameFrameCount - frame <= 300);
                                if (unit.pathFails.length >= 11) {
                                    window.abortWorkerWithZzz(unit, entities);
                                } else {
                                    unit.pathCooldown = 15;
                                    return;
                                }
                            }
                            return;
                        }
                    }
                }
            }
            let localTarget;
            if (isFlowfieldActive && distToFlowKeep > 20.0 && (!unit.path || unit.path.length === 0)) {
                const fcx = Math.max(0, Math.min(MAP_MAX_X, Math.round(unit.x) + MAP_HALF_W));
                const fcz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(unit.z) + MAP_HALF_H));
                const fcIdx = fcz * MAP_WIDTH + fcx;
                const fx = _activeFF.fx[fcIdx];
                const fz = _activeFF.fz[fcIdx];
                if (fx !== 0 || fz !== 0) {
                    localTarget = { x: unit.x + fx * 2.5, z: unit.z + fz * 2.5, y: unit.y };
                } else if (unit.targetPosition) {
                    localTarget = unit.targetPosition;
                } else {
                    return;
                }
            } else if (!unit.path || unit.path.length === 0) {
                if (!unit.targetPosition) return;
                localTarget = unit.targetPosition;
            } else {
                unit.pathFails = [];
                // Continuous string pulling for fluid movement
                if (unit.id % 5 === gameFrameCount % 5) {
                    let nextIndex = 0;
                    for (let i = 1; i < Math.min(unit.path.length, 5); i++) {
                        let containsElevator = false;
                        for (let j = 0; j < i; j++) {
                            const p1 = j === 0 ? unit : unit.path[j-1];
                            const p2 = unit.path[j];
                            if (Math.abs(p2.y - p1.y) >= 0.5 && Math.hypot(p2.x - p1.x, p2.z - p1.z) < 0.5) {
                                containsElevator = true;
                                break;
                            }
                        }
                        if (containsElevator) break;
                        
                        if (hasLineOfSight(unit, unit.path[i], unit)) {
                            nextIndex = i;
                        }
                    }
                    if (nextIndex > 0) {
                        unit.path.splice(0, nextIndex);
                    }
                }
                localTarget = unit.path[0];
            }
            let shiftDist = 0.6; // Increased from 0.15 to allow corner-cutting when crowded
            if (localTarget.y !== undefined && Math.abs(localTarget.y - unit.y) >= 0.5) {
                shiftDist = 0.15; // Square up completely when leaving/entering stairs
            } else if (unit.path && unit.path.length > 1) {
                const nextTarget = unit.path[1];
                if (localTarget.y !== undefined && nextTarget.y !== undefined) {
                    if (Math.abs(nextTarget.y - localTarget.y) >= 0.5) {
                        shiftDist = 0.2; // Square up before climbing stairs, small enough to prevent dropping node early
                    }
                }
            }
            let isTowerWallJump = false; // Obsolete hack removed
            const curFloorData = getFloorHeight(unit, unit.x, unit.z);

            let dist2D = Math.hypot(localTarget.x - unit.x, localTarget.z - unit.z);
            let dropWaypoint = dist2D <= shiftDist;
            if (!isTowerWallJump && localTarget.y !== undefined && Math.abs(localTarget.y - unit.y) > 0.8 && dist2D < 0.5) {
                dropWaypoint = true;
            }
            if (isTowerWallJump && localTarget.y < unit.y && dist2D > 0.1) {
                dropWaypoint = false;
            }

            if (dropWaypoint) {
                if (localTarget.y !== undefined && Math.abs(localTarget.y - unit.y) > 0.8) {
                    const isElevator = _isValidElevatorTarget(localTarget.x, localTarget.y, localTarget.z, unit.y);
                    if (isElevator && !isTowerWallJump && unit.weapon !== "Assassin" && unit.path && unit.path.length > 0) {
                        unit.y = localTarget.y; // Execute vertical teleport (gatehouse elevator)
                        unit.mesh.position.set(unit.x, unit.y, unit.z);
                    } else if (!isTowerWallJump && unit.weapon !== "Assassin") {
                        const isRoofDescent = localTarget.y < unit.y && !curFloorData.onWall && (unit.y - localTarget.y) <= 12.0;
                        if (!isRoofDescent && (localTarget.y > unit.y + 1.2 || Math.abs(localTarget.y - unit.y) > 2.5)) {
                            if (!unit.pathFails) unit.pathFails = [];
                            unit.pathFails.push(gameFrameCount);
                            unit.pathFails = unit.pathFails.filter(frame => gameFrameCount - frame <= 300);
                            if (unit.pathFails.length >= 11 && window.abortWorkerWithZzz) {
                                window.abortWorkerWithZzz(unit, entities);
                            } else {
                                unit.path = null;
                                unit.pathCooldown = 15;
                            }
                            return; // Abort invalid vertical teleport
                        }
                    }
                }
                if (unit.path) {
                    unit.path.shift();
                    if (unit.path.length > 0) {
                        localTarget = unit.path[0];
                    } else {
                        const finalDist = Math.hypot(unit.targetPosition.x - unit.x, unit.targetPosition.z - unit.z);
                        const isRoofDescent = unit.targetPosition && unit.targetPosition.y < unit.y && !curFloorData.onWall && (unit.y - unit.targetPosition.y) <= 12.0;
                        if (!isTowerWallJump && unit.targetPosition && unit.targetPosition.y !== undefined && !isRoofDescent && Math.abs(unit.targetPosition.y - unit.y) > 2.5 + finalDist * 1.5) {
                            if (!unit.pathFails) unit.pathFails = [];
                            unit.pathFails.push(gameFrameCount);
                            unit.pathFails = unit.pathFails.filter(frame => gameFrameCount - frame <= 300);
                            if (unit.pathFails.length >= 11 && window.abortWorkerWithZzz) {
                                window.abortWorkerWithZzz(unit, entities);
                            } else {
                                unit.path = null;
                                unit.pathCooldown = 15;
                            }
                            return; // Stop here! Can't straight-line walk to a different height level
                        }
                        localTarget = unit.targetPosition;
                    }
                }
            }
            const dx = localTarget.x - unit.x;
            const dz = localTarget.z - unit.z;
            const dist = Math.hypot(dx, dz);
            const finalDist = Math.hypot(unit.targetPosition.x - unit.x, unit.targetPosition.z - unit.z);
            let isYArrived = true;
            if (unit.targetPosition && unit.targetPosition.y !== undefined && unit.y !== undefined) {
                isYArrived = Math.abs(unit.targetPosition.y - unit.y) < 1.5;
                if (unit.state === "attack_ground") isYArrived = true;
                if (unit.state === "attacking" && unit.weapon) {
                    const w = WEAPONS[unit.weapon];
                    if (w && w.range > 2.0) isYArrived = true;
                }
            }
            if ((unit.state === "moving" || unit.state === "fightmove") && finalDist <= 3.0 && isYArrived) {
                unit.timeNearTarget = (unit.timeNearTarget || 0) + deltaTime;
            } else {
                unit.timeNearTarget = 0;
            }
            let arrivalRadius = 0.15;
            if (unit.state === "wander" || unit.state === "idle") arrivalRadius = 1.0;
            if (unit.targetPosition && window.__activeSiegeTowers && window.__activeSiegeTowers.some(st => 
                st.state !== "dead" && !st.isPlanned && 
                Math.abs(unit.targetPosition.x - st.x) <= 1.5 && Math.abs(unit.targetPosition.z - st.z) <= 1.5 && 
                Math.abs(unit.targetPosition.y - (st.y + (st.height || 6.0))) <= 1.5
            )) {
                arrivalRadius = 0.85;
            }
            if ((unit.state === "attacking" && unit.targetEntity) || unit.state === "attack_ground") {
                const wStats = (unit.weapon && WEAPONS[unit.weapon]) ? WEAPONS[unit.weapon] : { range: 0.9 };
                const tRad = unit.targetEntity ? (unit.targetEntity.radius || 1.0) : 0.1;
                // Use the previously calculated pathRadius which accounts for height advantage, instead of base wStats.range
                arrivalRadius = (unit.state === "attack_ground" || unit.type === "siege_tower") ? pathRadius : tRad;
            }
            if (pathRadius > 0 && unit.state !== "attacking" && unit.state !== "attack_ground") {
                arrivalRadius = Math.max(arrivalRadius, pathRadius - 0.5);
            }
            if (finalDist < arrivalRadius && isYArrived && unit.timeNearTarget < 3.0) {
                if (unit.path) {
                    unit.path = null;
                }
                if (!STUCK_RETAIN_STATES.has(unit.state)) {
                    unit.targetPosition = null;
                }
                if (unit.state === "moving") {
                    if (!processNextCommand(unit)) unit.state = (unit.type === "peasant") ? "wander" : "idle";
                } else if (unit.state === "fightmove") {
                    if (!processNextCommand(unit)) {
                        unit.state = (unit.type === "peasant") ? "wander" : "idle";
                        unit.fightMoveDestination = null;
                    }
                }
            } else if (dist > 0.15 && unit.timeNearTarget < 3.0) {
                isMovingThisFrame = true;
                if (!unit.stuckPos) {
                    unit.stuckPos = new THREE.Vector3(unit.x, unit.y, unit.z);
                    unit.stuckTimer = 0;
                }
                if (Math.hypot(unit.x - unit.stuckPos.x, unit.z - unit.stuckPos.z) < 0.3) {
                    unit.stuckTimer += deltaTime;
                    unit.repathTimer = (unit.repathTimer || 0) + deltaTime;
                    // Force a repath if we've been stuck for a bit, but keep stuckTimer running
                    // so that phasing (at 5.0s) will eventually activate if the repath fails too.
                    if (unit.stuckTimer > 1.0 && unit.path && unit.repathTimer > 1.0) {
                        unit.path = null;
                        unit.pathCooldown = 5;
                        unit.repathTimer = 0;
                    }
                    if (unit.stuckTimer > 2.0 && unit.useFlowfield) {
                        unit.useFlowfield = null; // Temporary fallback to A* if stuck
                        unit.path = null;
                        unit.pathCooldown = 0;
                    }
                } else {
                    unit.stuckPos.set(unit.x, unit.y, unit.z);
                    unit.stuckTimer = 0;
                    unit.repathTimer = 0;
                }
                const cx = Math.max(0, Math.min(MAP_MAX_X, Math.floor(unit.x) + MAP_HALF_W));
                const cz = Math.max(0, Math.min(MAP_MAX_Z, Math.floor(unit.z) + MAP_HALF_H));
                const isTrappedTile = (pathGrid[cz * MAP_WIDTH + cx] && pathGrid[cz * MAP_WIDTH + cx].length === 0);
                if (isTrappedTile || unit.stuckTimer > 5.0) {
                    unit.isPhasing = true;
                    if (unit.stuckTimer > 7.0) {
                        unit.stuckTimer = 0;
                        unit.isPhasing = false;
                        unit.stuckPos.set(unit.x, unit.y, unit.z);
                    }
                } else {
                    unit.isPhasing = false;
                }
                const speedMult = 1.0;
                const moveDist = unit.speed * speedMult * deltaTime;
                const ratio = Math.min(moveDist / dist, 1);
                unit.preMoveX = unit.x;
                unit.preMoveZ = unit.z;
                const nextX = unit.x + dx * ratio;
                const nextZ = unit.z + dz * ratio;
                const floorData = getFloorHeight(unit, nextX, nextZ);
                const isAssassin = unit.weapon === "Assassin";
                if (floorData.ejectX !== null || floorData.ejectZ !== null) {
                    let pushX = 0, pushZ = 0;
                    if (floorData.ejectX !== null) {
                        pushX = Math.abs(nextX - floorData.ejectX);
                        unit.x = floorData.ejectX;
                    }
                    if (floorData.ejectZ !== null) {
                        pushZ = Math.abs(nextZ - floorData.ejectZ);
                        unit.z = floorData.ejectZ;
                    }
                    unit.path = null;
                    unit.pathCooldown = 0;
                    return;
                }
                const nextY = floorData.y;
                const dy = nextY - unit.y;
                const dxz = Math.hypot(nextX - unit.x, nextZ - unit.z);
                let slopeDeg = 0;
                if (dxz > 0) {
                    slopeDeg = Math.atan2(dy, dxz) * (180 / Math.PI);
                }
                const cFloorData = getFloorHeight(unit, unit.x, unit.z);
                let isTowerWallJumpMove = false; // Obsolete hack removed
                const cTerrain = getTerrainHeight(unit.x, unit.z);
                const isElevated = unit.y > cTerrain + 1.0;
                const maxJumpDown = (isAssassin || isTowerWallJumpMove) ? 999.0 : (isElevated && !cFloorData.onWall) ? 12.0 : 1.2;
                const maxJumpUp = (isAssassin || isTowerWallJumpMove) ? 999.0 : 1.2;
                let approachingElevator = false;
                if (!isAssassin && !isTowerWallJumpMove && localTarget && localTarget.y !== undefined && Math.abs(localTarget.y - unit.y) >= 0.5) {
                    approachingElevator = _isValidElevatorTarget(localTarget.x, localTarget.y, localTarget.z, unit.y);
                }
                unit.isClimbing = false;
                // Sliding collision against steep slopes (max 45 deg)
                if (unit.isPhasing || isAssassin || approachingElevator || (slopeDeg <= (unit.type.startsWith("siege_") && unit.type !== "siege_engineer" ? 15 : 45)) || dy <= maxJumpUp) {
                    let speedMod = 1.0;
                    if (!approachingElevator && !isAssassin) {
                        if (slopeDeg > 0) speedMod = Math.max(0.1, 1.0 - (slopeDeg * 0.01));
                    }
                    const actualRatio = Math.min((moveDist * speedMod) / dist, 1);
                    const pX = unit.x + dx * actualRatio;
                    const pZ = unit.z + dz * actualRatio;
                    const pY = (pX === nextX && pZ === nextZ) ? nextY : getFloorHeight(unit, pX, pZ).y;
                    if (approachingElevator && (!cFloorData.onWall || pY >= unit.y - maxJumpDown)) {
                        unit.x = pX;
                        unit.z = pZ;
                    } else if (pY >= unit.y - maxJumpDown && pY <= unit.y + maxJumpUp) {
                        unit.x = pX;
                        unit.z = pZ;
                        if (pY >= unit.y - maxJumpUp) {
                            if (!(isAssassin && pY - unit.y > 1.2)) unit.y = pY;
                        }
                    } else {
                        const pXOnlyY = getFloorHeight(unit, pX, unit.z).y;
                        const pZOnlyY = getFloorHeight(unit, unit.x, pZ).y;
                        const validX = pXOnlyY >= unit.y - maxJumpDown && pXOnlyY <= unit.y + maxJumpUp;
                        const validZ = pZOnlyY >= unit.y - maxJumpDown && pZOnlyY <= unit.y + maxJumpUp;
                        if (validX && !validZ) {
                            unit.x = pX;
                            if (pXOnlyY >= unit.y - maxJumpUp) { if (!(isAssassin && pXOnlyY - unit.y > 1.2)) unit.y = pXOnlyY; }
                        } else if (validZ && !validX) {
                            unit.z = pZ;
                            if (pZOnlyY >= unit.y - maxJumpUp) { if (!(isAssassin && pZOnlyY - unit.y > 1.2)) unit.y = pZOnlyY; }
                        } else if (validX && validZ) {
                            if (Math.abs(dx) > Math.abs(dz)) {
                                unit.x = pX;
                                if (pXOnlyY >= unit.y - maxJumpUp) { if (!(isAssassin && pXOnlyY - unit.y > 1.2)) unit.y = pXOnlyY; }
                            } else {
                                unit.z = pZ;
                                if (pZOnlyY >= unit.y - maxJumpUp) { if (!(isAssassin && pZOnlyY - unit.y > 1.2)) unit.y = pZOnlyY; }
                            }
                        }
                    }
                    unit.mesh.position.set(unit.x, unit.y, unit.z);
                } else {
                    // Try sliding along X or Z if blocked by slope (e.g. hitting a wall)
                    const nextXOnly = unit.x + dx * ratio;
                    const pX2Y = getFloorHeight(unit, nextXOnly, unit.z).y;
                    const dyX = pX2Y - unit.y;
                    const slopeX = dx !== 0 ? Math.atan2(dyX, Math.abs(dx * ratio)) * (180/Math.PI) : 90;
                    const nextZOnly = unit.z + dz * ratio;
                    const pZ2Y = getFloorHeight(unit, unit.x, nextZOnly).y;
                    const dyZ = pZ2Y - unit.y;
                    const slopeZ = dz !== 0 ? Math.atan2(dyZ, Math.abs(dz * ratio)) * (180/Math.PI) : 90;
                    if (slopeX <= 45 || dyX <= maxJumpUp) {
                        if (pX2Y >= unit.y - maxJumpDown && pX2Y <= unit.y + maxJumpUp) {
                            unit.x = nextXOnly;
                            if (pX2Y >= unit.y - maxJumpUp) { if (!(isAssassin && pX2Y - unit.y > 1.2)) unit.y = pX2Y; }
                            unit.mesh.position.set(unit.x, unit.y, unit.z);
                        }
                    } else if (slopeZ <= 45 || dyZ <= maxJumpUp) {
                        if (pZ2Y >= unit.y - maxJumpDown && pZ2Y <= unit.y + maxJumpUp) {
                            unit.z = nextZOnly;
                            if (pZ2Y >= unit.y - maxJumpUp) { if (!(isAssassin && pZ2Y - unit.y > 1.2)) unit.y = pZ2Y; }
                            unit.mesh.position.set(unit.x, unit.y, unit.z);
                        }
                    } else {
                        // Nudge towards center of current tile to escape corners
                        const cx = Math.round(unit.x);
                        const cz = Math.round(unit.z);
                        const nx = unit.x + (cx - unit.x) * 0.1;
                        const nz = unit.z + (cz - unit.z) * 0.1;
                        const nudgeY = getFloorHeight(unit, nx, nz).y;
                        if (nudgeY >= unit.y - maxJumpDown && nudgeY <= unit.y + 1.2) {
                            unit.x = nx;
                            unit.z = nz;
                            if (nudgeY >= unit.y - 1.2) unit.y = nudgeY;
                            unit.mesh.position.set(unit.x, unit.y, unit.z);
                        } else {
                            unit.path = null;
                            unit.pathCooldown = 15;
                        }
                    }
                }
                if (dist > 0.05) {
                    const targetAngle = Math.atan2(dx, dz);
                    unit.rotationY = targetAngle;
                    if (unit.mesh) unit.mesh.rotation.y = targetAngle;
                }
                if (unit.type === "siege_tower" && unit.preMoveX !== undefined && unit.preMoveZ !== undefined) {
                    const mDx = unit.x - unit.preMoveX;
                    const mDz = unit.z - unit.preMoveZ;
                    const mDy = unit.y - (unit._towerFrameStartY !== undefined ? unit._towerFrameStartY : unit.y);
                    const prevRot = unit._towerFrameStartRot !== undefined ? unit._towerFrameStartRot : (unit.rotationY !== undefined ? unit.rotationY : (unit.mesh ? unit.mesh.rotation.y : 0));
                    const curRot = unit.rotationY !== undefined ? unit.rotationY : (unit.mesh ? unit.mesh.rotation.y : 0);
                    const deltaRot = curRot - prevRot;
                    if (Math.abs(mDx) > 0.0001 || Math.abs(mDz) > 0.0001 || Math.abs(mDy) > 0.0001 || Math.abs(deltaRot) > 0.0001) {
                        const prevSTX = unit.preMoveX;
                        const prevSTZ = unit.preMoveZ;
                        const prevSTY = (unit._towerFrameStartY !== undefined ? unit._towerFrameStartY : unit.y) + (unit.height || 6.0);
                        const prevCos = Math.cos(-prevRot);
                        const prevSin = Math.sin(-prevRot);
                        const curCos = Math.cos(-curRot);
                        const curSin = Math.sin(-curRot);
                        activeUnits.forEach(u => {
                            if (u !== unit && u.state !== "dead" && !u.isMounting) {
                                const relX = u.x - prevSTX;
                                const relZ = u.z - prevSTZ;
                                const localX = prevCos * relX - prevSin * relZ;
                                const localZ = prevSin * relX + prevCos * relZ;
                                if (Math.abs(localX) <= 1.05 && Math.abs(localZ) <= 1.25 && Math.abs(u.y - prevSTY) <= 1.2) {
                                    const newRelX = curCos * localX + curSin * localZ;
                                    const newRelZ = -curSin * localX + curCos * localZ;
                                    u.x = unit.x + newRelX;
                                    u.z = unit.z + newRelZ;
                                    u.y = unit.y + (unit.height || 6.0);
                                    u.rotationY = (u.rotationY !== undefined ? u.rotationY : (u.mesh ? u.mesh.rotation.y : 0)) + deltaRot;
                                    if (u.mesh) {
                                        u.mesh.position.set(u.x, u.y, u.z);
                                        u.mesh.rotation.y = u.rotationY;
                                    }
                                    if (u.path && u.path.length > 0) {
                                        for (let p = 0; p < u.path.length; p++) {
                                            const pRelX = u.path[p].x - prevSTX;
                                            const pRelZ = u.path[p].z - prevSTZ;
                                            const pLocX = prevCos * pRelX - prevSin * pRelZ;
                                            const pLocZ = prevSin * pRelX + prevCos * pRelZ;
                                            u.path[p].x = unit.x + (curCos * pLocX + curSin * pLocZ);
                                            u.path[p].z = unit.z + (-curSin * pLocX + curCos * pLocZ);
                                        }
                                    }
                                }
                            }
                        });
                    }
                }
            } else if (unit.timeNearTarget >= 3.0 || !unit.path || unit.path.length === 0) {
                if (!STUCK_RETAIN_STATES.has(unit.state)) {
                    unit.targetPosition = null;
                }
                if (unit.state === "moving") {
                    if (!processNextCommand(unit)) unit.state = (unit.type === "peasant") ? "wander" : "idle";
                } else if (unit.state === "fightmove") {
                    if (!processNextCommand(unit)) {
                        unit.state = (unit.type === "peasant") ? "wander" : "idle";
                        unit.fightMoveDestination = null;
                    }
                } else if (unit.state === "training") {
                    convertPeasantToSoldier(unit, unit.targetBarracks);
                }
            }
        }
        // Track standstill logic for Bows, Crossbows & Siege
        let intendedMove = unit.targetPosition !== null || (unit.path && unit.path.length > 0);
        if (unit.state === "attack_ground" && unit.targetPosition) {
            if (unit.inCombatRange) {
                intendedMove = false;
            } else {
                const wStats = (unit.weapon && WEAPONS[unit.weapon]) ? WEAPONS[unit.weapon] : { range: 0.9 };
                const dist = Math.hypot(unit.x - unit.targetPosition.x, unit.z - unit.targetPosition.z);
                if (dist <= wStats.range) {
                    intendedMove = false;
                }
            }
        }
        let isMountedShortBow = (unit.weapon === "Short Bow" && unit.hasHorse);
        let effectivelyStationary = !intendedMove || isMountedShortBow;
        if (!effectivelyStationary) {
            if (unit.weapon === "Short Bow" || unit.weapon === "Longbow" || unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel" || unit.weapon === "Slinger" || unit.weapon === "Ram") {
                unit.timeStationary = 0;
            }
            // Crossbow/Ballista intentionally do not reset reloadTimer, allowing incremental reload
        } else {
            // Wind-up weapons only start accumulating stationary time AFTER cooldown finishes (sequential)
            if (unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel" || unit.weapon === "Ram") {
                unit.timeStationary += deltaTime; // Siege weapons wind up concurrently with cooldown
            } else if (unit.cooldownTimer <= 0) {
                if (unit.weapon === "Short Bow" || unit.weapon === "Longbow" || unit.weapon === "Slinger") {
                    unit.timeStationary += deltaTime;
                }
            }
            // Reload weapons can reload while on cooldown, but ONLY while stationary
            if (unit.weapon === "Crossbow" || unit.weapon === "Ballista") {
                const maxRel = unit.weapon === "Ballista" ? 7.5 : 5.0;
                unit.reloadTimer = Math.min((unit.reloadTimer || 0) + deltaTime, maxRel);
            }
        }
        const animRefs = (unit.mesh && unit.mesh.userData) ? unit.mesh.userData._animRefs : null;
        if (unit.weapon === "Ram" && unit.mesh) {
            const ramBeam = animRefs ? animRefs.ramBeam : unit.mesh.children.find(c => c.name === "ramBeam");
            if (ramBeam) {
                const wStats = WEAPONS["Ram"];
                const hasTarget = unit.targetEntity || unit.inCombatRange || unit.state === "attacking";
                if (unit.cooldownTimer > wStats.cd - 0.25) {
                    // Strike impact stroke forward
                    ramBeam.position.z = 0.45;
                } else if (hasTarget && unit.timeStationary > 0) {
                    // Draw back during 1s wind-up: pulls back to -0.4
                    const progress = Math.min(1.0, unit.timeStationary / (wStats.prepTime || 1.0));
                    ramBeam.position.z = -progress * 0.4;
                } else {
                    ramBeam.position.z = 0;
                }
            }
        }
        if ((unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel") && unit.mesh) {
            const armGroup = animRefs ? animRefs.catapultArmGroup : unit.mesh.children.find(c => c.name === "catapultArmGroup");
            if (armGroup) {
                const wStats = WEAPONS[unit.weapon];
                const fireAnimTime = 0.5;
                const hasTarget = unit.targetEntity || unit.state === "attack_ground";
                
                if (unit.cooldownTimer > wStats.cd - fireAnimTime) {
                    armGroup.rotation.x = Math.PI / 6; 
                } else if (hasTarget) {
                    const progress = Math.min(1.0, unit.timeStationary / wStats.prepTime);
                    armGroup.rotation.x = (Math.PI / 6) - (Math.PI * 0.66 * progress);
                } else {
                    armGroup.rotation.x = Math.PI / 6; // Completely uncharged
                }
            }
        }
        if (unit.mesh && (unit.type === "peasant" || unit.weapon === "Sword" || unit.weapon === "Mace" || unit.weapon === "Axe" || unit.weapon === "Poleaxe" || unit.weapon === "Doppelsoldner")) {
            const wStats = WEAPONS[unit.weapon] || { cd: 1.0 };
            const pivotObj = animRefs ? animRefs.weaponGroup : unit.mesh.children.find(c => c.name === "weaponGroup");
            if (pivotObj) {
                const defaultRot = (unit.type === "peasant") ? (Math.PI / 6) : 0;
                let isWorkingAnim = false;
                if (unit.type === "peasant" && (unit.state === "farming" || unit.state === "chopping")) {
                    const cycle = (unit.workTimer || 0) % 1.5;
                    if (cycle > 1.25) {
                        isWorkingAnim = true;
                    }
                }

                if (unit.cooldownTimer > wStats.cd - 0.25 && unit.cooldownTimer <= wStats.cd) {
                    if (unit.type === "peasant") {
                        pivotObj.rotation.x = defaultRot + Math.PI / 4; // Pivot hoe by 45 degrees
                    } else {
                        pivotObj.rotation.x = Math.PI / 2; // Weapon parallel to ground
                    }
                } else if (isWorkingAnim) {
                    pivotObj.rotation.x = defaultRot + Math.PI / 4;
                } else {
                    pivotObj.rotation.x = defaultRot;
                }
            }
        }
        if (unit.mesh && unit.weapon === "Slinger") {
            const pivotObj = animRefs ? animRefs.weaponGroup : unit.mesh.children.find(c => c.name === "weaponGroup");
            if (pivotObj) {
                if (unit.state === "attacking" || unit.state === "attack_ground" || unit.targetEntity) {
                    if (unit.timeStationary > 0 && unit.timeStationary < 2.0) {
                        const spinTime = unit.timeStationary;
                        const spinRate = Math.PI * 6; // 3 full rotations per second
                        pivotObj.rotation.y = spinTime * spinRate;
                        pivotObj.rotation.x = Math.PI / 2; // above head
                        pivotObj.position.y = 1.0; // Raise above head
                        pivotObj.position.x = 0; // Center over head
                    } else if (unit.timeStationary >= 2.0 || unit.cooldownTimer > 0.8) {
                        // Just fired
                        pivotObj.rotation.y = 0;
                        pivotObj.rotation.x = Math.PI / 4; // throw follow-through
                        pivotObj.position.set(0.35, 0.4, 0.2); // Return to default
                    } else {
                        pivotObj.rotation.y = 0;
                        pivotObj.rotation.x = 0;
                        pivotObj.position.set(0.35, 0.4, 0.2);
                    }
                } else {
                    pivotObj.rotation.y = 0;
                    pivotObj.rotation.x = 0;
                    pivotObj.position.set(0.35, 0.4, 0.2);
                }
            }
        }
        if (unit.mesh && (unit.weapon === "Short Bow" || unit.weapon === "Longbow")) {
            const pivotObj = animRefs ? animRefs.weaponGroup : unit.mesh.children.find(c => c.name === "weaponGroup");
            if (pivotObj) {
                let arrowGroup = animRefs ? animRefs.loadedArrow : null;
                let bowString = animRefs ? animRefs.bowString : null;
                if (!animRefs) {
                    pivotObj.children.forEach(c => {
                        if (c.children) {
                            arrowGroup = c.children.find(subC => subC.name === "loadedArrow") || arrowGroup;
                            bowString = c.children.find(subC => subC.name === "bowString") || bowString;
                        }
                    });
                }
                if (unit.state === "attacking" || unit.state === "attack_ground" || unit.targetEntity) {
                    const wStats = WEAPONS[unit.weapon];
                    if (unit.timeStationary > 0 && unit.timeStationary < wStats.prepTime) {
                        // Winding up: show arrow, pull back
                        if (arrowGroup) arrowGroup.visible = true;
                        // Calculate pull percentage
                        const pullPct = Math.min(1.0, unit.timeStationary / (wStats.prepTime - 0.2)); // Pull back over windup time
                        // Pull arrow back (Z axis relative to bowGroup)
                        if (arrowGroup) arrowGroup.position.x = -pullPct * 0.4;
                        if (bowString) bowString.position.x = -pullPct * 0.4;
                        // Aim bow upwards slightly for arc
                        pivotObj.rotation.x = -Math.PI / 8;
                        pivotObj.rotation.z = Math.PI / 8; // Hold sideways
                    } else if (unit.cooldownTimer > wStats.cd - 0.2) {
                        // Just fired: hide arrow, snap string back
                        if (arrowGroup) arrowGroup.visible = false;
                        if (bowString) bowString.position.x = 0;
                    } else {
                        // Resting
                        if (arrowGroup) arrowGroup.visible = false;
                        if (bowString) bowString.position.x = 0;
                        pivotObj.rotation.x = 0;
                        pivotObj.rotation.z = 0;
                    }
                } else {
                    if (arrowGroup) arrowGroup.visible = false;
                    if (bowString) bowString.position.x = 0;
                    pivotObj.rotation.x = 0;
                    pivotObj.rotation.z = 0;
                }
            }
        }
        if (unit.mesh && unit.weapon === "Crossbow") {
            const pivotObj = animRefs ? animRefs.weaponGroup : unit.mesh.children.find(c => c.name === "weaponGroup");
            if (pivotObj) {
                let boltGroup = animRefs ? animRefs.loadedBolt : null;
                if (!animRefs) {
                    pivotObj.children.forEach(c => {
                        if (c.children) {
                            boltGroup = c.children.find(subC => subC.name === "loadedBolt") || boltGroup;
                        }
                    });
                }
                const wStats = WEAPONS[unit.weapon];
                if (unit.reloadTimer < wStats.reloadTime) {
                    // Reloading
                    if (boltGroup) boltGroup.visible = false;
                    const reloadPct = unit.reloadTimer / wStats.reloadTime;
                    pivotObj.rotation.x = (Math.PI / 2) * (1.0 - reloadPct);
                } else if (unit.cooldownTimer > wStats.cd - 0.2) {
                    // Just fired
                    if (boltGroup) boltGroup.visible = false;
                    pivotObj.rotation.x = 0;
                } else {
                    // Fully loaded and ready to fire
                    if (boltGroup) boltGroup.visible = true;
                    pivotObj.rotation.x = 0;
                }
            }
        }

        if (unit.mesh && unit.type === "siege_ballista") {
            const bowObj = animRefs ? animRefs.ballistaBow : unit.mesh.children.find(c => c.name === "ballistaBow");
            if (bowObj) {
                const wStats = WEAPONS[unit.weapon];
                if (unit.reloadTimer < wStats.reloadTime) {
                    const reloadPct = unit.reloadTimer / wStats.reloadTime;
                    bowObj.position.z = 0.6 - (0.6 * reloadPct);
                } else if (unit.cooldownTimer > wStats.cd - 0.2) {
                    bowObj.position.z = 0.6;
                } else {
                    bowObj.position.z = 0.0;
                }
            }
        }
    });
    // 1.5 Terrain Repulsion (soft pushing away from cliffs/walls)
    activeUnits.forEach(unit => {
        if (unit.isSimHidden || unit.isPhasing || unit.state === "dead") return;
        const isIdlePeasant = unit.type === "peasant" && (unit.state === "idle" || unit.state === "wander" || unit.state === "constructing_fetching");
        if (isIdlePeasant && (unit.id % 4 !== gameFrameCount % 4)) return;
        let repX = 0;
        let repZ = 0;
        const repDist = (unit.radius || 0.4) + 0.05;
        const baseOffsets = isIdlePeasant ? __BASE_OFFSETS_4 : __BASE_OFFSETS_8;
        baseOffsets.forEach(off => {
            const ox = off[0] * repDist;
            const oz = off[1] * repDist;
            const sampleY = getFloorHeight(unit, unit.x + ox, unit.z + oz).y;
            const diff = sampleY - unit.y;
            if (diff > 1.0) {
                // Steep height difference upwards (wall). Push away!
                repX -= ox;
                repZ -= oz;
            }
        });
        if (repX !== 0 || repZ !== 0) {
            const mag = Math.hypot(repX, repZ);
            const force = 1.0 * deltaTime; // Reduced Push strength
            const pX = unit.x + (repX / mag) * force;
            const pZ = unit.z + (repZ / mag) * force;
            const pY = getFloorHeight(unit, pX, pZ).y;
            // Only apply if it doesn't push us off a cliff or into a wall itself
            if (Math.abs(pY - unit.y) <= 1.0) {
                unit.x = pX;
                unit.z = pZ;
                unit.y = pY;
                unit.mesh.position.set(unit.x, unit.y, unit.z);
            }
        }
    });
    // 1.6 Siege Tower Deck Retention & Centering Force
    if (window.__activeSiegeTowers && window.__activeSiegeTowers.length > 0) {
        for (let t = 0; t < window.__activeSiegeTowers.length; t++) {
            const st = window.__activeSiegeTowers[t];
            if (st.state === "dead" || st.isPlanned) continue;
            const roofY = st.y + (st.height || 6.0);
            const rot = st.rotationY !== undefined ? st.rotationY : (st.mesh ? st.mesh.rotation.y : (st.rotation || 0));
            const cosR = Math.cos(-rot);
            const sinR = Math.sin(-rot);
            const stCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((st.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
            const stCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((st.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));

            for (let oz = -1; oz <= 1; oz++) {
                const cz = stCellZ + oz;
                if (cz < 0 || cz >= SPATIAL_HEIGHT) continue;
                for (let ox = -1; ox <= 1; ox++) {
                    const cx = stCellX + ox;
                    if (cx < 0 || cx >= SPATIAL_WIDTH) continue;
                    const cellUnits = unitGrid[cz * SPATIAL_WIDTH + cx];
                    if (!cellUnits) continue;
                    for (let uIdx = 0; uIdx < cellUnits.length; uIdx++) {
                        const unit = cellUnits[uIdx];
                        if (!unit.mesh || unit === st || unit.state === "dead" || unit.isClimbing) continue;
                        if (Math.abs(unit.y - roofY) > 1.2) continue;
                        const relX = unit.x - st.x;
                        const relZ = unit.z - st.z;
                        if (Math.abs(relX) > 2.0 || Math.abs(relZ) > 2.0) continue;

                        const localX = cosR * relX - sinR * relZ;
                        const localZ = sinR * relX + cosR * relZ;

                        if (Math.abs(localX) <= 1.15 && Math.abs(localZ) <= 1.35) {
                            const marginX = 0.65;
                            const marginZ = 0.75;
                            let pullX = 0;
                            let pullZ = 0;

                            if (Math.abs(localX) > marginX) {
                                pullX = -Math.sign(localX) * (Math.abs(localX) - marginX);
                            }
                            if (localZ < -marginZ) {
                                pullZ = -(localZ + marginZ);
                            } else if (localZ > marginZ) {
                                // If docked against a wall or actively moving forward onto a target, don't pull back from front
                                const isMovingForward = unit.path && unit.path.length > 0;
                                if (!st.hasAdjacentWall && !isMovingForward) {
                                    pullZ = -(localZ - marginZ);
                                }
                            }

                            if (pullX !== 0 || pullZ !== 0) {
                                const worldPullX = cosR * pullX + sinR * pullZ;
                                const worldPullZ = -sinR * pullX + cosR * pullZ;
                                const isCombat = unit.state === "attacking" || unit.targetEntity;
                                const strength = isCombat ? 0.2 : ((unit.path && unit.path.length > 0) ? 0.5 : 0.8);
                                unit.x += worldPullX * strength * deltaTime;
                                unit.z += worldPullZ * strength * deltaTime;
                                unit.mesh.position.set(unit.x, unit.y, unit.z);
                            }
                        }
                    }
                }
            }
        }
    }
    // 2. Unit-to-Unit Push Separations (Spatial Grid)
    for (let i = 0; i < activeUnits.length; i++) {
        const uA = activeUnits[i];
        if (uA.isSimHidden || uA.state === "dead") continue;
        const cellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((uA.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
        const cellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((uA.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
        for (let oz = -1; oz <= 1; oz++) {
            const cz = cellZ + oz;
            if (cz < 0 || cz >= SPATIAL_HEIGHT) continue;
            for (let ox = -1; ox <= 1; ox++) {
                const cx = cellX + ox;
                if (cx < 0 || cx >= SPATIAL_WIDTH) continue;
                const cellUnits = unitGrid[cz * SPATIAL_WIDTH + cx];
                for (let k = 0; k < cellUnits.length; k++) {
                    const uB = cellUnits[k];
                    // Prevent self-collision and double-processing pairs
                    if (uB.id <= uA.id) continue;
                    if (uB.isSimHidden || uB.state === "dead") continue;
                    if ((uA.weapon === "Assassin" && uB.weapon !== "Assassin") || (uB.weapon === "Assassin" && uA.weapon !== "Assassin")) continue;
                    if (uA.type === "siege_tower" && (!uB.type || !uB.type.startsWith("siege_"))) continue;
                    if (uB.type === "siege_tower" && (!uA.type || !uA.type.startsWith("siege_"))) continue;
                    const cullDist = uA.radius + uB.radius + 0.5;
                    const dx = uB.x - uA.x;
                    if (dx > cullDist || dx < -cullDist) continue; // Quick cull X
                    const dz = uB.z - uA.z;
                    if (dz > cullDist || dz < -cullDist) continue; // Quick cull Z
                    const dy = uB.y - uA.y;
                    const distSq = dx*dx + dz*dz;
                    const minDist = uA.radius + uB.radius;
                    if (distSq < minDist*minDist && Math.abs(dy) < 2.0) {
                        const dist = Math.sqrt(distSq);
                        const overlap = minDist - dist;
                        const isPeasantVsPeasant = (uA.type === "peasant" && uB.type === "peasant" && uA.faction === uB.faction);
                        
                        let pushOverlap = overlap;
                        if (isPeasantVsPeasant) {
                            // Weak pushback for outer region allows squishing in tight spaces but expands naturally
                            if (dist > minDist * 0.5) {
                                pushOverlap = overlap * 0.1;
                            } else {
                                pushOverlap = (minDist * 0.5 - dist) + (minDist * 0.5 * 0.1); 
                            }
                        }

                        // Determine base weights
                        let baseA = getUnitMass(uA, false); // Don't use the old +0.49 seniority bonus
                        let baseB = getUnitMass(uB, false);
                        let weightA = baseA;
                        let weightB = baseB;
                        
                        // Peasant Traffic Flow Logic
                        if (isPeasantVsPeasant) {
                            const aIsAway = window.__peasantAwayStates.has(uA.state);
                            const aIsTowards = window.__peasantTowardsStates.has(uA.state);
                            const bIsAway = window.__peasantAwayStates.has(uB.state);
                            const bIsTowards = window.__peasantTowardsStates.has(uB.state);
                            
                            if (aIsAway && bIsTowards) {
                                weightA *= 100.0; // A flushes B out
                            } else if (bIsAway && aIsTowards) {
                                weightB *= 100.0; // B flushes A out
                            }
                        }

                        // Hybrid Tie-Breaker: Mass-Dominance & Seniority
                        if (uA.state !== "idle" && uA.state !== "wander" && uA.faction === uB.faction && weightA === baseA && weightB === baseB) {
                            const massDiff = Math.abs(baseA - baseB);
                            if (massDiff < 500) {
                                if (baseA > baseB) {
                                    weightA *= 10.0;
                                } else if (baseB > baseA) {
                                    weightB *= 10.0;
                                } else {
                                    weightA *= 10.0; // Exact tie: Fallback to seniority (older unit A wins)
                                }
                            } else {
                                weightA += 0.000001;
                            }
                        } else {
                            weightA += 0.000001;
                        }
                        const totalWeight = weightA + weightB;
                        const ratioA = weightB / totalWeight;
                        const ratioB = weightA / totalWeight;
                        let pushX = (dist > 0 ? (dx / dist) : 1) * pushOverlap; if (!isFinite(pushX)) pushX = 0;
                        let pushZ = (dist > 0 ? (dz / dist) : 0) * pushOverlap; if (!isFinite(pushZ)) pushZ = 0;
                        // Add a tangential slide force using a time-based sine wave to break symmetry and prevent perfect deadlocks
                        // Fast, tiny sway to avoid sliding too far and "dancing"
                        const now = globalGameTime * 12.0; // Faster oscillation (approx 0.5 seconds per full cycle)
                        const slideMult = 0.3 + Math.sin(now + uA.id) * 0.05;
                        const jitterX = Math.cos(now + uB.id * 0.5) * 0.002;
                        const jitterZ = Math.sin(now + uA.id * 0.5) * 0.002;
                        const slideX = -pushZ * slideMult + jitterX;
                        const slideZ = pushX * slideMult + jitterZ;
                        
                        let keepRightX_A = 0, keepRightZ_A = 0;
                        let keepRightX_B = 0, keepRightZ_B = 0;

                        const velAX = uA.x - (uA._frameStartX || uA.x);
                        const velAZ = uA.z - (uA._frameStartZ || uA.z);
                        const magA = Math.hypot(velAX, velAZ);

                        const velBX = uB.x - (uB._frameStartX || uB.x);
                        const velBZ = uB.z - (uB._frameStartZ || uB.z);
                        const magB = Math.hypot(velBX, velBZ);

                        if (magA > 0.001 && magB > 0.001) {
                            const dirAX = velAX / magA, dirAZ = velAZ / magA;
                            const dirBX = velBX / magB, dirBZ = velBZ / magB;
                            const dot = dirAX * dirBX + dirAZ * dirBZ;
                            
                            // Head on or glancing collision
                            if (dot < -0.5) {
                                // Gentle nudge applied sideways
                                let rightForce = overlap * 0.15; 
                                if (isPeasantVsPeasant) {
                                    // Noticeable but capped to prevent aggressive teleport-dancing
                                    rightForce = Math.min(overlap * 0.35, 0.035); 
                                }
                                
                                keepRightX_A = -dirAZ * rightForce;
                                keepRightZ_A = dirAX * rightForce;
                                
                                keepRightX_B = -dirBZ * rightForce;
                                keepRightZ_B = dirBX * rightForce;
                            }
                        }

                        let dxA = -pushX * ratioA + slideX * ratioA + keepRightX_A;
                        let dzA = -pushZ * ratioA + slideZ * ratioA + keepRightZ_A;
                        let dxB = pushX * ratioB - slideX * ratioB + keepRightX_B;
                        let dzB = pushZ * ratioB - slideZ * ratioB + keepRightZ_B;
                        resolveUnitPush(uB, dxB, dzB, deltaTime, window.__activeSiegeTowers, _pushResultScratch);
                        dxB = _pushResultScratch.dx; dzB = _pushResultScratch.dz;
                        dxA -= _pushResultScratch.rejX; dzA -= _pushResultScratch.rejZ;
                        resolveUnitPush(uA, dxA, dzA, deltaTime, window.__activeSiegeTowers, _pushResultScratch);
                        dxA = _pushResultScratch.dx; dzA = _pushResultScratch.dz;
                        dxB -= _pushResultScratch.rejX; dzB -= _pushResultScratch.rejZ;
                        let pAX = uA.x + dxA;
                        let pAZ = uA.z + dzA;
                        let pBX = uB.x + dxB;
                        let pBZ = uB.z + dzB;
                        let floorAY = getFloorHeight(uA, pAX, pAZ).y;
                        let floorBY = getFloorHeight(uB, pBX, pBZ).y;
                        const cTerrainA = getTerrainHeight(uA.x, uA.z);
                        const cTerrainB = getTerrainHeight(uB.x, uB.z);
                        const isElevatedA = uA.y > cTerrainA + 1.0;
                        const isElevatedB = uB.y > cTerrainB + 1.0;
                        const isOnSiegeA = isElevatedA && isUnitOnAnySiegeTower(uA, window.__activeSiegeTowers);
                        const isOnSiegeB = isElevatedB && isUnitOnAnySiegeTower(uB, window.__activeSiegeTowers);

                        let maxJumpDownA = 1.2;
                        if (isElevatedA) {
                            if (isOnSiegeA) {
                                maxJumpDownA = 12.0;
                            } else {
                                const cFloorA = getFloorHeight(uA, uA.x, uA.z);
                                maxJumpDownA = (!cFloorA.onWall) ? 12.0 : 1.2;
                            }
                        }
                        let maxJumpDownB = 1.2;
                        if (isElevatedB) {
                            if (isOnSiegeB) {
                                maxJumpDownB = 12.0;
                            } else {
                                const cFloorB = getFloorHeight(uB, uB.x, uB.z);
                                maxJumpDownB = (!cFloorB.onWall) ? 12.0 : 1.2;
                            }
                        }

                        const isCombatPush = areEnemies(uA.faction, uB.faction);

                        if (floorAY < uA.y - 1.2 && isOnSiegeA) {
                            const damp = isCombatPush ? 0.6 : 0.35;
                            dxA *= damp;
                            dzA *= damp;
                            pAX = uA.x + dxA;
                            pAZ = uA.z + dzA;
                            floorAY = getFloorHeight(uA, pAX, pAZ).y;
                        }
                        if (floorBY < uB.y - 1.2 && isOnSiegeB) {
                            const damp = isCombatPush ? 0.6 : 0.35;
                            dxB *= damp;
                            dzB *= damp;
                            pBX = uB.x + dxB;
                            pBZ = uB.z + dzB;
                            floorBY = getFloorHeight(uB, pBX, pBZ).y;
                        }

                        if (floorAY >= uA.y - maxJumpDownA && floorAY <= uA.y + 1.2) {
                            uA.x = pAX;
                            uA.z = pAZ;
                            if (floorAY >= uA.y - 1.2) {
                                uA.y = floorAY;
                            }
                            uA.mesh.position.set(uA.x, uA.y, uA.z);
                        }
                        if (floorBY >= uB.y - maxJumpDownB && floorBY <= uB.y + 1.2) {
                            uB.x = pBX;
                            uB.z = pBZ;
                            if (floorBY >= uB.y - 1.2) {
                                uB.y = floorBY;
                            }
                            uB.mesh.position.set(uB.x, uB.y, uB.z);
                        }
                    }
                }
            }
        }
    }
    // 1.7 Building collision push
    activeUnits.forEach(unit => {
        if (unit.isSimHidden || unit.state === "dead") return;
        if (unit.weapon === "Assassin") return; // Assassins climb over buildings, so skip circular pushback
        if (unit.y >= 4.5 && window.__activeSiegeTowers && window.__activeSiegeTowers.length > 0) {
            let onTower = false;
            for (let t = 0; t < window.__activeSiegeTowers.length; t++) {
                const st = window.__activeSiegeTowers[t];
                if (st.state !== "dead" && !st.isPlanned && Math.abs(unit.x - st.x) <= 2.0 && Math.abs(unit.z - st.z) <= 2.0) {
                    const roofY = st.y + (st.height || 6.0);
                    if (Math.abs(unit.y - roofY) <= 1.2) {
                        onTower = true;
                        break;
                    }
                }
            }
            if (onTower) return; // Passengers safely aboard 6m tower deck; vehicle handles ground building collisions
        }
        let netPushX = 0, netPushZ = 0;
        let pushCount = 0;
        let inOpenGate = false;
        const uCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((unit.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
        const uCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((unit.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
        __sharedLocalBuildings.clear();
        const localBuildings = __sharedLocalBuildings;
        for(let dx=-1; dx<=1; dx++) {
            for(let dz=-1; dz<=1; dz++) {
                const cx = uCellX + dx;
                const cz = uCellZ + dz;
                if(cx >= 0 && cx < SPATIAL_WIDTH && cz >= 0 && cz < SPATIAL_HEIGHT) {
                    const cB = buildingGrid[cz * SPATIAL_WIDTH + cx];
                    if(cB) for(let i=0; i<cB.length; i++) localBuildings.add(cB[i]);
                }
            }
        }

        if (unit.radius > 0.4) {
            localBuildings.forEach(e => {
                if (((e.type === "gatehouse" && e.isOpen !== false) || e.type === "tower" || e.type === "tower_tile") && Math.hypot(unit.x - e.x, unit.z - e.z) < (unit.radius + 0.2) && unit.y <= e.y + (e.height || 2.0) - 0.8) {
                    inOpenGate = true;
                }
            });
        }
        localBuildings.forEach(b => {
            const bHwX = (b.dimX !== undefined ? b.dimX : ((b.radius || 0.5) * 2)) / 2;
            const bHwZ = (b.dimZ !== undefined ? b.dimZ : ((b.radius || 0.5) * 2)) / 2;
            const extraCull = (unit.type === "king") ? 2.5 : 0.5;
            const cullDistX = bHwX + unit.radius + extraCull;
            const cullDistZ = bHwZ + unit.radius + extraCull;
            const dx = unit.x - b.x;
            if (dx > cullDistX || dx < -cullDistX) return; // Quick cull X
            const dz = unit.z - b.z;
            if (dz > cullDistZ || dz < -cullDistZ) return; // Quick cull Z
            const dist = Math.hypot(dx, dz);
            const isBoxBuilding = (BUILDING_TYPES[b.type] !== undefined || b.type === "tower_tile") && b.type !== "wall_column" && b.type !== "keep" && b.type !== "tower";
            if (b.isPlanned && unit.type === "king" && unit.faction === b.faction) {
                let withinBuildRange = false;
                if (b.type === "gatehouse" || b.type === "wall_column") {
                    const hw = (b.dimX || 1) / 2;
                    const hd = (b.dimZ || 1) / 2;
                    if (unit.x >= b.x - hw - 1.5 && unit.x <= b.x + hw + 1.5 && unit.z >= b.z - hd - 1.5 && unit.z <= b.z + hd + 1.5) {
                        withinBuildRange = true;
                    }
                } else if (isBoxBuilding) {
                    const hw = b.radius || 0.5;
                    const bMinX = b.x - hw;
                    const bMaxX = b.x + hw;
                    const bMinZ = b.z - hw;
                    const bMaxZ = b.z + hw;
                    if (unit.x >= bMinX - 1.5 && unit.x <= bMaxX + 1.5 && unit.z >= bMinZ - 1.5 && unit.z <= bMaxZ + 1.5) {
                        withinBuildRange = true;
                    }
                } else {
                    if (dist < (unit.radius + b.radius) + 1.5) withinBuildRange = true;
                }
                if (withinBuildRange) {
                    let rType = b.material || ((b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp") ? "stone" : "wood");
                    let unassignedCost = (b.resourcesNeededTotal || 0) - (b.resourcesDelivered || 0);
                    let keepDist = 0;
                    const keep = getFactionKeep(b.faction);
                    if (keep) {
                        keepDist = Math.hypot(b.x - keep.x, b.z - keep.z);
                    }
                    const baseRate = 20; // base resources/sec
                    const buildRate = baseRate / Math.max(1.0, keepDist / 15.0);
                    if (b.resourcesNeededTotal > 0) {
                        if (unassignedCost > 0) {
                            const fRes = getFactionResources(b.faction);
                            unit.buildFraction = (unit.buildFraction || 0) + buildRate * deltaTime;
                            let deductInt = Math.floor(unit.buildFraction);
                            if (deductInt > 0) {
                                unit.buildFraction -= deductInt;
                                let toDeduct = Math.min(unassignedCost, fRes[rType], deductInt);
                                if (toDeduct > 0) {
                                    fRes[rType] -= toDeduct;
                                    b.resourcesDelivered += toDeduct;
                                    unassignedCost -= toDeduct;
                                    b.constructionProgress = b.resourcesDelivered / b.resourcesNeededTotal;
                                    b.health = Math.max(1, b.maxHealth * b.constructionProgress);
                                    if (b.mesh && b.type !== "wall_column" && b.type !== "gatehouse") {
                                        b.mesh.scale.y = Math.max(0.1, b.constructionProgress);
                                    }
                                    // Update UI so the player can see resources draining in real-time
                                    if (unit.faction === localFaction) {
                                        window.uiNeedsUpdate = true;
                                    }
                                }
                            }
                        }
                        if (unassignedCost <= 0 && b.constructionProgress >= 1.0) {
                            completeBuilding(b);
                            showStatusLog(b.faction.toUpperCase() + " " + b.type + " constructed by King!");
                        }
                    } else {
                        // Free buildings (e.g. farms) take time based on config scaled by distance
                        const distFactor = Math.max(1.0, keepDist / 15.0);
                        const modifiedBuildTime = (b.buildTime || 10) * distFactor;
                        // King builds free things at 4x peasant speed
                        b.constructionProgress += (deltaTime / modifiedBuildTime) * 4.0;
                        b.health = Math.max(1, b.maxHealth * b.constructionProgress);
                        if (b.mesh && b.type !== "wall_column" && b.type !== "gatehouse") {
                            b.mesh.scale.y = Math.max(0.1, Math.min(1.0, b.constructionProgress));
                        }
                        if (b.constructionProgress >= 1.0) {
                            completeBuilding(b);
                            showStatusLog(b.faction.toUpperCase() + " " + b.type + " constructed by King!");
                        }
                    }
                }
            }
            if (unit.isPhasing) return;
            if (b.type === "wall_column" && inOpenGate) return;
            if (b.type === "tree" && unit.weapon === "Assassin") return;
            if (b.type === "farm" || b.type === "mine") return;
            if (b.type === "tower") return; // Physics handled purely by tower_tile now
            let isColliding = false;
            let pushX = 0;
            let pushZ = 0;
            let overlapDist = 0;
            if (isBoxBuilding) {
                const hwX = (b.dimX !== undefined ? b.dimX : ((b.radius || 0.5) * 2)) / 2;
                const hwZ = (b.dimZ !== undefined ? b.dimZ : ((b.radius || 0.5) * 2)) / 2;
                const ur = unit.radius;
                const absX = Math.abs(unit.x - b.x);
                const absZ = Math.abs(unit.z - b.z);
                if (absX < hwX + ur && absZ < hwZ + ur) {
                    if (absX > hwX && absZ > hwZ) {
                        const cornerDist = Math.hypot(absX - hwX, absZ - hwZ);
                        if (cornerDist < ur) {
                            isColliding = true;
                            overlapDist = ur - cornerDist;
                            const pushDirX = (absX - hwX) / cornerDist;
                            const pushDirZ = (absZ - hwZ) / cornerDist;
                            pushX = pushDirX * overlapDist * Math.sign(unit.x - b.x);
                            pushZ = pushDirZ * overlapDist * Math.sign(unit.z - b.z);
                            // Gentle nudge to glide off the perfect equilibrium of a rounded corner
                            const nX = pushDirX * Math.sign(unit.x - b.x);
                            const nZ = pushDirZ * Math.sign(unit.z - b.z);
                            let tX = -nZ; let tZ = nX;
                            const velX = unit.x - (unit.preMoveX !== undefined ? unit.preMoveX : unit.x);
                            const velZ = unit.z - (unit.preMoveZ !== undefined ? unit.preMoveZ : unit.z);
                            if (velX * tX + velZ * tZ < 0) { tX = -tX; tZ = -tZ; }
                            const nudge = 0.03;
                            pushX += tX * nudge;
                            pushZ += tZ * nudge;
                        }
                    } else {
                        isColliding = true;
                        const distLeft = (hwX + ur) - absX;
                        const distTop = (hwZ + ur) - absZ;
                        if (absZ <= hwZ && absX > hwX) {
                            pushX = distLeft * Math.sign(unit.x - b.x);
                            overlapDist = distLeft;
                        } else if (absX <= hwX && absZ > hwZ) {
                            pushZ = distTop * Math.sign(unit.z - b.z);
                            overlapDist = distTop;
                        } else {
                            if (distLeft < distTop) {
                                pushX = distLeft * Math.sign(unit.x - b.x);
                                overlapDist = distLeft;
                            } else {
                                pushZ = distTop * Math.sign(unit.z - b.z);
                                overlapDist = distTop;
                            }
                        }
                    }
                }
            } else if (b.type === "keep") {
                const ur = unit.radius || 0.1;
                const absX = Math.abs(unit.x - b.x);
                const absZ = Math.abs(unit.z - b.z);
                const maxArm = 2.5;
                const maxCenter = 1.5;
                if (absX < maxArm + ur && absZ < maxArm + ur) {
                    if (absX > maxCenter && absZ > maxCenter) {
                        const cornerDist = Math.hypot(absX - maxCenter, absZ - maxCenter);
                        if (cornerDist < ur) {
                            isColliding = true;
                            overlapDist = ur - cornerDist;
                            const pushDirX = (absX - maxCenter) / cornerDist;
                            const pushDirZ = (absZ - maxCenter) / cornerDist;
                            pushX = pushDirX * overlapDist * Math.sign(unit.x - b.x);
                            pushZ = pushDirZ * overlapDist * Math.sign(unit.z - b.z);
                            // Gentle nudge to glide off the perfect equilibrium of a rounded corner
                            const nX = pushDirX * Math.sign(unit.x - b.x);
                            const nZ = pushDirZ * Math.sign(unit.z - b.z);
                            let tX = -nZ; let tZ = nX;
                            const velX = unit.x - (unit.preMoveX !== undefined ? unit.preMoveX : unit.x);
                            const velZ = unit.z - (unit.preMoveZ !== undefined ? unit.preMoveZ : unit.z);
                            if (velX * tX + velZ * tZ < 0) { tX = -tX; tZ = -tZ; }
                            const nudge = 0.03;
                            pushX += tX * nudge;
                            pushZ += tZ * nudge;
                        }
                    } else {
                        isColliding = true;
                        const dXOuter = maxArm + ur - absX;
                        const dZOuter = maxArm + ur - absZ;
                        const dXInner = (absZ > maxCenter) ? (maxCenter + ur - absX) : 999;
                        const dZInner = (absX > maxCenter) ? (maxCenter + ur - absZ) : 999;
                        let options = [
                            { dir: 'X', val: dXOuter },
                            { dir: 'Z', val: dZOuter }
                        ];
                        if (dXInner > 0 && dXInner !== 999) options.push({ dir: 'X', val: dXInner });
                        if (dZInner > 0 && dZInner !== 999) options.push({ dir: 'Z', val: dZInner });
                        options.sort((a, b) => a.val - b.val);
                        overlapDist = options[0].val;
                        if (options[0].dir === 'X') pushX = overlapDist * Math.sign(unit.x - b.x);
                        if (options[0].dir === 'Z') pushZ = overlapDist * Math.sign(unit.z - b.z);
                    }
                }
            } else {
                const bRadius = (b.radius || 0.5);
                const minDist = unit.radius + bRadius;
                if (dist < minDist) {
                    isColliding = true;
                    overlapDist = minDist - dist;
                    if (dist > 0.01) {
                        const nX = dx / dist;
                        const nZ = dz / dist;
                        pushX = nX * overlapDist;
                        pushZ = nZ * overlapDist;
                        // Gentle nudge to glide off perfect equilibrium
                        let tX = -nZ; let tZ = nX;
                        const velX = unit.x - (unit.preMoveX !== undefined ? unit.preMoveX : unit.x);
                        const velZ = unit.z - (unit.preMoveZ !== undefined ? unit.preMoveZ : unit.z);
                        if (velX * tX + velZ * tZ < 0) { tX = -tX; tZ = -tZ; }
                        // If perfectly still, pick a random side to slide
                        if (velX === 0 && velZ === 0 && GameRNG.sim.next() < 0.5) { tX = -tX; tZ = -tZ; }
                        const nudge = 0.03;
                        pushX += tX * nudge;
                        pushZ += tZ * nudge;
                    }
                }
            }
            if (isColliding) {
                if (b.isPlanned) {
                    if (areEnemies(unit.faction, b.faction) && unit.type !== "tree") {
                        triggerDeath(b, unit);
                        return;
                    } else if (b.resourcesDelivered === 0) {
                        return; // Walk straight through blueprints with no resources
                    }
                }
                const tempRoof = b.y + (b.height || 2.0);
                if (b.type === "gatehouse" && b.isOpen !== false && unit.y <= tempRoof - 0.8) return;
                // Towers allow passage ONLY if the unit is already elevated (on a wall).
                if (b.type === "tower_tile" && unit.y <= tempRoof - 0.8) {
                    if (unit.y > getTerrainHeight(unit.x, unit.z) + 0.5) return;
                    else if (typeof pathGrid !== "undefined") {
                        const unitGX = Math.round(unit.x) + MAP_HALF_W;
                        const unitGZ = Math.round(unit.z) + MAP_HALF_H;
                        if (unitGX >= 0 && unitGX < MAP_WIDTH && unitGZ >= 0 && unitGZ < MAP_HEIGHT) {
                            const unitSurfs = pathGrid[unitGZ * MAP_WIDTH + unitGX];
                            if (unitSurfs && unitSurfs.isWall) return;
                        }
                    }
                }
                if (b.type === "keep" && unit.y < b.y + 0.5) {
                    const angleToUnit = Math.atan2(unit.z - b.z, unit.x - b.x);
                    const bRotY = b.rotationY !== undefined ? b.rotationY : (b.mesh ? b.mesh.rotation.y : 0);
                    const doorAngle = -bRotY;
                    let angleDiff = Math.abs(angleToUnit - doorAngle);
                    if (angleDiff > Math.PI) angleDiff = 2 * Math.PI - angleDiff;
                    if (angleDiff < Math.PI / 4) return; // Allow walking into the door!
                }
                let roof = b.y + (b.height || 2.0);
                if (b.type === "wall_column" && b.blocks) roof = b.y + b.blocks.length;
                if (b.isRamp && b.exactHeight !== undefined) {
                    const dot = (unit.x - b.x) * (b.rampDx || 0) + (unit.z - b.z) * (b.rampDz || 0);
                    const extraH = dot * Math.tan((b.rampSlope || 0) * Math.PI / 180);
                    roof = b.y + b.exactHeight + extraH;
                }
                let maxStep = b.isRamp ? 1.6 : 0.8;
                if ((b.type === "tower_tile" || b.type === "gatehouse") && typeof pathGrid !== "undefined") {
                    const unitGX = Math.round(unit.x) + MAP_HALF_W;
                    const unitGZ = Math.round(unit.z) + MAP_HALF_H;
                    if (unitGX >= 0 && unitGX < MAP_WIDTH && unitGZ >= 0 && unitGZ < MAP_HEIGHT) {
                        const unitSurfs = pathGrid[unitGZ * MAP_WIDTH + unitGX];
                        if (unitSurfs && unitSurfs.isWall) maxStep = 999.0;
                    }
                }
                if (unit.y >= roof - maxStep) {
                    return; // Don't push them off the roof, and allow them to step onto it!
                }
                // Trapped unit failsafe: if deep inside the building, handle escape
                const isWorking = WORKER_STATES.has(unit.state);
                if ((overlapDist > (unit.radius || 0.2) + Math.min(0.8, (b.radius || 1.0) * 0.5) || pushCount >= 2) && !isWorking) {
                    if ((b.type === "wall_column" || b.type === "wall_ramp" || b.type === "gatehouse" || b.type === "keep" || b.type === "tower_tile") && Math.abs(roof - unit.y) <= 1.5) {
                        unit.y = roof;
                    } else {
                        // Find nearest pathable tile
                        let bestDist = Infinity;
                        let bestPt = null;
                        for (let ox = -3; ox <= 3; ox++) {
                            for (let oz = -3; oz <= 3; oz++) {
                                const gx = Math.floor(unit.x + ox + MAP_HALF_W);
                                const gz = Math.floor(unit.z + oz + MAP_HALF_H);
                                if (gx >= 0 && gx < MAP_WIDTH && gz >= 0 && gz < MAP_HEIGHT) {
                                    const idx = gz * MAP_WIDTH + gx;
                                    if (regionGrid[idx] !== 65535 && (!pathGrid[idx] || !(pathGrid[idx].isBuilding && !pathGrid[idx].isWall))) {
                                        const px = gx - MAP_HALF_W + 0.5;
                                        const pz = gz - MAP_HALF_H + 0.5;
                                        // Ensure this tile is ACTUALLY safe from buildings (prevents teleporting back into off-grid gaps)
                                        let isSafe = true;
                                        const cBx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((px + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
                                        const cBz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((pz + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
                                        const safeBuildings = buildingGrid[cBz * SPATIAL_WIDTH + cBx];
                                        if (safeBuildings) {
                                            for (let i = 0; i < safeBuildings.length; i++) {
                                                const bb = safeBuildings[i];
                                                if (Math.hypot(px - bb.x, pz - bb.z) < (bb.radius || 1.0) + (unit.radius || 0.2)) {
                                                    isSafe = false;
                                                    break;
                                                }
                                            }
                                        }
                                        if (isSafe) {
                                            const dist = Math.hypot(unit.x - px, unit.z - pz);
                                            if (dist < bestDist) {
                                                bestDist = dist;
                                                bestPt = { x: px, z: pz };
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if (bestPt) {
                            unit.x = bestPt.x;
                            unit.z = bestPt.z;
                        } else {
                            const escapeDist = (b.radius || 1.0) + (unit.radius || 0.2) + 0.1;
                            let angle = Math.atan2(unit.z - b.z, unit.x - b.x);
                            if (unit.x === b.x && unit.z === b.z) angle = GameRNG.sim.angle();
                            unit.x = b.x + (Math.cos(angle) || 0) * escapeDist;
                            unit.z = b.z + (Math.sin(angle) || 0) * escapeDist;
                        }
                    }
                    if (unit.mesh) unit.mesh.position.set(unit.x, unit.y, unit.z);
                    return;
                }
                // Apply Orthogonal Restitution if squeezed (watermelon seed effect)
                if (pushCount > 0) {
                    const dot = (netPushX * pushX) + (netPushZ * pushZ);
                    if (dot < -0.001) {
                        const originalPushX = pushX;
                        // Cycle squirt directions based on unit ID and time period (120 frames = 2.0s)
                        // This ensures they persistently slide out of long cracks, but if they slide into a dead-end T-junction,
                        // they will eventually turn around and slide back out the way they came!
                        const period = Math.floor(gameFrameCount / 120);
                        const seed = period * 1337 + (unit.id || 0);
                        const dir = (seed % 2 === 0) ? 1 : -1;
                        pushX += -pushZ * 0.5 * dir;
                        pushZ += originalPushX * 0.5 * dir;
                    }
                }
                netPushX += pushX;
                netPushZ += pushZ;
                pushCount++;
                const nextX = unit.x + pushX;
                const nextZ = unit.z + pushZ;
                const floorData = getFloorHeight(unit, nextX, nextZ);
                const dy = floorData.y - unit.y;
                unit.x = nextX;
                unit.z = nextZ;
                if (dy <= 1.6 || Math.atan2(dy, overlapDist) * (180/Math.PI) <= 45) {
                    unit.y = floorData.y;
                }
                unit.mesh.position.set(unit.x, unit.y, unit.z);
            }
        });
    });
    // 4. Stuck Detection & Re-pathing (Removed due to high-FPS teleport bug. Primary delta-time stuck detection handles repaths perfectly)
    activeUnits.forEach(unit => {
        if (!unit.mesh || unit.state === "dead") return;

        // Always apply gravity even if X/Z didn't change so stuck units can fall!
        const finalFloorData = getFloorHeight(unit, unit.x, unit.z);
        const finalFloorY = finalFloorData.y;
        const isAssassin = unit.weapon === "Assassin";
        let isTowerWallJumpSnap = false; // Obsolete hack removed
        if (unit.y > finalFloorY && !unit.isClimbing) {
            if (unit.path && unit.path.length > 0 && Math.abs(unit.y - finalFloorY) > 2.0) {
                if (finalFloorData.onWall || Math.abs(unit.y - finalFloorY) > 12.0) {
                    unit.path = null;
                    unit.pathCooldown = 0;
                }
            }
            if (isAssassin || isTowerWallJumpSnap) {
                unit.y = finalFloorY;
            } else {
                unit.y = Math.max(finalFloorY, unit.y - 15.0 * deltaTime);
            }
            unit.mesh.position.set(unit.x, unit.y, unit.z);
        } else if (unit.y < finalFloorY && finalFloorY - unit.y <= ((isAssassin || isTowerWallJumpSnap) ? 999.0 : 1.2)) {
            unit.y = finalFloorY;
            unit.mesh.position.set(unit.x, unit.y, unit.z);
        } else if (unit.x !== unit._frameStartX || unit.z !== unit._frameStartZ) {
            unit.mesh.position.set(unit.x, unit.y, unit.z);
        }
        if (isAssassin && Math.abs(unit.y - unit._frameStartY) > 1.0) {
            spawnAssassinSmoke(unit, unit._frameStartX, unit._frameStartY, unit._frameStartZ);
        }
        unit.preMoveX = undefined;
        unit.preMoveZ = undefined;
    });
    updateSiegeTowersPathing(false);
}
function getPredictedTargetPosition(target, timeSeconds = 10.0) {
    let px = target.x;
    let pz = target.z;
    if (target.targetPosition && target.speed > 0) {
        const dx = target.targetPosition.x - target.x;
        const dz = target.targetPosition.z - target.z;
        const d = Math.hypot(dx, dz);
        if (d > 0) {
            const moveDist = Math.min(d, target.speed * timeSeconds);
            px += (dx / d) * moveDist;
            pz += (dz / d) * moveDist;
        }
    }
    return new THREE.Vector3(px, getTerrainHeight(px, pz), pz);
}
