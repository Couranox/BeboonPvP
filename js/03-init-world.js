// --- INITIALIZATION ---
document.getElementById("btn-test-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    gameDifficulty = "test";
    hardBotWaveCount = 0;
    setLocalFaction("red");
    resetFactionStates({ gold: 10000, food: 10000, wood: 10000, iron: 10000, stone: 10000, premium_food: 0, brew: 0, furniture: 0, gem: 0 });
    document.getElementById("start-screen").style.display = "none";
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-easy-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    gameDifficulty = "easy";
    hardBotWaveCount = 1;
    setLocalFaction("red");
    resetFactionStates({ gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0 });
    document.getElementById("start-screen").style.display = "none";
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-hard-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    gameDifficulty = "hard";
    hardBotWaveCount = 7;
    setLocalFaction("red");
    resetFactionStates({ gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0 });
    document.getElementById("start-screen").style.display = "none";
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-medium-mode").addEventListener("click", () => {
    if (window.PvpNetwork) window.PvpNetwork.disconnect();
    gameDifficulty = "medium";
    hardBotWaveCount = 3;
    setLocalFaction("red");
    resetFactionStates({ gold: 100, food: 100, wood: 100, iron: 100, stone: 100, premium_food: 100, brew: 0, furniture: 0, gem: 0 });
    document.getElementById("start-screen").style.display = "none";
    createInitialBases();
    isGameStarted = true;
    startMusic();
});
document.getElementById("btn-menu").addEventListener("click", () => {
    window.isPaused = true;
    document.getElementById("pause-menu").style.display = "flex";
    if (gameDifficulty === "pvp" && window.PvpNetwork && window.PvpNetwork.isConnected()) {
        window.PvpNetwork.sendPacket({ kind: "pause", paused: true });
    }
});
document.getElementById("btn-resume").addEventListener("click", () => {
    window.isPaused = false;
    document.getElementById("pause-menu").style.display = "none";
    if (gameDifficulty === "pvp" && window.PvpNetwork && window.PvpNetwork.isConnected()) {
        window.PvpNetwork.sendPacket({ kind: "pause", paused: false });
    }
});
document.getElementById("shadow-setting").addEventListener("change", (e) => {
    if (!renderer) return;
    const isEnabled = e.target.value === "on";
    if (renderer.shadowMap.enabled !== isEnabled) {
        renderer.shadowMap.enabled = isEnabled;
        scene.traverse((child) => {
            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(m => m.needsUpdate = true);
                } else {
                    child.material.needsUpdate = true;
                }
            }
        });
    }
});
document.getElementById("volume-slider").addEventListener("input", (e) => {
    let vol = parseFloat(e.target.value);
    window.musicVolume = vol;
    if (bgMusic) {
        bgMusic.volume = vol;
    }
});
const missSettingEl = document.getElementById("miss-setting");
if (missSettingEl) {
    missSettingEl.value = showMissIndicators ? "on" : "off";
    missSettingEl.addEventListener("change", (e) => {
        showMissIndicators = (e.target.value === "on");
        window.showMissIndicators = showMissIndicators;
        try { localStorage.setItem("setting_miss_indicators", e.target.value); } catch (_) {}
    });
}
const damageSettingEl = document.getElementById("damage-setting");
if (damageSettingEl) {
    damageSettingEl.value = showDamageIndicators ? "on" : "off";
    damageSettingEl.addEventListener("change", (e) => {
        showDamageIndicators = (e.target.value === "on");
        window.showDamageIndicators = showDamageIndicators;
        try { localStorage.setItem("setting_damage_indicators", e.target.value); } catch (_) {}
    });
}
document.getElementById("btn-restart-menu").addEventListener("click", () => {
    window.isPaused = false;
    document.getElementById("pause-menu").style.display = "none";
    restartGame();
});
document.getElementById("btn-how-to-play").addEventListener("click", () => {
    document.getElementById("pause-menu").style.display = "none";
    document.getElementById("how-to-play-menu").style.display = "flex";
});
document.getElementById("btn-close-how-to-play").addEventListener("click", () => {
    document.getElementById("how-to-play-menu").style.display = "none";
    document.getElementById("pause-menu").style.display = "flex";
});
document.getElementById("btn-buildings-list").addEventListener("click", () => {
    document.getElementById("pause-menu").style.display = "none";
    document.getElementById("buildings-list-menu").style.display = "flex";
});
document.getElementById("btn-close-buildings-list").addEventListener("click", () => {
    document.getElementById("buildings-list-menu").style.display = "none";
    document.getElementById("pause-menu").style.display = "flex";
});

document.getElementById("btn-pro-tips").addEventListener("click", () => {
    document.getElementById("pause-menu").style.display = "none";
    document.getElementById("pro-tips-menu").style.display = "flex";
});
document.getElementById("btn-close-pro-tips").addEventListener("click", () => {
    document.getElementById("pro-tips-menu").style.display = "none";
    document.getElementById("pause-menu").style.display = "flex";
});

function cacheBlueCastleSpawnTiles(cx, cz) {
    const tiles = [];
    for (let x = cx - 14; x <= cx + 14; x++) {
        for (let z = cz - 14; z <= cz + 14; z++) {
            const gridIdx = (z + 150) * 300 + (x + 150);
            if (pathGrid && pathGrid[gridIdx] !== null) continue;
            
            let blocked = false;
            for (let i = 0; i < entities.length; i++) {
                const e = entities[i];
                if (e.faction === "blue" && e.baseSpeed === 0 && e.state !== "dead") {
                    const r = (e.radius || 1.0) + 0.8;
                    const dx = e.x - x;
                    const dz = e.z - z;
                    if (dx * dx + dz * dz < r * r) {
                        blocked = true;
                        break;
                    }
                }
            }
            if (!blocked) {
                tiles.push({ x, z });
            }
        }
    }
    if (tiles.length === 0) {
        tiles.push({ x: cx + 8, z: cz });
    }
    window.__blueCastleSpawnTiles = tiles;
}

