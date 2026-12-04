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
        window.autoTradeTimer = (window.autoTradeTimer || 0) + deltaTime;
        if (window.autoTradeTimer >= 1.0) {
            window.autoTradeTimer -= 1.0;
            if (window.handleAutoTrade) {
                window.handleAutoTrade("red");
                if (isEconomyFaction("blue")) window.handleAutoTrade("blue");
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
            redKeep: null, blueKeep: null,
            redHouses: [], blueHouses: [],
            redBarracks: [], blueBarracks: [],
            stables: [], plannedBuildings: [], trees: []
        };
        const gsc = window.__gameStateCache;
        gsc.redKeep = null; gsc.blueKeep = null;
        gsc.redHouses.length = 0; gsc.blueHouses.length = 0;
        gsc.redBarracks.length = 0; gsc.blueBarracks.length = 0;
        gsc.stables.length = 0; gsc.plannedBuildings.length = 0; gsc.trees.length = 0;

        for (let i = 0; i < buildings.length; i++) {
            const e = buildings[i];
            if (e.type === "tree" && e.state !== "dead") {
                gsc.trees.push(e);
            }
            if (e.isPlanned) {
                gsc.plannedBuildings.push(e);
                continue;
            }
            if (e.type === "keep") {
                if (e.faction === "red") gsc.redKeep = e;
                else if (e.faction === "blue") gsc.blueKeep = e;
            } else if (e.type === "house") {
                if (e.faction === "red") gsc.redHouses.push(e);
                else if (e.faction === "blue") gsc.blueHouses.push(e);
            } else if (e.type === "barracks") {
                if (e.faction === "red") gsc.redBarracks.push(e);
                else if (e.faction === "blue") gsc.blueBarracks.push(e);
            } else if (e.type === "stables") {
                gsc.stables.push(e);
            }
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
        if (gameDifficulty === "test") {
            runAI(deltaTime);
        } else if (gameDifficulty !== "pvp") {
            runHardModeAI(deltaTime);
        }
        if (simTick % 15 === 0) updateDefenses(deltaTime * 15);
        // --- FOOD CONSUMPTION, STARVATION & HOMELESSNESS ---
        const econFactions = isEconomyFaction("blue") ? ["red", "blue"] : ["red"];
        econFactions.forEach(fac => {
            const fState = getFactionState(fac);
            const fRes = fState.resources;
            const keep = window.__gameStateCache ? (fac === "red" ? window.__gameStateCache.redKeep : window.__gameStateCache.blueKeep) : null;

            fState.foodTimer -= deltaTime;
            if (fac === "red") globalFoodTimer = fState.foodTimer;
            if (fState.foodTimer <= 0) {
                fState.foodTimer = 20.0;
                if (fac === "red") globalFoodTimer = 20.0;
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
                    if (keep) {
                        spawnFloatingText("+" + premiumConsumed + " Gold", keep.x, keep.y + 4.0, keep.z, 0xffd700);
                    }
                }
                let peopleCount = facInfantry.length + facCavalry.length + siegePeasants;
                let brewConsumed = Math.min(peopleCount, fRes.brew || 0);
                if (brewConsumed > 0) {
                    fRes.brew -= brewConsumed;
                    fRes.gold += brewConsumed * 4;
                    if (keep) {
                        spawnFloatingText("+" + (brewConsumed * 4) + " Gold (Brew)", keep.x, keep.y + 4.5, keep.z, 0xffd700);
                    }
                }
                let furnConsumed = Math.min(peopleCount, fRes.furniture || 0);
                if (furnConsumed > 0) {
                    fRes.furniture -= furnConsumed;
                    fRes.gold += furnConsumed * 7;
                    if (keep) {
                        spawnFloatingText("+" + (furnConsumed * 7) + " Gold (Furn)", keep.x, keep.y + 5.0, keep.z, 0xffd700);
                    }
                }
                let gemConsumed = Math.min(peopleCount, fRes.gem || 0);
                if (gemConsumed > 0) {
                    fRes.gem -= gemConsumed;
                    fRes.gold += gemConsumed * 121;
                    if (keep) {
                        spawnFloatingText("+" + (gemConsumed * 121) + " Gold (Gem)", keep.x, keep.y + 5.5, keep.z, 0x00ffff);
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
                    const uCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((unit.x + 150) / SPATIAL_CELL_SIZE)));
                    const uCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((unit.z + 150) / SPATIAL_CELL_SIZE)));
                    for(let dx=-1; dx<=1 && !broken; dx++) {
                        for(let dz=-1; dz<=1 && !broken; dz++) {
                            const cx = uCellX + dx;
                            const cz = uCellZ + dz;
                            if(cx >= 0 && cx < SPATIAL_WIDTH && cz >= 0 && cz < SPATIAL_HEIGHT) {
                                const cellUnits = unitGrid[cz * SPATIAL_WIDTH + cx];
                                if(cellUnits) {
                                    for(let i=0; i<cellUnits.length; i++) {
                                        const other = cellUnits[i];
                                        if (other.state === "dead" || other === unit || other.faction === unit.faction) continue;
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

    // Cleanup dead entities deferred to end of simulation tick
    for (let i = entities.length - 1; i >= 0; i--) {
        if (entities[i].isDead) {
            entities.splice(i, 1);
        }
    }
    if (gameDifficulty === "pvp" && window.PvpLockstep) {
        window.PvpLockstep.onAfterSimTick(simTick);
    }
}
window.stepSimulation = stepSimulation;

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
    if (window.uiNeedsUpdate) {
        forceUpdateUI();
        window.uiNeedsUpdate = false;
    }
    if (!isGameOver && renderFrameCount % 15 === 0 && selectedEntities.length > 0) {
        updateSelectionHUD();
    }
    handleCameraMovement(frameDt);

    entities.forEach(e => {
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
        if (renderFrameCount % 15 === 0 && e.type === "loadhouse" && e.cratesGroup) {
            let currentStorage = 0;
            if (e.storage) currentStorage = Object.values(e.storage).reduce((a,b)=>a+b,0);
            const cratesToShow = Math.min(8, Math.ceil((currentStorage / 200) * 8));
            e.cratesGroup.children.forEach((crate, idx) => {
                crate.visible = idx < cratesToShow;
            });
        }
    });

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

        if (moveMarkersLine) {
            moveMarkersLine.geometry.dispose();
            moveMarkersLine.geometry = new THREE.BufferGeometry();
            moveMarkersLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(movePos, 3));
            moveMarkersLine.geometry.setAttribute('color', new THREE.Float32BufferAttribute(moveCol, 3));
        }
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
                            let maxR = r * 3.0; // handle downhill height advantage
                            let bestR = 0;
                            for (let step = 0; step < 10; step++) {
                                let midR = (minR + maxR) / 2;
                                let tx = cx + midR * Math.cos(theta);
                                let tz = cz + midR * Math.sin(theta);
                                let ty = getTerrainHeight(tx, tz);
                                let heightAdv = isRanged ? Math.max(0, cy - ty) : 0;
                                // 0.1 for attack_ground pseudo-target radius, consistent with handleCombat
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
                            let py = getTerrainHeight(px, pz) + 0.25; // float slightly above terrain
                            points.push({x: px, y: py, z: pz});
                        }

                        for (let i = 0; i < numSegments; i++) {
                            const p1 = points[i];
                            const p2 = points[(i + 1) % numSegments];
                            rangePos.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
                            rangeCol.push(1, 0, 0, 1, 0, 0); // fine red line
                        }
                    }
                }
            });
        }
        if (rangeMarkersLine) {
            rangeMarkersLine.geometry.dispose();
            rangeMarkersLine.geometry = new THREE.BufferGeometry();
            rangeMarkersLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(rangePos, 3));
            rangeMarkersLine.geometry.setAttribute('color', new THREE.Float32BufferAttribute(rangeCol, 3));
        }
    }

    // Spy Disguise Visuals & Assassin Stealth Mechanic
    activeUnits.forEach(unit => {
        if (unit.isDead || unit.state === "dead") return;
        if (unit.weapon === "Spy" && unit.mesh) {
            const body = unit.mesh.children.find(c => c.name === "spyBody");
            if (body) {
                makeMaterialUnique(body);
                if (unit.isDisguised) {
                    body.material.color.setHex(unit.faction === localFaction ? 0x800080 : 0xffffff);
                } else {
                    body.material.color.setHex(0x222222);
                }
            }
        }
        // Assassin Stealth Mechanic
        if (unit.weapon === "Assassin") {
            let minEnemyDist = Infinity;
            const uCellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((unit.x + 150) / SPATIAL_CELL_SIZE)));
            const uCellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((unit.z + 150) / SPATIAL_CELL_SIZE)));
            for(let dx=-1; dx<=1; dx++) {
                for(let dz=-1; dz<=1; dz++) {
                    const cx = uCellX + dx;
                    const cz = uCellZ + dz;
                    if(cx >= 0 && cx < SPATIAL_WIDTH && cz >= 0 && cz < SPATIAL_HEIGHT) {
                        const cellUnits = unitGrid[cz * SPATIAL_WIDTH + cx];
                        if (cellUnits) {
                            for(let i=0; i<cellUnits.length; i++) {
                                const other = cellUnits[i];
                                if (other.state === "dead" || other === unit || other.faction === unit.faction) continue;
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

            if (unit.faction !== localFaction) {
                // Enemy assassin fading in for local player
                if (hasMask) {
                    if (minEnemyDist > 16.0) {
                        bodyOpacity = 0.0;
                        maskOpacity = 0.0;
                        isVisible = false;
                    } else if (minEnemyDist > 10.0) {
                        bodyOpacity = 0.0;
                        maskOpacity = 1.0 - ((minEnemyDist - 10.0) / 6.0) * 0.9;
                    } else if (minEnemyDist > 5.0) {
                        bodyOpacity = 1.0 - ((minEnemyDist - 5.0) / 5.0) * 0.9;
                        maskOpacity = 1.0;
                    } else {
                        bodyOpacity = 1.0;
                        maskOpacity = 1.0;
                    }
                } else {
                    if (minEnemyDist > 16.0) {
                        bodyOpacity = 0.0;
                        isVisible = false;
                    } else if (minEnemyDist <= 10.0) {
                        bodyOpacity = 1.0;
                    } else {
                        bodyOpacity = 1.0 - ((minEnemyDist - 10.0) / 6.0) * 0.9;
                    }
                    maskOpacity = bodyOpacity;
                }
            } else {
                // Player's own assassin
                bodyOpacity = minEnemyDist <= 15.0 ? 1.0 : 0.6;
                maskOpacity = bodyOpacity;
            }
            if (unit.mesh) {
                unit.mesh.visible = isVisible;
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
                            c.material.opacity = isMaskPart ? maskOpacity : bodyOpacity;
                            c.material.transparent = true;
                        }
                    }
                });
            }
        }
    });
    updateParticles(frameDt);
    if (renderFrameCount % 5 === 0) drawMinimap();

    // Update Healthbars
    if (!window.__hbSettingEl) window.__hbSettingEl = document.getElementById('healthbar-setting');
    const hbSettingEl = window.__hbSettingEl;
    const hbSetting = hbSettingEl ? hbSettingEl.value : 'default';
    activeUnits.concat(buildings).forEach(ent => {
        if (!ent || ent.type === "tower_tile" || ent.type === "tree" || ent.type === "iron" || ent.type === "stone" || ent.type === "gold" || ent.type === "wall_column" || ent.type === "wall_ramp" || ent.type === "gatehouse" || ent.type === "tower") return;
        if (!ent.mesh || ent.isDead || ent.state === "dead") {
            if (ent.healthBar) {
                scene.remove(ent.healthBar);
                if (ent.healthBar.material) {
                    if (ent.healthBar.material.map) ent.healthBar.material.map.dispose();
                    ent.healthBar.material.dispose();
                }
                if (ent.healthTexture) ent.healthTexture.dispose();
                ent.healthBar = null;
            }
            return;
        }

        const maxHp = ent.maxHealth || (BASE_STATS[ent.type] && BASE_STATS[ent.type].maxHp) || 100;
        const currentHp = ent.health || 0;
        const isHurt = currentHp < maxHp;
        const isSelected = selectedEntities.includes(ent);

        let shouldShow = false;
        if (hbSetting === 'always') shouldShow = true;
        else if (hbSetting === 'default') shouldShow = (isHurt || isSelected);

        if (shouldShow) {
            if (!ent.healthBar) {
                ent.healthCanvas = document.createElement('canvas');
                ent.healthCanvas.width = 256;
                ent.healthCanvas.height = 32;
                ent.healthTexture = new THREE.CanvasTexture(ent.healthCanvas);
                ent.healthTexture.minFilter = THREE.NearestFilter;
                ent.healthTexture.magFilter = THREE.NearestFilter;

                const mat = new THREE.SpriteMaterial({ map: ent.healthTexture, depthTest: false, transparent: true });
                ent.healthBar = new THREE.Sprite(mat);
                ent.healthBar.renderOrder = 1000;

                // Scale bar based on unit radius (diameter of unit)
                const diameter = (ent.radius || 0.5) * 2.0;
                ent.healthBar.scale.set(Math.max(1.0, diameter), Math.max(1.0, diameter) * 0.125, 1);

                scene.add(ent.healthBar);
                ent.lastHealthRendered = -1;
                ent.lastSelectedRendered = null;
            }

            ent.healthBar.visible = true;
            ent.healthBar.position.set(ent.x, ent.y + (ent.height || 1.5) + 0.8, ent.z);

            // Only redraw canvas if health or selection state changed
            if (ent.lastHealthRendered !== currentHp || ent.lastSelectedRendered !== isSelected) {
                const ctx = ent.healthCanvas.getContext('2d');
                const w = ent.healthCanvas.width;
                const h = ent.healthCanvas.height;

                ctx.clearRect(0, 0, w, h);

                // Background
                ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
                ctx.fillRect(0, 0, w, h);

                // Border color based on faction
                let teamColor = "#ffeb3b";
                if (ent.faction === "red") teamColor = "#d32f2f";
                else if (ent.faction === "blue") teamColor = "#1976d2";

                ctx.strokeStyle = teamColor;
                ctx.lineWidth = isSelected ? 10 : 5;
                ctx.strokeRect(0, 0, w, h);

                const innerX = isSelected ? 5 : 2.5;
                const innerY = isSelected ? 5 : 2.5;
                const innerW = w - innerX * 2;
                const innerH = h - innerY * 2;

                const hpPerSliver = 25;
                const totalSlivers = Math.ceil(maxHp / hpPerSliver);

                // Gap between slivers
                const gap = totalSlivers > 64 ? 0 : (totalSlivers > 32 ? 1 : 2);
                const sliverWidth = (innerW - (totalSlivers - 1) * gap) / totalSlivers;
                const currentSlivers = Math.max(0, currentHp) / hpPerSliver;

                for (let i = 0; i < Math.ceil(currentSlivers); i++) {
                    let color = "#39ff14"; // Neon Green
                    if (i === 0) color = "#f44336"; // Red
                    else if (i === 1) color = "#ff9800"; // Orange
                    else if (i === 2) color = "#ffeb3b"; // Yellow

                    ctx.fillStyle = color;

                    let drawWidth = sliverWidth;
                    if (i === Math.floor(currentSlivers)) {
                        drawWidth = sliverWidth * (currentSlivers % 1);
                    }

                    ctx.fillRect(innerX + i * (sliverWidth + gap), innerY, drawWidth, innerH);
                }

                ent.healthTexture.needsUpdate = true;
                ent.lastHealthRendered = currentHp;
                ent.lastSelectedRendered = isSelected;
            }

        } else {
            if (ent.healthBar) {
                ent.healthBar.visible = false;
            }
        }
    });

    renderer.render(scene, camera);
}

