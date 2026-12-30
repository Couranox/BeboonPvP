// --- GAME LOOP (FIXED-TIMESTEP SIMULATION + RENDER) ---
let lastTime = 0;

function clearUnreachableBlueprints() {
    entities.forEach(e => {
        if (e.isUnreachable) {
            e.isUnreachable = false;
            if (e.mesh) {
                e.mesh.traverse(c => {
                    if (c.isMesh && c.material) {
                        if (e.isPlanned && c.material.color) {
                            if (typeof makeMaterialUnique === "function") makeMaterialUnique(c);
                            c.material.color.setHex(0x00ff00);
                        } else if (e.isZzz && window.applyZzzTint) {
                            window.applyZzzTint(e, true);
                        } else if (c.material.emissive && c.material.origEmissive !== undefined) {
                            if (typeof makeMaterialUnique === "function") makeMaterialUnique(c);
                            c.material.emissive.setHex(c.material.origEmissive);
                        }
                    }
                });
            }
        }
    });
}

function stepSimulation(deltaTime) {
    if (gameDifficulty === "pvp" && window.PvpLockstep) {
        window.PvpLockstep.onBeforeSimTick(simTick);
    }
    simTick++;
    gameFrameCount = simTick;
    window.pathNodesEvaluatedThisFrame = 0;
    globalGameTime += deltaTime;

    unreachableClearTimer -= deltaTime;
    if (unreachableClearTimer <= 0) {
        unreachableClearTimer += 3.0;
        clearUnreachableBlueprints();
    }

    if (needsPathGridUpdate) {
        updatePathGrid();
        needsPathGridUpdate = false;
    }
    if (needsRegionGridUpdate) {
        updateRegionGrid();
        needsRegionGridUpdate = false;
    }

    if (!window.__activeUnits) window.__activeUnits = [];
    if (!window.__combatants) window.__combatants = [];
    if (!window.__buildings) window.__buildings = [];
    if (!window.__activeShields) window.__activeShields = [];
    let activeUnits = window.__activeUnits;
    let combatants = window.__combatants;
    let buildings = window.__buildings;
    let activeShields = window.__activeShields;

    if (!isGameOver) {
        if (simTick % 30 === 0) handleSpawning(deltaTime * 30);
        if (simTick % 60 === 1 && window.MatchStats) window.MatchStats.sampleSnapshots();
        window.autoTradeTimer = (window.autoTradeTimer || 0) + deltaTime;
        if (window.autoTradeTimer >= 1.0) {
            window.autoTradeTimer -= 1.0;
            if (window.handleAutoTrade) {
                const _atFacs = getAliveFactions();
                for (let _ati = 0; _ati < _atFacs.length; _ati++) {
                    const _af = _atFacs[_ati];
                    if (isEconomyFaction(_af)) window.handleAutoTrade(_af);
                }
            }
        }

        window.__activeUnits.length = 0;
        window.__combatants.length = 0;
        window.__buildings.length = 0;
        window.__activeShields.length = 0;

        entities.forEach(e => {
            if (e.state !== "dead") {
                const isUnit = e.type === "king" || e.type === "soldier" || e.type === "peasant" || e.type === "logistics_wagon" || (typeof e.type === "string" && e.type.startsWith("siege_"));
                if (isUnit) {
                    const maxHp = Math.max(1, e.maxHealth || (BASE_STATS[e.type] && BASE_STATS[e.type].maxHp) || e.maxHp || 100);
                    if (e.healCooldown > 0) {
                        e.healCooldown -= deltaTime;
                    } else if (e.health < maxHp) {
                        if (e.healCooldown === undefined) {
                            e.healCooldown = 10.0;
                        } else {
                            e.health = Math.min(maxHp, e.health + 1);
                            e.healCooldown = Math.max(0.1, 500.0 / maxHp);
                        }
                    }
                }
            }
            if (e.state !== "dead" && e.state !== "siege_pilot") {
                if (e.type === "siege_shield") {
                    activeShields.push(e);
                }
                if (e.baseSpeed > 0) {
                    e.prevX = e.x;
                    e.prevY = e.y;
                    e.prevZ = e.z;
                    e.prevRotY = e.rotationY !== undefined ? e.rotationY : 0;
                    e._frameStartX = e.x;
                    e._frameStartZ = e.z;
                    e._frameStartY = e.y;
                    activeUnits.push(e);
                    // Add purely idle/military units to spatial grid
                    if (!(e.type === "peasant" && WORKER_STATES.has(e.state))) {
                        combatants.push(e);
                    }
                } else {
                    buildings.push(e);
                }
            }
        });

        if (!window.__gameStateCache) window.__gameStateCache = {
            _tick: -1,
            redKeep: null, blueKeep: null,
            redHouses: [], blueHouses: [],
            redBarracks: [], blueBarracks: [],
            keeps: { red: null, orange: null, blue: null, purple: null },
            houses: { red: [], orange: [], blue: [], purple: [] },
            barracks: { red: [], orange: [], blue: [], purple: [] },
            stables: [], plannedBuildings: [], trees: [],
            econBuildings: [],
            loadhouses: [],
            healthbarBuildings: [],
            dropoffs: { red: [], orange: [], blue: [], purple: [] },
            militaryDropoffs: { red: [], orange: [], blue: [], purple: [] },
            allBarracks: { red: [], orange: [], blue: [], purple: [] },
            markedForRepair: { red: [], orange: [], blue: [], purple: [] }
        };
        const gsc = window.__gameStateCache;
        gsc._tick = simTick;
        gsc.redKeep = null; gsc.blueKeep = null;
        gsc.redHouses.length = 0; gsc.blueHouses.length = 0;
        gsc.redBarracks.length = 0; gsc.blueBarracks.length = 0;
        gsc.stables.length = 0; gsc.plannedBuildings.length = 0; gsc.trees.length = 0;
        gsc.econBuildings.length = 0;
        gsc.loadhouses.length = 0;
        gsc.healthbarBuildings.length = 0;
        for (let fi = 0; fi < ALL_FACTIONS.length; fi++) {
            const ff = ALL_FACTIONS[fi];
            gsc.keeps[ff] = null;
            gsc.houses[ff].length = 0;
            gsc.barracks[ff].length = 0;
            gsc.dropoffs[ff].length = 0;
            gsc.militaryDropoffs[ff].length = 0;
            gsc.allBarracks[ff].length = 0;
            gsc.markedForRepair[ff].length = 0;
        }

        if (!window.registerEntityInGameStateCache) {
            window.registerEntityInGameStateCache = function(e) {
                const c = window.__gameStateCache;
                if (!c || !e || e.state === "dead" || e.state === "siege_pilot" || e.baseSpeed > 0) return;
                const t = e.type;
                const fac = e.faction;
                const validFac = isValidFaction(fac);
                if (t === "tree") {
                    c.trees.push(e);
                    return;
                }
                if (t !== "gold" && t !== "iron" && t !== "stone") {
                    if (e.isPlanned || (t !== "wall_column" && t !== "wall_ramp" && t !== "gatehouse" && t !== "house" && t !== "keep")) {
                        c.econBuildings.push(e);
                    }
                    if (t !== "tower_tile" && t !== "wall_column" && t !== "wall_ramp" && t !== "gatehouse" && t !== "tower") {
                        c.healthbarBuildings.push(e);
                    }
                }
                if (t === "barracks" && validFac) {
                    c.allBarracks[fac].push(e);
                }
                if (t === "loadhouse") {
                    c.loadhouses.push(e);
                }
                if (e.isPlanned) {
                    c.plannedBuildings.push(e);
                    return;
                }
                if (e.isMarkedForRepair && !e.isDead && validFac) {
                    c.markedForRepair[fac].push(e);
                }
                if (t === "keep" && validFac) {
                    c.keeps[fac] = e;
                    c.dropoffs[fac].push(e);
                    if (fac === "red") c.redKeep = e;
                    else if (fac === "blue") c.blueKeep = e;
                } else if (t === "house" && validFac) {
                    c.houses[fac].push(e);
                    if (fac === "red") c.redHouses.push(e);
                    else if (fac === "blue") c.blueHouses.push(e);
                } else if (t === "barracks" && validFac) {
                    c.barracks[fac].push(e);
                    c.militaryDropoffs[fac].push(e);
                    if (fac === "red") c.redBarracks.push(e);
                    else if (fac === "blue") c.blueBarracks.push(e);
                } else if (t === "loadhouse" && validFac) {
                    c.dropoffs[fac].push(e);
                    c.militaryDropoffs[fac].push(e);
                } else if (t === "stables") {
                    c.stables.push(e);
                }
            };
        }

        for (let i = 0; i < buildings.length; i++) {
            window.registerEntityInGameStateCache(buildings[i]);
        }

        activeUnits.forEach(e => {
            if (e.type === "peasant") {
                // Self-healing: rescue any workers who were left invisible in limbo
                if ((e.state === "wander" || e.state === "idle" || !e.workerBuilding) && e.state !== "siege_waiting" && e.isSimHidden) {
                    setEntitySimHidden(e, false);
                    e.y = getTerrainHeight(e.x, e.z);
                    if (e.mesh) e.mesh.position.set(e.x, e.y, e.z);
                }
                if (e.state === "wander" || e.state === "idle") {
                    if (e.state === "idle" && !e.targetPosition) e.state = "wander";
                    handlePeasantWander(e, deltaTime);
                }
            }
            if (e.state === "help" && e.helpTarget) {
                if (e.helpTarget.state === "dead") {
                    e.state = (e.type === "peasant") ? "wander" : "idle";
                    e.helpTarget = null;
                    e.savedHelpTarget = null;
                    e.path = null;
                } else {
                    const dist = Math.hypot(e.x - e.helpTarget.x, e.z - e.helpTarget.z);
                    if (dist > 3.0) {
                        if (!e.path || e.pathCooldown <= 0) {
                            const angle = (e.id * 1.37) % (Math.PI * 2);
                            const offsetR = 1.0 + (e.id % 2);
                            const tx = e.helpTarget.x + Math.cos(angle) * offsetR;
                            const tz = e.helpTarget.z + Math.sin(angle) * offsetR;
                            e.targetPosition = new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
                            e.pathCooldown = 1.0;
                        }
                    } else {
                        e.path = null;
                    }
                }
            }
        });
        if (typeof runAllBotAIs === "function") {
            runAllBotAIs(deltaTime);
        } else if (gameDifficulty === "test") {
            runAI(deltaTime);
        } else if (gameDifficulty !== "pvp") {
            runHardModeAI(deltaTime);
        }
        if (simTick % 15 === 0) updateDefenses(deltaTime * 15);
        // --- FOOD CONSUMPTION, STARVATION & HOMELESSNESS ---
        const econFactions = getAliveFactions().filter(f => isEconomyFaction(f));
        econFactions.forEach(fac => {
            const fState = getFactionState(fac);
            const fRes = fState.resources;
            const keep = getFactionKeep(fac);

            fState.foodTimer -= deltaTime;
            if (fac === localFaction) globalFoodTimer = fState.foodTimer;
            if (fState.foodTimer <= 0) {
                fState.foodTimer = 20.0;
                if (fac === localFaction) globalFoodTimer = 20.0;
                const facInfantry = entities.filter(e => e.faction === fac && e.state !== "dead" && (e.type === "peasant" || (e.type === "soldier" && !e.hasHorse)));
                const facCavalry = entities.filter(e => e.faction === fac && e.state !== "dead" && e.type === "soldier" && e.hasHorse);
                const facSiege = entities.filter(e => e.faction === fac && e.state !== "dead" && e.type.startsWith("siege_"));
                let siegePeasants = 0;
                facSiege.forEach(s => {
                    if (s.type === "siege_shield") siegePeasants += 1;
                    else if (s.type === "siege_ballista" || s.type === "siege_catapult" || s.type === "siege_mangonel" || s.type === "siege_ram") siegePeasants += 2;
                    else if (s.type === "siege_trebuchet" || s.type === "siege_tower") siegePeasants += 3;
                });
                let needed = facInfantry.length * 1 + facCavalry.length * 2 + siegePeasants;
                let premiumConsumed = Math.min(needed, fRes.premium_food);
                fRes.premium_food -= premiumConsumed;
                needed -= premiumConsumed;
                if (premiumConsumed > 0) {
                    fRes.gold += premiumConsumed * 1;
                    if (window.MatchStats) window.MatchStats.recordLuxuryConsumed(fac, "premium_food", premiumConsumed, premiumConsumed * 1);
                    if (keep) {
                        spawnFloatingText("+" + premiumConsumed + " Gold", keep.x, keep.y + 4.0, keep.z, 0xffd700);
                    }
                }
                let peopleCount = facInfantry.length + facCavalry.length + siegePeasants;
                let brewConsumed = Math.min(peopleCount, fRes.brew || 0);
                if (brewConsumed > 0) {
                    fRes.brew -= brewConsumed;
                    fRes.gold += brewConsumed * 4;
                    if (window.MatchStats) window.MatchStats.recordLuxuryConsumed(fac, "brew", brewConsumed, brewConsumed * 4);
                    if (keep) {
                        spawnFloatingText("+" + (brewConsumed * 4) + " Gold (Brew)", keep.x, keep.y + 4.5, keep.z, 0xffd700);
                    }
                }
                let furnConsumed = Math.min(peopleCount, fRes.furniture || 0);
                if (furnConsumed > 0) {
                    fRes.furniture -= furnConsumed;
                    fRes.gold += furnConsumed * 7;
                    if (window.MatchStats) window.MatchStats.recordLuxuryConsumed(fac, "furniture", furnConsumed, furnConsumed * 7);
                    if (keep) {
                        spawnFloatingText("+" + (furnConsumed * 7) + " Gold (Furn)", keep.x, keep.y + 5.0, keep.z, 0xffd700);
                    }
                }
                let gemConsumed = Math.min(peopleCount, fRes.gem || 0);
                if (gemConsumed > 0) {
                    fRes.gem -= gemConsumed;
                    fRes.gold += gemConsumed * 121;
                    if (window.MatchStats) window.MatchStats.recordLuxuryConsumed(fac, "gem", gemConsumed, gemConsumed * 121);
                    if (keep) {
                        spawnFloatingText("+" + (gemConsumed * 121) + " Gold (Gem)", keep.x, keep.y + 5.5, keep.z, 0x00ffff);
                    }
                }
                let waresConsumed = Math.min(peopleCount, fRes.fine_wares || 0);
                if (waresConsumed > 0) {
                    fRes.fine_wares -= waresConsumed;
                    fRes.gold += waresConsumed * 10;
                    if (window.MatchStats) window.MatchStats.recordLuxuryConsumed(fac, "fine_wares", waresConsumed, waresConsumed * 10);
                    if (keep) {
                        spawnFloatingText("+" + (waresConsumed * 10) + " Gold (Wares)", keep.x, keep.y + 6.0, keep.z, 0xe0e0e0);
                    }
                }
                fRes.food -= needed;
                if (fRes.food < 0) fRes.food = 0;
                if (fac === localFaction) window.uiNeedsUpdate = true;
            }
        });

        starvationTimer -= deltaTime;
        if (starvationTimer <= 0) {
            starvationTimer = 1.0;
            econFactions.forEach(fac => {
                const fRes = getFactionResources(fac);
                if (fRes.food <= 0 && (!fRes.premium_food || fRes.premium_food <= 0)) {
                    let starvingGroup = entities.filter(e => e.faction === fac && e.state !== "dead" && e.type === "peasant" && !(e.homeBuilding && e.homeBuilding.type === "keep"));
                    if (starvingGroup.length === 0) {
                        starvingGroup = entities.filter(e => e.faction === fac && e.state !== "dead" && e.type === "soldier");
                    }
                    if (starvingGroup.length > 0) {
                        starvingGroup.sort((a, b) => b.id - a.id); // Youngest first (highest id)
                        const numToStarve = Math.ceil(starvingGroup.length * 0.1);
                        for (let i = 0; i < numToStarve; i++) {
                            let target = starvingGroup[i];
                            if (target.state === "siege_waiting") {
                                continue; // Skip waiting peasants so they don't die invisibly at the shop
                            }
                            if (target.state === "siege_pilot") {
                                let parentSiege = entities.find(e => e.type.startsWith("siege_") && e.state !== "dead" && e.pilots && e.pilots.includes(target));
                                if (parentSiege) {
                                    target = parentSiege;
                                }
                            }
                            let maxHealthForPercent = target.maxHealth || target.maxHp || (target.type && target.type.startsWith("siege_") ? 200 : 50);
                            let dmgAmount = Math.max(1, Math.floor(maxHealthForPercent * 0.10));
                            target.health -= dmgAmount;
                            target.healCooldown = 10.0;
                            spawnFloatingText("-" + dmgAmount + " Starved", target.x, target.y + (target.height || 1) + 0.5, target.z, 0xff0000);
                            if (target.health <= 0 && target.state !== "dead") {
                                if (window.MatchStats) window.MatchStats.recordAttritionalDeath(target.faction, "starvation");
                                triggerDeath(target, null);
                            }
                        }
                    }
                }
            });
            // Homelessness Logic
            let homeless = entities.filter(e =>
                (e.type === "peasant" || e.type === "soldier" || e.state === "siege_pilot") &&
                e.state !== "dead" &&
                (!e.homeBuilding || e.homeBuilding.state === "dead")
            );
            homeless.sort((a, b) => a.id - b.id);
            let homes = entities.filter(e =>
                (e.type === "keep" || e.type === "house") &&
                e.state !== "dead" && !e.isPlanned
            );
            for (let pop of homeless) {
                let viableHomes = homes.filter(h => h.faction === pop.faction && (h.spawnedPeasants ? h.spawnedPeasants.filter(p=>!p.isDead).length : 0) < BUILDING_TYPES[h.type].peasantCap);
                if (viableHomes.length > 0) {
                    viableHomes.sort((a, b) => a.id - b.id);
                    let newHome = viableHomes[0];
                    if (pop.homeBuilding && pop.homeBuilding.spawnedPeasants) {
                        pop.homeBuilding.spawnedPeasants = pop.homeBuilding.spawnedPeasants.filter(p => p !== pop);
                    }
                    pop.homeBuilding = newHome;
                    if (!newHome.spawnedPeasants) newHome.spawnedPeasants = [];
                    newHome.spawnedPeasants.push(pop);
                } else {
                    if (isEconomyFaction(pop.faction)) {
                        const fRes = getFactionResources(pop.faction);
                        let drawEntity = pop;
                        if (pop.state === "siege_pilot") {
                            let parentSiege = entities.find(e => e.type.startsWith("siege_") && e.state !== "dead" && e.pilots && e.pilots.includes(pop));
                            if (parentSiege) drawEntity = parentSiege;
                        }
                        if (fRes.gold > 0) {
                            fRes.gold -= 1;
                            if (window.MatchStats) window.MatchStats.recordGoldSpent(pop.faction, "homeless", 1);
                            if (!drawEntity.isSimHidden) {
                                spawnFloatingText("-1 Gold (Homeless)", drawEntity.x, drawEntity.y + (drawEntity.height || 1) + 0.5, drawEntity.z, 0xff0000);
                            }
                            if (pop.faction === localFaction) window.uiNeedsUpdate = true;
                        } else {
                            let dmg = Math.max(1, Math.floor((drawEntity.maxHealth || drawEntity.maxHp || 50) * 0.10));
                            drawEntity.health -= dmg;
                            drawEntity.healCooldown = 10.0;
                            if (!drawEntity.isSimHidden) {
                                spawnFloatingText("-" + dmg + " Homeless HP", drawEntity.x, drawEntity.y + (drawEntity.height || 1) + 0.5, drawEntity.z, 0xff0000);
                            }
                            if (drawEntity.health <= 0 && drawEntity.state !== "dead") {
                                if (window.MatchStats) window.MatchStats.recordAttritionalDeath(drawEntity.faction, "homeless");
                                triggerDeath(drawEntity, null);
                            }
                        }
                    }
                }
            }
        }
        // Economy Harvesting & Workshop loops
        updateEconomyWorkers(deltaTime, activeUnits, buildings);
        handleMovementAndCollisions(deltaTime, activeUnits, buildings);
        handleCombat(deltaTime, combatants);
        updateProjectiles(deltaTime, activeShields);

        // Spy Disguise Logical Mechanic
        activeUnits.forEach(unit => {
            if (unit.weapon === "Spy" && unit.state !== "dead") {
                if (unit.disguiseTimer > 0) {
                    unit.disguiseTimer -= deltaTime;
                    if (unit.disguiseTimer <= 0) {
                        unit.isDisguised = true;
                    }
                }
                // Check collisions to break disguise
                if (unit.isDisguised) {
                    let broken = false;
                    const uCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((unit.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
                    const uCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((unit.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
                    for(let dx=-1; dx<=1 && !broken; dx++) {
                        for(let dz=-1; dz<=1 && !broken; dz++) {
                            const cx = uCellX + dx;
                            const cz = uCellZ + dz;
                            if(cx >= 0 && cx < SPATIAL_WIDTH && cz >= 0 && cz < SPATIAL_HEIGHT) {
                                const cellUnits = unitGrid[cz * SPATIAL_WIDTH + cx];
                                if(cellUnits) {
                                    for(let i=0; i<cellUnits.length; i++) {
                                        const other = cellUnits[i];
                                        if (other.state === "dead" || other === unit || !areEnemies(other.faction, unit.faction)) continue;
                                        const dist = Math.hypot(unit.x - other.x, unit.z - other.z);
                                        if (dist < (unit.radius || 0.5) + (other.radius || 0.5) + 0.1) {
                                            broken = true;
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (broken) {
                        unit.isDisguised = false;
                        unit.disguiseTimer = 10;
                    }
                }
            }
        });
    }

    // Cleanup dead entities deferred to end of simulation tick (in-place O(N) compaction)
    let writeIdx = 0;
    for (let i = 0; i < entities.length; i++) {
        const ent = entities[i];
        if (ent.isDead) {
            entityById.delete(ent.id);
        } else {
            if (writeIdx !== i) entities[writeIdx] = ent;
            writeIdx++;
        }
    }
    entities.length = writeIdx;
    if (gameDifficulty === "pvp" && window.PvpLockstep) {
        window.PvpLockstep.onAfterSimTick(simTick);
    }
}
window.stepSimulation = stepSimulation;

function _updateDynamicLineSegments(lineObj, posArr, colArr) {
    if (!lineObj) return;
    const vertCount = (posArr.length / 3) | 0;
    let geo = lineObj.geometry;
    let posAttr = geo.attributes.position;
    let colAttr = geo.attributes.color;
    const curCap = posAttr ? posAttr.count : 0;
    if (!posAttr || !colAttr || curCap < vertCount || !geo.userData._isDynamicPool) {
        const newCap = Math.max(256, vertCount * 2);
        geo.dispose();
        geo = new THREE.BufferGeometry();
        geo.userData._isDynamicPool = true;
        posAttr = new THREE.BufferAttribute(new Float32Array(newCap * 3), 3);
        colAttr = new THREE.BufferAttribute(new Float32Array(newCap * 3), 3);
        if (posAttr.setUsage) posAttr.setUsage(THREE.DynamicDrawUsage);
        if (colAttr.setUsage) colAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', posAttr);
        geo.setAttribute('color', colAttr);
        lineObj.geometry = geo;
    }
    if (vertCount > 0) {
        const pBuf = posAttr.array;
        const cBuf = colAttr.array;
        const len = vertCount * 3;
        for (let i = 0; i < len; i++) {
            pBuf[i] = posArr[i];
            cBuf[i] = colArr[i];
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
    }
    geo.setDrawRange(0, vertCount);
}

const _HB_MAX_INSTANCES = 2048;
let _hbInstMesh = null;
let _hbAttrCenter = null;
let _hbAttrSize = null;
let _hbAttrParams = null;

function _ensureInstancedHealthBars() {
    if (_hbInstMesh) return _hbInstMesh;
    if (typeof scene === "undefined" || !scene) return null;
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = planeGeo.index;
    geo.attributes.position = planeGeo.attributes.position;
    geo.attributes.uv = planeGeo.attributes.uv;

    const centers = new Float32Array(_HB_MAX_INSTANCES * 3);
    const sizes = new Float32Array(_HB_MAX_INSTANCES * 2);
    const params = new Float32Array(_HB_MAX_INSTANCES * 4);
    _hbAttrCenter = new THREE.InstancedBufferAttribute(centers, 3);
    _hbAttrCenter.setUsage(THREE.DynamicDrawUsage);
    _hbAttrSize = new THREE.InstancedBufferAttribute(sizes, 2);
    _hbAttrSize.setUsage(THREE.DynamicDrawUsage);
    _hbAttrParams = new THREE.InstancedBufferAttribute(params, 4);
    _hbAttrParams.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aCenter", _hbAttrCenter);
    geo.setAttribute("aSize", _hbAttrSize);
    geo.setAttribute("aParams", _hbAttrParams);
    geo.instanceCount = 0;

    const mat = registerSharedGpuResource(new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: [
            "attribute vec3 aCenter;",
            "attribute vec2 aSize;",
            "attribute vec4 aParams;",
            "varying vec2 vUv;",
            "varying vec4 vParams;",
            "void main() {",
            "  vUv = uv;",
            "  vParams = aParams;",
            "  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);",
            "  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);",
            "  vec3 worldPos = aCenter + camRight * (position.x * aSize.x) + camUp * (position.y * aSize.y);",
            "  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);",
            "}"
        ].join("\n"),
        fragmentShader: [
            "varying vec2 vUv;",
            "varying vec4 vParams;",
            "void main() {",
            "  float hpRatio = clamp(vParams.x, 0.0, 1.0);",
            "  float maxHp = max(1.0, vParams.y);",
            "  float isSel = vParams.z;",
            "  float fac = vParams.w;",
            "  float bx = isSel > 0.5 ? (5.0 / 256.0) : (2.5 / 256.0);",
            "  float by = isSel > 0.5 ? (5.0 / 32.0) : (2.5 / 32.0);",
            "  vec3 borderCol = vec3(1.0, 0.92, 0.23);",
            "  if (fac > 0.5 && fac < 1.5) borderCol = vec3(0.827, 0.184, 0.184);",
            "  else if (fac >= 1.5 && fac < 2.5) borderCol = vec3(0.098, 0.463, 0.824);",
            "  else if (fac >= 2.5 && fac < 3.5) borderCol = vec3(0.961, 0.486, 0.0);",
            "  else if (fac >= 3.5) borderCol = vec3(0.482, 0.122, 0.635);",
            "  if (vUv.x < bx || vUv.x > 1.0 - bx || vUv.y < by || vUv.y > 1.0 - by) {",
            "    gl_FragColor = vec4(borderCol, 1.0);",
            "    return;",
            "  }",
            "  float ix = (vUv.x - bx) / max(0.001, 1.0 - 2.0 * bx);",
            "  vec4 bg = vec4(0.0, 0.0, 0.0, 0.7);",
            "  if (ix > hpRatio) { gl_FragColor = bg; return; }",
            "  float totalSlivers = ceil(maxHp / 25.0);",
            "  float sliverPos = ix * totalSlivers;",
            "  float sliverIdx = floor(sliverPos);",
            "  float localFrac = fract(sliverPos);",
            "  float gapFrac = totalSlivers > 64.0 ? 0.0 : (totalSlivers > 32.0 ? 0.12 : 0.18);",
            "  if (sliverIdx < totalSlivers - 1.0 && localFrac > 1.0 - gapFrac) {",
            "    gl_FragColor = bg; return;",
            "  }",
            "  vec3 fillCol = vec3(0.224, 1.0, 0.078);",
            "  if (sliverIdx < 0.5) fillCol = vec3(0.957, 0.263, 0.212);",
            "  else if (sliverIdx < 1.5) fillCol = vec3(1.0, 0.596, 0.0);",
            "  else if (sliverIdx < 2.5) fillCol = vec3(1.0, 0.922, 0.231);",
            "  gl_FragColor = vec4(fillCol, 1.0);",
            "}"
        ].join("\n")
    }));
    registerSharedGpuResource(geo);
    _hbInstMesh = new THREE.Mesh(geo, mat);
    _hbInstMesh.frustumCulled = false;
    _hbInstMesh.renderOrder = 1000;
    _hbInstMesh.raycast = typeof _noopRaycast === "function" ? _noopRaycast : function() {};
    scene.add(_hbInstMesh);
    return _hbInstMesh;
}

function _pushInstancedHealthBar(ent, hbSetting, selectedSet, countObj) {
    if (!ent || ent.state === "dead" || ent.isSimHidden || (ent.mesh && !ent.mesh.visible)) return;
    if (ent.type === "tree" || ent.type === "tower_tile" || ent.isPlanned) return;
    const maxHp = ent.maxHealth || (BASE_STATS[ent.type] && BASE_STATS[ent.type].maxHp) || 100;
    const currentHp = ent.health || 0;
    const isHurt = currentHp < maxHp;
    const isSelected = selectedSet ? selectedSet.has(ent) : false;
    let shouldShow = false;
    if (hbSetting === "always") shouldShow = true;
    else if (hbSetting === "default") shouldShow = (isHurt || isSelected);
    if (!shouldShow) return;
    const idx = countObj.count;
    if (idx >= _HB_MAX_INSTANCES) return;
    const cArr = _hbAttrCenter.array;
    const sArr = _hbAttrSize.array;
    const pArr = _hbAttrParams.array;
    const drawY = (ent.mesh ? ent.mesh.position.y : ent.y) + (ent.height || 1.5) + 0.8;
    const drawX = ent.mesh ? ent.mesh.position.x : ent.x;
    const drawZ = ent.mesh ? ent.mesh.position.z : ent.z;
    const i3 = idx * 3;
    cArr[i3] = drawX;
    cArr[i3 + 1] = drawY;
    cArr[i3 + 2] = drawZ;
    const diameter = (ent.radius || 0.5) * 2.0;
    const wBar = Math.max(1.0, diameter);
    const i2 = idx * 2;
    sArr[i2] = wBar;
    sArr[i2 + 1] = wBar * 0.125;
    const i4 = idx * 4;
    pArr[i4] = Math.max(0, Math.min(1, currentHp / Math.max(1, maxHp)));
    pArr[i4 + 1] = maxHp;
    pArr[i4 + 2] = isSelected ? 1.0 : 0.0;
    pArr[i4 + 3] = getFactionShaderId(ent.faction);
    countObj.count = idx + 1;
}
function renderFrame(frameDt) {
    renderFrameCount++;
    if (!window.__timerEl) window.__timerEl = document.getElementById("game-timer");
    const timerEl = window.__timerEl;
    if (timerEl) {
        const newTimeStr = formatGameTime(globalGameTime);
        if (window.__lastTimeStr !== newTimeStr) {
            timerEl.innerText = newTimeStr;
            window.__lastTimeStr = newTimeStr;
        }
    }
    const uiNowMs = performance.now();
    if (window.uiNeedsUpdate && uiNowMs - (window._lastForceUiMs || 0) >= 80) {
        forceUpdateUI();
        window.uiNeedsUpdate = false;
        window._lastForceUiMs = uiNowMs;
    }
    if (!isGameOver && (window.selectionHudNeedsUpdate || (renderFrameCount % 15 === 0 && selectedEntities.length > 0)) && uiNowMs - (window._lastSelHudMs || 0) >= 80) {
        updateSelectionHUD();
    }
    handleCameraMovement(frameDt);

    const pendingStatic = window.__pendingStaticEntities;
    if (pendingStatic && pendingStatic.length > 0) {
        for (let i = 0; i < pendingStatic.length; i++) {
            const e = pendingStatic[i];
            e._staticQueued = false;
            if (e.mesh && e.state !== "dead" && !e.isPlanned && e.baseSpeed === 0 && e.type !== "projectile" && !e.mesh.userData.isStaticMatrixApplied) {
                e.mesh.updateMatrixWorld(true);
                e.mesh.matrixAutoUpdate = false;
                e.mesh.traverse(child => {
                    if (child.isMesh || child.isGroup) {
                        child.matrixAutoUpdate = false;
                        child.updateMatrixWorld(true);
                    }
                });
                e.mesh.userData.isStaticMatrixApplied = true;
            }
        }
        pendingStatic.length = 0;
    }
    if (renderFrameCount % 15 === 0) {
        const lhList = (window.__gameStateCache && window.__gameStateCache.loadhouses) ? window.__gameStateCache.loadhouses : entities;
        for (let i = 0; i < lhList.length; i++) {
            const e = lhList[i];
            if (e.type === "loadhouse" && e.cratesGroup && e.state !== "dead") {
                const currentStorage = sumObjectValues(e.storage);
                const cratesToShow = Math.min(8, Math.ceil((currentStorage / 200) * 8));
                const crates = e.cratesGroup.children;
                for (let idx = 0; idx < crates.length; idx++) {
                    crates[idx].visible = idx < cratesToShow;
                }
            }
        }
    }

    const activeUnits = window.__activeUnits || [];
    const buildings = window.__buildings || [];

    if (!isGameOver) {
        // Update move markers
        const movePos = [];
        const moveCol = [];
        activeUnits.forEach(unit => {
            if (unit.isDead || unit.state === "dead") return;
            if (unit.faction === localFaction) {
                if (unit.targetPosition && !unit.targetEntity) {
                    if (unit.state === "moving" || unit.state === "fightmove" || unit.state === "attack_ground") {
                        const x = unit.targetPosition.x;
                        const y = unit.targetPosition.y + 0.1;
                        const z = unit.targetPosition.z;
                        const isAttack = (unit.state === "fightmove" || unit.state === "attack_ground");
                        const r = isAttack ? 1 : 0;
                        const g = isAttack ? 0 : 1;
                        const b = 0;
                        const s = 0.2;
                        movePos.push(x - s, y, z - s, x + s, y, z + s);
                        moveCol.push(r, g, b, r, g, b);
                        movePos.push(x - s, y, z + s, x + s, y, z - s);
                        moveCol.push(r, g, b, r, g, b);
                    }
                }
                if (unit.commandQueue) {
                    unit.commandQueue.forEach(cmd => {
                        if (cmd.targetPosition && !cmd.targetEntity && (cmd.state === "moving" || cmd.state === "fightmove" || cmd.state === "attack_ground")) {
                            const x = cmd.targetPosition.x;
                            const y = cmd.targetPosition.y + 0.1;
                            const z = cmd.targetPosition.z;
                            const isAttack = (cmd.state === "fightmove" || cmd.state === "attack_ground");
                            const r = isAttack ? 0.5 : 0;
                            const g = 0;
                            const b = isAttack ? 0.5 : 1; // Purple for queued attack, Blue for queued move
                            const s = 0.15; // Slightly smaller for queued
                            movePos.push(x - s, y, z - s, x + s, y, z + s);
                            moveCol.push(r, g, b, r, g, b);
                            movePos.push(x - s, y, z + s, x + s, y, z - s);
                            moveCol.push(r, g, b, r, g, b);
                        }
                    });
                }
            }
        });
        selectedEntities.forEach(ent => {
            if (ent.faction === localFaction && ent.rallyPoint && ["barracks", "mercenary_post", "siegeshop"].includes(ent.type)) {
                const rx = ent.rallyPoint.x;
                const ry = ent.rallyPoint.y + 0.1;
                const rz = ent.rallyPoint.z;
                const rs = 0.3;

                // Draw a yellow cross at the rally point
                movePos.push(rx - rs, ry, rz - rs, rx + rs, ry, rz + rs);
                moveCol.push(1, 1, 0, 1, 1, 0);
                movePos.push(rx - rs, ry, rz + rs, rx + rs, ry, rz - rs);
                moveCol.push(1, 1, 0, 1, 1, 0);

                // Draw a line from the building to the rally point
                const bx = ent.x;
                const by = ent.y + (ent.height || 2.0);
                const bz = ent.z;
                movePos.push(bx, by, bz, rx, ry, rz);
                moveCol.push(1, 1, 0, 1, 1, 0);
            }
        });

        _updateDynamicLineSegments(moveMarkersLine, movePos, moveCol);
        let rangeKey = (isFightMoveQueued ? "F" : (attackGroundMode ? "G" : ""));
        if (rangeKey && selectedEntities.length > 0) {
            let sig = selectedEntities.length;
            for (let si = 0; si < selectedEntities.length; si++) {
                const se = selectedEntities[si];
                sig = (Math.imul(sig, 31) + se.id + Math.round(se.x * 10) * 7 + Math.round(se.y * 10) * 13 + Math.round(se.z * 10) * 19) | 0;
            }
            rangeKey += "_" + sig;
        }
        if (rangeKey !== window.__lastRangeMarkerKey) {
            window.__lastRangeMarkerKey = rangeKey;
            const rangePos = [];
            const rangeCol = [];
            if (isFightMoveQueued || attackGroundMode) {
                const numSegments = 32;
                selectedEntities.forEach(ent => {
                    if (ent.faction === localFaction && ent.state !== "dead" && (ent.baseSpeed > 0 || ent.type === "peasant")) {
                        if (ent.type === "siege_tower" || ent.type === "siege_shield") return;
                        const wStats = (ent.weapon && WEAPONS[ent.weapon]) ? WEAPONS[ent.weapon] : { range: (ent.type === "king" ? 1.3 : 0.9) };
                        const r = wStats ? wStats.range : 0;
                        if (r > 0) {
                            const cx = ent.x;
                            const cy = ent.y;
                            const cz = ent.z;
                            const isRanged = (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");

                            let points = [];
                            for (let i = 0; i < numSegments; i++) {
                                const theta = (i / numSegments) * Math.PI * 2;
                                let minR = 0;
                                let maxR = r * 3.0;
                                let bestR = 0;
                                for (let step = 0; step < 10; step++) {
                                    let midR = (minR + maxR) / 2;
                                    let tx = cx + midR * Math.cos(theta);
                                    let tz = cz + midR * Math.sin(theta);
                                    let ty = getTerrainHeight(tx, tz);
                                    let heightAdv = isRanged ? Math.max(0, cy - ty) : 0;
                                    let attackRange = r + heightAdv + ent.radius + 0.1;
                                    let dist = Math.hypot(tx - cx, ty - cy, tz - cz);
                                    if (dist <= attackRange) {
                                        bestR = midR;
                                        minR = midR;
                                    } else {
                                        maxR = midR;
                                    }
                                }
                                let px = cx + bestR * Math.cos(theta);
                                let pz = cz + bestR * Math.sin(theta);
                                let py = getTerrainHeight(px, pz) + 0.25;
                                points.push({x: px, y: py, z: pz});
                            }

                            for (let i = 0; i < numSegments; i++) {
                                const p1 = points[i];
                                const p2 = points[(i + 1) % numSegments];
                                rangePos.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
                                rangeCol.push(1, 0, 0, 1, 0, 0);
                            }
                        }
                    }
                });
            }
            _updateDynamicLineSegments(rangeMarkersLine, rangePos, rangeCol);
        }
    }

    // Interpolate mobile unit render transforms (>60 Hz smooth rendering without mutating sim state)
    const interpAlpha = (isGameStarted && !window.isPaused && typeof simAccumulator !== "undefined" && typeof SIM_FIXED_DT !== "undefined" && SIM_FIXED_DT > 0)
        ? Math.min(1.0, Math.max(0.0, simAccumulator / SIM_FIXED_DT))
        : 1.0;

    // Spy Disguise Visuals, Assassin Stealth Mechanic & Render Interpolation
    for (let ui = 0; ui < activeUnits.length; ui++) {
        const unit = activeUnits[ui];
        if (unit.isDead || unit.state === "dead") continue;
        if (unit.baseSpeed > 0 && !unit.isSimHidden && unit.mesh) {
            const px = unit.prevX !== undefined ? unit.prevX : unit.x;
            const py = unit.prevY !== undefined ? unit.prevY : unit.y;
            const pz = unit.prevZ !== undefined ? unit.prevZ : unit.z;
            const dx = unit.x - px;
            const dy = unit.y - py;
            const dz = unit.z - pz;
            if ((dx * dx + dz * dz) <= 4.0 && Math.abs(dy) <= 1.3 && interpAlpha < 1.0) {
                unit.mesh.position.set(px + dx * interpAlpha, py + dy * interpAlpha, pz + dz * interpAlpha);
                const curRot = unit.rotationY !== undefined ? unit.rotationY : unit.mesh.rotation.y;
                const prevRot = unit.prevRotY !== undefined ? unit.prevRotY : curRot;
                let dRot = curRot - prevRot;
                while (dRot > Math.PI) dRot -= Math.PI * 2;
                while (dRot < -Math.PI) dRot += Math.PI * 2;
                unit.mesh.rotation.y = prevRot + dRot * interpAlpha;
            } else {
                unit.mesh.position.set(unit.x, unit.y, unit.z);
                if (unit.rotationY !== undefined) unit.mesh.rotation.y = unit.rotationY;
            }
        }
        if (unit.weapon === "Spy" && unit.mesh) {
            const animRefs = unit.mesh.userData && unit.mesh.userData._animRefs;
            const body = (animRefs && animRefs.spyBody !== undefined) ? animRefs.spyBody : unit.mesh.children.find(c => c.name === "spyBody");
            if (body) {
                makeMaterialUnique(body);
                if (unit.isDisguised) {
                    body.material.color.setHex(areAllies(unit.faction, localFaction) ? 0x800080 : 0xffffff);
                } else {
                    body.material.color.setHex(0x222222);
                }
            }
        }
        // Assassin Stealth Mechanic
        if (unit.weapon === "Assassin") {
            let minEnemyDist = Infinity;
            const uCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((unit.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
            const uCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((unit.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
            for(let dx=-1; dx<=1; dx++) {
                for(let dz=-1; dz<=1; dz++) {
                    const cx = uCellX + dx;
                    const cz = uCellZ + dz;
                    if(cx >= 0 && cx < SPATIAL_WIDTH && cz >= 0 && cz < SPATIAL_HEIGHT) {
                        const cellUnits = unitGrid[cz * SPATIAL_WIDTH + cx];
                        if (cellUnits) {
                            for(let i=0; i<cellUnits.length; i++) {
                                const other = cellUnits[i];
                                if (other.state === "dead" || other === unit || !areEnemies(other.faction, unit.faction)) continue;
                                const dist = Math.hypot(unit.x - other.x, unit.z - other.z);
                                if (dist < minEnemyDist) minEnemyDist = dist;
                            }
                        }
                    }
                }
            }
            let bodyOpacity = 1.0;
            let maskOpacity = 1.0;
            let isVisible = true;
            let hasMask = (unit.killCount > 0);

            if (!areAllies(unit.faction, localFaction)) {
                if (hasMask) {
                    if (minEnemyDist > 16.0) {
                        bodyOpacity = 0.0; maskOpacity = 0.0; isVisible = false;
                    } else if (minEnemyDist > 10.0) {
                        bodyOpacity = 0.0; maskOpacity = 1.0 - ((minEnemyDist - 10.0) / 6.0) * 0.9;
                    } else if (minEnemyDist > 5.0) {
                        bodyOpacity = 1.0 - ((minEnemyDist - 5.0) / 5.0) * 0.9; maskOpacity = 1.0;
                    }
                } else {
                    if (minEnemyDist > 16.0) {
                        bodyOpacity = 0.0; isVisible = false;
                    } else if (minEnemyDist > 10.0) {
                        bodyOpacity = 1.0 - ((minEnemyDist - 10.0) / 6.0) * 0.9;
                    }
                    maskOpacity = bodyOpacity;
                }
            } else {
                bodyOpacity = minEnemyDist <= 15.0 ? 1.0 : 0.6;
                maskOpacity = bodyOpacity;
            }
            if (unit.mesh) {
                unit.mesh.visible = isVisible;
                if (isVisible) {
                    if (!unit._stealthParts) {
                        unit._stealthParts = [];
                        unit.mesh.traverse(c => {
                            if (c.isMesh && c.material) {
                                let isMaskPart = false;
                                let p = c;
                                while (p) {
                                    if (p.name === "assassinMask") { isMaskPart = true; break; }
                                    p = p.parent;
                                }
                                if (isMaskPart || c.name.startsWith("assassin")) {
                                    if (typeof makeMaterialUnique === "function") makeMaterialUnique(c);
                                    c.material.transparent = true;
                                    unit._stealthParts.push({ mesh: c, isMaskPart });
                                }
                            }
                        });
                    }
                    for (let sp = 0; sp < unit._stealthParts.length; sp++) {
                        const part = unit._stealthParts[sp];
                        part.mesh.material.opacity = part.isMaskPart ? maskOpacity : bodyOpacity;
                    }
                }
            }
        }
    }
    updateParticles(frameDt);
    if (renderFrameCount % 5 === 0) drawMinimap();

    // Update Instanced Healthbars (1 draw call)
    if (!window.__hbSettingEl) window.__hbSettingEl = document.getElementById('healthbar-setting');
    const hbSettingEl = window.__hbSettingEl;
    const hbSetting = hbSettingEl ? hbSettingEl.value : 'default';
    const hbInstMesh = _ensureInstancedHealthBars();
    if (hbInstMesh) {
        if (hbSetting === 'off') {
            hbInstMesh.geometry.instanceCount = 0;
            hbInstMesh.visible = false;
        } else {
            const selectedSet = selectedEntities.length > 0 ? new Set(selectedEntities) : null;
            const hbCounter = { count: 0 };
            for (let i = 0; i < activeUnits.length; i++) {
                _pushInstancedHealthBar(activeUnits[i], hbSetting, selectedSet, hbCounter);
            }
            const hbBuildings = (window.__gameStateCache && window.__gameStateCache.healthbarBuildings) ? window.__gameStateCache.healthbarBuildings : buildings;
            for (let i = 0; i < hbBuildings.length; i++) {
                _pushInstancedHealthBar(hbBuildings[i], hbSetting, selectedSet, hbCounter);
            }
            hbInstMesh.visible = hbCounter.count > 0;
            hbInstMesh.geometry.instanceCount = hbCounter.count;
            if (hbCounter.count > 0) {
                _hbAttrCenter.needsUpdate = true;
                _hbAttrSize.needsUpdate = true;
                _hbAttrParams.needsUpdate = true;
            }
        }
    }

    if (window.updateShadowCameraFrustum) window.updateShadowCameraFrustum();
    renderer.render(scene, camera);

    if (window.__perfOverlayVisible) {
        window.__perfFrameCounter = (window.__perfFrameCounter || 0) + 1;
        window.__perfDtAccum = (window.__perfDtAccum || 0) + frameDt;
        if (window.__perfFrameCounter >= 15) {
            const fps = Math.round(window.__perfFrameCounter / Math.max(0.001, window.__perfDtAccum));
            window.__perfFrameCounter = 0;
            window.__perfDtAccum = 0;
            const perfEl = document.getElementById("perf-overlay");
            if (perfEl) {
                const calls = (renderer && renderer.info) ? renderer.info.render.calls : 0;
                const tris = (renderer && renderer.info) ? renderer.info.render.triangles : 0;
                const simStr = (window.__lastSimMs !== undefined) ? window.__lastSimMs.toFixed(2) : "0.00";
                let pvpStr = "";
                if (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp" && window.PvpNetwork && window.PvpLockstep) {
                    const ping = window.PvpNetwork.getPingMs();
                    const dly = window.PvpLockstep.getInputDelayTurns ? window.PvpLockstep.getInputDelayTurns() : 2;
                    pvpStr = `\nPvP: ${ping !== null ? ping + "ms" : "P2P"} | Delay: ${dly} turns`;
                }
                perfEl.textContent = `FPS: ${fps} | Sim: ${simStr}ms\nDrawCalls: ${calls} | Tris: ${tris}\nEntities: ${entities.length}${pvpStr}`;
            }
        }
    }
}

function gameLoop(timestamp) {
    requestAnimationFrame(gameLoop);
    if (!isGameStarted) {
        lastTime = timestamp; // Keep clock fresh so deltaTime doesn't jump
        simAccumulator = 0;
        return;
    }
    if (window.isPaused) {
        lastTime = timestamp;
        simAccumulator = 0;
        if (window.updateShadowCameraFrustum) window.updateShadowCameraFrustum();
    renderer.render(scene, camera);

    if (window.__perfOverlayVisible) {
        window.__perfFrameCounter = (window.__perfFrameCounter || 0) + 1;
        window.__perfDtAccum = (window.__perfDtAccum || 0) + frameDt;
        if (window.__perfFrameCounter >= 15) {
            const fps = Math.round(window.__perfFrameCounter / Math.max(0.001, window.__perfDtAccum));
            window.__perfFrameCounter = 0;
            window.__perfDtAccum = 0;
            const perfEl = document.getElementById("perf-overlay");
            if (perfEl) {
                const calls = (renderer && renderer.info) ? renderer.info.render.calls : 0;
                const tris = (renderer && renderer.info) ? renderer.info.render.triangles : 0;
                const simStr = (window.__lastSimMs !== undefined) ? window.__lastSimMs.toFixed(2) : "0.00";
                let pvpStr = "";
                if (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp" && window.PvpNetwork && window.PvpLockstep) {
                    const ping = window.PvpNetwork.getPingMs();
                    const dly = window.PvpLockstep.getInputDelayTurns ? window.PvpLockstep.getInputDelayTurns() : 2;
                    pvpStr = `\nPvP: ${ping !== null ? ping + "ms" : "P2P"} | Delay: ${dly} turns`;
                }
                perfEl.textContent = `FPS: ${fps} | Sim: ${simStr}ms\nDrawCalls: ${calls} | Tris: ${tris}\nEntities: ${entities.length}${pvpStr}`;
            }
        }
    }
        return;
    }
    if (!lastTime) lastTime = timestamp;
    const frameDt = Math.min(Math.max((timestamp - lastTime) / 1000, 0), 0.1);
    lastTime = timestamp;

    simAccumulator += frameDt;
    let ticksRun = 0;
    const maxTicks = (gameDifficulty === "pvp" && window.PvpLockstep && window.PvpLockstep.getMaxCatchupTicks)
        ? window.PvpLockstep.getMaxCatchupTicks()
        : MAX_SIM_TICKS_PER_FRAME;
    const simStepStartMs = (maxTicks > MAX_SIM_TICKS_PER_FRAME || window.__perfOverlayVisible) ? performance.now() : 0;
    while (simAccumulator >= SIM_FIXED_DT && ticksRun < maxTicks) {
        if (ticksRun >= MAX_SIM_TICKS_PER_FRAME && (performance.now() - simStepStartMs) >= 14.0) {
            break;
        }
        if (gameDifficulty === "pvp" && window.PvpLockstep && !window.PvpLockstep.canStepTick(simTick)) {
            simAccumulator = Math.min(simAccumulator, SIM_FIXED_DT * 2);
            break;
        }
        simAccumulator -= SIM_FIXED_DT;
        ticksRun++;
        stepSimulation(SIM_FIXED_DT);
    }
    if (ticksRun === maxTicks && simAccumulator > SIM_FIXED_DT) {
        simAccumulator = 0;
    }
    if (window.__perfOverlayVisible && ticksRun > 0) {
        window.__lastSimMs = performance.now() - (simStepStartMs || timestamp);
    }

    renderFrame(frameDt);
}
// Deal Damage
function dealDamage(attacker, victim, amount) {
    if (!victim || victim.state === "dead" || victim.isGroundTarget) return;

    if (victim.type === "tower_tile" && victim.parentId) {
        let parentTower = getEntityById(victim.parentId);
        if (parentTower && parentTower.state !== "dead") {
            victim = parentTower;
        } else {
            return;
        }
    }

    if (attacker && attacker.weapon) {
        const wStats = WEAPONS[attacker.weapon];
        const isStone = (victim.material === "stone" || victim.type === "keep" || victim.type === "wall_column" || victim.type === "gatehouse" || victim.type === "wall_ramp");
        const isBuilding = (victim.maxHp !== undefined && victim.type !== "soldier" && victim.type !== "peasant" && victim.type !== "king");
        if (isStone && wStats && (wStats.type === "bow" || wStats.type === "crossbow")) {
            amount = 0;
        }
        // Break attacker disguise
        if (attacker.weapon === "Spy") {
            attacker.isDisguised = false;
            attacker.disguiseTimer = 10;
        }
    }
    // Break victim disguise
    if (victim.weapon === "Spy") {
        victim.isDisguised = false;
        victim.disguiseTimer = 10;
    }
    // Spy Sabotage
    const excludeSabotage = ["keep", "wall_column", "gatehouse", "barracks", "tower", "tower_tile", "wall_ramp"];
    if (attacker && attacker.weapon === "Spy" && victim.maxHp && victim.type !== "soldier" && victim.type !== "peasant" && victim.type !== "king" && !excludeSabotage.includes(victim.type) && !victim.isRamp) {
        if (!victim.isZzz) {
            victim.isZzz = true;
            if (window.applyZzzTint) window.applyZzzTint(victim, true);
            const activePeasants = entities.filter(e => e.type === "peasant");
            activePeasants.forEach(p => {
                if (p.workerBuilding === victim || p.targetSiegeShop === victim) {
                    releaseWorkerFromBuilding(p, victim);
                }
            });
        }
    }
    const finalDamage = Math.max(amount - victim.armor, 0);
    const prevHealth = victim.health;
    victim.health = Math.max(victim.health - finalDamage, 0);
    const actualDamage = Math.max(0, prevHealth - victim.health);
    if (actualDamage > 0 && window.MatchStats) window.MatchStats.recordDamage(attacker, victim, actualDamage);
    if (finalDamage > 0) victim.healCooldown = 10.0;
    if (showDamageIndicators) {
        spawnFloatingText("-" + finalDamage + " HP", victim.x, victim.y + (victim.height || 1) + 0.5, victim.z, attacker ? getFactionColorHex(attacker.faction) : 0xd32f2f);
    }
    if (victim.type === "wall_column" && victim.blocks) {
        const expectedBlocks = Math.ceil(victim.health / 100);
        if (expectedBlocks < victim.blocks.length && expectedBlocks > 0) {
            victim.blocks.length = expectedBlocks;
            victim.height = expectedBlocks;
            if (victim.mesh) {
                if (victim.selectionRing) victim.mesh.remove(victim.selectionRing);
                scene.remove(victim.mesh);
                disposeHierarchy(victim.mesh);
            }
            victim.mesh = buildEntityMesh(victim);
            if (victim.selectionRing) victim.mesh.add(victim.selectionRing);
            victim.mesh.position.set(victim.x, victim.y, victim.z);
            scene.add(victim.mesh);
            victim._staticQueued = false;
            if (typeof enqueuePendingStaticEntity === "function") enqueuePendingStaticEntity(victim);
            window.__raycastStructuresDirty = true;
        }
    }
    if (victim.health <= 0) {
        triggerDeath(victim, attacker);
    }
    if (selectedEntities.includes(victim) || selectedEntities.includes(attacker)) {
        window.selectionHudNeedsUpdate = true;
    }
}
window.killEntity = function(id, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "kill_entities", entityIds: [id] });
        return;
    }
    const ownerFac = faction || localFaction;
    const e = getEntityById(id);
    if (e && e.faction === ownerFac) {
        triggerDeath(e, null);
        updateUI();
    }
};
// Death Trigger
function triggerDeath(victim, killer) {
    if (victim.state === "dead") return;
    if (victim.type === "tree" || (victim.baseSpeed === 0 && victim.type !== "projectile" && !victim.isPlanned)) window.minimapBgDirty = true;
    if (victim.type === "tree" && victim._forestInstanceId !== undefined && window.__forestInstancedMesh) {
        const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
        window.__forestInstancedMesh.setMatrixAt(victim._forestInstanceId, zeroM);
        window.__forestInstancedMesh.instanceMatrix.needsUpdate = true;
    }
    if (selectedEntities.includes(victim)) window.selectionHudNeedsUpdate = true;
    if (victim.type === "wall_column" || victim.type === "gatehouse" || victim.type === "keep" || victim.type === "wall_ramp" || victim.type === "tower_tile") {
        window.__raycastStructuresDirty = true;
    }
    if (window.MatchStats) window.MatchStats.recordDeath(victim, killer);
    victim.state = "dead";
    if (typeof playSfxAt === "function") {
        if (!victim.isPlanned && victim.baseSpeed === 0 && victim.type !== "tree" && victim.type !== "tower_tile") {
            playSfxAt("building_collapse", victim.x, victim.z);
        } else if (victim.baseSpeed > 0 && victim.type !== "projectile") {
            playSfxAt("unit_death", victim.x, victim.z);
        }
    }
    victim.targetEntity = null;
    victim.targetPosition = null;
    victim.path = null;
    refundBlueprintResources(victim);
    if (victim.repairMarker) {
        if (typeof scene !== "undefined" && scene) scene.remove(victim.repairMarker);
        victim.repairMarker = null;
    }
    victim.isMarkedForRepair = false;
    victim.isDead = true;
    if (victim.type === "peasant") {
        if (victim.isWagon && victim.originLoadhouse) {
            victim.originLoadhouse.wagonAway = false;
            if (victim.originLoadhouse.mesh) {
                const parkedWagon = victim.originLoadhouse.mesh.getObjectByName("wagonGroup");
                if (parkedWagon) parkedWagon.visible = true;
            }
        }
        victim.isWagon = false;
        victim.wagon = null;
        victim.originLoadhouse = null;
        victim.workerBuilding = null;
        victim.intendedFetchAmount = 0;
        victim.payloadAmount = 0;
        victim.payloadResource = null;
        victim.craftedItem = null;
        victim.disbandGoods = null;
        victim.targetPosition = null;
        victim.path = null;
    }
    if (victim.pilots) {
        victim.pilots.forEach(p => triggerDeath(p, killer));
    }
    if (victim.type === "tower" && victim.childTiles) {
        victim.childTiles.forEach(tileId => {
            let tile = getEntityById(tileId);
            if (tile && tile.state !== "dead") triggerDeath(tile, killer);
        });
    }
    if (victim.baseSpeed === 0) {
        buildingGridDirty = true;
        if (typeof window.invalidatePlannedWallsCache === "function") {
            window.invalidatePlannedWallsCache(victim.faction);
        }
        if (victim.type !== "tree") {
            // Free any workers assigned to this destroyed building to prevent them from becoming stuck in zombie states
            entities.forEach(e => {
                if (e.type === "peasant" && (e.workerBuilding === victim || e.targetSiegeShop === victim)) {
                    releaseWorkerFromBuilding(e, victim);
                }
            });
        }
    }
    if (killer) {
        killer.killCount++;
        if (killer.weapon === "Assassin" && killer.mesh) {
            const mask = killer.mesh.getObjectByName("assassinMask");
            if (mask) mask.visible = true;
        }

        // Anti-wall cheese for enemy AI
        if (isBotFaction(killer.faction) && getBotDifficulty(killer.faction) !== "test" && areEnemies(killer.faction, victim.faction)) {
            const isWall = (victim.type === "wall_column" || victim.type === "gatehouse" || victim.type === "wall_ramp" || victim.type === "tower" || victim.material === "stone");
            if (isWall) {
                killer.ignoreWallsTimer = 10.0;
                
                // Immediately target nearest valid enemy unit
                let bestTarget = null;
                let minDist = Infinity;
                if (window.__activeUnits) {
                    window.__activeUnits.forEach(e => {
                        if (areEnemies(killer.faction, e.faction) && e.state !== "dead") {
                            const d = Math.hypot(e.x - killer.x, e.z - killer.z);
                            if (d < minDist) {
                                minDist = d;
                                bestTarget = e;
                            }
                        }
                    });
                }
                
                if (bestTarget) {
                    killer.targetEntity = null; // Free up targetEntity so handleCombat auto-acquires this priority
                    killer.targetPosition = new THREE.Vector3(bestTarget.x, bestTarget.y, bestTarget.z);
                    killer.fightMoveDestination = killer.targetPosition.clone();
                    killer.state = "fightmove";
                    killer.path = null;
                    killer.pathCooldown = 0;
                }
            }
        }
    }
    if (victim.type === "tree" && killer && killer.type === "king") {
        if (isEconomyFaction(killer.faction)) {
            getFactionResources(killer.faction).wood += 20;
            if (window.MatchStats) window.MatchStats.recordResourceProduced(killer.faction, "wood", 20);
            spawnFloatingText("+20 Wood", victim.x, victim.y + 2.0, victim.z, 0x00ff00);
            if (killer.faction === localFaction) window.uiNeedsUpdate = true;
        }
    }
    selectedEntities = selectedEntities.filter(e => e !== victim);
    spawnDeathSplatter(victim.x, victim.y, victim.z, victim.radius);
    if (victim.type !== 'peasant' && victim.type !== 'soldier' && victim.type !== 'king' && !victim.type.startsWith('siege_')) { needsPathGridUpdate = true; needsRegionGridUpdate = true; }
    scene.remove(victim.mesh);
    disposeHierarchy(victim.mesh);
    if (victim.healthBar) {
        scene.remove(victim.healthBar);
        if (victim.healthBar.material) {
            if (victim.healthBar.material.map) victim.healthBar.material.map.dispose();
            victim.healthBar.material.dispose();
        }
        if (victim.healthTexture) victim.healthTexture.dispose();
        victim.healthBar = null;
    }
    if (victim.type === "wall_column" || victim.type === "gatehouse" || victim.type === "tower") {
        updateWallNeighborsAround([{x: victim.x, z: victim.z}]);
    }
    if (victim.type === "king") {
        if (!window.matchConfig || window.matchConfig.mode === "1v1") {
            endGame(victim.faction === "red" ? "blue" : "red");
        } else if (typeof eliminateFaction === "function") {
            eliminateFaction(victim.faction);
        }
    }
    if (victim.homeBuilding) {
        victim.homeBuilding.spawnedPeasants = victim.homeBuilding.spawnedPeasants.filter(p => p !== victim);
        victim.homeBuilding.deadPeasants = victim.homeBuilding.deadPeasants || [];
        victim.homeBuilding.deadPeasants.push({
            name: victim.sillyName || victim.type,
            born: victim.spawnTime,
            died: formatGameTime(globalGameTime),
            killerName: killer ? (killer.sillyName || killer.type) : "Unknown Causes"
        });
    }
    if (victim.faction) {
        showStatusLog(victim.type.toUpperCase() + " (" + victim.faction.toUpperCase() + ") was slain!");
    } else {
        showStatusLog((victim.type || "Entity").toUpperCase() + " was destroyed!");
    }
        updateUI();
}
function eliminateFaction(fac) {
    if (!isValidFaction(fac) || !window.matchConfig || !window.matchConfig.slots) return;
    const slot = window.matchConfig.slots[fac];
    if (!slot || slot.eliminated) return;
    slot.eliminated = true;
    if (window.MatchStats) window.MatchStats.recordEliminated(fac, globalGameTime);

    // Safely defeat all remaining entities of the eliminated faction without splicing entities mid-loop
    for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (!e || e.faction !== fac || e.state === "dead" || e.isDead) continue;
        e.isDead = true;
        e.state = "dead";
        e.targetEntity = null;
        e.targetPosition = null;
        e.path = null;
        e.isMarkedForRepair = false;
        if (e.repairMarker) {
            if (typeof scene !== "undefined" && scene) scene.remove(e.repairMarker);
            e.repairMarker = null;
        }
        if (e.mesh) {
            if (typeof scene !== "undefined" && scene) scene.remove(e.mesh);
            if (typeof disposeHierarchy === "function") disposeHierarchy(e.mesh);
        }
        if (e.healthBar) {
            if (typeof scene !== "undefined" && scene) scene.remove(e.healthBar);
            if (e.healthBar.material) {
                if (e.healthBar.material.map) e.healthBar.material.map.dispose();
                e.healthBar.material.dispose();
            }
            if (e.healthTexture) e.healthTexture.dispose();
            e.healthBar = null;
        }
    }
    selectedEntities = selectedEntities.filter(e => e && e.faction !== fac);
    buildingGridDirty = true;
    needsPathGridUpdate = true;
    needsRegionGridUpdate = true;
    window.minimapBgDirty = true;
    window.__raycastStructuresDirty = true;
    if (typeof window.invalidatePlannedWallsCache === "function") {
        window.invalidatePlannedWallsCache(fac);
    }

    const fName = getFactionName(fac);
    showStatusLog(`${fName} King has fallen! ${fName} has been eliminated!`, "warning");

    // Check which teams still have at least one active, non-eliminated faction
    let team1Alive = false;
    let team2Alive = false;
    for (let i = 0; i < ALL_FACTIONS.length; i++) {
        const af = ALL_FACTIONS[i];
        const s = window.matchConfig.slots[af];
        if (s && s.controller !== "empty" && !s.eliminated) {
            if (s.team === 1) team1Alive = true;
            else if (s.team === 2) team2Alive = true;
        }
    }

    if (!team1Alive && !team2Alive) {
        endGame(getFactionTeam(localFaction));
    } else if (!team1Alive) {
        endGame(2);
    } else if (!team2Alive) {
        endGame(1);
    } else if (fac === localFaction) {
        const banner = document.getElementById("spectate-banner");
        if (banner) {
            banner.innerText = `Your ${fName} King fell — Spectating Ally`;
            banner.style.display = "block";
        }
    }
}
window.eliminateFaction = eliminateFaction;

// Particles (Pooled InstancedMesh + Cached Floating Text)
const _MAX_INST_SMOKE = 512;
const _MAX_INST_BURST = 512;
let _smokeInstMesh = null;
let _slashInstMesh = null;
let _splatInstMesh = null;
const _smokeActive = [];
const _slashActive = [];
const _splatActive = [];
const _pDummyMat4 = new THREE.Matrix4();
const _pDummyPos = new THREE.Vector3();
const _pDummyQuat = new THREE.Quaternion();
const _pDummyEuler = new THREE.Euler();
const _pDummyScale = new THREE.Vector3();

window.resetParticlePools = function() {
    _smokeActive.length = 0;
    _slashActive.length = 0;
    _splatActive.length = 0;
    if (_smokeInstMesh) { _smokeInstMesh.count = 0; _smokeInstMesh.visible = false; }
    if (_slashInstMesh) { _slashInstMesh.count = 0; _slashInstMesh.visible = false; }
    if (_splatInstMesh) { _splatInstMesh.count = 0; _splatInstMesh.visible = false; }
    if (_hbInstMesh) { _hbInstMesh.geometry.instanceCount = 0; _hbInstMesh.visible = false; }
};

function _ensureParticleInstMeshes() {
    if (!_smokeInstMesh && typeof scene !== "undefined" && scene) {
        const sGeo = getSharedGeo('SphereGeometry', 0.2, 4, 4);
        const sMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0.72 }));
        _smokeInstMesh = new THREE.InstancedMesh(sGeo, sMat, _MAX_INST_SMOKE);
        _smokeInstMesh.count = 0;
        _smokeInstMesh.frustumCulled = false;
        _smokeInstMesh.raycast = typeof _noopRaycast === "function" ? _noopRaycast : function() {};
        scene.add(_smokeInstMesh);
    }
    if (!_slashInstMesh && typeof scene !== "undefined" && scene) {
        const slGeo = getSharedGeo('BoxGeometry', 0.12, 0.12, 0.12);
        const slMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xff0000 }));
        _slashInstMesh = new THREE.InstancedMesh(slGeo, slMat, _MAX_INST_BURST);
        _slashInstMesh.count = 0;
        _slashInstMesh.frustumCulled = false;
        _slashInstMesh.raycast = typeof _noopRaycast === "function" ? _noopRaycast : function() {};
        scene.add(_slashInstMesh);
    }
    if (!_splatInstMesh && typeof scene !== "undefined" && scene) {
        const spGeo = getSharedGeo('BoxGeometry', 0.18, 0.18, 0.18);
        const spMat = registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0x4e342e }));
        _splatInstMesh = new THREE.InstancedMesh(spGeo, spMat, _MAX_INST_BURST);
        _splatInstMesh.count = 0;
        _splatInstMesh.frustumCulled = false;
        _splatInstMesh.raycast = typeof _noopRaycast === "function" ? _noopRaycast : function() {};
        scene.add(_splatInstMesh);
    }
}

function spawnSmoke(x, y, z) {
    const px = x + (GameRNG.vfx.next() - 0.5) * 0.2;
    const pz = z + (GameRNG.vfx.next() - 0.5) * 0.2;
    const rx = GameRNG.vfx.next() * Math.PI;
    const ry = GameRNG.vfx.next() * Math.PI;
    const rz = GameRNG.vfx.next() * Math.PI;
    const vx = (GameRNG.vfx.next() - 0.5) * 0.5;
    const vz = (GameRNG.vfx.next() - 0.5) * 0.5;
    const life = 2.0 + GameRNG.vfx.next();
    if (_smokeActive.length >= _MAX_INST_SMOKE) _smokeActive.shift();
    _smokeActive.push({ x: px, y, z: pz, rx, ry, rz, vx, vz, scale: 1.0, life, maxLife: 3.0 });
}

function spawnAssassinSmoke(unit, x, y, z) {
    if (!unit || !unit.mesh) return;
    const afterimage = unit.mesh.clone();
    
    const toRemove = [];
    afterimage.traverse(child => {
        if (child.name === "mountBarGroup" || (child.isMesh && child.geometry && child.geometry.type === 'RingGeometry')) {
            toRemove.push(child);
        }
    });
    toRemove.forEach(r => {
        if (r.parent) r.parent.remove(r);
    });

    const blackMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85 });
    afterimage.traverse(child => {
        if (child.isMesh) {
            child.material = blackMat;
            if (typeof _noopRaycast === "function") child.raycast = _noopRaycast;
        }
    });
    afterimage.position.set(x, y, z);
    scene.add(afterimage);
    particleEffects.push({
        type: "afterimage",
        mesh: afterimage,
        vx: 0,
        vz: 0,
        life: 1.5,
        maxLife: 1.5
    });
}

