// --- MULTI-FACTION BOT AI ---
let botStates = {};
let aiActionTimer = 5.0; // Legacy alias

function createBotState(difficulty) {
    const diff = difficulty || "easy";
    let initCount = 1;
    if (diff === "medium") initCount = 3;
    else if (diff === "hard") initCount = 7;
    else if (diff === "test") initCount = 0;
    return {
        difficulty: diff,
        actionTimer: 5.0,
        waveTimer: 60.0,
        waveCount: initCount,
        pendingSpawns: 0,
        spawnTimer: 0,
        aiTimer: 10.0,
        releaseQueue: [],
        cachedTargets: null
    };
}

function getBotState(fac) {
    if (!botStates[fac]) {
        const diff = (typeof getBotDifficulty === "function" && getBotDifficulty(fac)) || gameDifficulty || "easy";
        botStates[fac] = createBotState(diff);
    }
    return botStates[fac];
}

function resetBotStates() {
    botStates = {};
    const active = (typeof getActiveFactions === "function") ? getActiveFactions() : ["red", "blue"];
    for (let i = 0; i < active.length; i++) {
        const fac = active[i];
        if (typeof isBotFaction === "function" && isBotFaction(fac)) {
            botStates[fac] = createBotState(getBotDifficulty(fac));
        }
    }
    waveReleaseQueue = [];
    cachedWaveTargets = null;
    aiActionTimer = 5.0;
}
window.resetBotStates = resetBotStates;

