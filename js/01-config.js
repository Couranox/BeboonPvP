// ==========================================
// KINGDOM STRATEGY PRO - GAME ENGINE
// ==========================================
// --- GAME CONFIGURATION ---
const WEAPONS = {
    "Grunt":    { dmg: 10, cd: 1.0, range: 0.9, speedMod: 0.0, type: "melee", desc: "Grunt (Mercenary, 20 Gold)" },
    "Thug":     { dmg: 17, cd: 1.0, range: 1.0, speedMod: 0.10, type: "melee", desc: "Thug (Mercenary, 177 Gold)" },
    "Brute":    { dmg: 22, cd: 1.25, range: 1.25, speedMod: 0.0, type: "melee", desc: "Brute (Mercenary, 400 Gold)" },
    "Slinger":  { dmg: 11, cd: 1.0, range: 30.0, speedMod: 0.0, type: "bow", prepTime: 2.0, desc: "Slinger (Mercenary, 50 Gold)" },
    "Spy":      { dmg: 10, cd: 1.0, range: 0.9, speedMod: 0.0, type: "melee", hpMod: -50, desc: "Spy (Mercenary, 100 Gold) [Sabotage, Disguise]" },
    "Assassin": { dmg: 50, cd: 2.0, range: 1.28, speedMod: 0.0, type: "melee", desc: "Assassin (Mercenary, 500 Gold) [Stealth, Climbs Walls]" },
    "Doppelsoldner": { dmg: 34, cd: 1.5, range: 1.6, speedMod: 0.0, type: "melee", desc: "Doppelsoldner (Mercenary, 1000 Gold) [AoE Attack]" },
    "RoyalKnight": { dmg: 25, cd: 1.0, range: 1.3, speedMod: 0.0, type: "melee", desc: "Royal Knight (Mercenary, 1777 Gold)" },
    "Spear":    { dmg: 10, cd: 0.8, range: 2.1, speedMod: -0.10, type: "melee", vsCav: 2, desc: "Spear (+2.1 Range, -10% Speed)" },
    "Pike":     { dmg: 17, cd: 2.0, range: 3.1, speedMod: -0.20, type: "melee", vsCav: 3, desc: "Pike (+3.1 Range, -20% Speed)" },
    "Halberd":  { dmg: 22, cd: 2.0, range: 2.1, speedMod: -0.20, type: "melee", vsCav: 2, armorPen: 3, desc: "Halberd (+2.1 Range, -20% Speed)" },
    "Poleaxe":  { dmg: 30, cd: 1.5, range: 1.6, speedMod: -0.15, type: "melee", armorPen: 4, desc: "Poleaxe (+1.6 Range, -15% Speed)" },
    "Axe":      { dmg: 15, cd: 0.8,  range: 0.9, speedMod: 0.0,  type: "melee",  desc: "Battle Axe (Medium vs armor)" },
    "Sword":    { dmg: 10, cd: 0.4,  range: 1.25, speedMod: 0.0, type: "melee",  desc: "Broadsword (Very Fast, Weak vs armor)" },
    "Mace":     { dmg: 24, cd: 1.5,  range: 0.9, speedMod: 0.0,  type: "melee", armorPen: 5, desc: "Heavy Mace (High Dmg, Slow, Strong vs armor)" },
    "Short Bow":{ dmg: 10, cd: 1.0, range: 25.0, speedMod: -0.10, type: "bow",    prepTime: 1.0, desc: "Short Bow (1s wind-up, 1s wind-down)" },
    "Longbow":  { dmg: 13, cd: 1.0, range: 42, speedMod: -0.15, type: "bow",    prepTime: 2.0, desc: "Longbow (2s wind-up, 1s wind-down)" },
    "Crossbow": { dmg: 21, cd: 5.0, range: 30.0, speedMod: -0.20, type: "crossbow", armorPen: 8, reloadTime: 5.0, projSpeed: 32.0, desc: "Crossbow (Needs 5s standstill after shot to reload)" },
    "Ballista": { dmg: 52, cd: 7.5, range: 50.0, speedMod: -0.50, type: "crossbow", reloadTime: 7.5, projSpeed: 36.0, desc: "Ballista (7.5s reload, no dmg to stone)" },
    "Catapult": { dmg: 300, cd: 7.5, range: 50.0, speedMod: -0.50, type: "catapult", prepTime: 7.5, desc: "Catapult (7.5s prep, AOE, friendly fire)" },
    "Trebuchet": { dmg: 510, cd: 10.0, range: 60.0, speedMod: -0.50, type: "catapult", prepTime: 10.0, desc: "Trebuchet (10s prep, High Arc, AOE)" },
    "Mangonel": { dmg: 50, cd: 7.5, range: 50.0, speedMod: -0.50, type: "catapult", prepTime: 7.5, desc: "Mangonel (7.5s prep, throws 10 rocks)" },
    "Ram": { dmg: 109, cd: 1.0, range: 1.0, speedMod: 0.0, type: "ram", prepTime: 1.0, desc: "Battering Ram (109 Dmg, 1s wind-up, 1.0 range, Siege - Structures only)" },
    "Siege Tower": { dmg: 0, cd: 1.0, range: 0.0, speedMod: 0.0, type: "melee", desc: "Siege Tower (Wall Assault Engine)" },
    "Shield": { dmg: 0, cd: 1.0, range: 0.0, speedMod: 0.0, type: "melee", desc: "Siege Shield (Mobile Cover)" },
    "Dagger": { dmg: 15, cd: 0.8, range: 1.2, type: "melee", desc: "Assassin weapon, high burst" }
};
const ARMORS = {
    "cloth":   { name: "Cloth",   dmgMod: 0, hpMod: 50,  speedMod: -0.10, armorMod: 1, color: 0xffffff },
    "leather": { name: "Leather", dmgMod: 0, hpMod: 50,  speedMod: 0.20,  armorMod: 0, color: 0x8d6e63 },
    "chain":   { name: "Chain",   dmgMod: 0, hpMod: 25,  speedMod: -0.15, armorMod: 4, color: 0x546e7a },
    "plate":   { name: "Plate",   dmgMod: 0, hpMod: 75,  speedMod: -0.20, armorMod: 2, color: 0xb0bec5 }
};
const WORKER_STATES = new Set([
    "farmer", "farming", "farmer_walking_to_keep", "farmer_walking_to_farm",
    "woodcutter_walking_to_tree", "chopping", "woodcutter_walking_to_hut", "woodcutter_processing",
    "woodcutter_delivering", "miner", "mining", "miner_delivering", "miner_returning",
    "shop_worker", "worker_fetching", "worker_returning_to_shop", "worker_crafting",
    "worker_delivering_item", "market_worker", "loadhouse_worker",
    "constructing_fetching", "constructing_delivering", "constructing", "building", "repairing",
    "returning_payload", "going_home", "training", "siege_training", "siege_waiting",
    "loadhouse_peasant_fetching", "loadhouse_peasant_delivering", "siege_pilot", "cutting_wood"
]);
const STUCK_RETAIN_STATES = new Set([
    "attack_ground", "attacking", "constructing_fetching", "constructing_delivering", "repairing", "fetching", "returning_payload", "mining", "farming", "worker_fetching", "worker_returning_to_shop_with_materials", "worker_delivering_item", "worker_returning_to_shop", "shop_worker", "loadhouse_peasant_fetching", "loadhouse_peasant_delivering", "woodcutter_walking_to_tree", "woodcutter_walking_to_hut", "woodcutter_delivering", "miner_delivering", "miner_returning", "miner", "farmer", "farmer_walking_to_keep", "farmer_walking_to_farm", "market_worker", "loadhouse_worker", "loadhouse_fetching_horse", "going_home", "training", "siege_training", "wagon_delivering"
]);

