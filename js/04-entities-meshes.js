// --- ENTITY CREATION ---
function createEntity(type, faction, x, z, isPlanned = false, homeBuilding = null) {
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
    // Build the visual model
    let mesh = buildEntityMesh(entity);
    if (isPlanned) {
        mesh.traverse(child => {
            if (child.isMesh && child.material) {
                child.material = child.material.clone();
                child.material.transparent = true;
                child.material.opacity = 0.4;
            }
        });
    }
    mesh.position.set(x, y, z);
    scene.add(mesh);
    entity.mesh = mesh;
    // Add selection ring (hidden by default)
    const ringGeo = new THREE.RingGeometry(entity.radius * 1.25, entity.radius * 1.35, 16);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
        color: faction === localFaction ? 0x00ff00 : 0xff0000,
        side: THREE.DoubleSide,
        visible: false
    });
    entity.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    entity.selectionRing.position.y = 0.05;
    entity.mesh.add(entity.selectionRing);
    if (type === "farm") {
        entity.isFertile = !!isBuildingOnResource(x, z, entity.radius || 1.5, "fertile");
    }
    entities.push(entity);
    if (entity.baseSpeed === 0 || entity.type === "wall_column" || entity.type === "gatehouse" || entity.type === "wall_ramp" || entity.type === "tower" || entity.type === "tower_tile") {
        buildingGridDirty = true;
    }
    if (homeBuilding && type === "peasant") {
        homeBuilding.spawnedPeasants.push(entity);
    }
    return entity;
}
// --- MESH GENERATION (PROCEDURAL & DETAILED) ---
function buildWagonMesh(hasCargo, faction) {
    const group = new THREE.Group();
    group.name = "movingWagon";
    const teamColor = faction === "red" ? 0xd32f2f : 0x1976d2;
    // Wagon
    const wagonGeo = new THREE.BoxGeometry(2.0, 0.8, 1.2);
    const wagon = new THREE.Mesh(wagonGeo, new THREE.MeshStandardMaterial({ color: 0x8d6e63 }));
    wagon.position.set(0, 0.4, 0);
    group.add(wagon);
    // Horse
    const horseGeo = new THREE.BoxGeometry(0.8, 1.2, 1.6);
    const horse = new THREE.Mesh(horseGeo, new THREE.MeshStandardMaterial({ color: 0x4e342e }));
    horse.position.set(0, 0.6, 1.4);
    group.add(horse);
    // Team Flag
    const flagGeo = new THREE.BoxGeometry(0.1, 0.6, 0.4);
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: teamColor }));
    flag.position.set(0, 1.1, 0.6);
    group.add(flag);
    if (hasCargo) {
        // Cargo Boxes
        const crateGeo = new THREE.BoxGeometry(0.6, 0.6, 0.6);
        const crateMat = new THREE.MeshStandardMaterial({ color: 0x5d4037 });
        const crate1 = new THREE.Mesh(crateGeo, crateMat);
        crate1.position.set(-0.4, 1.1, -0.2);
        group.add(crate1);
        const crate2 = new THREE.Mesh(crateGeo, crateMat);
        crate2.position.set(0.4, 1.1, 0.1);
        group.add(crate2);
    }
    return group;
}
function revertWagonToPeasant(unit) {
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
    
    if (unit.originLoadhouse && unit.originLoadhouse.state !== "dead") {
        unit.originLoadhouse.wagonAway = false;
        unit.originLoadhouse.firstLoadTime = 0;
        if (unit.originLoadhouse.mesh) {
            const wGroup = unit.originLoadhouse.mesh.getObjectByName("wagonGroup");
            if (wGroup) wGroup.visible = true;
        }
    }
    unit.isWagon = false;
    unit.wagon = null;
    unit.originLoadhouse = null;
    unit.meshSwappedEmpty = false;
    if (unit.state === "wagon_delivering") {
        unit.state = "wander";
    }
    updateUI();
}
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
    mesh.castShadow = !entity.isPlanned;
    mesh.receiveShadow = !entity.isPlanned;
    return mesh;
}
function updateWallNeighborsAround(pts) {
    const wallsToUpdate = new Set();
    const isWallType = (en) => (en.type === "wall_column" || en.type === "gatehouse" || en.type === "tower") && en.state !== "dead";
    pts.forEach(p => {
        const cx = Math.max(0, Math.min(SPATIAL_WIDTH - 1, Math.floor((p.x + 150) / SPATIAL_CELL_SIZE)));
        const cz = Math.max(0, Math.min(SPATIAL_HEIGHT - 1, Math.floor((p.z + 150) / SPATIAL_CELL_SIZE)));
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
            scene.remove(en.mesh);
            disposeHierarchy(en.mesh);
        }
        en.mesh = buildEntityMesh(en);
        en.mesh.position.set(en.x, en.y, en.z);
        scene.add(en.mesh);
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
        sharedGeometries[key] = new THREE[type](...args);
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
    
    if (!sharedMaterials[key]) {
        sharedMaterials[key] = new THREE.MeshStandardMaterial({ color: color, ...options });
    }
    return sharedMaterials[key];
}

function buildEntityMesh(entity) {
    const group = new THREE.Group();
    if (entity.type === "tower_tile") {
        const h = entity.height || (entity.dimY || 1);
        const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
        const hitBox = new THREE.Mesh(getSharedGeo('BoxGeometry', 1, h, 1), hitMat);
        hitBox.position.y = h / 2;
        group.add(hitBox);
        return group;
    }
    const teamColor = entity.faction === "red" ? 0xd32f2f : 0x1976d2;
    if (entity.type === "keep") {
        const bodyGeo = getSharedGeo('CylinderGeometry', 2.4, 2.8, 6.0, 8);
        const bodyMat = getSharedMaterial(0x757575, {roughness: 0.8, flatShading: true});
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.y = 3.0;
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);
        // Battlements
        const battMat = getSharedMaterial(0x616161 );
        for (let i = 0; i < 8; i++) {
            const angle = (i / 8) * Math.PI * 2;
            const b = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.8, 0.6, 0.8), battMat);
            b.position.set(Math.cos(angle) * 2.4, 6.1, Math.sin(angle) * 2.4);
            b.rotation.y = -angle;
            b.castShadow = true;
            group.add(b);
        }
        // Archway and Portcullis
        const doorArchGroup = new THREE.Group();
        doorArchGroup.position.set(2.4, 0, 0);
        doorArchGroup.rotation.y = Math.PI / 2;
        group.add(doorArchGroup);
        const portcullisMat = getSharedMaterial(0x333333, {roughness: 0.5, metalness: 0.8});
        const portcullis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.4, 2.0, 0.1), portcullisMat);
        portcullis.position.set(0, 1.0, 0);
        portcullis.name = "gatehouseDoor";
        doorArchGroup.add(portcullis);
        const archMat = getSharedMaterial(0x424242, {roughness: 0.8});
        const p1 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.4, 2.2, 0.5), archMat);
        p1.position.set(0.9, 1.1, 0);
        doorArchGroup.add(p1);
        const p2 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.4, 2.2, 0.5), archMat);
        p2.position.set(-0.9, 1.1, 0);
        doorArchGroup.add(p2);
        const p3 = new THREE.Mesh(getSharedGeo('BoxGeometry', 2.2, 0.5, 0.5), archMat);
        p3.position.set(0, 2.45, 0);
        doorArchGroup.add(p3);
        // Large Banner
        const pole = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.06, 0.06, 4.0, 4), getSharedMaterial(0x3e2723 ));
        pole.position.set(0, 8.0, 0);
        group.add(pole);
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
        // Red/Blue crop fences, centered patch
        const soil = new THREE.Mesh(getSharedGeo('BoxGeometry', 4.0, 0.15, 4.0), getSharedMaterial(0x3e2723, {roughness: 0.9}));
        soil.position.y = 0.08;
        soil.receiveShadow = true;
        group.add(soil);
        // Small scarecrow or flag
        const post = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.04, 0.04, 1.5, 4), getSharedMaterial(0x5d4037 ));
        post.position.set(0, 0.75, 0);
        group.add(post);
        const cropMat = getSharedMaterial(0x4caf50 );
        for (let i = -1; i <= 1; i++) {
            for (let j = -1; j <= 1; j++) {
                if (i === 0 && j === 0) continue;
                const crop = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.2, 0.5, 4), cropMat);
                crop.position.set(i * 0.9, 0.35, j * 0.9);
                group.add(crop);
            }
        }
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
        if (entity.isPlanned) {
            mat = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 });
        } else {
            const matColor = entity.material === "wood" ? 0x8d6e63 : 0x9e9e9e;
            mat = getSharedMaterial(matColor, {roughness: 0.9, flatShading: true});
        }
        const mesh = new THREE.Mesh(geo, mat);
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
        mesh.castShadow = !entity.isPlanned;
        mesh.receiveShadow = !entity.isPlanned;
        group.add(mesh);
        
        if (!entity.isPlanned && actualH > 0 && !isDamaged) {
            const isWall = (e) => (e.type === "wall_column" || e.type === "gatehouse" || e.type === "tower") && e.faction === entity.faction && !e.isPlanned && e.state !== "dead";
            const getWallAt = (x, z) => entities.find(e => Math.abs(e.x - x) < 0.1 && Math.abs(e.z - z) < 0.1 && isWall(e));
            
            let wedgeMat = mat.clone();
            wedgeMat.side = THREE.FrontSide;
            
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
        if (entity.isCrenulated && !entity.isRamp && actualH > 0 && !isDamaged) {
            const crenSlope = new THREE.BoxGeometry(1.0, 0.5, 1.0);
            const pos = crenSlope.attributes.position;
            for(let i=0; i<pos.count; i++) {
                if (pos.getY(i) > 0) {
                    pos.setX(i, pos.getX(i) * 0.5);
                    pos.setZ(i, pos.getZ(i) * 0.5);
                }
            }
            crenSlope.computeVertexNormals();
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
        if (entity.isPlanned) {
            mat = new THREE.MeshBasicMaterial({ color: 0x00ff00, transparent: true, opacity: 0.4 });
        } else {
            const matColor = entity.material === "wood" ? 0x8d6e63 : 0x9e9e9e;
            mat = getSharedMaterial(matColor, {roughness: 0.9, flatShading: true});
        }
        const visualRadius = Math.max(0.5, ((entity.dimX || (entity.radius ? entity.radius * 2 + 1 : 3)) / 2.0) - 0.15);
        const colGeo = getSharedGeo('CylinderGeometry', visualRadius, visualRadius, entity.height, 24);
        const mesh = new THREE.Mesh(colGeo, mat);
        mesh.position.set(0, entity.height / 2, 0);
        mesh.castShadow = !entity.isPlanned;
        mesh.receiveShadow = !entity.isPlanned;
        mesh.isCosmetic = true;
        group.add(mesh);
        const rimGeo = new THREE.TorusGeometry(visualRadius - 0.1, 0.25, 8, 24);
        const rim = new THREE.Mesh(rimGeo, mat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = entity.height;
        rim.castShadow = !entity.isPlanned;
        rim.isCosmetic = true;
        group.add(rim);
        const numCrens = Math.max(8, Math.floor(visualRadius * 4));
        for (let i = 0; i < numCrens; i++) {
            const angle = (i / numCrens) * Math.PI * 2;
            const cx = Math.cos(angle) * (visualRadius - 0.25);
            const cz = Math.sin(angle) * (visualRadius - 0.25);
            const crenGeo = getSharedGeo('BoxGeometry', 0.5, 1.0, 0.5);
            const meshTop = new THREE.Mesh(crenGeo, mat);
            meshTop.position.set(cx, entity.height + 0.5, cz);
            meshTop.rotation.y = -angle;
            meshTop.castShadow = !entity.isPlanned;
            meshTop.isCosmetic = true;
            meshTop.userData.isCren = true;
            group.add(meshTop);
        }
        // Add doors for connected walls
        entities.forEach(w => {
            if ((w.type === "wall_column" || w.type === "gatehouse" || w.type === "wall_ramp" || (w.type === "tower" && w !== entity)) && !w.isPlanned && w.faction === entity.faction) {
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
        });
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
            const mat = getSharedMaterial(matColor, {roughness: 0.8, flatShading: true});
            // Invisible Hitbox for Raycasting (selection/clicking)
            const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
            const hitBox = new THREE.Mesh(getSharedGeo('BoxGeometry', dimX, dimY, dimZ), hitMat);
            hitBox.position.y = dimY / 2;
            group.add(hitBox);
            // Top Surface
            const topThickness = 0.5;
            const topMesh = new THREE.Mesh(getSharedGeo('BoxGeometry', dimX, topThickness, dimZ), mat);
            topMesh.position.y = dimY - (topThickness / 2);
            topMesh.castShadow = true;
            topMesh.receiveShadow = true;
            group.add(topMesh);
            // 4 Corner Pillars
            const pW = 0.25;
            const pH = dimY - topThickness;
            const pillarGeo = getSharedGeo('BoxGeometry', pW, pH, pW);
            const offsets = [
                [-dimX/2 + pW/2, -dimZ/2 + pW/2],
                [ dimX/2 - pW/2, -dimZ/2 + pW/2],
                [-dimX/2 + pW/2,  dimZ/2 - pW/2],
                [ dimX/2 - pW/2,  dimZ/2 - pW/2]
            ];
            offsets.forEach(off => {
                const p = new THREE.Mesh(pillarGeo, mat);
                p.position.set(off[0], pH / 2, off[1]);
                p.castShadow = true;
                p.receiveShadow = true;
                group.add(p);
            });
            // Metal Bar Gate (Portcullis Cage)
            const gateGroup = new THREE.Group();
            gateGroup.name = "gatehouseDoor";
            if (entity.isOpen) gateGroup.visible = false;
            const ironMat = getSharedMaterial(0x333333, {metalness: 0.8, roughness: 0.5});
            // X-aligned bars
            const numBarsX = Math.max(2, Math.floor((dimX - pW*2) * 3));
            const spacingX = (dimX - pW*2) / numBarsX;
            for(let i=0; i<=numBarsX; i++) {
                const b1 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, pH, 0.08), ironMat);
                b1.position.set(-dimX/2 + pW + i*spacingX, pH/2, dimZ/2 - pW/2);
                gateGroup.add(b1);
                const b2 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, pH, 0.08), ironMat);
                b2.position.set(-dimX/2 + pW + i*spacingX, pH/2, -dimZ/2 + pW/2);
                gateGroup.add(b2);
            }
            // Z-aligned bars
            const numBarsZ = Math.max(2, Math.floor((dimZ - pW*2) * 3));
            const spacingZ = (dimZ - pW*2) / numBarsZ;
            for(let i=0; i<=numBarsZ; i++) {
                const b3 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, pH, 0.08), ironMat);
                b3.position.set(dimX/2 - pW/2, pH/2, -dimZ/2 + pW + i*spacingZ);
                gateGroup.add(b3);
                const b4 = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, pH, 0.08), ironMat);
                b4.position.set(-dimX/2 + pW/2, pH/2, -dimZ/2 + pW + i*spacingZ);
                gateGroup.add(b4);
            }
            // Horizontal bands
            for (let y = 0.8; y < pH; y += 0.8) {
                const hBand = new THREE.Mesh(getSharedGeo('BoxGeometry', dimX - pW, 0.08, dimZ - pW), ironMat);
                hBand.position.y = y;
                gateGroup.add(hBand);
            }
            group.add(gateGroup);
        }
    } else if (["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "carpenter", "jeweler"].includes(entity.type)) {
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
        if (entity.type !== "carpenter" && entity.type !== "jeweler") {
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
        let emoji = "";
        if (entity.type === "poleturner") emoji = "⚔️";
        else if (entity.type === "gruntshop") emoji = "🪓";
        else if (entity.type === "blacksmith") emoji = "⚒️";
        else if (entity.type === "fletcher") emoji = "🏹";
        else if (entity.type === "knightarms") emoji = "🛡️";
        else if (entity.type === "tailor") emoji = "🧵";
        else if (entity.type === "armorer") emoji = "👕";
        else if (entity.type === "carpenter") emoji = "🪚";
        else if (entity.type === "jeweler") emoji = "💍";
        if (emoji) {
            const canvas = document.createElement("canvas");
            canvas.width = 128;
            canvas.height = 128;
            const ctx = canvas.getContext("2d");
            const wallColor = BUILDING_TYPES[entity.type].color.toString(16).padStart(6, '0');
            ctx.fillStyle = "#" + wallColor;
            ctx.fillRect(0, 0, 128, 128);
            ctx.strokeStyle = "#3e2723";
            ctx.lineWidth = 16;
            ctx.strokeRect(0, 0, 128, 128);
            ctx.font = "80px sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(emoji, 64, 72);
            const tex = new THREE.CanvasTexture(canvas);
            const signMat = new THREE.MeshStandardMaterial({ map: tex });
            const sign = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.7, 0.7, 0.1), signMat);
            sign.position.set(0, 3.8, 0);
            const signPost = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.05, 0.05, 0.8, 4), getSharedMaterial(0x3e2723 ));
            signPost.position.set(0, 3.2, 0);
            group.add(signPost);
            group.add(sign);
        }
    } else if (entity.type === "king" || (entity.type === "soldier" && entity.weapon === "RoyalKnight")) {
        const isRK = entity.weapon === "RoyalKnight";
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.45, 0.45, 1.3, 8), getSharedMaterial(0xffd700, {roughness: 0.2, metalness: 0.9}));
        body.position.y = 0.65;
        body.castShadow = true;
        group.add(body);
        const sash = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.48, 0.48, 0.15, 8), getSharedMaterial(teamColor ));
        sash.position.y = 0.55;
        group.add(sash);
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.3, 8, 8), getSharedMaterial(0xffcc80 ));
        head.position.y = 1.45;
        group.add(head);
        if (isRK) {
            const helm = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.32, 0.32, 0.4, 8), getSharedMaterial(0xffd700, {roughness: 0.2, metalness: 0.9}));
            helm.position.y = 1.6;
            group.add(helm);
            
            const plume = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.12, 0.5, 5), getSharedMaterial(teamColor ));
            plume.position.set(0, 1.85, -0.08);
            plume.rotation.x = -0.4;
            group.add(plume);
        } else {
            const crownGroup = new THREE.Group();
            crownGroup.position.set(0, 1.7, 0);
            const crownBase = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.24, 0.24, 0.12, 8), getSharedMaterial(0xffd700 ));
            crownGroup.add(crownBase);
            for (let i = 0; i < 5; i++) {
                const angle = (i / 5) * Math.PI * 2;
                const spike = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.06, 0.2, 4), getSharedMaterial(0xffd700 ));
                spike.position.set(Math.cos(angle) * 0.22, 0.14, Math.sin(angle) * 0.22);
                crownGroup.add(spike);
            }
            group.add(crownGroup);
        }
        const cape = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.8, 1.2, 0.08), getSharedMaterial(teamColor ));
        cape.position.set(0, 0.7, -0.45);
        cape.rotation.x = 0.12;
        group.add(cape);
        
        if (entity.hasHorse) {
            const horseGeo = getSharedGeo('BoxGeometry', 0.8, 1.2, 1.8);
            const horseMat = getSharedMaterial(0x4e342e );
            const horseBody = new THREE.Mesh(horseGeo, horseMat);
            horseBody.position.set(0, 0.6, 0);
            group.add(horseBody);
            const horseHeadGeo = getSharedGeo('BoxGeometry', 0.4, 0.5, 0.6);
            const horseHead = new THREE.Mesh(horseHeadGeo, horseMat);
            horseHead.position.set(0, 1.3, 1.0);
            group.add(horseHead);
            // shift human parts up
            group.children.forEach(c => {
                if (c !== horseBody && c !== horseHead) {
                    c.position.y += 0.8;
                }
            });
        }
        
        if (isRK) {
            group.scale.set(0.9, 0.9, 0.9);
        }
    } else if (entity.type === "peasant") {
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.24, 0.28, 0.72, 6), getSharedMaterial(0x8d6e63 ));
        body.position.y = 0.36;
        body.castShadow = true;
        group.add(body);
        const collar = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.25, 0.25, 0.08, 6), getSharedMaterial(teamColor ));
        collar.position.y = 0.76;
        group.add(collar);
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.18, 8, 8), getSharedMaterial(0xffcc80 ));
        head.position.y = 0.96;
        group.add(head);
        // Straw hat
        const hat = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.38, 0.18, 6), getSharedMaterial(0xd7ccc8 ));
        hat.position.y = 1.1;
        group.add(hat);
        // Tool in hand
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.35, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 6;
        const shaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.02, 0.02, 0.8, 4), getSharedMaterial(0x5d4037 ));
        shaft.position.y = 0.2;
        toolGroup.add(shaft);
        const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.16, 0.03, 0.05), getSharedMaterial(0xb0bec5 ));
        blade.position.set(0, 0.58, 0.06);
        toolGroup.add(blade);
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
        const sash = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.05, 8, 12), sashMat);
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
            if (entity.faction === localFaction) shirtColor = 0x800080; // Purple for local player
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
        const bodyCanvas = document.createElement("canvas");
        bodyCanvas.width = 64; bodyCanvas.height = 64;
        const bctx = bodyCanvas.getContext("2d");
        const teamColor = entity.faction === "red" ? "#d32f2f" : "#1976d2";
        bctx.fillStyle = "#ffd700"; // Yellow
        bctx.fillRect(0,0,64,64);
        bctx.fillStyle = teamColor;
        bctx.fillRect(0,0,32,32); bctx.fillRect(32,32,32,32);
        const bodyTex = new THREE.CanvasTexture(bodyCanvas);
        bodyTex.magFilter = THREE.NearestFilter;
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.28, 0.32, 0.9, 8), new THREE.MeshStandardMaterial({ map: bodyTex }));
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
        const feather = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.04, 0.3, 0.04), getSharedMaterial(entity.faction === "red" ? 0xd32f2f : 0x1976d2 ));
        feather.position.set(0.15, 1.3, 0.1);
        feather.rotation.z = -Math.PI/6;
        feather.rotation.x = Math.PI/6;
        group.add(feather);
        // Greatsword
        const toolGroup = new THREE.Group();
        toolGroup.name = "weaponGroup";
        toolGroup.position.set(0.42, 0.4, 0.2);
        toolGroup.rotation.x = Math.PI / 4;
        const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.06, 1.3, 0.02), getSharedMaterial(0xcfd8dc, {metalness: 0.9, roughness: 0.1}));
        blade.position.y = 0.65;
        const hilt = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.015, 0.015, 0.3, 8), getSharedMaterial(0x3e2723 ));
        hilt.position.y = -0.15;
        const crossguard = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.35, 0.04, 0.04), getSharedMaterial(0xffd700, {metalness: 0.8}));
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
        const body = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.28, 0.32, 0.9, 8), getSharedMaterial(0x78909c, {metalness: 0.6}));
        body.position.y = 0.45;
        body.castShadow = true;
        group.add(body);
        const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.20, 8, 8), getSharedMaterial(0xffcc80 ));
        head.position.y = 1.1;
        group.add(head);
        const shoulders = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.65, 0.12, 0.26), getSharedMaterial(teamColor ));
        shoulders.position.set(0, 0.86, 0);
        group.add(shoulders);
        // Layer stack armor configurations
        const hasCloth = entity.armors.includes("cloth");
        const hasLeather = entity.armors.includes("leather");
        const hasChain = entity.armors.includes("chain");
        const hasPlate = entity.armors.includes("plate");
        if (hasCloth) {
            const clothShirt = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.31, 0.35, 0.65, 8), getSharedMaterial(0xffffff ));
            clothShirt.position.y = 0.42;
            group.add(clothShirt);
        }
        if (hasLeather) {
            const bootMat = getSharedMaterial(0x5d4037 );
            const leatherBoots = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.30, 0.33, 0.4, 8), bootMat);
            leatherBoots.position.y = 0.2;
            group.add(leatherBoots);
        }
        if (hasChain) {
            const chainMail = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.33, 0.33, 0.36, 8), getSharedMaterial(0x455a64, {metalness: 0.8}));
            chainMail.position.y = 0.65;
            group.add(chainMail);
        }
        if (hasPlate) {
            const helm = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.22, 0.22, 0.26, 8), getSharedMaterial(0xb0bec5, {metalness: 0.9}));
            helm.position.y = 1.25;
            group.add(helm);
            const plume = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.08, 0.32, 5), getSharedMaterial(teamColor ));
            plume.position.set(0, 1.45, -0.08);
            plume.rotation.x = -0.4;
            group.add(plume);
        }
        const weaponMesh = buildWeaponMesh(entity.weapon);
        if (weaponMesh) {
            weaponMesh.name = "weaponGroup";
            weaponMesh.position.set(0.42, 0.6, 0.2);
            group.add(weaponMesh);
        }
        if (entity.hasHorse) {
            const horseGeo = getSharedGeo('BoxGeometry', 0.8, 1.2, 1.8);
            const horseMat = getSharedMaterial(0x4e342e );
            const horseBody = new THREE.Mesh(horseGeo, horseMat);
            horseBody.position.set(0, 0.6, 0);
            group.add(horseBody);
            const horseHeadGeo = getSharedGeo('BoxGeometry', 0.4, 0.5, 0.6);
            const horseHead = new THREE.Mesh(horseHeadGeo, horseMat);
            horseHead.position.set(0, 1.3, 1.0);
            group.add(horseHead);
            // shift human parts up
            group.children.forEach(c => {
                if (c !== horseBody && c !== horseHead) {
                    c.position.y += 0.8;
                }
            });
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
        // Base Chassis
        const chassis = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.8, 0.25, 2.2), getSharedMaterial(0x4e342e));
        chassis.position.y = 0.4;
        chassis.castShadow = true;
        group.add(chassis);

        // 6 Heavy Wooden Wheels (front, mid, back)
        const wheels = [
            [-0.95, 0.7], [0.95, 0.7],
            [-0.95, 0.0], [0.95, 0.0],
            [-0.95, -0.7], [0.95, -0.7]
        ];
        wheels.forEach(pos => {
            const w = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.4, 0.4, 0.2, 8), getSharedMaterial(0x3e2723));
            w.position.set(pos[0], 0.4, pos[1]);
            w.rotation.z = Math.PI / 2;
            group.add(w);
            // Iron hubcap
            const hub = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.12, 0.12, 0.24, 8), getSharedMaterial(0x78909c));
            hub.position.set(pos[0], 0.4, pos[1]);
            hub.rotation.z = Math.PI / 2;
            group.add(hub);
        });

        // 4 Main Vertical Corner Timbers extending from chassis to top platform (y: 0.5 to 6.0)
        const posts = [ [-0.8, 0.9], [0.8, 0.9], [-0.8, -0.9], [0.8, -0.9] ];
        posts.forEach(pos => {
            const post = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.18, 5.8, 0.18), getSharedMaterial(0x3e2723));
            post.position.set(pos[0], 3.2, pos[1]);
            post.castShadow = true;
            group.add(post);
        });

        // Internal Wooden Floor Decks at tier 1 (y = 2.4), tier 2 (y = 4.2), and top deck (y = 6.0)
        const tier1 = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.6, 0.12, 1.8), getSharedMaterial(0x5d4037));
        tier1.position.set(0, 2.4, 0);
        group.add(tier1);

        const tier2 = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.6, 0.12, 1.8), getSharedMaterial(0x5d4037));
        tier2.position.set(0, 4.2, 0);
        group.add(tier2);

        const topDeck = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.7, 0.15, 2.0), getSharedMaterial(0x5d4037));
        topDeck.position.set(0, 6.0, 0);
        topDeck.castShadow = true;
        group.add(topDeck);

        // Internal Climbing Ladders (back internal frame)
        for (let ly = 1.0; ly < 5.8; ly += 0.5) {
            const rung = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.03, 0.03, 0.6, 4), getSharedMaterial(0x8d6e63));
            rung.position.set(0, ly, -0.7);
            rung.rotation.z = Math.PI / 2;
            group.add(rung);
        }

        // Heavy Protective Timber Planking on Left & Right Sides (y: 0.5 to 6.0)
        const leftPlanks = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, 5.0, 1.8), getSharedMaterial(0x4e342e));
        leftPlanks.position.set(-0.8, 3.2, 0);
        leftPlanks.castShadow = true;
        group.add(leftPlanks);

        const rightPlanks = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.08, 5.0, 1.8), getSharedMaterial(0x4e342e));
        rightPlanks.position.set(0.8, 3.2, 0);
        rightPlanks.castShadow = true;
        group.add(rightPlanks);

        // Front Protective Timber Wall with Arrow Slits (open at bottom so troops can see out, covered middle, assault top)
        const frontPlanks = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.6, 4.8, 0.08), getSharedMaterial(0x4e342e));
        frontPlanks.position.set(0, 3.3, 0.9);
        frontPlanks.castShadow = true;
        group.add(frontPlanks);

        // Cross Timber X-Bracing on Left & Right
        const braceGeo = getSharedGeo('BoxGeometry', 0.06, 0.12, 2.3);
        const braceMat = getSharedMaterial(0x2e1a0f);
        const b1 = new THREE.Mesh(braceGeo, braceMat);
        b1.position.set(-0.81, 3.2, 0);
        b1.rotation.x = Math.PI / 4;
        group.add(b1);
        const b2 = new THREE.Mesh(braceGeo, braceMat);
        b2.position.set(0.81, 3.2, 0);
        b2.rotation.x = -Math.PI / 4;
        group.add(b2);

        // Top Deck Protective Mantlets / Crenelated Parapets (front & sides)
        const leftMantlet = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.1, 0.8, 1.8), getSharedMaterial(0x3e2723));
        leftMantlet.position.set(-0.85, 6.4, 0);
        group.add(leftMantlet);

        const rightMantlet = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.1, 0.8, 1.8), getSharedMaterial(0x3e2723));
        rightMantlet.position.set(0.85, 6.4, 0);
        group.add(rightMantlet);

        // Front Assault Drawbridge / Gangplank Group (pivoting forward from y = 6.0)
        const gangplankGroup = new THREE.Group();
        gangplankGroup.name = "gangplank";
        gangplankGroup.position.set(0, 6.0, 0.95);

        const plankMesh = new THREE.Mesh(getSharedGeo('BoxGeometry', 1.5, 0.1, 1.4), getSharedMaterial(0x5d4037));
        plankMesh.position.set(0, 0, 0.7); // extend forward from hinge
        plankMesh.castShadow = true;
        gangplankGroup.add(plankMesh);

        group.add(gangplankGroup);

        // Faction Pennants / Banners on top corner posts
        const bannerColor = entity.faction === "red" ? 0xb71c1c : 0x1565c0;
        const banner = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.04, 0.6, 0.9), getSharedMaterial(bannerColor));
        banner.position.set(0.8, 6.7, -0.4);
        group.add(banner);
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
    return group;
}
// --- WEAPON MESH BUILDER ---
function buildWeaponMesh(weaponType) {
    if (!weaponType) return null;
    const wGroup = new THREE.Group();
    const woodMat = getSharedMaterial(0x5d4037, {roughness: 0.9});
    const steelMat = getSharedMaterial(0xcfd8dc, {metalness: 0.85});
    switch(weaponType) {
        case "Spear": {
            const shaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.02, 0.02, 2.5, 5), woodMat);
            shaft.rotation.x = Math.PI / 2;
            shaft.position.z = 0.5;
            wGroup.add(shaft);
            const head = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.08, 0.4, 5), steelMat);
            head.rotation.x = Math.PI / 2;
            head.position.z = 1.85;
            wGroup.add(head);
            break;
        }
        case "Pike": {
            const shaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.015, 0.015, 4.2, 5), woodMat);
            shaft.rotation.x = Math.PI / 2;
            shaft.position.z = 1.3;
            wGroup.add(shaft);
            const head = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.06, 0.5, 5), steelMat);
            head.rotation.x = Math.PI / 2;
            head.position.z = 3.5;
            wGroup.add(head);
            break;
        }
        case "Halberd": {
            const shaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.025, 0.025, 2.6, 5), woodMat);
            shaft.rotation.x = Math.PI / 2;
            shaft.position.z = 0.6;
            wGroup.add(shaft);
            const headGroup = new THREE.Group();
            headGroup.position.set(0, 0, 1.8);
            headGroup.rotation.x = Math.PI / 2;
            const tip = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.07, 0.4, 4), steelMat);
            tip.position.y = 0.2;
            headGroup.add(tip);
            const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.24, 0.28, 0.03), steelMat);
            blade.position.set(0.14, 0, 0);
            headGroup.add(blade);
            wGroup.add(headGroup);
            break;
        }
        case "Poleaxe": {
            const shaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.028, 0.028, 2.1, 5), woodMat);
            shaft.rotation.x = Math.PI / 2;
            shaft.position.z = 0.45;
            wGroup.add(shaft);
            const headGroup = new THREE.Group();
            headGroup.position.set(0, 0, 1.45);
            headGroup.rotation.x = Math.PI / 2;
            const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.2, 0.24, 0.05), steelMat);
            blade.position.set(0.12, 0, 0);
            headGroup.add(blade);
            const hammer = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.1, 0.12, 0.1), steelMat);
            hammer.position.set(-0.08, 0, 0);
            headGroup.add(hammer);
            wGroup.add(headGroup);
            break;
        }
        case "Axe": {
            const shaft = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.03, 0.03, 1.0, 5), woodMat);
            shaft.position.y = 0.2;
            wGroup.add(shaft);
            const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.22, 0.2, 0.03), steelMat);
            blade.position.set(0.12, 0.5, 0);
            wGroup.add(blade);
            break;
        }
        case "Sword": {
            const blade = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.06, 1.1, 0.015), steelMat);
            blade.position.y = 0.55;
            wGroup.add(blade);
            const guard = new THREE.Mesh(getSharedGeo('BoxGeometry', 0.24, 0.05, 0.04), steelMat);
            guard.position.y = 0.05;
            wGroup.add(guard);
            const grip = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.025, 0.025, 0.2, 5), woodMat);
            grip.position.y = -0.08;
            wGroup.add(grip);
            break;
        }
        case "Mace": {
            const grip = new THREE.Mesh(getSharedGeo('CylinderGeometry', 0.03, 0.03, 1.0, 5), woodMat);
            grip.position.y = 0.2;
            wGroup.add(grip);
            const head = new THREE.Mesh(getSharedGeo('SphereGeometry', 0.15, 6, 6), steelMat);
            head.position.y = 0.7;
            wGroup.add(head);
            for (let i = 0; i < 6; i++) {
                const sp = new THREE.Mesh(getSharedGeo('ConeGeometry', 0.04, 0.1, 4), steelMat);
                const angle = (i / 6) * Math.PI * 2;
                sp.position.set(Math.cos(angle) * 0.15, 0.7, Math.sin(angle) * 0.15);
                sp.rotation.z = angle - Math.PI / 2;
                wGroup.add(sp);
            }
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
    if (entity.mesh) { scene.remove(entity.mesh); disposeHierarchy(entity.mesh); }
    entity.mesh = buildEntityMesh(entity);
    entity.mesh.position.set(entity.x, entity.y, entity.z);
    scene.add(entity.mesh);
    const ringGeo = new THREE.RingGeometry(entity.radius * 1.25, entity.radius * 1.35, 16);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
        color: entity.faction === localFaction ? 0x00ff00 : 0xff0000,
        side: THREE.DoubleSide,
        visible: selectedEntities.includes(entity)
    });
    entity.selectionRing = new THREE.Mesh(ringGeo, ringMat);
    entity.selectionRing.position.y = 0.05;
    entity.mesh.add(entity.selectionRing);
}