window.FLOATING_TEXT_POOL = window.FLOATING_TEXT_POOL || [];
window.__floatingTextTexCache = window.__floatingTextTexCache || new Map();

function _getCachedFloatingTextTexture(text, colorStr) {
    const key = text + "|" + colorStr;
    const cache = window.__floatingTextTexCache;
    let tex = cache.get(key);
    if (tex) return tex;
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    ctx.font = "bold 20px Outfit";
    ctx.fillStyle = colorStr;
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 4;
    ctx.strokeText(text, 10, 24);
    ctx.fillText(text, 10, 24);
    tex = new THREE.CanvasTexture(canvas);
    if (cache.size >= 512) {
        const oldestKey = cache.keys().next().value;
        const oldTex = cache.get(oldestKey);
        cache.delete(oldestKey);
        if (oldTex && oldTex.dispose) oldTex.dispose();
    }
    cache.set(key, tex);
    return tex;
}

function spawnFloatingText(text, x, y, z, colorHex) {
    if (typeof cameraLookAt !== "undefined") {
        const zf = (typeof zoomFactor !== "undefined") ? zoomFactor : 1.0;
        const maxDist = 85 * Math.max(1.0, zf);
        const dx = x - cameraLookAt.x;
        const dz = z - cameraLookAt.z;
        if (dx * dx + dz * dz > maxDist * maxDist) return;
    }
    let colorStr = "#ffffff";
    if (typeof colorHex === "number") {
        colorStr = "#" + colorHex.toString(16).padStart(6, '0');
    } else if (typeof colorHex === "string") {
        colorStr = colorHex;
    }
    const texture = _getCachedFloatingTextTexture(String(text), colorStr);
    let sprite;
    if (window.FLOATING_TEXT_POOL.length > 0) {
        const pooled = window.FLOATING_TEXT_POOL.pop();
        sprite = pooled.sprite;
        sprite.material.map = texture;
        sprite.material.opacity = 1.0;
        sprite.visible = true;
    } else {
        const material = new THREE.SpriteMaterial({ map: texture, transparent: true });
        sprite = new THREE.Sprite(material);
        scene.add(sprite);
        setMeshUserDataRef(sprite, "floatPool", { sprite });
    }
    sprite.position.set(x, y, z);
    sprite.scale.set(2, 0.5, 1);
    
    particleEffects.push({
        mesh: sprite,
        type: "float",
        x: x,
        y: y,
        z: z,
        life: 1.0,
        maxLife: 1.0,
        isFloatingText: true
    });
}