function buildBotCastle(cx, cz) {
    createEntity("keep", "blue", cx, cz);
    // 3-thick towering walls
    const layers = [16, 17, 18];
    for (let layer of layers) {
        const isOuter = (layer === 18);
        const wHeight = 3;
        // Left wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            let e;
            if (Math.abs(z - cz) <= 1) e = createEntity("gatehouse", "blue", cx - layer, z);
            else e = createEntity("wall_column", "blue", cx - layer, z);
            e.height = wHeight;
            e.originalHeight = wHeight;
            e.exactHeight = wHeight;
            if (e.type === "wall_column") {
                e.blocks = [{hp:100}, {hp:100}, {hp:100}];
            } else {
                e.dimY = wHeight;
            }
            e.health = 100 * wHeight;
            e.maxHp = 100 * wHeight;
            e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh);
            disposeHierarchy(e.mesh);
            e.mesh = buildEntityMesh(e);
            e.mesh.position.set(e.x, e.y, e.z);
            scene.add(e.mesh);
        }
        // Right wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            let e;
            if (Math.abs(z - cz) <= 1) e = createEntity("gatehouse", "blue", cx + layer, z);
            else e = createEntity("wall_column", "blue", cx + layer, z);
            e.height = wHeight;
            e.originalHeight = wHeight;
            e.exactHeight = wHeight;
            if (e.type === "wall_column") {
                e.blocks = [{hp:100}, {hp:100}, {hp:100}];
            } else {
                e.dimY = wHeight;
            }
            e.health = 100 * wHeight;
            e.maxHp = 100 * wHeight;
            e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh);
            disposeHierarchy(e.mesh);
            e.mesh = buildEntityMesh(e);
            e.mesh.position.set(e.x, e.y, e.z);
            scene.add(e.mesh);
        }
        // Top wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            let e;
            if (Math.abs(x - cx) <= 1) e = createEntity("gatehouse", "blue", x, cz - layer);
            else e = createEntity("wall_column", "blue", x, cz - layer);
            e.height = wHeight;
            e.originalHeight = wHeight;
            e.exactHeight = wHeight;
            if (e.type === "wall_column") {
                e.blocks = [{hp:100}, {hp:100}, {hp:100}];
            } else {
                e.dimY = wHeight;
            }
            e.health = 100 * wHeight;
            e.maxHp = 100 * wHeight;
            e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh);
            disposeHierarchy(e.mesh);
            e.mesh = buildEntityMesh(e);
            e.mesh.position.set(e.x, e.y, e.z);
            scene.add(e.mesh);
        }
        // Bottom wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            let e;
            if (Math.abs(x - cx) <= 1) e = createEntity("gatehouse", "blue", x, cz + layer);
            else e = createEntity("wall_column", "blue", x, cz + layer);
            e.height = wHeight;
            e.originalHeight = wHeight;
            e.exactHeight = wHeight;
            if (e.type === "wall_column") {
                e.blocks = [{hp:100}, {hp:100}, {hp:100}];
            } else {
                e.dimY = wHeight;
            }
            e.health = 100 * wHeight;
            e.maxHp = 100 * wHeight;
            e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh);
            disposeHierarchy(e.mesh);
            e.mesh = buildEntityMesh(e);
            e.mesh.position.set(e.x, e.y, e.z);
            scene.add(e.mesh);
        }
    }
    // 6 Houses (Left top and bottom)
    createEntity("house", "blue", cx - 8, cz - 8);
    createEntity("house", "blue", cx - 8, cz - 4);
    createEntity("house", "blue", cx - 4, cz - 8);
    createEntity("house", "blue", cx - 8, cz + 8);
    createEntity("house", "blue", cx - 8, cz + 4);
    createEntity("house", "blue", cx - 4, cz + 8);
    // 1 Barracks (Right bottom)
    createEntity("barracks", "blue", cx + 8, cz + 8);
    // 1 Siege Shop (Right top)
    createEntity("siegeshop", "blue", cx + 8, cz - 8);
    // Force path grid update so spawned units on walls are properly elevated
    updatePathGrid();
    updateRegionGrid();
    needsPathGridUpdate = false;
    needsRegionGridUpdate = false;
    cacheBlueCastleSpawnTiles(cx, cz);
    // Blue King + 10 Crossbowmen on keep
    const king = createEntity("king", "blue", cx, cz);
    king.y = getFloorHeight({y:10000}, cx, cz).y + 12; // on top of keep
    king.mesh.position.set(king.x, king.y, king.z);
    for (let i = 0; i < 10; i++) {
        const u = createEntity("soldier", "blue", cx + GameRNG.sim.centered(4), cz + GameRNG.sim.centered(4));
        u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
        const config = { weapon: "Crossbow", armors: ["cloth", "leather", "chain", "plate"], hasHorse: false };
        applyEquipmentStats(u, config);
    }
    // Longbowmen on walls (scattered on outer walls)
    for (let i = 0; i < 15; i++) {
        const walls = entities.filter(e => e.type === "wall_column" && e.faction === "blue" && e.isOuterWall);
        if (walls.length > 0) {
            const w = GameRNG.sim.pick(walls);
            const u = createEntity("soldier", "blue", w.x, w.z);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            const config = { weapon: "Longbow", armors: ["cloth", "leather"], hasHorse: false };
            applyEquipmentStats(u, config);
        }
    }
}

