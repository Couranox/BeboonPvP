// --- BLUE FACTION AI ---
let aiActionTimer = 5.0;
function runAI(deltaTime) {
    if (isGameOver) return;
    aiActionTimer -= deltaTime;
    if (aiActionTimer > 0) return;
    aiActionTimer = 10.0 + GameRNG.sim.next() * 10.0;
    const blueKeep = (window.__gameStateCache ? window.__gameStateCache.blueKeep : null);
    const blueKing = entities.find(e => e.type === "king" && e.faction === "blue");
    if (!blueKeep || !blueKing) return;
    const bluePeasants = entities.filter(e => e.type === "peasant" && e.faction === "blue" && e.state !== "dead");
    const blueSoldiers = entities.filter(e => e.type === "soldier" && e.faction === "blue" && e.state !== "dead");
    const blueHouses = (window.__gameStateCache ? window.__gameStateCache.blueHouses : entities.filter(e => e.type === "house" && e.faction === "blue" && e.state !== "dead"));
    const blueBarracks = (window.__gameStateCache ? window.__gameStateCache.blueBarracks : entities.filter(e => e.type === "barracks" && e.faction === "blue" && e.state !== "dead"));
    // Base Construction
    if (blueHouses.length < 2) {
        const angle = GameRNG.sim.angle();
        const dist = 6 + GameRNG.sim.next() * 8;
        createEntity("house", "blue", blueKeep.x + Math.cos(angle) * dist, blueKeep.z + Math.sin(angle) * dist);
    } else if (blueBarracks.length === 0) {
        const angle = GameRNG.sim.angle();
        const dist = 7 + GameRNG.sim.next() * 6;
        createEntity("barracks", "blue", blueKeep.x + Math.cos(angle) * dist, blueKeep.z + Math.sin(angle) * dist);
    }
    // AI unit training (skips inventory check)
    if (blueBarracks.length > 0 && bluePeasants.length > 3) {
        const b = GameRNG.sim.pick(blueBarracks);
        const p = bluePeasants.find(e => e.state === "wander");
        if (p && b) {
            p.state = "training";
            p.targetBarracks = b;
            const validWeapons = Object.keys(WEAPONS).filter(w => w !== "Ballista" && w !== "Catapult" && w !== "Trebuchet" && w !== "Mangonel" && w !== "Shield" && w !== "Ram" && w !== "Siege Tower");
            const rWeapon = GameRNG.sim.pick(validWeapons);
            p.trainingConfig = { weapon: rWeapon, armors: [] };
            const angle = GameRNG.sim.angle();
            const rx = b.x + Math.cos(angle) * 1.5;
            const rz = b.z + Math.sin(angle) * 1.5;
            p.targetPosition = new THREE.Vector3(rx, getTerrainHeight(rx, rz), rz);
        }
    }
    // Attack Waves
    if (blueSoldiers.length >= 4) {
        const playerKing = entities.find(e => e.type === "king" && e.faction === "red");
        if (playerKing) {
            blueSoldiers.forEach(soldier => {
                if (soldier.state !== "fightmove") {
                    soldier.targetEntity = null;
                    soldier.targetPosition = new THREE.Vector3(playerKing.x, playerKing.y, playerKing.z);
                    soldier.fightMoveDestination = soldier.targetPosition.clone();
                    soldier.state = "fightmove";
                    soldier.path = null;
                    soldier.pathCooldown = 0;
                }
            });
            showStatusLog("Blue faction is launching an attack wave!", "warning");
            if (typeof playSfx === "function") playSfx("wave_horn");
        }
    }
}
function dispatchUnitToCourtyardStaging(u) {
    u.isWaveUnit = "building";
    if (!window.__blueCastleSpawnTiles || window.__blueCastleSpawnTiles.length === 0) {
        const blueKeep = (window.__gameStateCache ? window.__gameStateCache.blueKeep : null);
        if (blueKeep) cacheBlueCastleSpawnTiles(blueKeep.x, blueKeep.z);
    }
    if (window.__blueCastleSpawnTiles && window.__blueCastleSpawnTiles.length > 0) {
        const dest = GameRNG.sim.pick(window.__blueCastleSpawnTiles);
        u.targetEntity = null;
        u.targetPosition = new THREE.Vector3(dest.x, getTerrainHeight(dest.x, dest.z), dest.z);
        u.fightMoveDestination = u.targetPosition.clone();
        u.state = "fightmove";
        u.path = null;
        u.pathCooldown = 0;
    } else {
        u.state = "idle";
    }
}