function spawnSlashEffect(x, y, z) {
    const count = 6;
    for (let i = 0; i < count; i++) {
        const vx = (GameRNG.vfx.next() - 0.5) * 4.0;
        const vy = (GameRNG.vfx.next()) * 5.0;
        const vz = (GameRNG.vfx.next() - 0.5) * 4.0;
        if (_slashActive.length >= _MAX_INST_BURST) _slashActive.shift();
        _slashActive.push({ x, y, z, vx, vy, vz, life: 0.4, maxLife: 0.4 });
    }
}

function spawnDeathSplatter(x, y, z, radius) {
    const count = 10;
    for (let i = 0; i < count; i++) {
        const px = x + (GameRNG.vfx.next() - 0.5) * radius;
        const py = y + 0.3;
        const pz = z + (GameRNG.vfx.next() - 0.5) * radius;
        const vx = (GameRNG.vfx.next() - 0.5) * 3;
        const vy = 2 + GameRNG.vfx.next() * 4;
        const vz = (GameRNG.vfx.next() - 0.5) * 3;
        if (_splatActive.length >= _MAX_INST_BURST) _splatActive.shift();
        _splatActive.push({ x: px, y: py, z: pz, vx, vy, vz, life: 0.8, maxLife: 0.8 });
    }
}

