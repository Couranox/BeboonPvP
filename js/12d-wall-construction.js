// --- FORTIFICATION CONSTRUCTION SCHEDULER & ZERO-LAG INCREMENTAL GRID MODULE ---
// Topology-aware wall/tower/gatehouse/ramp construction with incremental pathGrid,
// clearanceGrid, local-BFS regionGrid, _losObstacleSAT sync, and neighbor-mesh coalescing.

(function() {
    const CARRY_CAP = 20;
    const DEPTH_BLOCK_GAP = 2.30;
    const LATERAL_BLOCK_HORIZON = 5.0;
    const REACH_SAFETY_MARGIN = 0.32;

    function isFort(t) {
        return t === "wall_column" || t === "wall_ramp" || t === "gatehouse" || t === "tower";
    }
    function isFortOrTile(t) {
        return isFort(t) || t === "tower_tile";
    }
    function matOf(e) {
        return e.material || (isFort(e.type) ? "stone" : "wood");
    }
    function needOf(e) {
        return Math.max(0, (e.resourcesNeededTotal || 0) - (e.resourcesDelivered || 0));
    }
    function reachOf(e) {
        return (e.radius || Math.max(e.dimX || 1, e.dimZ || 1) / 2) + 5.0;
    }
    function extraRadOf(e) {
        const halfSpan = e.type === "tower"
            ? (e.radius || 0.5)
            : Math.max(e.dimX || 1, e.dimZ || 1) / 2;
        return Math.max(0, halfSpan - 0.5);
    }
    function intraCatOf(e) {
        if (e.type === "gatehouse") return 2;
        if (e.type === "wall_ramp" || e.isRamp) return 1;
        return 0;
    }
    function fkey(f) {
        return f === "blue" ? "blue" : "red";
    }

    function getKeep(f) {
        const g = window.__gameStateCache;
        if (g) {
            const k = f === "blue" ? g.blueKeep : g.redKeep;
            if (k && k.state !== "dead" && !k.isPlanned) return k;
        }
        for (let i = 0; i < entities.length; i++) {
            const e = entities[i];
            if (e.type === "keep" && e.faction === f && e.state !== "dead" && !e.isPlanned) return e;
        }
        return null;
    }

    // =========================================================================
    // PART 1: ZERO-LAG INCREMENTAL GRID FAST-PATH & NEIGHBOR MESH COALESCING
    // =========================================================================
    let _localBfsStamp = new Uint32Array(MAP_CELLS);
    let _localBfsGen = 0;
    const _localBfsQ = new Int32Array(4096);
    const _recentStamps = [];
    let _batchDeliverDepth = 0;
    const _batchedWallNeighborPts = [];
    const _batchedWallNeighborSeen = new Set();
    let _pendingBotFlowfieldRefresh = false;
    let _lastBotFlowfieldTick = -999;

    window.__v2PerfStats = {
        fastPathGridHits: 0,
        fullPathGridFallbacks: 0,
        fastRegionGridHits: 0,
        fullRegionGridFallbacks: 0,
        pathValidFastSkips: 0,
        coalescedNeighborFlushes: 0,
        satSyncSkips: 0,
        botFlowfieldRefreshes: 0,
        priorityYields: 0,
        crossClusterTailPacks: 0
    };

    const _origUpdatePathGrid = updatePathGrid;
    updatePathGrid = function() {
        _recentStamps.length = 0;
        return _origUpdatePathGrid.apply(this, arguments);
    };
    window.updatePathGrid = updatePathGrid;

    const _origIsUnitPathStillValid = _isUnitPathStillValid;
    _isUnitPathStillValid = function(unit) {
        const uVer = unit._pathGridVer;
        const curVer = window.__pathGridVersion || 0;
        if (
            uVer !== undefined &&
            uVer < curVer &&
            _recentStamps.length > 0 &&
            _recentStamps[0].ver <= uVer + 1 &&
            _recentStamps[_recentStamps.length - 1].ver === curVer &&
            unit.path &&
            unit.path.length > 0
        ) {
            let minX = unit.x, maxX = unit.x, minZ = unit.z, maxZ = unit.z;
            for (let i = 0; i < unit.path.length; i++) {
                const p = unit.path[i];
                if (p.x < minX) minX = p.x;
                if (p.x > maxX) maxX = p.x;
                if (p.z < minZ) minZ = p.z;
                if (p.z > maxZ) maxZ = p.z;
            }
            const gMinX = Math.round(minX) + MAP_HALF_W - 2;
            const gMaxX = Math.round(maxX) + MAP_HALF_W + 2;
            const gMinZ = Math.round(minZ) + MAP_HALF_H - 2;
            const gMaxZ = Math.round(maxZ) + MAP_HALF_H + 2;
            let anyNear = false;
            for (let i = _recentStamps.length - 1; i >= 0; i--) {
                const s = _recentStamps[i];
                if (s.ver <= uVer) break;
                if (s.gx >= gMinX && s.gx <= gMaxX && s.gz >= gMinZ && s.gz <= gMaxZ) {
                    anyNear = true;
                    break;
                }
            }
            if (!anyNear) {
                window.__v2PerfStats.pathValidFastSkips++;
                return true;
            }
        }
        return _origIsUnitPathStillValid.call(this, unit);
    };
    window._isUnitPathStillValid = _isUnitPathStillValid;

    function _tryIncrementalWallGridUpdate(b) {
        if (
            b.type !== "wall_column" ||
            b.isRamp ||
            b.replacesEntityId ||
            b.replacesEntityIds ||
            needsPathGridUpdate ||
            (b.dimX !== undefined && b.dimX !== 1) ||
            (b.dimZ !== undefined && b.dimZ !== 1)
        ) {
            window.__v2PerfStats.fullPathGridFallbacks++;
            needsPathGridUpdate = true;
            needsRegionGridUpdate = true;
            return false;
        }
        if (typeof activeSiegeTowerCells !== "undefined" && activeSiegeTowerCells.size > 0) {
            window.__v2PerfStats.fullPathGridFallbacks++;
            needsPathGridUpdate = true;
            needsRegionGridUpdate = true;
            return false;
        }

        const wx = Math.round(b.x);
        const wz = Math.round(b.z);
        const gx = wx + MAP_HALF_W;
        const gz = wz + MAP_HALF_H;
        if (gx < 2 || gx >= MAP_WIDTH - 2 || gz < 2 || gz >= MAP_HEIGHT - 2) {
            window.__v2PerfStats.fullPathGridFallbacks++;
            needsPathGridUpdate = true;
            needsRegionGridUpdate = true;
            return false;
        }

        const idx = gz * MAP_WIDTH + gx;
        const oldPg = pathGrid[idx];
        if ((oldPg !== null && (oldPg.length > 0 || oldPg.isBuilding)) || rampGrid[idx] !== 0) {
            window.__v2PerfStats.fullPathGridFallbacks++;
            needsPathGridUpdate = true;
            needsRegionGridUpdate = true;
            return false;
        }

        const groundY = getTerrainHeightInt(wx, wz);
        const roofHeight = b.y + (b.blocks && b.blocks.length > 0 ? b.blocks.length : b.height);
        if (roofHeight - groundY <= 0.85) {
            window.__v2PerfStats.fullPathGridFallbacks++;
            needsPathGridUpdate = true;
            needsRegionGridUpdate = true;
            return false;
        }

        const prevPathVer = window.__pathGridVersion || 0;
        const prevBldgVer = window.__buildingGridVersion || 0;
        const satWasSynced = (typeof _losSATPathVer !== "undefined") &&
            (_losSATPathVer === prevPathVer) &&
            (_losSATBldgVer === prevBldgVer);
        const cellWasInFloorGrid = !buildingGridDirty &&
            typeof floorTileGrid !== "undefined" &&
            floorTileGrid[idx] &&
            floorTileGrid[idx].length > 0;
        const satPreserved = satWasSynced && cellWasInFloorGrid;

        const surfs = [roofHeight];
        surfs.isBuilding = true;
        surfs.isWall = true;
        if (oldPg && oldPg.isTree) surfs.isTree = true;
        pathGrid[idx] = surfs;

        for (let dz = -2; dz <= 2; dz++) {
            const row = (gz + dz) * MAP_WIDTH;
            const adz = dz < 0 ? -dz : dz;
            for (let dx = -2; dx <= 2; dx++) {
                const adx = dx < 0 ? -dx : dx;
                const cheb = adx > adz ? adx : adz;
                const cIdx = row + (gx + dx);
                if (clearanceGrid[cIdx] > cheb) clearanceGrid[cIdx] = cheb;
            }
        }

        const newVer = prevPathVer + 1;
        window.__pathGridVersion = newVer;
        _recentStamps.push({ ver: newVer, gx, gz });
        if (_recentStamps.length > 256) _recentStamps.shift();
        window.__v2PerfStats.fastPathGridHits++;

        if (needsRegionGridUpdate) {
            return satPreserved;
        }

        const rKeep = getKeep("red");
        const bKeep = getKeep("blue");
        if (
            (rKeep && Math.abs(wx - rKeep.x) <= 5.5 && Math.abs(wz - rKeep.z) <= 5.5) ||
            (bKeep && Math.abs(wx - bKeep.x) <= 5.5 && Math.abs(wz - bKeep.z) <= 5.5)
        ) {
            window.__v2PerfStats.fullRegionGridFallbacks++;
            needsRegionGridUpdate = true;
            return satPreserved;
        }

        const oldReg = regionGrid[idx];
        const openNeighbors = [];
        for (let dz = -1; dz <= 1; dz++) {
            const nz = gz + dz;
            const row = nz * MAP_WIDTH;
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dz === 0) continue;
                const nx = gx + dx;
                const nIdx = row + nx;
                if (rampGrid[nIdx] !== 0) {
                    window.__v2PerfStats.fullRegionGridFallbacks++;
                    needsRegionGridUpdate = true;
                    return satPreserved;
                }
                const nSurfs = pathGrid[nIdx];
                if (nSurfs !== null) {
                    if (nSurfs.isTower || nSurfs.isOpenGate || regionGrid[nIdx] !== 65535) {
                        window.__v2PerfStats.fullRegionGridFallbacks++;
                        needsRegionGridUpdate = true;
                        return satPreserved;
                    }
                } else {
                    const nGroundY = getTerrainHeightInt(nx - MAP_HALF_W, nz - MAP_HALF_H);
                    if (Math.abs(nGroundY - roofHeight) <= 0.85) {
                        window.__v2PerfStats.fullRegionGridFallbacks++;
                        needsRegionGridUpdate = true;
                        return satPreserved;
                    }
                    if (oldReg !== 0 && oldReg !== 65535 && regionGrid[nIdx] === oldReg) {
                        openNeighbors.push(nIdx);
                    }
                }
            }
        }

        regionGrid[idx] = 65535;

        if (openNeighbors.length <= 1) {
            window.__v2PerfStats.fastRegionGridHits++;
            if (typeof gameDifficulty !== "undefined" && gameDifficulty !== "pvp" && gameDifficulty !== "test") {
                _pendingBotFlowfieldRefresh = true;
            }
            return satPreserved;
        }

        _localBfsGen++;
        if (_localBfsGen >= 4294967290) {
            _localBfsStamp.fill(0);
            _localBfsGen = 1;
        }
        const stamp = _localBfsGen;
        const startN = openNeighbors[0];
        _localBfsStamp[startN] = stamp;
        _localBfsQ[0] = startN;
        let head = 0, tail = 1;
        let remainingTargets = openNeighbors.length - 1;

        while (head < tail && remainingTargets > 0 && tail < 3600) {
            const cur = _localBfsQ[head++];
            const cx = cur % MAP_WIDTH;
            const cz = (cur / MAP_WIDTH) | 0;
            const cy = getTerrainHeightInt(cx - MAP_HALF_W, cz - MAP_HALF_H);

            for (let dz = -1; dz <= 1; dz++) {
                const nz = cz + dz;
                if (nz < 0 || nz >= MAP_HEIGHT) continue;
                const row = nz * MAP_WIDTH;
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dz === 0) continue;
                    const nx = cx + dx;
                    if (nx < 0 || nx >= MAP_WIDTH) continue;
                    const nIdx = row + nx;
                    if (_localBfsStamp[nIdx] === stamp) continue;
                    if (pathGrid[nIdx] !== null || rampGrid[nIdx] !== 0 || regionGrid[nIdx] !== oldReg) continue;
                    const ny = getTerrainHeightInt(nx - MAP_HALF_W, nz - MAP_HALF_H);
                    if (Math.abs(ny - cy) > 0.8) continue;
                    if (dx !== 0 && dz !== 0) {
                        if (_isRegionDiagBlocked(nx, cz, cy) || _isRegionDiagBlocked(cx, nz, cy)) continue;
                    }
                    _localBfsStamp[nIdx] = stamp;
                    _localBfsQ[tail++] = nIdx;
                    for (let ti = 1; ti < openNeighbors.length; ti++) {
                        if (openNeighbors[ti] === nIdx) {
                            remainingTargets--;
                            break;
                        }
                    }
                }
            }
        }

        if (remainingTargets === 0) {
            window.__v2PerfStats.fastRegionGridHits++;
            if (typeof gameDifficulty !== "undefined" && gameDifficulty !== "pvp" && gameDifficulty !== "test") {
                _pendingBotFlowfieldRefresh = true;
            }
        } else {
            window.__v2PerfStats.fullRegionGridFallbacks++;
            needsRegionGridUpdate = true;
        }
        return satPreserved;
    }

    window.__verifyIncrementalGrids = function() {
        if (needsPathGridUpdate) { updatePathGrid(); needsPathGridUpdate = false; }
        if (needsRegionGridUpdate) { updateRegionGrid(); needsRegionGridUpdate = false; }
        if (typeof _ensureLosObstacleSAT === "function") _ensureLosObstacleSAT();

        const snapPathBlocked = new Uint8Array(MAP_CELLS);
        const snapClearClamp = new Uint8Array(MAP_CELLS);
        const snapReachRed = new Uint8Array(MAP_CELLS);
        const snapSat = (typeof _losObstacleSAT !== "undefined") ? new Int32Array(_losObstacleSAT) : null;
        for (let i = 0; i < MAP_CELLS; i++) {
            const pg = pathGrid[i];
            snapPathBlocked[i] = pg ? (pg.isOpenGate ? 2 : (pg.isWall ? 3 : 1)) : 0;
            snapClearClamp[i] = clearanceGrid[i] > 2 ? 2 : clearanceGrid[i];
            snapReachRed[i] = isRegionReachableForFaction(regionGrid[i], "red") ? 1 : 0;
        }

        _origUpdatePathGrid();
        updateRegionGrid();
        if (typeof rebuildBuildingGrid === "function") rebuildBuildingGrid();
        if (typeof _losSATPathVer !== "undefined") _losSATPathVer = -1;
        if (typeof _ensureLosObstacleSAT === "function") _ensureLosObstacleSAT();
        needsPathGridUpdate = false;
        needsRegionGridUpdate = false;

        let pathDiffs = 0, clearDiffs = 0, reachDiffs = 0, satDiffs = 0;
        for (let i = 0; i < MAP_CELLS; i++) {
            const pg = pathGrid[i];
            const bNow = pg ? (pg.isOpenGate ? 2 : (pg.isWall ? 3 : 1)) : 0;
            const cNow = clearanceGrid[i] > 2 ? 2 : clearanceGrid[i];
            const rNow = isRegionReachableForFaction(regionGrid[i], "red") ? 1 : 0;
            if (bNow !== snapPathBlocked[i]) pathDiffs++;
            if (cNow !== snapClearClamp[i]) clearDiffs++;
            if (rNow !== snapReachRed[i]) reachDiffs++;
        }
        if (snapSat && typeof _losObstacleSAT !== "undefined") {
            for (let i = 0; i < _losObstacleSAT.length; i++) {
                if (_losObstacleSAT[i] !== snapSat[i]) satDiffs++;
            }
        }
        return { pathDiffs, clearDiffs, reachDiffs, satDiffs };
    };

    // =========================================================================
    // PART 2: TOPOLOGY — CLUSTERS, CHAMFER DEPTH & LOCAL BLOCKER DAG
    // =========================================================================
    function mkFactionState() {
        return {
            dirty: true,
            clusters: [],
            info: new Map(),
            resTick: -1,
            reserved: new Map(),
            clusterUnbuilt: new Map(),
            clusterCommitted: new Map(),
            clusterDeliverers: new Map(),
            clusterActiveWorkers: new Map(),
            unbuiltByMat: { stone: 0, wood: 0 },
            committedByMat: { stone: 0, wood: 0 },
            totalUnbuiltStone: 0,
            totalCommittedStone: 0,
            unboundReturners: [],
            lockedTileCount: 0,
            lastScanTick: -1,
            prioDeficitTick: -1,
            prioDeficit: 0
        };
    }
    const ST = { red: mkFactionState(), blue: mkFactionState() };

    function _hasStockForMat(f, mat) {
        if (!isEconomyFaction(f)) return true;
        const fRes = getFactionResources(f);
        return ((fRes && fRes[mat]) || 0) > 0;
    }

    function _actionableUncommittedDemand(f, st, onlyMat) {
        let sum = 0;
        if (onlyMat) {
            if (_hasStockForMat(f, onlyMat)) {
                sum += Math.max(0, (st.unbuiltByMat[onlyMat] || 0) - (st.committedByMat[onlyMat] || 0));
            }
            return sum;
        }
        const mats = ["stone", "wood"];
        for (let i = 0; i < mats.length; i++) {
            const m = mats[i];
            if (_hasStockForMat(f, m)) {
                sum += Math.max(0, (st.unbuiltByMat[m] || 0) - (st.committedByMat[m] || 0));
            }
        }
        return sum;
    }

    function _clearV2PeasantState(u, fOpt) {
        if (!u) return;
        const hadV2 = !!(u._v2Ticket || u._v2Unbound || u._v2WallWorker || u._v2WaitingUnlock || u._v2ManualTarget);
        u._v2Ticket = null;
        u._v2Unbound = false;
        u._v2WallWorker = false;
        u._v2WaitingUnlock = false;
        u._v2WaitTicks = 0;
        u._v2LastWaitUnbuilt = undefined;
        u._v2ManualTarget = null;
        if (hadV2) {
            const fk = fkey(fOpt || u.faction);
            if (ST[fk]) ST[fk].resTick = -1;
        }
    }

    const WORKSHOP_TYPES_SET = new Set([
        "poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms",
        "tailor", "armorer", "stables", "bakery", "brewery", "carpenter",
        "jeweler", "whitesmith"
    ]);
    const FARMER_STATES = new Set(["farming", "farmer_walking_to_farm", "farmer_walking_to_keep"]);
    const WOODCUTTER_STATES = new Set(["woodcutter_walking_to_tree", "chopping", "woodcutter_walking_to_hut", "woodcutter_processing", "woodcutter_delivering", "woodcutter_waiting_for_tree"]);
    const MINER_STATES = new Set(["miner", "mining", "miner_delivering", "miner_returning"]);
    const SHOP_WORKER_STATES = new Set(["shop_worker", "worker_fetching", "worker_returning_to_shop", "worker_crafting", "worker_delivering_item"]);
    const LOADHOUSE_STATES = new Set(["loadhouse_worker", "loadhouse_fetching_horse", "wagon_delivering", "loadhouse_peasant_delivering"]);

    function _refreshPriorityDeficit(f) {
        const st = ST[f];
        if (st.prioDeficitTick === simTick) return st.prioDeficit;
        st.prioDeficitTick = simTick;

        let needed = 0;
        const sq = (typeof soldierTrainingQueue !== "undefined" && soldierTrainingQueue[f]) ? soldierTrainingQueue[f] : null;
        if (sq && sq.length > 0) {
            for (let i = 0; i < sq.length; i++) {
                const b = getEntityById(sq[i].barracksId);
                if (b && b.state !== "dead") needed++;
            }
        }
        const sieq = (typeof siegeTrainingQueue !== "undefined" && siegeTrainingQueue[f]) ? siegeTrainingQueue[f] : null;
        if (sieq && sieq.length > 0) {
            for (let i = 0; i < sieq.length; i++) {
                const ord = sieq[i];
                const b = getEntityById(ord.shopId);
                if (b && b.state !== "dead") {
                    needed += Math.max(0, (ord.peasantsNeeded || 0) - (ord.peasantsDispatched || 0));
                }
            }
        }

        const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
        const plannedSrc = gsc ? gsc.plannedBuildings : entities;
        const unitSrc = (window.__activeUnits && gsc) ? window.__activeUnits : entities;

        let freeNonWall = 0;
        const carriedByBldg = new Map();
        const econAssignedByBldg = new Map();
        for (let i = 0; i < unitSrc.length; i++) {
            const p = unitSrc[i];
            if (p.type !== "peasant" || p.faction !== f || p.isDead || p.state === "dead") continue;
            const ps = p.state;
            if (ps === "idle" || ps === "wander" || ps === "going_home" || ps === "repairing") {
                freeNonWall++;
            } else if ((ps === "constructing_fetching" || ps === "constructing_delivering") && p.workerBuilding && !isFortOrTile(p.workerBuilding.type)) {
                carriedByBldg.set(p.workerBuilding, (carriedByBldg.get(p.workerBuilding) || 0) + (p.payloadAmount || 0) + (p.intendedFetchAmount || 0));
            } else if (p.workerBuilding) {
                const wb = p.workerBuilding;
                if (
                    (wb.type === "farm" && FARMER_STATES.has(ps)) ||
                    (wb.type === "woodcutter" && WOODCUTTER_STATES.has(ps)) ||
                    (wb.type === "mine" && MINER_STATES.has(ps)) ||
                    (WORKSHOP_TYPES_SET.has(wb.type) && SHOP_WORKER_STATES.has(ps)) ||
                    (wb.type === "loadhouse" && LOADHOUSE_STATES.has(ps))
                ) {
                    econAssignedByBldg.set(wb, (econAssignedByBldg.get(wb) || 0) + 1);
                }
            }
        }

        for (let i = 0; i < plannedSrc.length; i++) {
            const e = plannedSrc[i];
            if (e.faction !== f || !e.isPlanned || e.state === "dead" || e.isUnreachable || e.isZzz || isFortOrTile(e.type)) continue;
            const rem = needOf(e) - (carriedByBldg.get(e) || 0);
            if (rem > 0) {
                if (_hasStockForMat(f, matOf(e))) needed += Math.ceil(rem / CARRY_CAP);
            } else if (e.resourcesNeededTotal === 0 && e.constructionProgress < 1.0 && !(carriedByBldg.get(e) > 0)) {
                needed += 1;
            }
        }

        const econSrc = gsc ? gsc.econBuildings : entities;
        const hasTrees = gsc ? (gsc.trees.length > 0) : true;
        for (let i = 0; i < econSrc.length; i++) {
            const b = econSrc[i];
            if (b.faction !== f || b.isPlanned || b.state === "dead" || b.isDead || b.isUnreachable || b.isZzz) continue;
            let cap = 0;
            if (b.type === "farm") cap = 1;
            else if (b.type === "woodcutter") cap = hasTrees ? 1 : 0;
            else if (b.type === "mine") cap = 3;
            else if (WORKSHOP_TYPES_SET.has(b.type)) cap = 1;
            else if (b.type === "loadhouse") cap = 1;
            if (cap > 0) {
                const have = econAssignedByBldg.get(b) || 0;
                if (have < cap) needed += (cap - have);
            }
        }

        st.prioDeficit = Math.max(0, needed - freeNonWall);
        return st.prioDeficit;
    }

    function _takeHigherPriorityYieldSlot(f) {
        const deficit = _refreshPriorityDeficit(f);
        if (deficit > 0) {
            ST[f].prioDeficit--;
            window.__v2PerfStats.priorityYields++;
            return true;
        }
        return false;
    }

    let _completing = false;
    function invalidatePlannedWallsCache(faction) {
        if (_completing) return;
        if (faction === "red" || faction === "blue") ST[faction].dirty = true;
        else { ST.red.dirty = true; ST.blue.dirty = true; }
    }
    window.invalidatePlannedWallsCache = invalidatePlannedWallsCache;

    let _cellOwner = new Int32Array(MAP_CELLS).fill(-1);
    let _cellDist = new Int32Array(MAP_CELLS).fill(0x3fffffff);
    let _unresGrid = new Uint16Array(MAP_CELLS);
    const _touchedCells = [];
    const _unresTouched = [];
    const _distTouched = [];

    window.reallocateWallConstructionGrids = function() {
        _localBfsStamp = new Uint32Array(MAP_CELLS);
        _localBfsGen = 0;
        _recentStamps.length = 0;
        _cellOwner = new Int32Array(MAP_CELLS).fill(-1);
        _cellDist = new Int32Array(MAP_CELLS).fill(0x3fffffff);
        _unresGrid = new Uint16Array(MAP_CELLS);
        _touchedCells.length = 0;
        _unresTouched.length = 0;
        _distTouched.length = 0;
        _batchedWallNeighborPts.length = 0;
        _batchedWallNeighborSeen.clear();
        _pendingBotFlowfieldRefresh = false;
        if (ST && ST.red) ST.red.dirty = true;
        if (ST && ST.blue) ST.blue.dirty = true;
    };

    const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const N8 = [[1, 0, 3], [-1, 0, 3], [0, 1, 3], [0, -1, 3], [1, 1, 4], [1, -1, 4], [-1, 1, 4], [-1, -1, 4]];

    function _stampCells(e, idx) {
        const cells = [];
        const put = (gx, gz) => {
            if (gx < 0 || gx >= MAP_WIDTH || gz < 0 || gz >= MAP_HEIGHT) return;
            const c = gz * MAP_WIDTH + gx;
            if (_cellOwner[c] === -1) _touchedCells.push(c);
            _cellOwner[c] = idx;
            cells.push(c);
        };
        if (e.type === "tower" && Array.isArray(e.footprint) && e.footprint.length > 0) {
            for (let i = 0; i < e.footprint.length; i++) {
                put(Math.round(e.footprint[i].x) + MAP_HALF_W, Math.round(e.footprint[i].z) + MAP_HALF_H);
            }
            return cells;
        }
        const hw = (e.dimX !== undefined ? e.dimX : (e.radius || 0.5) * 2) / 2;
        const hd = (e.dimZ !== undefined ? e.dimZ : (e.radius || 0.5) * 2) / 2;
        const x0 = Math.round(e.x - hw + 0.49), x1 = Math.round(e.x + hw - 0.49);
        const z0 = Math.round(e.z - hd + 0.49), z1 = Math.round(e.z + hd - 0.49);
        for (let z = z0; z <= z1; z++) {
            for (let x = x0; x <= x1; x++) put(x + MAP_HALF_W, z + MAP_HALF_H);
        }
        return cells;
    }

    function _clearStamps() {
        for (let i = 0; i < _touchedCells.length; i++) _cellOwner[_touchedCells[i]] = -1;
        _touchedCells.length = 0;
    }

    function _isGroundOpenCell(c) {
        const pg = pathGrid[c];
        if (!pg) return true;
        if (pg.isOpenGate) return true;
        if (pg.length === 0 || pg.isBuilding) return false;
        const gy = getTerrainHeightInt((c % MAP_WIDTH) - MAP_HALF_W, ((c / MAP_WIDTH) | 0) - MAP_HALF_H);
        for (let i = 0; i < pg.length; i++) {
            if (Math.abs(pg[i] - gy) < 1.0) return true;
        }
        return false;
    }

    function _rebuildTopology(f) {
        const st = ST[f];
        st.dirty = false;
        st.clusters.length = 0;
        st.info.clear();
        st.resTick = -1;

        const src = (window.__gameStateCache && window.__gameStateCache._tick === simTick && window.__gameStateCache.plannedBuildings)
            ? window.__gameStateCache.plannedBuildings
            : entities;
        const all = [];
        for (let i = 0; i < src.length; i++) {
            const e = src[i];
            if (e.faction === f && e.isPlanned && e.state !== "dead" && !e.isUnreachable && !e.isZzz && isFort(e.type)) {
                all.push(e);
            }
        }
        if (all.length === 0) return;

        all.sort((a, b) => a.id - b.id);
        _clearStamps();
        const cells = new Array(all.length);
        for (let i = 0; i < all.length; i++) cells[i] = _stampCells(all[i], i);

        const keep = getKeep(f);
        const clusterOf = new Int32Array(all.length).fill(-1);

        for (let i = 0; i < all.length; i++) {
            if (clusterOf[i] !== -1) continue;
            const cid = st.clusters.length;
            const mat = matOf(all[i]);
            const q = [i];
            clusterOf[i] = cid;
            const members = [];
            let minCmd = Infinity;
            for (let qi = 0; qi < q.length; qi++) {
                const k = q[qi];
                members.push(k);
                const cmd = all[k].commandIndex || 0;
                if (cmd < minCmd) minCmd = cmd;
                const kc = cells[k];
                for (let ci = 0; ci < kc.length; ci++) {
                    const c = kc[ci];
                    const cx = c % MAP_WIDTH, cz = (c / MAP_WIDTH) | 0;
                    for (let dz = -1; dz <= 1; dz++) {
                        const nz = cz + dz;
                        if (nz < 0 || nz >= MAP_HEIGHT) continue;
                        const row = nz * MAP_WIDTH;
                        for (let dx = -1; dx <= 1; dx++) {
                            if (dx === 0 && dz === 0) continue;
                            const nx = cx + dx;
                            if (nx < 0 || nx >= MAP_WIDTH) continue;
                            const o = _cellOwner[row + nx];
                            if (o >= 0 && clusterOf[o] === -1 && matOf(all[o]) === mat) {
                                clusterOf[o] = cid;
                                q.push(o);
                            }
                        }
                    }
                }
            }
            const cellMap = new Map();
            for (let mi = 0; mi < members.length; mi++) {
                const mk = members[mi];
                const me = all[mk];
                const mc = cells[mk];
                for (let cii = 0; cii < mc.length; cii++) cellMap.set(mc[cii], me);
            }
            st.clusters.push({
                id: cid,
                material: mat,
                minCmd,
                firstId: all[members[0]].id,
                ents: members.map(k => all[k]),
                idx: members,
                _cellMap: cellMap
            });
        }

        const depthOf = new Float32Array(all.length);
        for (let ci = 0; ci < st.clusters.length; ci++) {
            const cl = st.clusters[ci];
            const buckets = [];
            const push = (d, c) => {
                while (buckets.length <= d) buckets.push([]);
                buckets[d].push(c);
            };
            const isBody = (o) => o >= 0 && clusterOf[o] === cl.id && all[o].type !== "gatehouse";
            let seeded = 0;

            for (let mi = 0; mi < cl.idx.length; mi++) {
                const k = cl.idx[mi];
                const e = all[k];
                if (e.type === "gatehouse") continue;
                const tkx = keep ? keep.x - e.x : 0;
                const tkz = keep ? keep.z - e.z : 0;
                const tkl = Math.hypot(tkx, tkz);
                const kc = cells[k];
                for (let cii = 0; cii < kc.length; cii++) {
                    const c = kc[cii];
                    const cx = c % MAP_WIDTH, cz = (c / MAP_WIDTH) | 0;
                    let isSeed = false;
                    for (let d = 0; d < 4; d++) {
                        const dx = N4[d][0], dz = N4[d][1];
                        const nx = cx + dx, nz = cz + dz;
                        if (nx < 0 || nx >= MAP_WIDTH || nz < 0 || nz >= MAP_HEIGHT) continue;
                        const n = nz * MAP_WIDTH + nx;
                        const o = _cellOwner[n];
                        const open = (o === -1 || (o >= 0 && all[o].type === "gatehouse")) && _isGroundOpenCell(n);
                        if (!open) continue;
                        if (tkl < 1.0 || (dx * tkx + dz * tkz) > 0.05 * tkl) {
                            isSeed = true;
                            break;
                        }
                    }
                    if (isSeed) {
                        if (_cellDist[c] === 0x3fffffff) _distTouched.push(c);
                        _cellDist[c] = 0;
                        push(0, c);
                        seeded++;
                    }
                }
            }

            if (seeded === 0) {
                let bestCell = -1, bestDist = Infinity;
                for (let mi = 0; mi < cl.idx.length; mi++) {
                    const k = cl.idx[mi];
                    if (all[k].type === "gatehouse") continue;
                    for (let cii = 0; cii < cells[k].length; cii++) {
                        const c = cells[k][cii];
                        const d = keep ? Math.hypot((c % MAP_WIDTH) - MAP_HALF_W - keep.x, ((c / MAP_WIDTH) | 0) - MAP_HALF_H - keep.z) : 0;
                        if (d < bestDist) { bestDist = d; bestCell = c; }
                    }
                }
                if (bestCell >= 0) {
                    if (_cellDist[bestCell] === 0x3fffffff) _distTouched.push(bestCell);
                    _cellDist[bestCell] = 0;
                    push(0, bestCell);
                }
            }

            for (let d = 0; d < buckets.length; d++) {
                const bk = buckets[d];
                if (!bk) continue;
                for (let bi = 0; bi < bk.length; bi++) {
                    const c = bk[bi];
                    if (_cellDist[c] !== d) continue;
                    const cx = c % MAP_WIDTH, cz = (c / MAP_WIDTH) | 0;
                    for (let dir = 0; dir < 8; dir++) {
                        const nx = cx + N8[dir][0], nz = cz + N8[dir][1];
                        if (nx < 0 || nx >= MAP_WIDTH || nz < 0 || nz >= MAP_HEIGHT) continue;
                        const n = nz * MAP_WIDTH + nx;
                        if (!isBody(_cellOwner[n])) continue;
                        const nd = d + N8[dir][2];
                        if (nd < _cellDist[n]) {
                            if (_cellDist[n] === 0x3fffffff) _distTouched.push(n);
                            _cellDist[n] = nd;
                            push(nd, n);
                        }
                    }
                }
            }

            for (let mi = 0; mi < cl.idx.length; mi++) {
                const k = cl.idx[mi];
                if (all[k].type === "gatehouse") {
                    depthOf[k] = 999.0;
                    continue;
                }
                let m = 0x3fffffff;
                for (let cii = 0; cii < cells[k].length; cii++) {
                    const cd = _cellDist[cells[k][cii]];
                    if (cd < m) m = cd;
                }
                depthOf[k] = m === 0x3fffffff ? 0 : (m / 3.0);
            }
        }
        for (let i = 0; i < _distTouched.length; i++) _cellDist[_distTouched[i]] = 0x3fffffff;
        _distTouched.length = 0;

        for (let i = 0; i < all.length; i++) {
            st.info.set(all[i], {
                cluster: st.clusters[clusterOf[i]],
                depth: depthOf[i],
                cat: intraCatOf(all[i]),
                blockerCount: 0,
                blocks: [],
                blockers: [],
                done: false
            });
        }

        const stamp = new Int32Array(all.length).fill(-1);
        for (let ci = 0; ci < st.clusters.length; ci++) {
            const cl = st.clusters[ci];
            let maxExtraR = 0;
            for (let ei = 0; ei < cl.ents.length; ei++) {
                const er = extraRadOf(cl.ents[ei]);
                if (er > maxExtraR) maxExtraR = er;
            }
            for (let mi = 0; mi < cl.idx.length; mi++) {
                const k = cl.idx[mi];
                const U = all[k];
                if (U.type === "gatehouse") continue;
                const dU = depthOf[k];
                if (dU < DEPTH_BLOCK_GAP) continue;
                const span = Math.ceil(LATERAL_BLOCK_HORIZON + extraRadOf(U) + maxExtraR);
                const ux = Math.round(U.x) + MAP_HALF_W, uz = Math.round(U.z) + MAP_HALF_H;
                const uInfo = st.info.get(U);

                for (let gz = uz - span; gz <= uz + span; gz++) {
                    if (gz < 0 || gz >= MAP_HEIGHT) continue;
                    const row = gz * MAP_WIDTH;
                    for (let gx = ux - span; gx <= ux + span; gx++) {
                        if (gx < 0 || gx >= MAP_WIDTH) continue;
                        const o = _cellOwner[row + gx];
                        if (o < 0 || o === k || stamp[o] === k || clusterOf[o] !== cl.id) continue;
                        stamp[o] = k;
                        const T = all[o];
                        if (T.type === "gatehouse") continue;
                        if (depthOf[o] > dU - DEPTH_BLOCK_GAP) continue;
                        if (Math.hypot(T.x - U.x, T.z - U.z) - extraRadOf(U) - extraRadOf(T) > LATERAL_BLOCK_HORIZON) continue;
                        const tInfo = st.info.get(T);
                        uInfo.blocks.push(T);
                        tInfo.blockers.push(U);
                        tInfo.blockerCount++;
                    }
                }
            }
        }

        _clearStamps();
        st.clusters.sort((a, b) => (a.minCmd - b.minCmd) || (a.firstId - b.firstId));

        const unitSrc = entities;
        for (let i = 0; i < unitSrc.length; i++) {
            const p = unitSrc[i];
            if (p.type === "peasant" && p.faction === f && p._v2Ticket && p._v2Ticket.allocs.length > 0) {
                for (let ai = 0; ai < p._v2Ticket.allocs.length; ai++) {
                    const inf = st.info.get(p._v2Ticket.allocs[ai].e);
                    if (inf) {
                        p._v2Ticket.cluster = inf.cluster;
                        p._v2Ticket.clusterId = inf.cluster.id;
                        break;
                    }
                }
            }
        }
    }

    function _ensureTopology(f) {
        const st = ST[f];
        if (!st.dirty && st.lastScanTick !== simTick && (simTick % 20) === 0) {
            st.lastScanTick = simTick;
            const src = (window.__gameStateCache && window.__gameStateCache._tick === simTick && window.__gameStateCache.plannedBuildings)
                ? window.__gameStateCache.plannedBuildings
                : entities;
            for (let i = 0; i < src.length; i++) {
                const e = src[i];
                if (e.faction === f && e.isPlanned && e.state !== "dead" && !e.isUnreachable && !e.isZzz && isFort(e.type) && !st.info.has(e)) {
                    st.dirty = true;
                    break;
                }
            }
        }
        if (st.dirty) _rebuildTopology(f);
        return st;
    }

    function _flushBatchedWallNeighbors() {
        if (_batchedWallNeighborPts.length === 0) return;
        const pts = _batchedWallNeighborPts.slice();
        _batchedWallNeighborPts.length = 0;
        _batchedWallNeighborSeen.clear();
        window.__v2PerfStats.coalescedNeighborFlushes++;
        updateWallNeighborsAround(pts);
    }

    completeBuilding = function(b) {
        _completing = true;
        try {
            if (b && isFort(b.type)) {
                const st = ST[fkey(b.faction)];
                const inf = st.info.get(b);
                if (inf && !inf.done) {
                    inf.done = true;
                    for (let i = 0; i < inf.blocks.length; i++) {
                        const ti = st.info.get(inf.blocks[i]);
                        if (ti && ti.blockerCount > 0) ti.blockerCount--;
                    }
                }
                st.resTick = -1;
            }

            const hadReplaces = !!(b.replacesEntityId || (b.replacesEntityIds && b.replacesEntityIds.length > 0));
            const wasGridDirty = buildingGridDirty;

            if (b.replacesEntityId) {
                const oldE = getEntityById(b.replacesEntityId);
                if (oldE) {
                    const rType = oldE.material || ((oldE.type === "wall_column" || oldE.type === "gatehouse" || oldE.type === "wall_ramp") ? "stone" : "wood");
                    const refund = oldE.resourcesNeededTotal ? Math.floor(oldE.resourcesNeededTotal / 2) : 0;
                    if (isEconomyFaction(oldE.faction)) getFactionResources(oldE.faction)[rType] += refund;
                    triggerDeath(oldE, null);
                }
            }
            if (b.replacesEntityIds) {
                for (let i = 0; i < b.replacesEntityIds.length; i++) {
                    const oldE = getEntityById(b.replacesEntityIds[i]);
                    if (oldE) {
                        const rType = oldE.material || ((oldE.type === "wall_column" || oldE.type === "gatehouse" || oldE.type === "wall_ramp") ? "stone" : "wood");
                        const refund = oldE.resourcesNeededTotal ? Math.floor(oldE.resourcesNeededTotal / 2) : 0;
                        if (isEconomyFaction(oldE.faction)) getFactionResources(oldE.faction)[rType] += refund;
                        triggerDeath(oldE, null);
                    }
                }
            }

            b.health = b.maxHealth;
            b.constructionProgress = 1.0;

            consumeBlueprintResources(b);
            b.isPlanned = false;
            window.minimapBgDirty = true;
            invalidatePlannedWallsCache(b.faction);

            if (b.type === "tower" && b.childTiles) {
                for (let i = 0; i < b.childTiles.length; i++) {
                    const tile = getEntityById(b.childTiles[i]);
                    if (tile) {
                        tile.isPlanned = false;
                        tile._staticQueued = false;
                        enqueuePendingStaticEntity(tile);
                    }
                }
            }

            let satPreserved = false;
            if (!hadReplaces && b.type === "wall_column" && !b.isRamp) {
                satPreserved = !!_tryIncrementalWallGridUpdate(b);
            } else {
                window.__v2PerfStats.fullPathGridFallbacks++;
                needsPathGridUpdate = true;
                needsRegionGridUpdate = true;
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
                if (typeof enqueuePendingStaticEntity === "function") {
                    b._staticQueued = false;
                    enqueuePendingStaticEntity(b);
                }
                if (_batchDeliverDepth > 0) {
                    const key = `${b.x},${b.z}`;
                    if (!_batchedWallNeighborSeen.has(key)) {
                        _batchedWallNeighborSeen.add(key);
                        _batchedWallNeighborPts.push({ x: b.x, z: b.z });
                    }
                } else {
                    updateWallNeighborsAround([{ x: b.x, z: b.z }]);
                }
            } else if (b.mesh) {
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

            if (hadReplaces || wasGridDirty) {
                buildingGridDirty = true;
            } else {
                window.__raycastStructuresDirty = true;
                window.__buildingGridVersion = (window.__buildingGridVersion || 0) + 1;
                if (satPreserved && typeof _losSATPathVer !== "undefined") {
                    _losSATPathVer = window.__pathGridVersion || 0;
                    _losSATBldgVer = window.__buildingGridVersion || 0;
                    window.__v2PerfStats.satSyncSkips++;
                }
            }

            showStatusLog(b.faction.toUpperCase() + " " + b.type + " constructed!");
            if (typeof playSfxAt === "function") playSfxAt("build_complete", b.x, b.z);
            updateUI();
        } finally {
            _completing = false;
        }
    };
    window.completeBuilding = completeBuilding;

    // =========================================================================
    // PART 3: LIVE RESERVATIONS, PER-CLUSTER COMMITTED CARRY & RETURNERS
    // =========================================================================
    function _refreshReservations(f, force) {
        const st = _ensureTopology(f);
        if (!force && st.resTick === simTick) return st.reserved;

        const res = new Map();
        const clUnbuilt = new Map();
        const clCommitted = new Map();
        const clDeliverers = new Map();
        const clActiveWorkers = new Map();
        const unbuiltByMat = { stone: 0, wood: 0 };
        const committedByMat = { stone: 0, wood: 0 };
        let totalUnbuilt = 0;
        let totalCommitted = 0;
        let lockedCount = 0;
        const unboundList = [];

        for (let ci = 0; ci < st.clusters.length; ci++) {
            const cl = st.clusters[ci];
            const cm = cl.material || "stone";
            let sumU = 0;
            for (let ei = 0; ei < cl.ents.length; ei++) {
                const e = cl.ents[ei];
                if (!e.isPlanned || e.state === "dead" || e.isUnreachable || e.isZzz) continue;
                const n = needOf(e);
                if (n <= 0) continue;
                sumU += n;
                const inf = st.info.get(e);
                if (inf && inf.blockerCount > 0) lockedCount++;
            }
            clUnbuilt.set(cl, sumU);
            clCommitted.set(cl, 0);
            clDeliverers.set(cl, 0);
            clActiveWorkers.set(cl, 0);
            unbuiltByMat[cm] = (unbuiltByMat[cm] || 0) + sumU;
            totalUnbuilt += sumU;
        }

        const unitSrc = (window.__activeUnits && window.__gameStateCache && window.__gameStateCache._tick === simTick)
            ? window.__activeUnits
            : entities;

        for (let i = 0; i < unitSrc.length; i++) {
            const p = unitSrc[i];
            if (p.type !== "peasant" || p.faction !== f || p.isDead || p.state === "dead") continue;
            if (p.state !== "constructing_fetching" && p.state !== "constructing_delivering") continue;
            if (p._v2Unbound) {
                unboundList.push(p);
                if (p.payloadAmount > 0) {
                    const pm = p.payloadResource || (p.workerBuilding ? matOf(p.workerBuilding) : "stone");
                    committedByMat[pm] = (committedByMat[pm] || 0) + p.payloadAmount;
                    totalCommitted += p.payloadAmount;
                }
                continue;
            }
            if (!p._v2Ticket) continue;
            let cap = (p.payloadAmount || 0) + (p.intendedFetchAmount || 0);
            if (cap <= 0) continue;

            const cl = p._v2Ticket.cluster;
            let hasNowUnlocked = !p._v2WaitingUnlock;
            if (!hasNowUnlocked && p._v2Ticket.allocs) {
                for (let uai = 0; uai < p._v2Ticket.allocs.length; uai++) {
                    const ua = p._v2Ticket.allocs[uai];
                    if (ua.amt > 0 && _isCurrentlyUnlocked(ua.e, st.info.get(ua.e))) {
                        hasNowUnlocked = true;
                        break;
                    }
                }
            }
            if (cl && hasNowUnlocked) {
                clActiveWorkers.set(cl, (clActiveWorkers.get(cl) || 0) + 1);
            }
            if (p.state === "constructing_delivering" && (p.payloadAmount || 0) > 0 && cl && hasNowUnlocked) {
                clDeliverers.set(cl, (clDeliverers.get(cl) || 0) + 1);
            }

            let ticketUsed = 0;
            const allocs = p._v2Ticket.allocs;
            for (let ai = 0; ai < allocs.length && cap > 0; ai++) {
                const a = allocs[ai];
                const e = a.e;
                if (a.amt <= 0 || !e.isPlanned || e.state === "dead" || e.isUnreachable || e.isZzz) continue;
                const avail = needOf(e) - (res.get(e) || 0);
                if (avail <= 0) continue;
                const take = Math.min(cap, a.amt, avail);
                if (take > 0) {
                    res.set(e, (res.get(e) || 0) + take);
                    cap -= take;
                    ticketUsed += take;
                    const eInf = st.info.get(e);
                    const eCl = eInf ? eInf.cluster : cl;
                    const em = (eCl && eCl.material) || matOf(e);
                    if (eCl) clCommitted.set(eCl, (clCommitted.get(eCl) || 0) + take);
                    committedByMat[em] = (committedByMat[em] || 0) + take;
                }
            }
            if (cap > 0 && cl && clUnbuilt.has(cl)) {
                const clRem = Math.max(0, (clUnbuilt.get(cl) || 0) - (clCommitted.get(cl) || 0));
                const extraCommit = Math.min(cap, clRem);
                const cm = cl.material || "stone";
                clCommitted.set(cl, (clCommitted.get(cl) || 0) + extraCommit);
                committedByMat[cm] = (committedByMat[cm] || 0) + extraCommit;
                ticketUsed += extraCommit;
            }
            totalCommitted += ticketUsed;
        }

        st.reserved = res;
        st.clusterUnbuilt = clUnbuilt;
        st.clusterCommitted = clCommitted;
        st.clusterDeliverers = clDeliverers;
        st.clusterActiveWorkers = clActiveWorkers;
        st.unbuiltByMat = unbuiltByMat;
        st.committedByMat = committedByMat;
        st.totalUnbuiltStone = totalUnbuilt;
        st.totalCommittedStone = totalCommitted;
        st.unboundReturners = unboundList;
        st.lockedTileCount = lockedCount;
        st.resTick = simTick;
        return res;
    }

    window.buildCarriedMap = function(faction) {
        return _refreshReservations(fkey(faction), false);
    };

    function _isBaseUsable(e, inf) {
        return !!(inf && e.isPlanned && e.state !== "dead" && !e.isUnreachable && !e.isZzz && needOf(e) > 0);
    }

    function _isCurrentlyUnlocked(e, inf) {
        return _isBaseUsable(e, inf) && inf.blockerCount <= 0;
    }

    function _areAllBlockersReserved(inf, res) {
        for (let bi = 0; bi < inf.blockers.length; bi++) {
            const blk = inf.blockers[bi];
            if (blk.isPlanned && blk.state !== "dead" && !blk.isUnreachable && !blk.isZzz && (needOf(blk) - (res.get(blk) || 0) > 0)) {
                return false;
            }
        }
        return true;
    }

    function _isPipelineUnlocked(e, inf, res) {
        if (!_isBaseUsable(e, inf)) return false;
        if (inf.blockerCount <= 0) return true;
        return _areAllBlockersReserved(inf, res);
    }

    // =========================================================================
    // PART 4: 2D UMBRELLA PATCH TICKET FORMATION + DYNAMIC PASS-2 SPAN
    // =========================================================================
    function _keepDeparturePoint(p, keep) {
        const dx = p.x - keep.x, dz = p.z - keep.z;
        const d = Math.hypot(dx, dz);
        if (d <= 5.6) return { x: p.x, z: p.z };
        if (d < 1e-4) return { x: keep.x + 5.5, z: keep.z };
        return { x: keep.x + (dx / d) * 5.5, z: keep.z + (dz / d) * 5.5 };
    }

    function _buildTicketInCluster(f, cl, A, maxAmt, res, keep, opts) {
        const st = ST[f];
        const localRadiusLimit = (opts && opts.localRadius) || 0;
        const fromKeep = !(opts && opts.onSiteContinuation);

        let seed = null;
        let bestCat = -1;
        let bestScore = Infinity;

        if (opts && opts.preferSeed) {
            const ps = opts.preferSeed;
            const psInf = st.info.get(ps);
            if (_isCurrentlyUnlocked(ps, psInf) && (needOf(ps) - (res.get(ps) || 0) > 0)) {
                seed = ps;
                bestCat = psInf.cat;
            }
        }

        // Pre-stamp unlocked unreserved stone into O(1) map scratch grid so isolated-crumb detection is O(1) even on 2,580-tile rings!
        const checkCrumbs = !seed && fromKeep && maxAmt >= 12;
        if (checkCrumbs) {
            for (let i = 0; i < cl.ents.length; i++) {
                const e = cl.ents[i];
                const inf = st.info.get(e);
                if (!_isCurrentlyUnlocked(e, inf)) continue;
                const u = needOf(e) - (res.get(e) || 0);
                if (u <= 0) continue;
                const gx = Math.round(e.x) + MAP_HALF_W, gz = Math.round(e.z) + MAP_HALF_H;
                if (gx >= 0 && gx < MAP_WIDTH && gz >= 0 && gz < MAP_HEIGHT) {
                    const cIdx = gz * MAP_WIDTH + gx;
                    if (_unresGrid[cIdx] === 0) _unresTouched.push(cIdx);
                    _unresGrid[cIdx] += u;
                }
            }
        }

        if (!seed) for (let i = 0; i < cl.ents.length; i++) {
            const e = cl.ents[i];
            const inf = st.info.get(e);
            if (!_isCurrentlyUnlocked(e, inf)) continue;
            const unres = needOf(e) - (res.get(e) || 0);
            if (unres <= 0) continue;

            const dA = Math.hypot(e.x - A.x, e.z - A.z);
            if (localRadiusLimit > 0 && dA > localRadiusLimit) continue;

            const cat = inf.cat;
            if (cat < bestCat) continue;

            const r = reachOf(e);
            const travel = Math.max(0, dA - r + REACH_SAFETY_MARGIN);
            const radial = (fromKeep && keep) ? Math.max(0, Math.hypot(e.x - keep.x, e.z - keep.z) - r) * 1.12 : 0;
            const depBonus = (inf.depth < 900 ? inf.depth : 8.0) * 0.55;
            const rampBonus = (cat === 1) ? (e.height || 0) * 0.4 : 0;
            let crumbPenalty = 0;
            if (checkCrumbs && unres <= 4 && cat === 0) {
                const gx = Math.round(e.x) + MAP_HALF_W, gz = Math.round(e.z) + MAP_HALF_H;
                let nearUnres = 0;
                const z0 = Math.max(0, gz - 5), z1 = Math.min(MAP_MAX_Z, gz + 5);
                const x0 = Math.max(0, gx - 5), x1 = Math.min(MAP_MAX_X, gx + 5);
                for (let zz = z0; zz <= z1 && nearUnres < 10; zz++) {
                    const row = zz * MAP_WIDTH;
                    for (let xx = x0; xx <= x1; xx++) {
                        const v = _unresGrid[row + xx];
                        if (v > 0) {
                            nearUnres += v;
                            if (nearUnres >= 10) break;
                        }
                    }
                }
                if (nearUnres <= 4) crumbPenalty = 11.0;
                else if (nearUnres <= 8) crumbPenalty = 5.0;
            }
            const score = travel - radial - depBonus - rampBonus + crumbPenalty;

            if (cat > bestCat || score < bestScore || (score === bestScore && seed && e.id < seed.id)) {
                bestCat = cat;
                bestScore = score;
                seed = e;
            }
        }
        if (checkCrumbs) {
            for (let i = 0; i < _unresTouched.length; i++) _unresGrid[_unresTouched[i]] = 0;
            _unresTouched.length = 0;
        }
        const pipelinedMode = !!(opts && opts.allowPipeline && !seed && fromKeep);
        if (pipelinedMode) {
            for (let i = 0; i < cl.ents.length; i++) {
                const e = cl.ents[i];
                const inf = st.info.get(e);
                if (!_isPipelineUnlocked(e, inf, res)) continue;
                const unres = needOf(e) - (res.get(e) || 0);
                if (unres <= 0) continue;
                const dA = Math.hypot(e.x - A.x, e.z - A.z);
                if (localRadiusLimit > 0 && dA > localRadiusLimit) continue;
                const cat = inf.cat;
                if (cat < bestCat) continue;
                const r = reachOf(e);
                const travel = Math.max(0, dA - r + REACH_SAFETY_MARGIN);
                const depBonus = (inf.depth < 900 ? inf.depth : 8.0) * 4.0;
                const radial = keep ? Math.max(0, Math.hypot(e.x - keep.x, e.z - keep.z) - r) * 0.8 : 0;
                const score = travel - radial - depBonus;
                if (cat > bestCat || score < bestScore || (score === bestScore && seed && e.id < seed.id)) {
                    bestCat = cat;
                    bestScore = score;
                    seed = e;
                }
            }
        }
        if (!seed) return null;

        let ux = seed.x - A.x, uz = seed.z - A.z;
        const ul = Math.hypot(ux, uz);
        if (ul < 1e-6) {
            if (keep) {
                ux = seed.x - keep.x; uz = seed.z - keep.z;
                const kl = Math.hypot(ux, uz);
                if (kl > 1e-6) { ux /= kl; uz /= kl; } else { ux = 1; uz = 0; }
            } else { ux = 1; uz = 0; }
        } else {
            ux /= ul; uz /= ul;
        }

        const effBlockers = new Map();
        const getEffBlockers = (e, inf) => {
            const v = effBlockers.get(e);
            return v !== undefined ? v : inf.blockerCount;
        };

        const allocs = [];
        const allocMap = new Map();
        let budget = maxAmt;

        function claimTile(e, inf, loTrue) {
            const curRes = res.get(e) || 0;
            const totalNeed = needOf(e);
            const unres = totalNeed - curRes;
            if (unres <= 0 || budget <= 0) return 0;
            const amt = Math.min(unres, budget);
            let rec = allocMap.get(e);
            if (rec) {
                rec.amt += amt;
            } else {
                rec = {
                    e,
                    amt,
                    cat: inf.cat,
                    depth: inf.depth,
                    initiallyUnlocked: inf.blockerCount <= 0,
                    loTrue: loTrue !== undefined ? loTrue : 0,
                    inUmbrella: loTrue !== undefined
                };
                allocs.push(rec);
                allocMap.set(e, rec);
            }
            res.set(e, curRes + amt);
            budget -= amt;

            if (rec.amt >= totalNeed && !rec._unblockedDeps) {
                rec._unblockedDeps = true;
                for (let bi = 0; bi < inf.blocks.length; bi++) {
                    const dep = inf.blocks[bi];
                    const depInf = st.info.get(dep);
                    if (!depInf) continue;
                    const prevB = getEffBlockers(dep, depInf);
                    if (prevB > 0) effBlockers.set(dep, prevB - 1);
                }
            }
            return amt;
        }

        const neighborhood = [];
        const maxPatchSpan = 10.5 + extraRadOf(seed);
        for (let i = 0; i < cl.ents.length; i++) {
            const e = cl.ents[i];
            const inf = st.info.get(e);
            if (!_isBaseUsable(e, inf)) continue;
            if (needOf(e) - (res.get(e) || 0) <= 0) continue;
            if (Math.hypot(e.x - seed.x, e.z - seed.z) > maxPatchSpan + extraRadOf(e)) continue;

            const tx = e.x - A.x, tz = e.z - A.z;
            const proj = tx * ux + tz * uz;
            const perp = Math.abs(tx * uz - tz * ux);
            const rSafe = reachOf(e) - REACH_SAFETY_MARGIN;
            if (perp > rSafe) continue;
            const hSafe = Math.sqrt(rSafe * rSafe - perp * perp);
            const rTrue = reachOf(e) - 0.08;
            const hTrue = Math.sqrt(Math.max(0, rTrue * rTrue - perp * perp));
            neighborhood.push({
                e,
                inf,
                lo: Math.max(0, proj - hSafe),
                hi: proj + hSafe,
                loTrue: Math.max(0, proj - hTrue),
                perp
            });
        }

        let sLo = 0, sHi = Infinity;
        for (let i = 0; i < neighborhood.length; i++) {
            const c = neighborhood[i];
            if (c.e === seed) {
                if (claimTile(c.e, c.inf, c.loTrue) > 0) {
                    sLo = c.lo;
                    sHi = c.hi;
                }
                break;
            }
        }
        if (allocs.length === 0) {
            claimTile(seed, st.info.get(seed), undefined);
        }

        while (budget > 0) {
            let bestCand = null;
            let bestCandScore = Infinity;
            for (let i = 0; i < neighborhood.length; i++) {
                const c = neighborhood[i];
                if (getEffBlockers(c.e, c.inf) > 0 && !(pipelinedMode && _areAllBlockersReserved(c.inf, res))) continue;
                if (needOf(c.e) - (res.get(c.e) || 0) <= 0) continue;
                const nLo = Math.max(sLo, c.lo);
                const nHi = Math.min(sHi, c.hi);
                if (nLo > nHi) continue;
                const extraForward = Math.max(0, nLo - sLo);
                const score = -c.inf.cat * 100 - (c.inf.depth < 900 ? c.inf.depth : 10) * 1.8 + extraForward * 1.2 + c.perp * 0.35;
                if (score < bestCandScore || (score === bestCandScore && bestCand && c.e.id < bestCand.e.id)) {
                    bestCandScore = score;
                    bestCand = c;
                }
            }
            if (!bestCand) break;
            if (claimTile(bestCand.e, bestCand.inf, bestCand.loTrue) > 0) {
                sLo = Math.max(sLo, bestCand.lo);
                sHi = Math.min(sHi, bestCand.hi);
            } else {
                break;
            }
        }

        // Pass 2: Adaptive gap bridging!
        // - When remaining demand exceeds available idle workers (workers-scarce regime), bridge wider gaps on distant walls
        //   (up to 22m on a 65m wall) to save entire 130m Keep round-trips and free workers for parallel flanks.
        // - In the final wave when surplus idle workers are available at the Keep, keep patches tight (step <= 4.5m, span <= 7.5m)
        //   so multiple peasants finish scattered pockets in parallel instead of 1 lone straggler walking a 20m arc!
        const standX = A.x + ux * sLo;
        const standZ = A.z + uz * sLo;
        const distKeepToSeed = keep ? Math.hypot(seed.x - keep.x, seed.z - keep.z) : 20.0;
        const clMat = cl.material || "stone";
        const remUncommitted = Math.max(0, (st.unbuiltByMat[clMat] || 0) - (st.committedByMat[clMat] || 0));
        const availWorkers = (opts && opts.availWorkers) ? opts.availWorkers : 1;
        const isFinalWaveSurplus = fromKeep && (availWorkers > 1) && (remUncommitted <= availWorkers * CARRY_CAP);
        const maxStepBridge = !fromKeep ? 8.5 : (isFinalWaveSurplus ? 4.5 : Math.min(22.0, Math.max(6.0, distKeepToSeed * 0.42)));
        const maxTotalSpan = !fromKeep ? 9.2 : (isFinalWaveSurplus ? 7.8 : Math.min(28.0, Math.max(11.0, distKeepToSeed * 0.55)));

        if (budget > 0 && allocs.length > 0) {
            let lastEnt = allocs[allocs.length - 1].e;
            for (let step = 0; step < 32 && budget > 0; step++) {
                let bestNb = null;
                let bestNbInf = null;
                let bestNbScore = Infinity;
                for (let i = 0; i < cl.ents.length; i++) {
                    const e = cl.ents[i];
                    const inf = st.info.get(e);
                    if (!_isBaseUsable(e, inf) || (getEffBlockers(e, inf) > 0 && !(pipelinedMode && _areAllBlockersReserved(inf, res)))) continue;
                    if (needOf(e) - (res.get(e) || 0) <= 0) continue;
                    const stepD = Math.hypot(e.x - lastEnt.x, e.z - lastEnt.z) - extraRadOf(e) - extraRadOf(lastEnt);
                    if (stepD > maxStepBridge) continue;
                    if (Math.hypot(e.x - standX, e.z - standZ) - extraRadOf(e) > maxTotalSpan) continue;
                    const score = stepD - inf.cat * 15 - (inf.depth < 900 ? inf.depth : 10) * 0.25;
                    if (score < bestNbScore || (score === bestNbScore && bestNb && e.id < bestNb.id)) {
                        bestNbScore = score;
                        bestNb = e;
                        bestNbInf = inf;
                    }
                }
                if (!bestNb) break;
                if (claimTile(bestNb, bestNbInf, undefined) <= 0) break;
                lastEnt = bestNb;
            }
        }

        // Pass 3 (Local Co-Worker-Backed Inner Layer Reservation):
        // If budget > 0 when departing from Keep, check locked inner tiles RIGHT BEHIND our claimed patch (<= 5.8m from any
        // claimed tile and <= 8.5m from seed) whose outer blockers are ALL 100% reserved in `res` (by coworkers en route + this ticket).
        if (budget > 0 && fromKeep && allocs.length > 0) {
            const maxSeedImminentSpan = 8.5 + extraRadOf(seed);
            let addedImminent = true;
            while (addedImminent && budget > 0) {
                addedImminent = false;
                let bestIm = null;
                let bestImInf = null;
                let bestImScore = Infinity;
                for (let i = 0; i < cl.ents.length; i++) {
                    const e = cl.ents[i];
                    const inf = st.info.get(e);
                    if (!_isBaseUsable(e, inf)) continue;
                    if (needOf(e) - (res.get(e) || 0) <= 0) continue;
                    const er = extraRadOf(e);
                    const dSeed = Math.hypot(e.x - seed.x, e.z - seed.z) - er;
                    if (dSeed > maxSeedImminentSpan) continue;
                    let minAllocD = Infinity;
                    for (let ai = 0; ai < allocs.length; ai++) {
                        const ae = allocs[ai].e;
                        const d = Math.hypot(e.x - ae.x, e.z - ae.z) - er - extraRadOf(ae);
                        if (d < minAllocD) minAllocD = d;
                    }
                    if (minAllocD > 5.8) continue;
                    if (getEffBlockers(e, inf) > 0) {
                        let allBlockersCovered = true;
                        for (let bi = 0; bi < inf.blockers.length; bi++) {
                            const blk = inf.blockers[bi];
                            if (blk.isPlanned && blk.state !== "dead" && (needOf(blk) - (res.get(blk) || 0) > 0)) {
                                allBlockersCovered = false;
                                break;
                            }
                        }
                        if (!allBlockersCovered) continue;
                    }
                    const score = -(inf.depth < 900 ? inf.depth : 10) * 1.5 + minAllocD * 0.6;
                    if (score < bestImScore || (score === bestImScore && bestIm && e.id < bestIm.id)) {
                        bestImScore = score;
                        bestIm = e;
                        bestImInf = inf;
                    }
                }
                if (bestIm && claimTile(bestIm, bestImInf, undefined) > 0) {
                    addedImminent = true;
                }
            }
        }

        const total = maxAmt - budget;
        if (total <= 0) return null;

        const prevClCommit = st.clusterCommitted.get(cl) || 0;
        st.clusterCommitted.set(cl, prevClCommit + total);
        st.committedByMat[clMat] = (st.committedByMat[clMat] || 0) + total;
        st.totalCommittedStone += total;

        allocs.sort((a, b) => (b.cat - a.cat) || (b.depth - a.depth) || (b.loTrue - a.loTrue) || (a.e.id - b.e.id));

        // Pick primaryTarget as the unlocked Pass-1 tile closest to the lateral centroid of unlocked Pass-1 tiles
        // (biased toward outer depth), so gliding to dist <= 4.85m centers the 5.5m reach circle over the whole patch!
        let sumUX = 0, sumUZ = 0, cntU = 0;
        for (let i = 0; i < allocs.length; i++) {
            const a = allocs[i];
            if (a.inUmbrella && a.initiallyUnlocked) {
                sumUX += a.e.x;
                sumUZ += a.e.z;
                cntU++;
            }
        }
        let primaryTarget = allocs[0].e;
        if (cntU > 0) {
            const cx = sumUX / cntU, cz = sumUZ / cntU;
            let bestTgtScore = Infinity;
            for (let i = 0; i < allocs.length; i++) {
                const a = allocs[i];
                if (!a.inUmbrella || !a.initiallyUnlocked) continue;
                const distCent = Math.hypot(a.e.x - cx, a.e.z - cz);
                const tScore = distCent - (a.depth < 900 ? a.depth : 8) * 0.45;
                if (tScore < bestTgtScore) {
                    bestTgtScore = tScore;
                    primaryTarget = a.e;
                }
            }
        }

        const suppressStats = !!(opts && opts.suppressStats);
        if (!suppressStats && window.__claudeStats) {
            const S = window.__claudeStats;
            S.formed++;
            S.sum += total;
            if (maxAmt === CARRY_CAP) {
                S.maxReq20++;
                if (total < 20) S.under20++;
                if (total < 10) S.under10++;
            }
            const hb = Math.floor(total / 4) * 4;
            S.hist[hb] = (S.hist[hb] || 0) + 1;
        }

        return { allocs, allocTotal: total, total, cluster: cl, primaryTarget, isFinalWaveSurplus };
    }

    function _maybePackNearbyTailCluster(f, tk, maxAmt, res, keep, o) {
        if (!tk || o.onSiteContinuation || maxAmt !== CARRY_CAP || tk.isFinalWaveSurplus) return tk;
        if (tk.total >= CARRY_CAP || !tk.primaryTarget) return tk;
        const st = ST[f];
        const targetMat = tk.cluster.material;
        const pt = tk.primaryTarget;
        let remBudget = CARRY_CAP - tk.total;
        let packedAny = false;
        for (let i = 0; i < st.clusters.length && remBudget > 0; i++) {
            const cl2 = st.clusters[i];
            if (cl2 === tk.cluster || cl2.id === tk.cluster.id || cl2.material !== targetMat) continue;
            const tk2 = _buildTicketInCluster(f, cl2, { x: pt.x, z: pt.z }, remBudget, res, keep, {
                localRadius: 9.5,
                onSiteContinuation: true,
                suppressStats: true
            });
            if (tk2 && tk2.total > 0) {
                for (let ai = 0; ai < tk2.allocs.length; ai++) tk.allocs.push(tk2.allocs[ai]);
                tk.total += tk2.total;
                tk.allocTotal += tk2.total;
                remBudget -= tk2.total;
                packedAny = true;
            }
        }
        if (packedAny) {
            window.__v2PerfStats.crossClusterTailPacks++;
        }
        return tk;
    }

    function _formTicket(f, A, maxAmt, mat, opts) {
        const st = _ensureTopology(f);
        const res = _refreshReservations(f, false);
        const keep = getKeep(f);
        const o = opts || {};
        const fromKeep = !o.onSiteContinuation;
        const needStockCheck = fromKeep && !(o.carryAmt > 0);

        if (o.preferCluster) {
            for (let i = 0; i < st.clusters.length; i++) {
                const cl = st.clusters[i];
                if (cl === o.preferCluster || cl.id === o.preferCluster.id) {
                    if ((!mat || cl.material === mat) && (!needStockCheck || _hasStockForMat(f, cl.material))) {
                        const tk = _buildTicketInCluster(f, cl, A, maxAmt, res, keep, o);
                        if (tk) return _maybePackNearbyTailCluster(f, tk, maxAmt, res, keep, o);
                        if (o.onlyPreferCluster && fromKeep && !o.allowPipeline) {
                            const pTk = _buildTicketInCluster(f, cl, A, maxAmt, res, keep, Object.assign({}, o, { allowPipeline: true }));
                            if (pTk) return pTk;
                        }
                    }
                    break;
                }
            }
        }

        if (o.onlyPreferCluster) return null;

        for (let i = 0; i < st.clusters.length; i++) {
            const cl = st.clusters[i];
            if (mat && cl.material !== mat) continue;
            if (needStockCheck && !_hasStockForMat(f, cl.material)) continue;
            const tk = _buildTicketInCluster(f, cl, A, maxAmt, res, keep, o);
            if (tk) return _maybePackNearbyTailCluster(f, tk, maxAmt, res, keep, o);
        }
        if (fromKeep && !o.allowPipeline) {
            const pipeOpts = Object.assign({}, o, { allowPipeline: true });
            for (let i = 0; i < st.clusters.length; i++) {
                const cl = st.clusters[i];
                if (mat && cl.material !== mat) continue;
                if (needStockCheck && !_hasStockForMat(f, cl.material)) continue;
                const tk = _buildTicketInCluster(f, cl, A, maxAmt, res, keep, pipeOpts);
                if (tk) return tk;
            }
        }
        return null;
    }

    function _bindTicket(p, tk) {
        p._v2Ticket = { allocs: tk.allocs, clusterId: tk.cluster.id, cluster: tk.cluster, primaryTarget: tk.primaryTarget };
        p._v2Unbound = false;
        p._v2WallWorker = true;
        p._v2WaitingUnlock = false;
        p._v2WaitTicks = 0;
        p._v2LastWaitUnbuilt = undefined;
        p._v2SteppingOffTile = null;
        p.workerBuilding = tk.primaryTarget || tk.allocs[0].e;
        p.payloadResource = tk.cluster.material;
        p.path = null;
    }

    function _sendDeliver(p, targetEnt) {
        const w = targetEnt || p.workerBuilding;
        p.workerBuilding = w;
        p.state = "constructing_delivering";
        p.intendedFetchAmount = 0;
        p._v2SteppingOffTile = null;
        p.targetPosition = new THREE.Vector3(w.x, getTerrainHeight(w.x, w.z), w.z);
        p.path = null;
    }

    function _sendFetch(p, keep, amount) {
        p.state = "constructing_fetching";
        p.intendedFetchAmount = amount;
        p._v2WaitingUnlock = false;
        p._v2WaitTicks = 0;
        p._v2SteppingOffTile = null;
        p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
        p.path = null;
    }

    function _anyPlannedFortPlaceholder(f) {
        const st = _ensureTopology(f);
        for (let ci = 0; ci < st.clusters.length; ci++) {
            const cl = st.clusters[ci];
            const cm = cl.material || "stone";
            if (!_hasStockForMat(f, cm)) continue;
            if (((st.unbuiltByMat[cm] || 0) - (st.committedByMat[cm] || 0)) <= 0) continue;
            const ents = cl.ents;
            for (let ei = 0; ei < ents.length; ei++) {
                const e = ents[ei];
                if (e.isPlanned && e.state !== "dead" && !e.isUnreachable && !e.isZzz && needOf(e) > 0) return e;
            }
        }
        return null;
    }

    // =========================================================================
    // PART 5: UMBRELLA GLIDE + 1-TICK MULTI-TILE REACH DUMP + SMART CHAINING
    // =========================================================================

    // When a peasant first enters 5.5m reach of primaryTarget (at dist ~5.48m), lateral chord of a 5.5m circle is ~0.5m,
    // missing adjacent umbrella tiles by a few centimeters. Gliding 0.6m further along the already-computed A* path
    // (until dist <= reach - 0.65 = 4.85m, where lateral chord is >5.1m!) pulls the entire 2D patch into 1-tick reach!
    function _getGroundMobileUnits(st) {
        if (st._mobileUnitsTick === simTick && st._mobileUnits) return st._mobileUnits;
        const gsc = (window.__gameStateCache && window.__gameStateCache._tick === simTick) ? window.__gameStateCache : null;
        const src = (window.__activeUnits && gsc) ? window.__activeUnits : entities;
        const out = st._mobileUnits || (st._mobileUnits = []);
        out.length = 0;
        for (let i = 0; i < src.length; i++) {
            const u = src[i];
            if (!u || u.isDead || u.state === "dead" || !(u.baseSpeed > 0) || u.isSimHidden || u.onWall) continue;
            out.push(u);
        }
        st._mobileUnitsTick = simTick;
        return out;
    }

    function _getPlannedTileUnderUnit(cl, u) {
        if (!cl || !cl._cellMap) return null;
        const ux = Math.round(u.x) + MAP_HALF_W;
        const uz = Math.round(u.z) + MAP_HALF_H;
        if (ux < 0 || ux >= MAP_WIDTH || uz < 0 || uz >= MAP_HEIGHT) return null;
        const t = cl._cellMap.get(uz * MAP_WIDTH + ux);
        return (t && t.isPlanned && t.state !== "dead") ? t : null;
    }

    function _evacuateIdleFromBlueprint(u, f) {
        if (u._v2EvacTick !== undefined && (simTick - u._v2EvacTick) < 30 && u.targetPosition && (u.wanderMoveTime || 0) > 1.0) return;
        const dest = (u.homeBuilding && !u.homeBuilding.isDead && u.homeBuilding.state !== "dead" && !u.homeBuilding.isPlanned)
            ? u.homeBuilding
            : getKeep(f);
        if (!dest) return;
        const dx = u.x - dest.x;
        const dz = u.z - dest.z;
        const dist = Math.hypot(dx, dz);
        let tx = dest.x;
        let tz = dest.z;
        if (dest.type === "keep" && dist > 5.5) {
            tx = dest.x + (dx / dist) * 5.5;
            tz = dest.z + (dz / dist) * 5.5;
        }
        u._v2EvacTick = simTick;
        u.workerBuilding = null;
        u.state = "wander";
        u.wanderMoveTime = 15.0;
        u.wanderTimer = 2.0;
        u.targetPosition = new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
        u.path = null;
    }

    function _needsBuilderStepOff(st, e, inf, builderUnit) {
        if (!e || !inf || !builderUnit) return false;
        const hw = (e.dimX !== undefined ? e.dimX : 1) * 0.5 + 0.35;
        const hd = (e.dimZ !== undefined ? e.dimZ : 1) * 0.5 + 0.35;
        const adx = Math.abs(builderUnit.x - e.x);
        const adz = Math.abs(builderUnit.z - e.z);
        if (adx <= hw && adz <= hd) return true;
        if (adx <= 5.5 && adz <= 5.5) {
            const bTile = _getPlannedTileUnderUnit(inf.cluster, builderUnit);
            if (bTile) {
                const bInf = st.info.get(bTile);
                if (bInf && bInf.depth > inf.depth + 0.25) return true;
            }
        }
        return false;
    }

    function _steerBuilderStepOff(f, e, unit) {
        const keep = getKeep(f);
        let dx = keep ? (keep.x - e.x) : (unit.x - e.x);
        let dz = keep ? (keep.z - e.z) : (unit.z - e.z);
        let len = Math.hypot(dx, dz);
        if (len < 0.01) { dx = 1; dz = 0; len = 1; }
        const stepDist = Math.min(7.0, Math.max(2.5, len));
        const tx = Math.max(-(MAP_HALF_W - 5), Math.min(MAP_HALF_W - 5, e.x + (dx / len) * stepDist));
        const tz = Math.max(-(MAP_HALF_H - 5), Math.min(MAP_HALF_H - 5, e.z + (dz / len) * stepDist));
        unit._v2SteppingOffTile = e;
        if (!unit.targetPosition || Math.hypot(unit.targetPosition.x - tx, unit.targetPosition.z - tz) > 0.75) {
            unit.targetPosition = new THREE.Vector3(tx, getTerrainHeight(tx, tz), tz);
            unit.path = null;
        }
    }

    function _isTileClearOfCoworkers(f, e, inf, builderUnit) {
        if (!e || !inf) return true;
        const st = ST[f];
        if (builderUnit && _needsBuilderStepOff(st, e, inf, builderUnit)) return false;
        const hw = (e.dimX !== undefined ? e.dimX : 1) * 0.5 + 0.35;
        const hd = (e.dimZ !== undefined ? e.dimZ : 1) * 0.5 + 0.35;
        const cl = inf.cluster;
        const units = _getGroundMobileUnits(st);
        for (let i = 0; i < units.length; i++) {
            const u = units[i];
            if (u === builderUnit) continue;
            const adx = Math.abs(u.x - e.x);
            const adz = Math.abs(u.z - e.z);
            if (adx > 5.5 || adz > 5.5) continue;
            if (adx <= hw && adz <= hd) {
                if (u.faction === f && u.type === "peasant" && (u.state === "idle" || u.state === "wander")) {
                    _evacuateIdleFromBlueprint(u, f);
                }
                return false;
            }
            if (u.faction === f && u.type === "peasant" && cl) {
                const uTile = _getPlannedTileUnderUnit(cl, u);
                if (uTile) {
                    const uInf = st.info.get(uTile);
                    if (uInf && uInf.depth > inf.depth + 0.25) {
                        if (u.state === "idle" || u.state === "wander") {
                            _evacuateIdleFromBlueprint(u, f);
                        }
                        return false;
                    }
                }
            }
        }
        return true;
    }

    window.__shouldHoldForUmbrellaGlide = function(unit, b, trueDist, reach) {
        if (b && unit._v2SteppingOffTile === b) {
            const f = fkey(unit.faction);
            const st = _ensureTopology(f);
            if (_needsBuilderStepOff(st, b, st.info.get(b), unit)) {
                _steerBuilderStepOff(f, b, unit);
                return true;
            }
            unit._v2SteppingOffTile = null;
        }
        if (!b || !unit._v2Ticket || unit._v2WaitingUnlock) return false;
        if (!isFort(b.type)) return false;
        if (trueDist <= reach - 0.65) return false; // Already glided into wide-chord sweet spot!
        if (!unit.path || unit.path.length === 0) return false; // Reached end of A* path; dump immediately!

        const st = ST[fkey(unit.faction)];
        const allocs = unit._v2Ticket.allocs;
        for (let i = 0; i < allocs.length; i++) {
            const a = allocs[i];
            if (a.amt <= 0 || a.e === b) continue;
            const inf = st.info.get(a.e);
            if (!_isCurrentlyUnlocked(a.e, inf)) continue;
            const d = Math.hypot(unit.x - a.e.x, unit.z - a.e.z);
            const r = reachOf(a.e);
            // If an unlocked sibling tile is just 0.01..1.25m outside reach right now, glide 0.6m closer!
            if (d > r && d <= r + 1.25) return true;
        }
        return false;
    };

    function _deliverSingleTileShare(unit, b, maxShare) {
        const remNeed = needOf(b);
        if (remNeed <= 0 || unit.payloadAmount <= 0 || maxShare <= 0) return 0;
        const amt = Math.min(unit.payloadAmount, remNeed, maxShare);
        if (amt <= 0) return 0;

        b.resourcesDelivered += amt;
        unit.payloadAmount -= amt;
        if (b.resourcesNeededTotal === 0) {
            b.constructionProgress = 1.0;
        } else {
            b.constructionProgress = b.resourcesDelivered / b.resourcesNeededTotal;
        }
        b.health = Math.max(1, b.maxHealth * b.constructionProgress);
        if (b.mesh && b.type !== "wall_column" && b.type !== "gatehouse") {
            b.mesh.scale.y = Math.max(0.1, Math.min(1.0, b.constructionProgress));
        }
        if ((b.resourcesNeededTotal > 0 && b.resourcesDelivered >= b.resourcesNeededTotal) || b.constructionProgress >= 1.0) {
            completeBuilding(b);
        }
        return amt;
    }

    window.__deliverFortificationTicket = function(unit, initialB) {
        const f = fkey(unit.faction);
        const st = _ensureTopology(f);
        const mat = unit.payloadResource || matOf(initialB);
        let lastDelivered = initialB;
        let deliveredAnything = false;

        _batchDeliverDepth++;
        try {
            if (unit._v2Ticket) {
                let progressed = true;
                while (progressed && unit.payloadAmount > 0) {
                    progressed = false;
                    const allocs = unit._v2Ticket.allocs;
                    for (let i = 0; i < allocs.length && unit.payloadAmount > 0; i++) {
                        const a = allocs[i];
                        if (a.amt <= 0) continue;
                        const e = a.e;
                        const inf = st.info.get(e);
                        if (!_isCurrentlyUnlocked(e, inf) || matOf(e) !== mat || !_isTileClearOfCoworkers(f, e, inf, unit)) continue;
                        if (Math.hypot(unit.x - e.x, unit.z - e.z) <= reachOf(e)) {
                            const delivered = _deliverSingleTileShare(unit, e, a.amt);
                            if (delivered > 0) {
                                a.amt -= delivered;
                                lastDelivered = e;
                                deliveredAnything = true;
                                progressed = true;
                            }
                        }
                    }
                }
            } else if (initialB && _isCurrentlyUnlocked(initialB, st.info.get(initialB)) && _isTileClearOfCoworkers(f, initialB, st.info.get(initialB), unit)) {
                const d = _deliverSingleTileShare(unit, initialB, unit.payloadAmount);
                if (d > 0) deliveredAnything = true;
            }

            if (unit.payloadAmount > 0) {
                let hasRemUnlockedTicket = false;
                if (unit._v2Ticket) {
                    for (let i = 0; i < unit._v2Ticket.allocs.length; i++) {
                        const a = unit._v2Ticket.allocs[i];
                        if (a.amt > 0 && _isCurrentlyUnlocked(a.e, st.info.get(a.e))) {
                            hasRemUnlockedTicket = true;
                            break;
                        }
                    }
                }
                if (!hasRemUnlockedTicket) {
                    const res = _refreshReservations(f, true);
                    const curCl = (unit._v2Ticket && unit._v2Ticket.cluster) || (st.info.get(lastDelivered) && st.info.get(lastDelivered).cluster);
                    if (curCl && curCl.material === mat) {
                        let dumpedExtra = true;
                        while (dumpedExtra && unit.payloadAmount > 0) {
                            dumpedExtra = false;
                            let bestInReach = null;
                            let bestDepth = -1;
                            for (let ei = 0; ei < curCl.ents.length; ei++) {
                                const e = curCl.ents[ei];
                                const inf = st.info.get(e);
                                if (!_isCurrentlyUnlocked(e, inf) || !_isTileClearOfCoworkers(f, e, inf, unit)) continue;
                                const unres = needOf(e) - (res.get(e) || 0);
                                if (unres <= 0) continue;
                                if (Math.hypot(unit.x - e.x, unit.z - e.z) <= reachOf(e)) {
                                    const dScore = inf.cat * 1000 + inf.depth;
                                    if (dScore > bestDepth) {
                                        bestDepth = dScore;
                                        bestInReach = e;
                                    }
                                }
                            }
                            if (bestInReach) {
                                const unres = needOf(bestInReach) - (res.get(bestInReach) || 0);
                                const d = _deliverSingleTileShare(unit, bestInReach, unres);
                                if (d > 0) {
                                    res.set(bestInReach, (res.get(bestInReach) || 0) + d);
                                    lastDelivered = bestInReach;
                                    deliveredAnything = true;
                                    dumpedExtra = true;
                                }
                            }
                        }
                    }
                }
            }
        } finally {
            _batchDeliverDepth--;
            if (_batchDeliverDepth === 0) _flushBatchedWallNeighbors();
        }

        if (deliveredAnything) {
            unit._v2WaitingUnlock = false;
            unit._v2WaitTicks = 0;
        }
        st.resTick = -1;

        if (unit.payloadAmount > 0) {
            if (findNextChainedWall(unit, false, lastDelivered)) return;
            _clearV2PeasantState(unit, f);
            unit.workerBuilding = null;
            unit.state = "returning_payload";
            unit.payloadResource = mat;
            const keep = getKeep(f);
            if (keep) unit.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
            unit.path = null;
            return;
        }

        unit._v2ManualTarget = null;
        if (unit.commandQueue && unit.commandQueue.length > 0 && typeof processNextCommand === "function") {
            _clearV2PeasantState(unit, f);
            if (processNextCommand(unit)) return;
        }

        if (!findNextChainedWall(unit, true, lastDelivered)) {
            const finishedCl = (unit._v2Ticket && unit._v2Ticket.cluster) || (lastDelivered && st.info.get(lastDelivered) ? st.info.get(lastDelivered).cluster : null);
            unit.workerBuilding = null;
            _clearV2PeasantState(unit, f);
            unit.intendedFetchAmount = 0;
            unit.state = "idle";
            unit.wanderTimer = 1.0;
            unit.targetPosition = null;
            unit.path = null;
            if (finishedCl && _getPlannedTileUnderUnit(finishedCl, unit)) {
                _evacuateIdleFromBlueprint(unit, f);
            }
        }
    };

    function findNextChainedWall(unit, isFetching = false, fallbackRef = null) {
        const f = fkey(unit.faction);
        const st = _ensureTopology(f);
        const keep = getKeep(f);
        const carry = unit.payloadAmount || 0;

        // CASE A: Peasant still has stone/wood in hand!
        if (carry > 0 && !isFetching) {
            const mat = unit.payloadResource || (fallbackRef ? matOf(fallbackRef) : "stone");

            // 1. Continue remaining allocations in own ticket:
            //    - Unlocked allocations first (nearest to peasant)
            //    - If only coworker-backed imminent allocations remain on this ticket and a coworker is actively delivering
            //      to this cluster, wait briefly (< 2.5s) at the nearest one so we finish our reserved inner patch in place!
            if (unit._v2Ticket) {
                let bestNext = null;
                let bestDist = Infinity;
                let bestPending = null;
                let bestPendingDist = Infinity;
                let bestPendingClearWait = false;
                const allocs = unit._v2Ticket.allocs;
                for (let i = 0; i < allocs.length; i++) {
                    const a = allocs[i];
                    if (a.amt <= 0) continue;
                    const inf = st.info.get(a.e);
                    if (!inf || matOf(a.e) !== mat || !_isBaseUsable(a.e, inf)) continue;
                    const d = Math.hypot(a.e.x - unit.x, a.e.z - unit.z);
                    if (inf.blockerCount <= 0 && _isTileClearOfCoworkers(f, a.e, inf, unit)) {
                        if (d < bestDist) {
                            bestDist = d;
                            bestNext = a.e;
                        }
                    } else {
                        const isClearWait = (inf.blockerCount <= 0);
                        if ((isClearWait && !bestPendingClearWait) || (isClearWait === bestPendingClearWait && d < bestPendingDist)) {
                            bestPendingDist = d;
                            bestPending = a.e;
                            bestPendingClearWait = isClearWait;
                        }
                    }
                }
                if (bestNext) {
                    unit._v2WaitingUnlock = false;
                    unit._v2WaitTicks = 0;
                    _sendDeliver(unit, bestNext);
                    return true;
                }
                if (bestPending) {
                    _refreshReservations(f, false);
                    const cl = unit._v2Ticket.cluster;
                    const curUnbuilt = cl ? (st.clusterUnbuilt.get(cl) || 0) : 0;
                    if (unit._v2LastWaitUnbuilt !== curUnbuilt) {
                        unit._v2LastWaitUnbuilt = curUnbuilt;
                        unit._v2WaitTicks = 0;
                    }
                    const activeOnCl = cl ? ((st.clusterDeliverers.get(cl) || 0) + (st.clusterActiveWorkers ? (st.clusterActiveWorkers.get(cl) || 0) : 0)) : 0;
                    if (cl && (activeOnCl > 0 || bestPendingClearWait) && (unit._v2WaitTicks || 0) < 720) {
                        unit._v2WaitingUnlock = true;
                        unit._v2WaitTicks = (unit._v2WaitTicks || 0) + 1;
                        unit.workerBuilding = bestPending;
                        unit.state = "constructing_delivering";
                        const pInf = st.info.get(bestPending);
                        if (bestPendingClearWait && _needsBuilderStepOff(st, bestPending, pInf, unit)) {
                            _steerBuilderStepOff(f, bestPending, unit);
                        } else {
                            unit._v2SteppingOffTile = null;
                            unit.targetPosition = new THREE.Vector3(bestPending.x, getTerrainHeight(bestPending.x, bestPending.z), bestPending.z);
                        }
                        return true;
                    }
                }
            }

            // 2. Leftover / topped-up stone on the SAME cluster (strictly nearest first, onSiteContinuation: true!)
            const prevCluster = (unit._v2Ticket && unit._v2Ticket.cluster) ||
                (fallbackRef && st.info.get(fallbackRef) ? st.info.get(fallbackRef).cluster : null);
            unit._v2Ticket = null;
            _refreshReservations(f, true);

            if (prevCluster && prevCluster.material === mat) {
                const localTk = _formTicket(f, { x: unit.x, z: unit.z }, carry, mat, {
                    preferCluster: prevCluster,
                    onlyPreferCluster: true,
                    localRadius: 9.8,
                    onSiteContinuation: true
                });
                if (localTk) {
                    _bindTicket(unit, localTk);
                    _sendDeliver(unit, localTk.primaryTarget);
                    return true;
                }

                // On-Site Unlock Sync: wait while active coworkers on prevCluster are making progress
                const curPrevUnbuilt = st.clusterUnbuilt.get(prevCluster) || 0;
                if (unit._v2LastWaitUnbuilt !== curPrevUnbuilt) {
                    unit._v2LastWaitUnbuilt = curPrevUnbuilt;
                    unit._v2WaitTicks = 0;
                }
                const activeCoworkers = (st.clusterDeliverers.get(prevCluster) || 0) + (st.clusterActiveWorkers ? (st.clusterActiveWorkers.get(prevCluster) || 0) : 0);
                if (activeCoworkers > 0 && (unit._v2WaitTicks || 0) < 720) {
                    let nearLocked = null;
                    let bestLD = 9.0;
                    for (let ei = 0; ei < prevCluster.ents.length; ei++) {
                        const e = prevCluster.ents[ei];
                        const inf = st.info.get(e);
                        if (_isBaseUsable(e, inf) && inf.blockerCount > 0) {
                            const d = Math.hypot(e.x - unit.x, e.z - unit.z);
                            if (d < bestLD) {
                                bestLD = d;
                                nearLocked = e;
                            }
                        }
                    }
                    if (nearLocked) {
                        unit._v2Ticket = { allocs: [], clusterId: prevCluster.id, cluster: prevCluster };
                        unit._v2WaitingUnlock = true;
                        unit._v2WaitTicks = (unit._v2WaitTicks || 0) + 1;
                        unit.workerBuilding = nearLocked;
                        unit.state = "constructing_delivering";
                        unit.targetPosition = new THREE.Vector3(nearLocked.x, getTerrainHeight(nearLocked.x, nearLocked.z), nearLocked.z);
                        return true;
                    }
                }

                const sameClusterTk = _formTicket(f, { x: unit.x, z: unit.z }, carry, mat, {
                    preferCluster: prevCluster,
                    onlyPreferCluster: true,
                    localRadius: 0,
                    onSiteContinuation: true
                });
                if (sameClusterTk) {
                    _bindTicket(unit, sameClusterTk);
                    _sendDeliver(unit, sameClusterTk.primaryTarget);
                    return true;
                }
            }

            unit._v2WaitingUnlock = false;
            unit._v2WaitTicks = 0;

            // 3. Spillover to another cluster: compare direct carry walk vs Keep top-up to 20 stone!
            // Only top up at Keep if stock exists and uncommitted same-material demand exceeds our current carry (and >= CARRY_CAP)!
            const remUncommittedForTopUp = Math.max(0, (st.unbuiltByMat[mat] || 0) - (st.committedByMat[mat] || 0));
            if (keep && _hasStockForMat(f, mat) && carry <= 15 && remUncommittedForTopUp >= CARRY_CAP && remUncommittedForTopUp > carry + 4) {
                let peekTarget = null;
                for (let ci = 0; ci < st.clusters.length && !peekTarget; ci++) {
                    const cl = st.clusters[ci];
                    if (cl.material !== mat) continue;
                    for (let ei = 0; ei < cl.ents.length; ei++) {
                        const e = cl.ents[ei];
                        const inf = st.info.get(e);
                        if (_isCurrentlyUnlocked(e, inf) && (needOf(e) - (st.reserved.get(e) || 0) > 0)) {
                            peekTarget = e;
                            break;
                        }
                    }
                }
                if (peekTarget) {
                    const dUnitKeep = Math.max(0, Math.hypot(unit.x - keep.x, unit.z - keep.z) - 5.5);
                    const dKeepTgt = Math.max(0, Math.hypot(keep.x - peekTarget.x, keep.z - peekTarget.z) - reachOf(peekTarget) - 5.5);
                    const dUnitTgt = Math.max(0, Math.hypot(unit.x - peekTarget.x, unit.z - peekTarget.z) - reachOf(peekTarget));
                    const extraWalkToTopUp = dUnitKeep + dKeepTgt - dUnitTgt;
                    const savedFutureHaul = ((CARRY_CAP - carry) / CARRY_CAP) * (2.0 * dKeepTgt);
                    if (extraWalkToTopUp < savedFutureHaul) {
                        unit._v2Unbound = true;
                        unit._v2WallWorker = true;
                        unit.workerBuilding = peekTarget;
                        unit.payloadResource = mat;
                        _sendFetch(unit, keep, 0);
                        return true;
                    }
                }
            }

            const farTk = _formTicket(f, { x: unit.x, z: unit.z }, carry, mat, { onSiteContinuation: true });
            if (farTk) {
                _bindTicket(unit, farTk);
                _sendDeliver(unit, farTk.primaryTarget);
                return true;
            }
            return false;
        }

        // CASE B: Empty-handed (payload === 0) -> Yield to higher-priority jobs first, else demand-bounded late-bound return!
        if (!unit._v2ManualTarget && _takeHigherPriorityYieldSlot(f)) {
            return false;
        }
        if (!keep) return false;
        unit._v2Ticket = null;
        unit._v2Unbound = false;
        unit._v2WaitingUnlock = false;
        unit._v2WaitTicks = 0;
        _refreshReservations(f, true);

        const uncommittedStone = _actionableUncommittedDemand(f, st, null);
        if (uncommittedStone <= 0) return false;

        const neededReturners = Math.ceil(uncommittedStone / CARRY_CAP);
        const myDist = Math.hypot(unit.x - keep.x, unit.z - keep.z);

        if (st.unboundReturners.length >= neededReturners) {
            let farthestIdx = -1;
            let farthestDist = myDist + 5.0;
            for (let i = 0; i < st.unboundReturners.length; i++) {
                const r = st.unboundReturners[i];
                if (r === unit || (r.payloadAmount || 0) > 0 || r._v2ManualTarget) continue;
                const rd = Math.hypot(r.x - keep.x, r.z - keep.z);
                if (rd > farthestDist) {
                    farthestDist = rd;
                    farthestIdx = i;
                }
            }
            if (farthestIdx === -1) return false;

            const dismissed = st.unboundReturners.splice(farthestIdx, 1)[0];
            _clearV2PeasantState(dismissed, f);
            dismissed.workerBuilding = null;
            dismissed.intendedFetchAmount = 0;
            dismissed.state = "idle";
            dismissed.wanderTimer = 1.0;
            dismissed.targetPosition = null;
            dismissed.path = null;
        }

        const ph = _anyPlannedFortPlaceholder(f);
        if (!ph) return false;

        unit._v2Unbound = true;
        unit._v2WallWorker = true;
        st.unboundReturners.push(unit);
        unit.workerBuilding = ph;
        unit.payloadResource = matOf(ph);
        _sendFetch(unit, keep, 0);
        return true;
    }
    window.findNextChainedWall = findNextChainedWall;

    function _isTicketStillValidAtKeep(p, f) {
        if (!p._v2Ticket || p._v2Unbound) return false;
        const st = ST[f];
        const res = _refreshReservations(f, false);
        let hasValid = false;
        for (let i = 0; i < p._v2Ticket.allocs.length; i++) {
            const a = p._v2Ticket.allocs[i];
            if (a.amt <= 0) continue;
            const inf = st.info.get(a.e);
            if (_isPipelineUnlocked(a.e, inf, res)) hasValid = true;
        }
        return hasValid;
    }

    window.__onPeasantKeepConstructionPickup = function(unit) {
        const wb = unit.workerBuilding;
        if (!(unit._v2Unbound || unit._v2Ticket || unit._v2WallWorker || unit._v2ManualTarget || (wb && isFortOrTile(wb.type)))) return;

        const f = fkey(unit.faction);
        const st = _ensureTopology(f);
        const keep = getKeep(f);
        const carry = (unit.payloadAmount > 0 && unit.payloadResource) ? unit.payloadAmount : 0;

        // Yield empty-handed non-manual wall builders immediately if higher-priority jobs need peasants
        if (carry === 0 && !unit._v2ManualTarget && _takeHigherPriorityYieldSlot(f)) {
            _clearV2PeasantState(unit, f);
            unit.workerBuilding = null;
            unit.intendedFetchAmount = 0;
            unit.state = "idle";
            unit.wanderTimer = 1.0;
            unit.targetPosition = null;
            unit.path = null;
            return;
        }

        // Honor explicit player right-click construct target instead of hijacking to Project #1
        const manualTgt = unit._v2ManualTarget;
        if (manualTgt) {
            const normTgt = (typeof getParentTowerIfTile === "function") ? getParentTowerIfTile(manualTgt) : manualTgt;
            const mInf = normTgt ? st.info.get(normTgt) : null;
            const mMat = normTgt ? matOf(normTgt) : null;
            if (normTgt && normTgt.isPlanned && normTgt.state !== "dead" && !normTgt.isUnreachable && !normTgt.isZzz && mInf && needOf(normTgt) > 0 && (carry > 0 || _hasStockForMat(f, mMat))) {
                unit._v2Ticket = null;
                unit._v2Unbound = false;
                _refreshReservations(f, true);
                const mTk = _formTicket(f, { x: normTgt.x, z: normTgt.z }, CARRY_CAP, carry ? unit.payloadResource : mMat, {
                    preferCluster: mInf.cluster,
                    onlyPreferCluster: true,
                    preferSeed: normTgt,
                    carryAmt: carry
                });
                if (mTk) {
                    _bindTicket(unit, mTk);
                    unit._v2ManualTarget = normTgt;
                    unit.intendedFetchAmount = Math.max(0, mTk.total - carry);
                    return;
                }
                // Even if already reserved by coworkers, stick to the clicked target tile's remainder when possible
                const fallbackAmt = Math.min(CARRY_CAP, needOf(normTgt));
                if (fallbackAmt > 0 && (!carry || unit.payloadResource === mMat)) {
                    unit._v2Ticket = {
                        allocs: [{ e: normTgt, amt: fallbackAmt, cat: mInf.cat, depth: mInf.depth, initiallyUnlocked: mInf.blockerCount <= 0, loTrue: 0, inUmbrella: true }],
                        clusterId: mInf.cluster.id,
                        cluster: mInf.cluster,
                        primaryTarget: normTgt
                    };
                    unit._v2Unbound = false;
                    unit._v2WallWorker = true;
                    unit._v2ManualTarget = normTgt;
                    unit.workerBuilding = normTgt;
                    unit.payloadResource = mMat;
                    unit.intendedFetchAmount = Math.max(0, fallbackAmt - carry);
                    st.resTick = -1;
                    return;
                }
            }
            unit._v2ManualTarget = null;
        }

        // Keep any valid pre-bound ticket (even if < 20 when it's the exact remainder of a cluster!)
        if (_isTicketStillValidAtKeep(unit, f)) {
            const cl = unit._v2Ticket.cluster;
            const clMat = (cl && cl.material) || (unit.payloadResource || "stone");
            if (carry === 0 && !_hasStockForMat(f, clMat)) {
                _clearV2PeasantState(unit, f);
                unit.workerBuilding = null;
                unit.intendedFetchAmount = 0;
                unit.wanderTimer = 1.0;
                unit.targetPosition = null;
                return;
            }
            _refreshReservations(f, false);
            const clRem = (cl && _hasStockForMat(f, clMat)) ? Math.max(0, (st.clusterUnbuilt.get(cl) || 0) - (st.clusterCommitted.get(cl) || 0)) : 0;
            const curPlanned = (unit.payloadAmount || 0) + (unit.intendedFetchAmount || 0);
            if (curPlanned < CARRY_CAP && clRem > 0) {
                const add = Math.min(CARRY_CAP - curPlanned, clRem);
                unit.intendedFetchAmount = (unit.intendedFetchAmount || 0) + add;
                st.resTick = -1;
            }
            if (unit._v2Ticket.primaryTarget && _isCurrentlyUnlocked(unit._v2Ticket.primaryTarget, st.info.get(unit._v2Ticket.primaryTarget))) {
                unit.workerBuilding = unit._v2Ticket.primaryTarget;
            } else {
                let picked = null;
                let fallbackUsable = null;
                for (let i = 0; i < unit._v2Ticket.allocs.length; i++) {
                    const a = unit._v2Ticket.allocs[i];
                    if (a.amt <= 0) continue;
                    const inf = st.info.get(a.e);
                    if (_isCurrentlyUnlocked(a.e, inf)) { picked = a.e; break; }
                    if (!fallbackUsable && _isBaseUsable(a.e, inf)) fallbackUsable = a.e;
                }
                if (picked) unit.workerBuilding = picked;
                else if (unit._v2Ticket.primaryTarget && _isBaseUsable(unit._v2Ticket.primaryTarget, st.info.get(unit._v2Ticket.primaryTarget))) unit.workerBuilding = unit._v2Ticket.primaryTarget;
                else if (fallbackUsable) unit.workerBuilding = fallbackUsable;
            }
            return;
        }

        unit._v2Ticket = null;
        unit._v2Unbound = false;
        _refreshReservations(f, true);

        let nearKeepReady = 1;
        if (keep) {
            const unitSrc = window.__activeUnits || entities;
            for (let i = 0; i < unitSrc.length; i++) {
                const o = unitSrc[i];
                if (o !== unit && o.type === "peasant" && o.faction === f && !o.isDead && o.state !== "dead") {
                    if ((o.state === "idle" || o.state === "wander" || o.state === "going_home" || (o.state === "constructing_fetching" && o._v2Unbound)) &&
                        Math.hypot(o.x - keep.x, o.z - keep.z) <= 14.0) {
                        nearKeepReady++;
                    }
                }
            }
        }
        let tk = _formTicket(f, { x: unit.x, z: unit.z }, CARRY_CAP, carry ? unit.payloadResource : null, { availWorkers: nearKeepReady, carryAmt: carry });

        if (!tk && keep) {
            let farthestFetcher = null;
            let farthestDist = 10.0;
            const unitSrc = window.__activeUnits || entities;
            for (let i = 0; i < unitSrc.length; i++) {
                const other = unitSrc[i];
                if (
                    other !== unit &&
                    other.type === "peasant" &&
                    other.faction === f &&
                    other.state === "constructing_fetching" &&
                    (other.payloadAmount || 0) === 0 &&
                    other._v2Ticket &&
                    !other._v2Unbound &&
                    !other._v2ManualTarget
                ) {
                    const d = Math.hypot(other.x - keep.x, other.z - keep.z);
                    if (d > farthestDist) {
                        farthestDist = d;
                        farthestFetcher = other;
                    }
                }
            }
            if (farthestFetcher) {
                farthestFetcher._v2Ticket = null;
                farthestFetcher._v2Unbound = true;
                farthestFetcher.intendedFetchAmount = 0;
                _refreshReservations(f, true);
                tk = _formTicket(f, { x: unit.x, z: unit.z }, CARRY_CAP, carry ? unit.payloadResource : null, { carryAmt: carry });
            }
        }

        if (!tk) {
            _clearV2PeasantState(unit, f);
            unit.workerBuilding = null;
            unit.intendedFetchAmount = 0;
            unit.wanderTimer = 1.5;
            unit.targetPosition = null;
            return;
        }

        _bindTicket(unit, tk);
        unit.intendedFetchAmount = Math.max(0, tk.total - carry);
    };

    window.__onPeasantPartialDeliveryExhausted = function(unit, b) {
        const f = fkey(unit.faction);
        const keep = getKeep(f);
        if (!isFort(b.type)) {
            unit.state = "constructing_fetching";
            unit.intendedFetchAmount = Math.min(CARRY_CAP, Math.max(1, needOf(b)));
            unit.payloadResource = matOf(b);
            if (keep) unit.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
            unit.path = null;
            return;
        }
        if ((unit.payloadAmount || 0) > 0 && findNextChainedWall(unit, false, b)) return;
        if (!findNextChainedWall(unit, true, b)) {
            unit.workerBuilding = null;
            _clearV2PeasantState(unit, f);
            unit.intendedFetchAmount = 0;
            unit.state = "idle";
            unit.wanderTimer = 1.0;
            unit.targetPosition = null;
            unit.path = null;
        }
    };

    consumeBlueprintResources = function(b) {
        if (!b.isPlanned) return;
        const rType = matOf(b);
        b.escrow = 0;
        const fortLike = isFortOrTile(b.type);
        for (let i = 0; i < entities.length; i++) {
            const p = entities[i];
            if (p.workerBuilding !== b) continue;
            if (_batchDeliverDepth > 0 && p.state === "constructing_delivering" && Math.hypot(p.x - b.x, p.z - b.z) <= reachOf(b) + 0.5 && p._v2Ticket) {
                p.workerBuilding = null;
                continue;
            }
            p.workerBuilding = null;
            if (p.state !== "constructing_fetching" && p.state !== "constructing_delivering" && p.state !== "constructing") continue;
            if (fortLike && findNextChainedWall(p, !(p.payloadAmount > 0), b)) continue;
            if (p.payloadAmount > 0) {
                p.state = "returning_payload";
                p.payloadResource = p.payloadResource || rType;
                _clearV2PeasantState(p);
                const keep = getKeep(fkey(p.faction));
                if (keep) p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
            } else {
                p.intendedFetchAmount = 0;
                _clearV2PeasantState(p);
                p.state = "idle";
                p.wanderTimer = 1.0;
                p.targetPosition = null;
            }
            p.path = null;
        }
    };
    window.consumeBlueprintResources = consumeBlueprintResources;

    // =========================================================================
    // PART 6: CONSTRUCTION QUEUE DISPATCHER (WITH RETURNER-DISTANCE GUARD)
    // =========================================================================
    processConstructionQueue = function(activePeasants, keeps, filterFn = null) {
        const factions = ["red", "blue"];
        for (let fi = 0; fi < factions.length; fi++) {
            const faction = factions[fi];
            let idle = [];
            for (let i = 0; i < activePeasants.length; i++) {
                const p = activePeasants[i];
                if (p.faction === faction && (p.state === "wander" || p.state === "going_home" || p.state === "idle")) {
                    if (p._v2Ticket || p._v2Unbound || p._v2WallWorker || p._v2ManualTarget) _clearV2PeasantState(p, faction);
                    idle.push(p);
                }
            }
            if (idle.length === 0) {
                for (let i = 0; i < activePeasants.length; i++) {
                    const p = activePeasants[i];
                    if (p.faction === faction && p.state === "repairing") idle.push(p);
                }
            }
            if (idle.length === 0) continue;

            const src = (window.__gameStateCache && window.__gameStateCache._tick === simTick)
                ? window.__gameStateCache.plannedBuildings
                : entities;
            const normal = [];
            let hasForts = false;
            for (let i = 0; i < src.length; i++) {
                const e = src[i];
                if (e.faction !== faction || !e.isPlanned || e.state === "dead" || e.isUnreachable || e.isZzz || e.type === "tower_tile") continue;
                if (filterFn && !filterFn(e)) continue;
                if (isFort(e.type)) hasForts = true;
                else normal.push(e);
            }
            if (normal.length === 0 && !hasForts) continue;

            const keep = keeps.find(k => k.faction === faction && !k.isPlanned);

            if (normal.length > 0) {
                const carried = new Map();
                for (let i = 0; i < activePeasants.length; i++) {
                    const p = activePeasants[i];
                    if (p.faction === faction && (p.state === "constructing_fetching" || p.state === "constructing_delivering") && p.workerBuilding && !isFort(p.workerBuilding.type)) {
                        carried.set(p.workerBuilding, (carried.get(p.workerBuilding) || 0) + (p.payloadAmount || 0) + (p.intendedFetchAmount || 0));
                    }
                }
                const work = [];
                for (let i = 0; i < normal.length; i++) {
                    const b = normal[i];
                    const un = b.resourcesNeededTotal - b.resourcesDelivered - (carried.get(b) || 0);
                    if (un > 0 || (b.resourcesNeededTotal === 0 && b.constructionProgress < 1.0)) {
                        work.push({ b, un: un > 0 ? un : 1 });
                    }
                }
                const catOf = (e) => e.type === "house" ? 20 : ((e.type === "barracks" || e.type === "siegeshop" || e.type === "stables") ? 15 : 10);
                work.sort((a, b) => (catOf(b.b) - catOf(a.b)) || ((a.b.commandIndex || 0) - (b.b.commandIndex || 0)) || (a.b.id - b.b.id));

                for (let wi = 0; wi < work.length && idle.length > 0; wi++) {
                    const b = work[wi].b;
                    let un = work[wi].un;
                    const rType = b.material || "wood";
                    const stockOk = (b.resourcesNeededTotal === 0) || _hasStockForMat(faction, rType);
                    while (un > 0 && idle.length > 0) {
                        let bestIdx = -1, bestCost = Infinity;
                        for (let i = 0; i < idle.length; i++) {
                            const p = idle[i];
                            const has = p.payloadAmount > 0 && p.payloadResource === rType;
                            if (!has && !stockOk) continue;
                            const c = has
                                ? Math.hypot(p.x - b.x, p.z - b.z)
                                : (keep ? Math.hypot(p.x - keep.x, p.z - keep.z) + Math.hypot(keep.x - b.x, keep.z - b.z) : Math.hypot(p.x - b.x, p.z - b.z));
                            if (c < bestCost) { bestCost = c; bestIdx = i; }
                        }
                        if (bestIdx === -1) break;
                        const p = idle.splice(bestIdx, 1)[0];
                        if (p.state === "repairing") { p.workerBuilding = null; p.repairFraction = 0; }
                        const avail = (p.payloadAmount > 0 && p.payloadResource === rType) ? p.payloadAmount : 0;
                        const cap = Math.min(CARRY_CAP, un);
                        const used = Math.min(cap, avail);
                        const fetch = (b.resourcesNeededTotal === 0) ? 0 : (cap - used);
                        if (fetch > 0 && !keep) { idle.push(p); break; }
                        p.payloadResource = rType;
                        p.workerBuilding = b;
                        _clearV2PeasantState(p, faction);
                        if (fetch > 0) _sendFetch(p, keep, fetch);
                        else _sendDeliver(p, b);
                        un -= cap;
                    }
                }
            }

            if (hasForts && idle.length > 0 && keep) {
                const st = ST[fkey(faction)];
                _refreshReservations(faction, true);
                idle.sort((a, b) => (Math.hypot(a.x - keep.x, a.z - keep.z) - Math.hypot(b.x - keep.x, b.z - keep.z)) || (a.id - b.id));

                for (let i = 0; i < idle.length; i++) {
                    const p = idle[i];
                    const carry = (p.payloadAmount > 0 && p.payloadResource) ? p.payloadAmount : 0;
                    const pKeepDist = Math.hypot(p.x - keep.x, p.z - keep.z);

                    // Returner-Distance Guard:
                    // - If p is ALREADY near the Keep (<= 9.5m), dispatch p immediately (never wait on an in-flight returner!).
                    // - Only skip recruiting p when p is far out on the map (> 9.5m) AND closer unboundReturners already cover all slots!
                    if (carry === 0) {
                        const uncommitted = _actionableUncommittedDemand(faction, st, null);
                        const slotsNeeded = Math.ceil(uncommitted / CARRY_CAP);
                        if (slotsNeeded <= 0) break;

                        if (pKeepDist > 9.5 && st.unboundReturners.length >= slotsNeeded) {
                            let farIdx = -1;
                            let farDist = pKeepDist + 3.0;
                            for (let ri = 0; ri < st.unboundReturners.length; ri++) {
                                const r = st.unboundReturners[ri];
                                if ((r.payloadAmount || 0) > 0 || r._v2ManualTarget) continue;
                                const rd = Math.hypot(r.x - keep.x, r.z - keep.z);
                                if (rd > farDist) {
                                    farDist = rd;
                                    farIdx = ri;
                                }
                            }
                            if (farIdx === -1) {
                                break;
                            }
                            const dismissed = st.unboundReturners.splice(farIdx, 1)[0];
                            _clearV2PeasantState(dismissed, faction);
                            dismissed.workerBuilding = null;
                            dismissed.intendedFetchAmount = 0;
                            dismissed.state = "idle";
                            dismissed.wanderTimer = 1.0;
                            dismissed.targetPosition = null;
                            dismissed.path = null;
                        }
                    }

                    const remIdleNearKeep = Math.max(1, idle.length - i);
                    const A = carry ? { x: p.x, z: p.z } : _keepDeparturePoint(p, keep);
                    const tk = _formTicket(
                        faction,
                        A,
                        carry ? carry : CARRY_CAP,
                        carry ? p.payloadResource : null,
                        carry ? { onSiteContinuation: true, carryAmt: carry } : { availWorkers: remIdleNearKeep, carryAmt: 0 }
                    );
                    if (!tk) {
                        if (!carry) break;
                        continue;
                    }
                    if (p.state === "repairing") p.repairFraction = 0;
                    _bindTicket(p, tk);
                    const fetch = Math.max(0, tk.total - carry);
                    if (fetch > 0) _sendFetch(p, keep, fetch);
                    else _sendDeliver(p, tk.primaryTarget);

                    // Trim any excess far unboundReturners now that this ticket is committed!
                    const newSlotsNeeded = Math.ceil(_actionableUncommittedDemand(faction, st, null) / CARRY_CAP);
                    while (st.unboundReturners.length > newSlotsNeeded) {
                        let farIdx = -1, farDist = -1;
                        for (let ri = 0; ri < st.unboundReturners.length; ri++) {
                            const r = st.unboundReturners[ri];
                            if ((r.payloadAmount || 0) > 0 || r._v2ManualTarget) continue;
                            const rd = Math.hypot(r.x - keep.x, r.z - keep.z);
                            if (rd > farDist) { farDist = rd; farIdx = ri; }
                        }
                        if (farIdx === -1) break;
                        const dismissed = st.unboundReturners.splice(farIdx, 1)[0];
                        _clearV2PeasantState(dismissed, faction);
                        dismissed.workerBuilding = null;
                        dismissed.intendedFetchAmount = 0;
                        dismissed.state = "idle";
                        dismissed.wanderTimer = 1.0;
                        dismissed.targetPosition = null;
                        dismissed.path = null;
                    }
                }
            }
        }
    };
    window.processConstructionQueue = processConstructionQueue;

    // =========================================================================
    // PART 7: ENGINE WRAPPERS (MANUAL ORDERS, CANCEL, RESET, BOT FLOWFIELD,
    //         STATIC WALL MATRICES & PER-FACTION DETERMINISTIC commandIndex)
    // =========================================================================
    const _origUpdateWallNeighborsAround = updateWallNeighborsAround;
    updateWallNeighborsAround = function(pts) {
        const res = _origUpdateWallNeighborsAround.apply(this, arguments);
        if (typeof enqueuePendingStaticEntity === "function" && Array.isArray(pts) && pts.length > 0 && typeof buildingGrid !== "undefined") {
            const seen = new Set();
            for (let pi = 0; pi < pts.length; pi++) {
                const p = pts[pi];
                const cx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((p.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
                const cz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((p.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
                for (let dx = -1; dx <= 1; dx++) {
                    for (let dz = -1; dz <= 1; dz++) {
                        const cellX = cx + dx, cellZ = cz + dz;
                        if (cellX < 0 || cellX >= SPATIAL_WIDTH || cellZ < 0 || cellZ >= SPATIAL_HEIGHT) continue;
                        const list = buildingGrid[cellZ * SPATIAL_WIDTH + cellX];
                        if (!list) continue;
                        for (let i = 0; i < list.length; i++) {
                            const en = list[i];
                            if (seen.has(en) || en.isPlanned || en.state === "dead") continue;
                            if ((en.type === "wall_column" || en.type === "gatehouse" || en.type === "tower") && Math.abs(en.x - p.x) <= 1.5 && Math.abs(en.z - p.z) <= 1.5) {
                                seen.add(en);
                                en._staticQueued = false;
                                enqueuePendingStaticEntity(en);
                            }
                        }
                    }
                }
            }
        }
        return res;
    };
    window.updateWallNeighborsAround = updateWallNeighborsAround;

    if (typeof applyCommandToUnit === "function") {
        const _origApplyCommandToUnit = applyCommandToUnit;
        applyCommandToUnit = function(unit, cmd) {
            _clearV2PeasantState(unit);
            _origApplyCommandToUnit.call(this, unit, cmd);
            if (
                unit &&
                unit.type === "peasant" &&
                cmd &&
                (cmd.state === "constructing_fetching" || cmd.state === "constructing_delivering") &&
                cmd.workerBuilding &&
                cmd.workerBuilding.isPlanned &&
                isFortOrTile(cmd.workerBuilding.type)
            ) {
                const target = (typeof getParentTowerIfTile === "function") ? getParentTowerIfTile(cmd.workerBuilding) : cmd.workerBuilding;
                const f = fkey(unit.faction);
                const st = _ensureTopology(f);
                const tInf = st.info.get(target);
                unit.workerBuilding = target;
                unit._v2ManualTarget = target;
                unit._v2WallWorker = true;
                if (cmd.state === "constructing_delivering" && (unit.payloadAmount || 0) > 0 && tInf) {
                    const carry = unit.payloadAmount;
                    _refreshReservations(f, true);
                    const tk = _formTicket(f, { x: target.x, z: target.z }, carry, unit.payloadResource || matOf(target), {
                        preferCluster: tInf.cluster,
                        onlyPreferCluster: true,
                        onSiteContinuation: true,
                        preferSeed: target,
                        carryAmt: carry
                    });
                    if (tk) {
                        _bindTicket(unit, tk);
                        unit._v2ManualTarget = target;
                        _sendDeliver(unit, tk.primaryTarget);
                    } else {
                        const amt = Math.min(carry, Math.max(1, needOf(target)));
                        unit._v2Ticket = {
                            allocs: [{ e: target, amt, cat: tInf.cat, depth: tInf.depth, initiallyUnlocked: tInf.blockerCount <= 0, loTrue: 0, inUmbrella: true }],
                            clusterId: tInf.cluster.id,
                            cluster: tInf.cluster,
                            primaryTarget: target
                        };
                        unit._v2Unbound = false;
                        _sendDeliver(unit, target);
                    }
                } else if (cmd.state === "constructing_fetching") {
                    unit._v2Unbound = true;
                    unit.intendedFetchAmount = 0;
                    st.resTick = -1;
                }
            }
        };
        window.applyCommandToUnit = applyCommandToUnit;
    }

    if (typeof releaseWorkerFromBuilding === "function") {
        const _origReleaseWorkerFromBuilding = releaseWorkerFromBuilding;
        releaseWorkerFromBuilding = function(p, b) {
            _clearV2PeasantState(p);
            return _origReleaseWorkerFromBuilding.apply(this, arguments);
        };
        window.releaseWorkerFromBuilding = releaseWorkerFromBuilding;
    }

    if (window.PvpCommands && typeof window.PvpCommands.execute === "function") {
        const _origPvpExecute = window.PvpCommands.execute;
        window.PvpCommands.execute = function(cmd) {
            const res = _origPvpExecute.apply(this, arguments);
            if (cmd && cmd.type === "stop_units" && Array.isArray(cmd.unitIds)) {
                for (let i = 0; i < cmd.unitIds.length; i++) {
                    const ent = getEntityById(cmd.unitIds[i]);
                    if (ent) _clearV2PeasantState(ent, cmd.faction);
                }
            }
            return res;
        };
    }

    if (typeof refundBlueprintResources === "function") {
        const _origRefundBlueprintResources = refundBlueprintResources;
        refundBlueprintResources = function(b) {
            if (!b || !b.isPlanned) return _origRefundBlueprintResources.apply(this, arguments);
            const f = fkey(b.faction);
            for (let i = 0; i < entities.length; i++) {
                const p = entities[i];
                if (p.type !== "peasant" || p.faction !== f || p.isDead || p.state === "dead") continue;
                if (p.workerBuilding === b) {
                    _clearV2PeasantState(p, f);
                } else if (p._v2Ticket && Array.isArray(p._v2Ticket.allocs)) {
                    p._v2Ticket.allocs = p._v2Ticket.allocs.filter(a => a.e !== b);
                }
            }
            const ret = _origRefundBlueprintResources.apply(this, arguments);
            invalidatePlannedWallsCache(b.faction);
            if (ST[f]) ST[f].resTick = -1;
            return ret;
        };
        window.refundBlueprintResources = refundBlueprintResources;
    }

    if (typeof resetPerformanceCaches === "function") {
        const _origResetPerformanceCaches = resetPerformanceCaches;
        resetPerformanceCaches = function() {
            const ret = _origResetPerformanceCaches.apply(this, arguments);
            ST.red = mkFactionState();
            ST.blue = mkFactionState();
            _recentStamps.length = 0;
            _batchedWallNeighborPts.length = 0;
            _batchedWallNeighborSeen.clear();
            _pendingBotFlowfieldRefresh = false;
            _lastBotFlowfieldTick = -999;
            if (typeof factionState !== "undefined") {
                if (factionState.red) factionState.red._nextBuildCmdIdx = 0;
                if (factionState.blue) factionState.blue._nextBuildCmdIdx = 0;
            }
            return ret;
        };
        window.resetPerformanceCaches = resetPerformanceCaches;
    }

    window.__claudeCommitIncrementsIndex = true;
    window.__stampFactionBuildCommandIndex = function(prevNextId, ownerFac) {
        if (nextEntityId <= prevNextId) return;
        const fk = fkey(ownerFac || localFaction);
        const fSt = getFactionState(fk);
        fSt._nextBuildCmdIdx = (fSt._nextBuildCmdIdx || 0) + 1;
        const cIdx = fSt._nextBuildCmdIdx;
        for (let k = entities.length - 1; k >= 0; k--) {
            const e = entities[k];
            if (e.id < prevNextId) break;
            if (e.isPlanned) e.commandIndex = cIdx;
        }
        invalidatePlannedWallsCache(fk);
    };
    if (typeof tryPlaceBuildingAt === "function") {
        const _origTryPlaceBuildingAt = tryPlaceBuildingAt;
        tryPlaceBuildingAt = function(pt, mode, factionOverride, prodIdxOverride) {
            const prevNextId = nextEntityId;
            const ret = _origTryPlaceBuildingAt.apply(this, arguments);
            window.__stampFactionBuildCommandIndex(prevNextId, factionOverride || localFaction);
            return ret;
        };
        window.tryPlaceBuildingAt = tryPlaceBuildingAt;
    }

    if (typeof clearUnreachableBlueprints === "function") {
        const _origClearUnreachableBlueprints = clearUnreachableBlueprints;
        clearUnreachableBlueprints = function() {
            let hadUnreachableRed = false, hadUnreachableBlue = false;
            for (let i = 0; i < entities.length; i++) {
                const e = entities[i];
                if (e.isUnreachable && e.isPlanned && isFort(e.type)) {
                    if (e.faction === "blue") hadUnreachableBlue = true;
                    else hadUnreachableRed = true;
                }
            }
            const ret = _origClearUnreachableBlueprints.apply(this, arguments);
            if (hadUnreachableRed) invalidatePlannedWallsCache("red");
            if (hadUnreachableBlue) invalidatePlannedWallsCache("blue");
            return ret;
        };
        window.clearUnreachableBlueprints = clearUnreachableBlueprints;
    }

    if (typeof stepSimulation === "function") {
        const _origStepSimulation = stepSimulation;
        stepSimulation = function(deltaTime) {
            if (
                _pendingBotFlowfieldRefresh &&
                !needsRegionGridUpdate &&
                (simTick - _lastBotFlowfieldTick >= 30) &&
                typeof gameDifficulty !== "undefined" &&
                gameDifficulty !== "pvp" &&
                gameDifficulty !== "test" &&
                typeof updateKeepFlowfield === "function"
            ) {
                let anyFF = false;
                for (let i = 0; i < entities.length; i++) {
                    const e = entities[i];
                    if (e.state !== "dead" && e.useFlowfield === "redKeep") {
                        anyFF = true;
                        break;
                    }
                }
                if (anyFF) {
                    updateKeepFlowfield();
                    _pendingBotFlowfieldRefresh = false;
                    _lastBotFlowfieldTick = simTick;
                    window.__v2PerfStats.botFlowfieldRefreshes++;
                }
            }
            return _origStepSimulation.apply(this, arguments);
        };
        window.stepSimulation = stepSimulation;
    }
})();