function spawnHardBotUnit() {
    const blueKeep = (window.__gameStateCache ? window.__gameStateCache.blueKeep : null);
    if (!blueKeep) return;
    
    if (gameDifficulty === "easy") {
        const siegeChance = 0.025;
        const isSiege = GameRNG.sim.next() < siegeChance;
        if (isSiege) {
            const types = ["siege_catapult", "siege_ballista", "siege_trebuchet", "siege_shield", "siege_mangonel", "siege_ram"];
            const u = createEntity(GameRNG.sim.pick(types), "blue", blueKeep.x + 8, blueKeep.z);
            dispatchUnitToCourtyardStaging(u);
        } else {
            const u = createEntity("soldier", "blue", blueKeep.x + 8, blueKeep.z);
            let config = { weapon: "Sword", armors: [], hasHorse: false };
            if (GameRNG.sim.next() < 0.25) {
                const mercenaries = ["Grunt", "Slinger", "Spy", "Thug", "Brute", "Assassin", "Doppelsoldner", "RoyalKnight"];
                config.weapon = GameRNG.sim.pick(mercenaries);
            } else {
                const validWeapons = ["Spear", "Pike", "Halberd", "Poleaxe", "Axe", "Sword", "Mace", "Short Bow", "Longbow", "Crossbow"];
                config.weapon = GameRNG.sim.pick(validWeapons);
                const rArmor = GameRNG.sim.next();
                if (rArmor < 0.2) config.armors = [];
                else if (rArmor < 0.4) config.armors = ["cloth"];
                else if (rArmor < 0.6) config.armors = ["cloth", "leather"];
                else if (rArmor < 0.8) config.armors = ["cloth", "leather", "chain"];
                else config.armors = ["cloth", "leather", "chain", "plate"];
                let horseChance = 0.2;
                if (config.weapon === "Short Bow") horseChance += 0.42;
                config.hasHorse = GameRNG.sim.next() < horseChance;
            }
            if (GameRNG.sim.next() < 0.5) config.armors = [];
            applyEquipmentStats(u, config);
            dispatchUnitToCourtyardStaging(u);
        }
    } else {
        const rType = GameRNG.sim.next();
        if (rType < 0.05) {
            const types = ["siege_catapult", "siege_ballista", "siege_trebuchet", "siege_shield", "siege_mangonel", "siege_ram"];
            const u = createEntity(GameRNG.sim.pick(types), "blue", blueKeep.x + 8, blueKeep.z);
            dispatchUnitToCourtyardStaging(u);
        } else if (rType < 0.25) {
            const u = createEntity("soldier", "blue", blueKeep.x + 8, blueKeep.z);
            let config = { weapon: "Sword", armors: [], hasHorse: false };
            const mercenaries = ["Grunt", "Slinger", "Spy", "Thug", "Brute", "Assassin", "Doppelsoldner", "RoyalKnight"];
            config.weapon = GameRNG.sim.pick(mercenaries);
            applyEquipmentStats(u, config);
            dispatchUnitToCourtyardStaging(u);
        } else {
            const u = createEntity("soldier", "blue", blueKeep.x + 8, blueKeep.z);
            let config = { weapon: "Sword", armors: [], hasHorse: false };
            const validWeapons = ["Spear", "Pike", "Halberd", "Poleaxe", "Axe", "Sword", "Mace", "Short Bow", "Longbow", "Crossbow"];
            config.weapon = GameRNG.sim.pick(validWeapons);
            const rArmor = GameRNG.sim.next();
            if (rArmor < 0.30) config.armors = [];
            else if (rArmor < 0.55) config.armors = ["cloth"];
            else if (rArmor < 0.75) config.armors = ["cloth", "leather"];
            else if (rArmor < 0.90) config.armors = ["cloth", "leather", "chain"];
            else config.armors = ["cloth", "leather", "chain", "plate"];
            let horseChance = 0.2;
            if (config.weapon === "Short Bow") horseChance += 0.42;
            config.hasHorse = GameRNG.sim.next() < horseChance;
            applyEquipmentStats(u, config);
            dispatchUnitToCourtyardStaging(u);
        }
    }
}

