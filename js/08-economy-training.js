// --- HARVESTING & WORKER SYSTEM LOOPS ---
function processSoldierQueue(activePeasants) {
    const factions = getActiveFactions();
    factions.forEach(faction => {
        const sq = soldierTrainingQueue[faction];
        if (!sq || sq.length === 0) return;
        let idlePeasants = activePeasants.filter(p => p.faction === faction && (p.state === "wander" || p.state === "going_home" || p.state === "idle"));
        if (idlePeasants.length === 0) {
            idlePeasants = activePeasants.filter(p => p.faction === faction && p.state === "repairing");
        }
        if (idlePeasants.length === 0) return;
        while (sq && sq.length > 0 && idlePeasants.length > 0) {
            const order = sq[0];
            const b = getEntityById(order.barracksId);
            if (b && b.state !== "dead") {
                let bestDist = Infinity;
                let bestIdx = -1;
                for (let i = 0; i < idlePeasants.length; i++) {
                    const p = idlePeasants[i];
                    const dist = Math.hypot(p.x - b.x, p.z - b.z);
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestIdx = i;
                    }
                }
                const p = idlePeasants.splice(bestIdx, 1)[0];
                if (p.state === "repairing") {
                    p.workerBuilding = null;
                    p.repairFraction = 0;
                }
                sq.shift();
                p.state = "training";
                p.targetBarracks = b;
                p.trainingConfig = { weapon: order.weapon, armors: order.armors, hasHorse: order.hasHorse, goldCost: order.goldCost || 0 };
                p.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
            } else {
                sq.shift();
                if (isEconomyFaction(faction)) {
                    const refundGold = order.goldCost || 0;
                    getFactionResources(faction).gold += refundGold;
                    if (refundGold > 0 && window.MatchStats) window.MatchStats.recordGoldRefunded(faction, "training", refundGold);
                }
            }
        }
        if (faction === localFaction) updateBarracksQueueUI();
    });
}
function convertPeasantToSiegeUnit(peasant, shop) {
    const config = peasant.trainingConfig;
    if (!config) return;
    const sq = siegeTrainingQueue[peasant.faction];
    if (!sq) return;
    const qIndex = sq.findIndex(q => q.shopId === shop.id && q.type === config.type);
    if (qIndex === -1) {
        peasant.state = "wander";
        peasant.targetSiegeShop = null;
        peasant.trainingConfig = null;
        return;
    }
    const order = sq[qIndex];
    order.peasantsGathered++;
    peasant.state = "siege_waiting";
    setEntitySimHidden(peasant, true);
    if (order.peasantsGathered >= order.peasantsNeeded) {
        // Spawn siege unit OUTSIDE the shop to avoid collision ejection
        const siegeTypeKey = order.type === "SiegeTower" ? "siege_tower" : ("siege_" + order.type.toLowerCase());
        const siegeStats = BASE_STATS[siegeTypeKey];
        const unitRadius = siegeStats ? siegeStats.radius : 1.0;
        const shopHW = (shop.dimX !== undefined ? shop.dimX : ((shop.radius || 0.5) * 2)) / 2;
        const shopHZ = (shop.dimZ !== undefined ? shop.dimZ : ((shop.radius || 0.5) * 2)) / 2;
        const clearance = 0.3; // Small gap so they don't touch the building
        let spawnX = shop.x + shopHW + unitRadius + clearance; // Default Right fallback
        let spawnZ = shop.z;
        let validSideFound = false;
        const testOffsets = [
            { dx: shopHW + unitRadius + clearance, dz: 0 }, // Right
            { dx: -shopHW - unitRadius - clearance, dz: 0 }, // Left
            { dx: 0, dz: shopHZ + unitRadius + clearance }, // Front
            { dx: 0, dz: -shopHZ - unitRadius - clearance }  // Back
        ];
        // Find immediate adjacent space
        for (let off of testOffsets) {
            const tx = shop.x + off.dx;
            const tz = shop.z + off.dz;
            const gx = Math.floor(tx) + MAP_HALF_W;
            const gz = Math.floor(tz) + MAP_HALF_H;
            if (gx >= 0 && gx < MAP_WIDTH && gz >= 0 && gz < MAP_HEIGHT) {
                const idx = gz * MAP_WIDTH + gx;
                if (!pathGrid[idx]) {
                    spawnX = tx;
                    spawnZ = tz;
                    validSideFound = true;
                    break;
                }
            }
        }
        // If all 4 adjacent sides are blocked, spiral search up to 6 tiles away
        if (!validSideFound) {
            let spiralFound = false;
            let bestDist = Infinity;
            for (let r = 2; r <= 6; r++) {
                for (let ox = -r; ox <= r; ox++) {
                    for (let oz = -r; oz <= r; oz++) {
                        if (Math.abs(ox) !== r && Math.abs(oz) !== r) continue;
                        const gx = Math.floor(shop.x + ox) + MAP_HALF_W;
                        const gz = Math.floor(shop.z + oz) + MAP_HALF_H;
                        if (gx >= 1 && gx < MAP_MAX_X && gz >= 1 && gz < MAP_MAX_Z) {
                            let spaceClear = true;
                            // Check a 2x2 area to ensure it fits the siege unit
                            for (let cx = 0; cx <= 1; cx++) {
                                for (let cz = 0; cz <= 1; cz++) {
                                    const cidx = (gz + cz) * MAP_WIDTH + (gx + cx);
                                    if (pathGrid[cidx]) {
                                        spaceClear = false;
                                        break;
                                    }
                                }
                                if (!spaceClear) break;
                            }
                            if (spaceClear) {
                                const px = gx - MAP_HALF_W + 0.5;
                                const pz = gz - MAP_HALF_H + 0.5;
                                const distSq = ox*ox + oz*oz;
                                if (distSq < bestDist) {
                                    bestDist = distSq;
                                    spawnX = px;
                                    spawnZ = pz;
                                    spiralFound = true;
                                }
                            }
                        }
                    }
                }
                if (spiralFound) break;
            }
            if (!spiralFound) {
                // Utterly blocked. Refund and abort!
                if (isEconomyFaction(shop.faction)) {
                    const fRes = getFactionResources(shop.faction);
                    const refundCost = SIEGE_UNIT_COSTS[order.type] || { gold: 0, wood: 0, iron: 0 };
                    fRes.gold += refundCost.gold;
                    if (refundCost.gold > 0 && window.MatchStats) window.MatchStats.recordGoldRefunded(shop.faction, "training", refundCost.gold);
                    fRes.wood += refundCost.wood;
                    fRes.iron += refundCost.iron;
                    if (shop.faction === localFaction) {
                        showStatusLog("No space to spawn " + order.type + "! Resources refunded.", "#ff4444");
                    }
                }
                // Return peasants to wander, put them on the roof of the shop
                entities.forEach(e => {
                    if (e.type === "peasant" && e.state === "siege_waiting" && e.targetSiegeShop === shop && e.trainingConfig && e.trainingConfig.type === config.type) {
                        e.state = "wander";
                        e.targetSiegeShop = null;
                        e.trainingConfig = null;
                        setEntitySimHidden(e, false);
                        e.y = shop.y + (shop.height || 2.0); // Safe fallback
                    }
                });
                sq.splice(qIndex, 1);
                if (shop.faction === localFaction) updateSiegeShopQueueUI();
                return;
            }
        }
        const spawnY = getTerrainHeight(spawnX, spawnZ);
        let siegeTypeStr = order.type === "SiegeTower" ? "siege_tower" : ("siege_" + order.type.toLowerCase());
        let siegeEnt = createEntity(siegeTypeStr, shop.faction, spawnX, spawnZ);
        if (window.MatchStats) window.MatchStats.recordUnitTrained(shop.faction, "siege");
        if (shop.faction === localFaction && typeof playSfxAt === "function") {
            playSfxAt("siege_trained", spawnX, spawnZ);
        }
        if (order.type === "Ballista" || order.type === "Catapult" || order.type === "Trebuchet" || order.type === "Ram" || order.type === "Mangonel") {
            siegeEnt.weapon = order.type;
        } else if (order.type === "SiegeTower") {
            siegeEnt.weapon = "Siege Tower";
        }
        siegeEnt.homeBuildings = []; // Track population cost
        sq.splice(qIndex, 1);
        if (shop.faction === localFaction) updateSiegeShopQueueUI();
        let pilotsConverted = 0;
        entities.forEach(e => {
            if (pilotsConverted < order.peasantsNeeded && e.type === "peasant" && e.state === "siege_waiting" && e.targetSiegeShop === shop && e.trainingConfig && e.trainingConfig.type === config.type) {
                e.state = "siege_pilot";
                setEntitySimHidden(e, true);
                e.targetEntity = null;
                e.targetPosition = null;
                e.path = null;
                if (!siegeEnt.pilots) siegeEnt.pilots = [];
                siegeEnt.pilots.push(e);
                if (e.mesh) {
                    scene.remove(e.mesh);
                    disposeHierarchy(e.mesh);
                    e.mesh = null;
                }
                if (e.healthBar) {
                    scene.remove(e.healthBar);
                    if (e.healthBar.material) {
                        if (e.healthBar.material.map) e.healthBar.material.map.dispose();
                        e.healthBar.material.dispose();
                    }
                    if (e.healthTexture) e.healthTexture.dispose();
                    e.healthBar = null;
                }
                pilotsConverted++;
            }
        });
        
        if (shop.rallyCommand) {
            siegeEnt.targetPosition = shop.rallyCommand.targetPosition.clone();
            siegeEnt.state = shop.rallyCommand.state;
            if (siegeEnt.state === "fightmove") {
                siegeEnt.fightMoveDestination = siegeEnt.targetPosition.clone();
            }
            if (siegeEnt.state === "help") {
                siegeEnt.helpTarget = siegeEnt.targetPosition.clone();
                siegeEnt.savedHelpTarget = siegeEnt.targetPosition.clone();
            }
            siegeEnt.targetEntity = shop.rallyCommand.targetEntity || null;
            siegeEnt.isExplicitAttack = (siegeEnt.state === "fightmove" && siegeEnt.targetEntity);
        } else if (shop.rallyPoint) {
            siegeEnt.targetPosition = shop.rallyPoint.clone();
            siegeEnt.state = "moving";
        }
        
        if (siegeEnt.faction === localFaction) window.uiNeedsUpdate = true;
    }
}
function processSiegeQueue(activePeasants) {
    const factions = getActiveFactions();
    factions.forEach(faction => {
        const sq = siegeTrainingQueue[faction];
        if (!sq || sq.length === 0) return;
        let idlePeasants = activePeasants.filter(p => p.faction === faction && (p.state === "wander" || p.state === "going_home" || p.state === "idle"));
        if (idlePeasants.length === 0) {
            idlePeasants = activePeasants.filter(p => p.faction === faction && p.state === "repairing");
        }
        if (idlePeasants.length === 0) return;
        for (let i = 0; i < sq.length; i++) {
            if (idlePeasants.length === 0) break;
            const order = sq[i];
            const b = getEntityById(order.shopId);
            if (b && b.state !== "dead") {
                while (idlePeasants.length > 0 && (order.peasantsDispatched || 0) < order.peasantsNeeded) {
                    let bestDist = Infinity;
                    let bestIdx = -1;
                    for (let j = 0; j < idlePeasants.length; j++) {
                        const p = idlePeasants[j];
                        const dist = Math.hypot(p.x - b.x, p.z - b.z);
                        if (dist < bestDist) {
                            bestDist = dist;
                            bestIdx = j;
                        }
                    }
                    const p = idlePeasants.splice(bestIdx, 1)[0];
                    if (p.state === "repairing") {
                        p.workerBuilding = null;
                        p.repairFraction = 0;
                    }
                    p.state = "siege_training";
                    p.targetSiegeShop = b;
                    p.trainingConfig = { type: order.type };
                    p.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                    if (order.peasantsDispatched === undefined) order.peasantsDispatched = 0;
                    order.peasantsDispatched++;
                }
            } else {
                sq.splice(i, 1);
                i--;
            }
        }
    });
}
function processConstructionQueue(activePeasants, keeps, filterFn = null) {
    const factions = getActiveFactions();
    factions.forEach(faction => {
        let idlePeasants = activePeasants.filter(p => p.faction === faction && (p.state === "wander" || p.state === "going_home" || p.state === "idle"));
        if (idlePeasants.length === 0) {
            idlePeasants = activePeasants.filter(p => p.faction === faction && p.state === "repairing");
        }
        if (idlePeasants.length === 0) return;
        const plannedSrc = (window.__gameStateCache && window.__gameStateCache._tick === simTick)
            ? window.__gameStateCache.plannedBuildings
            : entities;
        const planned = [];
        for (let i = 0; i < plannedSrc.length; i++) {
            const e = plannedSrc[i];
            if (e.faction === faction && e.isPlanned && e.state !== "dead" && !e.isUnreachable && !e.isZzz && e.type !== "tower_tile" && (!filterFn || filterFn(e))) {
                planned.push(e);
            }
        }
        if (planned.length === 0) return;
        let needsWork = [];
        let currentlyCarriedMap = buildCarriedMap(faction);
        planned.forEach(b => {
            let currentlyCarried = currentlyCarriedMap.get(b) || 0;
            let unassignedCost = b.resourcesNeededTotal - b.resourcesDelivered - currentlyCarried;
            if (unassignedCost > 0 || (b.resourcesNeededTotal === 0 && b.constructionProgress < 1.0)) {
                needsWork.push({ b: b, unassignedCost: unassignedCost > 0 ? unassignedCost : 1 });
            }
        });
        if (needsWork.length === 0) return;
        const keep = keeps.find(k => k.faction === faction && !k.isPlanned);
        if (keep && needsWork.length > 1) {
            for (let i = 0; i < needsWork.length; i++) {
                const nb = needsWork[i].b;
                if (nb.type === "wall_column") {
                    nb._qSortRDist = Math.round(Math.hypot(nb.x - keep.x, nb.z - keep.z));
                    nb._qSortAng = Math.atan2(nb.z - keep.z, nb.x - keep.x);
                }
            }
        }
        needsWork.sort((a, b) => {
            const getCat = (e) => {
                if (e.type === "house") return 20; // Highest priority
                if (e.type === "barracks" || e.type === "siegeshop" || e.type === "stables") return 15; // 2nd highest
                // Other economic buildings are default priority (10)
                if (e.type === "gatehouse") return 4; // Lowest priority
                if (e.type === "wall_ramp") return 3;
                if (e.type === "tower" || e.type === "tower_tile") return 2;
                if (e.type === "wall_column") return 1;
                return 10;
            };
            const cA = getCat(a.b);
            const cB = getCat(b.b);
            if (cA !== cB) return cB - cA;
            if (a.b.type === "wall_column" && b.b.type === "wall_column" && keep) {
                if (a.b._qSortRDist !== b.b._qSortRDist) return b.b._qSortRDist - a.b._qSortRDist;
                return a.b._qSortAng - b.b._qSortAng;
            }
            const idxA = a.b.commandIndex || 0;
            const idxB = b.b.commandIndex || 0;
            if (idxA !== idxB) return idxA - idxB;
            if (a.b.type === "wall_ramp" && b.b.type === "wall_ramp") {
                const hA = a.b.height || 0;
                const hB = b.b.height || 0;
                return hB - hA;
            }
            return 0;
        });
        const stoneWallTasks = [];
        const woodWallTasks = [];
        for (let ni = 0; ni < needsWork.length; ni++) {
            const nw = needsWork[ni];
            if (nw.unassignedCost > 0 && (nw.b.type === "wall_column" || nw.b.type === "gatehouse" || nw.b.type === "wall_ramp")) {
                const nwType = nw.b.material || "stone";
                if (nwType === "stone") stoneWallTasks.push(nw);
                else woodWallTasks.push(nw);
            }
        }
        for (let task of needsWork) {
            if (idlePeasants.length === 0) break;
            let b = task.b;
            let unassigned = task.unassignedCost;
            if (unassigned <= 0) continue;
            let rType = b.material || ((b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp") ? "stone" : "wood");
            let nearbyWallTasks = null;
            if (b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp") {
                nearbyWallTasks = (rType === "stone") ? stoneWallTasks : woodWallTasks;
            }
            while (unassigned > 0 && idlePeasants.length > 0) {
                let bestDist = Infinity;
                let bestIdx = -1;
                for (let i = 0; i < idlePeasants.length; i++) {
                    const dist = Math.hypot(idlePeasants[i].x - b.x, idlePeasants[i].z - b.z);
                    if (dist < bestDist) {
                        bestDist = dist;
                        bestIdx = i;
                    }
                }
                let p = idlePeasants.splice(bestIdx, 1)[0];
                if (p.state === "repairing") {
                    p.workerBuilding = null;
                    p.repairFraction = 0;
                }
                let availablePayload = (p.payloadAmount > 0 && p.payloadResource === rType) ? p.payloadAmount : 0;
                let fetchAmount = 0;
                let payloadUsed = 0;
                if (b.type === "wall_column" || b.type === "gatehouse" || b.type === "wall_ramp") {
                    for (let wTask of nearbyWallTasks) {
                        if (wTask.unassignedCost > 0) {
                            let totalCapacity = 20 - fetchAmount - payloadUsed;
                            if (totalCapacity <= 0) break;
                            let toTake = Math.min(totalCapacity, wTask.unassignedCost);
                            if (toTake > 0) {
                                let pUse = Math.min(toTake, availablePayload - payloadUsed);
                                payloadUsed += pUse;
                                wTask.unassignedCost -= pUse;
                                let fUse = toTake - pUse;
                                if (fUse > 0) {
                                    fetchAmount += fUse;
                                    wTask.unassignedCost -= fUse;
                                }
                            }
                        }
                    }
                    unassigned = task.unassignedCost;
                    if (fetchAmount === 0 && payloadUsed === 0) {
                        idlePeasants.push(p);
                        continue;
                    }
                } else {
                    let totalCapacity = Math.min(20, unassigned);
                    payloadUsed = Math.min(totalCapacity, availablePayload);
                    unassigned -= payloadUsed;
                    fetchAmount = totalCapacity - payloadUsed;
                    if (fetchAmount > 0) {
                        unassigned -= fetchAmount;
                    }
                    if (fetchAmount === 0 && payloadUsed === 0) {
                        idlePeasants.push(p);
                        continue;
                    }
                }
                if (fetchAmount > 0) {
                    p.state = "constructing_fetching";
                    p.intendedFetchAmount = fetchAmount;
                } else {
                    p.state = "constructing_delivering";
                    p.intendedFetchAmount = 0;
                }
                p.payloadResource = rType;
                p.workerBuilding = b;
                unassigned -= (fetchAmount + payloadUsed);
                if (p.state === "constructing_delivering") {
                    p.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                } else {
                    if (keep) {
                        p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                    } else {
                        p.state = "wander";
                        unassigned = 0;
                        idlePeasants.push(p);
                    }
                }
            }
        }
    });
}
function isFactionAtMaxHousing(faction) {
    const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
    const keepEnt = (gsc && gsc.keeps) ? gsc.keeps[faction] : getFactionKeep(faction);
    const completedHouses = (gsc && gsc.houses && gsc.houses[faction])
        ? gsc.houses[faction]
        : entities.filter(e => e.type === "house" && e.faction === faction && !e.isPlanned && e.state !== "dead");
    const housingCap = ((keepEnt && keepEnt.state !== "dead" && !keepEnt.isPlanned) ? BUILDING_TYPES.keep.peasantCap : 0) +
        (completedHouses.length * BUILDING_TYPES.house.peasantCap);
    if (housingCap <= 0) return false;
    let currentPop = 0;
    for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e.faction !== faction || e.state === "dead" || e.isDead) continue;
        if (e.homeBuilding) currentPop++;
        if (e.homeBuildings) currentPop += e.homeBuildings.length;
    }
    return currentPop >= housingCap;
}