function updateParticles(deltaTime) {
    _ensureParticleInstMeshes();
    for (let i = particleEffects.length - 1; i >= 0; i--) {
        const p = particleEffects[i];
        p.life -= deltaTime;
        if (p.life <= 0) {
            if (p.isFloatingText) {
                p.mesh.visible = false;
                if (p.mesh.userData && p.mesh.userData.floatPool) {
                    window.FLOATING_TEXT_POOL.push(p.mesh.userData.floatPool);
                }
            } else if (p.type === "float" || p.type === "smoke" || p.type === "afterimage") {
                scene.remove(p.mesh);
                disposeHierarchy(p.mesh);
            } else if (p.type === "burst") {
                p.parts.forEach(part => { scene.remove(part.mesh); disposeHierarchy(part.mesh); });
            }
            particleEffects.splice(i, 1);
        } else {
            if (p.type === "float") {
                p.y += deltaTime * 1.5;
                p.mesh.position.y = p.y;
                p.mesh.material.opacity = p.life / p.maxLife;
            } else if (p.type === "afterimage") {
                p.mesh.position.y += deltaTime * 1.0;
                const opacity = (p.life / p.maxLife) * 0.85;
                p.mesh.traverse(child => {
                    if (child.isMesh && child.material) {
                        child.material.opacity = opacity;
                    }
                });
            }
        }
    }

    if (_smokeInstMesh) {
        for (let i = _smokeActive.length - 1; i >= 0; i--) {
            const p = _smokeActive[i];
            p.life -= deltaTime;
            if (p.life <= 0) {
                _smokeActive[i] = _smokeActive[_smokeActive.length - 1];
                _smokeActive.pop();
            } else {
                p.y += deltaTime * 2.0;
                p.x += p.vx * deltaTime;
                p.z += p.vz * deltaTime;
                p.scale += deltaTime * 1.5;
                p.ry += deltaTime;
                p.rx += deltaTime * 0.5;
            }
        }
        const n = _smokeActive.length;
        _smokeInstMesh.count = n;
        _smokeInstMesh.visible = n > 0;
        if (n > 0) {
            for (let i = 0; i < n; i++) {
                const p = _smokeActive[i];
                const fadeScale = p.scale * Math.max(0.15, p.life / p.maxLife);
                _pDummyPos.set(p.x, p.y, p.z);
                _pDummyEuler.set(p.rx, p.ry, p.rz);
                _pDummyQuat.setFromEuler(_pDummyEuler);
                _pDummyScale.set(fadeScale, fadeScale, fadeScale);
                _pDummyMat4.compose(_pDummyPos, _pDummyQuat, _pDummyScale);
                _smokeInstMesh.setMatrixAt(i, _pDummyMat4);
            }
            _smokeInstMesh.instanceMatrix.needsUpdate = true;
        }
    }

    const updateBurstList = (list, instMesh) => {
        if (!instMesh) return;
        for (let i = list.length - 1; i >= 0; i--) {
            const p = list[i];
            p.life -= deltaTime;
            if (p.life <= 0) {
                list[i] = list[list.length - 1];
                list.pop();
            } else {
                p.x += p.vx * deltaTime;
                p.y += p.vy * deltaTime;
                p.z += p.vz * deltaTime;
                p.vy -= 9.8 * deltaTime;
                const floor = getTerrainHeight(p.x, p.z);
                if (p.y < floor) {
                    p.y = floor;
                    p.vx *= 0.5;
                    p.vz *= 0.5;
                }
            }
        }
        const n = list.length;
        instMesh.count = n;
        instMesh.visible = n > 0;
        if (n > 0) {
            _pDummyQuat.set(0, 0, 0, 1);
            _pDummyScale.set(1, 1, 1);
            for (let i = 0; i < n; i++) {
                const p = list[i];
                _pDummyPos.set(p.x, p.y, p.z);
                _pDummyMat4.compose(_pDummyPos, _pDummyQuat, _pDummyScale);
                instMesh.setMatrixAt(i, _pDummyMat4);
            }
            instMesh.instanceMatrix.needsUpdate = true;
        }
    };
    updateBurstList(_slashActive, _slashInstMesh);
    updateBurstList(_splatActive, _splatInstMesh);
}
window.currentMarketTab = "resources";
window.setMarketTab = function(tab) {
    window.currentAutoTradeItem = null;
    window.currentMarketTab = tab;
    const tabs = ["resources", "luxuries", "weapons", "armor"];
    tabs.forEach(t => {
        const el = document.getElementById(`tab-market-${t}`);
        if (el) {
            if (t === tab) el.classList.add("active");
            else el.classList.remove("active");
        }
    });
    updateSelectionHUD();
};