function getWaveTargets() {
    const redKeep = (window.__gameStateCache ? window.__gameStateCache.redKeep : null) || 
                    (window.__buildings ? window.__buildings.find(e => e.type === "keep" && e.faction === "red" && !e.isPlanned && e.state !== "dead") : entities.find(e => e.type === "keep" && e.faction === "red" && !e.isPlanned && e.state !== "dead"));
    const srcList = window.__activeUnits || entities;
    const redKing = srcList.find(e => e.type === "king" && e.faction === "red");
    let furthestRedUnit = null;
    let maxDist = -1;
    let frontmostRanged = null;
    let minDist = Infinity;
    const redPeasants = [];

    for (let i = 0; i < srcList.length; i++) {
        const e = srcList[i];
        if (e.state === "dead" || e.isSimHidden) continue;
        if (e.faction === "red") {
            if (e.type === "peasant") redPeasants.push(e);
            if (redKeep && (e.type === "military" || e.type === "peasant" || e.type === "soldier")) {
                const d = Math.hypot(e.x - redKeep.x, e.z - redKeep.z);
                if (d > maxDist) { maxDist = d; furthestRedUnit = e; }
            }
        } else if (e.faction === "blue") {
            if (redKeep && (e.weapon === "Short Bow" || e.weapon === "Longbow" || e.weapon === "Crossbow")) {
                const d = Math.hypot(e.x - redKeep.x, e.z - redKeep.z);
                if (d < minDist) { minDist = d; frontmostRanged = e; }
            }
        }
    }
    return { redKeep, redKing, furthestRedUnit, frontmostRanged, redPeasants };
}