function buildHardBotCastle(cx, cz) {
    createEntity("keep", "blue", cx, cz);
    // 3-thick towering walls
    const layers = [16, 17, 18];
    const wHeight = 10;
    for (let layer of layers) {
        const isOuter = (layer === 18);
        
        // Left wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            let e;
            if (Math.abs(z - cz) <= 1) e = createEntity("gatehouse", "blue", cx - layer, z);
            else e = createEntity("wall_column", "blue", cx - layer, z);
            e.height = wHeight; e.originalHeight = wHeight; e.exactHeight = wHeight;
            if (e.type === "wall_column") e.blocks = Array.from({length: wHeight}, () => ({hp:100}));
            else e.dimY = wHeight;
            e.health = 100 * wHeight; e.maxHp = 100 * wHeight; e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh); disposeHierarchy(e.mesh); e.mesh = buildEntityMesh(e); e.mesh.position.set(e.x, e.y, e.z); scene.add(e.mesh);
        }
        // Right wall
        for (let z = cz - layer; z <= cz + layer; z++) {
            let e;
            if (Math.abs(z - cz) <= 1) e = createEntity("gatehouse", "blue", cx + layer, z);
            else e = createEntity("wall_column", "blue", cx + layer, z);
            e.height = wHeight; e.originalHeight = wHeight; e.exactHeight = wHeight;
            if (e.type === "wall_column") e.blocks = Array.from({length: wHeight}, () => ({hp:100}));
            else e.dimY = wHeight;
            e.health = 100 * wHeight; e.maxHp = 100 * wHeight; e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh); disposeHierarchy(e.mesh); e.mesh = buildEntityMesh(e); e.mesh.position.set(e.x, e.y, e.z); scene.add(e.mesh);
        }
        // Top wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            let e;
            if (Math.abs(x - cx) <= 1) e = createEntity("gatehouse", "blue", x, cz - layer);
            else e = createEntity("wall_column", "blue", x, cz - layer);
            e.height = wHeight; e.originalHeight = wHeight; e.exactHeight = wHeight;
            if (e.type === "wall_column") e.blocks = Array.from({length: wHeight}, () => ({hp:100}));
            else e.dimY = wHeight;
            e.health = 100 * wHeight; e.maxHp = 100 * wHeight; e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh); disposeHierarchy(e.mesh); e.mesh = buildEntityMesh(e); e.mesh.position.set(e.x, e.y, e.z); scene.add(e.mesh);
        }
        // Bottom wall
        for (let x = cx - layer + 1; x <= cx + layer - 1; x++) {
            let e;
            if (Math.abs(x - cx) <= 1) e = createEntity("gatehouse", "blue", x, cz + layer);
            else e = createEntity("wall_column", "blue", x, cz + layer);
            e.height = wHeight; e.originalHeight = wHeight; e.exactHeight = wHeight;
            if (e.type === "wall_column") e.blocks = Array.from({length: wHeight}, () => ({hp:100}));
            else e.dimY = wHeight;
            e.health = 100 * wHeight; e.maxHp = 100 * wHeight; e.maxHealth = 100 * wHeight;
            e.isOuterWall = isOuter;
            scene.remove(e.mesh); disposeHierarchy(e.mesh); e.mesh = buildEntityMesh(e); e.mesh.position.set(e.x, e.y, e.z); scene.add(e.mesh);
        }
    }
    
    // 4 Corner Towers (9-wide, 13-high)
    const corners = [
        {x: cx - 18, z: cz - 18},
        {x: cx + 18, z: cz - 18},
        {x: cx - 18, z: cz + 18},
        {x: cx + 18, z: cz + 18}
    ];
    corners.forEach(c => {
        const t = createEntity("tower", "blue", c.x, c.z);
        t.material = "stone"; t.armor = 9; t.dimX = 9; t.dimZ = 9;
        t.dimY = 13; t.height = 13; t.radius = 4;
        t.footprint = [];
        for (let tx = c.x - 4; tx <= c.x + 4; tx++) {
            for (let tz = c.z - 4; tz <= c.z + 4; tz++) {
                const isCren = (tx === c.x - 4 || tx === c.x + 4 || tz === c.z - 4 || tz === c.z + 4);
                t.footprint.push({ x: tx, z: tz, isCren: isCren });
            }
        }
        t.maxHp = t.footprint.length * 13 * 100;
        t.maxHealth = t.maxHp; t.health = t.maxHp;
        t.childTiles = [];
        t.footprint.forEach(p => {
            const child = createEntity("tower_tile", "blue", p.x, p.z);
            child.parentId = t.id; child.material = "stone"; child.dimX = 1; child.dimY = 13; child.dimZ = 1; child.height = 13;
            child.maxHealth = t.maxHp; child.health = t.maxHp;
            scene.remove(child.mesh); disposeHierarchy(child.mesh); child.mesh = buildEntityMesh(child); child.mesh.position.set(child.x, child.y, child.z); scene.add(child.mesh);
            t.childTiles.push(child.id);
        });
        scene.remove(t.mesh); disposeHierarchy(t.mesh); t.mesh = buildEntityMesh(t); t.mesh.position.set(t.x, t.y, t.z); scene.add(t.mesh);

        // Add units to tower!
        let spawnU = (type, wp, dx, dz, armorArr) => {
            let u = createEntity(type, "blue", c.x + dx, c.z + dz);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            if (wp) applyEquipmentStats(u, { weapon: wp, armors: armorArr || [], hasHorse: false });
        };
        spawnU("siege_catapult", null, -2, -2);
        spawnU("siege_ballista", null, 2, -2);
        spawnU("siege_mangonel", null, -2, 2);
        spawnU("siege_trebuchet", null, 2, 2);
        for(let i=0; i<5; i++) spawnU("soldier", "Shield", GameRNG.sim.centered(6), GameRNG.sim.centered(6), ["plate", "chain", "leather", "cloth"]);
        for(let i=0; i<10; i++) spawnU("soldier", "Crossbow", GameRNG.sim.centered(6), GameRNG.sim.centered(6), ["plate", "chain", "leather", "cloth"]);
    });

    // Central 20-high Tower for the King (3-wide)
    const kt = createEntity("tower", "blue", cx, cz);
    kt.material = "stone"; kt.armor = 9; kt.dimX = 3; kt.dimZ = 3;
    kt.dimY = 20; kt.height = 20; kt.radius = 1;
    kt.footprint = [];
    for (let tx = cx - 1; tx <= cx + 1; tx++) {
        for (let tz = cz - 1; tz <= cz + 1; tz++) {
            const isCren = (tx === cx - 1 || tx === cx + 1 || tz === cz - 1 || tz === cz + 1);
            kt.footprint.push({ x: tx, z: tz, isCren: isCren });
        }
    }
    kt.maxHp = kt.footprint.length * 20 * 100;
    kt.maxHealth = kt.maxHp; kt.health = kt.maxHp;
    kt.childTiles = [];
    kt.footprint.forEach(p => {
        const child = createEntity("tower_tile", "blue", p.x, p.z);
        child.parentId = kt.id; child.material = "stone"; child.dimX = 1; child.dimY = 20; child.dimZ = 1; child.height = 20;
        child.maxHealth = kt.maxHp; child.health = kt.maxHp;
        scene.remove(child.mesh); disposeHierarchy(child.mesh); child.mesh = buildEntityMesh(child); child.mesh.position.set(child.x, child.y, child.z); scene.add(child.mesh);
        kt.childTiles.push(child.id);
    });
    scene.remove(kt.mesh); disposeHierarchy(kt.mesh); kt.mesh = buildEntityMesh(kt); kt.mesh.position.set(kt.x, kt.y, kt.z); scene.add(kt.mesh);

    // 1-high wooden fence 10 units away (layer 28) with gates!
    const fenceLayer = 28;
    for (let x = cx - fenceLayer; x <= cx + fenceLayer; x++) {
        for (let z of [cz - fenceLayer, cz + fenceLayer]) {
            let e;
            if (Math.abs(x - cx) <= 1) e = createEntity("gatehouse", "blue", x, z);
            else e = createEntity("wall_column", "blue", x, z);
            
            e.material = "wood"; e.armor = 5; e.height = 1; e.originalHeight = 1; e.exactHeight = 1;
            if (e.type === "wall_column") {
                e.blocks = [{hp:100}];
            } else {
                e.dimY = 1;
            }
            e.health = 100; e.maxHp = 100; e.maxHealth = 100; e.isOuterWall = true;
            scene.remove(e.mesh); disposeHierarchy(e.mesh); e.mesh = buildEntityMesh(e); e.mesh.position.set(e.x, e.y, e.z); scene.add(e.mesh);
        }
    }
    for (let z = cz - fenceLayer + 1; z <= cz + fenceLayer - 1; z++) {
        for (let x of [cx - fenceLayer, cx + fenceLayer]) {
            let e;
            if (Math.abs(z - cz) <= 1) e = createEntity("gatehouse", "blue", x, z);
            else e = createEntity("wall_column", "blue", x, z);
            
            e.material = "wood"; e.armor = 5; e.height = 1; e.originalHeight = 1; e.exactHeight = 1;
            if (e.type === "wall_column") {
                e.blocks = [{hp:100}];
            } else {
                e.dimY = 1;
            }
            e.health = 100; e.maxHp = 100; e.maxHealth = 100; e.isOuterWall = true;
            scene.remove(e.mesh); disposeHierarchy(e.mesh); e.mesh = buildEntityMesh(e); e.mesh.position.set(e.x, e.y, e.z); scene.add(e.mesh);
        }
    }

    // 6 Houses (Left top and bottom)
    createEntity("house", "blue", cx - 8, cz - 8);
    createEntity("house", "blue", cx - 8, cz - 4);
    createEntity("house", "blue", cx - 4, cz - 8);
    createEntity("house", "blue", cx - 8, cz + 8);
    createEntity("house", "blue", cx - 8, cz + 4);
    createEntity("house", "blue", cx - 4, cz + 8);
    // 1 Barracks (Right bottom)
    createEntity("barracks", "blue", cx + 8, cz + 8);
    // 1 Siege Shop (Right top)
    createEntity("siegeshop", "blue", cx + 8, cz - 8);
    
    // Force path grid update so spawned units on walls are properly elevated
    updatePathGrid();
    updateRegionGrid();
    needsPathGridUpdate = false;
    needsRegionGridUpdate = false;
    cacheBlueCastleSpawnTiles(cx, cz);
    
    // Blue King on 20-high central tower, troops on the keep roof
    const king = createEntity("king", "blue", cx, cz);
    king.y = 10000; king.y = getFloorHeight(king, king.x, king.z).y;
    king.mesh.position.set(king.x, king.y, king.z);
    king.mesh.rotation.y = Math.atan2(-80 - king.x, -40 - king.z);
    king.speed = 0; // Lock the king in place so he doesn't wander off the tower
    
    const keepSpawns = [
        {x: 2.2, z: 2.2}, {x: -2.2, z: -2.2}, {x: 2.2, z: -2.2}, {x: -2.2, z: 2.2},
        {x: 2.2, z: 0.7}, {x: 2.2, z: -0.7},
        {x: -2.2, z: 0.7}, {x: -2.2, z: -0.7},
        {x: 0.7, z: 2.2}, {x: -0.7, z: 2.2},
        {x: 0.7, z: -2.2}, {x: -0.7, z: -2.2}
    ];
    
    for (let i = 0; i < 2; i++) {
        const pos = keepSpawns.shift();
        const rk = createEntity("soldier", "blue", cx + pos.x, cz + pos.z);
        rk.y = 10000; rk.y = getFloorHeight(rk, rk.x, rk.z).y;
        applyEquipmentStats(rk, { weapon: "RoyalKnight", armors: [], hasHorse: true });
    }
    
    for (let i = 0; i < 10; i++) {
        const pos = keepSpawns.shift();
        const u = createEntity("soldier", "blue", cx + pos.x, cz + pos.z);
        u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
        applyEquipmentStats(u, { weapon: "Crossbow", armors: ["cloth", "leather", "chain", "plate"], hasHorse: false });
    }
    
    // Longbowmen on walls
    for (let i = 0; i < 15; i++) {
        const walls = entities.filter(e => e.type === "wall_column" && e.faction === "blue" && e.isOuterWall);
        if (walls.length > 0) {
            const w = GameRNG.sim.pick(walls);
            const u = createEntity("soldier", "blue", w.x, w.z);
            u.y = 10000; u.y = getFloorHeight(u, u.x, u.z).y;
            applyEquipmentStats(u, { weapon: "Longbow", armors: ["cloth", "leather"], hasHorse: false });
        }
    }
}