function gameLoop(timestamp) {
    if (!isGameStarted) {
        lastTime = timestamp; // Keep clock fresh so deltaTime doesn't jump
        simAccumulator = 0;
        requestAnimationFrame(gameLoop);
        return;
    }
    if (window.isPaused) {
        lastTime = timestamp;
        simAccumulator = 0;
        renderer.render(scene, camera);
        requestAnimationFrame(gameLoop);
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
    while (simAccumulator >= SIM_FIXED_DT && ticksRun < maxTicks) {
        if (gameDifficulty === "pvp" && window.PvpLockstep && !window.PvpLockstep.canStepTick(simTick)) {
            simAccumulator = Math.min(simAccumulator, SIM_FIXED_DT * 2);
            break;
        }
        stepSimulation(SIM_FIXED_DT);
        simAccumulator -= SIM_FIXED_DT;
        ticksRun++;
    }
    if (ticksRun === maxTicks && simAccumulator > SIM_FIXED_DT) {
        simAccumulator = 0;
    }

    renderFrame(frameDt);
    requestAnimationFrame(gameLoop);
}
// Deal Damage
function dealDamage(attacker, victim, amount) {
    if (!victim || victim.state === "dead" || victim.isGroundTarget) return;

    if (victim.type === "tower_tile" && victim.parentId) {
        let parentTower = entities.find(e => e.id === victim.parentId);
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
    victim.health = Math.max(victim.health - finalDamage, 0);
    if (finalDamage > 0) victim.healCooldown = 10.0;
    if (showDamageIndicators) {
        spawnFloatingText("-" + finalDamage + " HP", victim.x, victim.y + (victim.height || 1) + 0.5, victim.z, attacker.faction === "red" ? 0xd32f2f : 0x1976d2);
    }
    if (victim.type === "wall_column" && victim.blocks) {
        const expectedBlocks = Math.ceil(victim.health / 100);
        if (expectedBlocks < victim.blocks.length && expectedBlocks > 0) {
            victim.blocks.length = expectedBlocks;
            victim.height = expectedBlocks;
            scene.remove(victim.mesh);
            disposeHierarchy(victim.mesh);
            victim.mesh = buildEntityMesh(victim);
            victim.mesh.position.set(victim.x, victim.y, victim.z);
            scene.add(victim.mesh);
        }
    }
    if (victim.health <= 0) {
        triggerDeath(victim, attacker);
    }
    if (selectedEntities.includes(victim) || selectedEntities.includes(attacker)) {
        updateSelectionHUD();
    }
}
window.killEntity = function(id, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "kill_entities", entityIds: [id] });
        return;
    }
    const ownerFac = faction || localFaction;
    const e = entities.find(x => x.id === id);
    if (e && e.faction === ownerFac) {
        triggerDeath(e, null);
        updateUI();
    }
};
// Death Trigger
function triggerDeath(victim, killer) {
    if (victim.state === "dead") return;
    if (victim.type === "tree") window.minimapBgDirty = true;
    victim.state = "dead";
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
            let tile = entities.find(e => e.id === tileId);
            if (tile && tile.state !== "dead") triggerDeath(tile, killer);
        });
    }
    if (victim.baseSpeed === 0) {
        buildingGridDirty = true;
        // Free any workers assigned to this destroyed building to prevent them from becoming stuck in zombie states
        entities.forEach(e => {
            if (e.type === "peasant" && (e.workerBuilding === victim || e.targetSiegeShop === victim)) {
                releaseWorkerFromBuilding(e, victim);
            }
        });
    }
    if (killer) {
        killer.killCount++;
        if (killer.weapon === "Assassin" && killer.mesh) {
            const mask = killer.mesh.getObjectByName("assassinMask");
            if (mask) mask.visible = true;
        }

        // Anti-wall cheese for enemy AI
        if (gameDifficulty !== "pvp" && killer.faction === "blue" && victim.faction === "red") {
            const isWall = (victim.type === "wall_column" || victim.type === "gatehouse" || victim.type === "wall_ramp" || victim.type === "tower" || victim.material === "stone");
            if (isWall) {
                killer.ignoreWallsTimer = 10.0;
                
                // Immediately target nearest valid player unit
                let bestTarget = null;
                let minDist = Infinity;
                if (window.__activeUnits) {
                    window.__activeUnits.forEach(e => {
                        if (e.faction === "red" && e.state !== "dead") {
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
    const index = entities.indexOf(victim);
    if (index > -1) {
        // entities.splice(index, 1); // Deferred to end of frame to prevent iteration crashes
    }
    if (victim.type === "wall_column" || victim.type === "gatehouse" || victim.type === "tower") {
        updateWallNeighborsAround([{x: victim.x, z: victim.z}]);
    }
    if (victim.type === "king") {
        endGame(victim.faction === "red" ? "blue" : "red");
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
// Particles
function spawnSmoke(x, y, z) {
    const geo = getSharedGeo('SphereGeometry', 0.2, 4, 4);
    const mat = new THREE.MeshBasicMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0.8 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x + (GameRNG.vfx.next() - 0.5) * 0.2, y, z + (GameRNG.vfx.next() - 0.5) * 0.2);
    mesh.rotation.set(GameRNG.vfx.next() * Math.PI, GameRNG.vfx.next() * Math.PI, GameRNG.vfx.next() * Math.PI);
    scene.add(mesh);
    particleEffects.push({
        type: "smoke",
        mesh: mesh,
        vx: (GameRNG.vfx.next() - 0.5) * 0.5,
        vz: (GameRNG.vfx.next() - 0.5) * 0.5,
        life: 2.0 + GameRNG.vfx.next(),
        maxLife: 3.0
    });
}
function spawnAssassinSmoke(unit, x, y, z) {
    if (!unit || !unit.mesh) return;
    const afterimage = unit.mesh.clone();
    
    const rings = [];
    afterimage.traverse(child => {
        if (child.isMesh && child.geometry && child.geometry.type === 'RingGeometry') rings.push(child);
    });
    rings.forEach(r => {
        if (r.parent) r.parent.remove(r);
    });

    const blackMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.85 });
    afterimage.traverse(child => {
        if (child.isMesh) {
            child.material = blackMat;
        }
    });
    afterimage.position.set(x, y, z);
    scene.add(afterimage);
    particleEffects.push({
        type: "afterimage", // Uses custom fading logic for group meshes
        mesh: afterimage,
        vx: 0,
        vz: 0,
        life: 1.5,
        maxLife: 1.5
    });
}
window.FLOATING_TEXT_POOL = window.FLOATING_TEXT_POOL || [];
function spawnFloatingText(text, x, y, z, colorHex) {
    let sprite, canvas, ctx, texture;
    if (window.FLOATING_TEXT_POOL.length > 0) {
        let pooled = window.FLOATING_TEXT_POOL.pop();
        sprite = pooled.sprite;
        canvas = pooled.canvas;
        ctx = pooled.ctx;
        texture = pooled.texture;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        sprite.visible = true;
    } else {
        canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 32;
        ctx = canvas.getContext("2d");
        texture = new THREE.CanvasTexture(canvas);
        const material = new THREE.SpriteMaterial({ map: texture, transparent: true });
        sprite = new THREE.Sprite(material);
        scene.add(sprite);
        sprite.userData = { sprite, canvas, ctx, texture };
    }
    
    ctx.font = "bold 20px Outfit";
    
    let colorStr = "#ffffff";
    if (typeof colorHex === "number") {
        colorStr = "#" + colorHex.toString(16).padStart(6, '0');
    } else if (typeof colorHex === "string") {
        colorStr = colorHex;
    }
    
    ctx.fillStyle = colorStr;
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 4;
    ctx.strokeText(text, 10, 24);
    ctx.fillText(text, 10, 24);
    texture.needsUpdate = true;
    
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
    const geometry = new THREE.BoxGeometry(0.12, 0.12, 0.12);
    const material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
    const count = 6;
    const parts = [];
    for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, y, z);
        scene.add(mesh);
        parts.push({
            mesh: mesh,
            vx: (GameRNG.vfx.next() - 0.5) * 4.0,
            vy: (GameRNG.vfx.next()) * 5.0,
            vz: (GameRNG.vfx.next() - 0.5) * 4.0
        });
    }
    particleEffects.push({
        type: "burst",
        parts: parts,
        life: 0.4,
        maxLife: 0.4
    });
}
function spawnDeathSplatter(x, y, z, radius) {
    const geometry = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const material = new THREE.MeshBasicMaterial({ color: 0x4e342e });
    const count = 10;
    const parts = [];
    for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x + (GameRNG.vfx.next() - 0.5) * radius, y + 0.3, z + (GameRNG.vfx.next() - 0.5) * radius);
        scene.add(mesh);
        parts.push({
            mesh: mesh,
            vx: (GameRNG.vfx.next() - 0.5) * 3,
            vy: 2 + GameRNG.vfx.next() * 4,
            vz: (GameRNG.vfx.next() - 0.5) * 3
        });
    }
    particleEffects.push({
        type: "burst",
        parts: parts,
        life: 0.8,
        maxLife: 0.8
    });
}
function updateParticles(deltaTime) {
    for (let i = particleEffects.length - 1; i >= 0; i--) {
        const p = particleEffects[i];
        p.life -= deltaTime;
        if (p.life <= 0) {
            if (p.isFloatingText) {
                p.mesh.visible = false;
                window.FLOATING_TEXT_POOL.push(p.mesh.userData);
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
            } else if (p.type === "smoke") {
                p.mesh.position.y += deltaTime * 2.0;
                p.mesh.position.x += p.vx * deltaTime;
                p.mesh.position.z += p.vz * deltaTime;
                p.mesh.scale.addScalar(deltaTime * 1.5);
                p.mesh.rotation.y += deltaTime;
                p.mesh.rotation.x += deltaTime * 0.5;
                p.mesh.material.opacity = (p.life / p.maxLife) * 0.8;
            } else if (p.type === "burst") {
                p.parts.forEach(part => {
                    part.mesh.position.x += part.vx * deltaTime;
                    part.mesh.position.y += part.vy * deltaTime;
                    part.mesh.position.z += part.vz * deltaTime;
                    part.vy -= 9.8 * deltaTime;
                    const floor = getTerrainHeight(part.mesh.position.x, part.mesh.position.z);
                    if (part.mesh.position.y < floor) {
                        part.mesh.position.y = floor;
                        part.vx *= 0.5;
                        part.vz *= 0.5;
                    }
                });
            }
        }
    }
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
        const isRaw = ["food", "wood", "iron", "stone", "premium_food", "brew", "furniture", "gem"].includes(res);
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
    const isRaw = ["food", "wood", "iron", "stone", "premium_food", "brew", "furniture", "gem"].includes(item);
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
                    if (shouldLog) showStatusLog("Need a " + (targetType === "stables" ? "Stables" : "Barracks") + " to store " + item);
                    return;
                }
                b.inventory[item] = (b.inventory[item] || 0) + toBuy;
            }
            if (shouldLog) showStatusLog(`Bought ${toBuy} ${item} for ${toBuy * price.buy}g`);
            if (ownerFac === localFaction) updateUI();
        } else {
            if (shouldLog) showStatusLog("Not enough gold to buy " + item);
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
            if (shouldLog) showStatusLog(`Sold ${toSell} ${item} for ${toSell * price.sell}g`);
            if (ownerFac === localFaction) updateUI();
        } else {
            if (shouldLog) showStatusLog("Not enough " + item + " to sell");
        }
    }
};
