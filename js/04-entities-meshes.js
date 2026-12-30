// --- ENTITY CREATION ---
function finalizeEntityMesh(entity) {
    if (!entity) return;
    if (entity.mesh) {
        if (entity.selectionRing) entity.mesh.remove(entity.selectionRing);
        scene.remove(entity.mesh);
        disposeHierarchy(entity.mesh);
    }
    const mesh = buildEntityMesh(entity);
    if (entity.isPlanned) {
        mesh.traverse(child => {
            if (child.isMesh && child.material) {
                child.material = child.material.clone();
                child.material.transparent = true;
                child.material.opacity = 0.4;
            }
        });
    }
    mesh.position.set(entity.x, entity.y, entity.z);
    if (entity.rotationY) mesh.rotation.y = entity.rotationY;
    scene.add(mesh);
    entity.mesh = mesh;
    if (entity.selectionRing) entity.mesh.add(entity.selectionRing);
    if (!entity.isPlanned) {
        entity._staticQueued = false;
        enqueuePendingStaticEntity(entity);
    }
}

function createEntity(type, faction, x, z, isPlanned = false, homeBuilding = null, options = null) {
    if (BUILDING_TYPES[type] && type !== "gatehouse" && type !== "wall_column" && type !== "wall_ramp") {
        const config = BUILDING_TYPES[type];
        const w = config.dimX !== undefined ? config.dimX : (config.radius || 0.5) * 2;
        const d = config.dimZ !== undefined ? config.dimZ : (config.radius || 0.5) * 2;
        const isEvenX = (Math.round(w) % 2 === 0);
        const isEvenZ = (Math.round(d) % 2 === 0);
        x = isEvenX ? Math.round(x - 0.5) + 0.5 : Math.round(x);
        z = isEvenZ ? Math.round(z - 0.5) + 0.5 : Math.round(z);
    }
    const id = nextEntityId++;
    const base = BASE_STATS[type] || BUILDING_TYPES[type] || { maxHp: 100, radius: 0.5, height: 1 };
    const effCost = (isPlanned && BUILDING_TYPES[type]) ? getEffectiveBuildingCost(type, faction) : null;
    const plannedMatCost = effCost ? (effCost.cost || effCost.goldCost || 0) : (base.cost || base.goldCost || 0);
    const y = getTerrainHeight(x, z);
    const entity = {
        id: id,
        type: type,
        faction: faction,
        isPlanned: isPlanned,
        commandIndex: currentCommandIndex,
        x: x,
        z: z,
        y: y,
        prevX: x,
        prevY: y,
        prevZ: z,
        radius: base.radius,
        height: base.height,
        health: isPlanned ? 1 : base.maxHp,
        maxHealth: base.maxHp,
        resourcesNeededTotal: isPlanned ? plannedMatCost : 0,
        resourcesDelivered: 0,
        constructionProgress: isPlanned ? 0 : 1,
        escrow: isPlanned ? plannedMatCost : 0,
        paidGoldCost: effCost ? effCost.goldCost : (base.goldCost || 0),
        paidIronCost: effCost ? effCost.ironCost : (base.ironCost || 0),
        material: base.material,
        baseSpeed: base.speed || 0,
        speed: base.speed || 0,
        armor: base.armor || 0,
        killCount: 0,
        // Navigation / Action states
        targetPosition: null,
        targetEntity: null,
        state: "idle", // idle, wander, moving, training, attacking, fightmove, dead
        isSimHidden: false,
        rotationY: 0,
        prevRotY: 0,
        savedFightMoveDest: null, // backup coordinate for fightmove commands
        isAggro: (type === "peasant" || type === "logistics_wagon" || type === "king" || type.startsWith("siege_")) ? false : true,
        // Wander AI state (peasants)
        homeBuilding: homeBuilding,
        wanderTimer: GameRNG.sim.next() * 3,
        // Custom Workers State trackers (Farming, woodcutting, mining, crafting)
        workTimer: 0,
        workerBuilding: null, // building this worker is assigned to
        carriedItem: null, // product type or cost logs
        payloadAmount: 0, // resources currently carried by this worker
        // Combat states
        weapon: null,
        armors: [],
        cooldownTimer: 0,
        timeStationary: 0,
        reloadTimer: 0,
        // Spawning & Custom Inventories
        spawnTimer: 0,
        spawnedPeasants: [],
        inventory: null, // Initialized if Barracks or Mine
        // Workshop Product Selection Toggles
        activeProductIdx: 0,
        // ThreeJS references
        mesh: null,
        selectionRing: null
    };
    if (type === "peasant") {
        entity.sillyName = generateSillyName();
        entity.spawnTime = formatGameTime(globalGameTime);
    }
    if (type === "siege_catapult") entity.weapon = "Catapult";
    else if (type === "siege_mangonel") entity.weapon = "Mangonel";
    else if (type === "siege_ballista") entity.weapon = "Ballista";
    else if (type === "siege_trebuchet") entity.weapon = "Trebuchet";
    else if (type === "siege_ram") entity.weapon = "Ram";
    else if (type === "siege_tower") entity.weapon = "Siege Tower";
    // Set specialized inventory properties
    if (type === "barracks") {
        entity.inventory = {};
        // Prepopulate economy faction's first barracks with starting gear pool
        if (isEconomyFaction(faction)) {
            const pool = getFactionStartingPool(faction);
            for (let k in pool) {
                entity.inventory[k] = pool[k];
                pool[k] = 0; // empty faction starting pool on transfer
            }
        }
    } else if (type === "mine") {
        entity.inventory = { gold: 0, iron: 0, stone: 0 };
        entity.miners = [];
    }
    const skipInitialMesh = !!(options && options.skipInitialMesh);
    if (!skipInitialMesh) {
        finalizeEntityMesh(entity);
    }
    if (type === "farm") {
        entity.isFertile = !!isBuildingOnResource(x, z, entity.radius || 1.5, "fertile");
    }
    entities.push(entity);
    entityById.set(entity.id, entity);
    if (typeof window.registerEntityInGameStateCache === "function") {
        window.registerEntityInGameStateCache(entity);
    }
    if (isPlanned && typeof window.invalidatePlannedWallsCache === "function") {
        window.invalidatePlannedWallsCache(faction);
    }
    if (entity.baseSpeed === 0 || entity.type === "wall_column" || entity.type === "gatehouse" || entity.type === "wall_ramp" || entity.type === "tower" || entity.type === "tower_tile") {
        buildingGridDirty = true;
    }
    if (!isPlanned && entity.baseSpeed === 0 && entity.type !== "projectile" && entity.type !== "tower_tile") {
        window.minimapBgDirty = true;
    }
    if (homeBuilding && type === "peasant") {
        homeBuilding.spawnedPeasants.push(entity);
    }
    return entity;
}
// --- MESH GENERATION (PROCEDURAL & DETAILED) ---
function buildWagonMesh(hasCargo, faction, unit = null) {
    const group = new THREE.Group();
    group.name = "movingWagon";
    if (unit) setMeshUserDataRef(group, "entity", unit);
    setMeshUserDataRef(group, "_animRefs", {});
    const teamColor = getFactionColorHex(faction);
    // Wagon
    const wagonGeo = getSharedGeo('BoxGeometry', 2.0, 0.8, 1.2);
    const wagon = new THREE.Mesh(wagonGeo, getSharedMaterial(0x8d6e63));
    wagon.position.set(0, 0.4, 0);
    group.add(wagon);
    // Horse
    const horseGeo = getSharedGeo('BoxGeometry', 0.8, 1.2, 1.6);
    const horse = new THREE.Mesh(horseGeo, getSharedMaterial(0x4e342e));
    horse.position.set(0, 0.6, 1.4);
    group.add(horse);
    // Team Flag
    const flagGeo = getSharedGeo('BoxGeometry', 0.1, 0.6, 0.4);
    const flag = new THREE.Mesh(flagGeo, getSharedMaterial(teamColor));
    flag.position.set(0, 1.1, 0.6);
    group.add(flag);
    if (hasCargo) {
        // Cargo Boxes
        const crateGeo = getSharedGeo('BoxGeometry', 0.6, 0.6, 0.6);
        const crateMat = getSharedMaterial(0x5d4037);
        const crate1 = new THREE.Mesh(crateGeo, crateMat);
        crate1.position.set(-0.4, 1.1, -0.2);
        group.add(crate1);
        const crate2 = new THREE.Mesh(crateGeo, crateMat);
        crate2.position.set(0.4, 1.1, 0.1);
        group.add(crate2);
    }
    return group;
}
function revertWagonToPeasant(unit, returnHorseToStable = false) {
    if (!unit || !unit.isWagon) return;
    if (unit.mesh) {
        if (unit.selectionRing) unit.mesh.remove(unit.selectionRing);
        scene.remove(unit.mesh);
        disposeHierarchy(unit.mesh);
    }
    unit.mesh = buildEntityMesh(unit);
    if (unit.selectionRing) unit.mesh.add(unit.selectionRing);
    unit.mesh.position.set(unit.x, unit.y, unit.z);
    scene.add(unit.mesh);

    const lh = unit.originLoadhouse;
    if (lh && lh.state !== "dead" && !lh.isDead) {
        lh.wagonAway = false;
        lh.firstLoadTime = 0;
        if (returnHorseToStable) {
            if (unit.wagon) {
                lh.storage = lh.storage || {};
                for (let k in unit.wagon) {
                    if (unit.wagon[k] > 0) {
                        lh.storage[k] = (lh.storage[k] || 0) + unit.wagon[k];
                    }
                }
            }
            if (lh.hasHorse) {
                lh.hasHorse = false;
                if (lh.mesh) {
                    scene.remove(lh.mesh);
                    disposeHierarchy(lh.mesh);
                }
                lh.mesh = buildEntityMesh(lh);
                lh.mesh.position.set(lh.x, lh.y, lh.z);
                lh.mesh.updateMatrixWorld(true);
                scene.add(lh.mesh);
                if (lh.isZzz && window.applyZzzTint) window.applyZzzTint(lh, true);
                if (window.__currentHorseStats) delete window.__currentHorseStats[lh.faction];
            }
        } else if (lh.mesh) {
            const wGroup = lh.mesh.getObjectByName("wagonGroup");
            if (wGroup) wGroup.visible = true;
        }
    }
    unit.isWagon = false;
    unit.wagon = null;
    unit.originLoadhouse = null;
    unit.meshSwappedEmpty = false;
    unit.deliveryPhase = 0;
    unit.hasKeepGoods = false;
    unit.hasBarracksGoods = false;
    if (unit.state === "wagon_delivering") {
        unit.state = "wander";
    }
    if (typeof selectedEntities !== "undefined" && selectedEntities.includes(unit)) {
        window.selectionHudNeedsUpdate = true;
    }
    updateUI();
}
function _noopRaycast() {}
function createCosmeticWedge(pA, pB, pC, entity, h, mat) {
    const cp = (pB.x - pA.x) * (pC.z - pA.z) - (pB.z - pA.z) * (pC.x - pA.x);
    if (cp < 0) {
        const temp = pB; pB = pC; pC = temp;
    }
    const verts = [];
    // Swap pB and pC to fix winding order so normals point up (top) and down (bottom)
    verts.push(pA.x, h, pA.z, pC.x, h, pC.z, pB.x, h, pB.z);
    verts.push(pA.x, 0, pA.z, pB.x, 0, pB.z, pC.x, 0, pC.z);
    const addQuad = (p1, p2) => {
        verts.push(p1.x, 0, p1.z, p1.x, h, p1.z, p2.x, 0, p2.z);
        verts.push(p1.x, h, p1.z, p2.x, h, p2.z, p2.x, 0, p2.z);
    };
    // ONLY draw the exposed diagonal face (pB to pC).
    // pA is the touching inner corner. 
    // pA->pB and pC->pA perfectly overlap the parent walls, causing Z-fighting stripes.
    addQuad(pB, pC);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    if (h <= 0.11) {
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const vx = pos.getX(i);
            const vz = pos.getZ(i);
            const terrainY = getTerrainHeight(entity.x + vx, entity.z + vz);
            pos.setY(i, (terrainY - entity.y) + (pos.getY(i) > 0 ? 0.2 : 0));
        }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.isCosmetic = true;
    mesh.raycast = _noopRaycast;
    mesh.castShadow = !entity.isPlanned;
    mesh.receiveShadow = !entity.isPlanned;
    return mesh;
}
function updateWallNeighborsAround(pts) {
    const wallsToUpdate = new Set();
    const isWallType = (en) => (en.type === "wall_column" || en.type === "gatehouse" || en.type === "tower") && en.state !== "dead";
    pts.forEach(p => {
        const cx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((p.x + MAP_HALF_W) / SPATIAL_CELL_SIZE)));
        const cz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((p.z + MAP_HALF_H) / SPATIAL_CELL_SIZE)));
        for (let dx = -1; dx <= 1; dx++) {
            for (let dz = -1; dz <= 1; dz++) {
                const cellX = cx + dx;
                const cellZ = cz + dz;
                if (cellX >= 0 && cellX < SPATIAL_WIDTH && cellZ >= 0 && cellZ < SPATIAL_HEIGHT) {
                    const localBuildings = buildingGrid[cellZ * SPATIAL_WIDTH + cellX];
                    if (localBuildings) {
                        for (let i = 0; i < localBuildings.length; i++) {
                            const en = localBuildings[i];
                            if (isWallType(en) && Math.abs(en.x - p.x) <= 1.5 && Math.abs(en.z - p.z) <= 1.5) {
                                wallsToUpdate.add(en);
                            }
                        }
                    }
                }
            }
        }
    });
    wallsToUpdate.forEach(en => {
        if (en.mesh) {
            if (en.selectionRing) en.mesh.remove(en.selectionRing);
            scene.remove(en.mesh);
            disposeHierarchy(en.mesh);
        }
        en.mesh = buildEntityMesh(en);
        if (en.selectionRing) en.mesh.add(en.selectionRing);
        en.mesh.position.set(en.x, en.y, en.z);
        scene.add(en.mesh);
        en._staticQueued = false;
        if (typeof enqueuePendingStaticEntity === "function") enqueuePendingStaticEntity(en);
        window.__raycastStructuresDirty = true;
    });
}
const sharedGeometries = {};
const sharedMaterials = {};