function assignWaveUnitTarget(u, targets) {
    if (!targets) targets = getWaveTargets();
    const { redKeep, redKing, furthestRedUnit, frontmostRanged, redPeasants } = targets;
    const blueKeep = (window.__gameStateCache ? window.__gameStateCache.blueKeep : null);
    let target = null;
    if (u.hasHorse && redKeep) {
        if (!u.flankPoint && blueKeep) {
            const isTop = GameRNG.sim.next() < 0.5;
            if (typeof currentMapMode !== "undefined" && currentMapMode === "lane") {
                const edgeZ = isTop ? -(MAP_HALF_H - 8) : (MAP_HALF_H - 8);
                const startFlankX = blueKeep.x - 25;
                u.flankPoint = new THREE.Vector3(startFlankX, getTerrainHeight(startFlankX, edgeZ), edgeZ);
                u.flankPoint2 = new THREE.Vector3(redKeep.x, getTerrainHeight(redKeep.x, edgeZ), edgeZ);
            } else if (typeof currentMapMode !== "undefined" && currentMapMode === "custom") {
                const dx = redKeep.x - blueKeep.x;
                const dz = redKeep.z - blueKeep.z;
                const clampX = (v) => Math.max(-(MAP_HALF_W - 8), Math.min(MAP_HALF_W - 8, v));
                const clampZ = (v) => Math.max(-(MAP_HALF_H - 8), Math.min(MAP_HALF_H - 8, v));
                if (Math.abs(dx) >= Math.abs(dz)) {
                    const edgeZ = isTop ? -(MAP_HALF_H - 8) : (MAP_HALF_H - 8);
                    const stepX = (dx >= 0 ? 1 : -1) * Math.min(25, Math.abs(dx) * 0.25);
                    const p1x = clampX(blueKeep.x + stepX);
                    const p2x = clampX(redKeep.x);
                    u.flankPoint = new THREE.Vector3(p1x, getTerrainHeight(p1x, edgeZ), edgeZ);
                    u.flankPoint2 = new THREE.Vector3(p2x, getTerrainHeight(p2x, edgeZ), edgeZ);
                } else {
                    const edgeX = isTop ? -(MAP_HALF_W - 8) : (MAP_HALF_W - 8);
                    const stepZ = (dz >= 0 ? 1 : -1) * Math.min(25, Math.abs(dz) * 0.25);
                    const p1z = clampZ(blueKeep.z + stepZ);
                    const p2z = clampZ(redKeep.z);
                    u.flankPoint = new THREE.Vector3(edgeX, getTerrainHeight(edgeX, p1z), p1z);
                    u.flankPoint2 = new THREE.Vector3(edgeX, getTerrainHeight(edgeX, p2z), p2z);
                }
            } else if (isTop) {
                u.flankPoint = new THREE.Vector3(blueKeep.x, getTerrainHeight(blueKeep.x, redKeep.z - 30), redKeep.z - 30);
                u.flankPoint2 = null;
            } else {
                u.flankPoint = new THREE.Vector3(redKeep.x - 30, getTerrainHeight(redKeep.x - 30, blueKeep.z), blueKeep.z);
                u.flankPoint2 = null;
            }
        }
        if (u.flankPoint && !u.flankReached) {
            const distToFlank = Math.hypot(u.x - u.flankPoint.x, u.z - u.flankPoint.z);
            if (distToFlank > 15.0) {
                target = u.flankPoint;
            } else if (u.flankPoint2) {
                u.flankPoint = u.flankPoint2;
                u.flankPoint2 = null;
                target = u.flankPoint;
            } else {
                u.flankReached = true;
            }
        }
        if (!target || u.flankReached) {
            target = furthestRedUnit;
        }
    } else if (u.type === "siege_catapult" || u.type === "siege_trebuchet" || u.type === "siege_ballista" || u.type === "siege_mangonel" || u.type === "siege_ram" || u.type === "siege_tower") {
        target = redKeep;
    } else if (u.type === "siege_shield" && redKeep) {
        if (frontmostRanged) {
            const dirX = redKeep.x - frontmostRanged.x;
            const dirZ = redKeep.z - frontmostRanged.z;
            const len = Math.hypot(dirX, dirZ);
            if (len > 0.1) {
                const pushDist = 3.0; // Place shield 3 units in front
                u.targetEntity = null;
                u.targetPosition = new THREE.Vector3(
                    frontmostRanged.x + (dirX / len) * pushDist,
                    frontmostRanged.y,
                    frontmostRanged.z + (dirZ / len) * pushDist
                );
                u.fightMoveDestination = u.targetPosition.clone();
                u.state = "fightmove";
                u.path = null;
                u.pathCooldown = 0;
                return; // Skip standard target assignment
            }
        }
        target = redKeep;
    } else if (u.weapon === "Sword") {
        if (redPeasants.length > 0) {
            target = GameRNG.sim.pick(redPeasants);
        }
    }
    if (!target) {
        if (u.type === "siege_ram" || u.type === "siege_tower") {
            const enemyBldg = entities.find(e => e.faction === "red" && e.state !== "dead" && isStructureEntity(e));
            target = enemyBldg || redKeep;
        } else {
            target = redKeep || redKing;
        }
    }
    if (target) {
        u.targetEntity = null; // Free up targetEntity so handleCombat can auto-acquire from max range
        u.targetPosition = new THREE.Vector3(target.x, target.y, target.z);
        u.fightMoveDestination = u.targetPosition.clone();
        u.state = "fightmove";
        u.path = null;
        u.pathCooldown = 0;
        if (target === redKeep && u.weapon !== "Assassin" && !u.hasHorse) {
            u.useFlowfield = "redKeep";
        } else {
            u.useFlowfield = null;
        }
    }
}