window.__peasantAwayStates = new Set(["constructing_delivering", "repairing", "wander", "training", "siege_training", "farmer_walking_to_farm", "woodcutter_walking_to_hut", "miner_returning", "worker_returning_to_shop_with_materials", "worker_returning_to_shop", "loadhouse_peasant_delivering"]);
window.__peasantTowardsStates = new Set(["constructing_fetching", "returning_payload", "going_home", "farmer_walking_to_keep", "woodcutter_delivering", "miner_delivering", "worker_fetching", "loadhouse_peasant_fetching"]);

// Base Unit Stats
const BASE_STATS = {
    king:    { maxHp: 500, speed: 2.0, armor: 5, radius: 0.4, height: 2.0, color: 0xffd700 }, // Gold armor King
    peasant: { maxHp: 50,  speed: 2.5, armor: 0, radius: 0.4, height: 1.2, color: 0x8d6e63 }, // Simple peasant
    soldier: { maxHp: 100, speed: 2.5, armor: 0, radius: 0.5, height: 1.6, color: 0x78909c }, // Trained soldier base
    siege_shield: { maxHp: 500, speed: 1.0, armor: 7, radius: 0.5, height: 1.2, color: 0xcfd8dc },
    siege_ballista: { maxHp: 200, speed: 0.75, armor: 0, radius: 0.6, height: 1.5, color: 0x8b5a2b },
    siege_catapult: { maxHp: 200, speed: 0.75, armor: 0, radius: 1.0, height: 1.5, color: 0x8b5a2b },
    siege_mangonel: { maxHp: 200, speed: 0.75, armor: 0, radius: 1.0, height: 1.5, color: 0x4a3219 },
    siege_trebuchet: { maxHp: 250, speed: 0.5, armor: 0, radius: 1.2, height: 2.5, color: 0x8b5a2b },
    siege_ram:       { maxHp: 500, speed: 1.0, armor: 7, radius: 0.8, height: 1.4, color: 0x5d4037 },
    siege_tower:     { maxHp: 500, speed: 0.75, armor: 7, radius: 0.9, height: 6.0, color: 0x5d4037 },
    tree:           { maxHp: 400, speed: 0, armor: 5, radius: 0.5, height: 3.2, color: 0x388e3c }
};
// Building configurations
const BUILDING_TYPES = {
    keep:        { name: "Keep",         radius: 2.5, height: 6.0, color: 0x757575, maxHp: 12600, peasantCap: 10, cost: 0, goldCost: 0, armor: 9, material: "stone" },
    house:       { name: "House",        radius: 1.5, height: 2.2, color: 0x8d6e63, maxHp: 300,  peasantCap: 10, cost: 10, goldCost: 0, armor: 5 },
    barracks:    { name: "Barracks",     radius: 2.0, height: 2.4, color: 0x9e9e9e, maxHp: 500,  peasantCap: 0,  cost: 10, goldCost: 0, armor: 9, material: "stone" },
    mercenary_post:{ name: "Mercenary Post", radius: 2.0, height: 2.4, color: 0x4a148c, maxHp: 500, peasantCap: 0, cost: 20, goldCost: 0, armor: 5 },
    farm:        { name: "Farm",         radius: 2.0, height: 1.5, color: 0x2e7d32, maxHp: 250,  peasantCap: 0,  cost: 10, goldCost: 0, armor: 5 },
    woodcutter:  { name: "Woodcutter",   radius: 1.5, height: 2.0, color: 0x8d6e63, maxHp: 250,  peasantCap: 0,  cost: 5,  goldCost: 0, armor: 5 },
    mine:        { name: "Mine",         radius: 2.0, height: 2.5, color: 0x455a64, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 0, armor: 5 },
    poleturner:  { name: "Poleturner",   radius: 1.5, height: 2.2, color: 0xa1887f, maxHp: 300,  peasantCap: 0,  cost: 10, goldCost: 100, armor: 5 },
    gruntshop:   { name: "Gruntshop",    radius: 1.5, height: 2.2, color: 0x8d6e63, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 100, armor: 5 },
    blacksmith:  { name: "Blacksmith",   radius: 1.5, height: 2.6, color: 0x37474f, maxHp: 400,  peasantCap: 0,  cost: 20, goldCost: 200, armor: 5 },
    fletcher:    { name: "Fletcher",     radius: 1.5, height: 2.0, color: 0x5d4037, maxHp: 250,  peasantCap: 0,  cost: 20, goldCost: 100, armor: 5 },
    knightarms:  { name: "Knight Arms",  radius: 1.5, height: 2.5, color: 0x78909c, maxHp: 350,  peasantCap: 0,  cost: 20, goldCost: 200, armor: 5 },
    tailor:      { name: "Tailor",       radius: 1.5, height: 2.0, color: 0xd7ccc8, maxHp: 250,  peasantCap: 0,  cost: 10, goldCost: 100, armor: 5 },
    armorer:     { name: "Armorer",      radius: 1.5, height: 2.4, color: 0x4e342e, maxHp: 350,  peasantCap: 0,  cost: 20, goldCost: 200, armor: 5 },
    stables:     { name: "Stables",      radius: 2.5, height: 2.5, color: 0x6d4c41, maxHp: 400,  peasantCap: 0,  cost: 20, goldCost: 10, armor: 5 },
    market:      { name: "Market",       radius: 2.0, height: 2.5, color: 0xf57f17, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 10, armor: 5 },
    loadhouse:   { name: "Loadhouse",    radius: 2.0, height: 2.0, color: 0x5d4037, maxHp: 400,  peasantCap: 0,  cost: 20, goldCost: 0, armor: 5 },
    siegeshop:   { name: "Siege Shop",   radius: 2.5, height: 2.5, color: 0x5d4037, maxHp: 500,  peasantCap: 0,  cost: 15, ironCost: 5, goldCost: 100, armor: 5 },
    bakery:      { name: "Bakery",       radius: 1.5, height: 2.5, color: 0xffcc80, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 0, armor: 5 },
    brewery:     { name: "Brewery",      radius: 1.5, height: 2.5, color: 0x8d6e63, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 100, armor: 5 },
    carpenter:   { name: "Carpenter",    radius: 1.5, height: 2.5, color: 0x8b5a2b, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 0, armor: 5 },
    jeweler:     { name: "Jeweler",      radius: 1.5, height: 2.5, color: 0x9c27b0, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 200, armor: 5 },
    whitesmith:  { name: "Whitesmith",   radius: 1.5, height: 2.5, color: 0xcfd8dc, maxHp: 300,  peasantCap: 0,  cost: 20, goldCost: 300, armor: 5 },
    wall_column: { name: "Wall Segment", radius: 0.5, height: 1.0, color: 0x9e9e9e, maxHp: 100,  peasantCap: 0,  cost: 1,  goldCost: 0, armor: 9 },
    gatehouse:   { name: "Gatehouse",    radius: 0.5, height: 1.0, color: 0x757575, maxHp: 50,   peasantCap: 0,  cost: 2,  goldCost: 0, armor: 9 },
    tower:       { name: "Tower",        radius: 1.5, height: 1.0, color: 0x9e9e9e, maxHp: 100,  peasantCap: 0,  cost: 2,  goldCost: 0, armor: 9 }
};
function isStructureEntity(ent) {
    if (!ent || ent.state === "dead" || ent.isPlanned) return false;
    if (BUILDING_TYPES[ent.type]) return true;
    if (ent.type === "wall_column" || ent.type === "gatehouse" || ent.type === "wall_ramp" || ent.type === "tower" || ent.type === "keep") return true;
    if (ent.isRamp) return true;
    return false;
}
function setEntitySimHidden(entity, hidden) {
    if (!entity) return;
    entity.isSimHidden = Boolean(hidden);
    entity.visible = !entity.isSimHidden;
    if (entity.mesh) {
        entity.mesh.visible = !entity.isSimHidden;
    }
}
function getEffectiveBuildingCost(type, faction) {
    const base = BUILDING_TYPES[type];
    if (!base) return { cost: 0, goldCost: 0, ironCost: 0, material: "wood" };
    const fac = faction || (typeof localFaction !== "undefined" ? localFaction : "red");
    if (type === "market" && typeof entities !== "undefined") {
        const hasMarket = entities.some(e => e.faction === fac && e.type === "market" && e.state !== "dead");
        if (!hasMarket) {
            return { cost: 0, goldCost: 0, ironCost: 0, material: base.material };
        }
    }
    return {
        cost: base.cost || 0,
        goldCost: base.goldCost || 0,
        ironCost: base.ironCost || 0,
        material: base.material
    };
}
// Workshop productions config
const WORKSHOP_PRODS = {
    bakery: [
        { name: "Premium Food", type: "premium_food", cost: { food: 10 }, time: 20 }
    ],
    brewery: [
        { name: "Brew", type: "brew", cost: { food: 10 }, time: 20 }
    ],
    carpenter: [
        { name: "Furniture", type: "furniture", cost: { wood: 20 }, time: 20 }
    ],
    jeweler: [
        { name: "Gem", type: "gem", cost: { stone: 20 }, time: 20 }
    ],
    whitesmith: [
        { name: "Fine Wares", type: "fine_wares", cost: { iron: 20 }, time: 20 }
    ],
    poleturner: [
        { name: "Spear", type: "weapon", cost: { wood: 5 }, time: 5 },
        { name: "Pike", type: "weapon", cost: { wood: 10 }, time: 10 }
    ],
    gruntshop: [
        { name: "Axe", type: "weapon", cost: { iron: 5 }, time: 5 },
        { name: "Halberd", type: "weapon", cost: { wood: 10, iron: 5 }, time: 15 }
    ],
    blacksmith: [
        { name: "Sword", type: "weapon", cost: { iron: 10 }, time: 10 },
        { name: "Mace", type: "weapon", cost: { iron: 10 }, time: 10 }
    ],
    fletcher: [
        { name: "Short Bow", type: "weapon", cost: { wood: 10 }, time: 10 },
        { name: "Longbow", type: "weapon", cost: { wood: 15 }, time: 15 }
    ],
    knightarms: [
        { name: "Poleaxe", type: "weapon", cost: { wood: 5, iron: 15 }, time: 20 },
        { name: "Crossbow", type: "weapon", cost: { wood: 10, iron: 10 }, time: 20 }
    ],
    tailor: [
        { name: "cloth", type: "armor", cost: { food: 5 }, time: 5 },
        { name: "leather", type: "armor", cost: { food: 10 }, time: 10 }
    ],
    armorer: [
        { name: "chain", type: "armor", cost: { iron: 5 }, time: 5 },
        { name: "plate", type: "armor", cost: { iron: 10 }, time: 10 }
    ],
    stables: [
        { name: "horse", type: "mount", cost: { food: 20 }, time: 20 }
    ]
};
// Unit train Gold costs
const UNIT_GOLD_COSTS = {
    "Spear": 10, "Pike": 15, "Halberd": 20, "Poleaxe": 25, "Axe": 10,
    "Sword": 15, "Mace": 10, "Short Bow": 25, "Longbow": 35, "Crossbow": 10
};
// Siege Unit Training Costs
const SIEGE_UNIT_COSTS = {
    "Shield": { gold: 150, wood: 15, iron: 5, peasants: 1 },
    "Ballista": { gold: 300, wood: 30, iron: 10, peasants: 2 },
    "Catapult": { gold: 300, wood: 30, iron: 10, peasants: 2 },
    "Mangonel": { gold: 300, wood: 30, iron: 10, peasants: 2 },
    "Trebuchet": { gold: 450, wood: 45, iron: 15, peasants: 3 },
    "Ram": { gold: 300, wood: 30, iron: 10, peasants: 2 },
    "SiegeTower": { gold: 300, wood: 40, iron: 10, peasants: 3 }
};
// --- GAME ENGINE STATE ---
window.onerror = function(message, source, lineno, colno, error) {
    let errDiv = document.getElementById("game-error-overlay");
    if (!errDiv) {
        errDiv = document.createElement("div");
        errDiv.id = "game-error-overlay";
        errDiv.style = "position:absolute;top:0;left:0;color:red;z-index:999999;background:black;padding:20px;max-height:100vh;overflow:auto;";
        document.body.appendChild(errDiv);
    }
    // Cap at 5 errors to prevent unbounded growth
    if (errDiv.children.length < 5) {
        errDiv.innerHTML += "<h1>" + message + " at line " + lineno + "</h1><pre>" + (error ? error.stack : '') + "</pre>";
    } else if (errDiv.children.length === 5) {
        errDiv.innerHTML += "<h1>Too many errors. Further errors suppressed.</h1>";
        errDiv.appendChild(document.createElement("div")); // bump length to 6 to stop appending
    }
};
let scene, camera, renderer;
let ambientLight, directionalLight;
let terrainMesh;
let isGameStarted = false;
window.isPaused = false;