function makeMaterialUnique(c) {
    if (c.isMesh && c.material && !c.userData.hasUniqueMaterial) {
        c.material = c.material.clone();
        c.userData.hasUniqueMaterial = true;
    }
}

function getSharedGeo(type, ...args) {
    const key = type + "_" + args.join("_");
    if (!sharedGeometries[key]) {
        sharedGeometries[key] = registerSharedGpuResource(new THREE[type](...args));
    }
    return sharedGeometries[key];
}

function getSharedMaterial(color, options = {}) {
    let key = color.toString();
    if (options.roughness !== undefined) key += "_r" + options.roughness;
    if (options.metalness !== undefined) key += "_m" + options.metalness;
    if (options.flatShading !== undefined) key += "_f" + options.flatShading;
    if (options.transparent !== undefined) key += "_t" + options.transparent;
    if (options.opacity !== undefined) key += "_o" + options.opacity;
    if (options.side !== undefined) key += "_s" + options.side;
    
    if (!sharedMaterials[key]) {
        sharedMaterials[key] = registerSharedGpuResource(new THREE.MeshStandardMaterial({ color: color, ...options }));
    }
    return sharedMaterials[key];
}

const _sharedVertexColorMaterials = {};
const _mergedMeshGeoCache = {};
const _mergedWeaponGeoCache = {};

function getSharedVertexColorMaterial(options = {}) {
    let key = "vc";
    if (options.roughness !== undefined) key += "_r" + options.roughness;
    if (options.metalness !== undefined) key += "_m" + options.metalness;
    if (options.flatShading !== undefined) key += "_f" + options.flatShading;
    if (!_sharedVertexColorMaterials[key]) {
        _sharedVertexColorMaterials[key] = registerSharedGpuResource(
            new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true }, options))
        );
    }
    return _sharedVertexColorMaterials[key];
}

let _sharedWallCrenSlopeGeo = null;
function _getSharedWallCrenSlopeGeo() {
    if (!_sharedWallCrenSlopeGeo) {
        const crenSlope = new THREE.BoxGeometry(1.0, 0.5, 1.0);
        const pos = crenSlope.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            if (pos.getY(i) > 0) {
                pos.setX(i, pos.getX(i) * 0.5);
                pos.setZ(i, pos.getZ(i) * 0.5);
            }
        }
        crenSlope.computeVertexNormals();
        _sharedWallCrenSlopeGeo = registerSharedGpuResource(crenSlope);
    }
    return _sharedWallCrenSlopeGeo;
}

const _workshopSignMaterials = {};
function _getSharedWorkshopSignMaterial(typeKey, iconKey) {
    if (_workshopSignMaterials[typeKey]) return _workshopSignMaterials[typeKey];
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const wallColor = BUILDING_TYPES[typeKey].color.toString(16).padStart(6, '0');
    ctx.fillStyle = "#" + wallColor;
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = "#3e2723";
    ctx.lineWidth = 16;
    ctx.strokeRect(0, 0, 128, 128);
    const tex = registerSharedGpuResource(new THREE.CanvasTexture(canvas));
    drawIconToCanvas(ctx, iconKey, 22, 22, 84, 84, function() { tex.needsUpdate = true; });
    const mat = registerSharedGpuResource(new THREE.MeshStandardMaterial({ map: tex }));
    _workshopSignMaterials[typeKey] = mat;
    return mat;
}

const _doppelsoldnerBodyMaterials = {};
function _getSharedDoppelsoldnerMaterial(faction) {
    const key = normalizeFaction(faction);
    if (_doppelsoldnerBodyMaterials[key]) return _doppelsoldnerBodyMaterials[key];
    const bodyCanvas = document.createElement("canvas");
    bodyCanvas.width = 64; bodyCanvas.height = 64;
    const bctx = bodyCanvas.getContext("2d");
    const teamHex = getFactionCssHex(key);
    bctx.fillStyle = "#ffd700";
    bctx.fillRect(0, 0, 64, 64);
    bctx.fillStyle = teamHex;
    bctx.fillRect(0, 0, 32, 32);
    bctx.fillRect(32, 32, 32, 32);
    const bodyTex = registerSharedGpuResource(new THREE.CanvasTexture(bodyCanvas));
    bodyTex.magFilter = THREE.NearestFilter;
    const mat = registerSharedGpuResource(new THREE.MeshStandardMaterial({ map: bodyTex }));
    _doppelsoldnerBodyMaterials[key] = mat;
    return mat;
}