function runHardModeAI(deltaTime) {
    if (isGameOver) return;

    if (pendingHardBotSpawns > 0) {
        hardBotSpawnTimer -= deltaTime;
        if (hardBotSpawnTimer <= 0) {
            spawnHardBotUnit();
            pendingHardBotSpawns--;
            const waveDuration = gameDifficulty === "easy" ? 120.0 : 60.0;
            hardBotSpawnTimer = waveDuration / hardBotWaveCount; 
        }
    }

    // Wave Spawning Trigger
    hardBotWaveTimer -= deltaTime;
    if (hardBotWaveTimer <= 0) {
        hardBotWaveTimer = gameDifficulty === "easy" ? 120.0 : 60.0;
        
        // Enqueue staging units for staggered 1-unit-per-frame release
        waveReleaseQueue = [];
        entities.forEach(u => {
            if (u.faction === "blue" && u.state !== "dead" && u.isWaveUnit === "building") {
                waveReleaseQueue.push(u);
            }
        });
        cachedWaveTargets = getWaveTargets();
        
        pendingHardBotSpawns = hardBotWaveCount;
        hardBotSpawnTimer = 0;
        hardBotAiTimer = 10.0 + GameRNG.sim.next() * 10.0;

        if (gameDifficulty === "medium" || gameDifficulty === "easy") {
            hardBotWaveCount += 1;
        } else {
            hardBotWaveCount += 2;
        }
        showStatusLog("A hostile wave is approaching!", "warning");
        if (typeof playSfx === "function") playSfx("wave_horn");
    }

    // Staggered Wave Release: 1 unit per frame
    if (waveReleaseQueue.length > 0) {
        const u = waveReleaseQueue.shift();
        if (u && u.state !== "dead" && !u.isSimHidden) {
            u.isWaveUnit = true;
            if (!cachedWaveTargets || (gameFrameCount % 60 === 0)) {
                cachedWaveTargets = getWaveTargets();
            }
            assignWaveUnitTarget(u, cachedWaveTargets);
        }
    }

    // Fast cavalry flank waypoint advancement (prevents pausing between edge-hug legs)
    if (gameFrameCount % 15 === 0) {
        const activeList = window.__activeUnits || entities;
        for (let i = 0; i < activeList.length; i++) {
            const u = activeList[i];
            if (u.faction === "blue" && u.state !== "dead" && u.isWaveUnit === true && u.hasHorse && u.flankPoint && !u.flankReached) {
                const distToFlank = Math.hypot(u.x - u.flankPoint.x, u.z - u.flankPoint.z);
                if (distToFlank <= 15.0) {
                    if (!cachedWaveTargets) cachedWaveTargets = getWaveTargets();
                    assignWaveUnitTarget(u, cachedWaveTargets);
                }
            }
        }
    }

    // AI Periodic Retargeting Logic
    hardBotAiTimer -= deltaTime;
    if (hardBotAiTimer <= 0) {
        hardBotAiTimer = 10.0 + GameRNG.sim.next() * 10.0;
        cachedWaveTargets = getWaveTargets();
        entities.forEach(u => {
            if (u.faction === "blue" && u.state !== "dead" && u.isWaveUnit !== "building" && (u.isWaveUnit === true || (u.type && u.type.startsWith("siege_")))) {
                assignWaveUnitTarget(u, cachedWaveTargets);
            }
        });
    }
    // Spear/Pike/Halberd Kiting logic
    entities.forEach(u => {
        if (u.faction === "blue" && u.kiteTimer > 0) {
            u.kiteTimer -= deltaTime;
            if (u.kiteTimer > 0) {
                if (u.state !== "moving" || !u._isKitingFlag) {
                    u.state = "moving";
                    u.targetEntity = null;
                    u.path = null; // Clear path ONCE when kiting starts
                    u._isKitingFlag = true;
                    const blueKeep = window.__gameStateCache ? window.__gameStateCache.blueKeep : (window.__gameStateCache ? window.__gameStateCache.blueKeep : null);
                    if (blueKeep) {
                        u.targetPosition = new THREE.Vector3(blueKeep.x, getTerrainHeight(blueKeep.x, blueKeep.z), blueKeep.z);
                    }
                }
            } else {
                u.state = "fightmove";
                u.path = null;
                u._isKitingFlag = false;
                if (u.fightMoveDestination) {
                    u.targetPosition = u.fightMoveDestination.clone();
                }
            }
        }
    });
}