function tryReassignToPlannedHouseAtKeep(worker, keep, activePeasants) {
    if (!worker || !keep || keep.state === "dead" || keep.isPlanned) return false;
    const faction = worker.faction;
    if (!isEconomyFaction(faction)) return false;
    if (!isFactionAtMaxHousing(faction)) return false;

    for (let i = 0; i < activePeasants.length; i++) {
        const p = activePeasants[i];
        if (p === worker || p.faction !== faction || p.isDead || p.state === "dead") continue;
        if (p.state === "wander" || p.state === "going_home" || p.state === "idle" || p.state === "repairing") {
            return false;
        }
    }

    const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
    const plannedSrc = gsc ? gsc.plannedBuildings : entities;
    const plannedHouses = [];
    for (let i = 0; i < plannedSrc.length; i++) {
        const e = plannedSrc[i];
        if (e.faction === faction && e.type === "house" && e.isPlanned && e.state !== "dead" && !e.isUnreachable && !e.isZzz) {
            plannedHouses.push(e);
        }
    }
    if (plannedHouses.length === 0) return false;

    plannedHouses.sort((a, b) => ((a.commandIndex || 0) - (b.commandIndex || 0)) || (a.id - b.id));
    const fRes = getFactionResources(faction);

    let chosenHouse = null;
    let chosenResType = "wood";
    let chosenUnassigned = 0;
    for (let i = 0; i < plannedHouses.length; i++) {
        const h = plannedHouses[i];
        let carried = 0;
        let hasAssignedBuilder = false;
        for (let j = 0; j < activePeasants.length; j++) {
            const p = activePeasants[j];
            if (p.faction !== faction || p.isDead || p.state === "dead") continue;
            if ((p.state === "constructing_fetching" || p.state === "constructing_delivering") && p.workerBuilding === h) {
                carried += (p.payloadAmount || 0) + (p.intendedFetchAmount || 0);
                hasAssignedBuilder = true;
            }
        }
        const rType = h.material || "wood";
        if (h.resourcesNeededTotal > 0) {
            const unassignedCost = h.resourcesNeededTotal - (h.resourcesDelivered || 0) - carried;
            if (unassignedCost > 0 && (fRes[rType] || 0) > 0) {
                chosenHouse = h;
                chosenResType = rType;
                chosenUnassigned = unassignedCost;
                break;
            }
        } else if (h.constructionProgress < 1.0 && !hasAssignedBuilder) {
            chosenHouse = h;
            chosenResType = rType;
            chosenUnassigned = 0;
            break;
        }
    }
    if (!chosenHouse) return false;

    let take = 0;
    if (chosenHouse.resourcesNeededTotal > 0) {
        take = Math.min(20, chosenUnassigned, fRes[chosenResType] || 0);
        if (take <= 0) return false;
        fRes[chosenResType] -= take;
    }

    if (worker.isWagon) {
        revertWagonToPeasant(worker, true);
    }
    worker.workerBuilding = chosenHouse;
    worker.targetBuilding = null;
    worker.targetTree = null;
    worker.workTimer = 0;
    worker.cooldownTimer = 0;
    worker.craftedItem = null;
    worker.carriedItem = null;
    worker.payloadAmount = take;
    worker.payloadResource = chosenResType;
    worker.intendedFetchAmount = 0;
    worker.state = "constructing_delivering";
    worker.targetPosition = new THREE.Vector3(chosenHouse.x, getTerrainHeight(chosenHouse.x, chosenHouse.z), chosenHouse.z);
    worker.path = null;
    worker.pathCooldown = 0;
    setEntitySimHidden(worker, false);
    updateUI();
    return true;
}