function buildEntityMesh(entity) {
    const group = new THREE.Group();
    if (entity.type === "tower_tile") {
        const h = entity.height || (entity.dimY || 1);
        const hitBox = new THREE.Mesh(getSharedGeo('BoxGeometry', 1, h, 1), getSharedHiddenHitboxMaterial());
        hitBox.position.y = h / 2;
        group.add(hitBox);
        return group;
    }
    const teamColor = getFactionColorHex(entity.faction);
    if (entity.type === "keep") {
        if (!_mergedMeshGeoCache["keep_static"]) {
            const doorArchMat = new THREE.Matrix4()
                .makeTranslation(2.4, 0, 0)
                .multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
            const keepParts = [
                { geometry: getSharedGeo('CylinderGeometry', 2.4, 2.8, 6.0, 8), position: [0, 3.0, 0], color: 0x757575 },
                { geometry: getSharedGeo('BoxGeometry', 0.4, 2.2, 0.5), matrix: doorArchMat.clone().multiply(new THREE.Matrix4().makeTranslation(0.9, 1.1, 0)), color: 0x424242 },
                { geometry: getSharedGeo('BoxGeometry', 0.4, 2.2, 0.5), matrix: doorArchMat.clone().multiply(new THREE.Matrix4().makeTranslation(-0.9, 1.1, 0)), color: 0x424242 },
                { geometry: getSharedGeo('BoxGeometry', 2.2, 0.5, 0.5), matrix: doorArchMat.clone().multiply(new THREE.Matrix4().makeTranslation(0, 2.45, 0)), color: 0x424242 },
                { geometry: getSharedGeo('CylinderGeometry', 0.06, 0.06, 4.0, 4), position: [0, 8.0, 0], color: 0x3e2723 }
            ];
            for (let i = 0; i < 8; i++) {
                const angle = (i / 8) * Math.PI * 2;
                keepParts.push({
                    geometry: getSharedGeo('BoxGeometry', 0.8, 0.6, 0.8),
                    position: [Math.cos(angle) * 2.4, 6.1, Math.sin(angle) * 2.4],
                    rotation: [0, -angle, 0],
                    color: 0x616161
                });
            }
            _mergedMeshGeoCache["keep_static"] = mergeStaticGeometries(keepParts);
        }
        const keepBody = new THREE.Mesh(_mergedMeshGeoCache["keep_static"], getSharedVertexColorMaterial({ roughness: 0.8, flatShading: true }));
        keepBody.castShadow = true;
        keepBody.receiveShadow = true;
        group.add(keepBody);
        const doorArchGroup = new THREE.Group();
        doorArchGroup.position.set(2.4, 0, 0);
        doorArchGroup.rotation.y = Math.PI / 2;
        group.add(doorArchGroup);
        const portcullisMat = getSharedMaterial(0x333333, {roughness: 0.5, metalness: 0.8});
        const portcullis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.4, 2.0, 0.1), portcullisMat);
        portcullis.position.set(0, 1.0, 0);
        portcullis.name = "gatehouseDoor";
        doorArchGroup.add(portcullis);
        const flag = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.05, 1.0, 1.8), getSharedMaterial(teamColor ));
        flag.position.set(0, 9.5, 0.9);
        group.add(flag);
    } else if (entity.type === "house") {
        const cabinMat = getSharedMaterial(0x8d6e63, {roughness: 0.9});
        const cabin = new THREE.Mesh(getSharedGeo('BoxGeometry', 3.0, 1.6, 3.0), cabinMat);
        cabin.position.y = 0.8;
        cabin.castShadow = true;
        cabin.receiveShadow = true;
        group.add(cabin);
        const shape = new THREE.Shape();
        shape.moveTo(-1.6, 0);
        shape.lineTo(0, 1.2);
        shape.lineTo(1.6, 0);
        shape.lineTo(-1.6, 0);
        const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 3.2, bevelEnabled: false });
        roofGeo.center();
        const roofMat = getSharedMaterial(teamColor, {flatShading: true});
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.position.set(0, 2.2, 0);
        roof.castShadow = true;
        group.add(roof);
    } else if (entity.type === "barracks") {
        const matColor = entity.material === "wood" ? 0x6d4c41 : 0x9e9e9e;
        const build = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.0, 2.2, 4.0), getSharedMaterial(matColor ));
        build.position.y = 1.1;
        build.castShadow = true;
        build.receiveShadow = true;
        group.add(build);
        const awning = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.2, 0.2, 2.0), getSharedMaterial(teamColor ));
        awning.position.set(0, 2.3, 1.6);
        group.add(awning);
        const p1 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.1, 0.1, 2.2, 4), getSharedMaterial(0x3e2723 ));
        p1.position.set(-1.8, 1.1, 2.5);
        group.add(p1);
        const p2 = p1.clone();
        p2.position.x = 1.8;
        group.add(p2);
    } else if (entity.type === "mercenary_post") {
        const matColor = 0x4a148c; // Deep purple
        const build = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.0, 2.2, 4.0), getSharedMaterial(matColor ));
        build.position.y = 1.1;
        build.castShadow = true;
        build.receiveShadow = true;
        group.add(build);
        const roof = new THREE.Mesh(getSharedGeo('ConeGeometry', 3.2, 1.5, 4), getSharedMaterial(0x212121 )); // Black roof
        roof.position.set(0, 2.95, 0);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        group.add(roof);
        // Gold coin emblem on the front
        const emblem = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.4, 0.4, 0.1, 16), getSharedMaterial(0xffd700, {metalness: 0.8, roughness: 0.2}));
        emblem.position.set(0, 1.5, 2.05);
        emblem.rotation.x = Math.PI / 2;
        group.add(emblem);
    } else if (entity.type === "farm") {
        if (!_mergedMeshGeoCache["farm_static"]) {
            const farmParts = [
                { geometry: getSharedGeo('BoxGeometry', 4.0, 0.15, 4.0), position: [0, 0.08, 0], color: 0x3e2723 },
                { geometry: getSharedGeo('CylinderGeometry', 0.04, 0.04, 1.5, 4), position: [0, 0.75, 0], color: 0x5d4037 }
            ];
            const cropGeo = getSharedGeo('ConeGeometry', 0.2, 0.5, 4);
            for (let i = -1; i <= 1; i++) {
                for (let j = -1; j <= 1; j++) {
                    if (i === 0 && j === 0) continue;
                    farmParts.push({ geometry: cropGeo, position: [i * 0.9, 0.35, j * 0.9], color: 0x4caf50 });
                }
            }
            _mergedMeshGeoCache["farm_static"] = mergeStaticGeometries(farmParts);
        }
        const farmMesh = new THREE.Mesh(_mergedMeshGeoCache["farm_static"], getSharedVertexColorMaterial({ roughness: 0.9 }));
        farmMesh.receiveShadow = true;
        group.add(farmMesh);
    } else if (entity.type === "woodcutter") {
        // Wooden cabin with tree stumps
        const cabin = new THREE.Mesh(getSharedGeo('BoxGeometry', 3.0, 1.6, 3.0), getSharedMaterial(0x8d6e63, {roughness: 0.95}));
        cabin.position.y = 0.8;
        cabin.castShadow = true;
        group.add(cabin);
        const roof = new THREE.Mesh(getSharedGeo('ConeGeometry', 2.2, 1.0, 4), getSharedMaterial(teamColor ));
        roof.position.set(0, 2.1, 0);
        roof.rotation.y = Math.PI / 4;
        group.add(roof);
        // Small wood pile decoration
        const log = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.1, 0.1, 0.8, 5), getSharedMaterial(0x5d4037 ));
        log.rotation.z = Math.PI / 2;
        log.position.set(1.5, 0.1, 1.0);
        group.add(log);
        const log2 = log.clone();
        log2.position.set(1.5, 0.25, 0.8);
        group.add(log2);
    } else if (entity.type === "mine") {
        // Mine shaft structure
        const frame = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.0, 2.4, 0.3), getSharedMaterial(0x3e2723 ));
        frame.position.set(0, 1.2, 1.8);
        group.add(frame);
        const cross = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.3, 0.3, 4.0), getSharedMaterial(0x3e2723 ));
        cross.position.set(0, 2.4, 0);
        group.add(cross);
        // Dark hole inside
        const hole = new THREE.Mesh(getSharedGeo('BoxGeometry', 2.6, 2.0, 0.1), new THREE.MeshBasicMaterial({ color: 0x111111 }));
        hole.position.set(0, 1.0, 1.3);
        group.add(hole);
    } else if (entity.type === "bakery") {
        const oven = new THREE.Mesh(getSharedGeo('BoxGeometry', 3.0, 2.0, 3.0), getSharedMaterial(0xe0e0e0 ));
        oven.position.y = 1.0;
        group.add(oven);
        const chimney = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.3, 0.3, 1.5, 8), getSharedMaterial(teamColor ));
        chimney.position.set(0.9, 2.5, -0.9);
        group.add(chimney);
        const fire = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.5, 0.8, 3.1), new THREE.MeshBasicMaterial({ color: 0xff3300 }));
        fire.position.y = 0.5;
        group.add(fire);
        const roof = new THREE.Mesh(getSharedGeo('ConeGeometry', 2.3, 1.0, 4), getSharedMaterial(0xffcc80 ));
        roof.position.set(0, 2.5, 0);
        roof.rotation.y = Math.PI / 4;
        group.add(roof);
    } else if (entity.type === "brewery") {
        const base = new THREE.Mesh(getSharedGeo('BoxGeometry', 3.0, 2.0, 3.0), getSharedMaterial(0xe0e0e0 ));
        base.position.y = 1.0;
        group.add(base);
        const chimney = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.4, 0.4, 2.0, 8), getSharedMaterial(teamColor ));
        chimney.position.set(0, 2.8, 0);
        group.add(chimney);
        const vat = new THREE.Mesh(getSharedGeo('CylinderGeometry', 1.0, 1.0, 1.5, 16), getSharedMaterial(0x8d6e63 ));
        vat.position.set(-0.2, 1.5, 0.2);
        group.add(vat);
        const roof = new THREE.Mesh(getSharedGeo('ConeGeometry', 2.3, 1.0, 4), getSharedMaterial(0x8d6e63 ));
        roof.position.set(0, 2.5, 0);
        roof.rotation.y = Math.PI / 4;
        group.add(roof);
    } else if (entity.type === "market") {
        const stall = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.0, 0.4, 2.0), getSharedMaterial(0x8d6e63 ));
        stall.position.y = 0.8;
        group.add(stall);
        const canopy = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.2, 0.1, 2.4), getSharedMaterial(teamColor ));
        canopy.position.set(0, 2.2, 0);
        canopy.rotation.x = -0.1;
        group.add(canopy);
        const p1 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.08, 0.08, 2.2, 4), getSharedMaterial(0x3e2723 ));
        p1.position.set(-1.9, 1.1, -1.0);
        group.add(p1);
        const p2 = p1.clone();
        p2.position.set(1.9, 1.1, -1.0);
        group.add(p2);
        const p3 = p1.clone();
        p3.position.set(-1.9, 1.1, 1.0);
        group.add(p3);
        const p4 = p1.clone();
        p4.position.set(1.9, 1.1, 1.0);
        group.add(p4);
    } else if (entity.type === "stables") {
        const barn = new THREE.Mesh(getSharedGeo('BoxGeometry', 5.0, 1.8, 2.8), getSharedMaterial(0x6d4c41 ));
        barn.position.y = 0.9;
        barn.castShadow = true;
        barn.receiveShadow = true;
        group.add(barn);
        const roof = new THREE.Mesh(getSharedGeo('CylinderGeometry', 1.4, 1.4, 5.0, 3), getSharedMaterial(0x3e2723 ));
        roof.position.y = 2.2;
        roof.rotation.z = Math.PI / 2;
        roof.rotation.x = Math.PI / 2;
        group.add(roof);
        const fence = new THREE.Mesh(getSharedGeo('BoxGeometry', 5.0, 0.4, 5.0), new THREE.MeshBasicMaterial({ color: 0x4e342e, wireframe: true }));
        fence.position.y = 0.2;
        group.add(fence);
    } else if (entity.type === "loadhouse") {
        const platform = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.0, 0.4, 4.0), getSharedMaterial(0x5d4037 ));
        platform.position.y = 0.2;
        group.add(platform);
        const trimMat = getSharedMaterial(teamColor );
        const tN = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.2, 0.1, 0.1), trimMat);
        tN.position.set(0, 0.45, -2.05);
        const tS = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.2, 0.1, 0.1), trimMat);
        tS.position.set(0, 0.45, 2.05);
        const tE = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.1, 0.1, 4.0), trimMat);
        tE.position.set(2.05, 0.45, 0);
        const tW = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.1, 0.1, 4.0), trimMat);
        tW.position.set(-2.05, 0.45, 0);
        group.add(tN, tS, tE, tW);
        if (entity.hasHorse) {
            const wagonGroup = new THREE.Group();
            wagonGroup.name = "wagonGroup";
            const wagonGeo = getSharedGeo('BoxGeometry', 2.0, 0.8, 1.2);
            const wagon = new THREE.Mesh(wagonGeo, getSharedMaterial(0x8d6e63 ));
            wagon.position.set(0, 0.8, -0.4);
            wagonGroup.add(wagon);
            const horseGeo = getSharedGeo('BoxGeometry', 0.8, 1.2, 1.6);
            const horse = new THREE.Mesh(horseGeo, getSharedMaterial(0x4e342e ));
            horse.position.set(0, 0.8, 1.2);
            wagonGroup.add(horse);
            if (entity.wagonAway) wagonGroup.visible = false;
            group.add(wagonGroup);
        } else {
            const emptySpace = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.6, 0.2, 1.0), getSharedMaterial(0x3e2723 ));
            emptySpace.position.set(0, 0.5, 0);
            group.add(emptySpace);
        }
        const cratesGroup = new THREE.Group();
        const crateGeo = getSharedGeo('BoxGeometry', 0.6, 0.6, 0.6);
        const crateMat = getSharedMaterial(0xdeb887 );
        const cratePositions = [
            [-1.8, 0.7, -1.8], [-1.0, 0.7, -2.0], [1.8, 0.7, -1.8], [2.0, 0.7, -1.0],
            [1.8, 0.7, 1.8], [1.0, 0.7, 2.0], [-1.8, 0.7, 1.8], [-2.0, 0.7, 1.0]
        ];
        cratePositions.forEach(pos => {
            const crate = new THREE.Mesh(crateGeo, crateMat);
            crate.position.set(pos[0], pos[1], pos[2]);
            crate.rotation.y = GameRNG.vfx.next() * Math.PI;
            crate.visible = false;
            cratesGroup.add(crate);
        });
        group.add(cratesGroup);
        entity.cratesGroup = cratesGroup;
    } else if (entity.type === "wall_column") {
        const isDamaged = entity.originalHeight && entity.blocks && entity.blocks.length < entity.originalHeight;
        const actualH = isDamaged ? entity.blocks.length : (entity.exactHeight !== undefined ? entity.exactHeight : (entity.height !== undefined ? entity.height : 1));
        let geo;
        let baseH = actualH;
        if (actualH <= 0.11 && !entity.isRamp) {
            geo = new THREE.BoxGeometry(1.0, 0.2, 1.0);
            const pos = geo.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                const vx = pos.getX(i);
                const vz = pos.getZ(i);
                const terrainY = getTerrainHeight(entity.x + vx, entity.z + vz);
                pos.setY(i, (terrainY - entity.y) + (pos.getY(i) > 0 ? 0.2 : 0));
            }
            geo.computeVertexNormals();
        } else {
            baseH = (entity.isRamp && !isDamaged) ? Math.max(3.0, actualH + 2.0) : actualH;
            if (entity.isPlanned) {
                geo = getSharedGeo('BoxGeometry', 1.05, baseH + 0.05, 1.05);
            } else {
                geo = getSharedGeo('BoxGeometry', 1.0, baseH, 1.0);
            }
        }
        if (entity.isRamp && !isDamaged && entity.rampDx !== undefined) {
            geo = geo.clone();
            const pos = geo.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                if (pos.getY(i) > 0) {
                    const vx = pos.getX(i);
                    const vz = pos.getZ(i);
                    const dot = vx * entity.rampDx + vz * entity.rampDz;
                    const extraH = dot * Math.tan(entity.rampSlope * Math.PI / 180);
                    const desiredLocalY = (actualH / 2) + extraH;
                    pos.setY(i, desiredLocalY);
                }
            }
            geo.computeVertexNormals();
        }
        let mat;
        let mesh;
        const canMergeWallCol = !entity.isPlanned && !entity.isRamp && !isDamaged && actualH > 0.11 && (entity.isOuterWall || entity.isCrenulated);
        if (entity.isPlanned) {
            mat = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 });
        } else {
            const matColor = entity.material === "wood" ? 0x8d6e63 : 0x9e9e9e;
            mat = getSharedMaterial(matColor, {roughness: 0.9, flatShading: true});
        }
        if (canMergeWallCol) {
            const wallKey = `wall_${baseH}_${entity.material}_${!!entity.isOuterWall}_${!!entity.isCrenulated}`;
            const matColor = entity.material === "wood" ? 0x8d6e63 : 0x9e9e9e;
            if (!_mergedMeshGeoCache[wallKey]) {
                const wParts = [
                    { geometry: geo, position: [0, actualH / 2, 0], color: matColor }
                ];
                if (entity.isOuterWall) {
                    const cGeo = getSharedGeo('BoxGeometry', 0.4, 0.4, 0.4);
                    for (let cx = -0.3; cx <= 0.3; cx += 0.6) {
                        for (let cz = -0.3; cz <= 0.3; cz += 0.6) {
                            wParts.push({ geometry: cGeo, position: [cx, (actualH / 2) + (baseH / 2) + 0.2, cz], color: matColor });
                        }
                    }
                }
                if (entity.isCrenulated) {
                    wParts.push({ geometry: _getSharedWallCrenSlopeGeo(), position: [0, actualH + 0.25, 0], color: matColor });
                    wParts.push({ geometry: getSharedGeo('BoxGeometry', 0.5, 1.0, 0.5), position: [0, actualH + 0.5, 0], color: matColor });
                }
                _mergedMeshGeoCache[wallKey] = mergeStaticGeometries(wParts);
            }
            mesh = new THREE.Mesh(_mergedMeshGeoCache[wallKey], getSharedVertexColorMaterial({ roughness: 0.9, flatShading: true }));
            mesh.position.y = 0;
        } else {
            mesh = new THREE.Mesh(geo, mat);
            if (entity.isOuterWall) {
                const crenMat = getSharedMaterial(entity.material === "wood" ? 0x8d6e63 : 0x9e9e9e, {roughness: 0.9, flatShading: true});
                for (let cx = -0.3; cx <= 0.3; cx += 0.6) {
                    for (let cz = -0.3; cz <= 0.3; cz += 0.6) {
                        const cMesh = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.4, 0.4, 0.4), crenMat);
                        cMesh.position.set(cx, (baseH / 2) + 0.2, cz);
                        mesh.add(cMesh);
                    }
                }
            }
            if (actualH <= 0.11) mesh.position.y = 0;
            else mesh.position.y = actualH / 2;
        }
        mesh.castShadow = !entity.isPlanned;
        mesh.receiveShadow = !entity.isPlanned;
        group.add(mesh);
        
        if (!entity.isPlanned && actualH > 0 && !isDamaged) {
            if (buildingGridDirty) rebuildBuildingGrid();
            const isWall = (e) => (e.type === "wall_column" || e.type === "gatehouse" || e.type === "tower") && e.faction === entity.faction && !e.isPlanned && e.state !== "dead";
            const getWallAt = (x, z) => {
                const cell = buildingGrid[getSpatialCell(x, z)];
                if (!cell) return undefined;
                for (let i = 0; i < cell.length; i++) {
                    const e = cell[i];
                    if (Math.abs(e.x - x) < 0.1 && Math.abs(e.z - z) < 0.1 && isWall(e)) return e;
                }
                return undefined;
            };
            
            const wedgeMat = mat;
            
            const getMinIdForGap = (gx, gz) => {
                const n1 = getWallAt(gx + 1, gz);
                const n2 = getWallAt(gx - 1, gz);
                const n3 = getWallAt(gx, gz + 1);
                const n4 = getWallAt(gx, gz - 1);
                let minId = Infinity;
                if (n1) minId = Math.min(minId, n1.id);
                if (n2) minId = Math.min(minId, n2.id);
                if (n3) minId = Math.min(minId, n3.id);
                if (n4) minId = Math.min(minId, n4.id);
                return minId;
            };

            const diagonals = [
                { dx: 1, dz: 1 }, { dx: 1, dz: -1 }, { dx: -1, dz: 1 }, { dx: -1, dz: -1 }
            ];
            diagonals.forEach(diag => {
                const nx = entity.x + diag.dx;
                const nz = entity.z + diag.dz;
                const neighbor = getWallAt(nx, nz);
                if (neighbor) {
                    const gx1 = entity.x + diag.dx;
                    const gz1 = entity.z;
                    const gx2 = entity.x;
                    const gz2 = entity.z + diag.dz;
                    const w1 = getWallAt(gx1, gz1);
                    const w2 = getWallAt(gx2, gz2);
                    
                    const nHeight = (neighbor.exactHeight !== undefined ? neighbor.exactHeight : (neighbor.height !== undefined ? neighbor.height : 1));
                    const minH = Math.min(actualH, nHeight);
                    
                    if (!w1 && entity.id === getMinIdForGap(gx1, gz1)) {
                        const wedge = createCosmeticWedge(
                            {x: diag.dx/2, z: diag.dz/2}, 
                            {x: diag.dx/2, z: -diag.dz/2}, 
                            {x: diag.dx*1.5, z: diag.dz/2},
                            entity, minH, wedgeMat
                        );
                        group.add(wedge);
                    }
                    if (!w2 && entity.id === getMinIdForGap(gx2, gz2)) {
                        const wedge = createCosmeticWedge(
                            {x: diag.dx/2, z: diag.dz/2}, 
                            {x: -diag.dx/2, z: diag.dz/2}, 
                            {x: diag.dx/2, z: diag.dz*1.5},
                            entity, minH, wedgeMat
                        );
                        group.add(wedge);
                    }
                }
            });
        }
        if (entity.isCrenulated && !entity.isRamp && actualH > 0 && !isDamaged && !canMergeWallCol) {
            const crenSlope = _getSharedWallCrenSlopeGeo();
            const meshSlope = new THREE.Mesh(crenSlope, mat);
            meshSlope.position.y = actualH + 0.25;
            meshSlope.castShadow = !entity.isPlanned;
            group.add(meshSlope);
            const crenTop = getSharedGeo('BoxGeometry', 0.5, 1.0, 0.5);
            const meshTop = new THREE.Mesh(crenTop, mat);
            meshTop.position.y = actualH + 0.5;
            meshTop.castShadow = !entity.isPlanned;
            group.add(meshTop);
        }
    } else if (entity.type === "tower") {
        let mat;
        const matColor = entity.material === "wood" ? 0x8d6e63 : 0x9e9e9e;
        if (entity.isPlanned) {
            mat = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 });
        } else {
            mat = getSharedMaterial(matColor, {roughness: 0.9, flatShading: true});
        }
        const visualRadius = Math.max(0.5, ((entity.dimX || (entity.radius ? entity.radius * 2 + 1 : 3)) / 2.0) - 0.15);
        const numCrens = Math.max(8, Math.floor(visualRadius * 4));
        if (!entity.isPlanned) {
            const tKey = `tower_${visualRadius.toFixed(3)}_${entity.height}_${entity.material}`;
            if (!_mergedMeshGeoCache[tKey]) {
                const colGeo = getSharedGeo('CylinderGeometry', visualRadius, visualRadius, entity.height, 24);
                const rimGeo = new THREE.TorusGeometry(visualRadius - 0.1, 0.25, 8, 24);
                const crenGeo = getSharedGeo('BoxGeometry', 0.5, 1.0, 0.5);
                const tParts = [
                    { geometry: colGeo, position: [0, entity.height / 2, 0], color: matColor },
                    { geometry: rimGeo, position: [0, entity.height, 0], rotation: [Math.PI / 2, 0, 0], color: matColor }
                ];
                for (let i = 0; i < numCrens; i++) {
                    const angle = (i / numCrens) * Math.PI * 2;
                    tParts.push({
                        geometry: crenGeo,
                        position: [Math.cos(angle) * (visualRadius - 0.25), entity.height + 0.5, Math.sin(angle) * (visualRadius - 0.25)],
                        rotation: [0, -angle, 0],
                        color: matColor
                    });
                }
                _mergedMeshGeoCache[tKey] = mergeStaticGeometries(tParts);
                rimGeo.dispose();
            }
            const tMesh = new THREE.Mesh(_mergedMeshGeoCache[tKey], getSharedVertexColorMaterial({ roughness: 0.9, flatShading: true }));
            tMesh.castShadow = true;
            tMesh.receiveShadow = true;
            tMesh.isCosmetic = true;
            group.add(tMesh);
        } else {
            const colGeo = getSharedGeo('CylinderGeometry', visualRadius, visualRadius, entity.height, 24);
            const mesh = new THREE.Mesh(colGeo, mat);
            mesh.position.set(0, entity.height / 2, 0);
            mesh.isCosmetic = true;
            group.add(mesh);
            const rimGeo = new THREE.TorusGeometry(visualRadius - 0.1, 0.25, 8, 24);
            const rim = new THREE.Mesh(rimGeo, mat);
            rim.rotation.x = Math.PI / 2;
            rim.position.y = entity.height;
            rim.isCosmetic = true;
            group.add(rim);
            for (let i = 0; i < numCrens; i++) {
                const angle = (i / numCrens) * Math.PI * 2;
                const cx = Math.cos(angle) * (visualRadius - 0.25);
                const cz = Math.sin(angle) * (visualRadius - 0.25);
                const crenGeo = getSharedGeo('BoxGeometry', 0.5, 1.0, 0.5);
                const meshTop = new THREE.Mesh(crenGeo, mat);
                meshTop.position.set(cx, entity.height + 0.5, cz);
                meshTop.rotation.y = -angle;
                meshTop.isCosmetic = true;
                meshTop.userData.isCren = true;
                group.add(meshTop);
            }
        }
        // Add doors for connected walls using spatial buildingGrid lookup
        if (buildingGridDirty) rebuildBuildingGrid();
        const doorRange = visualRadius + 5.0;
        const minCX = Math.max(0, Math.floor((entity.x - doorRange + MAP_HALF_W) / SPATIAL_CELL_SIZE));
        const maxCX = Math.min(SPATIAL_WIDTH - 1, Math.floor((entity.x + doorRange + MAP_HALF_W) / SPATIAL_CELL_SIZE));
        const minCZ = Math.max(0, Math.floor((entity.z - doorRange + MAP_HALF_H) / SPATIAL_CELL_SIZE));
        const maxCZ = Math.min(SPATIAL_HEIGHT - 1, Math.floor((entity.z + doorRange + MAP_HALF_H) / SPATIAL_CELL_SIZE));
        const seenWallDoors = new Set();
        for (let cz = minCZ; cz <= maxCZ; cz++) {
            for (let cx = minCX; cx <= maxCX; cx++) {
                const cell = buildingGrid[cz * SPATIAL_WIDTH + cx];
                if (!cell) continue;
                for (let ci = 0; ci < cell.length; ci++) {
                    const w = cell[ci];
                    if (seenWallDoors.has(w)) continue;
                    seenWallDoors.add(w);
                    if ((w.type === "wall_column" || w.type === "gatehouse" || w.type === "wall_ramp" || (w.type === "tower" && w !== entity)) && !w.isPlanned && !w.isDead && w.faction === entity.faction) {
                        const wRadius = (w.dimX !== undefined ? w.dimX : (w.radius ? w.radius * 2 : 1)) / 2.0;
                        if (Math.abs(w.x - entity.x) <= visualRadius + wRadius + 0.5 && Math.abs(w.z - entity.z) <= visualRadius + wRadius + 0.5) {
                            const wRoofY = w.y + (w.type === "wall_column" && w.blocks ? w.blocks.length : (w.height || 2.0));
                            if (entity.y + entity.height >= wRoofY + 1.8) {
                                let wallAngle = Math.atan2(w.z - entity.z, w.x - entity.x);
                                let doorX = Math.cos(wallAngle) * (visualRadius - 0.2);
                                let doorZ = Math.sin(wallAngle) * (visualRadius - 0.2);
                                const doorGeo = getSharedGeo('BoxGeometry', 1.0, 1.5, 0.5);
                                const doorMat = getSharedMaterial(0x3e2723, {roughness: 1.0});
                                const door = new THREE.Mesh(doorGeo, doorMat);
                                door.position.set(doorX, wRoofY - entity.y + 0.75, doorZ);
                                door.rotation.y = -wallAngle;
                                door.isCosmetic = true;
                                group.add(door);
                            }
                        }
                    }
                }
            }
        }
    } else if (entity.type === "gatehouse") {
        const dimX = entity.dimX || 1;
        const dimY = entity.dimY || 1;
        const dimZ = entity.dimZ || 1;
        if (entity.isPlanned) {
            const mat = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 });
            const mesh = new THREE.Mesh(getSharedGeo('BoxGeometry', dimX, dimY, dimZ), mat);
            mesh.position.y = dimY / 2;
            group.add(mesh);
        } else {
            const matColor = entity.material === "wood" ? 0x8d6e63 : 0x757575;
            // Invisible Hitbox for Raycasting (selection/clicking)
            const hitBox = new THREE.Mesh(getSharedGeo('BoxGeometry', dimX, dimY, dimZ), getSharedHiddenHitboxMaterial());
            hitBox.position.y = dimY / 2;
            group.add(hitBox);
            // Merged Top Surface + 4 Corner Pillars
            const topThickness = 0.5;
            const pW = 0.25;
            const pH = dimY - topThickness;
            const frameKey = `gh_frame_${dimX}_${dimY}_${dimZ}_${entity.material}`;
            if (!_mergedMeshGeoCache[frameKey]) {
                const topGeo = getSharedGeo('BoxGeometry', dimX, topThickness, dimZ);
                const pillarGeo = getSharedGeo('BoxGeometry', pW, pH, pW);
                const frameParts = [
                    { geometry: topGeo, position: [0, dimY - (topThickness / 2), 0], color: matColor },
                    { geometry: pillarGeo, position: [-dimX/2 + pW/2, pH / 2, -dimZ/2 + pW/2], color: matColor },
                    { geometry: pillarGeo, position: [ dimX/2 - pW/2, pH / 2, -dimZ/2 + pW/2], color: matColor },
                    { geometry: pillarGeo, position: [-dimX/2 + pW/2, pH / 2,  dimZ/2 - pW/2], color: matColor },
                    { geometry: pillarGeo, position: [ dimX/2 - pW/2, pH / 2,  dimZ/2 - pW/2], color: matColor }
                ];
                _mergedMeshGeoCache[frameKey] = mergeStaticGeometries(frameParts);
            }
            const frameMesh = new THREE.Mesh(_mergedMeshGeoCache[frameKey], getSharedVertexColorMaterial({ roughness: 0.8, flatShading: true }));
            frameMesh.castShadow = true;
            frameMesh.receiveShadow = true;
            group.add(frameMesh);
            // Merged Metal Bar Gate (Portcullis Cage) preserving name="gatehouseDoor"
            const doorKey = `gh_door_${dimX}_${dimY}_${dimZ}`;
            if (!_mergedMeshGeoCache[doorKey]) {
                const doorParts = [];
                const barGeo = getSharedGeo('BoxGeometry', 0.08, pH, 0.08);
                const numBarsX = Math.max(2, Math.floor((dimX - pW*2) * 3));
                const spacingX = (dimX - pW*2) / numBarsX;
                for (let i = 0; i <= numBarsX; i++) {
                    doorParts.push({ geometry: barGeo, position: [-dimX/2 + pW + i*spacingX, pH/2, dimZ/2 - pW/2], color: 0x333333 });
                    doorParts.push({ geometry: barGeo, position: [-dimX/2 + pW + i*spacingX, pH/2, -dimZ/2 + pW/2], color: 0x333333 });
                }
                const numBarsZ = Math.max(2, Math.floor((dimZ - pW*2) * 3));
                const spacingZ = (dimZ - pW*2) / numBarsZ;
                for (let i = 0; i <= numBarsZ; i++) {
                    doorParts.push({ geometry: barGeo, position: [dimX/2 - pW/2, pH/2, -dimZ/2 + pW + i*spacingZ], color: 0x333333 });
                    doorParts.push({ geometry: barGeo, position: [-dimX/2 + pW/2, pH/2, -dimZ/2 + pW + i*spacingZ], color: 0x333333 });
                }
                const hBandGeo = getSharedGeo('BoxGeometry', dimX - pW, 0.08, dimZ - pW);
                for (let y = 0.8; y < pH; y += 0.8) {
                    doorParts.push({ geometry: hBandGeo, position: [0, y, 0], color: 0x333333 });
                }
                _mergedMeshGeoCache[doorKey] = mergeStaticGeometries(doorParts);
            }
            const gateDoorMesh = new THREE.Mesh(_mergedMeshGeoCache[doorKey], getSharedVertexColorMaterial({ metalness: 0.8, roughness: 0.5 }));
            gateDoorMesh.name = "gatehouseDoor";
            if (entity.isOpen) gateDoorMesh.visible = false;
            group.add(gateDoorMesh);
        }
    } else if (["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "carpenter", "jeweler", "whitesmith"].includes(entity.type)) {
        // Generic wood production workshop with custom decorations
        const baseBuild = new THREE.Mesh(getSharedGeo('BoxGeometry', 3.0, 2.0, 3.0), getSharedMaterial(BUILDING_TYPES[entity.type].color ));
        baseBuild.position.y = 1.0;
        baseBuild.castShadow = true;
        baseBuild.receiveShadow = true;
        group.add(baseBuild);
        const roof = new THREE.Mesh(getSharedGeo('ConeGeometry', 2.3, 1.2, 4), getSharedMaterial(teamColor ));
        roof.position.set(0, 2.6, 0);
        roof.rotation.y = Math.PI/4;
        group.add(roof);
        let cx = 0, cz = 0;
        if (entity.type === "poleturner") { cz = -0.9; }
        else if (entity.type === "gruntshop") { cx = -0.9; cz = -0.9; }
        else if (entity.type === "blacksmith") { cx = -0.9; }
        else if (entity.type === "knightarms") { cx = -0.9; cz = 0.9; }
        else if (entity.type === "fletcher") { cz = 0.9; }
        else if (entity.type === "tailor") { cx = 0.9; cz = 0.9; }
        else if (entity.type === "armorer") { cx = 0.9; }
        if (entity.type !== "carpenter" && entity.type !== "jeweler" && entity.type !== "whitesmith") {
            const chimney = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.5, 1.5, 0.5), getSharedMaterial(BUILDING_TYPES[entity.type].color ));
            chimney.position.set(cx, 2.5, cz);
            group.add(chimney);
        } else {
            entity.lanternMaterials = [];
            const corners = [
                {x: 1.4, z: 1.4}, {x: -1.4, z: 1.4},
                {x: 1.4, z: -1.4}, {x: -1.4, z: -1.4}
            ];
            corners.forEach(c => {
                const lanternGeo = getSharedGeo('BoxGeometry', 0.25, 0.4, 0.25);
                const lanternMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x000000 });
                const lantern = new THREE.Mesh(lanternGeo, lanternMat);
                lantern.position.set(c.x, 2.0, c.z);
                group.add(lantern);
                entity.lanternMaterials.push(lanternMat);
            });
        }
        const workshopIconMap = {
            poleturner: "poleturner",
            gruntshop: "axe",
            blacksmith: "blacksmith",
            fletcher: "bow",
            knightarms: "knightarms",
            tailor: "tailor",
            armorer: "armorer",
            carpenter: "furniture",
            jeweler: "gem",
            whitesmith: "fine_wares"
        };
        const signIconKey = workshopIconMap[entity.type];
        if (signIconKey) {
            const signMat = _getSharedWorkshopSignMaterial(entity.type, signIconKey);
            const sign = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.7, 0.7, 0.1), signMat);
            sign.position.set(0, 3.8, 0);
            const signPost = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.05, 0.05, 0.8, 4), getSharedMaterial(0x3e2723 ));
            signPost.position.set(0, 3.2, 0);
            group.add(signPost);
            group.add(sign);
        }
    } else if (entity.type === "king" || (entity.type === "soldier" && entity.weapon === "RoyalKnight")) {
        const isRK = entity.weapon === "RoyalKnight";
        const yShift = entity.hasHorse ? 0.8 : 0.0;
        const rkGoldKey = `${isRK ? "rk" : "king"}_gold_${!!entity.hasHorse}`;
        if (!_mergedMeshGeoCache[rkGoldKey]) {
            const goldParts = [
                { geometry: getSharedGeo('CylinderGeometry', 0.45, 0.45, 1.3, 8), position: [0, 0.65 + yShift, 0], color: 0xffd700 }
            ];
            if (isRK) {
                goldParts.push({ geometry: getSharedGeo('CylinderGeometry', 0.32, 0.32, 0.4, 8), position: [0, 1.6 + yShift, 0], color: 0xffd700 });
            }
            _mergedMeshGeoCache[rkGoldKey] = mergeStaticGeometries(goldParts);
        }
        const rkGoldMesh = new THREE.Mesh(_mergedMeshGeoCache[rkGoldKey], getSharedMaterial(0xffd700, { roughness: 0.2, metalness: 0.9 }));
        rkGoldMesh.castShadow = true;
        group.add(rkGoldMesh);

        const rkMatteKey = `${isRK ? "rk" : "king"}_matte_${entity.faction}_${!!entity.hasHorse}`;
        if (!_mergedMeshGeoCache[rkMatteKey]) {
            const matteParts = [
                { geometry: getSharedGeo('CylinderGeometry', 0.48, 0.48, 0.15, 8), position: [0, 0.55 + yShift, 0], color: teamColor },
                { geometry: getSharedGeo('SphereGeometry', 0.3, 8, 8), position: [0, 1.45 + yShift, 0], color: 0xffcc80 },
                { geometry: getSharedGeo('BoxGeometry', 0.8, 1.2, 0.08), position: [0, 0.7 + yShift, -0.45], rotation: [0.12, 0, 0], color: teamColor }
            ];
            if (isRK) {
                matteParts.push({ geometry: getSharedGeo('ConeGeometry', 0.12, 0.5, 5), position: [0, 1.85 + yShift, -0.08], rotation: [-0.4, 0, 0], color: teamColor });
            } else {
                matteParts.push({ geometry: getSharedGeo('CylinderGeometry', 0.24, 0.24, 0.12, 8), position: [0, 1.7 + yShift, 0], color: 0xffd700 });
                const spikeGeo = getSharedGeo('ConeGeometry', 0.06, 0.2, 4);
                for (let i = 0; i < 5; i++) {
                    const angle = (i / 5) * Math.PI * 2;
                    matteParts.push({ geometry: spikeGeo, position: [Math.cos(angle) * 0.22, 1.84 + yShift, Math.sin(angle) * 0.22], color: 0xffd700 });
                }
            }
            if (entity.hasHorse) {
                matteParts.push({ geometry: getSharedGeo('BoxGeometry', 0.8, 1.2, 1.8), position: [0, 0.6, 0], color: 0x4e342e });
                matteParts.push({ geometry: getSharedGeo('BoxGeometry', 0.4, 0.5, 0.6), position: [0, 1.3, 1.0], color: 0x4e342e });
            }
            _mergedMeshGeoCache[rkMatteKey] = mergeStaticGeometries(matteParts);
        }
        const rkMatteMesh = new THREE.Mesh(_mergedMeshGeoCache[rkMatteKey], getSharedVertexColorMaterial());
        rkMatteMesh.castShadow = true;
        group.add(rkMatteMesh);

        if (isRK) {
            group.scale.set(0.9, 0.9, 0.9);
        }
    } else if (entity.type === "peasant") {
        const pKey = `peasant_${entity.faction}`;
        if (!_mergedMeshGeoCache[pKey]) {
            _mergedMeshGeoCache[pKey] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.24, 0.28, 0.72, 6), position: [0, 0.36, 0], color: 0x8d6e63 },
                { geometry: getSharedGeo('CylinderGeometry', 0.25, 0.25, 0.08, 6), position: [0, 0.76, 0], color: teamColor },
                { geometry: getSharedGeo('SphereGeometry', 0.18, 8, 8), position: [0, 0.96, 0], color: 0xffcc80 },
                { geometry: getSharedGeo('ConeGeometry', 0.38, 0.18, 6), position: [0, 1.1, 0], color: 0xd7ccc8 }
            ]);
        }
        const pBody = new THREE.Mesh(_mergedMeshGeoCache[pKey], getSharedVertexColorMaterial());
        pBody.castShadow = true;
        group.add(pBody);
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.35, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 6;
        if (!_mergedWeaponGeoCache["peasant_tool"]) {
            _mergedWeaponGeoCache["peasant_tool"] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.02, 0.02, 0.8, 4), position: [0, 0.2, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('BoxGeometry', 0.16, 0.03, 0.05), position: [0, 0.58, 0.06], color: 0xb0bec5 }
            ]);
        }
        toolGroup.add(new THREE.Mesh(_mergedWeaponGeoCache["peasant_tool"], getSharedVertexColorMaterial()));
        group.add(toolGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Assassin") {
        const bodyMat = getSharedMaterial(0x111111, {transparent: true, opacity: 1.0}); // All black
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.3, 0.35, 1.0, 8), bodyMat);
        body.position.y = 0.5;
        body.castShadow = true;
        body.name = "assassinBody";
        group.add(body);
        const headMat = getSharedMaterial(0x111111, {transparent: true, opacity: 1.0});
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.25, 8, 8), headMat);
        head.position.y = 1.15;
        head.name = "assassinHead";
        group.add(head);
        // Sash (team color)
        const sashMat = getSharedMaterial(teamColor, {transparent: true, opacity: 1.0});
        const sash = new THREE.Mesh(getSharedGeo('TorusGeometry', 0.35, 0.05, 8, 12), sashMat);
        sash.rotation.x = Math.PI / 4;
        sash.position.y = 0.5;
        sash.name = "assassinSash";
        group.add(sash);
        // Skull Mask (hidden until kill, facing +z)
        const maskGroup = new THREE.Group();
        maskGroup.name = "assassinMask";
        maskGroup.visible = (entity && entity.killCount > 0);
        const maskMat = getSharedMaterial(0xffffff );
        const dome = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.18, 16, 16), maskMat);
        dome.scale.set(1, 0.9, 0.4);
        dome.position.set(0, 1.18, 0.22);
        maskGroup.add(dome);
        const cheeks = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.28, 0.08, 0.06), maskMat);
        cheeks.position.set(0, 1.10, 0.23);
        maskGroup.add(cheeks);
        const socketMat = getSharedMaterial(0x000000 );
        const eyeR = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.045, 0.045, 0.02, 8), socketMat);
        eyeR.rotation.x = Math.PI / 2;
        eyeR.position.set(-0.06, 1.15, 0.28);
        maskGroup.add(eyeR);
        const eyeL = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.045, 0.045, 0.02, 8), socketMat);
        eyeL.rotation.x = Math.PI / 2;
        eyeL.position.set(0.06, 1.15, 0.28);
        maskGroup.add(eyeL);
        const nose = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.03, 0.06, 3), socketMat);
        nose.scale.set(1, 1, 0.25);
        nose.position.set(0, 1.10, 0.28);
        maskGroup.add(nose);
        const jaw = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.16, 0.15, 0.05), maskMat);
        jaw.position.set(0, 1.025, 0.22);
        maskGroup.add(jaw);
        for (let i = -2; i <= 2; i++) {
            const tooth = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.01, 0.12, 0.02), socketMat);
            tooth.position.set(i * 0.03, 1.01, 0.24);
            maskGroup.add(tooth);
        }
        group.add(maskGroup);
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.4, 0.6, 0.2);
        toolGroup.rotation.x = Math.PI / 4;
        const katanaMat = getSharedMaterial(0x90a4ae, {transparent: true, opacity: 1.0});
        const katana = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.02, 0.8, 0.06), katanaMat);
        katana.position.y = 0.4;
        katana.name = "assassinKatana";
        toolGroup.add(katana);
        group.add(toolGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Spy") {
        let shirtColor = 0x222222;
        let hatColor = 0xffffff;
        if (entity.isDisguised) {
            if (areAllies(entity.faction, localFaction)) shirtColor = 0x800080; // Purple for own/ally player
            else shirtColor = 0xffffff; // Disguised for enemy
        }
        const bodyMat = new THREE.MeshStandardMaterial({ color: shirtColor });
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.24, 0.28, 0.72, 6), bodyMat);
        body.position.y = 0.36;
        body.castShadow = true;
        body.name = "spyBody";
        group.add(body);
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.18, 8, 8), getSharedMaterial(0xffcc80 ));
        head.position.y = 0.96;
        group.add(head);
        const hat = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.3, 0.15, 8), getSharedMaterial(hatColor ));
        hat.position.y = 1.1;
        group.add(hat);
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.35, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 6;
        const dagger = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.02, 0.3, 0.05), getSharedMaterial(0xb0bec5 ));
        dagger.position.y = 0.15;
        toolGroup.add(dagger);
        group.add(toolGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Grunt") {
        // Look like a peasant but with a black shirt and small black hat
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.24, 0.28, 0.72, 6), getSharedMaterial(0x222222 )); // Black shirt
        body.position.y = 0.36;
        body.castShadow = true;
        group.add(body);
        const collar = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.25, 0.25, 0.08, 6), getSharedMaterial(teamColor ));
        collar.position.y = 0.76;
        group.add(collar);
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.18, 8, 8), getSharedMaterial(0xffcc80 ));
        head.position.y = 0.96;
        group.add(head);
        // Small black hat (smaller than peasant straw hat)
        const hat = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.25, 0.15, 6), getSharedMaterial(0x222222 ));
        hat.position.y = 1.1;
        group.add(hat);
        // Tool in hand (Small Club)
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.35, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 6;
        const club = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.05, 0.02, 0.6, 6), getSharedMaterial(0x5d4037 ));
        club.position.y = 0.3;
        toolGroup.add(club);
        group.add(toolGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Thug") {
        const thugGroup = new THREE.Group();
        // Look like a peasant with a black shirt and no hat. Eyepatch, scar, evil goatee.
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.25, 0.30, 0.72, 6), getSharedMaterial(0x222222 )); // Black shirt, slightly buff
        body.position.y = 0.36;
        body.castShadow = true;
        thugGroup.add(body);
        // Leather boots
        const boots = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.31, 0.31, 0.2, 6), getSharedMaterial(0x5d4037 ));
        boots.position.y = 0.1;
        thugGroup.add(boots);
        const collar = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.26, 0.26, 0.08, 6), getSharedMaterial(teamColor ));
        collar.position.y = 0.76;
        thugGroup.add(collar);
        const headGroup = new THREE.Group();
        headGroup.position.y = 0.96;
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.18, 8, 8), getSharedMaterial(0xffcc80 ));
        headGroup.add(head);
        // Eyepatch
        const eyepatch = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.12, 0.06, 0.05), getSharedMaterial(0x111111 ));
        eyepatch.position.set(-0.06, 0.04, 0.17);
        eyepatch.rotation.z = -Math.PI / 12;
        headGroup.add(eyepatch);
        const eyepatchStrap = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.182, 0.182, 0.012, 16), getSharedMaterial(0x111111 ));
        eyepatchStrap.position.set(0, 0.04, 0);
        eyepatchStrap.rotation.z = -Math.PI / 12;
        headGroup.add(eyepatchStrap);
        // Scar (vertical, underneath eyepatch)
        const scar = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.02, 0.14, 0.05), getSharedMaterial(0xd32f2f ));
        scar.position.set(-0.06, 0.04, 0.16);
        scar.rotation.z = 0;
        headGroup.add(scar);
        // Goatee
        const goatee = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.08, 0.12, 4), getSharedMaterial(0x222222 ));
        goatee.position.set(0, -0.10, 0.14);
        goatee.rotation.x = Math.PI / 8;
        headGroup.add(goatee);
        thugGroup.add(headGroup);
        // Tool in hand (Club/Shiv)
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.38, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 4;
        const club = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.04, 0.02, 0.6, 6), getSharedMaterial(0x4e342e ));
        club.position.y = 0.3;
        toolGroup.add(club);
        const spikes = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.12, 0.2, 0.12), getSharedMaterial(0x90a4ae, {metalness: 0.8}));
        spikes.position.y = 0.55;
        toolGroup.add(spikes);
        thugGroup.add(toolGroup);
        thugGroup.scale.set(1.08, 1.08, 1.08);
        group.add(thugGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Slinger") {
        // Look like a peasant with a white shirt and no hat. Has a sling.
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.24, 0.28, 0.72, 6), getSharedMaterial(0xffffff )); // White shirt
        body.position.y = 0.36;
        body.castShadow = true;
        group.add(body);
        const collar = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.25, 0.25, 0.08, 6), getSharedMaterial(teamColor ));
        collar.position.y = 0.76;
        group.add(collar);
        const headGroup = new THREE.Group();
        headGroup.position.y = 0.96;
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.18, 8, 8), getSharedMaterial(0xffcc80 ));
        headGroup.add(head);
        group.add(headGroup);
        // Tool in hand (Sling)
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.35, 0.5, 0.0);
        // Sling strings (V shape)
        const string1 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.01, 0.01, 0.4, 4), getSharedMaterial(0x5d4037 ));
        string1.position.y = 0.2;
        string1.position.x = 0.05;
        string1.rotation.z = Math.PI / 8;
        toolGroup.add(string1);
        const string2 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.01, 0.01, 0.4, 4), getSharedMaterial(0x5d4037 ));
        string2.position.y = 0.2;
        string2.position.x = -0.05;
        string2.rotation.z = -Math.PI / 8;
        toolGroup.add(string2);
        // Pouch at the top
        const pouch = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, 0.02, 0.08), getSharedMaterial(0x5d4037 ));
        pouch.position.y = 0.4;
        toolGroup.add(pouch);
        group.add(toolGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Doppelsoldner") {
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.28, 0.32, 0.9, 8), _getSharedDoppelsoldnerMaterial(entity.faction));
        body.position.y = 0.45;
        body.castShadow = true;
        group.add(body);
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.20, 8, 8), getSharedMaterial(0xffcc80 ));
        head.position.y = 1.05;
        head.castShadow = true;
        group.add(head);
        const hat = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.22, 0.22, 0.1, 8), getSharedMaterial(0xffd700 ));
        hat.position.y = 1.25;
        group.add(hat);
        const feather = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.04, 0.3, 0.04), getSharedMaterial(getFactionColorHex(entity.faction)));
        feather.position.set(0.15, 1.3, 0.1);
        feather.rotation.z = -Math.PI/6;
        feather.rotation.x = Math.PI/6;
        group.add(feather);
        // Greatsword
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.42, 0.4, 0.2);
        toolGroup.rotation.x = 0;
        const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.02, 1.3, 0.06), getSharedMaterial(0xcfd8dc, {metalness: 0.9, roughness: 0.1}));
        blade.position.y = 0.65;
        const hilt = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.015, 0.015, 0.3, 8), getSharedMaterial(0x3e2723 ));
        hilt.position.y = -0.15;
        const crossguard = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.04, 0.04, 0.35), getSharedMaterial(0xffd700, {metalness: 0.8}));
        crossguard.position.y = 0;
        toolGroup.add(blade);
        toolGroup.add(hilt);
        toolGroup.add(crossguard);
        group.add(toolGroup);
    } else if (entity.type === "soldier" && entity.weapon === "Brute") {
        const bruteGroup = new THREE.Group();
        // Big hulking ugly dumb peasant. Skin color body, loincloth.
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.3, 0.35, 0.72, 6), getSharedMaterial(0xe0b080 )); // Skin color, very buff
        body.position.y = 0.46; // Shifted up slightly because loincloth is at the bottom
        body.castShadow = true;
        bruteGroup.add(body);
        // Loincloth
        const loincloth = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.36, 0.36, 0.2, 6), getSharedMaterial(teamColor ));
        loincloth.position.y = 0.4;
        bruteGroup.add(loincloth);
        const headGroup = new THREE.Group();
        headGroup.position.y = 1.0;
        // Large ugly head
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.22, 8, 8), getSharedMaterial(0xe0b080 ));
        headGroup.add(head);
        // Jutting jaw
        const jaw = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.18, 0.12, 0.15), getSharedMaterial(0xe0b080 ));
        jaw.position.set(0, -0.1, 0.15);
        headGroup.add(jaw);
        // Heavy brow
        const brow = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.26, 0.05, 0.1), getSharedMaterial(0xc09060 ));
        brow.position.set(0, 0.06, 0.2);
        headGroup.add(brow);
        // Tiny eyes
        const eyeR = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.02, 4, 4), getSharedMaterial(0x111111 ));
        eyeR.position.set(0.06, 0.02, 0.21);
        headGroup.add(eyeR);
        const eyeL = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.02, 4, 4), getSharedMaterial(0x111111 ));
        eyeL.position.set(-0.06, 0.02, 0.21);
        headGroup.add(eyeL);
        bruteGroup.add(headGroup);
        // Huge simple club
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.45, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 3;
        const club = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.06, 0.03, 0.9, 6), getSharedMaterial(0x3e2723 ));
        club.position.y = 0.4;
        toolGroup.add(club);
        bruteGroup.add(toolGroup);
        bruteGroup.scale.set(1.5, 1.5, 1.5);
        group.add(bruteGroup);
    } else if (entity.type === "soldier") {
        const hasCloth = entity.armors.includes("cloth");
        const hasLeather = entity.armors.includes("leather");
        const hasChain = entity.armors.includes("chain");
        const hasPlate = entity.armors.includes("plate");
        const solKey = `sol_${entity.faction}_${hasCloth?1:0}${hasLeather?1:0}${hasChain?1:0}${hasPlate?1:0}_${entity.hasHorse?1:0}`;
        if (!_mergedMeshGeoCache[solKey]) {
            const yShift = entity.hasHorse ? 0.8 : 0.0;
            const sParts = [
                { geometry: getSharedGeo('CylinderGeometry', 0.28, 0.32, 0.9, 8), position: [0, 0.45 + yShift, 0], color: 0x78909c },
                { geometry: getSharedGeo('SphereGeometry', 0.20, 8, 8), position: [0, 1.1 + yShift, 0], color: 0xffcc80 },
                { geometry: getSharedGeo('BoxGeometry', 0.65, 0.12, 0.26), position: [0, 0.86 + yShift, 0], color: teamColor }
            ];
            if (hasCloth) sParts.push({ geometry: getSharedGeo('CylinderGeometry', 0.31, 0.35, 0.65, 8), position: [0, 0.42 + yShift, 0], color: 0xffffff });
            if (hasLeather) sParts.push({ geometry: getSharedGeo('CylinderGeometry', 0.30, 0.33, 0.4, 8), position: [0, 0.2 + yShift, 0], color: 0x5d4037 });
            if (hasChain) sParts.push({ geometry: getSharedGeo('CylinderGeometry', 0.33, 0.33, 0.36, 8), position: [0, 0.65 + yShift, 0], color: 0x455a64 });
            if (hasPlate) {
                sParts.push({ geometry: getSharedGeo('CylinderGeometry', 0.22, 0.22, 0.26, 8), position: [0, 1.25 + yShift, 0], color: 0xb0bec5 });
                sParts.push({ geometry: getSharedGeo('ConeGeometry', 0.08, 0.32, 5), position: [0, 1.45 + yShift, -0.08], rotation: [-0.4, 0, 0], color: teamColor });
            }
            if (entity.hasHorse) {
                sParts.push({ geometry: getSharedGeo('BoxGeometry', 0.8, 1.2, 1.8), position: [0, 0.6, 0], color: 0x4e342e });
                sParts.push({ geometry: getSharedGeo('BoxGeometry', 0.4, 0.5, 0.6), position: [0, 1.3, 1.0], color: 0x4e342e });
            }
            _mergedMeshGeoCache[solKey] = mergeStaticGeometries(sParts);
        }
        const solBody = new THREE.Mesh(_mergedMeshGeoCache[solKey], getSharedVertexColorMaterial({ metalness: 0.35, roughness: 0.6 }));
        solBody.castShadow = true;
        group.add(solBody);
        const weaponMesh = buildWeaponMesh(entity.weapon);
        if (weaponMesh) {
            weaponMesh.name = "weaponGroup";
            weaponMesh.position.set(0.42, entity.hasHorse ? 1.4 : 0.6, 0.2);
            group.add(weaponMesh);
        }
    } else if (entity.type === "siegeshop") {
        const bodyGeo = getSharedGeo('BoxGeometry', 5.0, 2.5, 5.0);
        const bodyMat = getSharedMaterial(0x5d4037 );
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.y = 1.25;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);
        const roofGeo = getSharedGeo('ConeGeometry', 3.8, 1.5, 4);
        const roofMat = getSharedMaterial(0x3e2723 );
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.position.y = 3.25;
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        group.add(roof);
        const gear = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.8, 0.8, 0.2, 8), getSharedMaterial(0x90a4ae ));
        gear.position.set(2.6, 1.0, 0);
        gear.rotation.z = Math.PI / 2;
        group.add(gear);
    } else if (entity.type === "siege_shield") {
        const shieldBody = new THREE.Mesh(getSharedGeo('BoxGeometry', 2.0, 2.0, 0.5), getSharedMaterial(0x8b5a2b ));
        shieldBody.position.y = 1.0;
        shieldBody.castShadow = true;
        group.add(shieldBody);
        const support = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.2, 1.5, 1.0), getSharedMaterial(0x5d4037 ));
        support.position.set(0, 0.75, -0.6);
        support.rotation.x = -Math.PI / 6;
        group.add(support);
    } else if (entity.type === "siege_ballista") {
        const chassis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.2, 0.4, 1.8), getSharedMaterial(0x5d4037 ));
        chassis.position.y = 0.4;
        chassis.castShadow = true;
        group.add(chassis);
        const bow = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.8, 0.2, 0.2), getSharedMaterial(0x3e2723 ));
        bow.name = "ballistaBow";
        bow.position.set(0, 0.8, 0.6);
        group.add(bow);
        const stock = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.3, 0.3, 1.8), getSharedMaterial(0x4e342e ));
        stock.position.set(0, 0.7, 0);
        group.add(stock);
        const wheels = [ [-0.7, 0.6], [0.7, 0.6], [-0.7, -0.6], [0.7, -0.6] ];
        wheels.forEach(pos => {
            const w = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.3, 0.3, 0.15, 8), getSharedMaterial(0x3e2723 ));
            w.position.set(pos[0], 0.3, pos[1]);
            w.rotation.z = Math.PI / 2;
            group.add(w);
        });
    } else if (entity.type === "siege_catapult") {
        const chassis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.4, 0.5, 2.2), getSharedMaterial(0x5d4037 ));
        chassis.position.y = 0.5;
        chassis.castShadow = true;
        group.add(chassis);
        const armGroup = new THREE.Group();
        armGroup.name = "catapultArmGroup";
        armGroup.position.set(0, 0.8, -0.2); // pivot point
        const arm = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.3, 1.8, 0.2), getSharedMaterial(0x3e2723 ));
        arm.position.set(0, 0.9, 0.0);
        armGroup.add(arm);
        const bowl = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.6, 0.2, 0.6), getSharedMaterial(0x4e342e ));
        bowl.position.set(0, 1.8, 0.0);
        armGroup.add(bowl);
        armGroup.rotation.x = Math.PI / 6;
        group.add(armGroup);
        const wheels = [ [-0.8, 0.8], [0.8, 0.8], [-0.8, -0.8], [0.8, -0.8] ];
        wheels.forEach(pos => {
            const w = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.4, 0.4, 0.2, 8), getSharedMaterial(0x3e2723 ));
            w.position.set(pos[0], 0.4, pos[1]);
            w.rotation.z = Math.PI / 2;
            group.add(w);
        });
    } else if (entity.type === "siege_mangonel") {
        const chassis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.4, 0.5, 2.2), getSharedMaterial(0x4a3219 ));
        chassis.position.y = 0.5;
        chassis.castShadow = true;
        group.add(chassis);
        const armGroup = new THREE.Group();
        armGroup.name = "catapultArmGroup";
        armGroup.position.set(0, 0.8, -0.2); // pivot point
        const arm = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.3, 1.8, 0.2), getSharedMaterial(0x2e1a0f ));
        arm.position.set(0, 0.9, 0.0);
        armGroup.add(arm);
        const sling = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.5, 0.05, 0.4), getSharedMaterial(0x8b4513 ));
        sling.position.set(0, 1.8, 0.2);
        armGroup.add(sling);
        const rope1 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.02, 0.02, 0.4), getSharedMaterial(0xddccaa ));
        rope1.position.set(0.2, 1.8, 0.1);
        rope1.rotation.x = Math.PI/4;
        armGroup.add(rope1);
        const rope2 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.02, 0.02, 0.4), getSharedMaterial(0xddccaa ));
        rope2.position.set(-0.2, 1.8, 0.1);
        rope2.rotation.x = Math.PI/4;
        armGroup.add(rope2);
        armGroup.rotation.x = Math.PI / 6;
        group.add(armGroup);
        const wheels = [ [-0.8, 0.8], [0.8, 0.8], [-0.8, -0.8], [0.8, -0.8] ];
        wheels.forEach(pos => {
            const w = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.4, 0.4, 0.2, 8), getSharedMaterial(0x2e1a0f ));
            w.position.set(pos[0], 0.4, pos[1]);
            w.rotation.z = Math.PI / 2;
            group.add(w);
        });
    } else if (entity.type === "siege_trebuchet") {
        const chassis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.6, 0.6, 2.6), getSharedMaterial(0x4e342e ));
        chassis.position.y = 0.6;
        chassis.castShadow = true;
        group.add(chassis);
        const frame1 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.3, 3.0, 0.3), getSharedMaterial(0x3e2723 ));
        frame1.position.set(-0.6, 2.0, 0);
        group.add(frame1);
        const frame2 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.3, 3.0, 0.3), getSharedMaterial(0x3e2723 ));
        frame2.position.set(0.6, 2.0, 0);
        group.add(frame2);
        const armGroup = new THREE.Group();
        armGroup.name = "catapultArmGroup";
        armGroup.position.set(0, 3.2, 0); // High pivot point
        // Counterweight
        const counterweight = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.0, 1.0, 0.8), getSharedMaterial(0x212121 ));
        counterweight.position.set(0, -0.6, 0.6);
        armGroup.add(counterweight);
        const arm = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.2, 3.5, 0.2), getSharedMaterial(0x5d4037 ));
        arm.position.set(0, 1.2, -0.1);
        armGroup.add(arm);
        const sling = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.4, 0.1, 0.4), getSharedMaterial(0x795548 ));
        sling.position.set(0, 3.0, -0.2);
        armGroup.add(sling);
        armGroup.rotation.x = -Math.PI / 6;
        group.add(armGroup);
        const wheels = [ [-0.9, 1.0], [0.9, 1.0], [-0.9, -1.0], [0.9, -1.0] ];
        wheels.forEach(pos => {
            const w = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.5, 0.5, 0.25, 8), getSharedMaterial(0x3e2723 ));
            w.position.set(pos[0], 0.5, pos[1]);
            w.rotation.z = Math.PI / 2;
            group.add(w);
        });
    } else if (entity.type === "siege_ram") {
        // Base Chassis
        const chassis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.2, 0.2, 2.0), getSharedMaterial(0x4e342e));
        chassis.position.y = 0.35;
        chassis.castShadow = true;
        group.add(chassis);

        // 4 Heavy Wheels
        const wheels = [ [-0.65, 0.7], [0.65, 0.7], [-0.65, -0.7], [0.65, -0.7] ];
        wheels.forEach(pos => {
            const w = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.35, 0.35, 0.18, 8), getSharedMaterial(0x3e2723));
            w.position.set(pos[0], 0.35, pos[1]);
            w.rotation.z = Math.PI / 2;
            group.add(w);
        });

        // 4 Corner Canopy Posts
        const posts = [ [-0.5, 0.7], [0.5, 0.7], [-0.5, -0.7], [0.5, -0.7] ];
        posts.forEach(pos => {
            const post = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.12, 1.1, 0.12), getSharedMaterial(0x5d4037));
            post.position.set(pos[0], 0.9, pos[1]);
            group.add(post);
        });

        // Side Protective Timber Siding
        const leftSide = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, 0.6, 1.5), getSharedMaterial(0x4e342e));
        leftSide.position.set(-0.5, 0.8, 0);
        group.add(leftSide);
        const rightSide = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, 0.6, 1.5), getSharedMaterial(0x4e342e));
        rightSide.position.set(0.5, 0.8, 0);
        group.add(rightSide);

        // Sloped Gable Roof Panels
        const leftRoof = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.8, 0.08, 2.2), getSharedMaterial(0x3e2723));
        leftRoof.position.set(-0.32, 1.55, 0);
        leftRoof.rotation.z = Math.PI / 6;
        leftRoof.castShadow = true;
        group.add(leftRoof);

        const rightRoof = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.8, 0.08, 2.2), getSharedMaterial(0x3e2723));
        rightRoof.position.set(0.32, 1.55, 0);
        rightRoof.rotation.z = -Math.PI / 6;
        rightRoof.castShadow = true;
        group.add(rightRoof);

        const ridge = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.15, 0.15, 2.2), getSharedMaterial(0x2e1a0f));
        ridge.position.set(0, 1.75, 0);
        group.add(ridge);

        // Suspended Battering Ram Log Group
        const ramBeam = new THREE.Group();
        ramBeam.name = "ramBeam";
        ramBeam.position.set(0, 0.8, 0);

        // Heavy Wooden Log
        const log = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.2, 0.22, 2.2, 8), getSharedMaterial(0x5d4037));
        log.rotation.x = Math.PI / 2;
        ramBeam.add(log);

        // Iron Ram Head
        const ironHead = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.24, 0.26, 0.4, 8), getSharedMaterial(0x78909c));
        ironHead.position.set(0, 0, 1.2);
        ironHead.rotation.x = Math.PI / 2;
        ramBeam.add(ironHead);

        const ironSpike = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.24, 0.3, 8), getSharedMaterial(0x546e7a));
        ironSpike.position.set(0, 0, 1.55);
        ironSpike.rotation.x = Math.PI / 2;
        ramBeam.add(ironSpike);

        // Iron Bands
        const band1 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.23, 0.23, 0.08, 8), getSharedMaterial(0x455a64));
        band1.position.set(0, 0, 0.4);
        band1.rotation.x = Math.PI / 2;
        ramBeam.add(band1);

        const band2 = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.23, 0.23, 0.08, 8), getSharedMaterial(0x455a64));
        band2.position.set(0, 0, -0.4);
        band2.rotation.x = Math.PI / 2;
        ramBeam.add(band2);

        // Suspension Ropes
        const ropeCoords = [[-0.12, 0.45, 0.5], [0.12, 0.45, 0.5], [-0.12, 0.45, -0.5], [0.12, 0.45, -0.5]];
        ropeCoords.forEach(rc => {
            const rope = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.02, 0.02, 0.7, 4), getSharedMaterial(0xddccaa));
            rope.position.set(rc[0], rc[1], rc[2]);
            ramBeam.add(rope);
        });

        group.add(ramBeam);
    } else if (entity.type === "siege_tower") {
        const stKey = `siege_tower_${entity.faction}`;
        if (!_mergedMeshGeoCache[stKey]) {
            const bannerColor = getFactionBannerColorHex(entity.faction);
            const stParts = [
                { geometry: getSharedGeo('BoxGeometry', 1.8, 0.25, 2.2), position: [0, 0.4, 0], color: 0x4e342e },
                { geometry: getSharedGeo('BoxGeometry', 1.6, 0.12, 1.8), position: [0, 2.4, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('BoxGeometry', 1.6, 0.12, 1.8), position: [0, 4.2, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('BoxGeometry', 1.7, 0.15, 2.0), position: [0, 6.0, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('BoxGeometry', 0.08, 5.0, 1.8), position: [-0.8, 3.2, 0], color: 0x4e342e },
                { geometry: getSharedGeo('BoxGeometry', 0.08, 5.0, 1.8), position: [0.8, 3.2, 0], color: 0x4e342e },
                { geometry: getSharedGeo('BoxGeometry', 1.6, 4.8, 0.08), position: [0, 3.3, 0.9], color: 0x4e342e },
                { geometry: getSharedGeo('BoxGeometry', 0.06, 0.12, 2.3), position: [-0.81, 3.2, 0], rotation: [Math.PI / 4, 0, 0], color: 0x2e1a0f },
                { geometry: getSharedGeo('BoxGeometry', 0.06, 0.12, 2.3), position: [0.81, 3.2, 0], rotation: [-Math.PI / 4, 0, 0], color: 0x2e1a0f },
                { geometry: getSharedGeo('BoxGeometry', 0.1, 0.8, 1.8), position: [-0.85, 6.4, 0], color: 0x3e2723 },
                { geometry: getSharedGeo('BoxGeometry', 0.1, 0.8, 1.8), position: [0.85, 6.4, 0], color: 0x3e2723 },
                { geometry: getSharedGeo('BoxGeometry', 0.04, 0.6, 0.9), position: [0.8, 6.7, -0.4], color: bannerColor }
            ];
            const wheelGeo = getSharedGeo('CylinderGeometry', 0.4, 0.4, 0.2, 8);
            const hubGeo = getSharedGeo('CylinderGeometry', 0.12, 0.12, 0.24, 8);
            const wheels = [[-0.95, 0.7], [0.95, 0.7], [-0.95, 0.0], [0.95, 0.0], [-0.95, -0.7], [0.95, -0.7]];
            for (let wi = 0; wi < wheels.length; wi++) {
                stParts.push({ geometry: wheelGeo, position: [wheels[wi][0], 0.4, wheels[wi][1]], rotation: [0, 0, Math.PI / 2], color: 0x3e2723 });
                stParts.push({ geometry: hubGeo, position: [wheels[wi][0], 0.4, wheels[wi][1]], rotation: [0, 0, Math.PI / 2], color: 0x78909c });
            }
            const postGeo = getSharedGeo('BoxGeometry', 0.18, 5.8, 0.18);
            const posts = [[-0.8, 0.9], [0.8, 0.9], [-0.8, -0.9], [0.8, -0.9]];
            for (let pi = 0; pi < posts.length; pi++) {
                stParts.push({ geometry: postGeo, position: [posts[pi][0], 3.2, posts[pi][1]], color: 0x3e2723 });
            }
            const rungGeo = getSharedGeo('CylinderGeometry', 0.03, 0.03, 0.6, 4);
            for (let ly = 1.0; ly < 5.8; ly += 0.5) {
                stParts.push({ geometry: rungGeo, position: [0, ly, -0.7], rotation: [0, 0, Math.PI / 2], color: 0x8d6e63 });
            }
            _mergedMeshGeoCache[stKey] = mergeStaticGeometries(stParts);
        }
        const stStaticMesh = new THREE.Mesh(_mergedMeshGeoCache[stKey], getSharedVertexColorMaterial());
        stStaticMesh.castShadow = true;
        group.add(stStaticMesh);

        // Front Assault Drawbridge / Gangplank Group (pivoting forward from y = 6.0)
        const gangplankGroup = new THREE.Group();
        gangplankGroup.name = "gangplank";
        gangplankGroup.position.set(0, 6.0, 0.95);

        const plankMesh = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.5, 0.1, 1.4), getSharedMaterial(0x5d4037));
        plankMesh.position.set(0, 0, 0.7); // extend forward from hinge
        plankMesh.castShadow = true;
        gangplankGroup.add(plankMesh);

        group.add(gangplankGroup);
    }
    if (BUILDING_TYPES[entity.type] && entity.type !== "wall_column" && entity.type !== "gatehouse" && entity.type !== "keep") {
        const config = BUILDING_TYPES[entity.type];
        const w = config.dimX !== undefined ? config.dimX : (config.radius || 0.5) * 2;
        const d = config.dimZ !== undefined ? config.dimZ : (config.radius || 0.5) * 2;
        // Exact footprint bounding box
        const foundation = new THREE.Mesh(
            getSharedGeo('BoxGeometry', w - 0.1, 0.05, d - 0.1),
            getSharedMaterial(0x5a5a5a, {roughness: 1.0})
        );
        foundation.position.y = 0.025;
        foundation.receiveShadow = true;
        group.add(foundation);
    }
    if (entity.type === "peasant" || entity.type === "soldier" || entity.type === "king" || entity.type === "spy" || entity.type === "assassin" || entity.weapon === "Spy" || entity.weapon === "Assassin") {
        group.traverse(child => {
            if (child === group) return;
            let isDynamic = false;
            let curr = child;
            while (curr) {
                if (curr.name === "weaponGroup") {
                    isDynamic = true;
                    break;
                }
                curr = curr.parent;
            }
            if (!isDynamic && (child.isMesh || child.isGroup)) {
                child.updateMatrix();
                child.matrixAutoUpdate = false;
            }
        });
    }
    setMeshUserDataRef(group, "entity", entity);
    const animRefs = {
        weaponGroup: null,
        loadedArrow: null,
        bowString: null,
        loadedBolt: null,
        ramBeam: null,
        catapultArmGroup: null,
        ballistaBow: null,
        spyBody: null
    };
    for (let i = 0; i < group.children.length; i++) {
        const c = group.children[i];
        if (c.name === "weaponGroup") {
            animRefs.weaponGroup = c;
            for (let j = 0; j < c.children.length; j++) {
                const sub = c.children[j];
                if (sub.children) {
                    for (let k = 0; k < sub.children.length; k++) {
                        const leaf = sub.children[k];
                        if (leaf.name === "loadedArrow") animRefs.loadedArrow = leaf;
                        else if (leaf.name === "bowString") animRefs.bowString = leaf;
                        else if (leaf.name === "loadedBolt") animRefs.loadedBolt = leaf;
                    }
                }
            }
        } else if (c.name === "ramBeam") {
            animRefs.ramBeam = c;
        } else if (c.name === "catapultArmGroup") {
            animRefs.catapultArmGroup = c;
        } else if (c.name === "ballistaBow") {
            animRefs.ballistaBow = c;
        } else if (c.name === "spyBody") {
            animRefs.spyBody = c;
        }
    }
    setMeshUserDataRef(group, "_animRefs", animRefs);
    if (entity.type === "wall_column" || entity.type === "gatehouse" || entity.type === "keep" || entity.type === "wall_ramp" || entity.type === "tower_tile") {
        window.__raycastStructuresDirty = true;
    }
    if (entity.baseSpeed === 0 && !entity.isPlanned) {
        entity._staticQueued = false;
        enqueuePendingStaticEntity(entity);
    }
    return group;
}
// --- WEAPON MESH BUILDER ---
function buildWeaponMesh(weaponType) {
    if (!weaponType) return null;
    const wGroup = new THREE.Group();
    if (_mergedWeaponGeoCache[weaponType]) {
        wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
        return wGroup;
    }
    const woodMat = getSharedMaterial(0x5d4037, {roughness: 0.9});
    const steelMat = getSharedMaterial(0xcfd8dc, {metalness: 0.85});
    switch(weaponType) {
        case "Spear": {
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.02, 0.02, 2.5, 5), position: [0, 0, 0.5], rotation: [Math.PI / 2, 0, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('ConeGeometry', 0.08, 0.4, 5), position: [0, 0, 1.85], rotation: [Math.PI / 2, 0, 0], color: 0xcfd8dc }
            ]);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Pike": {
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.015, 0.015, 4.2, 5), position: [0, 0, 1.3], rotation: [Math.PI / 2, 0, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('ConeGeometry', 0.06, 0.5, 5), position: [0, 0, 3.5], rotation: [Math.PI / 2, 0, 0], color: 0xcfd8dc }
            ]);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Halberd": {
            const headMat = new THREE.Matrix4().makeTranslation(0, 0, 1.8).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.025, 0.025, 2.6, 5), position: [0, 0, 0.6], rotation: [Math.PI / 2, 0, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('ConeGeometry', 0.07, 0.4, 4), matrix: headMat.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.2, 0)), color: 0xcfd8dc },
                { geometry: getSharedGeo('BoxGeometry', 0.24, 0.28, 0.03), matrix: headMat.clone().multiply(new THREE.Matrix4().makeTranslation(0.14, 0, 0)), color: 0xcfd8dc }
            ]);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Poleaxe": {
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.028, 0.028, 2.1, 5), position: [0, 0.50, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('BoxGeometry', 0.05, 0.24, 0.2), position: [0, 1.48, 0.12], color: 0xcfd8dc },
                { geometry: getSharedGeo('BoxGeometry', 0.1, 0.12, 0.1), position: [0, 1.48, -0.08], color: 0xcfd8dc }
            ]);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Axe": {
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries([
                { geometry: getSharedGeo('CylinderGeometry', 0.03, 0.03, 1.0, 5), position: [0, 0.2, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('BoxGeometry', 0.03, 0.2, 0.22), position: [0, 0.5, 0.12], color: 0xcfd8dc }
            ]);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Sword": {
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries([
                { geometry: getSharedGeo('BoxGeometry', 0.015, 1.1, 0.06), position: [0, 0.55, 0], color: 0xcfd8dc },
                { geometry: getSharedGeo('BoxGeometry', 0.04, 0.05, 0.24), position: [0, 0.05, 0], color: 0xcfd8dc },
                { geometry: getSharedGeo('CylinderGeometry', 0.025, 0.025, 0.2, 5), position: [0, -0.08, 0], color: 0x5d4037 }
            ]);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Mace": {
            const maceParts = [
                { geometry: getSharedGeo('CylinderGeometry', 0.03, 0.03, 1.0, 5), position: [0, 0.2, 0], color: 0x5d4037 },
                { geometry: getSharedGeo('SphereGeometry', 0.15, 6, 6), position: [0, 0.7, 0], color: 0xcfd8dc }
            ];
            const spGeo = getSharedGeo('ConeGeometry', 0.04, 0.1, 4);
            for (let i = 0; i < 6; i++) {
                const angle = (i / 6) * Math.PI * 2;
                maceParts.push({
                    geometry: spGeo,
                    position: [Math.cos(angle) * 0.15, 0.7, Math.sin(angle) * 0.15],
                    rotation: [0, 0, angle - Math.PI / 2],
                    color: 0xcfd8dc
                });
            }
            _mergedWeaponGeoCache[weaponType] = mergeStaticGeometries(maceParts);
            wGroup.add(new THREE.Mesh(_mergedWeaponGeoCache[weaponType], getSharedVertexColorMaterial({ metalness: 0.4, roughness: 0.5 })));
            break;
        }
        case "Short Bow": {
            const bowGroup = new THREE.Group();
            bowGroup.rotation.y = -Math.PI / 2;
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0.24, -0.2, 0),
                new THREE.Vector3(0.24, 0.2, 0), new THREE.Vector3(0, 0.6, 0)
            ]);
            const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.024, 4, false), woodMat);
            bowGroup.add(tube);
            const string = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.005, 0.005, 1.2, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
            string.name = "bowString";
            bowGroup.add(string);
            // Loaded arrow
            const arrowGroup = new THREE.Group();
            arrowGroup.name = "loadedArrow";
            arrowGroup.visible = false; // Hidden until winding up
            const arrowShaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.01, 0.01, 0.7, 4), new THREE.MeshBasicMaterial({ color: 0x4e342e }));
            arrowShaft.rotation.z = -Math.PI / 2; // Point along local X
            arrowShaft.position.x = 0.35;
            arrowGroup.add(arrowShaft);
            const arrowHead = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.03, 0.06, 4), new THREE.MeshBasicMaterial({ color: 0x90a4ae }));
            arrowHead.rotation.z = -Math.PI / 2;
            arrowHead.position.x = 0.7;
            arrowGroup.add(arrowHead);
            bowGroup.add(arrowGroup);
            wGroup.add(bowGroup);
            break;
        }
        case "Longbow": {
            const bowGroup = new THREE.Group();
            bowGroup.rotation.y = -Math.PI / 2;
            bowGroup.position.y = 0.45;
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, -1.0, 0), new THREE.Vector3(0.36, -0.3, 0),
                new THREE.Vector3(0.36, 0.3, 0), new THREE.Vector3(0, 1.0, 0)
            ]);
            const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.028, 4, false), woodMat);
            bowGroup.add(tube);
            const string = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.005, 0.005, 2.0, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
            string.name = "bowString";
            bowGroup.add(string);
            // Loaded arrow
            const arrowGroup = new THREE.Group();
            arrowGroup.name = "loadedArrow";
            arrowGroup.visible = false;
            const arrowShaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.012, 0.012, 0.9, 4), new THREE.MeshBasicMaterial({ color: 0x4e342e }));
            arrowShaft.rotation.z = -Math.PI / 2;
            arrowShaft.position.x = 0.45;
            arrowGroup.add(arrowShaft);
            const arrowHead = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.035, 0.08, 4), new THREE.MeshBasicMaterial({ color: 0x90a4ae }));
            arrowHead.rotation.z = -Math.PI / 2;
            arrowHead.position.x = 0.9;
            arrowGroup.add(arrowHead);
            bowGroup.add(arrowGroup);
            wGroup.add(bowGroup);
            break;
        }
        case "Crossbow": {
            const cbGroup = new THREE.Group();
            const stock = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.06, 0.06, 0.8), woodMat);
            stock.position.z = 0.1;
            cbGroup.add(stock);
            const arms = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.7, 0.03, 0.04), woodMat);
            arms.position.z = 0.42;
            cbGroup.add(arms);
            const trigger = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.015, 0.1, 0.04), steelMat);
            trigger.position.set(0, -0.06, -0.1);
            cbGroup.add(trigger);
            // Loaded bolt
            const boltGroup = new THREE.Group();
            boltGroup.name = "loadedBolt";
            boltGroup.visible = false;
            const boltShaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.008, 0.008, 0.5, 4), new THREE.MeshBasicMaterial({ color: 0x4e342e }));
            boltShaft.rotation.x = Math.PI / 2;
            boltShaft.position.set(0, 0.04, 0.2);
            boltGroup.add(boltShaft);
            const boltHead = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.02, 0.05, 4), new THREE.MeshBasicMaterial({ color: 0x90a4ae }));
            boltHead.rotation.x = Math.PI / 2;
            boltHead.position.set(0, 0.04, 0.45);
            boltGroup.add(boltHead);
            cbGroup.add(boltGroup);
            wGroup.add(cbGroup);
            break;
        }
    }
    return wGroup;
}
// --- CONVERT PEASANT TO SOLDIER MESH ---
function updateUnitToSoldierMesh(entity) {
    if (entity.mesh) {
        if (entity.selectionRing) entity.mesh.remove(entity.selectionRing);
        scene.remove(entity.mesh);
        disposeHierarchy(entity.mesh);
    }
    entity.mesh = buildEntityMesh(entity);
    entity.mesh.position.set(entity.x, entity.y, entity.z);
    scene.add(entity.mesh);
    if (entity.selectionRing) {
        entity.mesh.add(entity.selectionRing);
        entity.selectionRing.visible = selectedEntities.includes(entity);
    }
}
