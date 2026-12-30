// ==========================================
// PVP DETERMINISTIC COMMAND QUEUE & EXECUTOR
// ==========================================
// Active ONLY when gameDifficulty === "pvp".
// All singleplayer modes ("test", "easy", "medium", "hard") bypass this completely.

window.__executingPvpCommand = false;

window.isPvpCommandMode = function() {
    return (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp" && !window.__executingPvpCommand);
};

const PvpCommands = (function() {
    let _orderBatch = null;

    function beginOrderBatch() {
        _orderBatch = [];
    }

    function flushOrderBatch() {
        const batch = _orderBatch;
        _orderBatch = null;
        if (!batch || batch.length === 0) return;
        if (batch.length === 1) {
            queue(batch[0]);
            return;
        }
        const compactOrders = new Array(batch.length);
        for (let i = 0; i < batch.length; i++) {
            const item = Object.assign({}, batch[i]);
            delete item.type;
            delete item.faction;
            compactOrders[i] = item;
        }
        queue({
            type: "unit_orders",
            faction: localFaction,
            orders: compactOrders
        });
    }

    function queue(cmdPayload) {
        if (!cmdPayload || !cmdPayload.type) return;
        const cmd = Object.assign({}, cmdPayload, {
            faction: cmdPayload.faction || localFaction
        });
        if (_orderBatch !== null && cmd.type === "unit_order") {
            _orderBatch.push(cmd);
            return;
        }
        if (window.PvpLockstep && window.PvpLockstep.isActive()) {
            window.PvpLockstep.queueLocalCommand(cmd);
        } else {
            execute(cmd);
        }
    }

    function toVec3(obj) {
        if (!obj || typeof obj.x !== "number") return null;
        return new THREE.Vector3(
            obj.x,
            typeof obj.y === "number" ? obj.y : getTerrainHeight(obj.x, obj.z),
            obj.z
        );
    }

    function findEnt(id) {
        if (id === null || id === undefined) return null;
        const e = getEntityById(id);
        if (e && e.state !== "dead") return e;
        return null;
    }

    function executeUnitOrder(cmd) {
        const ownerFac = cmd.faction;
        const unit = findEnt(cmd.unitId);
        if (!unit || unit.faction !== ownerFac) return;

        const targetEnt = findEnt(cmd.targetEntityId);
        const workerBldg = findEnt(cmd.workerBuildingId);
        let helpTarget = null;
        if (cmd.helpTargetId !== null && cmd.helpTargetId !== undefined) {
            helpTarget = findEnt(cmd.helpTargetId);
        } else if (cmd.helpTargetPos) {
            helpTarget = toVec3(cmd.helpTargetPos);
        }

        if (cmd.state === "repairing" && workerBldg && canStructureBeRepaired(workerBldg, ownerFac)) {
            markStructureForRepair(workerBldg, ownerFac);
        }

        const builtCmd = {
            workerBuilding: workerBldg || null,
            payloadResource: cmd.payloadResource || null,
            intendedFetchAmount: cmd.intendedFetchAmount || 0,
            state: cmd.state,
            targetPosition: toVec3(cmd.targetPos),
            targetEntity: targetEnt || null,
            helpTarget: helpTarget,
            fightMoveDestination: toVec3(cmd.fightMoveDest),
            savedFightMoveDest: null,
            path: null,
            pathCooldown: 0,
            timeNearTarget: 0
        };
        if (cmd.timeStationary !== undefined && cmd.timeStationary !== null) {
            builtCmd.timeStationary = cmd.timeStationary;
        }
        if (cmd.state === "repairing") {
            builtCmd.repairFraction = 0;
        }

        enqueueOrExecute(unit, { shiftKey: !!cmd.shift }, builtCmd);
    }

    function executeStopUnits(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.unitIds) ? cmd.unitIds : [];
        let stoppedCount = 0;
        for (let i = 0; i < ids.length; i++) {
            const ent = findEnt(ids[i]);
            if (ent && ent.faction === ownerFac && (ent.baseSpeed > 0 || ent.type === "peasant")) {
                if (ent.isWagon) {
                    revertWagonToPeasant(ent, true);
                }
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
        }
        if (stoppedCount > 0 && ownerFac === localFaction) {
            showStatusLog("Stopped " + stoppedCount + " unit(s).");
        }
    }

    function executeSetRally(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.buildingIds) ? cmd.buildingIds : [];
        const pt = toVec3(cmd.pt);
        if (!pt) return;
        const targetEnt = findEnt(cmd.targetEntityId);
        let applied = 0;
        for (let i = 0; i < ids.length; i++) {
            const b = findEnt(ids[i]);
            if (b && b.faction === ownerFac && ["barracks", "mercenary_post", "siegeshop"].includes(b.type)) {
                b.rallyPoint = pt.clone();
                b.rallyCommand = {
                    state: cmd.cmdState || "moving",
                    targetPosition: pt.clone(),
                    targetEntity: targetEnt || null
                };
                applied++;
            }
        }
        if (applied > 0 && ownerFac === localFaction) {
            const st = cmd.cmdState;
            showStatusLog(
                st === "attack_ground" ? "Attack Ground Rally point set!" :
                (st === "fightmove" ? "Fight Move Rally point set!" :
                (st === "help" ? "Help Rally point set!" : "Rally point set!"))
            );
        }
    }

    function executePlaceBuildings(cmd) {
        const ownerFac = cmd.faction;
        const pts = Array.isArray(cmd.points) ? cmd.points : [];
        if (!cmd.mode || !BUILDING_TYPES[cmd.mode]) return;
        const fState = getFactionState(ownerFac);
        if (WORKSHOP_PRODS[cmd.mode] && typeof cmd.prodIdx === "number") {
            fState.workshopPreferences[cmd.mode] = cmd.prodIdx;
        }
        for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            if (!p || typeof p.x !== "number" || typeof p.z !== "number") continue;
            tryPlaceBuildingAt({ x: p.x, z: p.z }, cmd.mode, ownerFac, cmd.prodIdx);
        }
        if (ownerFac === localFaction) {
            updateUI();
        }
    }

    function executeWallDraw(cmd) {
        if (!cmd.startPt || !cmd.endPt || !cmd.opts) return;
        commitWallDraw(cmd.startPt, cmd.endPt, cmd.opts, cmd.faction);
    }

    function executeMarkRepair(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.entityIds) ? cmd.entityIds : [];
        let marked = 0;
        for (let i = 0; i < ids.length; i++) {
            let ent = findEnt(ids[i]);
            if (!ent) continue;
            ent = getParentTowerIfTile(ent);
            if (canStructureBeRepaired(ent, ownerFac)) {
                markStructureForRepair(ent, ownerFac);
                marked++;
            }
        }
        if (marked > 0 && ownerFac === localFaction) {
            showStatusLog("Marked " + marked + " damaged structure(s) for repair.");
        }
    }

    function executeCancelBpRep(cmd) {
        const ownerFac = cmd.faction;
        const cancelIds = Array.isArray(cmd.cancelIds) ? cmd.cancelIds : [];
        const unrepairIds = Array.isArray(cmd.unrepairIds) ? cmd.unrepairIds : [];
        let bpCanceled = 0;
        let repCanceled = 0;
        for (let i = 0; i < cancelIds.length; i++) {
            let ent = findEnt(cancelIds[i]);
            if (!ent) continue;
            ent = getParentTowerIfTile(ent);
            if (ent && ent.isPlanned && ent.faction === ownerFac) {
                window.cancelPlannedBuilding(ent.id, ownerFac);
                bpCanceled++;
            }
        }
        for (let i = 0; i < unrepairIds.length; i++) {
            let ent = findEnt(unrepairIds[i]);
            if (!ent) continue;
            ent = getParentTowerIfTile(ent);
            if (ent && ent.isMarkedForRepair && ent.faction === ownerFac) {
                unmarkStructureForRepair(ent);
                repCanceled++;
            }
        }
        if (ownerFac === localFaction && (bpCanceled > 0 || repCanceled > 0)) {
            updateUI();
            updateSelectionHUD();
        }
    }

    function executeSetWorkshopProd(cmd) {
        const ownerFac = cmd.faction;
        const fState = getFactionState(ownerFac);
        const prodIdx = Number(cmd.prodIdx) || 0;
        if (cmd.bType && WORKSHOP_PRODS[cmd.bType] && prodIdx < WORKSHOP_PRODS[cmd.bType].length) {
            fState.workshopPreferences[cmd.bType] = prodIdx;
            if (ownerFac === localFaction) {
                window.workshopPreferences = fState.workshopPreferences;
            }
        }
        const ids = Array.isArray(cmd.buildingIds) ? cmd.buildingIds : [];
        let changedType = null;
        for (let i = 0; i < ids.length; i++) {
            const b = findEnt(ids[i]);
            if (!b || b.faction !== ownerFac || !WORKSHOP_PRODS[b.type]) continue;
            if (prodIdx >= WORKSHOP_PRODS[b.type].length) continue;
            b.activeProductIdx = prodIdx;
            changedType = b.type;
            const worker = entities.find(p => p.type === "peasant" && p.workerBuilding === b);
            if (worker && ["worker_fetching", "worker_returning_to_shop", "worker_crafting", "worker_delivering_item"].includes(worker.state)) {
                worker.state = "shop_worker";
                worker.craftedItem = null;
                setEntitySimHidden(worker, false);
            }
        }
        if (changedType) {
            fState.workshopPreferences[changedType] = prodIdx;
            if (ownerFac === localFaction) {
                window.workshopPreferences = fState.workshopPreferences;
                showStatusLog("Workshop production set to: " + WORKSHOP_PRODS[changedType][prodIdx].name);
                updateSelectionHUD();
            }
        } else if (ownerFac === localFaction && cmd.bType && WORKSHOP_PRODS[cmd.bType]) {
            showStatusLog("Planned " + cmd.bType + " set to: " + WORKSHOP_PRODS[cmd.bType][prodIdx].name);
            updateSelectionHUD();
        }
    }

    function executeToggleZzz(cmd) {
        const ownerFac = cmd.faction;
        const excludeTypes = ["keep", "wall_column", "gatehouse", "barracks", "tower", "tower_tile", "wall_ramp"];
        const ids = Array.isArray(cmd.buildingIds) ? cmd.buildingIds : [];
        const validBuildings = [];
        for (let i = 0; i < ids.length; i++) {
            const ent = findEnt(ids[i]);
            if (ent && ent.faction === ownerFac && !!BUILDING_TYPES[ent.type] && !excludeTypes.includes(ent.type) && !ent.isRamp) {
                validBuildings.push(ent);
            }
        }
        if (validBuildings.length === 0) return;
        let anyOn = false;
        let anyOff = false;
        validBuildings.forEach(ent => {
            if (ent.isZzz) anyOff = true;
            else anyOn = true;
        });
        const targetZzz = anyOn && anyOff ? true : (anyOff ? false : true);
        validBuildings.forEach(b => {
            b.isZzz = targetZzz;
            if (window.applyZzzTint) window.applyZzzTint(b, b.isZzz);
            if (b.isZzz) {
                entities.forEach(p => {
                    if (p.type === "peasant" && (p.workerBuilding === b || p.targetSiegeShop === b)) {
                        releaseWorkerFromBuilding(p, b);
                    }
                });
                if (b.type === "loadhouse" && b.hasHorse) {
                    b.hasHorse = false;
                    if (b.mesh) { scene.remove(b.mesh); disposeHierarchy(b.mesh); }
                    b.mesh = buildEntityMesh(b); scene.add(b.mesh); b.mesh.position.set(b.x, b.y, b.z);
                }
            }
        });
        if (ownerFac === localFaction) updateSelectionHUD();
    }

    function executeToggleGatehouse(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.entityIds) ? cmd.entityIds : [];
        const mode = cmd.mode;
        for (let i = 0; i < ids.length; i++) {
            const g = findEnt(ids[i]);
            if (!g || g.faction !== ownerFac || (g.type !== "gatehouse" && g.type !== "keep")) continue;
            g.gateMode = mode;
            let shouldBeOpen = g.isOpen;
            if (g.isZzz) {
                shouldBeOpen = true;
            } else if (mode === "OPEN") {
                shouldBeOpen = true;
            } else if (mode === "CLOSED") {
                shouldBeOpen = false;
            } else if (mode === "AUTO") {
                const enemyNear = entities.some(en => areEnemies(en.faction, g.faction) && en.state !== "dead" && Math.hypot(en.x - g.x, en.z - g.z) <= 7);
                shouldBeOpen = !enemyNear;
            }
            if (g.isOpen !== shouldBeOpen) {
                g.isOpen = shouldBeOpen;
                if (g.mesh) {
                    const door = g.mesh.getObjectByName("gatehouseDoor");
                    if (door) door.visible = !shouldBeOpen;
                }
                needsPathGridUpdate = true;
                needsRegionGridUpdate = true;
            }
        }
        if (ownerFac === localFaction) updateSelectionHUD();
    }

    function executeToggleLoadhouseHorse(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.entityIds) ? cmd.entityIds : [];
        if (ids.length === 0) return;
        const first = findEnt(ids[0]);
        if (!first || first.faction !== ownerFac || first.type !== "loadhouse") return;
        const newWantsHorse = first.wantsHorse === false ? true : false;
        for (let i = 0; i < ids.length; i++) {
            const h = findEnt(ids[i]);
            if (h && h.faction === ownerFac && h.type === "loadhouse") {
                h.wantsHorse = newWantsHorse;
            }
        }
        if (ownerFac === localFaction) updateSelectionHUD();
    }

    function executeToggleAggro(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.unitIds) ? cmd.unitIds : [];
        const units = [];
        let aggroOnCount = 0;
        let aggroOffCount = 0;
        for (let i = 0; i < ids.length; i++) {
            const ent = findEnt(ids[i]);
            if (ent && ent.faction === ownerFac && (ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant")) {
                units.push(ent);
                if (ent.isAggro) aggroOnCount++;
                else aggroOffCount++;
            }
        }
        if (units.length === 0) return;
        const targetState = (aggroOnCount > 0 && aggroOffCount === 0) ? false : true;
        units.forEach(ent => { ent.isAggro = targetState; });
        if (ownerFac === localFaction) updateSelectionHUD();
    }

    function executeResetAggro(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.unitIds) ? cmd.unitIds : [];
        for (let i = 0; i < ids.length; i++) {
            const ent = findEnt(ids[i]);
            if (!ent || ent.faction !== ownerFac || !(ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant")) continue;
            if (ent.type === "peasant" || ent.type === "logistics_wagon" || ent.type === "king" || ent.type.startsWith("siege_")) {
                ent.isAggro = false;
            } else if (ent.type === "soldier") {
                if (ent.weapon && WEAPONS[ent.weapon] && (WEAPONS[ent.weapon].type === "bow" || WEAPONS[ent.weapon].type === "crossbow")) {
                    ent.isAggro = false;
                } else {
                    ent.isAggro = true;
                }
            } else {
                ent.isAggro = false;
            }
        }
        if (ownerFac === localFaction) updateSelectionHUD();
    }

    function executeToggleMount(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.unitIds) ? cmd.unitIds : [];
        const rks = [];
        for (let i = 0; i < ids.length; i++) {
            const e = findEnt(ids[i]);
            if (e && e.faction === ownerFac && ((e.type === "soldier" && e.weapon === "RoyalKnight") || e.type === "king")) {
                rks.push(e);
            }
        }
        if (rks.length === 0) return;
        const anyUnmounted = rks.some(e => !e.hasHorse);
        if (anyUnmounted) {
            const stats = getHorseStats(ownerFac);
            let available = stats.cap - stats.used;
            const unmountedCount = rks.filter(e => !e.hasHorse).length;
            if (available < unmountedCount && ownerFac === localFaction) {
                showStatusLog("Not enough horses available for all units!");
            }
            rks.forEach(rk => {
                if (!rk.hasHorse && available > 0) {
                    rk.isMounting = true;
                    rk.mountTimer = 10.0;
                    rk.state = "idle";
                    rk.targetPosition = null;
                    rk.path = null;
                    available--;
                }
            });
        } else {
            rks.forEach(rk => {
                rk.hasHorse = false;
                rk.isMounting = false;
                rk.mountTimer = 0;
                if (rk.weapon === "RoyalKnight" || rk.type === "king") {
                    rk.speed = 2.0;
                    rk.baseSpeed = rk.speed;
                }
                updateUnitToSoldierMesh(rk);
            });
            if (ownerFac === localFaction) updateUI();
        }
        if (ownerFac === localFaction) updateSelectionHUD();
    }

    function executeTrainMercenary(cmd) {
        const ownerFac = cmd.faction;
        const b = findEnt(cmd.postId);
        if (!b || b.type !== "mercenary_post" || b.faction !== ownerFac || b.isPlanned) return;
        const weapon = cmd.weapon;
        const mercCosts = {
            Grunt: 20, Thug: 177, Brute: 400, Slinger: 50,
            Spy: 100, Assassin: 500, Doppelsoldner: 1000, RoyalKnight: 1777
        };
        const goldCost = mercCosts[weapon];
        if (!goldCost) return;
        const fRes = getFactionResources(ownerFac);
        const mult = Math.max(1, Math.min(50, Number(cmd.mult) || 1));
        let queuedCount = 0;
        for (let i = 0; i < mult; i++) {
            if (fRes.gold < goldCost) {
                if (i === 0 && ownerFac === localFaction) showStatusLog("Missing Gold! Required: " + goldCost + "g");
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
    }

    function executeTrainSoldier(cmd) {
        const ownerFac = cmd.faction;
        const b = findEnt(cmd.barracksId);
        if (!b || b.type !== "barracks" || b.faction !== ownerFac || b.isPlanned) return;
        const weapon = cmd.weapon;
        const goldCost = UNIT_GOLD_COSTS[weapon];
        if (goldCost === undefined) return;
        const fState = getFactionState(ownerFac);
        const fRes = fState.resources;
        const requestedArmors = Array.isArray(cmd.armors) ? cmd.armors : [];
        const wantsHorse = !!cmd.hasHorse;
        const mult = Math.max(1, Math.min(50, Number(cmd.mult) || 1));
        let queuedCount = 0;
        for (let i = 0; i < mult; i++) {
            if (fRes.gold < goldCost) {
                if (i === 0 && ownerFac === localFaction) showStatusLog("Missing Gold! Required: " + goldCost + "g");
                break;
            }
            if ((b.inventory[weapon] || 0) < 1) {
                if (i === 0 && ownerFac === localFaction) showStatusLog("Missing " + weapon + " weapon inside Barracks inventory!");
                break;
            }
            const finalArmors = [];
            let missingArmor = false;
            for (let aIdx = 0; aIdx < requestedArmors.length; aIdx++) {
                const aKey = requestedArmors[aIdx];
                if (!ARMORS[aKey]) continue;
                if ((b.inventory[aKey] || 0) < 1) {
                    if (fState.armorLockState) {
                        if (i === 0 && ownerFac === localFaction) showStatusLog("Missing " + ARMORS[aKey].name + " armor inside Barracks inventory!");
                        missingArmor = true;
                        break;
                    }
                    continue;
                }
                finalArmors.push(aKey);
            }
            if (missingArmor) break;

            let finalHasHorse = wantsHorse;
            if (wantsHorse) {
                const stats = getHorseStats(ownerFac);
                if (stats.used >= stats.cap) {
                    if (fState.armorLockState) {
                        if (i === 0 && ownerFac === localFaction) showStatusLog("No available horses! Build more Stables.");
                        break;
                    }
                    finalHasHorse = false;
                }
            }

            fRes.gold -= goldCost;
            if (window.MatchStats) window.MatchStats.recordGoldSpent(ownerFac, "training", goldCost);
            b.inventory[weapon]--;
            finalArmors.forEach(aKey => { b.inventory[aKey]--; });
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

    function executeTrainSiege(cmd) {
        const ownerFac = cmd.faction;
        const b = findEnt(cmd.shopId);
        if (!b || b.type !== "siegeshop" || b.faction !== ownerFac || b.isPlanned) return;
        const siegeType = cmd.siegeType;
        const cost = SIEGE_UNIT_COSTS[siegeType];
        if (!cost) return;
        const fRes = getFactionResources(ownerFac);
        const mult = Math.max(1, Math.min(50, Number(cmd.mult) || 1));
        let queuedCount = 0;
        for (let i = 0; i < mult; i++) {
            if (fRes.gold < cost.gold) { if (i === 0 && ownerFac === localFaction) showStatusLog("Missing Gold! Required: " + cost.gold + "g"); break; }
            if (fRes.wood < cost.wood) { if (i === 0 && ownerFac === localFaction) showStatusLog("Missing Wood! Required: " + cost.wood); break; }
            if (fRes.iron < cost.iron) { if (i === 0 && ownerFac === localFaction) showStatusLog("Missing Iron! Required: " + cost.iron); break; }
            fRes.gold -= cost.gold;
            if (window.MatchStats) window.MatchStats.recordGoldSpent(ownerFac, "training", cost.gold);
            fRes.wood -= cost.wood;
            fRes.iron -= cost.iron;
            siegeTrainingQueue[ownerFac].push({
                type: siegeType,
                peasantsNeeded: cost.peasants,
                peasantsGathered: 0,
                shopId: b.id
            });
            queuedCount++;
        }
        if (queuedCount > 0 && ownerFac === localFaction) {
            updateSiegeShopQueueUI();
            showStatusLog(queuedCount + " " + siegeType + " queued for construction!");
            updateUI();
            updateSelectionHUD();
        }
    }

    function executeDisbandUnits(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.unitIds) ? cmd.unitIds : [];
        for (let i = 0; i < ids.length; i++) {
            window.disbandUnit(ids[i], ownerFac);
        }
    }

    function executeKillEntities(cmd) {
        const ownerFac = cmd.faction;
        const ids = Array.isArray(cmd.entityIds) ? cmd.entityIds : [];
        for (let i = 0; i < ids.length; i++) {
            window.killEntity(ids[i], ownerFac);
        }
    }

    function execute(cmd) {
        if (!cmd || !cmd.type) return;
        const faction = isValidFaction(cmd.faction) ? cmd.faction : "red";
        cmd.faction = faction;
        window.__executingPvpCommand = true;
        try {
            switch (cmd.type) {
                case "unit_order":
                    executeUnitOrder(cmd);
                    break;
                case "unit_orders":
                    if (Array.isArray(cmd.orders)) {
                        for (let i = 0; i < cmd.orders.length; i++) {
                            executeUnitOrder(Object.assign({}, cmd.orders[i], { faction: faction }));
                        }
                    }
                    break;
                case "stop_units":
                    executeStopUnits(cmd);
                    break;
                case "set_rally":
                    executeSetRally(cmd);
                    break;
                case "place_buildings":
                    executePlaceBuildings(cmd);
                    break;
                case "wall_draw":
                    executeWallDraw(cmd);
                    break;
                case "mark_repair":
                    executeMarkRepair(cmd);
                    break;
                case "cancel_bp_rep":
                    executeCancelBpRep(cmd);
                    break;
                case "undo_blueprint":
                    window.undoLastBlueprint(faction);
                    break;
                case "clear_all_bp_rep":
                    window.clearAllBlueprintsAndRepairs(faction);
                    break;
                case "set_workshop_prod":
                    executeSetWorkshopProd(cmd);
                    break;
                case "toggle_zzz":
                    executeToggleZzz(cmd);
                    break;
                case "toggle_gatehouse":
                    executeToggleGatehouse(cmd);
                    break;
                case "toggle_loadhouse_horse":
                    executeToggleLoadhouseHorse(cmd);
                    break;
                case "toggle_aggro":
                    executeToggleAggro(cmd);
                    break;
                case "reset_aggro":
                    executeResetAggro(cmd);
                    break;
                case "toggle_mount":
                    executeToggleMount(cmd);
                    break;
                case "toggle_armor_lock":
                    window.toggleArmorLock(faction);
                    break;
                case "train_mercenary":
                    executeTrainMercenary(cmd);
                    break;
                case "train_soldier":
                    executeTrainSoldier(cmd);
                    break;
                case "train_siege":
                    executeTrainSiege(cmd);
                    break;
                case "cancel_queue":
                    if (cmd.queueType === "siege") window.cancelSiegeQueue(faction);
                    else window.cancelMilitaryQueue(faction);
                    break;
                case "disband_units":
                    executeDisbandUnits(cmd);
                    break;
                case "kill_entities":
                    executeKillEntities(cmd);
                    break;
                case "market_trade":
                    window.tradeMarket(null, cmd.item, cmd.action, cmd.mult || 1, faction, false);
                    break;
                case "toggle_autotrade":
                    window.toggleAutoTrade(cmd.res, cmd.tradeType, faction);
                    break;
                case "adjust_autotrade":
                    window.adjustAutoTradeAmount(
                        { shiftKey: cmd.mult === 10, altKey: cmd.mult === 50 },
                        cmd.res,
                        cmd.tradeType,
                        cmd.delta,
                        faction
                    );
                    break;
                case "surrender": {
                    const king = entities.find(e => e.type === "king" && e.faction === faction && e.state !== "dead");
                    if (king) triggerDeath(king, null);
                    break;
                }
            }
        } finally {
            window.__executingPvpCommand = false;
        }
    }

    return {
        queue: queue,
        execute: execute,
        beginOrderBatch: beginOrderBatch,
        flushOrderBatch: flushOrderBatch
    };
})();

window.PvpCommands = PvpCommands;