function updateEconomyWorkers(deltaTime, activeUnits, buildings) {
    const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
    const keeps = gsc
        ? getActiveFactions().map(f => gsc.keeps ? gsc.keeps[f] : getFactionKeep(f)).filter(k => k && !k.isPlanned && k.state !== "dead")
        : buildings.filter(e => e.type === "keep" && !e.isPlanned);
    const activePeasants = activeUnits.filter(e => e.type === "peasant");
    
    const workersByBuilding = new Map();
    activePeasants.forEach(p => {
        if (p.workerBuilding) {
            if (!workersByBuilding.has(p.workerBuilding)) workersByBuilding.set(p.workerBuilding, []);
            workersByBuilding.get(p.workerBuilding).push(p);
        }
    });
    activePeasants.forEach(p => {
        if (p.isWagon) {
            const wagonTotal = sumObjectValues(p.wagon);
            const loadhouseInvalid = !p.workerBuilding || p.workerBuilding.state === "dead" || p.workerBuilding.isZzz ||
                (p.originLoadhouse && (p.originLoadhouse.state === "dead" || p.originLoadhouse.isZzz));
            if (p.state === "wander" || p.state === "idle") {
                if (wagonTotal === 0 || loadhouseInvalid) {
                    revertWagonToPeasant(p, true);
                } else {
                    let hasKeepGoods = false;
                    for (let key in p.wagon) {
                        if (["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(key) && p.wagon[key] > 0) hasKeepGoods = true;
                    }
                    p.state = "wagon_delivering";
                    p.deliveryPhase = hasKeepGoods ? 0 : 1;
                    if (p.deliveryPhase === 0) {
                        const keep = keeps.find(k => k.faction === p.faction);
                        if (keep) p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                        else p.deliveryPhase = 1;
                    }
                    if (p.deliveryPhase === 1) {
                        const barracks = findNearestBarracks(p.x, p.z, p.faction);
                        const dest = barracks || keeps.find(k => k.faction === p.faction);
                        if (dest) p.targetPosition = new THREE.Vector3(dest.x, getTerrainHeight(dest.x, dest.z), dest.z);
                        else revertWagonToPeasant(p, true);
                    }
                }
            } else if (p.state === "wagon_delivering") {
                if (p.deliveryPhase === 0) {
                    const keep = keeps.find(k => k.faction === p.faction);
                    if (keep && Math.hypot(keep.x - p.x, keep.z - p.z) <= 6.0) {
                        ["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].forEach(res => {
                            if (p.wagon && p.wagon[res] > 0) {
                                if (isEconomyFaction(p.faction)) getFactionResources(p.faction)[res] += p.wagon[res];
                                spawnFloatingText("+" + p.wagon[res] + " " + res.toUpperCase(), keep.x, keep.y + 4.0, keep.z, 0xffffff);
                                p.wagon[res] = 0;
                            }
                        });
                        let hasRemainingBarracks = false;
                        if (p.wagon) {
                            for (let k in p.wagon) {
                                if (p.wagon[k] > 0) hasRemainingBarracks = true;
                            }
                        }
                        if (hasRemainingBarracks) {
                            p.deliveryPhase = 1;
                            const barracks = findNearestBarracks(p.x, p.z, p.faction);
                            const dest = barracks || keep;
                            if (dest) p.targetPosition = new THREE.Vector3(dest.x, getTerrainHeight(dest.x, dest.z), dest.z);
                        } else {
                            if (loadhouseInvalid) {
                                revertWagonToPeasant(p, true);
                                tryReassignToPlannedHouseAtKeep(p, keep, activePeasants);
                            } else if (!tryReassignToPlannedHouseAtKeep(p, keep, activePeasants)) {
                                p.deliveryPhase = 2;
                                p.targetPosition = new THREE.Vector3(p.workerBuilding.x, getTerrainHeight(p.workerBuilding.x, p.workerBuilding.z), p.workerBuilding.z);
                            }
                        }
                    }
                } else if (p.deliveryPhase === 1) {
                    const barracks = findNearestBarracks(p.x, p.z, p.faction);
                    const dest = barracks || keeps.find(k => k.faction === p.faction);
                    if (dest && Math.hypot(dest.x - p.x, dest.z - p.z) <= 6.0) {
                        if (p.wagon) {
                            for (let key in p.wagon) {
                                if (p.wagon[key] > 0) {
                                    if (dest.inventory) dest.inventory[key] = (dest.inventory[key] || 0) + p.wagon[key];
                                    spawnFloatingText("+" + p.wagon[key] + " " + key, dest.x, dest.y + 3.0, dest.z, 0xffffff);
                                    p.wagon[key] = 0;
                                }
                            }
                        }
                        if (loadhouseInvalid) {
                            revertWagonToPeasant(p, true);
                        } else {
                            p.deliveryPhase = 2;
                            p.targetPosition = new THREE.Vector3(p.workerBuilding.x, getTerrainHeight(p.workerBuilding.x, p.workerBuilding.z), p.workerBuilding.z);
                        }
                    }
                } else if (p.deliveryPhase === 2) {
                    if (loadhouseInvalid) {
                        revertWagonToPeasant(p, true);
                    } else {
                        p.targetPosition = new THREE.Vector3(p.workerBuilding.x, getTerrainHeight(p.workerBuilding.x, p.workerBuilding.z), p.workerBuilding.z);
                        if (!p.meshSwappedEmpty) {
                            p.meshSwappedEmpty = true;
                            if (p.mesh) {
                                if (p.selectionRing) p.mesh.remove(p.selectionRing);
                                scene.remove(p.mesh);
                                disposeHierarchy(p.mesh);
                            }
                            p.mesh = buildWagonMesh(false, p.faction, p);
                            if (p.selectionRing) p.mesh.add(p.selectionRing);
                            scene.add(p.mesh);
                        }
                        const dist = Math.hypot(p.workerBuilding.x - p.x, p.workerBuilding.z - p.z);
                        if (dist <= (p.workerBuilding.radius || 3.0) + 2.0) {
                            revertWagonToPeasant(p, false);
                            p.state = "loadhouse_worker";
                        }
                    }
                }
            } else {
                revertWagonToPeasant(p, true);
            }
        } else if ((p.state === "wander" || p.state === "idle") && (p.payloadAmount > 0 || p.craftedItem || p.disbandGoods)) {
            p.state = "returning_payload";
            if (p.disbandGoods) {
                const b = findNearestBarracks(p.x, p.z, p.faction);
                if (b) {
                    p.targetBuilding = b;
                    p.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                } else {
                    const keep = keeps.find(k => k.faction === p.faction);
                    if (keep) p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                }
            } else if (p.craftedItem) {
                const isLuxuryCraft = ["Premium Food", "Brew", "Furniture", "Gem", "Fine Wares"].includes(p.craftedItem);
                const targetDrop = (isLuxuryCraft ? findNearestDropoff(p.x, p.z, p.faction) : findNearestMilitaryDropoff(p.x, p.z, p.faction)) || keeps.find(k => k.faction === p.faction);
                if (targetDrop) {
                    p.targetBuilding = targetDrop;
                    p.targetPosition = new THREE.Vector3(targetDrop.x, getTerrainHeight(targetDrop.x, targetDrop.z), targetDrop.z);
                }
            } else if (p.payloadResource) {
                const keep = keeps.find(k => k.faction === p.faction);
                if (keep) {
                    p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                } else {
                    p.payloadAmount = 0;
                }
            }
        }
    });
    function popNearestIdlePeasant(pool, x, z) {
        let bestDist = Infinity;
        let bestIdx = -1;
        const hasTrulyIdle = pool.some(p => p.state === "wander" || p.state === "going_home" || p.state === "idle");
        for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            if (hasTrulyIdle && p.state === "repairing") continue;
            const dist = Math.hypot(p.x - x, p.z - z);
            if (dist < bestDist) {
                bestDist = dist;
                bestIdx = i;
            }
        }
        if (bestIdx >= 0) {
            const chosen = pool.splice(bestIdx, 1)[0];
            if (chosen.state === "repairing") {
                chosen.workerBuilding = null;
                chosen.repairFraction = 0;
            }
            return chosen;
        }
        return null;
    }
    processConstructionQueue(activePeasants, keeps, e => e.type === "house");
    processSoldierQueue(activePeasants);
    processSiegeQueue(activePeasants);
    const idlePeasantPools = {};
    const _ecoActiveFacs = getActiveFactions();
    for (let _efi = 0; _efi < _ecoActiveFacs.length; _efi++) {
        const _ef = _ecoActiveFacs[_efi];
        idlePeasantPools[_ef] = isEconomyFaction(_ef)
            ? activePeasants.filter(e => e.faction === _ef && (e.state === "wander" || e.state === "going_home" || e.state === "idle" || e.state === "repairing"))
            : [];
    }
    activePeasants.forEach(p => {
        if ((p.state === "constructing_fetching" || p.state === "constructing_delivering") && p.workerBuilding && p.workerBuilding.isUnreachable) {
            let rType = p.workerBuilding.material || ((p.workerBuilding.type === "wall_column" || p.workerBuilding.type === "gatehouse" || p.workerBuilding.type === "wall_ramp" || p.workerBuilding.type === "tower") ? "stone" : "wood");
            p.payloadResource = rType;
            if (p.state === "constructing_delivering" && p.payloadAmount > 0) {
                p.state = "returning_payload";
                const keep = keeps.find(k => k.faction === p.faction);
                if (keep) p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                else { p.state = "wander"; p.payloadAmount = 0; }
            } else {
                p.state = "wander";
                p.payloadAmount = 0;
                p.intendedFetchAmount = 0;
            }
            p.workerBuilding = null;
            p.path = null;
        }
    });
    const econBuildingsList = gsc ? gsc.econBuildings : buildings;
    econBuildingsList.forEach(b => {
        if (b.state === "dead" || b.type === "tree" || b.type === "gold" || b.type === "iron" || b.type === "stone" || b.baseSpeed > 0) return;
        // Skip inert buildings that are fully constructed (they don't need reachability or workflow updates)
        if (!b.isPlanned && (b.type === "wall_column" || b.type === "wall_ramp" || b.type === "gatehouse" || b.type === "house" || b.type === "keep")) return;
        // 0. REACHABILITY CHECK
        const bx = Math.max(0, Math.min(MAP_MAX_X, Math.round(b.x) + MAP_HALF_W));
        const bz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(b.z) + MAP_HALF_H));
        const bRadius = b.dimX ? Math.max(b.dimX, b.dimZ) / 2 : (b.radius || 0.5);
        const rVer = window.__regionGridVersion || 0;
        let isReachable = false;
        if (
            b._reachCacheVer === rVer &&
            b._reachCacheBx === bx &&
            b._reachCacheBz === bz &&
            b._reachCacheRad === bRadius &&
            b._reachCacheFac === b.faction
        ) {
            isReachable = b._cachedReachable;
        } else {
            const isWallReachType = (b.type === "wall_column" || b.type === "wall_ramp" || b.type === "gatehouse" || b.type === "tower");
            const maxPathDist = bRadius + (isWallReachType ? 4.7 : 1.2);
            const checkRad = Math.ceil(maxPathDist);
            for (let ox = -checkRad; ox <= checkRad && !isReachable; ox++) {
                for (let oz = -checkRad; oz <= checkRad && !isReachable; oz++) {
                    if (ox * ox + oz * oz <= maxPathDist * maxPathDist) {
                        const cx = bx + ox;
                        const cz = bz + oz;
                        if (cx >= 0 && cx < MAP_WIDTH && cz >= 0 && cz < MAP_HEIGHT) {
                            const rId = regionGrid[cz * MAP_WIDTH + cx];
                            if (isRegionReachableForFaction(rId, b.faction)) isReachable = true;
                        }
                    }
                }
            }
            b._reachCacheVer = rVer;
            b._reachCacheBx = bx;
            b._reachCacheBz = bz;
            b._reachCacheRad = bRadius;
            b._reachCacheFac = b.faction;
            b._cachedReachable = isReachable;
        }
        if (!isReachable) {
            if (!b.isUnreachable) {
                b.isUnreachable = true;
                if (b.isPlanned && typeof window.invalidatePlannedWallsCache === "function") window.invalidatePlannedWallsCache(b.faction);
                if (b.mesh) {
                    b.mesh.traverse(c => {
                        if (c.isMesh && c.material) {
                            if (!b.isPlanned) {
                                if (c.material.emissive) {
                                    makeMaterialUnique(c);
                                    if (c.material.origEmissive === undefined) c.material.origEmissive = c.material.emissive.getHex();
                                    c.material.emissive.setHex(0xcc5500); // Dark Orange
                                }
                            }
                        }
                    });
                }
            }
            return; // Skip all functioning if unreachable!
        } else {
            if (b.isUnreachable) {
                b.isUnreachable = false;
                if (b.isPlanned && typeof window.invalidatePlannedWallsCache === "function") window.invalidatePlannedWallsCache(b.faction);
                if (b.mesh) {
                    b.mesh.traverse(c => {
                        if (c.isMesh && c.material) {
                            if (b.isPlanned) {
                                makeMaterialUnique(c);
                                if (c.material.color) c.material.color.setHex(0x00ff00);
                            } else if (b.isZzz && window.applyZzzTint) {
                                window.applyZzzTint(b, true);
                            } else {
                                if (c.material.emissive && c.material.origEmissive !== undefined) {
                                    makeMaterialUnique(c);
                                    c.material.emissive.setHex(c.material.origEmissive);
                                }
                            }
                        }
                    });
                }
            }
        }
        if (b.isPlanned || b.isZzz) return; // Wait until construction is finished or building is turned back on
        if (!isEconomyFaction(b.faction)) return;
        const idlePeasantPool = idlePeasantPools[b.faction] || [];
        // 1. FARM WORKFLOW
        if (b.type === "farm") {
            // Ensure Farm has an assigned farmer
            let farmer = (workersByBuilding.get(b) || []).find(p => p.state === "farming" && p.workerBuilding === b);
            if (!farmer) {
                // Find walking farmer
                farmer = (workersByBuilding.get(b) || []).find(p => ["farmer_walking_to_farm", "farmer_walking_to_keep"].includes(p.state) && p.workerBuilding === b);
            }
            if (!farmer) {
                // Recruit nearest idle peasant
                const candidate = popNearestIdlePeasant(idlePeasantPool, b.x, b.z);
                if (candidate) {
                    candidate.state = "farmer_walking_to_farm";
                    candidate.workerBuilding = b;
                    candidate.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                }
            } else {
                // Update Farmer States
                if (farmer.state === "farmer_walking_to_farm") {
                    const dist = Math.hypot(b.x - farmer.x, b.z - farmer.z);
                    let arrived = dist <= (b.radius || 2.0) + 1.5;
                    if (arrived) {
                        farmer.state = "farming";
                        farmer.targetPosition = null;
                        farmer.workTimer = 0;
                    }
                } else if (farmer.state === "farming") {
                    farmer.workTimer += deltaTime;
                    farmer.cooldownTimer = (farmer.cooldownTimer || 0) + deltaTime;
                    if (farmer.cooldownTimer > 1.0) farmer.cooldownTimer = 0;
                    let cycleTime = (b && b.isFertile) ? 20.0 : 60.0;
                    if (farmer.workTimer >= cycleTime) { // 20s or 60s cycle based on fertility
                        farmer.state = "farmer_walking_to_keep";
                        farmer.payloadAmount = 20;
                        farmer.payloadResource = "food";
                        const drop = findNearestDropoff(farmer.x, farmer.z, farmer.faction);
                        if (drop) {
                            farmer.targetBuilding = drop;
                            farmer.targetPosition = new THREE.Vector3(drop.x, getTerrainHeight(drop.x, drop.z), drop.z);
                        } else {
                            farmer.state = "wander"; // Dropoff destroyed
                        }
                    }
                } else if (farmer.state === "farmer_walking_to_keep") {
                    if (!farmer.targetBuilding || farmer.targetBuilding.state === "dead") {
                        farmer.targetBuilding = findNearestDropoff(farmer.x, farmer.z, farmer.faction);
                        if (farmer.targetBuilding) {
                            farmer.targetPosition = new THREE.Vector3(farmer.targetBuilding.x, getTerrainHeight(farmer.targetBuilding.x, farmer.targetBuilding.z), farmer.targetBuilding.z);
                        } else {
                            farmer.state = "wander";
                        }
                    }
                    if (!farmer.targetBuilding) return;
                    const drop = farmer.targetBuilding;
                    const dist = Math.hypot(drop.x - farmer.x, drop.z - farmer.z);
                    let arrived = dist <= (drop.radius || 3.0) + 2.0;
                    if (arrived) {
                        if (drop.type === "loadhouse") {
                            let currentStorage = sumObjectValues(drop.storage);
                            if (currentStorage >= 200) {
                                farmer.targetBuilding = null; // invalid on arrival, loop will re-seek next frame
                                return;
                            }
                        }
                        if (drop.type === "keep") {
                            if (isEconomyFaction(farmer.faction)) {
                                getFactionResources(farmer.faction).food += 20;
                                if (window.MatchStats) window.MatchStats.recordResourceProduced(farmer.faction, "food", 20);
                                spawnFloatingText("+20 Food", drop.x, drop.y + 4.0, drop.z, 0x4caf50);
                            }
                        } else if (drop.type === "loadhouse") {
                            drop.storage = drop.storage || {};
                            drop.storage.food = (drop.storage.food || 0) + 20;
                            if (window.MatchStats) window.MatchStats.recordResourceProduced(farmer.faction, "food", 20);
                            spawnFloatingText("+20 Food", drop.x, drop.y + 3.0, drop.z, 0x4caf50);
                        }
                        farmer.payloadAmount = 0;
                        farmer.payloadResource = null;
                        if (drop.type === "keep" && tryReassignToPlannedHouseAtKeep(farmer, drop, activePeasants)) {
                            updateUI();
                            return;
                        }
                        farmer.state = "farmer_walking_to_farm";
                        farmer.targetBuilding = null;
                        farmer.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        updateUI();
                    }
                }
            }
        }
        // 2. WOODCUTTER WORKFLOW
        if (b.type === "woodcutter") {
            let woodcutter = (workersByBuilding.get(b) || []).find(p => ["woodcutter_walking_to_tree", "chopping", "woodcutter_walking_to_hut", "woodcutter_processing", "woodcutter_delivering", "woodcutter_waiting_for_tree"].includes(p.state) && p.workerBuilding === b);
            if (!woodcutter) {
                const orphan = (workersByBuilding.get(b) || []).find(p => (p.state === "wander" || p.state === "idle") && p.workerBuilding === b);
                if (orphan) {
                    orphan.state = "woodcutter_walking_to_tree";
                    orphan.targetTree = null;
                    woodcutter = orphan;
                }
            }
            if (!woodcutter) {
                const candidate = popNearestIdlePeasant(idlePeasantPool, b.x, b.z);
                if (candidate) {
                    candidate.state = "woodcutter_walking_to_tree";
                    candidate.workerBuilding = b;
                    candidate.carriedItem = null;
                }
            } else {
                if (woodcutter.state === "woodcutter_waiting_for_tree") {
                    woodcutter.workTimer += deltaTime;
                    if (woodcutter.workTimer > 3.0) {
                        woodcutter.state = "woodcutter_walking_to_tree";
                        woodcutter.targetTree = null;
                    }
                } else if (woodcutter.state === "woodcutter_walking_to_tree") {
                    if (!woodcutter.targetTree || woodcutter.targetTree.state === "dead") {
                        // Find nearest tree
                        const tree = findNearestTree(woodcutter.x, woodcutter.z);
                        if (tree) {
                            woodcutter.targetTree = tree;
                            woodcutter.targetPosition = new THREE.Vector3(tree.x, getTerrainHeight(tree.x, tree.z), tree.z);
                        } else {
                            // No trees, return to hut
                            woodcutter.state = "woodcutter_walking_to_hut";
                            woodcutter.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        }
                    } else {
                        const dist = Math.hypot(woodcutter.targetTree.x - woodcutter.x, woodcutter.targetTree.z - woodcutter.z);
                        let arrived = dist <= 1.8;
                        if (arrived) {
                            woodcutter.state = "chopping";
                            woodcutter.targetPosition = null;
                            woodcutter.workTimer = 0;
                        }
                    }
                } else if (woodcutter.state === "chopping") {
                    woodcutter.workTimer += deltaTime;
                    woodcutter.cooldownTimer = (woodcutter.cooldownTimer || 0) + deltaTime;
                    if (woodcutter.cooldownTimer > 1.0) {
                        woodcutter.cooldownTimer = 0;
                        if (typeof playSfxAt === "function") playSfxAt("chop_wood", woodcutter.x, woodcutter.z);
                    }
                    if (woodcutter.workTimer >= 3.0) { // 3s to chop
                        if (woodcutter.targetTree && woodcutter.targetTree.state !== "dead") {
                            triggerDeath(woodcutter.targetTree, null); // chop down tree
                            b.logsCount = (b.logsCount || 0) + 5;
                        }
                        woodcutter.state = "woodcutter_walking_to_hut";
                        woodcutter.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                    }
                } else if (woodcutter.state === "woodcutter_walking_to_hut") {
                    const dist = Math.hypot(b.x - woodcutter.x, b.z - woodcutter.z);
                    let arrived = dist <= (b.radius || 1.5) + 1.5;
                    if (arrived) {
                        if (b.logsCount && b.logsCount > 0) {
                            woodcutter.state = "woodcutter_processing";
                            woodcutter.targetPosition = null;
                            woodcutter.workTimer = 0;
                            setEntitySimHidden(woodcutter, true); // Enter hut
                        } else {
                            woodcutter.state = "woodcutter_waiting_for_tree";
                            woodcutter.workTimer = 0;
                        }
                    }
                } else if (woodcutter.state === "woodcutter_processing") {
                    woodcutter.workTimer += deltaTime;
                    if (woodcutter.workTimer >= 10.0) { // wait 10s in hut
                        if (b.logsCount > 0) b.logsCount--;
                        woodcutter.state = "woodcutter_delivering";
                        woodcutter.payloadAmount = 20;
                        woodcutter.payloadResource = "wood";
                        setEntitySimHidden(woodcutter, false); // Exit hut
                        const drop = findNearestDropoff(woodcutter.x, woodcutter.z, woodcutter.faction);
                        if (drop) {
                            woodcutter.targetBuilding = drop;
                            woodcutter.targetPosition = new THREE.Vector3(drop.x, getTerrainHeight(drop.x, drop.z), drop.z);
                        }
                    }
                } else if (woodcutter.state === "woodcutter_delivering") {
                    if (!woodcutter.targetBuilding || woodcutter.targetBuilding.state === "dead") {
                        woodcutter.targetBuilding = findNearestDropoff(woodcutter.x, woodcutter.z, woodcutter.faction);
                        if (woodcutter.targetBuilding) {
                            woodcutter.targetPosition = new THREE.Vector3(woodcutter.targetBuilding.x, getTerrainHeight(woodcutter.targetBuilding.x, woodcutter.targetBuilding.z), woodcutter.targetBuilding.z);
                        }
                    }
                    if (!woodcutter.targetBuilding) return;
                    const drop = woodcutter.targetBuilding;
                    const dist = Math.hypot(drop.x - woodcutter.x, drop.z - woodcutter.z);
                    let arrived = dist <= (drop.radius || 3.0) + 2.0;
                    if (arrived) {
                        if (drop.type === "loadhouse") {
                            let currentStorage = sumObjectValues(drop.storage);
                            if (currentStorage >= 200) {
                                woodcutter.targetBuilding = null;
                                return;
                            }
                        }
                        if (drop.type === "keep") {
                            if (isEconomyFaction(woodcutter.faction)) {
                                getFactionResources(woodcutter.faction).wood += 20;
                                if (window.MatchStats) window.MatchStats.recordResourceProduced(woodcutter.faction, "wood", 20);
                                spawnFloatingText("+20 Wood", drop.x, drop.y + 4.0, drop.z, 0x8d6e63);
                            }
                        } else {
                            if (!drop.storage) drop.storage = { wood: 0, stone: 0, gold: 0, iron: 0, food: 0, luxury: 0 };
                            drop.storage.wood += 20;
                            if (window.MatchStats) window.MatchStats.recordResourceProduced(woodcutter.faction, "wood", 20);
                            spawnFloatingText("+20 Wood", drop.x, drop.y + 3.0, drop.z, 0x8d6e63);
                        }
                        woodcutter.payloadAmount = 0;
                        woodcutter.payloadResource = null;
                        if (drop.type === "keep" && tryReassignToPlannedHouseAtKeep(woodcutter, drop, activePeasants)) {
                            updateUI();
                            return;
                        }
                        if (b.logsCount && b.logsCount > 0) {
                            woodcutter.state = "woodcutter_walking_to_hut";
                            woodcutter.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        } else {
                            woodcutter.state = "woodcutter_walking_to_tree";
                            woodcutter.targetTree = null;
                        }
                        woodcutter.targetBuilding = null;
                        updateUI();
                    }
                }
            }
        }
        // 3. MINE WORKFLOW (Iron, Stone, Gold)
        if (b.type === "mine") {
            // Find assigned miners
            let miners = (workersByBuilding.get(b) || []).filter(p => ["miner", "mining", "miner_delivering", "miner_returning"].includes(p.state) && p.workerBuilding === b);
            // Recruit up to 3 miners
            while (miners.length < 3) {
                const candidate = popNearestIdlePeasant(idlePeasantPool, b.x, b.z);
                if (candidate) {
                    candidate.state = "miner";
                    candidate.workerBuilding = b;
                    candidate.targetPosition = new THREE.Vector3(b.x + (GameRNG.sim.next() - 0.5) * 1.5, getTerrainHeight(b.x, b.z), b.z + (GameRNG.sim.next() - 0.5) * 1.5);
                    miners.push(candidate);
                } else {
                    break;
                }
            }
            // Miners state and distance checking
            let minersPresentCount = 0;
            miners.forEach(miner => {
                const dist = Math.hypot(b.x - miner.x, b.z - miner.z);
                let arrived = dist <= (b.radius || 3.0) + 2.0;
                if (miner.state === "miner" && arrived) {
                    miner.state = "mining";
                    setEntitySimHidden(miner, true); // enter mine
                }
                if (miner.state === "mining") {
                    minersPresentCount++;
                }
            });
            // If at least 2/3 miners present, run mining timer
            if (minersPresentCount >= 2) {
                b.workTimer = (b.workTimer || 0) + deltaTime;
                b._mineSfxTimer = (b._mineSfxTimer || 0) + deltaTime;
                if (b._mineSfxTimer >= 1.2) {
                    b._mineSfxTimer = 0;
                    if (typeof playSfxAt === "function") playSfxAt("mine_hit", b.x, b.z);
                }
                let mineTime = 20.0;
                if (b.mineResourceType === "stone") mineTime = 13.33333; // +50% speed
                else if (b.mineResourceType === "gold") mineTime = 6.66666; // +200% speed
                
                if (b.workTimer >= mineTime) {
                    b.workTimer = 0;
                    b.storedResources = Math.min(100, (b.storedResources || 0) + 20);
                }
            }
            const trans = miners[0];
            if (trans) {
                if (trans.state === "mining" && (b.storedResources || 0) >= 20) {
                    b.storedResources -= 20;
                    trans.state = "miner_delivering";
                    const mType = b.mineResourceType || "gold";
                    trans.payloadAmount = 20;
                    trans.payloadResource = mType;
                    setEntitySimHidden(trans, false); // exit mine
                    const drop = findNearestDropoff(trans.x, trans.z, trans.faction);
                    if (drop) {
                        trans.targetBuilding = drop;
                        trans.targetPosition = new THREE.Vector3(drop.x, getTerrainHeight(drop.x, drop.z), drop.z);
                    }
                } else if (trans.state === "miner_delivering") {
                    if (!trans.targetBuilding || trans.targetBuilding.state === "dead") {
                        trans.targetBuilding = findNearestDropoff(trans.x, trans.z, trans.faction);
                        if (trans.targetBuilding) {
                            trans.targetPosition = new THREE.Vector3(trans.targetBuilding.x, getTerrainHeight(trans.targetBuilding.x, trans.targetBuilding.z), trans.targetBuilding.z);
                        }
                    }
                    if (!trans.targetBuilding) return;
                    const drop = trans.targetBuilding;
                    const dist = Math.hypot(drop.x - trans.x, drop.z - trans.z);
                    let arrived = dist <= (drop.radius || 3.0) + 2.0;
                    if (arrived) {
                        if (drop.type === "loadhouse") {
                            let currentStorage = sumObjectValues(drop.storage);
                            if (currentStorage >= 200) {
                                trans.targetBuilding = null;
                                return;
                            }
                        }
                        const mType = b.mineResourceType || "gold";
                        if (drop.type === "keep") {
                            if (isEconomyFaction(trans.faction)) {
                                getFactionResources(trans.faction)[mType] += 20;
                                if (window.MatchStats) window.MatchStats.recordResourceProduced(trans.faction, mType, 20);
                                spawnFloatingText("+20 " + mType.toUpperCase(), drop.x, drop.y + 4.0, drop.z, mType === "gold" ? 0xffeb3b : (mType === "iron" ? 0x9e9e9e : 0x78909c));
                            }
                        } else if (drop.type === "loadhouse") {
                            drop.storage = drop.storage || {};
                            drop.storage[mType] = (drop.storage[mType] || 0) + 20;
                            if (window.MatchStats) window.MatchStats.recordResourceProduced(trans.faction, mType, 20);
                            spawnFloatingText("+20 " + mType.toUpperCase(), drop.x, drop.y + 3.0, drop.z, mType === "gold" ? 0xffeb3b : (mType === "iron" ? 0x9e9e9e : 0x78909c));
                        }
                        trans.payloadAmount = 0;
                        trans.payloadResource = null;
                        if (drop.type === "keep" && tryReassignToPlannedHouseAtKeep(trans, drop, activePeasants)) {
                            updateUI();
                            return;
                        }
                        trans.state = "miner_returning";
                        trans.targetBuilding = null;
                        trans.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        updateUI();
                    }
                } else if (trans.state === "miner_returning") {
                    const dist = Math.hypot(b.x - trans.x, b.z - trans.z);
                    let arrived = dist <= (b.radius || 3.0) + 2.0;
                    if (arrived) {
                        trans.state = "mining";
                        setEntitySimHidden(trans, true); // re-enter mine
                    }
                }
            }
        }
        // 4. STABLES WORKFLOW (Passive Capacity - No worker logic needed)
        // 5. WEAPON WORKSHOP WORKFLOWS
        if (["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "stables", "bakery", "brewery", "carpenter", "jeweler", "whitesmith"].includes(b.type)) {
            let worker = (workersByBuilding.get(b) || []).find(p => ["shop_worker", "worker_fetching", "worker_returning_to_shop", "worker_crafting", "worker_delivering_item"].includes(p.state) && p.workerBuilding === b);
            if (!worker) {
                const candidate = popNearestIdlePeasant(idlePeasantPool, b.x, b.z);
                if (candidate) {
                    candidate.state = "shop_worker";
                    candidate.workerBuilding = b;
                    candidate.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                }
            } else {
                const activeProd = WORKSHOP_PRODS[b.type][b.activeProductIdx || 0];
                if (worker.state === "shop_worker") {
                    if (worker.targetPosition) {
                        const distToShop = Math.hypot(b.x - worker.x, b.z - worker.z);
                        if (distToShop <= 7.0) {
                            worker.targetPosition = null;
                        }
                    }
                    if (b.type === 'stables') {
                        b.inventory = b.inventory || { horse: 0 };
                        if (b.inventory.horse >= 5) return;
                    }
                    // Check resources in Keep to start crafting
                    const drop = findNearestDropoff(worker.x, worker.z, worker.faction, true);
                    if (drop) {
                        const fRes = getFactionResources(worker.faction);
                        let canAfford = true;
                        if (isEconomyFaction(worker.faction)) {
                            for (let resKey in activeProd.cost) {
                                if (drop.type === "keep") {
                                    if (fRes[resKey] < activeProd.cost[resKey]) canAfford = false;
                                } else if (drop.type === "loadhouse") {
                                    if ((drop.storage[resKey] || 0) < activeProd.cost[resKey]) canAfford = false;
                                }
                            }
                        }
                        if (canAfford) {
                            worker.state = "worker_fetching";
                            worker.targetBuilding = drop;
                            worker.targetPosition = new THREE.Vector3(drop.x, getTerrainHeight(drop.x, drop.z), drop.z);
                            worker.path = null;
                        }
                    }
                } else if (worker.state === "worker_fetching") {
                    if (!worker.targetBuilding || worker.targetBuilding.state === "dead") {
                        worker.targetBuilding = findNearestDropoff(worker.x, worker.z, worker.faction, true);
                        if (worker.targetBuilding) {
                            worker.targetPosition = new THREE.Vector3(worker.targetBuilding.x, getTerrainHeight(worker.targetBuilding.x, worker.targetBuilding.z), worker.targetBuilding.z);
                        }
                    }
                    if (!worker.targetBuilding) return;
                    const drop = worker.targetBuilding;
                    const dist = Math.hypot(drop.x - worker.x, drop.z - worker.z);
                    let arrived = dist <= (drop.radius || 3.0) + 2.0;
                    if (arrived) {
                        // Check if resources available
                        const fRes = getFactionResources(worker.faction);
                        let canAfford = true;
                        if (isEconomyFaction(worker.faction)) {
                            for (let resKey in activeProd.cost) {
                                if (drop.type === "keep") {
                                    if (fRes[resKey] < activeProd.cost[resKey]) canAfford = false;
                                } else if (drop.type === "loadhouse") {
                                    if ((drop.storage[resKey] || 0) < activeProd.cost[resKey]) canAfford = false;
                                }
                            }
                            if (canAfford) {
                                for (let resKey in activeProd.cost) {
                                    if (drop.type === "keep") {
                                        fRes[resKey] -= activeProd.cost[resKey];
                                    } else if (drop.type === "loadhouse") {
                                        drop.storage[resKey] -= activeProd.cost[resKey];
                                    }
                                }
                                updateUI();
                                worker.state = "worker_returning_to_shop";
                                worker.targetBuilding = null;
                                worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                worker.path = null;
                            } else {
                                worker.state = "shop_worker";
                                worker.targetBuilding = null;
                                worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                worker.path = null;
                                return;
                            }
                        } else {
                            // AI always can afford crafting
                            worker.state = "worker_returning_to_shop";
                            worker.targetBuilding = null;
                            worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                            worker.path = null;
                        }
                    }
                } else if (worker.state === "worker_returning_to_shop") {
                    const dist = Math.hypot(b.x - worker.x, b.z - worker.z);
                    let arrived = dist <= (b.radius || 3.0) + 2.0;
                    if (arrived) {
                        if (b.type === "stables") {
                            b.inventory = b.inventory || { horse: 0 };
                            if (b.inventory.horse < 5) {
                                b.inventory.horse++;
                                spawnFloatingText("+1 Horse", b.x, b.y + 3.0, b.z, 0xd4af37);
                            }
                            worker.state = "shop_worker";
                            worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                            setEntitySimHidden(worker, false);
                            updateUI();
                        } else {
                            worker.state = "worker_crafting";
                            worker.targetPosition = null;
                            worker.workTimer = 0;
                            setEntitySimHidden(worker, true);
                        }
                    }
                } else if (worker.state === "worker_crafting") {
                    worker.workTimer += deltaTime;
                    if (GameRNG.vfx.next() < deltaTime * 5) {
                        if (b.type !== "carpenter" && b.type !== "jeweler" && b.type !== "whitesmith") {
                            let sx = b.x;
                            let sz = b.z;
                            let sy = b.y + 4.0;
                            if (b.type === "bakery") { sx += 1.4; sz -= 1.4; }
                            else if (b.type === "poleturner") { sz -= 1.2; }
                            else if (b.type === "gruntshop") { sx -= 1.2; sz -= 1.2; }
                            else if (b.type === "blacksmith") { sx -= 1.2; }
                            else if (b.type === "knightarms") { sx -= 1.2; sz += 1.2; }
                            else if (b.type === "fletcher") { sz += 1.2; }
                            else if (b.type === "tailor") { sx += 1.2; sz += 1.2; }
                            else if (b.type === "armorer") { sx += 1.2; }
                            spawnSmoke(sx, sy, sz);
                        }
                    }
                    if (worker.workTimer >= activeProd.time) {
                        // Craft complete! Find nearest dropoff
                            let drop = null;
                            if (activeProd.type === "premium_food" || activeProd.type === "brew" || activeProd.type === "furniture" || activeProd.type === "gem" || activeProd.type === "fine_wares") {
                                drop = findNearestDropoff(worker.x, worker.z, worker.faction);
                            } else {
                                drop = findNearestMilitaryDropoff(worker.x, worker.z, worker.faction);
                            }
                            if (drop) {
                                worker.state = "worker_delivering_item";
                                worker.targetBuilding = drop;
                                worker.targetPosition = new THREE.Vector3(drop.x, getTerrainHeight(drop.x, drop.z), drop.z);
                                worker.craftedItem = activeProd.name;
                                const isFurniture = activeProd.name === "Furniture";
                                const isGem = activeProd.name === "Gem";
                                const isBrew = activeProd.name === "Brew";
                                const isFineWares = activeProd.name === "Fine Wares";
                                const yieldAmt = isFurniture ? 10 : (isGem ? 1 : ((isBrew || isFineWares || activeProd.name === "Premium Food") ? 20 : 1));
                                worker.payloadAmount = yieldAmt;
                                worker.payloadResource = activeProd.name;
                                worker.path = null;
                                setEntitySimHidden(worker, false);
                            } else {
                                // Standby at shop
                                worker.state = "shop_worker";
                                worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                worker.path = null;
                                setEntitySimHidden(worker, false);
                            }
                    }
                } else if (worker.state === "worker_delivering_item") {
                    if (!worker.targetBuilding || worker.targetBuilding.state === "dead") {
                        if (worker.craftedItem === "Premium Food" || worker.craftedItem === "Brew" || worker.craftedItem === "Furniture" || worker.craftedItem === "Gem" || worker.craftedItem === "Fine Wares") {
                            worker.targetBuilding = findNearestDropoff(worker.x, worker.z, worker.faction);
                        } else {
                            worker.targetBuilding = findNearestMilitaryDropoff(worker.x, worker.z, worker.faction);
                        }
                        if (worker.targetBuilding) {
                            worker.targetPosition = new THREE.Vector3(worker.targetBuilding.x, getTerrainHeight(worker.targetBuilding.x, worker.targetBuilding.z), worker.targetBuilding.z);
                        }
                    }
                    if (!worker.targetBuilding) {
                        worker.state = "shop_worker";
                        worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        worker.path = null;
                        return;
                    }
                    const drop = worker.targetBuilding;
                    const dist = Math.hypot(drop.x - worker.x, drop.z - worker.z);
                    let arrived = dist <= (drop.radius || 3.0) + 2.0;
                    if (arrived) {
                        if (worker.craftedItem === "Premium Food" || worker.craftedItem === "Brew" || worker.craftedItem === "Furniture" || worker.craftedItem === "Gem" || worker.craftedItem === "Fine Wares") {
                            const isBrew = worker.craftedItem === "Brew";
                            const isFurniture = worker.craftedItem === "Furniture";
                            const isGem = worker.craftedItem === "Gem";
                            const isFineWares = worker.craftedItem === "Fine Wares";
                            const storageKey = isBrew ? "brew" : (isFurniture ? "furniture" : (isGem ? "gem" : (isFineWares ? "fine_wares" : "premium_food")));
                            const yieldAmt = isFurniture ? 10 : (isGem ? 1 : 20);
                            const floatColor = isGem ? 0x00ffff : (isFineWares ? 0xe0e0e0 : (isFurniture ? 0x8b5a2b : (isBrew ? 0x8d6e63 : 0xffd700)));
                            if (drop.type === "loadhouse") {
                                let currentStorage = sumObjectValues(drop.storage);
                                if (currentStorage >= 200) {
                                    worker.state = "shop_worker";
                                    worker.targetBuilding = null;
                                    worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                    worker.path = null;
                                    return;
                                }
                                drop.storage = drop.storage || {};
                                drop.storage[storageKey] = (drop.storage[storageKey] || 0) + yieldAmt;
                                if (window.MatchStats) window.MatchStats.recordLuxuryProduced(worker.faction, storageKey, yieldAmt);
                                spawnFloatingText("+" + yieldAmt + " " + worker.craftedItem, drop.x, drop.y + 3.0, drop.z, floatColor);
                            } else if (drop.type === "keep") {
                                if (isEconomyFaction(worker.faction)) {
                                    const fRes = getFactionResources(worker.faction);
                                    if (isBrew) fRes.brew = (fRes.brew || 0) + yieldAmt;
                                    else if (isFurniture) fRes.furniture = (fRes.furniture || 0) + yieldAmt;
                                    else if (isGem) fRes.gem = (fRes.gem || 0) + yieldAmt;
                                    else if (isFineWares) fRes.fine_wares = (fRes.fine_wares || 0) + yieldAmt;
                                    else fRes.premium_food += yieldAmt;
                                    if (window.MatchStats) window.MatchStats.recordLuxuryProduced(worker.faction, storageKey, yieldAmt);
                                }
                                spawnFloatingText("+" + yieldAmt + " " + worker.craftedItem, drop.x, drop.y + 3.0, drop.z, floatColor);
                            }
                        } else {
                            if (drop.type === "loadhouse") {
                                let currentStorage = sumObjectValues(drop.storage);
                                if (currentStorage >= 200) {
                                    worker.state = "shop_worker";
                                    worker.targetBuilding = null;
                                    worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                    worker.path = null;
                                    return;
                                }
                            }
                            if (drop.type === "barracks") {
                                drop.inventory[worker.craftedItem] = (drop.inventory[worker.craftedItem] || 0) + 1;
                                if (window.MatchStats) window.MatchStats.recordGearProduced(worker.faction, worker.craftedItem, 1);
                            } else if (drop.type === "loadhouse") {
                                drop.storage = drop.storage || {};
                                drop.storage[worker.craftedItem] = (drop.storage[worker.craftedItem] || 0) + 1;
                                if (window.MatchStats) window.MatchStats.recordGearProduced(worker.faction, worker.craftedItem, 1);
                            }
                            spawnFloatingText("+1 " + worker.craftedItem, drop.x, drop.y + 3.0, drop.z, 0xd4af37);
                        }
                        worker.craftedItem = null;
                        worker.payloadAmount = 0;
                        worker.payloadResource = null;
                        if (drop.type === "keep" && tryReassignToPlannedHouseAtKeep(worker, drop, activePeasants)) {
                            updateUI();
                            return;
                        }
                        worker.state = "shop_worker";
                        worker.targetBuilding = null;
                        worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        worker.path = null;
                        updateUI();
                    }
                }
            }
            if (b.lanternMaterials) {
                const isCrafting = worker && worker.state === "worker_crafting";
                b.lanternMaterials.forEach(mat => {
                    mat.emissive.setHex(isCrafting ? 0xffff00 : 0x000000);
                });
            }
        }
        // 6. MARKET WORKFLOW
        if (b.type === "market") {
            /* 
            // Temporarily disabled worker requirement for Market
            let worker = (workersByBuilding.get(b) || []).find(p => p.state === "market_worker" && p.workerBuilding === b);
            if (!worker) {
                const candidate = popNearestIdlePeasant(idlePeasantPool, b.x, b.z);
                if (candidate) {
                    candidate.state = "market_worker";
                    candidate.workerBuilding = b;
                    candidate.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                }
            } else {
                if (worker.targetPosition) {
                    const dist = Math.hypot(b.x - worker.x, b.z - worker.z);
                    let arrived = dist <= (b.radius || 3.0) + 2.0;
                    if (arrived) {
                        worker.targetPosition = null;
                    }
                }
            }
            */
        }
        // 7. LOADHOUSE WORKFLOW
        if (b.type === "loadhouse") {
            b.storage = b.storage || { food: 0, wood: 0, iron: 0, stone: 0, "Spear": 0, "Pike": 0, "Halberd": 0, "Poleaxe": 0, "Axe": 0, "Sword": 0, "Mace": 0, "Short Bow": 0, "Longbow": 0, "Crossbow": 0, "cloth": 0, "leather": 0, "chain": 0, "plate": 0 };
            b.wagon = b.wagon || { food: 0, wood: 0, iron: 0, stone: 0, "Spear": 0, "Pike": 0, "Halberd": 0, "Poleaxe": 0, "Axe": 0, "Sword": 0, "Mace": 0, "Short Bow": 0, "Longbow": 0, "Crossbow": 0, "cloth": 0, "leather": 0, "chain": 0, "plate": 0 };
            b.hasHorse = b.hasHorse || false;
            b.firstLoadTime = b.firstLoadTime || 0;
            let worker = (workersByBuilding.get(b) || []).find(p => ["loadhouse_worker", "loadhouse_fetching_horse", "wagon_delivering", "loadhouse_peasant_delivering"].includes(p.state) && p.workerBuilding === b);
            if (!worker) {
                const candidate = popNearestIdlePeasant(idlePeasantPool, b.x, b.z);
                if (candidate) {
                    candidate.state = "loadhouse_worker";
                    candidate.workerBuilding = b;
                    candidate.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                }
            } else {
                if (b.hasHorse && b.wantsHorse === false) {
                    let wagonTotal = sumObjectValues(b.wagon);
                    if (worker.state === "loadhouse_worker" && wagonTotal === 0) {
                        b.hasHorse = false;
                        if (b.mesh) { scene.remove(b.mesh); disposeHierarchy(b.mesh); }
                        b.mesh = buildEntityMesh(b); scene.add(b.mesh); b.mesh.position.set(b.x, b.y, b.z);
                        updateUI();
                    }
                }
                if (!b.hasHorse && b.wantsHorse !== false) {
                    if (worker.state === "loadhouse_worker" || worker.state === "wander") {
                        const stats = getHorseStats(worker.faction);
                        if (stats.used < stats.cap) {
                            b.hasHorse = true;
                            if (b.mesh) { scene.remove(b.mesh); disposeHierarchy(b.mesh); }
                            b.mesh = buildEntityMesh(b); scene.add(b.mesh); b.mesh.position.set(b.x, b.y, b.z);
                            updateUI();
                        }
                    }
                }
                if (b.hasHorse) {
                    if (worker.state === "loadhouse_worker" || worker.state === "wander") {
                        worker.state = "loadhouse_worker";
                        worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        const dist = Math.hypot(b.x - worker.x, b.z - worker.z);
                        let arrived = dist <= (b.radius || 3.0) + 2.0;
                        if (arrived) {
                            worker.targetPosition = null;
                            let wagonTotal = sumObjectValues(b.wagon);
                            if (wagonTotal < 200) {
                                for (let key in b.storage) {
                                    while (b.storage[key] > 0 && wagonTotal < 200) {
                                        b.storage[key]--;
                                        b.wagon[key] = (b.wagon[key] || 0) + 1;
                                        wagonTotal++;
                                    }
                                }
                            }
                            let canLoadMoreWagon = false;
                            for (let key in b.storage) {
                                    if (b.storage[key] > 0) canLoadMoreWagon = true;
                            }
                            const simNow = globalGameTime > 0 ? globalGameTime : 0.001;
                            if (b.firstLoadTime === 0) b.firstLoadTime = simNow;
                            const timeSinceFirst = b.firstLoadTime > 0 ? (simNow - b.firstLoadTime) : 0;
                            if (wagonTotal >= 200 || (wagonTotal > 0 && !canLoadMoreWagon) || timeSinceFirst >= 10.0) {
                                worker.state = "wagon_delivering";
                                worker.isWagon = true;
                                worker.originLoadhouse = b;
                                worker.wagon = worker.wagon || {};
                                for (let key in b.wagon) {
                                    worker.wagon[key] = (worker.wagon[key] || 0) + (b.wagon[key] || 0);
                                    b.wagon[key] = 0;
                                }
                                let hasKeepGoods = false;
                                let hasBarracksGoods = false;
                                for (let key in worker.wagon) {
                                    if (worker.wagon[key] > 0) {
                                        if (["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(key)) hasKeepGoods = true;
                                        else hasBarracksGoods = true;
                                    }
                                }
                                worker.hasKeepGoods = hasKeepGoods;
                                worker.hasBarracksGoods = hasBarracksGoods;
                                worker.deliveryPhase = hasKeepGoods ? 0 : 1;
                                if (worker.deliveryPhase === 0) {
                                    const keep = keeps.find(k => k.faction === worker.faction);
                                    if (keep) {
                                        worker.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                                    } else {
                                        worker.deliveryPhase = 1;
                                    }
                                }
                                if (worker.deliveryPhase === 1) {
                                    const barracks = findNearestBarracks(worker.x, worker.z, worker.faction);
                                    if (barracks && worker.hasBarracksGoods) {
                                        worker.targetPosition = new THREE.Vector3(barracks.x, getTerrainHeight(barracks.x, barracks.z), barracks.z);
                                    } else {
                                        worker.deliveryPhase = 2;
                                        worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                    }
                                }
                                b.wagonAway = true;
                                const wGroup = b.mesh ? b.mesh.children.find(c => c.name === "wagonGroup") : null;
                                if (wGroup) wGroup.visible = false; // Hide parked wagon
                                // Swap worker mesh to moving wagon
                                if (worker.mesh) {
                                    if (worker.selectionRing) worker.mesh.remove(worker.selectionRing);
                                    scene.remove(worker.mesh);
                                    disposeHierarchy(worker.mesh);
                                }
                                worker.mesh = buildWagonMesh(true, worker.faction, worker);
                                if (worker.selectionRing) worker.mesh.add(worker.selectionRing);
                                scene.add(worker.mesh);
                                worker.meshSwappedEmpty = false;
                            }
                        }
                    } else if (worker.state === "wagon_delivering") {
                        // Wagon movement, delivery, and return are handled in the activePeasants wagon loop above
                    }
                } else {
                    // ON-FOOT LOGIC (No horse)
                    if (worker.state === "wander" || worker.state === "loadhouse_worker") {
                        worker.state = "loadhouse_worker";
                        worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                        const dist = Math.hypot(b.x - worker.x, b.z - worker.z);
                        let arrived = dist <= (b.radius || 3.0) + 2.0;
                        if (arrived) {
                            worker.targetPosition = null;
                            let load = worker.payloadAmount || 0;
                            let rType = worker.payloadResource || null;
                            if (load < 20) {
                                for (let key in b.storage) {
                                    while (b.storage[key] > 0 && load < 20 && (rType === null || rType === key)) {
                                        if (rType === null) rType = key;
                                        b.storage[key]--;
                                        load++;
                                        worker.payloadResource = key;
                                        worker.payloadAmount = load;
                                    }
                                }
                            }
                            let canLoadMore = false;
                            for (let key in b.storage) {
                                if (b.storage[key] > 0 && (rType === null || rType === key)) canLoadMore = true;
                            }
                            const simNow = globalGameTime > 0 ? globalGameTime : 0.001;
                            if (b.firstLoadTime === 0) b.firstLoadTime = simNow;
                            const timeSinceFirst = b.firstLoadTime > 0 ? (simNow - b.firstLoadTime) : 0;
                            if (load >= 20 || (load > 0 && !canLoadMore) || timeSinceFirst >= 10.0) {
                                worker.state = "loadhouse_peasant_delivering";
                                let isKeepGood = ["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(worker.payloadResource);
                                worker.hasKeepGoods = isKeepGood;
                                worker.hasBarracksGoods = !isKeepGood;
                                worker.deliveryPhase = worker.hasKeepGoods ? 0 : 1;
                                if (worker.deliveryPhase === 0) {
                                    const keep = keeps.find(k => k.faction === worker.faction);
                                    if (keep) {
                                        worker.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
                                    } else {
                                        worker.deliveryPhase = 1;
                                    }
                                }
                                if (worker.deliveryPhase === 1) {
                                    const barracks = findNearestBarracks(worker.x, worker.z, worker.faction);
                                    if (barracks && worker.hasBarracksGoods) {
                                        worker.targetPosition = new THREE.Vector3(barracks.x, getTerrainHeight(barracks.x, barracks.z), barracks.z);
                                    } else {
                                        worker.deliveryPhase = 2;
                                        worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                    }
                                }
                            }
                        }
                    } else if (worker.state === "loadhouse_peasant_delivering") {
                        if (worker.deliveryPhase === 0) {
                            const keep = keeps.find(k => k.faction === worker.faction);
                            if (keep && Math.hypot(keep.x - worker.x, keep.z - worker.z) <= 6.0) {
                                if (["food", "wood", "iron", "stone", "gold", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(worker.payloadResource)) {
                                    if (isEconomyFaction(worker.faction)) getFactionResources(worker.faction)[worker.payloadResource] += worker.payloadAmount;
                                    spawnFloatingText("+" + worker.payloadAmount + " " + worker.payloadResource, keep.x, keep.y + 4.0, keep.z, 0xffffff);
                                    worker.payloadAmount = 0;
                                }
                                worker.deliveryPhase = 1;
                                const barracks = findNearestBarracks(worker.x, worker.z, worker.faction);
                                if (barracks && worker.hasBarracksGoods) {
                                    worker.targetPosition = new THREE.Vector3(barracks.x, getTerrainHeight(barracks.x, barracks.z), barracks.z);
                                } else {
                                    if (tryReassignToPlannedHouseAtKeep(worker, keep, activePeasants)) {
                                        b.firstLoadTime = 0;
                                        updateUI();
                                        return;
                                    }
                                    worker.deliveryPhase = 2;
                                    worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                                }
                            }
                        } else if (worker.deliveryPhase === 1) {
                            const barracks = findNearestBarracks(worker.x, worker.z, worker.faction);
                            if (barracks && Math.hypot(barracks.x - worker.x, barracks.z - worker.z) <= 6.0) {
                                if (worker.payloadAmount > 0) {
                                    barracks.inventory[worker.payloadResource] = (barracks.inventory[worker.payloadResource] || 0) + worker.payloadAmount;
                                    spawnFloatingText("+" + worker.payloadAmount + " " + worker.payloadResource, barracks.x, barracks.y + 3.0, barracks.z, 0xffffff);
                                    worker.payloadAmount = 0;
                                }
                                worker.deliveryPhase = 2;
                                worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                            } else if (!barracks) {
                                worker.deliveryPhase = 2;
                                worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                            }
                        }
                        if (worker.deliveryPhase === 2) {
                            worker.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                            const dist = Math.hypot(b.x - worker.x, b.z - worker.z);
                            let arrived = dist <= (b.radius || 3.0) + 2.0;
                            if (arrived) {
                                worker.state = "loadhouse_worker";
                                b.firstLoadTime = 0;
                                worker.payloadAmount = 0;
                                worker.payloadResource = null;
                            }
                        }
                    }
                }
            }
        }
    });
    processConstructionQueue(activePeasants, keeps, e => !["house", "gatehouse", "tower", "wall_column", "wall_ramp"].includes(e.type));
    processConstructionQueue(activePeasants, keeps, e => ["gatehouse", "tower", "wall_column", "wall_ramp"].includes(e.type));
    processRepairQueue(activePeasants, keeps);
}

function processRepairQueue(activePeasants, keeps) {
    function getMaxWorkers(s) {
        const maxHp = s.maxHealth || (BUILDING_TYPES[s.type] ? BUILDING_TYPES[s.type].maxHp : (s.maxHp || 100));
        const unitCost = s.type === "keep" ? 252 : (s.resourcesNeededTotal || (BUILDING_TYPES[s.type] ? (BUILDING_TYPES[s.type].cost || 10) : 10));
        const hpMissing = Math.max(0, maxHp - s.health);
        const resNeeded = (hpMissing / maxHp) * unitCost * 0.5;
        return Math.max(1, Math.ceil(resNeeded / 20));
    }

    const factions = getActiveFactions();
    factions.forEach(faction => {
        if (!isEconomyFaction(faction)) return;
        const repairSrc = (window.__gameStateCache && window.__gameStateCache._tick === simTick && window.__gameStateCache.markedForRepair[faction])
            ? window.__gameStateCache.markedForRepair[faction]
            : entities;
        if (!repairSrc || repairSrc.length === 0) return;
        let idlePeasants = activePeasants.filter(p => p.faction === faction && (p.state === "wander" || p.state === "going_home" || p.state === "idle"));
        if (idlePeasants.length === 0) return;
        const markedStructures = repairSrc.filter(e =>
            e.faction === faction &&
            e.isMarkedForRepair &&
            !e.isDead &&
            !e.isPlanned &&
            !e.isUnreachable &&
            e.health < (e.maxHealth || (BUILDING_TYPES[e.type] ? BUILDING_TYPES[e.type].maxHp : (e.maxHp || 100)))
        );
        if (markedStructures.length === 0) return;

        const currentWorkers = new Map();
        markedStructures.forEach(s => currentWorkers.set(s, 0));
        activePeasants.forEach(p => {
            if (p.faction === faction && p.state === "repairing" && p.workerBuilding) {
                if (currentWorkers.has(p.workerBuilding)) {
                    currentWorkers.set(p.workerBuilding, currentWorkers.get(p.workerBuilding) + 1);
                }
            }
        });

        let assignedInPass = true;
        while (idlePeasants.length > 0 && assignedInPass) {
            assignedInPass = false;
            for (let struct of markedStructures) {
                if (idlePeasants.length === 0) break;
                const maxW = getMaxWorkers(struct);
                const curW = currentWorkers.get(struct) || 0;
                if (curW < maxW) {
                    let bestDist = Infinity;
                    let bestIdx = -1;
                    for (let i = 0; i < idlePeasants.length; i++) {
                        const p = idlePeasants[i];
                        const dist = Math.hypot(p.x - struct.x, p.z - struct.z);
                        if (dist < bestDist) {
                            bestDist = dist;
                            bestIdx = i;
                        }
                    }
                    if (bestIdx >= 0) {
                        const p = idlePeasants.splice(bestIdx, 1)[0];
                        p.state = "repairing";
                        p.workerBuilding = struct;
                        p.targetPosition = new THREE.Vector3(struct.x, getTerrainHeight(struct.x, struct.z), struct.z);
                        p.path = null;
                        p.pathCooldown = 0;
                        p.repairFraction = 0;
                        currentWorkers.set(struct, curW + 1);
                        assignedInPass = true;
                    }
                }
            }
        }
    });
}
// Helpers
function getHorseStats(faction) {
    if (!window.__executingPvpCommand && window.__currentHorseStats && window.__currentHorseStats[faction] !== undefined && window.__currentHorseStats[faction].frame === gameFrameCount) {
        return window.__currentHorseStats[faction].stats;
    }
    const stables = (window.__gameStateCache ? window.__gameStateCache.stables.filter(s => s.faction === faction) : entities.filter(e => e.type === "stables" && e.faction === faction && !e.isDead));
    let cap = 0;
    stables.forEach(s => {
        if (s.inventory && s.inventory.horse) cap += s.inventory.horse;
    });
    let used = 0;
    entities.forEach(e => {
        if (e.faction === faction && !e.isDead) {
            if (e.type === "soldier" && e.hasHorse) used++;
            if (e.type === "loadhouse" && e.hasHorse) used++;
            if (e.type === "peasant" && e.trainingConfig && e.trainingConfig.hasHorse) used++;
        }
    });
    if (typeof soldierTrainingQueue !== 'undefined' && soldierTrainingQueue[faction]) {
        soldierTrainingQueue[faction].forEach(q => {
            if (q.hasHorse) used++;
        });
    }
    const stats = { cap, used };
    if (!window.__currentHorseStats) window.__currentHorseStats = {};
    window.__currentHorseStats[faction] = { frame: gameFrameCount, stats: stats };
    return stats;
}
let _treeSeenStampCounter = 0;
function findNearestTree(x, z) {
    let bestDist = Infinity;
    let candidate = null;
    if (buildingGridDirty) rebuildBuildingGrid();
    // Count targeting peasants to avoid crowded trees (O(N) once)
    const treeTargetCount = new Map();
    const activePeasants = window.__activeUnits || entities;
    for (let i = 0; i < activePeasants.length; i++) {
        let e = activePeasants[i];
        if (e.type === "peasant" && e.state === "woodcutter_walking_to_tree" && e.targetTree) {
            treeTargetCount.set(e.targetTree, (treeTargetCount.get(e.targetTree) || 0) + 1);
        }
    }
    
    // Determine the worker's current region
    const sx = Math.max(0, Math.min(MAP_MAX_X, Math.round(x) + MAP_HALF_W));
    const sz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(z) + MAP_HALF_H));
    const unitRegion = regionGrid[sz * MAP_WIDTH + sx];

    const startCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
    const startCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
    const maxRing = Math.max(startCellX, SPATIAL_WIDTH - 1 - startCellX, startCellZ, SPATIAL_HEIGHT - 1 - startCellZ);
    const stamp = ++_treeSeenStampCounter;

    for (let ring = 0; ring <= maxRing; ring++) {
        if (ring > 0 && bestDist < Infinity) {
            const innerMinX = (startCellX - ring + 1) * SPATIAL_CELL_SIZE - MAP_HALF_W;
            const innerMaxX = (startCellX + ring) * SPATIAL_CELL_SIZE - MAP_HALF_W;
            const innerMinZ = (startCellZ - ring + 1) * SPATIAL_CELL_SIZE - MAP_HALF_H;
            const innerMaxZ = (startCellZ + ring) * SPATIAL_CELL_SIZE - MAP_HALF_H;
            const dLeft = (startCellX - ring >= 0) ? Math.max(0, x - innerMinX) : Infinity;
            const dRight = (startCellX + ring < SPATIAL_WIDTH) ? Math.max(0, innerMaxX - x) : Infinity;
            const dTop = (startCellZ - ring >= 0) ? Math.max(0, z - innerMinZ) : Infinity;
            const dBottom = (startCellZ + ring < SPATIAL_HEIGHT) ? Math.max(0, innerMaxZ - z) : Infinity;
            const ringMinDist = Math.min(dLeft, dRight, dTop, dBottom) - 1.0;
            if (ringMinDist >= bestDist) break;
        }
        const minCX = Math.max(0, startCellX - ring);
        const maxCX = Math.min(SPATIAL_WIDTH - 1, startCellX + ring);
        const minCZ = Math.max(0, startCellZ - ring);
        const maxCZ = Math.min(SPATIAL_HEIGHT - 1, startCellZ + ring);
        for (let cz = minCZ; cz <= maxCZ; cz++) {
            const isZEdge = (cz === startCellZ - ring || cz === startCellZ + ring);
            const rowOff = cz * SPATIAL_WIDTH;
            for (let cx = minCX; cx <= maxCX; cx++) {
                if (!isZEdge && cx !== startCellX - ring && cx !== startCellX + ring) continue;
                const cellTrees = spatialGrid[rowOff + cx];
                if (!cellTrees || cellTrees.length === 0) continue;
                for (let i = 0; i < cellTrees.length; i++) {
                    const ent = cellTrees[i];
                    if (ent._treeSeenStamp === stamp) continue;
                    ent._treeSeenStamp = stamp;
                    if (ent.type === "tree" && ent.state !== "dead") {
                        let reachable = false;
                        if (unitRegion === 0) {
                            reachable = true;
                        } else {
                            const tx = Math.round(ent.x) + MAP_HALF_W;
                            const tz = Math.round(ent.z) + MAP_HALF_H;
                            for (let ox = -1; ox <= 1 && !reachable; ox++) {
                                for (let oz = -1; oz <= 1 && !reachable; oz++) {
                                    const nx = tx + ox;
                                    const nz = tz + oz;
                                    if (nx >= 0 && nx < MAP_WIDTH && nz >= 0 && nz < MAP_HEIGHT) {
                                        if (regionGrid[nz * MAP_WIDTH + nx] === unitRegion) {
                                            reachable = true;
                                        }
                                    }
                                }
                            }
                        }
                        if (!reachable) continue;
                        
                        const targetingCount = treeTargetCount.get(ent) || 0;
                        const distSq = (ent.x - x)**2 + (ent.z - z)**2;
                        const dist = Math.sqrt(distSq) + (targetingCount * 20.0);
                        if (dist < bestDist || (dist === bestDist && candidate && ent.id < candidate.id)) {
                            bestDist = dist;
                            candidate = ent;
                        }
                    }
                }
            }
        }
    }
    return candidate;
}
function findNearestDropoff(x, z, faction, onlyKeep = false) {
    let bestDist = Infinity;
    let target = null;
    const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
    const candidates = (gsc && gsc.dropoffs[faction]) ? gsc.dropoffs[faction] : (window.__buildings || entities);
    for (let i = 0; i < candidates.length; i++) {
        const ent = candidates[i];
        if (ent.state === "dead" || ent.isPlanned || ent.faction !== faction) continue;
        if (ent.type === "keep") {
            const distSq = (ent.x - x)**2 + (ent.z - z)**2;
            if (distSq < bestDist) { bestDist = distSq; target = ent; }
        } else if (ent.type === "loadhouse" && !onlyKeep) {
            const distSq = (ent.x - x)**2 + (ent.z - z)**2;
            if (distSq < bestDist && sumObjectValues(ent.storage) < 200) { bestDist = distSq; target = ent; }
        }
    }
    return target;
}
function findNearestMilitaryDropoff(x, z, faction) {
    let bestDist = Infinity;
    let target = null;
    const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
    const candidates = (gsc && gsc.militaryDropoffs[faction]) ? gsc.militaryDropoffs[faction] : (window.__buildings || entities);
    for (let i = 0; i < candidates.length; i++) {
        const ent = candidates[i];
        if (ent.state === "dead" || ent.isPlanned || ent.faction !== faction) continue;
        if (ent.type === "barracks") {
            const distSq = (ent.x - x)**2 + (ent.z - z)**2;
            if (distSq < bestDist) { bestDist = distSq; target = ent; }
        } else if (ent.type === "loadhouse") {
            const distSq = (ent.x - x)**2 + (ent.z - z)**2;
            if (distSq < bestDist && sumObjectValues(ent.storage) < 200) { bestDist = distSq; target = ent; }
        }
    }
    return target;
}
function findNearestBarracks(x, z, faction) {
    let bestDist = Infinity;
    let candidate = null;
    const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
    const candidates = (gsc && gsc.allBarracks[faction]) ? gsc.allBarracks[faction] : (window.__buildings || entities);
    for (let i = 0; i < candidates.length; i++) {
        const ent = candidates[i];
        if (ent.type === "barracks" && ent.faction === faction && ent.state !== "dead") {
            const distSq = (ent.x - x)**2 + (ent.z - z)**2;
            if (distSq < bestDist) {
                bestDist = distSq;
                candidate = ent;
            }
        }
    }
    return candidate;
}
// --- SOLDIER TRAINING PROCESS ---
window.armorLockState = false;
window.toggleMount = function(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const unitIds = selectedEntities
            .filter(e => e.faction === localFaction && ((e.type === "soldier" && e.weapon === "RoyalKnight") || e.type === "king"))
            .map(e => e.id);
        if (unitIds.length > 0) window.PvpCommands.queue({ type: "toggle_mount", unitIds: unitIds });
        return;
    }
    const ownerFac = faction || localFaction;
    const rks = selectedEntities.filter(e => e.faction === ownerFac && ((e.type === "soldier" && e.weapon === "RoyalKnight") || e.type === "king"));
    if (rks.length === 0) return;
    // Check if any are unmounted to mount them, otherwise dismount all
    const anyUnmounted = rks.some(e => !e.hasHorse);
    if (anyUnmounted) {
        const stats = getHorseStats(ownerFac);
        let available = stats.cap - stats.used;
        rks.forEach(rk => {
            if (!rk.hasHorse && available > 0) {
                rk.isMounting = true;
                rk.mountTimer = 10.0;
                // Temporarily halt them while mounting
                rk.state = "idle";
                rk.targetPosition = null;
                rk.path = null;
                available--;
            }
        });
        if (available < rks.filter(e => !e.hasHorse).length && ownerFac === localFaction) {
            showStatusLog("Not enough horses available for all units!");
        }
    } else {
        // Dismount all
        rks.forEach(rk => {
            rk.hasHorse = false;
            rk.isMounting = false;
            rk.mountTimer = 0;
            if (rk.weapon === "RoyalKnight") {
                rk.speed = 2.0;
                rk.baseSpeed = rk.speed;
            } else if (rk.type === "king") {
                rk.speed = 2.0;
                rk.baseSpeed = rk.speed;
            }
            updateUnitToSoldierMesh(rk);
        });
        updateUI();
    }
    updateSelectionHUD();
};
window.toggleArmorLock = function(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "toggle_armor_lock" });
        return;
    }
    const ownerFac = faction || localFaction;
    const fState = getFactionState(ownerFac);
    fState.armorLockState = !fState.armorLockState;
    if (ownerFac === localFaction) {
        window.armorLockState = fState.armorLockState;
        const btn = document.getElementById("btn-armor-lock");
        if (btn) {
            btn.innerHTML = getIconSVG(fState.armorLockState ? "lock_closed" : "lock_open", "ui-icon");
        }
    }
};
window.trainMercenary = function(weapon, event, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const b = selectedEntities.find(e => e.type === "mercenary_post" && e.faction === localFaction && !e.isPlanned);
        if (!b) return;
        const mult = (event && event.altKey) ? 50 : ((event && event.shiftKey) ? 10 : 1);
        window.PvpCommands.queue({ type: "train_mercenary", postId: b.id, weapon: weapon, mult: mult });
        return;
    }
    const ownerFac = faction || localFaction;
    const fRes = getFactionResources(ownerFac);
    let mult = 1;
    if (event && event.altKey) mult = 50;
    else if (event && event.shiftKey) mult = 10;
    let queuedCount = 0;
    
    for (let i = 0; i < mult; i++) {
        const b = selectedEntities.find(e => e.type === "mercenary_post" && e.faction === ownerFac && !e.isPlanned);
        if (!b) break;
        let goldCost = 0;
        if (weapon === "Grunt") goldCost = 20;
        else if (weapon === "Thug") goldCost = 177;
        else if (weapon === "Brute") goldCost = 400;
        else if (weapon === "Slinger") goldCost = 50;
        else if (weapon === "Spy") goldCost = 100;
        else if (weapon === "Assassin") goldCost = 500;
        else if (weapon === "Doppelsoldner") goldCost = 1000;
        else if (weapon === "RoyalKnight") goldCost = 1777;
        else break;
        
        if (fRes.gold < goldCost) {
            if (i === 0 && ownerFac === localFaction) {
                showStatusLog("Missing Gold! Required: " + goldCost + "g");
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            break;
        }
        fRes.gold -= goldCost;
        if (window.MatchStats) window.MatchStats.recordGoldSpent(ownerFac, "training", goldCost);
        soldierTrainingQueue[ownerFac].push({
            weapon: weapon,
            armors: [],
            hasHorse: false,
            goldCost: goldCost,
            barracksId: b.id
        });
        queuedCount++;
    }
    
    if (queuedCount > 0 && ownerFac === localFaction) {
        updateBarracksQueueUI();
        showStatusLog(queuedCount + " " + weapon + " queued for recruitment!");
        updateUI();
        updateSelectionHUD();
    }
};
window.trainUnitFromSelectedBarracks = function(weapon, event, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const b = selectedEntities.find(e => e.type === "barracks" && e.faction === localFaction && !e.isPlanned);
        if (!b) {
            showStatusLog("No player barracks selected!");
            return;
        }
        const armors = [];
        if (document.getElementById("chk-cloth")?.checked) armors.push("cloth");
        if (document.getElementById("chk-leather")?.checked) armors.push("leather");
        if (document.getElementById("chk-chain")?.checked) armors.push("chain");
        if (document.getElementById("chk-plate")?.checked) armors.push("plate");
        const hasHorse = !!document.getElementById("chk-horse")?.checked;
        const mult = (event && event.altKey) ? 50 : ((event && event.shiftKey) ? 10 : 1);
        window.PvpCommands.queue({
            type: "train_soldier",
            barracksId: b.id,
            weapon: weapon,
            mult: mult,
            armors: armors,
            hasHorse: hasHorse
        });
        return;
    }
    const ownerFac = faction || localFaction;
    const fState = getFactionState(ownerFac);
    const fRes = fState.resources;
    let mult = 1;
    if (event && event.altKey) mult = 50;
    else if (event && event.shiftKey) mult = 10;
    let queuedCount = 0;
    
    for (let i = 0; i < mult; i++) {
        const b = selectedEntities.find(e => e.type === "barracks" && e.faction === ownerFac && !e.isPlanned);
        if (!b) {
            if (i === 0 && ownerFac === localFaction) showStatusLog("No player barracks selected!");
            break;
        }
        const hasCloth = document.getElementById("chk-cloth").checked;
        const hasLeather = document.getElementById("chk-leather").checked;
        const hasChain = document.getElementById("chk-chain").checked;
        const hasPlate = document.getElementById("chk-plate").checked;
        const chkHorse = document.getElementById("chk-horse");
        const hasHorse = chkHorse ? chkHorse.checked : false;
        const armors = [];
        if (hasCloth) armors.push("cloth");
        if (hasLeather) armors.push("leather");
        if (hasChain) armors.push("chain");
        if (hasPlate) armors.push("plate");
        const goldCost = UNIT_GOLD_COSTS[weapon] || 0;
        if (fRes.gold < goldCost) {
            if (i === 0 && ownerFac === localFaction) {
                showStatusLog("Missing Gold! Required: " + goldCost + "g");
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            break;
        }
        if ((b.inventory[weapon] || 0) < 1) {
            if (i === 0 && ownerFac === localFaction) {
                showStatusLog("Missing " + weapon + " weapon inside Barracks inventory!");
                if (typeof playSfx === "function") playSfx("ui_error");
            }
            break;
        }
        const finalArmors = [];
        let missingArmor = false;
        for (let aKey of armors) {
            if ((b.inventory[aKey] || 0) < 1) {
                if (fState.armorLockState) {
                    if (i === 0 && ownerFac === localFaction) {
                        showStatusLog("Missing " + ARMORS[aKey].name + " armor inside Barracks inventory!");
                        if (typeof playSfx === "function") playSfx("ui_error");
                    }
                    missingArmor = true;
                    break;
                } else {
                    continue;
                }
            }
            finalArmors.push(aKey);
        }
        if (missingArmor) break;
        
        let finalHasHorse = hasHorse;
        let missingHorse = false;
        if (hasHorse) {
            const stats = getHorseStats(ownerFac);
            if (stats.used >= stats.cap) {
                if (fState.armorLockState) {
                    if (i === 0 && ownerFac === localFaction) {
                        showStatusLog("No available horses! Build more Stables.");
                        if (typeof playSfx === "function") playSfx("ui_error");
                    }
                    missingHorse = true;
                    break;
                } else {
                    finalHasHorse = false;
                }
            }
        }
        if (missingHorse) break;
        
        fRes.gold -= goldCost;
        if (window.MatchStats) window.MatchStats.recordGoldSpent(ownerFac, "training", goldCost);
        b.inventory[weapon]--;
        finalArmors.forEach(aKey => b.inventory[aKey]--);
        soldierTrainingQueue[ownerFac].push({
            weapon: weapon,
            armors: finalArmors,
            hasHorse: finalHasHorse,
            goldCost: goldCost,
            barracksId: b.id
        });
        queuedCount++;
    }
    if (queuedCount > 0 && ownerFac === localFaction) {
        updateBarracksQueueUI();
        showStatusLog(queuedCount + " Soldier(s) queued for training at Barracks!");
        updateUI();
        updateSelectionHUD();
    }
}
window.cancelMilitaryQueue = function(faction) {
    if (window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "cancel_queue", queueType: "soldier" });
        return;
    }
    const ownerFac = faction || localFaction;
    const queue = soldierTrainingQueue[ownerFac];
    if (!queue || queue.length === 0) return;
    const fRes = getFactionResources(ownerFac);
    queue.forEach(item => {
        fRes.gold += item.goldCost;
        if (item.goldCost > 0 && window.MatchStats) window.MatchStats.recordGoldRefunded(ownerFac, "training", item.goldCost);
        const b = entities.find(e => e.id === item.barracksId);
        if (b && b.type === "barracks") {
            b.inventory[item.weapon] = (b.inventory[item.weapon] || 0) + 1;
            item.armors.forEach(aKey => {
                b.inventory[aKey] = (b.inventory[aKey] || 0) + 1;
            });
        }
    });
    soldierTrainingQueue[ownerFac] = [];
    if (ownerFac === localFaction) {
        showStatusLog("Military training queue canceled and resources refunded.");
        updateUI();
        updateSelectionHUD();
        updateBarracksQueueUI();
    }
};
function updateBarracksQueueUI() {
    const queue = soldierTrainingQueue[localFaction] || [];
    const el = document.getElementById("barracks-queue-count");
    if (el) el.innerText = queue.length;
    const weaponCounts = {
        "Spear": 0, "Pike": 0, "Halberd": 0, "Poleaxe": 0, "Axe": 0,
        "Sword": 0, "Mace": 0, "Short Bow": 0, "Longbow": 0, "Crossbow": 0, "Grunt": 0, "Thug": 0, "Brute": 0, "Slinger": 0, "Spy": 0, "Assassin": 0, "Doppelsoldner": 0, "RoyalKnight": 0
    };
    queue.forEach(q => {
        if (weaponCounts[q.weapon] !== undefined) weaponCounts[q.weapon]++;
    });
    for (let w in weaponCounts) {
        const idStr = w === "Short Bow" ? "ShortBow" : w;
        const qEl = document.getElementById("queue-" + idStr);
        if (qEl) {
            qEl.innerText = weaponCounts[w] > 0 ? "+" + weaponCounts[w] : "";
        }
    }
}
function updateSiegeShopQueueUI() {
    const queue = siegeTrainingQueue[localFaction] || [];
    const elCount = document.getElementById("siege-queue-count");
    if (elCount) elCount.innerText = queue.length;
    const weaponCounts = {
        "Shield": 0, "Ballista": 0, "Catapult": 0, "Trebuchet": 0, "Mangonel": 0, "Ram": 0, "SiegeTower": 0
    };
    queue.forEach(q => {
        if (weaponCounts[q.type] !== undefined) weaponCounts[q.type]++;
    });
    for (let w in weaponCounts) {
        const qEl = document.getElementById("queue-" + w);
        if (qEl) {
            qEl.innerText = weaponCounts[w] > 0 ? "+" + weaponCounts[w] : "";
        }
    }
}
window.cancelSiegeQueue = function(faction) {
    if (window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "cancel_queue", queueType: "siege" });
        return;
    }
    const ownerFac = faction || localFaction;
    const queue = siegeTrainingQueue[ownerFac];
    if (!queue || queue.length === 0) return;
    const fRes = getFactionResources(ownerFac);
    queue.forEach(item => {
        const cost = SIEGE_UNIT_COSTS[item.type];
        if (cost) {
            fRes.gold += cost.gold;
            if (cost.gold > 0 && window.MatchStats) window.MatchStats.recordGoldRefunded(ownerFac, "training", cost.gold);
            fRes.wood += cost.wood;
            fRes.iron += cost.iron;
        }
    });
    siegeTrainingQueue[ownerFac] = [];
    entities.forEach(e => {
        if (e.type === "peasant" && e.state === "siege_waiting" && e.faction === ownerFac) {
            e.state = "wander";
            e.targetSiegeShop = null;
            e.trainingConfig = null;
            setEntitySimHidden(e, false);
        }
    });
    if (ownerFac === localFaction) {
        showStatusLog("Siege training queue canceled and resources refunded.");
        updateUI();
        updateSelectionHUD();
        updateSiegeShopQueueUI();
    }
};
window.trainSiegeUnitFromSelectedShop = function(type, event, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const b = selectedEntities.find(e => e.type === "siegeshop" && e.faction === localFaction && !e.isPlanned);
        if (!b) {
            showStatusLog("No player siege shop selected!");
            return;
        }
        const mult = (event && event.altKey) ? 50 : ((event && event.shiftKey) ? 10 : 1);
        window.PvpCommands.queue({ type: "train_siege", shopId: b.id, siegeType: type, mult: mult });
        return;
    }
    const ownerFac = faction || localFaction;
    const fRes = getFactionResources(ownerFac);
    let mult = 1;
    if (event && event.altKey) mult = 50;
    else if (event && event.shiftKey) mult = 10;
    let queuedCount = 0;
    
    for (let i = 0; i < mult; i++) {
        const b = selectedEntities.find(e => e.type === "siegeshop" && e.faction === ownerFac && !e.isPlanned);
        if (!b) {
            if (i === 0 && ownerFac === localFaction) showStatusLog("No player siege shop selected!");
            break;
        }
        const cost = SIEGE_UNIT_COSTS[type];
        if (!cost) break;
        if (fRes.gold < cost.gold) { if (i === 0 && ownerFac === localFaction) { showStatusLog("Missing Gold! Required: " + cost.gold + "g"); if (typeof playSfx === "function") playSfx("ui_error"); } break; }
        if (fRes.wood < cost.wood) { if (i === 0 && ownerFac === localFaction) { showStatusLog("Missing Wood! Required: " + cost.wood); if (typeof playSfx === "function") playSfx("ui_error"); } break; }
        if (fRes.iron < cost.iron) { if (i === 0 && ownerFac === localFaction) { showStatusLog("Missing Iron! Required: " + cost.iron); if (typeof playSfx === "function") playSfx("ui_error"); } break; }
        fRes.gold -= cost.gold;
        if (window.MatchStats) window.MatchStats.recordGoldSpent(ownerFac, "training", cost.gold);
        fRes.wood -= cost.wood;
        fRes.iron -= cost.iron;
        siegeTrainingQueue[ownerFac].push({
            type: type,
            peasantsNeeded: cost.peasants,
            peasantsGathered: 0,
            shopId: b.id
        });
        queuedCount++;
    }
    
    if (queuedCount > 0 && ownerFac === localFaction) {
        updateSiegeShopQueueUI();
        showStatusLog(queuedCount + " " + type + " queued for construction!");
        updateUI();
        updateSelectionHUD();
    }
}
function applyEquipmentStats(peasant, config) {
    peasant.weapon = config.weapon;
    peasant.armors = config.armors;
    peasant.hasHorse = config.hasHorse || false;
    const base = BASE_STATS.soldier;
    const weaponConfig = WEAPONS[config.weapon] || WEAPONS["Sword"];
    let totalHpMod = weaponConfig.hpMod || 0;
    let totalSpeedMod = weaponConfig.speedMod || 0;
    let totalArmorMod = base.armor;
    config.armors.forEach(aKey => {
        const a = ARMORS[aKey];
        if (a) {
            totalHpMod += a.hpMod;
            totalSpeedMod += a.speedMod;
            totalArmorMod += a.armorMod;
        }
    });
    peasant.maxHealth = base.maxHp + totalHpMod;
    peasant.health = peasant.maxHealth;
    peasant.armor = totalArmorMod;
    peasant.speed = base.speed * (1.0 + totalSpeedMod) + (peasant.hasHorse ? 1.625 : 0.0);
    if (config.weapon === "Thug") {
        peasant.maxHealth = 177;
        peasant.health = 177;
        peasant.armor = 3;
        peasant.speed = 2.77;
    } else if (config.weapon === "Doppelsoldner") {
        peasant.maxHealth = 177;
        peasant.health = 177;
        peasant.armor = 4;
        peasant.speed = 2.5;
    } else if (config.weapon === "Brute") {
        peasant.maxHealth = 400;
        peasant.health = 400;
        peasant.armor = 0;
        peasant.speed = 2.68;
    } else if (config.weapon === "Slinger") {
        peasant.maxHealth = 50;
        peasant.health = 50;
    } else if (config.weapon === "RoyalKnight") {
        peasant.maxHealth = 500;
        peasant.health = 500;
        peasant.armor = 5;
        peasant.speed = 2.0 + (peasant.hasHorse ? 1.625 : 0.0);
    } else if (config.weapon === "Assassin") {
        peasant.maxHealth += 7;
        peasant.health = peasant.maxHealth;
        peasant.armor += 1;
    }
    peasant.baseSpeed = peasant.speed;
    peasant.radius = base.radius;
    peasant.height = base.height;
    updateUnitToSoldierMesh(peasant);
}
function applyCommandToUnit(unit, cmd) {
    if (unit.isMounting) {
        unit.isMounting = false;
        unit.mountTimer = 0;
    }
    if (unit.state === "training" && unit.trainingConfig && unit.targetBarracks && cmd.state !== "training") {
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
        if (unit.faction === localFaction) updateBarracksQueueUI();
    }
    if (unit.state === "siege_training" && unit.trainingConfig && unit.targetSiegeShop && cmd.state !== "siege_training") {
        const sq = siegeTrainingQueue[unit.faction];
        if (sq) {
            const order = sq.find(q => q.shopId === unit.targetSiegeShop.id && q.type === unit.trainingConfig.type);
            if (order && order.peasantsDispatched > 0) {
                order.peasantsDispatched--;
            }
        }
        unit.targetSiegeShop = null;
        unit.trainingConfig = null;
        if (unit.faction === localFaction) updateSiegeShopQueueUI();
    }
    if (unit.isWagon && cmd.state !== "wagon_delivering") {
        revertWagonToPeasant(unit, true);
    }
    unit.timeNearTarget = 0;
    unit.savedFightMoveDest = null;
    unit.helpTarget = cmd.helpTarget || null;
    unit.savedHelpTarget = cmd.helpTarget || null;
    unit.path = null;
    unit.pathCooldown = 0;
    unit.workerBuilding = cmd.workerBuilding !== undefined ? cmd.workerBuilding : null;
    if (cmd.payloadResource !== undefined && cmd.payloadResource !== null) {
        unit.payloadResource = cmd.payloadResource;
    } else if (!unit.payloadAmount || unit.payloadAmount <= 0) {
        unit.payloadResource = null;
    }
    unit.intendedFetchAmount = cmd.intendedFetchAmount || 0;
    unit.state = cmd.state;
    unit.targetPosition = cmd.targetPosition ? cmd.targetPosition.clone() : null;
    unit.targetEntity = cmd.targetEntity;
    unit.isExplicitAttack = (cmd.state === "attacking" || cmd.state === "attack_ground");
    unit.inCombatRange = false;
    unit.fightMoveDestination = cmd.fightMoveDestination ? cmd.fightMoveDestination.clone() : null;
    if (cmd.timeStationary !== undefined) unit.timeStationary = cmd.timeStationary;
}
function processNextCommand(unit) {
    if (unit.commandQueue && unit.commandQueue.length > 0) {
        const nextCmd = unit.commandQueue.shift();
        applyCommandToUnit(unit, nextCmd);
        return true;
    }
    return false;
}
function _quantizePvpCoord(v) {
    return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
}
function _quantizePvpVec3(pos) {
    if (!pos || typeof pos.x !== "number") return null;
    const out = { x: _quantizePvpCoord(pos.x), z: _quantizePvpCoord(pos.z) };
    if (typeof pos.y === "number" && Number.isFinite(pos.y)) {
        out.y = _quantizePvpCoord(pos.y);
    }
    return out;
}
function enqueueOrExecute(unit, e, cmd) {
    if (window.isPvpCommandMode && window.isPvpCommandMode()) {
        if (unit && unit.faction === localFaction) {
            const pvpOrder = {
                type: "unit_order",
                unitId: unit.id,
                state: cmd.state
            };
            if (e && e.shiftKey) pvpOrder.shift = true;
            const tPos = _quantizePvpVec3(cmd.targetPosition);
            if (tPos) pvpOrder.targetPos = tPos;
            if (cmd.targetEntity && cmd.targetEntity.id !== undefined && cmd.targetEntity.id !== null) {
                pvpOrder.targetEntityId = cmd.targetEntity.id;
            }
            if (cmd.helpTarget) {
                if (cmd.helpTarget.id !== undefined && cmd.helpTarget.id !== null) {
                    pvpOrder.helpTargetId = cmd.helpTarget.id;
                } else if (typeof cmd.helpTarget.x === "number") {
                    const hPos = _quantizePvpVec3(cmd.helpTarget);
                    if (hPos) pvpOrder.helpTargetPos = hPos;
                }
            }
            if (cmd.workerBuilding && cmd.workerBuilding.id !== undefined && cmd.workerBuilding.id !== null) {
                pvpOrder.workerBuildingId = cmd.workerBuilding.id;
            }
            if (cmd.payloadResource) pvpOrder.payloadResource = cmd.payloadResource;
            if (cmd.intendedFetchAmount) pvpOrder.intendedFetchAmount = cmd.intendedFetchAmount;
            const fmDest = _quantizePvpVec3(cmd.fightMoveDestination);
            if (fmDest) pvpOrder.fightMoveDest = fmDest;
            if (cmd.timeStationary !== undefined && cmd.timeStationary !== null) {
                pvpOrder.timeStationary = cmd.timeStationary;
            }
            window.PvpCommands.queue(pvpOrder);
        }
        return;
    }
    if (e.shiftKey) {
        unit.commandQueue = unit.commandQueue || [];
        unit.commandQueue.push(cmd);
        if (unit.state === "idle" || unit.state === "wander") {
            processNextCommand(unit);
        }
    } else {
        unit.commandQueue = [];
        applyCommandToUnit(unit, cmd);
    }
}
function convertPeasantToSoldier(peasant, barracks) {
    const config = peasant.trainingConfig || { weapon: "Sword", armors: [] };
    peasant.type = "soldier";
    peasant.state = "idle";
    if (config.weapon && WEAPONS[config.weapon] && (WEAPONS[config.weapon].type === "bow" || WEAPONS[config.weapon].type === "crossbow")) {
        peasant.isAggro = false;
    } else {
        peasant.isAggro = true;
    }
    applyEquipmentStats(peasant, config);
    if (window.MatchStats) {
        const isMerc = window.MatchStats.isMercenaryWeapon(config.weapon);
        window.MatchStats.recordUnitTrained(peasant.faction, isMerc ? "mercenary" : "soldier");
    }
    if (config.weapon === "Spy") {
        peasant.isDisguised = true;
        peasant.disguiseTimer = 0;
    }
    if (barracks.rallyCommand) {
        peasant.targetPosition = barracks.rallyCommand.targetPosition.clone();
        peasant.state = barracks.rallyCommand.state;
        if (peasant.state === "fightmove") {
            peasant.fightMoveDestination = peasant.targetPosition.clone();
        }
        if (peasant.state === "help") {
            peasant.helpTarget = peasant.targetPosition.clone();
            peasant.savedHelpTarget = peasant.targetPosition.clone();
        }
        peasant.targetEntity = barracks.rallyCommand.targetEntity || null;
        peasant.isExplicitAttack = (peasant.state === "fightmove" && peasant.targetEntity);
    } else if (barracks.rallyPoint) {
        peasant.targetPosition = barracks.rallyPoint.clone();
        peasant.state = "moving";
        peasant.isExplicitAttack = false;
        peasant.targetEntity = null;
    } else {
        const angle = GameRNG.sim.angle();
        const finalX = barracks.x + Math.cos(angle) * 4.5;
        const finalZ = barracks.z + Math.sin(angle) * 4.5;
        peasant.targetPosition = new THREE.Vector3(finalX, getTerrainHeight(finalX, finalZ), finalZ);
    }
    showStatusLog("Trained: " + config.weapon + " (" + config.armors.join("+") + ")");
    if (peasant.faction === localFaction && typeof playSfxAt === "function") {
        playSfxAt("unit_trained", barracks.x, barracks.z);
    }
        updateUI();
}

