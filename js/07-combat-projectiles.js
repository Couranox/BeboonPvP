// --- COMBAT & DAMAGE ENGINE ---
const _PEASANT_COMBAT_STATES = new Set(["idle", "wander", "fightmove", "attacking", "going_home", "moving", "help"]);
const _RESOURCE_NODE_TYPES = new Set(["tree", "gold", "iron", "stone"]);
const _STONE_STRUCTURE_TYPES = new Set(["keep", "wall_column", "gatehouse", "wall_ramp"]);
const _UNIT_ACTOR_TYPES = new Set(["soldier", "peasant", "king"]);
const _projLookTargetScratch = new THREE.Vector3();

function handleCombat(deltaTime, combatants) {
    combatants.forEach(unit => {
        if (!unit || unit.state === "dead" || !unit.mesh || unit.state === "siege_pilot") return;
        if (unit.cooldownTimer > 0) {
            unit.cooldownTimer -= deltaTime;
        }
        if (unit.ignoreWallsTimer > 0) {
            unit.ignoreWallsTimer -= deltaTime;
        }
        if (unit.type === "siege_shield") return;
        if (unit.type === "siege_tower") {
            if (unit.state === "attacking" && unit.targetEntity) {
                const target = unit.targetEntity;
                if (target.state === "dead") {
                    unit.targetEntity = null;
                    if (!processNextCommand(unit)) {
                        unit.state = "idle";
                        unit.targetPosition = null;
                        unit.path = null;
                        unit.pathCooldown = 0;
                        unit.isExplicitAttack = false;
                        unit.inCombatRange = false;
                    }
                    return;
                }
                const targetRadius = target.radius || ((target.dimX !== undefined ? target.dimX : 1.0) / 2);
                const touchDist = (unit.radius || 0.9) + targetRadius + 0.3;
                const horizDist = Math.hypot(target.x - unit.x, target.z - unit.z);
                if (horizDist <= touchDist) {
                    unit.inCombatRange = true;
                    unit.targetPosition = null;
                    unit.path = null;
                    unit.rotationY = Math.atan2(target.x - unit.x, target.z - unit.z);
                    if (unit.mesh) {
                        unit.mesh.rotation.y = unit.rotationY;
                    }
                } else {
                    unit.inCombatRange = false;
                    unit.targetPosition = new THREE.Vector3(target.x, getTerrainHeight(target.x, target.z), target.z);
                }
            }
            return;
        }
        // Restore worker combat filter: only idle, wandering, or manually commanded peasants will fight
        if (unit.type === "peasant" && !_PEASANT_COMBAT_STATES.has(unit.state)) {
            return;
        }
        const isFightMoving = (unit.state === "fightmove") || (unit.state === "attacking" && unit.savedFightMoveDest) || (unit.isAggro && (unit.state === "idle" || unit.state === "wander" || unit.state === "help"));
        const isManuallyMoving = (unit.state === "moving" || unit.state === "training");
        const isMountedShortBow = (unit.weapon === "Short Bow" && unit.hasHorse);
        const wStats = unit.weapon ? (WEAPONS[unit.weapon] || { range: 1.0, dmg: 10, cd: 1.0, type: "melee" }) : { range: (unit.type === "king" ? 1.3 : 0.9), dmg: (unit.type === "king" ? 25 : 5), cd: 1.0, type: "melee" };
        let target = unit.targetEntity;
        if (target && (target.state === "dead" || (unit.weapon === "Ram" && !isStructureEntity(target)))) {
            target = null;
            unit.targetEntity = null;
            // If finished fightmove fight, resume movement
            if (unit.savedFightMoveDest) {
                unit.state = "fightmove";
                unit.targetPosition = unit.savedFightMoveDest.clone();
                unit.savedFightMoveDest = null;
                unit.path = null;
                unit.pathCooldown = 0;
            } else if (unit.state === "attacking") {
                if (!processNextCommand(unit)) {
                    unit.state = (unit.type === "peasant") ? "wander" : (unit.savedHelpTarget ? "help" : "idle");
                    if (unit.state === "help") unit.helpTarget = unit.savedHelpTarget;
                    unit.isExplicitAttack = false;
                    unit.targetPosition = null;
                    unit.path = null;
                    unit.pathCooldown = 0;
                }
            }
        }
        if (unit.state === "attack_ground" && unit.targetPosition) {
            target = {
                x: unit.targetPosition.x,
                y: unit.targetPosition.y,
                z: unit.targetPosition.z,
                radius: 0.1,
                height: 0.2,
                state: "alive",
                isGroundTarget: true
            };
        }
        // Auto-acquisition logic
        if (!target) {
            if (isManuallyMoving) {
                if (!isMountedShortBow) {
                    return; // Direct move commands ignore out-of-range combat targeters
                }
            }
            if (unit.type === "peasant" && unit.state === "wander" && (unit.id % 10 !== gameFrameCount % 10)) {
                return; // Throttle idle peasant combat scans to 6Hz (10 frames)
            }
            if (unit.isWaveUnit === "building" && (unit.id % 20 !== gameFrameCount % 20)) {
                return; // Throttle staging units waiting in courtyard to 3Hz (20 frames)
            }
            if ((unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel" || unit.weapon === "Ram") && !isFightMoving) {
                return; // Catapult / Ram does not auto-target unless fightmoving
            }
            // Pre-calculate baseline seek limit
            const isRanged = (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");
            const estimatedHeightAdv = isRanged ? Math.max(0, unit.y - getTerrainHeight(unit.x, unit.z)) : 0;
            const baselineSeekLimit = Math.max(15.0, wStats.range + unit.radius + 1.0) + estimatedHeightAdv;
            const gridRange = Math.ceil(baselineSeekLimit / SPATIAL_CELL_SIZE);
            const cellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((unit.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
            const cellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((unit.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
            let bestDistSq = Infinity;
            const enemyFactionMask = (unit.faction === "red") ? 6 : ((unit.faction === "blue") ? 5 : 7);
            const scanRanged = (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");
            const unitIsCatapultLike = (unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel");
            const unitIsRam = (unit.weapon === "Ram");
            const unitIsBow = (wStats.type === "bow" || wStats.type === "crossbow");
            const isExplicitFightMoving = (unit.state === "fightmove" || (unit.state === "attacking" && unit.savedFightMoveDest));
            const baseSeekLim = Math.max(15.0, wStats.range + unit.radius + 1.0);
            // Helper to check a grid
            const checkGrid = (gridArr, cellMaskArr) => {
                for (let oz = -gridRange; oz <= gridRange; oz++) {
                    const cz = cellZ + oz;
                    if (cz < 0 || cz >= SPATIAL_HEIGHT) continue;
                    const rowOff = cz * SPATIAL_WIDTH;
                    for (let ox = -gridRange; ox <= gridRange; ox++) {
                        const cx = cellX + ox;
                        if (cx < 0 || cx >= SPATIAL_WIDTH) continue;
                        const cIdx = rowOff + cx;
                        if ((cellMaskArr[cIdx] & enemyFactionMask) === 0) continue;
                        const cellEnts = gridArr[cIdx];
                        for (let k = 0; k < cellEnts.length; k++) {
                            const enemy = cellEnts[k];
                            if (enemy.faction !== unit.faction && enemy.faction !== "neutral" && !_RESOURCE_NODE_TYPES.has(enemy.type) && enemy.state !== "dead" && !(enemy.weapon === "Spy" && enemy.isDisguised)) {
                                if (unitIsCatapultLike) {
                                    if (_UNIT_ACTOR_TYPES.has(enemy.type) && !isExplicitFightMoving) continue;
                                }
                                if (unitIsRam && !isStructureEntity(enemy)) continue;
                                const isEnemyStone = (enemy.material === "stone" || _STONE_STRUCTURE_TYPES.has(enemy.type));
                                if (unitIsBow && isEnemyStone) continue;
                                if (unit.ignoreWallsTimer > 0 && isEnemyStone) continue;
                                const dx = enemy.x - unit.x;
                                const dy = enemy.y - unit.y;
                                const dz = enemy.z - unit.z;
                                const distSq = dx*dx + dy*dy + dz*dz;
                                if (enemy.weapon === "Assassin" && distSq > 225.0) continue;
                                if (!scanRanged && Math.abs(dy) > 2.5 && unit.weapon !== "Assassin") {
                                    const ux = Math.max(0, Math.min(MAP_MAX_X, Math.round(unit.x) + MAP_HALF_W));
                                    const uz = Math.max(0, Math.min(MAP_MAX_Z, Math.round(unit.z) + MAP_HALF_H));
                                    const ex = Math.max(0, Math.min(MAP_MAX_X, Math.round(enemy.x) + MAP_HALF_W));
                                    const ez = Math.max(0, Math.min(MAP_MAX_Z, Math.round(enemy.z) + MAP_HALF_H));
                                    const uIdx = uz * MAP_WIDTH + ux;
                                    const eIdx = ez * MAP_WIDTH + ex;
                                    if (typeof regionGrid !== "undefined" && regionGrid[uIdx] !== regionGrid[eIdx]) continue;
                                }
                                const exactHeightAdv = scanRanged ? Math.max(0, unit.y - enemy.y) : 0;
                                const exactSeekLimit = baseSeekLim + exactHeightAdv;
                                if (distSq < bestDistSq && distSq <= exactSeekLimit * exactSeekLimit) {
                                    bestDistSq = distSq;
                                    target = enemy;
                                }
                            }
                        }
                    }
                }
            };
            checkGrid(unitGrid, unitCellFactionMask);
            if (buildingGridDirty) rebuildBuildingGrid();
            checkGrid(buildingGrid, buildingCellFactionMask);
        }
        if (target) {
            const isRanged = (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");
            const exactTargetHeightAdv = isRanged ? Math.max(0, unit.y - target.y) : 0;
            const chaseLimit = Math.max(20.0, wStats.range + 5.0) + exactTargetHeightAdv;
            const distToTarget = Math.hypot(target.x - unit.x, target.y - unit.y, target.z - unit.z);
            if (distToTarget > chaseLimit) {
                // If it was explicitly ordered to attack, let's just let it chase across the map.
                if (unit.savedFightMoveDest) {
                    target = null;
                    unit.targetEntity = null;
                    unit.state = "fightmove";
                    unit.targetPosition = unit.savedFightMoveDest.clone();
                    unit.savedFightMoveDest = null;
                    unit.path = null;
                    unit.pathCooldown = 0;
                } else if (unit.state === "moving" || unit.state === "wander" || unit.state === "idle" || unit.state === "help") {
                    target = null;
                    unit.targetEntity = null;
                } else if (unit.state === "attacking" && !unit.isExplicitAttack) {
                    target = null;
                    unit.targetEntity = null;
                    unit.state = (unit.type === "peasant") ? "wander" : (unit.savedHelpTarget ? "help" : "idle");
                    if (unit.state === "help") unit.helpTarget = unit.savedHelpTarget;
                }
            } else if (!isRanged && unit.state === "idle" && distToTarget > wStats.range + unit.radius + target.radius + 2.0 && (unit.id % 15 === gameFrameCount % 15)) {
                // Melee units watching distant enemies periodically drop target to allow re-evaluating closer threats
                target = null;
                unit.targetEntity = null;
            } else if (!isRanged && unit.state === "attacking" && !unit.isExplicitAttack && Math.abs(target.y - unit.y) > 2.5) {
                const horizDist = Math.hypot(target.x - unit.x, target.z - unit.z);
                if (horizDist < 3.0 && (!unit.path || unit.path.length === 0)) {
                    target = null;
                    unit.targetEntity = null;
                    unit.state = (unit.type === "peasant") ? "wander" : (unit.savedHelpTarget ? "help" : "idle");
                    if (unit.state === "help") unit.helpTarget = unit.savedHelpTarget;
                }
            }
        }
        if (target && unit.state !== "attacking") {
            if (isFightMoving) {
                // Engage and chase (even horse archers stop to attack during fightmove)
                unit.savedFightMoveDest = unit.targetPosition ? unit.targetPosition.clone() : (unit.fightMoveDestination ? unit.fightMoveDestination.clone() : new THREE.Vector3(unit.x, unit.y, unit.z));
                if (unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel") {
                    unit.targetEntity = null;
                    unit.state = "attack_ground";
                    unit.targetPosition = getPredictedTargetPosition(target);
                } else {
                    unit.targetEntity = target;
                    unit.state = "attacking";
                    unit.isExplicitAttack = false;
                }
                unit.path = null;
                unit.pathCooldown = 0;
            } else {
                // Not fightmoving, but found a target
                if (unit.type !== "peasant") {
                    unit.targetEntity = target;
                    // Intentionally do NOT change state to "attacking" so idle/moving units won't chase
                    if (!isMountedShortBow) {
                        unit.path = null;
                        unit.pathCooldown = 0;
                    }
                }
            }
        }
        if (!target) return;
        // Distance Check
        const isRanged = (wStats.type === "bow" || wStats.type === "crossbow" || wStats.type === "catapult");
        const heightAdv = isRanged ? Math.max(0, unit.y - target.y) : 0;
        const attackRange = wStats.range + heightAdv + unit.radius + (target.radius || 1.0);
        const dist = Math.hypot(target.x - unit.x, target.y - unit.y, target.z - unit.z);
        let inRange = (dist <= attackRange);
        if (inRange && !isRanged) {
            if (!hasMeleeLineOfSight(unit, target)) {
                inRange = false;
            }
        }
        if (inRange) {
            if (unit.weapon === "Catapult" || unit.weapon === "Trebuchet" || unit.weapon === "Mangonel" || unit.weapon === "Ram") {
                unit.rotationY = Math.atan2(target.x - unit.x, target.z - unit.z);
                if (unit.mesh) unit.mesh.rotation.y = unit.rotationY;
            }
            if (unit.weapon === "Ram") {
                if (unit._lastRamTarget !== target) {
                    unit.timeStationary = 0;
                    unit._lastRamTarget = target;
                }
            }
            // Check bows/crossbow reload readiness
            let stanceReady = true;
            if (wStats.type === "bow" || wStats.type === "catapult" || wStats.type === "ram") {
                if (unit.timeStationary < wStats.prepTime - 0.001) {
                    stanceReady = false;
                }
            } else if (wStats.type === "crossbow") {
                if (unit.reloadTimer < wStats.reloadTime) {
                    stanceReady = false;
                }
            }
            if (unit.cooldownTimer <= 0 && stanceReady) {
                unit.cooldownTimer = wStats.cd;
                if (unit.faction === "blue" && gameDifficulty !== "test" && gameDifficulty !== "pvp") {
                    if (unit.weapon === "Spear" || unit.weapon === "Pike" || unit.weapon === "Halberd") {
                        unit.kiteTimer = 1.0 + GameRNG.sim.next();
                    } else if (unit.weapon === "Longbow" && dist <= 25.0) {
                        unit.kiteTimer = 2.0;
                    } else if (unit.weapon === "Short Bow" && dist <= 10.0) {
                        unit.kiteTimer = unit.hasHorse ? 2.0 : 1.0;
                    } else if (unit.weapon === "Slinger" && dist <= 10.0) {
                        unit.kiteTimer = 1.0;
                    }
                }
                if (isRanged) {
                    if (unit.weapon === "Mangonel") {
                        for (let i = 0; i < 10; i++) {
                            spawnProjectile(unit, target, wStats.dmg);
                        }
                    } else {
                        spawnProjectile(unit, target, wStats.dmg);
                    }
                    if (wStats.type === "crossbow") {
                        unit.reloadTimer = 0;
                    }
                    if (wStats.type === "bow" || wStats.type === "catapult") {
                        unit.timeStationary = 0;
                    }
                } else {
                    if (unit.weapon === "Ram" && !isStructureEntity(target)) {
                        unit.targetEntity = null;
                        return;
                    }
                    dealDamage(unit, target, wStats.dmg);
                    spawnSlashEffect(target.x, target.y + target.height * 0.5, target.z);
                    if (typeof playSfxAt === "function") {
                        if (unit.weapon === "Ram") {
                            playSfxAt("ram_hit", target.x, target.z);
                        } else if (unit.weapon === "Mace" || unit.weapon === "Axe" || unit.weapon === "Halberd" || unit.weapon === "Poleaxe" || unit.weapon === "Doppelsoldner" || unit.weapon === "Brute" || unit.weapon === "Pike") {
                            playSfxAt("melee_heavy", target.x, target.z);
                        } else {
                            playSfxAt("melee_clash", target.x, target.z);
                        }
                    }
                    if (unit.weapon === "Ram") {
                        unit.timeStationary = 0;
                    }
                    if (unit.weapon === "Doppelsoldner") {
                        const hits = getEntitiesInSplashRadius(unit.x, unit.z, 2.0, unit.y, 1.8);
                        hits.forEach(hit => {
                            if (hit.ent !== target && hit.ent.faction !== unit.faction && hit.ent.state !== "dead" && !_RESOURCE_NODE_TYPES.has(hit.ent.type)) {
                                if (hasMeleeLineOfSight(unit, hit.ent)) {
                                    dealDamage(unit, hit.ent, 17);
                                    spawnSlashEffect(hit.ent.x, hit.ent.y + hit.ent.height * 0.5, hit.ent.z);
                                }
                            }
                        });
                    }
                }
                unit.rotationY = Math.atan2(target.x - unit.x, target.z - unit.z);
                if (unit.mesh) unit.mesh.rotation.y = unit.rotationY;
            }
            // Stop chasing if we hit range limit
            if (unit.state === "attacking" || unit.state === "attack_ground") {
                if (unit.state === "attacking") {
                    unit.targetPosition = null;
                }
                unit.path = null;
                unit.inCombatRange = true;
            }
        } else {
            // Out of range: Idle units do NOT chase. Attacking/chasing units DO chase.
            unit.inCombatRange = false;
            if (unit.state === "attacking") {
                if (target.y > unit.y + 1.0) {
                    // Try to path onto the wall/building
                    unit.targetPosition = new THREE.Vector3(target.x, target.y, target.z);
                } else {
                    unit.targetPosition = new THREE.Vector3(target.x, getTerrainHeight(target.x, target.z), target.z);
                }
            }
        }
    });
}
// --- HELPER TO CALCULATE UNIT VELOCITY ---
function getUnitVelocity(unit) {
    if (unit.inCombatRange) return { x: 0, z: 0 };
    if (unit.targetPosition && unit.baseSpeed > 0 && unit.state !== "dead") {
        const target = (unit.path && unit.path.length > 0) ? unit.path[0] : unit.targetPosition;
        const dx = target.x - unit.x;
        const dz = target.z - unit.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.15) {
            // Sample terrain slope to account for uphill speed penalties, mirroring movement logic
            let speedMod = 1.0;
            const stepDist = Math.min(dist, 1.0);
            const sampleX = unit.x + (dx / dist) * stepDist;
            const sampleZ = unit.z + (dz / dist) * stepDist;
            const sampleY = getFloorHeight(unit, sampleX, sampleZ).y;
            const dy = sampleY - unit.y;
            if (stepDist > 0 && dy > 0) {
                const slopeDeg = Math.atan2(dy, stepDist) * (180 / Math.PI);
                speedMod = Math.max(0.1, 1.0 - (slopeDeg * 0.01));
            }
            const effSpeed = unit.speed * speedMod;
            return {
                x: (dx / dist) * effSpeed,
                z: (dz / dist) * effSpeed
            };
        }
    }
    return { x: 0, z: 0 };
}
// --- HELPER TO CALCULATE INTERCEPTION (LEADING) ---
function calculateInterception(attackerPos, targetPos, targetVelocity, projectileSpeed) {
    const dx = targetPos.x - attackerPos.x;
    const dz = targetPos.z - attackerPos.z;
    const vx = targetVelocity.x;
    const vz = targetVelocity.z;
    const A = vx * vx + vz * vz - projectileSpeed * projectileSpeed;
    const B = 2 * (dx * vx + dz * vz);
    const C = dx * dx + dz * dz;
    let t = 0;
    if (Math.abs(A) > 0.0001) {
        const disc = B * B - 4 * A * C;
        if (disc >= 0) {
            const t1 = (-B + Math.sqrt(disc)) / (2 * A);
            const t2 = (-B - Math.sqrt(disc)) / (2 * A);
            if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
            else if (t1 > 0) t = t1;
            else if (t2 > 0) t = t2;
        }
    }
    if (t <= 0) {
        t = Math.sqrt(C) / projectileSpeed;
    }
    t = Math.min(t, 4.0); // clamp lookahead offset
    const finalX = targetPos.x + vx * t;
    const finalZ = targetPos.z + vz * t;
    const terrainY = getTerrainHeight(finalX, finalZ);
    const finalY = (targetPos.y !== undefined && targetPos.y > terrainY + 1.0)
        ? targetPos.y
        : getFloorHeight({y: 10000}, finalX, finalZ).y;
    return new THREE.Vector3(finalX, finalY, finalZ);
}
// --- PROJECTILE SYSTEMS ---
const PROJ_POOL = [];
const PROJ_FREE_LIST = { Trebuchet: [], Catapult: [], Mangonel: [], Slinger: [], Ballista: [], Arrow: [] };
function releasePooledProjectile(group) {
    if (!group) return;
    if (group.userData && group.userData.poolObj) {
        const po = group.userData.poolObj;
        if (!po.active) return;
        group.visible = false;
        po.active = false;
        if (!PROJ_FREE_LIST[po.poolType]) PROJ_FREE_LIST[po.poolType] = [];
        PROJ_FREE_LIST[po.poolType].push(po);
    } else {
        scene.remove(group);
        disposeHierarchy(group);
    }
}
function releaseAllPooledProjectiles() {
    for (let k in PROJ_FREE_LIST) PROJ_FREE_LIST[k].length = 0;
    for (let i = 0; i < PROJ_POOL.length; i++) {
        const entry = PROJ_POOL[i];
        entry.active = false;
        if (entry.group) entry.group.visible = false;
        if (!PROJ_FREE_LIST[entry.poolType]) PROJ_FREE_LIST[entry.poolType] = [];
        PROJ_FREE_LIST[entry.poolType].push(entry);
    }
}
window.releasePooledProjectile = releasePooledProjectile;
window.releaseAllPooledProjectiles = releaseAllPooledProjectiles;

const PROJ_GEO = {
    Trebuchet: getSharedGeo('SphereGeometry', 0.45, 8, 8),
    Catapult: getSharedGeo('SphereGeometry', 0.3, 8, 8),
    Mangonel: getSharedGeo('SphereGeometry', 0.15, 8, 8),
    Slinger: getSharedGeo('SphereGeometry', 0.1, 8, 8)
};
const PROJ_MAT = {
    Rock: getSharedMaterial(0x9e9e9e ),
    ArrowWood: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0x4e342e })),
    Feather: registerSharedGpuResource(new THREE.MeshBasicMaterial({ color: 0xffffff }))
};
// Initialize arrow and ballista geometries safely
const arrGeo = getSharedGeo('CylinderGeometry', 0.01, 0.01, 0.5, 4); arrGeo.rotateX(Math.PI / 2); PROJ_GEO.Arrow = arrGeo;
const balGeo = getSharedGeo('CylinderGeometry', 0.05, 0.05, 1.0, 4); balGeo.rotateX(Math.PI / 2); PROJ_GEO.Ballista = balGeo;
PROJ_GEO.ArrowFeather = getSharedGeo('BoxGeometry', 0.01, 0.08, 0.12);
PROJ_GEO.BallistaFeather = getSharedGeo('BoxGeometry', 0.05, 0.08, 0.12);

function getPooledProjectile(weapon) {
    const poolType = (weapon === "Trebuchet" || weapon === "Catapult" || weapon === "Mangonel" || weapon === "Slinger") ? weapon : 
                     (weapon === "Ballista") ? "Ballista" : "Arrow";
    const freeStack = PROJ_FREE_LIST[poolType];
    if (freeStack && freeStack.length > 0) {
        const entry = freeStack.pop();
        entry.active = true;
        entry.group.visible = true;
        return entry.group;
    }
    const arrowGroup = new THREE.Group();
    const poolEntry = { poolType: poolType, active: true, group: arrowGroup };
    setMeshUserDataRef(arrowGroup, "poolObj", poolEntry);
    
    if (poolType === "Trebuchet" || poolType === "Catapult" || poolType === "Mangonel" || poolType === "Slinger") {
        const boulder = new THREE.Mesh(PROJ_GEO[poolType], PROJ_MAT.Rock);
        arrowGroup.add(boulder);
    } else {
        const arrow = new THREE.Mesh(PROJ_GEO[poolType], PROJ_MAT.ArrowWood);
        const feather = new THREE.Mesh(poolType === "Ballista" ? PROJ_GEO.BallistaFeather : PROJ_GEO.ArrowFeather, PROJ_MAT.Feather);
        feather.position.z = poolType === "Ballista" ? -0.5 : -0.25;
        arrowGroup.add(arrow);
        arrowGroup.add(feather);
    }
    PROJ_POOL.push(poolEntry);
    scene.add(arrowGroup);
    return arrowGroup;
}

function spawnProjectile(attacker, target, damage) {
    const isCatapult = attacker.weapon === "Catapult" || attacker.weapon === "Trebuchet" || attacker.weapon === "Mangonel";
    const arrowGroup = getPooledProjectile(attacker.weapon);
    const startX = attacker.x;
    let startY = attacker.y + attacker.height * 0.7;
    if (attacker.weapon === "Trebuchet") startY = attacker.y + 4.5;
    else if (attacker.weapon === "Catapult" || attacker.weapon === "Mangonel") startY = attacker.y + 2.5;
    const startZ = attacker.z;
    arrowGroup.position.set(startX, startY, startZ);
    // Calculate leading point
    const v_t = getUnitVelocity(target);
    const wStats = WEAPONS[attacker.weapon] || { range: 15 };
    const pSpeed = wStats.projSpeed || 24.0;
    const interception = calculateInterception({ x: startX, z: startZ }, { x: target.x, y: target.y, z: target.z }, v_t, pSpeed);
    // Miss Chance (1% per distance unit)
    const dist = Math.hypot(target.x - attacker.x, target.y - attacker.y, target.z - attacker.z);
    const hasLoS = hasProjectileLoS(attacker, target);
    let missChance = dist * (attacker.weapon === "Catapult" ? 0.02 : ((attacker.weapon === "Ballista" || attacker.weapon === "Crossbow") ? 0.005 : 0.01));
    let scatterMax = dist * (attacker.weapon === "Catapult" ? 0.20 : ((attacker.weapon === "Ballista" || attacker.weapon === "Crossbow") ? 0.05 : 0.10));
    if (attacker.weapon === "Slinger") {
        missChance *= 2;
        scatterMax *= 2;
    } else if (attacker.weapon === "Mangonel") {
        missChance *= 4;
        scatterMax *= 4;
    }
    let effectiveDist = dist;
    let arcHeight = 0.8 * (0.2 + GameRNG.sim.next() * 1.3);
    if (attacker.weapon === "Trebuchet") arcHeight = 25.0; // Very high arc for walls
    else if (attacker.weapon === "Catapult") arcHeight = 8.0;
    else if (attacker.weapon === "Mangonel") arcHeight = 8.0 * (0.8 + GameRNG.sim.next() * 0.4);
    else if (attacker.weapon === "Longbow") arcHeight = 6.0 * (0.2 + GameRNG.sim.next() * 1.3);
    else if (attacker.weapon === "Short Bow" || attacker.weapon === "Slinger") arcHeight = 4.0 * (0.2 + GameRNG.sim.next() * 1.3);
    if (!hasLoS && !isCatapult) {
        missChance *= 2;
        scatterMax *= 2;
        effectiveDist = wStats.range;
        arcHeight = Math.max(arcHeight, 12.0 + GameRNG.sim.next() * 4.0);
    }
    let aimX = isCatapult ? (target.x || target.x === 0 ? target.x : interception.x) : interception.x;
    let aimZ = isCatapult ? (target.z || target.z === 0 ? target.z : interception.z) : interception.z;
    const targetIsElevated = (target && target.y !== undefined && target.y > getTerrainHeight(aimX, aimZ) + 1.0);
    let aimY = (targetIsElevated && !isCatapult) 
        ? (target.y + (target.height || 1.0) * 0.6) 
        : (getFloorHeight({y: 10000}, aimX, aimZ).y + (target.height || 1.0) * 0.6);
    let isMiss = false;
    if (GameRNG.sim.next() < missChance) {
        isMiss = true;
        const scatterDist = GameRNG.sim.next() * scatterMax;
        const scatterAngle = GameRNG.sim.angle();
        aimX += Math.cos(scatterAngle) * scatterDist;
        aimZ += Math.sin(scatterAngle) * scatterDist;
        // Clamp to weapon max range
        const maxRangeWorld = wStats.range + (attacker.radius || 0.5) + (target.radius || 0.5);
        const newDist = Math.hypot(aimX - startX, aimZ - startZ);
        if (newDist > maxRangeWorld) {
            const dirX = (aimX - startX) / newDist;
            const dirZ = (aimZ - startZ) / newDist;
            aimX = startX + dirX * maxRangeWorld;
            aimZ = startZ + dirZ * maxRangeWorld;
        }
        if (targetIsElevated && !isCatapult) {
            aimY = target.y + (target.height || 1.0) * 0.6 + (GameRNG.sim.next() - 0.5) * Math.min(2.0, scatterDist * 0.5);
        } else {
            aimY = getFloorHeight({y: 10000}, aimX, aimZ).y + (target.height || 1.0) * 0.6;
        }
    }
    // Damage drop-off: reduce damage by 1 for every 10 units of distance
    const dmgReduction = isCatapult ? 0 : Math.floor(effectiveDist / 10);
    const finalDmg = Math.max(1, damage - dmgReduction);
    if (typeof playSfxAt === "function") {
        if (isCatapult) {
            playSfxAt("siege_launch", startX, startZ);
        } else if (attacker.weapon === "Crossbow" || attacker.weapon === "Ballista") {
            playSfxAt("crossbow_shoot", startX, startZ);
        } else {
            playSfxAt("bow_shoot", startX, startZ);
        }
    }
    projectiles.push({
        mesh: arrowGroup,
        startX: startX,
        startY: startY,
        startZ: startZ,
        x: startX,
        y: startY,
        z: startZ,
        aimX: aimX,
        aimY: aimY,
        aimZ: aimZ,
        target: target,
        damage: finalDmg,
        attacker: attacker,
        timeAlive: 0,
        speed: pSpeed,
        isMiss: isMiss,
        arcHeight: arcHeight
    });
}
function getEntitiesInSplashRadius(x, z, radius, y = null, maxDy = null) {
    const results = [];
    const cellX = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
    const cellZ = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
    for (let oz = -1; oz <= 1; oz++) {
        const cz = cellZ + oz;
        if (cz < 0 || cz >= SPATIAL_HEIGHT) continue;
        for (let ox = -1; ox <= 1; ox++) {
            const cx = cellX + ox;
            if (cx < 0 || cx >= SPATIAL_WIDTH) continue;
            const idx = cz * SPATIAL_WIDTH + cx;
            const checkList = (list) => {
                if (!list) return;
                for(let i = 0; i < list.length; i++) {
                    const e = list[i];
                    if (e.state !== "dead" && e.type !== "tree") {
                        if (y !== null && maxDy !== null && e.y !== undefined) {
                            if (Math.abs(e.y - y) > maxDy) continue;
                        }
                        const dist = (y !== null && e.y !== undefined)
                            ? Math.hypot(e.x - x, e.y - y, e.z - z)
                            : Math.hypot(e.x - x, e.z - z);
                        if (dist <= radius + (e.radius || 0.25)) {
                            results.push({ ent: e, dist: dist });
                        }
                    }
                }
            };
            checkList(unitGrid[idx]);
            checkList(buildingGrid[idx]);
        }
    }
    return results;
}
function updateProjectiles(deltaTime, activeShields) {
    for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        p.timeAlive += deltaTime;
        const targetX = p.aimX;
        const targetY = p.aimY;
        const targetZ = p.aimZ;
        const totalDist = Math.hypot(targetX - p.startX, targetZ - p.startZ);
        const currentDistTraveled = p.speed * p.timeAlive;
        const t = totalDist > 0.001 ? Math.min(currentDistTraveled / totalDist, 1.0) : 1.0;
        p.x = p.startX + (targetX - p.startX) * t;
        p.z = p.startZ + (targetZ - p.startZ) * t;
        const arcY = Math.sin(t * Math.PI) * p.arcHeight;
        p.y = p.startY + (targetY - p.startY) * t + arcY;
        p.mesh.position.set(p.x, p.y, p.z);
        _projLookTargetScratch.set(
            p.startX + (targetX - p.startX) * (t + 0.05),
            p.startY + (targetY - p.startY) * (t + 0.05) + Math.sin(Math.min(t + 0.05, 1.0) * Math.PI) * p.arcHeight,
            p.startZ + (targetZ - p.startZ) * (t + 0.05)
        );
        p.mesh.lookAt(_projLookTargetScratch);
        let crashed = false;
        let crashEntity = null;
        if (t < 1.0) {
            const floorInfo = getFloorHeight({y: 10000}, p.x, p.z);
            if (p.y <= floorInfo.y) {
                crashed = true;
            }
            if (!crashed && activeShields) {
                for (let j = 0; j < activeShields.length; j++) {
                    const s = activeShields[j];
                    if (s.faction !== p.attacker.faction && s.state !== "dead") {
                        const distSq = (s.x - p.x)**2 + (s.z - p.z)**2;
                        const effectiveRadius = s.type === "siege_shield" ? 1.0 : s.radius; // 2 diameter
                        if (distSq <= effectiveRadius**2) {
                            const effectiveHeight = s.type === "siege_shield" ? 2.0 : (s.height || 2.0); // 2 tall
                            if (p.y >= s.y && p.y <= s.y + effectiveHeight) {
                                crashed = true;
                                crashEntity = s;
                                break;
                            }
                        }
                    }
                }
            }
            if (!crashed) {
                const cellIdx = getSpatialCell(p.x, p.z);
                const localTrees = spatialGrid[cellIdx];
                if (localTrees) {
                    for (let j = 0; j < localTrees.length; j++) {
                        const e = localTrees[j];
                        if (e.type === "tree" && e.state !== "dead") {
                            const distSq = (e.x - p.x)**2 + (e.z - p.z)**2;
                            // Trees block arrows as if 2 units wide (radius 1.0) and 2 units high
                            if (distSq <= 1.0) {
                                if (p.y >= e.y && p.y <= e.y + 2.0) {
                                    crashed = true;
                                    crashEntity = e;
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }
        if (t >= 1.0 || crashed) {
            const isExplosive = (p.attacker.weapon === "Catapult" || p.attacker.weapon === "Trebuchet" || p.attacker.weapon === "Mangonel");
            
            if (isExplosive) {
                if (typeof playSfxAt === "function") playSfxAt("siege_impact", p.x, p.z);
                let hitAnything = false;
                const splashRadius = p.attacker.weapon === "Mangonel" ? 0.4 : 0.5;
                let potentialHits = getEntitiesInSplashRadius(p.x, p.z, splashRadius).filter(h => h.ent !== p.attacker);
                
                if (potentialHits.length > 0) {
                    hitAnything = true;
                    potentialHits.sort((a, b) => a.dist - b.dist);
                    let directHit = potentialHits[0].ent;
                    
                    if (!crashed && p.target && !p.target.isMock && !p.target.isGroundTarget && p.target.state !== "dead") {
                        const targetHit = potentialHits.find(h => h.ent === p.target);
                        if (targetHit) {
                            directHit = targetHit.ent;
                        }
                    }
                    if (crashed && crashEntity) {
                        const crashHit = potentialHits.find(h => h.ent === crashEntity);
                        if (crashHit) {
                            directHit = crashEntity;
                        }
                    }
                    
                    const splashDmg = p.attacker.weapon === "Trebuchet" ? 50 : 25;
                    
                    potentialHits.forEach(hit => {
                        if (hit.ent === directHit) {
                            dealDamage(p.attacker, hit.ent, p.damage);
                        } else if (p.attacker.weapon !== "Mangonel") {
                            dealDamage(p.attacker, hit.ent, splashDmg);
                        }
                    });
                } else if (crashed && crashEntity) {
                    dealDamage(p.attacker, crashEntity, p.damage);
                    hitAnything = true;
                }
                
                if (!hitAnything) {
                    if (showMissIndicators) spawnFloatingText(crashed ? "Blocked!" : "Missed!", p.x, p.y + 0.5, p.z, 0x757575);
                }
            } else {
                if (crashed) {
                    if (crashEntity) {
                        dealDamage(p.attacker, crashEntity, p.damage);
                        if (typeof playSfxAt === "function") playSfxAt("arrow_hit", p.x, p.z);
                    }
                    spawnFloatingText("Blocked!", p.x, p.y + 0.5, p.z, 0x757575);
                } else {
                    let hitEntity = null;
                    const hitboxRadius = 0.25;
                    if (p.target && !p.target.isMock && !p.target.isGroundTarget && p.target.state !== "dead") {
                        const targetMidY = (p.target.y !== undefined ? p.target.y : p.y) + (p.target.height || 1.0) * 0.5;
                        const dy = Math.abs(targetMidY - p.y);
                        const targetHalfH = (p.target.height || 1.0) * 0.5 + hitboxRadius + 0.3;
                        const hitDist2D = Math.hypot(p.target.x - p.x, p.target.z - p.z);
                        if (hitDist2D <= (p.target.radius + hitboxRadius) && dy <= targetHalfH) {
                            hitEntity = p.target;
                        }
                    }
                    if (!hitEntity) {
                        const hits = getEntitiesInSplashRadius(p.x, p.z, hitboxRadius, p.y, 1.5);
                        for (let j = 0; j < hits.length; j++) {
                            const ent = hits[j].ent;
                            if (ent !== p.attacker && ent.faction && ent.faction !== p.attacker.faction) {
                                hitEntity = ent;
                                break;
                            }
                        }
                    }
                    if (hitEntity) {
                        dealDamage(p.attacker, hitEntity, p.damage);
                        if (typeof playSfxAt === "function") playSfxAt("arrow_hit", p.x, p.z);
                    } else {
                        if (showMissIndicators) spawnFloatingText("Missed!", p.x, p.y + 0.5, p.z, 0x757575);
                    }
                }
            }
            releasePooledProjectile(p.mesh);
            projectiles[i] = projectiles[projectiles.length - 1];
            projectiles.pop();
        }
    }
}