function disposeHierarchy(node) {
    if (!node) return;
    node.traverse((child) => {
        if (child.isMesh || child.isSprite || child.isLine || child.isPoints) {
            if (child.geometry) child.geometry.dispose();
            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach(mat => {
                        if (mat.map) mat.map.dispose();
                        mat.dispose();
                    });
                } else {
                    if (child.material.map) child.material.map.dispose();
                    child.material.dispose();
                }
            }
        }
    });
}

function init() {
    const container = document.getElementById("game-container");
    // Create Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xb2ebf2);
    scene.fog = new THREE.FogExp2(0xb2ebf2, 0.0015);
    // Create Camera
    camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 1000);
    updateCameraPosition();
    // Create Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    wallTargetIndicator = new THREE.Mesh(
        new THREE.TorusGeometry(0.8, 0.1, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    wallTargetIndicator.rotation.x = Math.PI / 2;
    wallTargetIndicator.visible = false;
    scene.add(wallTargetIndicator);
    attackGroundIndicator = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    attackGroundIndicator.rotation.x = -Math.PI / 2;
    attackGroundIndicator.visible = false;
    const crossHair1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 2.8), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
    const crossHair2 = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.2), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
    attackGroundIndicator.add(crossHair1);
    attackGroundIndicator.add(crossHair2);
    scene.add(attackGroundIndicator);
    
    helpGroundIndicator = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0x0088ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    helpGroundIndicator.rotation.x = -Math.PI / 2;
    helpGroundIndicator.visible = false;
    const hPlus1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 1.5), new THREE.MeshBasicMaterial({ color: 0x0088ff }));
    const hPlus2 = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.3), new THREE.MeshBasicMaterial({ color: 0x0088ff }));
    helpGroundIndicator.add(hPlus1);
    helpGroundIndicator.add(hPlus2);
    scene.add(helpGroundIndicator);
    
    helpHoverIndicator = new THREE.Group();
    const hCross1 = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 1.2), new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    const hCross2 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.15), new THREE.MeshBasicMaterial({ color: 0x00ffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    hCross1.rotation.z = Math.PI / 4;
    hCross2.rotation.z = Math.PI / 4;
    helpHoverIndicator.add(hCross1);
    helpHoverIndicator.add(hCross2);
    helpHoverIndicator.visible = false;
    scene.add(helpHoverIndicator);
    fightMoveIndicator = new THREE.Mesh(
        new THREE.RingGeometry(0.8, 1.2, 16),
        new THREE.MeshBasicMaterial({ color: 0xffaa00, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
    );
    fightMoveIndicator.rotation.x = -Math.PI / 2;
    fightMoveIndicator.visible = false;
    const sword1 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 2.5), new THREE.MeshBasicMaterial({ color: 0xffaa00 }));
    sword1.rotation.z = Math.PI / 4;
    const sword2 = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 2.5), new THREE.MeshBasicMaterial({ color: 0xffaa00 }));
    sword2.rotation.z = -Math.PI / 4;
    fightMoveIndicator.add(sword1);
    fightMoveIndicator.add(sword2);
    scene.add(fightMoveIndicator);
    const moveMarkersGeo = new THREE.BufferGeometry();
    const moveMarkersMat = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.6 });
    moveMarkersLine = new THREE.LineSegments(moveMarkersGeo, moveMarkersMat);
    moveMarkersLine.renderOrder = 998;
    moveMarkersLine.frustumCulled = false;
    scene.add(moveMarkersLine);
    const rangeMarkersGeo = new THREE.BufferGeometry();
    const rangeMarkersMat = new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.6 });
    rangeMarkersLine = new THREE.LineSegments(rangeMarkersGeo, rangeMarkersMat);
    rangeMarkersLine.renderOrder = 998;
    rangeMarkersLine.frustumCulled = false;
    scene.add(rangeMarkersLine);
    enemyTargetIndicator = new THREE.Group();
    const eCrossHair1 = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 1.2), new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    const eCrossHair2 = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.15), new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    eCrossHair1.rotation.z = Math.PI / 4;
    eCrossHair2.rotation.z = Math.PI / 4;
    enemyTargetIndicator.add(eCrossHair1);
    enemyTargetIndicator.add(eCrossHair2);
    enemyTargetIndicator.visible = false;
    scene.add(enemyTargetIndicator);
    // Lighting
    ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
    scene.add(ambientLight);
    directionalLight = new THREE.DirectionalLight(0xfffaed, 0.85);
    directionalLight.position.set(50, 80, 40);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 250;
    const d = 120;
    directionalLight.shadow.camera.left = -d;
    directionalLight.shadow.camera.right = d;
    directionalLight.shadow.camera.top = d;
    directionalLight.shadow.camera.bottom = -d;
    directionalLight.shadow.bias = -0.0005;
    scene.add(directionalLight);
    // Build Terrain
    buildTerrain();
    // Spawn Plentiful Resource Deposits (4-5 of each)
    spawnResourceDeposits();
    // (Bases are now created when the user clicks a difficulty button)
    // Setup Procedural Trees (add to entities as harvestable objects)
    growForest();
    // Event Listeners
    window.addEventListener("resize", onWindowResize);