window.disbandUnit = function(id, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "disband_units", unitIds: [id] });
        return;
    }
    const ownerFac = faction || localFaction;
    const ent = entities.find(e => e.id === id);
    if (!ent || ent.faction !== ownerFac || ent.type === "peasant" || ent.type === "king" || BUILDING_TYPES[ent.type]) return;
    performDisband(ent);
    if (ownerFac === localFaction) updateSelectionHUD();
};

window.disbandSelectedUnits = function(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const unitIds = selectedEntities
            .filter(ent => ent.faction === localFaction && ent.type !== "peasant" && ent.type !== "king" && !BUILDING_TYPES[ent.type])
            .map(ent => ent.id);
        if (unitIds.length > 0) window.PvpCommands.queue({ type: "disband_units", unitIds: unitIds });
        return;
    }
    const ownerFac = faction || localFaction;
    const toDisband = selectedEntities.filter(ent => ent.faction === ownerFac && ent.type !== "peasant" && ent.type !== "king" && !BUILDING_TYPES[ent.type]);
    toDisband.forEach(ent => performDisband(ent));
    if (ownerFac === localFaction) updateSelectionHUD();
};

function performDisband(ent) {
    if (window.MatchStats) window.MatchStats.recordUnitDisbanded(ent.faction);
    const pct = ent.health / ent.maxHealth;
    const config = { weapon: ent.weapon, armors: [...(ent.armors || [])], hasHorse: ent.hasHorse };
    const disbandGoods = (config.weapon || config.armors.length > 0 || config.hasHorse) ? config : null;
    const isSelected = selectedEntities.includes(ent);
    
    if (ent.pilots && ent.pilots.length > 0) {
        ent.pilots.forEach(p => {
            p.state = "wander";
            setEntitySimHidden(p, false);
            p.x = ent.x + (GameRNG.sim.next() - 0.5) * 0.8;
            p.z = ent.z + (GameRNG.sim.next() - 0.5) * 0.8;
            p.y = getTerrainHeight(p.x, p.z);
            let mesh = buildEntityMesh(p);
            p.mesh = mesh;
            scene.add(mesh);
            mesh.position.set(p.x, p.y, p.z);
            if (isSelected) {
                selectedEntities.push(p);
            }
        });
        ent.pilots = [];
    } else {
        // Create new peasant (will be added to the end of entities array)
        createEntity("peasant", ent.faction, ent.x, ent.z, false, ent.homeBuilding);
        const peasant = entities[entities.length - 1];
        peasant.maxHealth = 50;
        peasant.health = Math.max(1, Math.floor(50 * pct));
        peasant.sillyName = ent.sillyName || peasant.sillyName;
        peasant.spawnTime = ent.spawnTime || peasant.spawnTime;
        
        if (disbandGoods) {
            peasant.state = "returning_payload"; // intercepting our custom payload logic
            peasant.disbandGoods = disbandGoods;
            const b = findNearestBarracks(peasant.x, peasant.z, peasant.faction);
            if (b) {
                peasant.targetPosition = new THREE.Vector3(b.x, getTerrainHeight(b.x, b.z), b.z);
                peasant.targetBuilding = b;
            } else {
                peasant.state = "wander";
            }
        } else {
            peasant.state = "wander";
        }
        if (isSelected) {
            selectedEntities.push(peasant);
        }
    }
    
    // Remove old soldier silently
    ent.state = "dead";
    ent.isDead = true;
    selectedEntities = selectedEntities.filter(e => e !== ent);
    if (ent.mesh) { scene.remove(ent.mesh); disposeHierarchy(ent.mesh); }
    if (ent.healthBar) {
        scene.remove(ent.healthBar);
        if (ent.healthBar.material) {
            if (ent.healthBar.material.map) ent.healthBar.material.map.dispose();
            ent.healthBar.material.dispose();
        }
        if (ent.healthTexture) ent.healthTexture.dispose();
        ent.healthBar = null;
    }
    
    if (ent.homeBuilding && ent.homeBuilding.spawnedPeasants) {
        ent.homeBuilding.spawnedPeasants = ent.homeBuilding.spawnedPeasants.filter(p => p !== ent);
    }
    
    const idx = entities.indexOf(ent);
    if (idx > -1) {
        // Deferred array removal handled at end of simulation tick
        ent.isDisbanded = true;
    }
}