// --- MUSIC SETUP ---
let bgMusic = null;
let currentPlaylist = [];
let currentPlaylistIndex = 0;
let currentDifficulty = null;

function startMusic() {
    let newPlaylist = [];
    if (gameDifficulty === 'test') {
        newPlaylist = [
            'music/Crows Over the Fields (Test Mode).mp3',
            'music/Crows Over the Fields notreally nice menu.mp3',
            'music/Three Pillars of the Void.mp3'
        ];
    } else if (gameDifficulty === 'easy') {
        newPlaylist = [
            'music/Crows Over the Fields (Easy Mode).mp3',
            'music/Crows Over the Fields (Test Mode).mp3',
            'music/Crows Over the Fields notreally nice menu.mp3',
            'music/Three Pillars of the Void.mp3'
        ];
    } else if (gameDifficulty === 'medium') {
        newPlaylist = [
            'music/Crows Over the Fields (Medium1).mp3',
            'music/Crows Over the Fields (Medium2).mp3',
            'music/Crows Over the Fields (Easy Mode).mp3',
            'music/Crows Over the Fields (Test Mode).mp3',
            'music/Crows Over the Fields notreally nice menu.mp3',
            'music/Three Pillars of the Void.mp3'
        ];
    } else if (gameDifficulty === 'hard' || gameDifficulty === 'pvp') {
        newPlaylist = [
            'music/Crows Over the Fields (Hard Mode).mp3',
            'music/Crows Over the Fields (Medium2).mp3',
            'music/Crows Over the Fields (Medium1).mp3',
            'music/Crows Over the Fields (Easy Mode).mp3',
            'music/Crows Over the Fields (Test Mode).mp3',
            'music/Crows Over the Fields notreally nice menu.mp3',
            'music/Three Pillars of the Void.mp3',
            'music/6 Untitled.mp3'
        ];
    }

    if (!bgMusic) {
        bgMusic = new Audio();
        bgMusic.addEventListener('ended', () => {
            if (currentPlaylist.length > 1) {
                currentPlaylistIndex = (currentPlaylistIndex + 1) % currentPlaylist.length;
                bgMusic.src = currentPlaylist[currentPlaylistIndex];
                bgMusic.play().catch(e => {});
            }
        });
        bgMusic.addEventListener('error', () => {
            if (currentPlaylist.length > 1) {
                console.log("Track failed to load, skipping to next...");
                currentPlaylistIndex = (currentPlaylistIndex + 1) % currentPlaylist.length;
                bgMusic.src = currentPlaylist[currentPlaylistIndex];
                bgMusic.play().catch(e => {});
            }
        });
    }

    if (currentDifficulty !== gameDifficulty) {
        currentDifficulty = gameDifficulty;
        currentPlaylist = newPlaylist;
        currentPlaylistIndex = 0;
        bgMusic.loop = (currentPlaylist.length === 1);
        bgMusic.src = currentPlaylist[currentPlaylistIndex];
        bgMusic.volume = window.musicVolume !== undefined ? window.musicVolume : 0.24;
        bgMusic.play().catch(error => {
            console.log("No music folder found, or playback blocked. Playing in silence.");
        });
    } else {
        if (bgMusic.paused) {
            bgMusic.play().catch(error => {
                console.log("No music folder found, or playback blocked. Playing in silence.");
            });
        }
    }
}
let gameDifficulty = "easy";
let hardBotWaveTimer = 60.0;
let hardBotWaveCount = 5;
let pendingHardBotSpawns = 0;
let hardBotSpawnTimer = 0;
let hardBotAiTimer = 10.0;
let waveReleaseQueue = [];
let cachedWaveTargets = null;
let globalFoodTimer = 20.0;
let starvationTimer = 1.0;
let globalGameTime = 0;
const SIM_TICK_RATE = 60;
const SIM_FIXED_DT = 1 / SIM_TICK_RATE;
const MAX_SIM_TICKS_PER_FRAME = 5;
let simTick = 0;
let simAccumulator = 0;
let renderFrameCount = 0;
let unreachableClearTimer = 3.0;
function formatGameTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
}
const SILLY_FIRST_NAMES = ["Bob", "Jimmy", "Sally", "Sir", "Lord", "Count", "Duke", "Baron", "Stinky", "Wobble", "Cheesy", "Grumble", "Bacon", "Muddy", "Filthy", "Greg", "Mildred", "Agatha", "Bartholomew", "Jebediah", "Chuckle", "Bongo", "Sniffles", "Pompous", "Beef", "Noodle", "Barnaby", "Giggles", "Squeaks", "Sir Flapjack", "Aurelius", "Solon", "Valerius", "Cassius", "Orion", "Seraphina", "Alexander", "Theobald", "Balthazar", "Boil", "Mash", "Stew", "Smell", "Blanch", "Pickle", "Z69 DIVINE ARSENAL: XX NYX NIGHT THUNDER", "Tubby", "George", "Left Arm of", "Right Arm of", "Left Leg of", "Right Leg of", "(copyrighted)", "Holy", "{{DHK}}", "(GoC)", "((X2X))", "=G$F=", "Third Leg of", "Dr.", "The Great and (somewhat) Mighty", "Flaming"];
const SILLY_LAST_NAMES = ["the Turnip", "the Unwashed", "the Mud-Eater", "Pants", "Socks", "the Clumsy", "the Confused", "of the Puddle", "the Chicken-Chaser", "the Potato", "the Smelly", "the Brave...ish", "the Hungry", "the Flatulent", "of the Pigsty", "the Ankle-Biter", "the Pigeon-Tamer", "the Clueless", "the Slightly-Damp", "the Unprepared", "the Butter-Fingered", "the Cowardly", "the Onion", "the Resolute", "the Indomitable", "the Wise", "of the Eternal Flame", "Lightbringer", "the Unbroken", "Truthseeker", "the Stoic", "the Magnificent", "McJerk", "the Profound", "Victoria", "Notaspy", "Desk", "the Suspicious", "the Forbidden One", "Lord", "Dracula", "XXoDDuSS", "Bartholo", "LuIs7", "Razi", "Viper", "Firedragon", "Standard", "7WINNER7", "Hotsauce", "Hazard2People", "FUBAR_NOYC", "Peabody", "Lemming", "HolyLord"];
function generateSillyName() {
    const first = GameRNG.names.pick(SILLY_FIRST_NAMES);
    const last = GameRNG.names.pick(SILLY_LAST_NAMES);
    return first + " " + last;
}
const entities = [];
const projectiles = [];
const particleEffects = [];
window.uiNeedsUpdate = false;
function getItemEmoji(item) {
    const map = {
        "gold": "\u{1FA99}",
        "food": "\u{1F33E}",
        "premium_food": "\u{1F956}",
        "wood": "\u{1FAB5}",
        "stone": "\u{1FAA8}",
        "iron": "\u{26D3}\u{FE0F}",
        "brew": "\u{1F37A}",
        "furniture": "\u{1FA91}",
        "gem": "\u{1F48E}",
        "fine_wares": "\u{1F374}",
        "Fine Wares": "\u{1F374}",
        "cloth": "\u{1F455}",
        "leather": "\u{1F462}",
        "chain": "\u{26D3}\u{FE0F}",
        "plate": "\u{1F6E1}\u{FE0F}",
        "Spear": "\u{1F531}",
        "Pike": "\u{1F531}",
        "Halberd": "\u{1F531}",
        "Poleaxe": "\u{1FA93}",
        "Axe": "\u{1FA93}",
        "Sword": "\u{1F5E1}\u{FE0F}",
        "Mace": "\u{1F528}",
        "Short Bow": "\u{1F3F9}",
        "Longbow": "\u{1F3F9}",
        "Crossbow": "\u{1F3F9}",
        "Mangonel": "\u2728"
    };
    return map[item] || "\u{1F4E6}";
}
function updateUI() {
    window.uiNeedsUpdate = true;
}