const minimapCanvas = document.getElementById("minimap");
if (minimapCanvas) {
    minimapCanvas.addEventListener("mousedown", (e) => {
        const rect = minimapCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        const worldX = (x / minimapCanvas.width) * 300 - 150;
        const worldZ = (y / minimapCanvas.height) * 300 - 150;
        
        cameraLookAt.x = worldX;
        cameraLookAt.z = worldZ;
        cameraLookAt.y = typeof getTerrainHeight === "function" ? getTerrainHeight(worldX, worldZ) : 0;
    });
    let isMinimapDragging = false;
    minimapCanvas.addEventListener("mousedown", (e) => {
        isMinimapDragging = true;
    });
    window.addEventListener("mouseup", (e) => {
        isMinimapDragging = false;
    });
    window.addEventListener("mousemove", (e) => {
        if (isMinimapDragging) {
            const rect = minimapCanvas.getBoundingClientRect();
            let x = e.clientX - rect.left;
            let y = e.clientY - rect.top;
            x = Math.max(0, Math.min(x, minimapCanvas.width));
            y = Math.max(0, Math.min(y, minimapCanvas.height));
            
            const worldX = (x / minimapCanvas.width) * 300 - 150;
            const worldZ = (y / minimapCanvas.height) * 300 - 150;
            
            cameraLookAt.x = worldX;
            cameraLookAt.z = worldZ;
            cameraLookAt.y = typeof getTerrainHeight === "function" ? getTerrainHeight(worldX, worldZ) : 0;
        }
    });

}

    container.addEventListener("mousedown", onMouseDown);
    container.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    container.addEventListener("wheel", onMouseWheel);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    container.addEventListener("contextmenu", (e) => e.preventDefault());
    // Setup Sliders
    const tSlider = document.getElementById("wall-thickness");
    if(tSlider) tSlider.addEventListener("input", (e) => document.getElementById("lbl-wall-thickness").innerText = e.target.value);
    const hSlider = document.getElementById("wall-height");
    if(hSlider) hSlider.addEventListener("input", (e) => document.getElementById("lbl-wall-height").innerText = e.target.value);
    const sSlider = document.getElementById("wall-slope");
    if(sSlider) sSlider.addEventListener("input", (e) => document.getElementById("lbl-wall-slope").innerText = e.target.value);

    // Setup Slider Adjustment Buttons
    const adjustSlider = (sliderId, labelId, deltaMultiplier) => {
        const slider = document.getElementById(sliderId);
        if (slider) {
            const step = parseInt(slider.step, 10) || 1;
            let newVal = parseInt(slider.value, 10) + (deltaMultiplier * step);
            const min = parseInt(slider.min, 10);
            const max = parseInt(slider.max, 10);
            if (newVal < min) newVal = min;
            if (newVal > max) newVal = max;
            slider.value = newVal;
            document.getElementById(labelId).innerText = newVal;
            if (typeof lastGhostUpdateKey !== 'undefined') lastGhostUpdateKey = "";
        }
    };
    document.getElementById("btn-thick-minus")?.addEventListener("click", () => adjustSlider("wall-thickness", "lbl-wall-thickness", -1));
    document.getElementById("btn-thick-plus")?.addEventListener("click", () => adjustSlider("wall-thickness", "lbl-wall-thickness", 1));
    document.getElementById("btn-height-minus")?.addEventListener("click", () => adjustSlider("wall-height", "lbl-wall-height", -1));
    document.getElementById("btn-height-plus")?.addEventListener("click", () => adjustSlider("wall-height", "lbl-wall-height", 1));
    document.getElementById("btn-slope-minus")?.addEventListener("click", () => adjustSlider("wall-slope", "lbl-wall-slope", -1));
    document.getElementById("btn-slope-plus")?.addEventListener("click", () => adjustSlider("wall-slope", "lbl-wall-slope", 1));
    // Setup UI Tab Buttons
    document.getElementById("tab-civilian").addEventListener("click", () => showBuildTab("civilian"));
    document.getElementById("tab-military").addEventListener("click", () => showBuildTab("military"));
    document.getElementById("tab-walls").addEventListener("click", () => showBuildTab("walls"));
    const tabLuxuries = document.getElementById("tab-luxuries");
    if (tabLuxuries) tabLuxuries.addEventListener("click", () => showBuildTab("luxuries"));
    const tabRepair = document.getElementById("tab-repair");
    if (tabRepair) {
        tabRepair.addEventListener("click", () => showBuildTab("repair"));
    }
    const tabCancel = document.getElementById("tab-cancel");
    if (tabCancel) {
        tabCancel.addEventListener("click", () => showBuildTab("cancel"));
        tabCancel.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            clearAllBlueprintsAndRepairs();
        });
    }
    const tabDemolish = document.getElementById("tab-demolish");
    if (tabDemolish) {
        tabDemolish.addEventListener("click", () => showBuildTab("demolish"));
    }
    const btnUndo = document.getElementById("btn-undo");
    if (btnUndo) {
        btnUndo.addEventListener("click", () => undoLastBlueprint());
    }
    // Setup Wall Tools
    const wallTools = ["freehand", "line", "box", "circle", "ramp", "delete"];
    wallTools.forEach(t => {
        document.getElementById(`btn-tool-${t}`).addEventListener("click", () => {
            wallDrawMode = t;
            placementMode = null;
            if (placementGhost) placementGhost.visible = false;
            // Highlight active tool
            wallTools.forEach(tt => document.getElementById(`btn-tool-${tt}`).classList.remove("active-prod"));
            document.getElementById("btn-build-gatehouse").classList.remove("active-prod");
            document.getElementById("btn-build-tower").classList.remove("active-prod");
            document.getElementById(`btn-tool-${t}`).classList.add("active-prod");
        });
    });
    document.getElementById("btn-build-gatehouse").addEventListener("click", () => {
        wallDrawMode = "gatehouse";
        placementMode = null;
        if (placementGhost) placementGhost.visible = false;
        wallTools.forEach(tt => document.getElementById(`btn-tool-${tt}`).classList.remove("active-prod"));
        document.getElementById("btn-build-tower").classList.remove("active-prod");
        document.getElementById("btn-build-gatehouse").classList.add("active-prod");
    });
    document.getElementById("btn-build-tower").addEventListener("click", () => {
        wallDrawMode = "tower";
        placementMode = null;
        if (placementGhost) placementGhost.visible = false;
        wallTools.forEach(tt => document.getElementById(`btn-tool-${tt}`).classList.remove("active-prod"));
        document.getElementById("btn-build-gatehouse").classList.remove("active-prod");
        document.getElementById("btn-build-tower").classList.add("active-prod");
    });
    // Setup GUI Button Handlers
    const civilianKeys = ["house", "farm", "stables", "woodcutter", "mine", "market", "loadhouse"];
    civilianKeys.forEach(k => {
        document.getElementById(`btn-build-${k}`).addEventListener("click", () => startPlacement(k));
    });
    const luxuryKeys = ["bakery", "brewery", "carpenter", "jeweler"];
    luxuryKeys.forEach(k => {
        document.getElementById(`btn-build-${k}`).addEventListener("click", () => startPlacement(k));
    });
    const militaryKeys = ["barracks", "mercenary_post", "siegeshop", "poleturner", "gruntshop", "blacksmith", "knightarms", "fletcher", "tailor", "armorer"];
    militaryKeys.forEach(k => {
        document.getElementById(`btn-build-${k}`).addEventListener("click", () => startPlacement(k));
    });
    const weaponsToTrain = ["Spear", "Pike", "Halberd", "Poleaxe", "Axe", "Sword", "Mace", "ShortBow", "Longbow", "Crossbow"];
    weaponsToTrain.forEach(w => {
        const actualWeapon = w === "ShortBow" ? "Short Bow" : w;
        document.getElementById(`btn-train-${w}`).addEventListener("click", (e) => trainUnitFromSelectedBarracks(actualWeapon, e));
    });
    document.getElementById("btn-train-RoyalKnight").addEventListener("click", (e) => trainMercenary("RoyalKnight", e));
    document.getElementById("btn-train-Grunt").addEventListener("click", (e) => trainMercenary("Grunt", e));
    document.getElementById("btn-train-Thug").addEventListener("click", (e) => trainMercenary("Thug", e));
    document.getElementById("btn-train-Brute").addEventListener("click", (e) => trainMercenary("Brute", e));
    document.getElementById("btn-train-Slinger").addEventListener("click", (e) => trainMercenary("Slinger", e));
    document.getElementById("btn-train-Spy").addEventListener("click", (e) => trainMercenary("Spy", e));
    document.getElementById("btn-train-Assassin").addEventListener("click", (e) => trainMercenary("Assassin", e));
    document.getElementById("btn-train-Doppelsoldner").addEventListener("click", (e) => trainMercenary("Doppelsoldner", e));
    const siegeToTrain = ["Shield", "Ballista", "Catapult", "Mangonel", "Trebuchet", "Ram", "SiegeTower"];
    siegeToTrain.forEach(w => {
        document.getElementById(`btn-train-${w}`).addEventListener("click", (e) => trainSiegeUnitFromSelectedShop(w, e));
    });
    document.getElementById("btn-restart").addEventListener("click", restartGame);
    const btnCancelQueue = document.getElementById("btn-cancel-military-queue");
    if (btnCancelQueue) btnCancelQueue.addEventListener("click", () => window.cancelMilitaryQueue(localFaction));
    const btnCancelSiegeQueue = document.getElementById("btn-cancel-siege-queue");
    if (btnCancelSiegeQueue) btnCancelSiegeQueue.addEventListener("click", () => window.cancelSiegeQueue(localFaction));
    const btnAttackGround = document.getElementById("btn-attack-ground");
    if (btnAttackGround) btnAttackGround.addEventListener("click", () => {
        attackGroundMode = !attackGroundMode;
        if (attackGroundMode) {
            document.body.style.cursor = "crosshair";
        } else {
            document.body.style.cursor = "default";
            if (attackGroundIndicator) attackGroundIndicator.visible = false;
        }
    });
    // Setup Toggle Buttons for Workshops
    document.getElementById("btn-product-1").addEventListener("click", () => toggleWorkshopProduct(0));
    document.getElementById("btn-product-2").addEventListener("click", () => toggleWorkshopProduct(1));
    // Set initial UI
    updateUI();
    // Start Game Loop
    needsPathGridUpdate = true;
    needsRegionGridUpdate = true;
    requestAnimationFrame(gameLoop);
}
// --- TERRAIN BUILDER ---
function buildTerrain() {
    if (terrainMesh) {
        scene.remove(terrainMesh);
        disposeHierarchy(terrainMesh);
        terrainMesh = null;
    }
    const size = 300;
    const segments = 100;
    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = -pos.getY(i);
        const y = getTerrainHeight(x, z);
        pos.setZ(i, y);
    }
    geometry.computeVertexNormals();
    geometry.rotateX(-Math.PI / 2);
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = "#f0f0f0";
    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) {
            if ((i + j) % 2 === 0) {
                ctx.fillRect(i * 64, j * 64, 64, 64);
            }
        }
    }
    GameRNG.resetStream("vfx");
    ctx.fillStyle = "#e0e0e0";
    for (let i = 0; i < 400; i++) {
        const rx = GameRNG.vfx.next() * 512;
        const ry = GameRNG.vfx.next() * 512;
        ctx.fillRect(rx, ry, 2 + GameRNG.vfx.next()*2, 2 + GameRNG.vfx.next()*2);
    }
    // Assign vertex colors based on steepness (normal.y)
    const colors = [];
    const colorGrass = new THREE.Color(0x4caf50); // Lush green
    const colorDeadGrass = new THREE.Color(0xd2b48c); // Tan / dead grass
    const colorDirt = new THREE.Color(0x8d6e63);  // Dirt brown
    const colorStone = new THREE.Color(0x78909c); // Slate grey
    const norms = geometry.attributes.normal;
    for (let i = 0; i < norms.count; i++) {
        const ny = norms.getY(i);
        let finalColor = new THREE.Color();
        if (ny >= 0.996) { // ~5 degrees or flatter
            finalColor.copy(colorGrass);
        } else if (ny >= 0.95) { // ~5 to ~18 degrees
            const t = (ny - 0.95) / (0.996 - 0.95);
            finalColor.copy(colorDeadGrass).lerp(colorGrass, Math.pow(t, 4.0)); // curve it so it favors tan heavily to show building placement limits
        } else if (ny >= 0.8) { // ~18 to ~36 degrees
            const t = (ny - 0.8) / (0.95 - 0.8);
            finalColor.copy(colorDirt).lerp(colorDeadGrass, t);
        } else { // > 36 degrees
            const t = Math.max(0, (ny - 0.5) / (0.8 - 0.5));
            finalColor.copy(colorStone).lerp(colorDirt, t);
        }
        colors.push(finalColor.r, finalColor.g, finalColor.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(15, 15);
    const material = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.9,
        metalness: 0.15,
        flatShading: true,
        vertexColors: true
    });
    terrainMesh = new THREE.Mesh(geometry, material);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);
}
// --- VISUAL RESOURCE DEPOSITS SPARK ---
function spawnResourceDeposits() {
    GameRNG.resetStream("deposits");
    for (let i = 0; i < resourceDeposits.length; i++) {
        if (resourceDeposits[i] && resourceDeposits[i].mesh) {
            scene.remove(resourceDeposits[i].mesh);
            disposeHierarchy(resourceDeposits[i].mesh);
        }
    }
    resourceDeposits.length = 0;
    // Generate circular deposits on the field
    const configs = [
        { type: "fertile", color: 0x388e3c, radius: 11, count: 6 }, // lush forest-green
        { type: "iron",    color: 0x7e57c2, radius: 4,  count: 6 }, // metallic purple-grey
        { type: "stone",   color: 0x78909c, radius: 4,  count: 6 }, // slate grey
        { type: "gold",    color: 0xffb300, radius: 3.5, count: 6 }  // glittering gold
    ];
    configs.forEach(cfg => {
        for (let i = 0; i < cfg.count; i += 2) {
            // Distribute widely across map boundaries (between -120 and 120)
            let x = (GameRNG.deposits.next() - 0.5) * 220;
            let z = (GameRNG.deposits.next() - 0.5) * 220;
            // Do not spawn immediately adjacent to Red Keep (-80, -40) or Blue Keep (80, 40)
            if (Math.hypot(x - (-80), z - (-40)) < 30.0 || Math.hypot(x - 80, z - 40) < 30.0) {
                i -= 2;
                continue;
            }
            const points = [
                { x: x, z: z },
                { x: -x, z: -z }
            ];
            points.forEach(pt => {
                // Create flat draped circle mesh
                const mesh = createDepositMesh(pt.x, pt.z, cfg.radius, cfg.color);
                scene.add(mesh);
                resourceDeposits.push({
                    type: cfg.type,
                    x: pt.x,
                    z: pt.z,
                    radius: cfg.radius,
                    mesh: mesh
                });
            });
        }
    });
    // Spawn starting deposits for Red Keep (-80, -40) and Blue Keep (80, 40)
    const keeps = [ {x: -80, z: -40}, {x: 80, z: 40} ];
    keeps.forEach(keep => {
        const startDeps = [
            { type: "gold", color: 0xffb300 },
            { type: "iron", color: 0x7e57c2 },
            { type: "stone", color: 0x78909c },
            { type: "fertile", color: 0x388e3c }
        ];
        // Distribute evenly around the keep at distance 20-25
        startDeps.forEach((dep, idx) => {
            const angle = (idx * Math.PI * 2) / 4;
            const dist = 20 + GameRNG.deposits.next() * 5;
            const dx = keep.x + Math.cos(angle) * dist;
            const dz = keep.z + Math.sin(angle) * dist;
            const r = 2.0; // small enough for exactly 1 building
            const mesh = createDepositMesh(dx, dz, r, dep.color);
            scene.add(mesh);
            resourceDeposits.push({
                type: dep.type,
                x: dx,
                z: dz,
                radius: r,
                mesh: mesh
            });
        });
    });
}
function createDepositMesh(x, z, radius, color) {
    const geo = new THREE.CircleGeometry(radius, 16);
    geo.rotateX(-Math.PI / 2);
    // Drape vertices over terrain height
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + x;
        const vz = pos.getZ(i) + z;
        const vy = getTerrainHeight(vx, vz) + 0.03; // slightly above terrain
        pos.setY(i, vy - getTerrainHeight(x, z));
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({ color: color, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, getTerrainHeight(x, z), z);
    return mesh;
}
// Check if building matches deposit type at 75% coverage
function isBuildingOnResource(bx, bz, bRadius, resourceType) {
    // Math approximation: 75% coverage if distance to center is within (DepositRadius - 0.5 * BuildingRadius)
    for (let i = 0; i < resourceDeposits.length; i++) {
        const dep = resourceDeposits[i];
        if (dep.type === resourceType) {
            const dist = Math.hypot(dep.x - bx, dep.z - bz);
            if (dist <= (dep.radius - bRadius * 0.5)) {
                return dep; // Valid overlap! Return deposit reference
            }
        }
    }
    return null;
}
// --- PROCEDURAL TREES (WOOD RESOURCE) ---
function growForest() {
    GameRNG.resetStream("forest");
    const forbiddenRadius = 15;
    const mapSize = 120;
    const treeCoords = [];
    // Scattered trees (mirrored, so we generate half)
    for (let i = 0; i < 40; i++) {
        let x = (GameRNG.forest.next() - 0.5) * mapSize * 2;
        let z = (GameRNG.forest.next() - 0.5) * mapSize * 2;
        treeCoords.push({ x: x, z: z });
        treeCoords.push({ x: -x, z: -z });
    }
    // Forest clusters (mirrored, so we generate half)
    const forestCount = 5;
    for (let f = 0; f < forestCount; f++) {
        let fx = (GameRNG.forest.next() - 0.5) * mapSize * 2;
        let fz = (GameRNG.forest.next() - 0.5) * mapSize * 2;
        for (let t = 0; t < 25; t++) {
            const angle = GameRNG.forest.next() * Math.PI * 2;
            const r = GameRNG.forest.next() * GameRNG.forest.next() * 18;
            let tx = Math.max(-mapSize, Math.min(mapSize, fx + Math.cos(angle) * r));
            let tz = Math.max(-mapSize, Math.min(mapSize, fz + Math.sin(angle) * r));
            treeCoords.push({ x: tx, z: tz });
            treeCoords.push({ x: -tx, z: -tz });
        }
    }
    // Shared Geometries & Materials for performance
    const sharedTrunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 1.8, 5);
    const sharedTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4037, roughness: 0.9 });
    const sharedConeMat = new THREE.MeshStandardMaterial({ color: 0x2e7d32, roughness: 0.85, flatShading: true });
    const sharedCone1Geo = new THREE.ConeGeometry(0.8, 1.5, 5);
    const sharedCone2Geo = new THREE.ConeGeometry(0.6, 1.2, 5);
    treeCoords.forEach(coord => {
        let x = coord.x;
        let z = coord.z;
        const distToRed = Math.hypot(x - (-80), z - (-40));
        const distToBlue = Math.hypot(x - 80, z - 40);
        if (distToRed < forbiddenRadius || distToBlue < forbiddenRadius) {
            return;
        }
        const y = getTerrainHeight(x, z);
        // Tree group mesh
        const treeGroup = new THREE.Group();
        // Trunk
        const trunk = new THREE.Mesh(sharedTrunkGeo, sharedTrunkMat);
        trunk.position.y = 0.9;
        trunk.castShadow = true;
        trunk.receiveShadow = true;
        treeGroup.add(trunk);
        // Foliage
        const cone1 = new THREE.Mesh(sharedCone1Geo, sharedConeMat);
        cone1.position.y = 1.9;
        cone1.castShadow = true;
        treeGroup.add(cone1);
        const cone2 = new THREE.Mesh(sharedCone2Geo, sharedConeMat);
        cone2.position.y = 2.7;
        cone2.castShadow = true;
        treeGroup.add(cone2);
        treeGroup.position.set(x, y, z);
        scene.add(treeGroup);
        // Register tree as harvestable static entity
        const id = nextEntityId++;
        const treeEntity = {
            id: id,
            type: "tree",
            faction: "neutral",
            x: x,
            z: z,
            y: y,
            radius: 0.5,
            height: 3.2,
            health: 400,
            maxHealth: 400,
            armor: 5,
            state: "idle",
            mesh: treeGroup
        };
        entities.push(treeEntity);
    });
}
// --- CREATE INITIAL BASES ---
function createInitialBases() {
    GameRNG.resetSimulation();
    // Red Base (Player 1)
    const redKeepX = -80;
    const redKeepZ = -40;
    const redKeepY = getTerrainHeight(redKeepX, redKeepZ);
    const redKeep = createEntity("keep", "red", redKeepX, redKeepZ);
    // Spawn red King
    createEntity("king", "red", redKeepX + 5, redKeepZ + 5);
    // Blue Base (Player 2 or AI)
    const blueKeepX = 80;
    const blueKeepZ = 40;
    const blueKeepY = getTerrainHeight(blueKeepX, blueKeepZ);
    if (gameDifficulty === "pvp") {
        const blueKeep = createEntity("keep", "blue", blueKeepX, blueKeepZ);
        blueKeep.mesh.rotation.y = Math.PI; // Flip door toward map center (symmetric with Red Keep)
        createEntity("king", "blue", blueKeepX - 5, blueKeepZ - 5);
    } else if (gameDifficulty === "hard") {
        buildHardBotCastle(blueKeepX, blueKeepZ);
    } else if (gameDifficulty !== "test") {
        buildBotCastle(blueKeepX, blueKeepZ);
    } else {
        const blueKeep = createEntity("keep", "blue", blueKeepX, blueKeepZ);
        blueKeep.mesh.rotation.y = Math.PI; // Flip door to the left side
        // Spawn blue King
        createEntity("king", "blue", blueKeepX - 5, blueKeepZ - 5);
        cacheBlueCastleSpawnTiles(blueKeepX, blueKeepZ);
    }
    
    // Spawn 10 masked assassins on Hard Mode to attack the player's king early
    if (gameDifficulty === "hard") {
        const playerKing = entities.find(e => e.type === "king" && e.faction === "red");
        if (playerKing) {
            for (let i = 0; i < 10; i++) {
                const angle = GameRNG.sim.angle();
                const dist = 150 + GameRNG.sim.next() * 10;
                const ax = redKeepX + Math.cos(angle) * dist;
                const az = redKeepZ + Math.sin(angle) * dist;
                
                const assassin = createEntity("soldier", "blue", ax, az);
                if (assassin) {
                    assassin.killCount = 1; // Give them the mask
                    applyEquipmentStats(assassin, { weapon: "Assassin", armors: ["cloth"], hasHorse: false });
                    assassin.targetEntity = null;
                    assassin.targetPosition = new THREE.Vector3(playerKing.x, playerKing.y, playerKing.z);
                    assassin.fightMoveDestination = assassin.targetPosition.clone();
                    assassin.state = "fightmove";
                    assassin.path = null;
                    assassin.pathCooldown = 0;
                }
            }
        }
    }

    // Adjust camera initial focus on local player's keep
    if (localFaction === "blue") {
        cameraLookAt.set(blueKeepX, blueKeepY, blueKeepZ);
    } else {
        cameraLookAt.set(redKeepX, redKeepY, redKeepZ);
    }
    updateCameraPosition();
}