window.autoTradeSettings = window.autoTradeSettings || {};
window.currentAutoTradeItem = null;

window.openAutoTradeMenu = function(res) {
    window.currentAutoTradeItem = res;
    const settings = getFactionState(localFaction).autoTradeSettings;
    window.autoTradeSettings = settings;
    if (!settings[res]) {
        settings[res] = { autoBuy: false, autoSell: false, buyAmount: 20, sellAmount: 21 };
    }
        updateUI();
};

window.closeAutoTradeMenu = function() {
    window.currentAutoTradeItem = null;
        updateUI();
};

window.toggleAutoTrade = function(res, type, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "toggle_autotrade", res: res, tradeType: type });
        return;
    }
    const ownerFac = faction || localFaction;
    const settings = getFactionState(ownerFac).autoTradeSettings;
    if (!settings[res]) {
        settings[res] = { autoBuy: false, autoSell: false, buyAmount: 20, sellAmount: 21 };
    }
    const s = settings[res];
    if (type === 'buy') s.autoBuy = !s.autoBuy;
    if (type === 'sell') s.autoSell = !s.autoSell;
    if (ownerFac === localFaction) {
        updateUI();
        const el = document.getElementById("market-list");
        if (el) el.dataset.renderedState = "";
        if (typeof updateSelectionHUD === "function") updateSelectionHUD();
    }
};