function runTestAIForFaction(botFac, deltaTime) {
    const st = getBotState(botFac);
    st.actionTimer -= deltaTime;
    if (st.actionTimer > 0) return;
    st.actionTimer = 10.0 + GameRNG.sim.next() * 10.0;
    const ownKeep = getFactionKeep(botFac);
    const ownKing = entities.find(e => e.type === "king" && e.faction === botFac && e.state !== "dead");
    if (!ownKeep || !ownKing) return;
    const ownPeasants = entities.filter(e => e.type === "peasant" && e.faction === botFac && e.state !== "dead");
    const ownSoldiers = entities.filter(e => e.type === "soldier" && e.faction === botFac && e.state !== "dead");
    const gsc = window.__gameStateCache;
    const ownHouses = (gsc && gsc.houses && gsc.houses[botFac]) ? gsc.houses[botFac] : entities.filter(e => e.type === "house" && e.faction === botFac && e.state !== "dead");
    const ownBarracks = (gsc && gsc.barracks && gsc.barracks[botFac]) ? gsc.barracks[botFac] : entities.filter(e => e.type === "barracks" && e.faction === botFac && e.state !== "dead");
    // Base Construction
    if (ownHouses.length < 2) {
        const angle = GameRNG.sim.angle();
        const dist = 6 + GameRNG.sim.next() * 8;
        createEntity("house", botFac, ownKeep.x + Math.cos(angle) * dist, ownKeep.z + Math.sin(angle) * dist);
    } else if (ownBarracks.length === 0) {
        const angle = GameRNG.sim.angle();
        const dist = 7 + GameRNG.sim.next() * 6;
        createEntity("barracks", botFac, ownKeep.x + Math.cos(angle) * dist, ownKeep.z + Math.sin(angle) * dist);
    }
    // AI unit training (skips inventory check)
    if (ownBarracks.length > 0 && ownPeasants.length > 3) {
        const b = GameRNG.sim.pick(ownBarracks);
        const p = ownPeasants.find(e => e.state === "wander");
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
    // Attack Waves (nearest living enemy King)
    if (ownSoldiers.length >= 4) {
        let enemyKing = null;
        let minDist = Infinity;
        for (let i = 0; i < entities.length; i++) {
            const e = entities[i];
            if (e.type === "king" && e.state !== "dead" && areEnemies(botFac, e.faction)) {
                const d = Math.hypot(e.x - ownKeep.x, e.z - ownKeep.z);
                if (d < minDist) { minDist = d; enemyKing = e; }
            }
        }
        if (enemyKing) {
            ownSoldiers.forEach(soldier => {
                if (soldier.state !== "fightmove") {
                    soldier.targetEntity = null;
                    soldier.targetPosition = new THREE.Vector3(enemyKing.x, enemyKing.y, enemyKing.z);
                    soldier.fightMoveDestination = soldier.targetPosition.clone();
                    soldier.state = "fightmove";
                    soldier.path = null;
                    soldier.pathCooldown = 0;
                }
            });
            const label = getFactionName(botFac) + (areAllies(botFac, localFaction) ? " (Ally)" : "");
            showStatusLog(`${label} is launching an attack wave!`, "warning");
            if (areEnemies(botFac, localFaction) && typeof playSfx === "function") playSfx("wave_horn");
        }
    }
}

function dispatchUnitToCourtyardStaging(u, botFac) {
    const fac = botFac || (u ? u.faction : "blue");
    u.isWaveUnit = "building";
    if (!window.__botCastleSpawnTiles) window.__botCastleSpawnTiles = {};
    let tiles = window.__botCastleSpawnTiles[fac];
    if (!tiles || tiles.length === 0) {
        const ownKeep = getFactionKeep(fac);
        if (ownKeep && typeof cacheBotCastleSpawnTiles === "function") {
            cacheBotCastleSpawnTiles(fac, ownKeep.x, ownKeep.z);
            tiles = window.__botCastleSpawnTiles[fac];
        } else if (ownKeep && typeof cacheBlueCastleSpawnTiles === "function" && fac === "blue") {
            cacheBlueCastleSpawnTiles(ownKeep.x, ownKeep.z);
            tiles = window.__blueCastleSpawnTiles;
        }
    }
    if (tiles && tiles.length > 0) {
        const dest = GameRNG.sim.pick(tiles);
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

function spawnHardBotUnit(botFac, diffOverride) {
    const fac = botFac || "blue";
    const diff = diffOverride || getBotDifficulty(fac) || gameDifficulty || "easy";
    const ownKeep = getFactionKeep(fac);
    if (!ownKeep) return;
    const inwardX = ownKeep.x <= 0 ? 1 : -1;
    const spawnX = Math.max(-(MAP_HALF_W - 4), Math.min(MAP_HALF_W - 4, ownKeep.x + inwardX * 8));
    const spawnZ = ownKeep.z;

    if (diff === "easy") {
        const siegeChance = 0.025;
        const isSiege = GameRNG.sim.next() < siegeChance;
        if (isSiege) {
            const types = ["siege_catapult", "siege_ballista", "siege_trebuchet", "siege_shield", "siege_mangonel", "siege_ram"];
            const u = createEntity(GameRNG.sim.pick(types), fac, spawnX, spawnZ);
            dispatchUnitToCourtyardStaging(u, fac);
        } else {
            const u = createEntity("soldier", fac, spawnX, spawnZ);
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
            dispatchUnitToCourtyardStaging(u, fac);
        }
    } else {
        const rType = GameRNG.sim.next();
        if (rType < 0.05) {
            const types = ["siege_catapult", "siege_ballista", "siege_trebuchet", "siege_shield", "siege_mangonel", "siege_ram"];
            const u = createEntity(GameRNG.sim.pick(types), fac, spawnX, spawnZ);
            dispatchUnitToCourtyardStaging(u, fac);
        } else if (rType < 0.25) {
            const u = createEntity("soldier", fac, spawnX, spawnZ);
            let config = { weapon: "Sword", armors: [], hasHorse: false };
            const mercenaries = ["Grunt", "Slinger", "Spy", "Thug", "Brute", "Assassin", "Doppelsoldner", "RoyalKnight"];
            config.weapon = GameRNG.sim.pick(mercenaries);
            applyEquipmentStats(u, config);
            dispatchUnitToCourtyardStaging(u, fac);
        } else {
            const u = createEntity("soldier", fac, spawnX, spawnZ);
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
            dispatchUnitToCourtyardStaging(u, fac);
        }
    }
}

function getWaveTargets(botFac) {
    const fac = botFac || "blue";
    const ownKeep = getFactionKeep(fac);
    const refX = ownKeep ? ownKeep.x : 0;
    const refZ = ownKeep ? ownKeep.z : 0;

    // Pick nearest living enemy Keep
    let targetKeep = null;
    let bestKeepDist = Infinity;
    const alive = (typeof getAliveFactions === "function") ? getAliveFactions() : ["red", "blue"];
    for (let i = 0; i < alive.length; i++) {
        const ef = alive[i];
        if (!areEnemies(fac, ef)) continue;
        const ek = getFactionKeep(ef);
        if (!ek || ek.state === "dead" || ek.isPlanned) continue;
        const d = Math.hypot(ek.x - refX, ek.z - refZ);
        if (d < bestKeepDist) { bestKeepDist = d; targetKeep = ek; }
    }

    const srcList = window.__activeUnits || entities;
    let targetKing = null;
    let bestKingDist = Infinity;
    let furthestEnemyUnit = null;
    let maxDist = -1;
    let frontmostRanged = null;
    let minDist = Infinity;
    const enemyPeasants = [];

    for (let i = 0; i < srcList.length; i++) {
        const e = srcList[i];
        if (e.state === "dead" || e.isSimHidden) continue;
        if (areEnemies(fac, e.faction)) {
            if (e.type === "king") {
                const dk = Math.hypot(e.x - refX, e.z - refZ);
                if (dk < bestKingDist) { bestKingDist = dk; targetKing = e; }
            }
            if (e.type === "peasant") enemyPeasants.push(e);
            if (targetKeep && (e.type === "military" || e.type === "peasant" || e.type === "soldier")) {
                const d = Math.hypot(e.x - targetKeep.x, e.z - targetKeep.z);
                if (d > maxDist) { maxDist = d; furthestEnemyUnit = e; }
            }
        } else if (e.faction === fac) {
            if (targetKeep && (e.weapon === "Short Bow" || e.weapon === "Longbow" || e.weapon === "Crossbow")) {
                const d = Math.hypot(e.x - targetKeep.x, e.z - targetKeep.z);
                if (d < minDist) { minDist = d; frontmostRanged = e; }
            }
        }
    }
    return {
        targetKeep,
        targetKing,
        furthestEnemyUnit,
        frontmostRanged,
        enemyPeasants,
        // Legacy aliases
        redKeep: targetKeep,
        redKing: targetKing,
        furthestRedUnit: furthestEnemyUnit,
        redPeasants: enemyPeasants
    };
}

function assignWaveUnitTarget(u, botFacOrTargets, maybeTargets) {
    let botFac = u ? u.faction : "blue";
    let targets = null;
    if (typeof botFacOrTargets === "string") {
        botFac = botFacOrTargets;
        targets = maybeTargets;
    } else {
        targets = botFacOrTargets;
    }
    if (!targets) targets = getWaveTargets(botFac);
    const { targetKeep, targetKing, furthestEnemyUnit, frontmostRanged, enemyPeasants } = targets;
    const ownKeep = getFactionKeep(botFac);
    let target = null;
    if (u.hasHorse && targetKeep) {
        if (!u.flankPoint && ownKeep) {
            const isTop = GameRNG.sim.next() < 0.5;
            if (typeof currentMapMode !== "undefined" && (currentMapMode === "lane" || currentMapMode === "custom")) {
                const dx = targetKeep.x - ownKeep.x;
                const dz = targetKeep.z - ownKeep.z;
                const clampX = (v) => Math.max(-(MAP_HALF_W - 8), Math.min(MAP_HALF_W - 8, v));
                const clampZ = (v) => Math.max(-(MAP_HALF_H - 8), Math.min(MAP_HALF_H - 8, v));
                if (Math.abs(dx) >= Math.abs(dz)) {
                    const edgeZ = isTop ? -(MAP_HALF_H - 8) : (MAP_HALF_H - 8);
                    const stepX = (dx >= 0 ? 1 : -1) * Math.min(25, Math.abs(dx) * 0.25);
                    const p1x = clampX(ownKeep.x + stepX);
                    const p2x = clampX(targetKeep.x);
                    u.flankPoint = new THREE.Vector3(p1x, getTerrainHeight(p1x, edgeZ), edgeZ);
                    u.flankPoint2 = new THREE.Vector3(p2x, getTerrainHeight(p2x, edgeZ), edgeZ);
                } else {
                    const edgeX = isTop ? -(MAP_HALF_W - 8) : (MAP_HALF_W - 8);
                    const stepZ = (dz >= 0 ? 1 : -1) * Math.min(25, Math.abs(dz) * 0.25);
                    const p1z = clampZ(ownKeep.z + stepZ);
                    const p2z = clampZ(targetKeep.z);
                    u.flankPoint = new THREE.Vector3(edgeX, getTerrainHeight(edgeX, p1z), p1z);
                    u.flankPoint2 = new THREE.Vector3(edgeX, getTerrainHeight(edgeX, p2z), p2z);
                }
            } else {
                const clampX = (v) => Math.max(-(MAP_HALF_W - 8), Math.min(MAP_HALF_W - 8, v));
                const clampZ = (v) => Math.max(-(MAP_HALF_H - 8), Math.min(MAP_HALF_H - 8, v));
                const offZ = (targetKeep.z <= ownKeep.z ? -30 : 30);
                const offX = (targetKeep.x <= ownKeep.x ? -30 : 30);
                if (isTop) {
                    const fx = clampX(ownKeep.x);
                    const fz = clampZ(targetKeep.z + offZ);
                    u.flankPoint = new THREE.Vector3(fx, getTerrainHeight(fx, fz), fz);
                } else {
                    const fx = clampX(targetKeep.x + offX);
                    const fz = clampZ(ownKeep.z);
                    u.flankPoint = new THREE.Vector3(fx, getTerrainHeight(fx, fz), fz);
                }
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
            target = furthestEnemyUnit;
        }
    } else if (u.type === "siege_catapult" || u.type === "siege_trebuchet" || u.type === "siege_ballista" || u.type === "siege_mangonel" || u.type === "siege_ram" || u.type === "siege_tower") {
        target = targetKeep;
    } else if (u.type === "siege_shield" && targetKeep) {
        if (frontmostRanged) {
            const dirX = targetKeep.x - frontmostRanged.x;
            const dirZ = targetKeep.z - frontmostRanged.z;
            const len = Math.hypot(dirX, dirZ);
            if (len > 0.1) {
                const pushDist = 3.0;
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
                return;
            }
        }
        target = targetKeep;
    } else if (u.weapon === "Sword") {
        if (enemyPeasants.length > 0) {
            target = GameRNG.sim.pick(enemyPeasants);
        }
    }
    if (!target) {
        if (u.type === "siege_ram" || u.type === "siege_tower") {
            const enemyBldg = entities.find(e => areEnemies(botFac, e.faction) && e.state !== "dead" && isStructureEntity(e));
            target = enemyBldg || targetKeep;
        } else {
            target = targetKeep || targetKing;
        }
    }
    if (target) {
        u.targetEntity = null;
        u.targetPosition = new THREE.Vector3(target.x, target.y, target.z);
        u.fightMoveDestination = u.targetPosition.clone();
        u.state = "fightmove";
        u.path = null;
        u.pathCooldown = 0;
        if (target === targetKeep && u.weapon !== "Assassin" && !u.hasHorse && targetKeep && targetKeep.faction) {
            u.useFlowfield = targetKeep.faction;
        } else {
            u.useFlowfield = null;
        }
    }
}

function runWaveBotAIForFaction(botFac, deltaTime) {
    const st = getBotState(botFac);
    const diff = st.difficulty;

    if (st.pendingSpawns > 0) {
        st.spawnTimer -= deltaTime;
        if (st.spawnTimer <= 0) {
            spawnHardBotUnit(botFac, diff);
            st.pendingSpawns--;
            const waveDuration = diff === "easy" ? 120.0 : 60.0;
            st.spawnTimer = waveDuration / Math.max(1, st.waveCount);
        }
    }

    // Wave Spawning Trigger
    st.waveTimer -= deltaTime;
    if (st.waveTimer <= 0) {
        st.waveTimer = diff === "easy" ? 120.0 : 60.0;

        st.releaseQueue = [];
        for (let i = 0; i < entities.length; i++) {
            const u = entities[i];
            if (u.faction === botFac && u.state !== "dead" && u.isWaveUnit === "building") {
                st.releaseQueue.push(u);
            }
        }
        st.cachedTargets = getWaveTargets(botFac);

        st.pendingSpawns = st.waveCount;
        st.spawnTimer = 0;
        st.aiTimer = 10.0 + GameRNG.sim.next() * 10.0;

        if (diff === "medium" || diff === "easy") {
            st.waveCount += 1;
        } else {
            st.waveCount += 2;
        }
        const fName = getFactionName(botFac);
        if (areAllies(botFac, localFaction)) {
            showStatusLog(`${fName} (Ally) is launching a wave!`, "warning");
        } else {
            showStatusLog(`${fName} is launching a hostile wave!`, "warning");
            if (typeof playSfx === "function") playSfx("wave_horn");
        }
    }

    // Staggered Wave Release: 1 unit per frame
    if (st.releaseQueue.length > 0) {
        const u = st.releaseQueue.shift();
        if (u && u.state !== "dead" && !u.isSimHidden) {
            u.isWaveUnit = true;
            if (!st.cachedTargets || (gameFrameCount % 60 === 0)) {
                st.cachedTargets = getWaveTargets(botFac);
            }
            assignWaveUnitTarget(u, botFac, st.cachedTargets);
        }
    }

    // Fast cavalry flank waypoint advancement
    if (gameFrameCount % 15 === 0) {
        const activeList = window.__activeUnits || entities;
        for (let i = 0; i < activeList.length; i++) {
            const u = activeList[i];
            if (u.faction === botFac && u.state !== "dead" && u.isWaveUnit === true && u.hasHorse && u.flankPoint && !u.flankReached) {
                const distToFlank = Math.hypot(u.x - u.flankPoint.x, u.z - u.flankPoint.z);
                if (distToFlank <= 15.0) {
                    if (!st.cachedTargets) st.cachedTargets = getWaveTargets(botFac);
                    assignWaveUnitTarget(u, botFac, st.cachedTargets);
                }
            }
        }
    }

    // AI Periodic Retargeting Logic
    st.aiTimer -= deltaTime;
    if (st.aiTimer <= 0) {
        st.aiTimer = 10.0 + GameRNG.sim.next() * 10.0;
        st.cachedTargets = getWaveTargets(botFac);
        for (let i = 0; i < entities.length; i++) {
            const u = entities[i];
            if (u.faction === botFac && u.state !== "dead" && u.isWaveUnit !== "building" && (u.isWaveUnit === true || (u.type && u.type.startsWith("siege_")))) {
                assignWaveUnitTarget(u, botFac, st.cachedTargets);
            }
        }
    }

    // Spear/Pike/Halberd & Ranged Kiting logic
    const activeUnitsList = window.__activeUnits || entities;
    for (let i = 0; i < activeUnitsList.length; i++) {
        const u = activeUnitsList[i];
        if (u.faction === botFac && u.kiteTimer > 0) {
            u.kiteTimer -= deltaTime;
            if (u.kiteTimer > 0) {
                if (u.state !== "moving" || !u._isKitingFlag) {
                    u.state = "moving";
                    u.targetEntity = null;
                    u.path = null;
                    u._isKitingFlag = true;
                    const ownKeep = getFactionKeep(botFac);
                    if (ownKeep) {
                        u.targetPosition = new THREE.Vector3(ownKeep.x, getTerrainHeight(ownKeep.x, ownKeep.z), ownKeep.z);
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
    }
}

function runAllBotAIs(deltaTime) {
    if (isGameOver) return;
    const alive = (typeof getAliveFactions === "function") ? getAliveFactions() : ["red", "blue"];
    for (let i = 0; i < alive.length; i++) {
        const fac = alive[i];
        if (typeof isBotFaction === "function" ? !isBotFaction(fac) : (fac !== "blue" || gameDifficulty === "pvp")) continue;
        const diff = (typeof getBotDifficulty === "function" && getBotDifficulty(fac)) || gameDifficulty;
        if (diff === "test") {
            runTestAIForFaction(fac, deltaTime);
        } else {
            runWaveBotAIForFaction(fac, deltaTime);
        }
    }
}
window.runAllBotAIs = runAllBotAIs;

function runAI(deltaTime) {
    if (isGameOver) return;
    runAllBotAIs(deltaTime);
}

function runHardModeAI(deltaTime) {
    if (isGameOver) return;
    runAllBotAIs(deltaTime);
}
