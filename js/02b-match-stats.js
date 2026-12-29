// ==========================================
// MATCH STATISTICS TRACKER (DETERMINISTIC)
// ==========================================
(function() {
    const FORTIFICATION_TYPES = new Set([
        "wall_column", "gatehouse", "wall_ramp", "tower", "tower_tile"
    ]);
    const MERCENARY_WEAPONS = new Set([
        "Grunt", "Thug", "Brute", "Slinger", "Spy", "Assassin", "Doppelsoldner", "RoyalKnight"
    ]);
    const NON_COMBAT_MAP_TYPES = new Set([
        "tree", "iron", "stone", "gold", "projectile"
    ]);
    const RAW_RESOURCE_KEYS = ["food", "wood", "stone", "iron", "gold"];
    const LUXURY_KEYS = ["premium_food", "brew", "furniture", "gem", "fine_wares"];
    const WEAPON_KEYS = [
        "Spear", "Pike", "Halberd", "Poleaxe", "Axe",
        "Sword", "Mace", "Short Bow", "Longbow", "Crossbow"
    ];
    const ARMOR_KEYS = ["cloth", "leather", "chain", "plate"];

    const RAW_LABELS = {
        food: "Food",
        wood: "Wood",
        stone: "Stone",
        iron: "Iron",
        gold: "Gold"
    };
    const LUXURY_LABELS = {
        premium_food: "Premium Food",
        brew: "Brew",
        furniture: "Furniture",
        gem: "Gem",
        fine_wares: "Fine Wares"
    };
    const ARMOR_LABELS = {
        cloth: "Cloth",
        leather: "Leather",
        chain: "Chain",
        plate: "Plate"
    };

    function createFactionStats() {
        return {
            // Gold flows
            goldMined: 0,
            goldLuxury: 0,
            goldMarketEarned: 0,
            goldMarketSpent: 0,
            goldSpentTraining: 0,
            goldSpentConstruction: 0,
            goldLostHomeless: 0,
            // Production
            rawProduced: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 },
            luxuryProduced: { premium_food: 0, brew: 0, furniture: 0, gem: 0, fine_wares: 0 },
            luxuryConsumed: { premium_food: 0, brew: 0, furniture: 0, gem: 0, fine_wares: 0 },
            weaponsProduced: {},
            armorsProduced: {},
            totalWeaponsProduced: 0,
            totalArmorsProduced: 0,
            // Market & trade
            marketBought: {},
            marketSold: {},
            totalItemsBought: 0,
            totalItemsSold: 0,
            // Combat & damage
            killsTotal: 0,
            killsSoldiers: 0,
            killsPeasants: 0,
            killsSiege: 0,
            killsKings: 0,
            unitsLostCombat: 0,
            unitsLostStarvation: 0,
            unitsLostHomeless: 0,
            dmgUnits: 0,
            dmgKings: 0,
            dmgStructuresAll: 0,
            dmgNonWallStructures: 0,
            dmgWalls: 0,
            dmgTakenUnits: 0,
            dmgTakenStructures: 0,
            friendlyFireDmg: 0,
            structuresDestroyedAll: 0,
            structuresDestroyedNonWall: 0,
            structuresDestroyedWalls: 0,
            structuresLostNonWall: 0,
            structuresLostWalls: 0,
            // Kingdom & population
            peakPopulation: 0,
            finalPopulation: 0,
            peakHousingCap: 0,
            peakArmySize: 0,
            peasantsSpawned: 0,
            soldiersTrained: 0,
            mercenariesHired: 0,
            siegeBuilt: 0,
            unitsDisbanded: 0,
            buildingsCompleted: 0,
            fortificationsCompleted: 0,
            eliminatedAt: null
        };
    }

    const _allFactions = (typeof ALL_FACTIONS !== "undefined" && Array.isArray(ALL_FACTIONS))
        ? ALL_FACTIONS
        : ["red", "orange", "blue", "purple"];

    const state = {
        byFaction: {},
        matchDuration: 0,
        winner: null
    };

    function reset() {
        state.byFaction = {};
        for (let i = 0; i < _allFactions.length; i++) {
            state.byFaction[_allFactions[i]] = createFactionStats();
        }
        state.matchDuration = 0;
        state.winner = null;
    }

    reset();

    function _getFac(faction) {
        const key = (typeof normalizeFaction === "function") ? normalizeFaction(faction) : faction;
        if (!state.byFaction[key]) state.byFaction[key] = createFactionStats();
        return state.byFaction[key];
    }

    function _isValid(faction) {
        if (!faction) return false;
        return (typeof isValidFaction === "function") ? isValidFaction(faction) : Boolean(state.byFaction[faction]);
    }

    function isFortification(ent) {
        if (!ent) return false;
        if (FORTIFICATION_TYPES.has(ent.type)) return true;
        if (ent.isRamp) return true;
        return false;
    }

    function isNonWallStructure(ent) {
        if (!ent || isFortification(ent)) return false;
        if (NON_COMBAT_MAP_TYPES.has(ent.type)) return false;
        return Boolean(typeof BUILDING_TYPES !== "undefined" && BUILDING_TYPES[ent.type]);
    }

    function isUnit(ent) {
        if (!ent) return false;
        const t = ent.type;
        if (t === "king" || t === "peasant" || t === "soldier" || t === "logistics_wagon") return true;
        if (typeof t === "string" && t.indexOf("siege_") === 0) return true;
        return false;
    }

    function _ensureTradeEntry(map, item) {
        if (!map[item]) map[item] = { qty: 0, gold: 0 };
        return map[item];
    }

    function recordResourceProduced(faction, resKey, amount) {
        if (!_isValid(faction) || !amount || amount <= 0) return;
        const st = _getFac(faction);
        if (st.rawProduced[resKey] !== undefined) {
            st.rawProduced[resKey] += amount;
        }
        if (resKey === "gold") {
            st.goldMined += amount;
        }
    }

    function recordLuxuryProduced(faction, luxKey, amount) {
        if (!_isValid(faction) || !amount || amount <= 0) return;
        const st = _getFac(faction);
        if (st.luxuryProduced[luxKey] !== undefined) {
            st.luxuryProduced[luxKey] += amount;
        }
    }

    function recordLuxuryConsumed(faction, luxKey, amount, goldEarned) {
        if (!_isValid(faction) || !amount || amount <= 0) return;
        const st = _getFac(faction);
        if (st.luxuryConsumed[luxKey] !== undefined) {
            st.luxuryConsumed[luxKey] += amount;
        }
        if (goldEarned && goldEarned > 0) {
            st.goldLuxury += goldEarned;
        }
    }

    function recordGearProduced(faction, itemKey, amount) {
        if (!_isValid(faction) || !itemKey || !amount || amount <= 0) return;
        const st = _getFac(faction);
        if (typeof ARMORS !== "undefined" && ARMORS[itemKey]) {
            st.armorsProduced[itemKey] = (st.armorsProduced[itemKey] || 0) + amount;
            st.totalArmorsProduced += amount;
        } else {
            st.weaponsProduced[itemKey] = (st.weaponsProduced[itemKey] || 0) + amount;
            st.totalWeaponsProduced += amount;
        }
    }

    function recordMarketTrade(faction, action, item, qty, goldAmount) {
        if (!_isValid(faction) || !item || !qty || qty <= 0) return;
        const st = _getFac(faction);
        const g = goldAmount || 0;
        if (action === "buy") {
            const entry = _ensureTradeEntry(st.marketBought, item);
            entry.qty += qty;
            entry.gold += g;
            st.totalItemsBought += qty;
            st.goldMarketSpent += g;
        } else if (action === "sell") {
            const entry = _ensureTradeEntry(st.marketSold, item);
            entry.qty += qty;
            entry.gold += g;
            st.totalItemsSold += qty;
            st.goldMarketEarned += g;
        }
    }

    function recordGoldSpent(faction, category, amount) {
        if (!_isValid(faction) || !amount || amount <= 0) return;
        const st = _getFac(faction);
        if (category === "training") st.goldSpentTraining += amount;
        else if (category === "construction") st.goldSpentConstruction += amount;
        else if (category === "homeless") st.goldLostHomeless += amount;
    }

    function recordGoldRefunded(faction, category, amount) {
        if (!_isValid(faction) || !amount || amount <= 0) return;
        const st = _getFac(faction);
        if (category === "training") st.goldSpentTraining = Math.max(0, st.goldSpentTraining - amount);
        else if (category === "construction") st.goldSpentConstruction = Math.max(0, st.goldSpentConstruction - amount);
    }

    function recordDamage(attacker, victim, actualDamage) {
        if (!victim || !actualDamage || actualDamage <= 0) return;
        if (victim.isPlanned || NON_COMBAT_MAP_TYPES.has(victim.type)) return;

        const vicIsUnit = isUnit(victim);
        const vicIsFort = !vicIsUnit && isFortification(victim);
        const vicIsNonWall = !vicIsUnit && !vicIsFort && isNonWallStructure(victim);
        if (!vicIsUnit && !vicIsFort && !vicIsNonWall) return;

        const vicHasFac = _isValid(victim.faction);
        if (vicHasFac) {
            const vs = _getFac(victim.faction);
            if (vicIsUnit) vs.dmgTakenUnits += actualDamage;
            else vs.dmgTakenStructures += actualDamage;
        }

        if (attacker && _isValid(attacker.faction) && vicHasFac) {
            const as = _getFac(attacker.faction);
            const enemy = (typeof areEnemies === "function")
                ? areEnemies(attacker.faction, victim.faction)
                : (attacker.faction !== victim.faction);
            if (!enemy) {
                as.friendlyFireDmg += actualDamage;
                return;
            }
            if (vicIsUnit) {
                as.dmgUnits += actualDamage;
                if (victim.type === "king") as.dmgKings += actualDamage;
            } else if (vicIsFort) {
                as.dmgStructuresAll += actualDamage;
                as.dmgWalls += actualDamage;
            } else if (vicIsNonWall) {
                as.dmgStructuresAll += actualDamage;
                as.dmgNonWallStructures += actualDamage;
            }
        }
    }

    function recordDeath(victim, killer) {
        if (!victim || victim.isPlanned || NON_COMBAT_MAP_TYPES.has(victim.type)) return;
        if (victim.type === "tower_tile") return;
        if (victim.type === "peasant" && victim.state === "siege_pilot") return;

        const vicIsUnit = isUnit(victim);
        const vicIsFort = !vicIsUnit && isFortification(victim);
        const vicIsNonWall = !vicIsUnit && !vicIsFort && isNonWallStructure(victim);
        if (!vicIsUnit && !vicIsFort && !vicIsNonWall) return;

        const vicHasFac = _isValid(victim.faction);
        const kilHasFac = Boolean(killer && _isValid(killer.faction));

        if (kilHasFac && vicHasFac) {
            const enemy = (typeof areEnemies === "function")
                ? areEnemies(killer.faction, victim.faction)
                : (killer.faction !== victim.faction);
            const ks = _getFac(killer.faction);
            const vs = _getFac(victim.faction);
            if (enemy) {
                if (vicIsUnit) {
                    ks.killsTotal++;
                    vs.unitsLostCombat++;
                    if (victim.type === "king") ks.killsKings++;
                    else if (typeof victim.type === "string" && victim.type.indexOf("siege_") === 0) ks.killsSiege++;
                    else if (victim.type === "soldier") ks.killsSoldiers++;
                    else if (victim.type === "peasant") ks.killsPeasants++;
                } else if (vicIsFort) {
                    ks.structuresDestroyedAll++;
                    ks.structuresDestroyedWalls++;
                    vs.structuresLostWalls++;
                } else if (vicIsNonWall) {
                    ks.structuresDestroyedAll++;
                    ks.structuresDestroyedNonWall++;
                    vs.structuresLostNonWall++;
                }
            } else if (vicIsUnit) {
                // Friendly-fire unit death (e.g. catapult AoE)
                vs.unitsLostCombat++;
            }
        }
    }

    function recordAttritionalDeath(faction, reason) {
        if (!_isValid(faction)) return;
        const st = _getFac(faction);
        if (reason === "starvation") st.unitsLostStarvation++;
        else if (reason === "homeless") st.unitsLostHomeless++;
    }

    function recordPeasantSpawned(faction) {
        if (!_isValid(faction)) return;
        _getFac(faction).peasantsSpawned++;
    }

    function recordUnitTrained(faction, kind) {
        if (!_isValid(faction)) return;
        const st = _getFac(faction);
        if (kind === "soldier") st.soldiersTrained++;
        else if (kind === "mercenary") st.mercenariesHired++;
        else if (kind === "siege") st.siegeBuilt++;
    }

    function isMercenaryWeapon(weapon) {
        return MERCENARY_WEAPONS.has(weapon);
    }

    function recordUnitDisbanded(faction) {
        if (!_isValid(faction)) return;
        _getFac(faction).unitsDisbanded++;
    }

    function recordBuildingCompleted(b) {
        if (!b || !_isValid(b.faction) || b.type === "tower_tile") return;
        const st = _getFac(b.faction);
        if (isFortification(b)) st.fortificationsCompleted++;
        else if (isNonWallStructure(b)) st.buildingsCompleted++;
    }

    function recordEliminated(faction, timeSec) {
        if (!_isValid(faction)) return;
        const st = _getFac(faction);
        if (st.eliminatedAt === null) st.eliminatedAt = Math.max(0, timeSec || 0);
    }

    function sampleSnapshots() {
        if (typeof entities === "undefined") return;
        const active = (typeof getActiveFactions === "function") ? getActiveFactions() : ["red", "blue"];
        const pop = {};
        const cap = {};
        const army = {};
        const isEcon = {};
        for (let i = 0; i < active.length; i++) {
            const f = active[i];
            pop[f] = 0;
            cap[f] = 0;
            army[f] = 0;
            isEcon[f] = (typeof isEconomyFaction === "function") ? isEconomyFaction(f) : true;
        }

        const keepCap = (typeof BUILDING_TYPES !== "undefined" && BUILDING_TYPES.keep) ? BUILDING_TYPES.keep.peasantCap : 10;
        const houseCap = (typeof BUILDING_TYPES !== "undefined" && BUILDING_TYPES.house) ? BUILDING_TYPES.house.peasantCap : 10;

        for (let i = 0; i < entities.length; i++) {
            const e = entities[i];
            if (!e || e.isDead || e.state === "dead") continue;
            const f = e.faction;
            if (pop[f] === undefined) continue;
            const t = e.type;
            if (t === "keep" && !e.isPlanned) {
                cap[f] += keepCap;
            } else if (t === "house" && !e.isPlanned) {
                cap[f] += houseCap;
            }
            if (isEcon[f]) {
                if (e.homeBuilding) pop[f]++;
                if (e.homeBuildings) pop[f] += e.homeBuildings.length;
            } else {
                if (t === "peasant" && e.state !== "siege_pilot") pop[f]++;
                else if (t === "soldier") pop[f]++;
                else if (typeof t === "string" && t.indexOf("siege_") === 0) pop[f]++;
            }
            if (t === "soldier" || (typeof t === "string" && t.indexOf("siege_") === 0)) {
                army[f]++;
            }
        }

        for (let i = 0; i < active.length; i++) {
            const f = active[i];
            const st = _getFac(f);
            st.finalPopulation = pop[f];
            if (pop[f] > st.peakPopulation) st.peakPopulation = pop[f];
            if (cap[f] > st.peakHousingCap) st.peakHousingCap = cap[f];
            if (army[f] > st.peakArmySize) st.peakArmySize = army[f];
        }
    }

    function finalize(winner, durationSec) {
        sampleSnapshots();
        state.winner = winner;
        state.matchDuration = Math.max(0, durationSec || 0);
    }

    function getDerived(faction) {
        const st = _getFac(faction);
        const fRes = (typeof getFactionResources === "function") ? getFactionResources(faction) : null;
        const totalGoldEarned = st.goldMined + st.goldLuxury + st.goldMarketEarned;
        const totalGoldSpent = st.goldMarketSpent + st.goldSpentTraining + st.goldSpentConstruction + st.goldLostHomeless;
        const netMarketGold = st.goldMarketEarned - st.goldMarketSpent;
        let totalRawProduced = 0;
        for (let i = 0; i < RAW_RESOURCE_KEYS.length; i++) {
            totalRawProduced += st.rawProduced[RAW_RESOURCE_KEYS[i]] || 0;
        }
        let totalLuxuriesProduced = 0;
        for (let i = 0; i < LUXURY_KEYS.length; i++) {
            totalLuxuriesProduced += st.luxuryProduced[LUXURY_KEYS[i]] || 0;
        }
        const totalCrafted = totalLuxuriesProduced + st.totalWeaponsProduced + st.totalArmorsProduced;
        const totalEnemyDmg = st.dmgUnits + st.dmgStructuresAll;
        const totalUnitsLost = st.unitsLostCombat + st.unitsLostStarvation + st.unitsLostHomeless;
        const kdRatio = totalUnitsLost > 0 ? (st.killsTotal / totalUnitsLost) : st.killsTotal;
        const endingGold = fRes ? (fRes.gold || 0) : 0;
        return {
            totalGoldEarned: totalGoldEarned,
            totalGoldSpent: totalGoldSpent,
            netMarketGold: netMarketGold,
            totalRawProduced: totalRawProduced,
            totalLuxuriesProduced: totalLuxuriesProduced,
            totalCrafted: totalCrafted,
            totalEnemyDmg: totalEnemyDmg,
            totalUnitsLost: totalUnitsLost,
            kdRatio: kdRatio,
            endingGold: endingGold
        };
    }

    function getPlayerRoleLabel(faction) {
        const key = (typeof normalizeFaction === "function") ? normalizeFaction(faction) : faction;
        const loc = (typeof localFaction !== "undefined") ? localFaction : "red";
        const slot = (typeof window !== "undefined" && window.matchConfig && window.matchConfig.slots)
            ? window.matchConfig.slots[key]
            : null;
        if (typeof window !== "undefined" && window.__pvpRoleLabels && window.__pvpRoleLabels[key]) {
            const role = window.__pvpRoleLabels[key];
            return key === loc ? (role + " (You)") : role;
        }
        if (slot) {
            if (slot.controller === "human") {
                return key === loc ? "You" : "Player";
            }
            if (slot.controller === "bot") {
                const diff = slot.botDifficulty || "easy";
                return diff.charAt(0).toUpperCase() + diff.slice(1) + " Bot";
            }
            return "Empty";
        }
        if (key === loc) return "You";
        if (typeof gameDifficulty !== "undefined" && gameDifficulty === "pvp") return "Opponent";
        const d = (typeof gameDifficulty !== "undefined" && gameDifficulty) ? gameDifficulty : "easy";
        return d.charAt(0).toUpperCase() + d.slice(1) + " Bot";
    }

    function formatItemLabel(item) {
        if (RAW_LABELS[item]) return RAW_LABELS[item];
        if (LUXURY_LABELS[item]) return LUXURY_LABELS[item];
        if (ARMOR_LABELS[item]) return ARMOR_LABELS[item];
        return String(item);
    }

    function _fmtNum(n) {
        return Math.round(n || 0).toLocaleString();
    }

    function _fmtTime(sec) {
        if (typeof formatGameTime === "function") return formatGameTime(sec || 0);
        const s = Math.max(0, Math.floor(sec || 0));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return String(m).padStart(2, "0") + ":" + String(r).padStart(2, "0");
    }

    function formatPlainTextSummary() {
        const active = (typeof getActiveFactions === "function") ? getActiveFactions() : ["red", "blue"];
        const lines = [];
        const is2v2 = Boolean(typeof window !== "undefined" && window.matchConfig && window.matchConfig.mode === "2v2");
        lines.push("Kingdom Strategy Pro — Match Stats");
        lines.push("Mode: " + (is2v2 ? "2v2" : "1v1") + " | Duration: " + _fmtTime(state.matchDuration));
        lines.push("");

        const rows = [
            ["Role", f => getPlayerRoleLabel(f)],
            ["Total Gold Earned", f => (typeof isEconomyFaction === "function" && !isEconomyFaction(f)) ? "-" : _fmtNum(getDerived(f).totalGoldEarned)],
            ["Total Gold Spent", f => (typeof isEconomyFaction === "function" && !isEconomyFaction(f)) ? "-" : _fmtNum(getDerived(f).totalGoldSpent)],
            ["Net Market Gold", f => (typeof isEconomyFaction === "function" && !isEconomyFaction(f)) ? "-" : _fmtNum(getDerived(f).netMarketGold)],
            ["Raw Produced", f => (typeof isEconomyFaction === "function" && !isEconomyFaction(f)) ? "-" : _fmtNum(getDerived(f).totalRawProduced)],
            ["Goods Crafted", f => (typeof isEconomyFaction === "function" && !isEconomyFaction(f)) ? "-" : _fmtNum(getDerived(f).totalCrafted)],
            ["Enemy Kills", f => _fmtNum(_getFac(f).killsTotal)],
            ["Units Lost", f => _fmtNum(getDerived(f).totalUnitsLost)],
            ["Total Enemy Dmg", f => _fmtNum(getDerived(f).totalEnemyDmg)],
            ["Dmg to Units", f => _fmtNum(_getFac(f).dmgUnits)],
            ["Dmg to Structures (All)", f => _fmtNum(_getFac(f).dmgStructuresAll)],
            ["Dmg to Non-Wall Structs", f => _fmtNum(_getFac(f).dmgNonWallStructures)],
            ["Dmg to Walls/Forts", f => _fmtNum(_getFac(f).dmgWalls)],
            ["Structs Destroyed (All)", f => _fmtNum(_getFac(f).structuresDestroyedAll)],
            ["Non-Wall Destroyed", f => _fmtNum(_getFac(f).structuresDestroyedNonWall)],
            ["Peak Population", f => _fmtNum(_getFac(f).peakPopulation)],
            ["Peak Army Size", f => _fmtNum(_getFac(f).peakArmySize)],
            ["Military Trained", f => _fmtNum(_getFac(f).soldiersTrained + _getFac(f).mercenariesHired + _getFac(f).siegeBuilt)]
        ];

        const header = ["Stat"].concat(active.map(f => (typeof getFactionName === "function" ? getFactionName(f) : f)));
        lines.push(header.join("\t"));
        for (let i = 0; i < rows.length; i++) {
            const label = rows[i][0];
            const fn = rows[i][1];
            lines.push([label].concat(active.map(fn)).join("\t"));
        }
        return lines.join("\n");
    }

    window.MatchStats = {
        RAW_RESOURCE_KEYS: RAW_RESOURCE_KEYS,
        LUXURY_KEYS: LUXURY_KEYS,
        WEAPON_KEYS: WEAPON_KEYS,
        ARMOR_KEYS: ARMOR_KEYS,
        RAW_LABELS: RAW_LABELS,
        LUXURY_LABELS: LUXURY_LABELS,
        ARMOR_LABELS: ARMOR_LABELS,
        reset: reset,
        get: _getFac,
        getState: function() { return state; },
        isFortification: isFortification,
        isNonWallStructure: isNonWallStructure,
        isUnit: isUnit,
        isMercenaryWeapon: isMercenaryWeapon,
        recordResourceProduced: recordResourceProduced,
        recordLuxuryProduced: recordLuxuryProduced,
        recordLuxuryConsumed: recordLuxuryConsumed,
        recordGearProduced: recordGearProduced,
        recordMarketTrade: recordMarketTrade,
        recordGoldSpent: recordGoldSpent,
        recordGoldRefunded: recordGoldRefunded,
        recordDamage: recordDamage,
        recordDeath: recordDeath,
        recordAttritionalDeath: recordAttritionalDeath,
        recordPeasantSpawned: recordPeasantSpawned,
        recordUnitTrained: recordUnitTrained,
        recordUnitDisbanded: recordUnitDisbanded,
        recordBuildingCompleted: recordBuildingCompleted,
        recordEliminated: recordEliminated,
        sampleSnapshots: sampleSnapshots,
        finalize: finalize,
        getDerived: getDerived,
        getPlayerRoleLabel: getPlayerRoleLabel,
        formatItemLabel: formatItemLabel,
        formatPlainTextSummary: formatPlainTextSummary
    };
})();