window.adjustAutoTradeAmount = function(event, res, type, delta, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const mult = (event && event.altKey) ? 50 : ((event && event.shiftKey) ? 10 : 1);
        window.PvpCommands.queue({ type: "adjust_autotrade", res: res, tradeType: type, delta: delta, mult: mult });
        return;
    }
    const ownerFac = faction || localFaction;
    const settings = getFactionState(ownerFac).autoTradeSettings;
    if (!settings[res]) {
        settings[res] = { autoBuy: false, autoSell: false, buyAmount: 20, sellAmount: 21 };
    }
    const s = settings[res];
    let mult = 1;
    if (event && event.shiftKey) mult = 10;
    if (event && event.altKey) mult = 50;
    if (type === 'buy') {
        s.buyAmount = Math.max(0, s.buyAmount + delta * mult);
        if (s.buyAmount >= s.sellAmount) s.sellAmount = s.buyAmount + 1;
    }
    if (type === 'sell') {
        s.sellAmount = Math.max(0, s.sellAmount + delta * mult);
        if (s.sellAmount <= s.buyAmount) s.buyAmount = Math.max(0, s.sellAmount - 1);
    }
    if (ownerFac === localFaction) {
        updateUI();
        const el = document.getElementById("market-list");
        if (el) el.dataset.renderedState = "";
        if (typeof updateSelectionHUD === "function") updateSelectionHUD();
    }
};

window.handleAutoTrade = function(faction) {
    const ownerFac = faction || "red";
    if (!isEconomyFaction(ownerFac)) return;
    const settings = getFactionState(ownerFac).autoTradeSettings;
    if (!settings) return;
    const fRes = getFactionResources(ownerFac);
    const hasMarket = entities.some(e => e.faction === ownerFac && e.type === "market" && e.state !== "dead" && !e.isPlanned);
    if (!hasMarket) return;
    
    for (const [res, s] of Object.entries(settings)) {
        if (!s.autoBuy && !s.autoSell) continue;
        
        let available = 0;
        const isRaw = ["food", "wood", "iron", "stone", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(res);
        if (isRaw) {
            available = fRes[res] || 0;
        } else {
            let targetType = res === "horse" ? "stables" : "barracks";
            entities.forEach(e => {
                if (e.type === targetType && e.faction === ownerFac && e.state !== "dead" && !e.isPlanned) {
                    available += (e.inventory && e.inventory[res]) || 0;
                }
            });
        }

        if (s.autoSell && available > s.sellAmount) {
            let toSell = available - s.sellAmount;
            window.tradeMarket(null, res, "sell", toSell, ownerFac, true);
        } else if (s.autoBuy && available < s.buyAmount) {
            let toBuy = s.buyAmount - available;
            window.tradeMarket(null, res, "buy", toBuy, ownerFac, true);
        }
    }
};

window.tradeMarket = function(event, item, action, overrideMultiplier = null, faction = null, silent = false) {
    if (!silent && !faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const mult = overrideMultiplier !== null
            ? overrideMultiplier
            : ((event && event.altKey) ? 50 : ((event && event.shiftKey) ? 10 : 1));
        window.PvpCommands.queue({ type: "market_trade", item: item, action: action, mult: mult });
        return;
    }
    const ownerFac = faction || localFaction;
    const fRes = getFactionResources(ownerFac);
    const shouldLog = !silent && ownerFac === localFaction;
    const marketPrices = {
        "food": { buy: 4, sell: 2 },
        "premium_food": { buy: 6, sell: 3 },
        "brew": { buy: 6, sell: 3 },
        "furniture": { buy: 12, sell: 6 },
        "gem": { buy: 240, sell: 120 },
        "fine_wares": { buy: 18, sell: 9 },
        "wood": { buy: 2, sell: 1 },
        "iron": { buy: 6, sell: 3 },
        "stone": { buy: 4, sell: 2 },
        "Spear": { buy: 30, sell: 15 },
        "Pike": { buy: 60, sell: 30 },
        "Halberd": { buy: 150, sell: 75 },
        "Poleaxe": { buy: 300, sell: 150 },
        "Axe": { buy: 90, sell: 45 },
        "Sword": { buy: 180, sell: 90 },
        "Mace": { buy: 180, sell: 90 },
        "Short Bow": { buy: 60, sell: 30 },
        "Longbow": { buy: 90, sell: 45 },
        "Crossbow": { buy: 240, sell: 120 },
        "cloth": { buy: 60, sell: 30 },
        "leather": { buy: 120, sell: 60 },
        "chain": { buy: 90, sell: 45 },
        "plate": { buy: 180, sell: 90 }
    };
    const price = marketPrices[item];
    if (!price) return;
    let multiplier = overrideMultiplier;
    if (multiplier === null) {
        multiplier = (event && event.altKey) ? 50 : ((event && event.shiftKey) ? 10 : 1);
    }
    const isRaw = ["food", "wood", "iron", "stone", "premium_food", "brew", "furniture", "gem", "fine_wares"].includes(item);
    if (action === "buy") {
        let maxAffordable = Math.floor(fRes.gold / price.buy);
        let toBuy = Math.min(multiplier, maxAffordable);
        if (toBuy > 0) {
            fRes.gold -= toBuy * price.buy;
            if (isRaw) {
                fRes[item] += toBuy;
            } else {
                let targetType = item === "horse" ? "stables" : "barracks";
                let b = entities.find(e => e.type === targetType && e.faction === ownerFac && e.state !== "dead" && !e.isPlanned);
                if (!b) {
                    fRes.gold += toBuy * price.buy; // Refund
                    if (shouldLog) {
                        showStatusLog("Need a " + (targetType === "stables" ? "Stables" : "Barracks") + " to store " + item);
                        if (typeof playSfx === "function") playSfx("ui_error");
                    }
                    return;
                }
                b.inventory[item] = (b.inventory[item] || 0) + toBuy;
            }
            if (window.MatchStats) window.MatchStats.recordMarketTrade(ownerFac, "buy", item, toBuy, toBuy * price.buy);
            if (shouldLog) {
                showStatusLog(`Bought ${toBuy} ${item} for ${toBuy * price.buy}g`);
                if (typeof playSfx === "function") playSfx("coin");
            }
            if (ownerFac === localFaction) updateUI();
        } else {
            if (shouldLog) {
                showStatusLog("Not enough gold to buy " + item);
                if (typeof playSfx === "function") playSfx("ui_error");
            }
        }
    } else if (action === "sell") {
        let available = 0;
        if (isRaw) {
            available = fRes[item];
        } else {
            let targetType = item === "horse" ? "stables" : "barracks";
            entities.forEach(e => {
                if (e.type === targetType && e.faction === ownerFac && e.state !== "dead" && !e.isPlanned) {
                    available += (e.inventory[item] || 0);
                }
            });
        }
        let toSell = Math.min(multiplier, available);
        if (toSell > 0) {
            if (isRaw) {
                fRes[item] -= toSell;
            } else {
                let remainingToSell = toSell;
                let targetType = item === "horse" ? "stables" : "barracks";
                entities.forEach(e => {
                    if (e.type === targetType && e.faction === ownerFac && e.state !== "dead" && !e.isPlanned && remainingToSell > 0) {
                        let take = Math.min(e.inventory[item] || 0, remainingToSell);
                        e.inventory[item] -= take;
                        remainingToSell -= take;
                    }
                });
            }
            fRes.gold += toSell * price.sell;
            if (window.MatchStats) window.MatchStats.recordMarketTrade(ownerFac, "sell", item, toSell, toSell * price.sell);
            if (shouldLog) {
                showStatusLog(`Sold ${toSell} ${item} for ${toSell * price.sell}g`);
                if (typeof playSfx === "function") playSfx("coin");
            }
            if (ownerFac === localFaction) updateUI();
        } else {
            if (shouldLog) {
                showStatusLog("Not enough " + item + " to sell");
                if (typeof playSfx === "function") playSfx("ui_error");
            }
        }
    }
};
