// --- UI UPDATE & SYNC ---
function getLedger(faction) {
    const fac = faction || localFaction;
    const fRes = getFactionResources(fac);
    let ledger = {
        wood: { actual: fRes.wood, spendable: fRes.wood, limbo: 0 },
        stone: { actual: fRes.stone, spendable: fRes.stone, limbo: 0 },
        food: { actual: fRes.food, spendable: fRes.food, limbo: 0 },
        premium_food: { actual: fRes.premium_food, spendable: fRes.premium_food, limbo: 0 },
        brew: { actual: fRes.brew || 0, spendable: fRes.brew || 0, limbo: 0 },
        furniture: { actual: fRes.furniture || 0, spendable: fRes.furniture || 0, limbo: 0 },
        gem: { actual: fRes.gem || 0, spendable: fRes.gem || 0, limbo: 0 },
        fine_wares: { actual: fRes.fine_wares || 0, spendable: fRes.fine_wares || 0, limbo: 0 },
        gold: { actual: fRes.gold, spendable: fRes.gold, limbo: 0 },
        iron: { actual: fRes.iron, spendable: fRes.iron, limbo: 0 }
    };
    let totalNeeded = { wood: 0, stone: 0, food: 0, premium_food: 0, brew: 0, gold: 0, iron: 0, furniture: 0, gem: 0, fine_wares: 0 };
    let alreadyCarried = { wood: 0, stone: 0, food: 0, premium_food: 0, brew: 0, gold: 0, iron: 0, furniture: 0, gem: 0, fine_wares: 0 };
    for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e.faction === fac && e.state !== "dead") {
            if (e.isPlanned) {
                let rType = e.material || ((e.type === "wall_column" || e.type === "gatehouse" || e.type === "wall_ramp") ? "stone" : "wood");
                if (ledger[rType]) {
                    ledger[rType].limbo += (e.resourcesDelivered || 0);
                    totalNeeded[rType] += (e.resourcesNeededTotal || 0) - (e.resourcesDelivered || 0);
                }
                if (e.goldCost && ledger.gold) {
                    ledger.gold.limbo += (e.goldDelivered || 0);
                    totalNeeded.gold += e.goldCost - (e.goldDelivered || 0);
                }
            } else if (e.type === "peasant") {
                if (e.payloadAmount > 0 && e.payloadResource) {
                    const pKey = e.payloadResource.toLowerCase().replace(/\s+/g, "_");
                    if (ledger[pKey]) {
                        ledger[pKey].limbo += e.payloadAmount;
                        if (e.state === "constructing_delivering" && e.workerBuilding && e.workerBuilding.isPlanned) {
                            alreadyCarried[pKey] += e.payloadAmount;
                        }
                    }
                }
            }
        }
    }
    for (let r in ledger) {
        ledger[r].spendable = Math.max(0, ledger[r].actual - Math.max(0, totalNeeded[r] - alreadyCarried[r]));
    }
    return ledger;
}
const _HUD_NON_RAW_KEYS = ["Spear", "Pike", "Halberd", "Poleaxe", "Axe", "Sword", "Mace", "Short Bow", "Longbow", "Crossbow", "cloth", "leather", "chain", "plate", "horse"];
const _uiDomCache = {};
let _uiTooltipHoverBound = false;
function _getUiEl(id) {
    let el = _uiDomCache[id];
    if (!el || !el.isConnected) {
        el = document.getElementById(id);
        _uiDomCache[id] = el;
    }
    return el;
}
function _ensureUiTooltipListeners() {
    if (_uiTooltipHoverBound) return;
    _uiTooltipHoverBound = true;
    const tooltipIds = ["keep-inv-tooltip", "pop-tooltip", "horses-tooltip", "army-tooltip", "siege-tooltip", "global-inv-tooltip"];
    for (let i = 0; i < tooltipIds.length; i++) {
        const tip = _getUiEl(tooltipIds[i]);
        if (tip && tip.parentElement && !tip.parentElement._uiHoverBound) {
            tip.parentElement._uiHoverBound = true;
            tip.parentElement.addEventListener("mouseenter", () => {
                window._lastForceUiMs = 0;
                forceUpdateUI();
                window.uiNeedsUpdate = false;
                window._lastForceUiMs = performance.now();
            });
        }
    }
}
function _isTooltipVisible(tooltipId) {
    const tip = _getUiEl(tooltipId);
    if (!tip || !tip.parentElement) return false;
    try { return tip.parentElement.matches(":hover"); } catch (_) { return true; }
}
function forceUpdateUI() {
    window._lastForceUiMs = performance.now();
    _ensureUiTooltipListeners();
    const viewFac = localFaction;
    syncLocalFactionAliases();
    const mktCost = getEffectiveBuildingCost("market", viewFac);
    const mktBtn = _getUiEl("btn-build-market");
    if (mktBtn) {
        mktBtn.title = (mktCost.cost === 0 && mktCost.goldCost === 0)
            ? "Cost: Free (First Market)! Trade resources for Gold."
            : "Cost: 20 Wood, 10 Gold. Trade resources for Gold.";
    }
    const localKeep = window.__gameStateCache ? (viewFac === "red" ? window.__gameStateCache.redKeep : window.__gameStateCache.blueKeep) : entities.find(e => e.type === "keep" && e.faction === viewFac && !e.isPlanned && e.state !== "dead");
    const localHouses = window.__gameStateCache ? (viewFac === "red" ? window.__gameStateCache.redHouses : window.__gameStateCache.blueHouses) : entities.filter(e => e.type === "house" && e.faction === viewFac && e.state !== "dead");
    const cap = (localKeep ? BUILDING_TYPES.keep.peasantCap : 0) + (localHouses.length * BUILDING_TYPES.house.peasantCap);

    // Single-pass scan for ledger, population, market inventory, peasants, military, siege, horses, and barracks gear
    const fRes = getFactionResources(viewFac);
    const ledger = {
        wood: { actual: fRes.wood, spendable: fRes.wood, limbo: 0 },
        stone: { actual: fRes.stone, spendable: fRes.stone, limbo: 0 },
        food: { actual: fRes.food, spendable: fRes.food, limbo: 0 },
        premium_food: { actual: fRes.premium_food, spendable: fRes.premium_food, limbo: 0 },
        brew: { actual: fRes.brew || 0, spendable: fRes.brew || 0, limbo: 0 },
        furniture: { actual: fRes.furniture || 0, spendable: fRes.furniture || 0, limbo: 0 },
        gem: { actual: fRes.gem || 0, spendable: fRes.gem || 0, limbo: 0 },
        fine_wares: { actual: fRes.fine_wares || 0, spendable: fRes.fine_wares || 0, limbo: 0 },
        gold: { actual: fRes.gold, spendable: fRes.gold, limbo: 0 },
        iron: { actual: fRes.iron, spendable: fRes.iron, limbo: 0 }
    };
    const totalNeeded = { wood: 0, stone: 0, food: 0, premium_food: 0, brew: 0, gold: 0, iron: 0, furniture: 0, gem: 0, fine_wares: 0 };
    const alreadyCarried = { wood: 0, stone: 0, food: 0, premium_food: 0, brew: 0, gold: 0, iron: 0, furniture: 0, gem: 0, fine_wares: 0 };
    let currentPop = 0;
    let totalPeasants = 0;
    let idlePeasants = 0;
    let constructingPeasants = 0;
    let siegePilots = 0;
    let militarySoldiersCount = 0;
    let armyHorses = 0;
    let ecoHorses = 0;
    let siegeCount = 0;
    const armyTypes = {};
    const siegeTypes = {};
    const mktNonRawTotals = { "Spear": 0, "Pike": 0, "Halberd": 0, "Poleaxe": 0, "Axe": 0, "Sword": 0, "Mace": 0, "Short Bow": 0, "Longbow": 0, "Crossbow": 0, "cloth": 0, "leather": 0, "chain": 0, "plate": 0, "horse": 0 };
    const globalInv = { "Spear": 0, "Pike": 0, "Halberd": 0, "Poleaxe": 0, "Axe": 0, "Sword": 0, "Mace": 0, "Short Bow": 0, "Longbow": 0, "Crossbow": 0, "cloth": 0, "leather": 0, "chain": 0, "plate": 0 };
    let hasBarracks = false;

    for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (e.faction !== viewFac) continue;
        const t = e.type;
        if (t === "barracks" && e.inventory) {
            hasBarracks = true;
            for (let key in e.inventory) {
                globalInv[key] = (globalInv[key] || 0) + e.inventory[key];
            }
        }
        if (t === "loadhouse" && e.hasHorse && !e.isDead) {
            ecoHorses++;
        }
        if (t === "peasant" && e.state === "siege_pilot") {
            siegePilots++;
        }
        if (e.state === "dead") continue;

        if (e.isPlanned) {
            const rType = e.material || ((t === "wall_column" || t === "gatehouse" || t === "wall_ramp") ? "stone" : "wood");
            if (ledger[rType]) {
                ledger[rType].limbo += (e.resourcesDelivered || 0);
                totalNeeded[rType] += (e.resourcesNeededTotal || 0) - (e.resourcesDelivered || 0);
            }
            if (e.goldCost && ledger.gold) {
                ledger.gold.limbo += (e.goldDelivered || 0);
                totalNeeded.gold += e.goldCost - (e.goldDelivered || 0);
            }
        } else if (t === "peasant") {
            if (e.payloadAmount > 0 && e.payloadResource) {
                const pKey = e.payloadResource.toLowerCase().replace(/\s+/g, "_");
                if (ledger[pKey]) {
                    ledger[pKey].limbo += e.payloadAmount;
                    if (e.state === "constructing_delivering" && e.workerBuilding && e.workerBuilding.isPlanned) {
                        alreadyCarried[pKey] += e.payloadAmount;
                    }
                }
            }
        }

        if (e.homeBuilding) currentPop++;
        if (e.homeBuildings) currentPop += e.homeBuildings.length;

        if (t === "peasant") {
            if (e.state !== "siege_pilot") {
                totalPeasants++;
                if (e.state === "wander" || e.state === "going_home" || e.state === "idle") {
                    idlePeasants++;
                } else if (e.state === "building" || e.state === "delivering_wood" || e.state === "delivering_stone") {
                    constructingPeasants++;
                }
            }
        } else if (t === "soldier") {
            militarySoldiersCount++;
            const wt = e.weapon || "Unarmed";
            armyTypes[wt] = (armyTypes[wt] || 0) + 1;
            if (e.hasHorse) armyHorses++;
        } else if (typeof t === "string" && t.startsWith("siege_")) {
            siegeCount++;
            const typeName = t.replace("siege_", "").replace("_", " ").replace(/\b\w/g, l => l.toUpperCase());
            siegeTypes[typeName] = (siegeTypes[typeName] || 0) + 1;
        } else if (t === "barracks" && !e.isPlanned && e.inventory) {
            for (let k = 0; k < 14; k++) {
                const rk = _HUD_NON_RAW_KEYS[k];
                mktNonRawTotals[rk] += (e.inventory[rk] || 0);
            }
        } else if (t === "stables" && !e.isPlanned && e.inventory) {
            mktNonRawTotals.horse += (e.inventory.horse || 0);
        }
    }
    for (let r in ledger) {
        ledger[r].spendable = Math.max(0, ledger[r].actual - Math.max(0, totalNeeded[r] - alreadyCarried[r]));
    }
    if (!hasBarracks) {
        const pool = getFactionStartingPool(viewFac);
        for (let key in pool) {
            globalInv[key] = pool[key];
        }
    }

    // Update Market Panel Quantities only when visible
    const marketPanel = _getUiEl("market-panel");
    const marketList = _getUiEl("market-list");
    if (marketList && (!marketPanel || marketPanel.style.display !== "none")) {
        for (let res in ledger) {
            const el = _getUiEl("mkt-inv-" + res.replace(/\s+/g, "_"));
            if (el) {
                el.innerText = "(" + ledger[res].spendable + ")";
            }
        }
        for (let k = 0; k < _HUD_NON_RAW_KEYS.length; k++) {
            const res = _HUD_NON_RAW_KEYS[k];
            const el = _getUiEl("mkt-inv-" + res.replace(/\s+/g, "_"));
            if (el) {
                el.innerText = "(" + mktNonRawTotals[res] + ")";
            }
        }
    }

    const elGold = _getUiEl("res-gold");
    if (elGold) {
        elGold.innerText = ledger.gold.spendable;
        elGold.parentElement.title = `Gold (Used for training units)\nSpendable: ${ledger.gold.spendable} | Actual: ${ledger.gold.actual} | Limbo: ${ledger.gold.limbo}`;
    }
    const elFood = _getUiEl("res-food");
    const elPremiumFood = _getUiEl("res-premium_food");
    if (elFood && elPremiumFood) {
        elFood.innerText = ledger.food.spendable;
        elPremiumFood.innerText = ledger.premium_food.spendable;
        let tooltip = `Food (Used for tailoring armor)\nSpendable: ${ledger.food.spendable} | Actual: ${ledger.food.actual} | Limbo: ${ledger.food.limbo}\n`;
        tooltip += `Premium Food (Eaten for +1 Gold)\nSpendable: ${ledger.premium_food.spendable} | Actual: ${ledger.premium_food.actual} | Limbo: ${ledger.premium_food.limbo}`;
        elFood.parentElement.title = tooltip;
    }
    const elWood = _getUiEl("res-wood");
    if (elWood) {
        elWood.innerText = ledger.wood.spendable;
        elWood.parentElement.title = `Wood (Used for building and bows)\nSpendable: ${ledger.wood.spendable} | Actual: ${ledger.wood.actual} | Limbo: ${ledger.wood.limbo}`;
    }
    const elIron = _getUiEl("res-iron");
    if (elIron) {
        elIron.innerText = ledger.iron.spendable;
        elIron.parentElement.title = `Iron (Used for smithing weapons/armors)\nSpendable: ${ledger.iron.spendable} | Actual: ${ledger.iron.actual} | Limbo: ${ledger.iron.limbo}`;
    }
    const elStone = _getUiEl("res-stone");
    if (elStone) {
        elStone.innerText = ledger.stone.spendable;
        elStone.parentElement.title = `Stone (Used for mines/structures)\nSpendable: ${ledger.stone.spendable} | Actual: ${ledger.stone.actual} | Limbo: ${ledger.stone.limbo}`;
    }
    // Population Breakdown
    const elPop = _getUiEl("player-pop");
    if (elPop) elPop.innerText = currentPop + " / " + cap;
    if (_isTooltipVisible("pop-tooltip")) {
        const workingPeasants = totalPeasants - idlePeasants - constructingPeasants;
        const elPopTotal = _getUiEl("pop-total-peasants");
        if (elPopTotal) elPopTotal.innerText = totalPeasants;
        const elPopIdle = _getUiEl("pop-idle-peasants");
        if (elPopIdle) elPopIdle.innerText = idlePeasants;
        const elPopWorking = _getUiEl("pop-working-peasants");
        if (elPopWorking) elPopWorking.innerText = workingPeasants;
        const elPopConstructing = _getUiEl("pop-constructing-peasants");
        if (elPopConstructing) elPopConstructing.innerText = constructingPeasants;
        const elPopArmy = _getUiEl("pop-total-army");
        if (elPopArmy) elPopArmy.innerText = militarySoldiersCount + siegePilots;
    }
    const elIdle = _getUiEl("player-idle");
    if (elIdle) elIdle.innerText = idlePeasants;
    // Military Breakdown
    const militaryCount = militarySoldiersCount + siegePilots;
    const elMilitary = _getUiEl("player-military");
    if (elMilitary) elMilitary.innerText = militaryCount;
    if (_isTooltipVisible("army-tooltip")) {
        const armyListEl = _getUiEl("army-breakdown-list");
        if (armyListEl) {
            if (Object.keys(armyTypes).length === 0) {
                armyListEl.innerHTML = "None";
            } else {
                armyListEl.innerHTML = Object.entries(armyTypes).map(([type, count]) => `<div>${type}: <span>${count}</span></div>`).join("");
            }
        }
        const elSiegePilots = _getUiEl("army-siege-pilots");
        if (elSiegePilots) elSiegePilots.innerText = siegePilots;
        const armySiegeListEl = _getUiEl("army-siege-list");
        if (armySiegeListEl) {
            if (Object.keys(siegeTypes).length === 0) {
                armySiegeListEl.innerHTML = "None";
            } else {
                armySiegeListEl.innerHTML = Object.entries(siegeTypes).map(([type, count]) => `<div>${type}: <span>${count}</span></div>`).join("");
            }
        }
    }
    // Siege Breakdown
    const elSiege = _getUiEl("player-siege");
    if (elSiege) elSiege.innerText = siegeCount;
    if (_isTooltipVisible("siege-tooltip")) {
        const siegeListEl = _getUiEl("siege-breakdown-list");
        if (siegeListEl) {
            if (Object.keys(siegeTypes).length === 0) {
                siegeListEl.innerHTML = "None";
            } else {
                siegeListEl.innerHTML = Object.entries(siegeTypes).map(([type, count]) => `<div>${type}: <span>${count}</span></div>`).join("");
            }
        }
    }
    // Horse Distribution
    const horseStats = getHorseStats(viewFac);
    const elHorses = _getUiEl("player-horses");
    if (elHorses) elHorses.innerText = horseStats.used + " / " + horseStats.cap;
    if (_isTooltipVisible("horses-tooltip")) {
        const readyHorses = Math.max(0, horseStats.cap - horseStats.used);
        const elHorseStables = _getUiEl("horses-stables");
        if (elHorseStables) elHorseStables.innerText = readyHorses;
        const elHorseEco = _getUiEl("horses-eco");
        if (elHorseEco) elHorseEco.innerText = ecoHorses;
        const elHorseArmy = _getUiEl("horses-army");
        if (elHorseArmy) elHorseArmy.innerText = armyHorses;
    }
    // Keep Inventory
    if (_isTooltipVisible("keep-inv-tooltip")) {
        const keepListEl = _getUiEl("keep-inv-list");
        if (keepListEl) {
            keepListEl.innerHTML = `
                <div>🪙 Gold: <span>${ledger.gold.spendable}</span></div>
                <div>🌾 Food: <span>${ledger.food.spendable}</span></div>
                <div>🥖 Premium Food: <span>${ledger.premium_food.spendable}</span></div>
                <div>🍻 Brew: <span>${ledger.brew.spendable}</span></div>
                <div>🪑 Furniture: <span>${ledger.furniture.spendable}</span></div>
                <div>💎 Gem: <span>${ledger.gem.spendable}</span></div>
                <div>🍴 Fine Wares: <span>${ledger.fine_wares.spendable}</span></div>
                <div>🪵 Wood: <span>${ledger.wood.spendable}</span></div>
                <div>🪨 Stone: <span>${ledger.stone.spendable}</span></div>
                <div>⛓️ Iron: <span>${ledger.iron.spendable}</span></div>
            `;
        }
    }
    // Sync Global Barracks Inventory Tooltip counts
    if (_isTooltipVisible("global-inv-tooltip")) {
        for (let key in globalInv) {
            const idStr = "inv-" + key.replace(" ", "");
            const el = _getUiEl(idStr);
            if (el) {
                el.innerText = globalInv[key];
            }
        }
    }
}
function getCombinedBarracksInventory(faction) {
    const viewFac = faction || localFaction;
    const pool = getFactionStartingPool(viewFac);
    const totals = { "Spear": 0, "Pike": 0, "Halberd": 0, "Poleaxe": 0, "Axe": 0, "Sword": 0, "Mace": 0, "Short Bow": 0, "Longbow": 0, "Crossbow": 0, "cloth": 0, "leather": 0, "chain": 0, "plate": 0 };
    let hasBarracks = false;
    entities.forEach(ent => {
        if (ent.type === "barracks" && ent.faction === viewFac && ent.inventory) {
            hasBarracks = true;
            for (let key in ent.inventory) {
                totals[key] = (totals[key] || 0) + ent.inventory[key];
            }
        }
    });
    if (!hasBarracks) {
        for (let key in pool) {
            totals[key] = pool[key];
        }
    }
    return totals;
}
function toggleAggro(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const unitIds = selectedEntities
            .filter(ent => (ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant") && ent.faction === localFaction)
            .map(ent => ent.id);
        if (unitIds.length > 0) window.PvpCommands.queue({ type: "toggle_aggro", unitIds: unitIds });
        return;
    }
    const ownerFac = faction || localFaction;
    let aggroOnCount = 0;
    let aggroOffCount = 0;
        let rkCount = 0;
        let rkMountedCount = 0;
    selectedEntities.forEach(ent => {
        if ((ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant") && ent.faction === ownerFac) {
            if (ent.isAggro) aggroOnCount++;
            else aggroOffCount++;
                if ((ent.type === "soldier" && ent.weapon === "RoyalKnight") || ent.type === "king") {
                    rkCount++;
                    if (ent.hasHorse) rkMountedCount++;
                }
        }
    });
    const targetState = (aggroOnCount > 0 && aggroOffCount === 0) ? false : true;
              selectedEntities.forEach(ent => {
        if ((ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant") && ent.faction === ownerFac) {
            ent.isAggro = targetState;
        }
    });
    if (ownerFac === localFaction) updateSelectionHUD();
}
function resetAggro(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const unitIds = selectedEntities
            .filter(ent => (ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant") && ent.faction === localFaction)
            .map(ent => ent.id);
        if (unitIds.length > 0) window.PvpCommands.queue({ type: "reset_aggro", unitIds: unitIds });
        return;
    }
    const ownerFac = faction || localFaction;
    selectedEntities.forEach(ent => {
        if ((ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant") && ent.faction === ownerFac) {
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
    });
    updateSelectionHUD();
}
window.applyZzzTint = function(b, isZzz) {
    if (!b || !b.mesh) return;
    const fortTypes = ["keep", "wall_column", "barracks", "tower", "tower_tile", "wall_ramp"];
    if ((fortTypes.includes(b.type) || b.isRamp) && b.type !== "gatehouse") {
        return;
    }
    b.mesh.traverse(c => {
        if (c.isMesh && c.material) {
            if (isZzz) {
                if (c.material.emissive) {
                    makeMaterialUnique(c);
                    if (c.material.origEmissive === undefined) c.material.origEmissive = c.material.emissive.getHex();
                    c.material.emissive.setHex(0x0055cc); // Blue tint
                }
            } else {
                if (c.material.emissive && c.material.origEmissive !== undefined) {
                    makeMaterialUnique(c);
                    c.material.emissive.setHex(c.material.origEmissive);
                }
            }
        }
    });
};
function releaseWorkerFromBuilding(p, b) {
    if (!p || p.state === "dead") return;
    p.workerBuilding = null;
    p.targetPosition = null;
    p.path = null;
    p.targetTree = null;
    p.targetBuilding = null;
    p.targetSiegeShop = null;
    p.trainingConfig = null;
    p.workTimer = 0;
    p.cooldownTimer = 0;
    p.repairFraction = 0;
    setEntitySimHidden(p, false);
    
    // Position: if worker was inside or near the building footprint, safely eject outside
    if (b) {
        const bRad = (b.radius || (Math.max(b.dimX || 1, b.dimZ || 1) / 2));
        const distToB = Math.hypot(p.x - b.x, p.z - b.z);
        if (distToB < bRad + 1.2) {
            const angle = GameRNG.sim.angle();
            const exitDist = bRad + 1.5;
            p.x = b.x + Math.cos(angle) * exitDist;
            p.z = b.z + Math.sin(angle) * exitDist;
            p.y = getTerrainHeight(p.x, p.z);
            if (p.mesh) p.mesh.position.set(p.x, p.y, p.z);
        }
    }
    
    // If worker has gathered or carried payload/cargo, return it to keep; otherwise wander
    if (p.payloadAmount > 0) {
        p.state = "returning_payload";
        const keep = (window.__gameStateCache ? (p.faction === 'red' ? window.__gameStateCache.redKeep : window.__gameStateCache.blueKeep) : null);
        if (keep) {
            p.targetBuilding = keep;
            p.targetPosition = new THREE.Vector3(keep.x, getTerrainHeight(keep.x, keep.z), keep.z);
        } else {
            p.state = "wander";
            p.payloadAmount = 0;
            p.payloadResource = null;
        }
    } else {
        p.state = "wander";
        p.payloadAmount = 0;
        p.payloadResource = null;
        p.intendedFetchAmount = 0;
        p.carriedItem = null;
    }
}

window.abortWorkerWithZzz = function(unit, entities) {
    if (unit.workerBuilding && !unit.workerBuilding.isZzz) {
        const b = unit.workerBuilding;
        const excludeTypes = ["keep", "wall_column", "gatehouse", "barracks", "tower", "tower_tile", "wall_ramp"];
        if (!excludeTypes.includes(b.type) && !b.isRamp) {
            b.isZzz = true;
            if (window.applyZzzTint) window.applyZzzTint(b, true);
        }
        const activePeasants = entities.filter(e => e.type === "peasant");
        activePeasants.forEach(p => {
            if (p.workerBuilding === b || p.targetSiegeShop === b) {
                releaseWorkerFromBuilding(p, b);
            }
        });
        if (b.type === "loadhouse" && b.hasHorse) {
            b.hasHorse = false;
            if (b.mesh) { scene.remove(b.mesh); disposeHierarchy(b.mesh); }
            b.mesh = buildEntityMesh(b); scene.add(b.mesh); b.mesh.position.set(b.x, b.y, b.z);
        }
    }
    if (unit.type === "peasant") {
        releaseWorkerFromBuilding(unit, unit.workerBuilding);
    } else {
        unit.state = "idle";
        unit.workerBuilding = null;
        unit.path = null;
    }
};

window.toggleZzz = function(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        const excludeTypes = ["keep", "wall_column", "gatehouse", "barracks", "tower", "tower_tile", "wall_ramp"];
        const buildingIds = selectedEntities
            .filter(ent => ent.faction === localFaction && !!BUILDING_TYPES[ent.type] && !excludeTypes.includes(ent.type) && !ent.isRamp)
            .map(ent => ent.id);
        if (buildingIds.length > 0) window.PvpCommands.queue({ type: "toggle_zzz", buildingIds: buildingIds });
        return;
    }
    const ownerFac = faction || localFaction;
    let mixedZzz = false;
    let anyOn = false;
    let anyOff = false;
    const excludeTypes = ["keep", "wall_column", "gatehouse", "barracks", "tower", "tower_tile", "wall_ramp"];
    const validBuildings = selectedEntities.filter(ent => ent.faction === ownerFac && !!BUILDING_TYPES[ent.type] && !excludeTypes.includes(ent.type) && !ent.isRamp);
    if (validBuildings.length === 0) return;
    validBuildings.forEach(ent => {
        if (ent.isZzz) anyOff = true;
        else anyOn = true;
    });
    const targetZzz = anyOn && anyOff ? true : (anyOff ? false : true);
    validBuildings.forEach(b => {
        b.isZzz = targetZzz;
        if (window.applyZzzTint) window.applyZzzTint(b, b.isZzz);
        if (b.isZzz) {
            // Fire workers and safely restore visibility and eject from building
            const activePeasants = entities.filter(e => e.type === "peasant");
            activePeasants.forEach(p => {
                if (p.workerBuilding === b || p.targetSiegeShop === b) {
                    releaseWorkerFromBuilding(p, b);
                }
            });
            // If loadhouse, remove horse mesh if it exists
            if (b.type === "loadhouse" && b.hasHorse) {
                b.hasHorse = false;
                if (b.mesh) { scene.remove(b.mesh); disposeHierarchy(b.mesh); }
                b.mesh = buildEntityMesh(b); scene.add(b.mesh); b.mesh.position.set(b.x, b.y, b.z);
            }
        }
    });
    updateSelectionHUD();
};
const WEAPON_SVGS = {
    "Spear": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="4" y1="20" x2="18" y2="6" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="17,7 22,2 17,11" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/></svg>`,
    "Pike": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="2" y1="22" x2="20" y2="4" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="19,5 23,1 19,9" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/></svg>`,
    "Axe": `<span class="btn-icon" style="font-size: 16px;">🪓</span>`,
    "Halberd": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="5" y1="21" x2="14" y2="8" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="13,9 21,1 15,11" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><path d="M12,7 Q8,6 10,12 Q14,11 12,7 Z" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><polygon points="14,10 18,13 15,14" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/></svg>`,
    "Sword": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="5" y1="19" x2="9" y2="15" stroke="#5d4037" stroke-width="2" stroke-linecap="round"/><line x1="6" y1="14" x2="10" y2="18" stroke="#fbc02d" stroke-width="2" stroke-linecap="round"/><polygon points="9,15 21,3 15,9" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/></svg>`,
    "Mace": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="6" y1="22" x2="16" y2="12" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="12" r="3.5" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><polygon points="16,8.5 17,6 15,6" fill="#cfd8dc"/><polygon points="16,15.5 17,18 15,18" fill="#cfd8dc"/><polygon points="19.5,12 22,11 22,13" fill="#cfd8dc"/><polygon points="12.5,12 10,11 10,13" fill="#cfd8dc"/><polygon points="18.5,9.5 21,7 19.5,7" fill="#cfd8dc"/></svg>`,
    "Poleaxe": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="5" y1="21" x2="14" y2="8" stroke="#8d6e63" stroke-width="2" stroke-linecap="round"/><polygon points="13,9 18,3 15,11" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><path d="M12,7 Q8,6 10,12 Q14,11 12,7 Z" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/><rect x="14" y="8" width="3" height="4" transform="rotate(45 14 8)" fill="#cfd8dc" stroke="#90a4ae" stroke-width="0.5"/></svg>`,
    "Crossbow": `<svg class="weapon-icon" viewBox="0 0 24 24"><line x1="12" y1="20" x2="12" y2="6" stroke="#5d4037" stroke-width="3" stroke-linecap="round"/><path d="M4,10 Q12,6 20,10" fill="none" stroke="#8d6e63" stroke-width="2"/><line x1="4" y1="10" x2="12" y2="14" stroke="#90a4ae" stroke-width="1"/><line x1="20" y1="10" x2="12" y2="14" stroke="#90a4ae" stroke-width="1"/><line x1="12" y1="14" x2="12" y2="2" stroke="#cfd8dc" stroke-width="2"/><polygon points="12,2 10,6 14,6" fill="#cfd8dc"/></svg>`,
    "Short Bow": `<svg class="weapon-icon" viewBox="0 0 24 24"><path d="M16,3 Q20,12 16,21" fill="none" stroke="#8d6e63" stroke-width="2.5" stroke-linecap="round"/><polyline points="16,3 8,12 16,21" fill="none" stroke="#90a4ae" stroke-width="1"/><line x1="4" y1="12" x2="22" y2="12" stroke="#cfd8dc" stroke-width="2"/><polygon points="22,12 18,10 18,14" fill="#cfd8dc"/></svg>`,
    "Longbow": `<svg class="weapon-icon-large" viewBox="0 0 24 24" style="margin-top: -2px; margin-bottom: -2px;"><path d="M16,1 Q22,12 16,23" fill="none" stroke="#8d6e63" stroke-width="3" stroke-linecap="round"/><polyline points="16,1 6,12 16,23" fill="none" stroke="#90a4ae" stroke-width="1"/><line x1="2" y1="12" x2="24" y2="12" stroke="#cfd8dc" stroke-width="2.5"/><polygon points="24,12 19,9 19,15" fill="#cfd8dc"/></svg>`,
        "Grunt": `<span class="btn-icon" style="font-size: 16px;">🧢</span>`,
    "Thug": `<span class="btn-icon" style="font-size: 16px;">🕶️</span>`,
    "Brute": `<span class="btn-icon" style="font-size: 16px;">🦍</span>`,
    "Slinger": `<span class="btn-icon" style="font-size: 16px;">🪢</span>`,
    "Spy": `<span class="btn-icon" style="font-size: 16px;">🕵️</span>`,
    "Assassin": `<span class="btn-icon" style="font-size: 16px;">🥷</span>`,
    "Doppelsoldner": `<span class="btn-icon" style="font-size: 16px;">🪶</span>`,
    "RoyalKnight": `<span class="btn-icon" style="font-size: 16px;">👑</span>`,
    "Peasant": `<svg class="weapon-icon" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" fill="#f5d0b5" stroke="#8d6e63" stroke-width="1"/><path d="M8,22 L8,14 Q12,12 16,14 L16,22" fill="#a1887f" stroke="#5d4037" stroke-width="1"/></svg>`,
    "King": `<svg class="weapon-icon" viewBox="0 0 24 24"><path d="M4,20 L4,10 L8,14 L12,8 L16,14 L20,10 L20,20 Z" fill="#ffd700" stroke="#b8860b" stroke-width="1"/></svg>`,
    "Shield": `<span class="btn-icon" style="font-size: 16px;">&#x1F7E8;</span>`,
    "Ballista": `<span class="btn-icon" style="font-size: 16px;">🏹</span>`,
    "Catapult": `<span class="btn-icon" style="font-size: 16px;">&#x26F0;&#xFE0F;</span>`,
    "Trebuchet": `<span class="btn-icon" style="font-size: 16px;">&#x1F3D7;&#xFE0F;</span>`,
    "Mangonel": `<span class="btn-icon" style="font-size: 16px;">&#x1FAA8;</span>`,
    "Ram": `<span class="btn-icon" style="font-size: 16px;">🪵</span>`,
    "horse": `<span class="btn-icon" style="font-size: 16px;">🐎</span>`,
    "wagon": `<span class="btn-icon" style="font-size: 16px;">🛒</span>`,
    "house": `<span class="btn-icon" style="font-size: 16px;">&#x1F3E0;</span>`,
    "farm": `<span class="btn-icon" style="font-size: 16px;">&#x1F33E;</span>`,
    "woodcutter": `<span class="btn-icon" style="font-size: 16px;">&#x1FAB5;</span>`,
    "mine": `<span class="btn-icon" style="font-size: 16px;">&#x26CF;&#xFE0F;</span>`,
    "loadhouse": `<span class="btn-icon" style="font-size: 16px;">&#x1F4E6;</span>`,
    "stables": `<span class="btn-icon" style="font-size: 16px;">&#x1F434;</span>`,
    "market": `<span class="btn-icon" style="font-size: 16px;">&#x2696;&#xFE0F;</span>`,
    "barracks": `<span class="btn-icon" style="font-size: 16px;">&#x1F6E1;&#xFE0F;</span>`,
    "mercenary_post": `<span class="btn-icon" style="font-size: 16px;">&#x1F4B0;</span>`,
    "siegeshop": `<span class="btn-icon" style="font-size: 16px;">&#x1F527;</span>`,
    "poleturner": `<span class="btn-icon" style="font-size: 16px;">&#x1F38B;</span>`,
    "gruntshop": `<span class="btn-icon" style="font-size: 16px;">&#x1FA93;</span>`,
    "blacksmith": `<span class="btn-icon" style="font-size: 16px;">&#x2692;&#xFE0F;</span>`,
    "knightarms": `<span class="btn-icon" style="font-size: 16px;">&#x269C;&#xFE0F;</span>`,
    "fletcher": `<span class="btn-icon" style="font-size: 16px;">&#x1F3F9;</span>`,
    "tailor": `<span class="btn-icon" style="font-size: 16px;">&#x1F9F5;</span>`,
    "armorer": `<span class="btn-icon" style="font-size: 16px;">&#x1F94B;</span>`,
    "bakery": `<span class="btn-icon" style="font-size: 16px;">&#x1F956;</span>`,
    "brewery": `<span class="btn-icon" style="font-size: 16px;">&#x1F37B;</span>`,
    "carpenter": `<span class="btn-icon" style="font-size: 16px;">&#x1FA91;</span>`,
    "jeweler": `<span class="btn-icon" style="font-size: 16px;">&#x1F48E;</span>`,
    "whitesmith": `<span class="btn-icon" style="font-size: 16px;">&#x1F374;</span>`,
    "gatehouse": `<span class="btn-icon" style="font-size: 16px;">&#x1F6AA;</span>`,
    "tower": `<span class="btn-icon" style="font-size: 16px;">&#x1F5FC;</span>`,
    "wall_column": `<span class="btn-icon" style="font-size: 16px;">&#x1F9F1;</span>`,
    "wall_ramp": `<span class="btn-icon" style="font-size: 16px;">&#x1FA9C;</span>`,
    "SiegeTower": `<span class="btn-icon" style="font-size: 16px;">🗼</span>`,
    "siege_tower": `<span class="btn-icon" style="font-size: 16px;">🗼</span>`,
    "Siege Tower": `<span class="btn-icon" style="font-size: 16px;">🗼</span>`
};
function getWeaponSVG(w) {
    return WEAPON_SVGS[w] || `<svg class="weapon-icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#cfd8dc" stroke="#90a4ae" stroke-width="1"/></svg>`;
}
function updateSelectionHUD() {
    window._lastSelHudMs = performance.now();
    window.selectionHudNeedsUpdate = false;
    if (selectedEntities.length > 0) {
        const dedupedSel = [];
        const seenSel = new Set();
        for (let i = 0; i < selectedEntities.length; i++) {
            const p = getParentTowerIfTile(selectedEntities[i]);
            if (p && !seenSel.has(p)) {
                seenSel.add(p);
                dedupedSel.push(p);
                ensureSelectionRing(p);
                if (p.selectionRing) p.selectionRing.visible = true;
            }
        }
        selectedEntities = dedupedSel;
    }
    const bldgFinePrint = document.getElementById("building-drag-fine-print");
    const btnAttackGround = document.getElementById("btn-attack-ground");
    if (btnAttackGround) {
        if (selectedEntities.some(ent => ent.faction === localFaction && (
            (ent.type.startsWith("siege_") && ent.type !== "siege_engineer" && ent.type !== "siege_shield" && ent.type !== "siege_tower") ||
            (ent.weapon && WEAPONS[ent.weapon] && WEAPONS[ent.weapon].type !== "melee")
        ))) {
            btnAttackGround.style.display = "flex";
        } else {
            btnAttackGround.style.display = "none";
        }
    }
    const rightControl = document.getElementById("right-control-panel");
    const trainPanel = document.getElementById("training-panel");
    const wPanel = document.getElementById("workshop-panel");
    if (selectedEntities.length === 0) {
        const titleEl = document.getElementById("selection-title");
        if (titleEl) titleEl.innerText = "No Selection";
        const detailsEl = document.getElementById("selection-details");
        if (detailsEl) detailsEl.innerHTML = `<p class="placeholder-text">Select a unit or building to view details.</p>`;
        const aggroControls = document.getElementById("aggro-controls");
        if (aggroControls) aggroControls.style.display = "none";
        const zzzControls = document.getElementById("zzz-controls");
        if (zzzControls) zzzControls.style.display = "none";
        if (rightControl) rightControl.style.display = "none";
        if (trainPanel) trainPanel.style.display = "none";
        if (wPanel) wPanel.style.display = "none";
        const mPanel = document.getElementById("market-panel");
        if (mPanel) mPanel.style.display = "none";
        if (placementMode && WORKSHOP_PRODS[placementMode]) {
        if (rightControl) rightControl.style.display = "flex";
            if (wPanel) wPanel.style.display = "flex";
            document.getElementById("right-panel-title").innerText = "Set Output";
            const options = WORKSHOP_PRODS[placementMode];
            const p1 = options[0];
            const p2 = options[1];
            const btn1 = document.getElementById("btn-product-1");
            const btn2 = document.getElementById("btn-product-2");
            btn1.innerText = p1.name.toUpperCase() + " (" + p1.time + "s)";
            if (p2) {
                btn2.innerText = p2.name.toUpperCase() + " (" + p2.time + "s)";
                btn2.style.display = "block";
            } else {
                btn2.style.display = "none";
            }
            const fPrefs = getFactionState(localFaction).workshopPreferences;
            window.workshopPreferences = fPrefs;
            const activeIdx = fPrefs[placementMode] || 0;
            btn1.className = (activeIdx === 0) ? "wood-btn-gold active-prod" : "wood-btn-gold";
            btn2.className = (activeIdx === 1) ? "wood-btn-gold active-prod" : "wood-btn-gold";
        }
        const headerTabs = document.querySelector(".hud-tabs");
        const groupCiv = document.getElementById("group-civilian");
        const groupMil = document.getElementById("group-military");
        const groupBar = document.getElementById("group-barracks-training");
        const groupSiege = document.getElementById("group-siege-training");
        const defaultTabs = document.getElementById("default-header-tabs");
        const barHeader = document.getElementById("barracks-header-controls");
        const siegeHeader = document.getElementById("siegeshop-header-controls");
        const mktHeader = document.getElementById("market-header-controls");
        const actionHeaderTitle = document.querySelector(".action-header h3");
        const finePrint = document.getElementById("market-fine-print");
        if (finePrint) finePrint.style.display = "none";
        if (bldgFinePrint) bldgFinePrint.style.display = "inline";
        if (defaultTabs) defaultTabs.style.display = "flex";
        const multiUnitContainer = document.getElementById("multi-unit-header-container");
        if (multiUnitContainer) multiUnitContainer.style.display = "none";
        window.activeMultiUnitTab = "all";
        if (barHeader) barHeader.style.display = "none";
        if (siegeHeader) siegeHeader.style.display = "none";
        if (mktHeader) mktHeader.style.display = "none";
        if (actionHeaderTitle) actionHeaderTitle.innerText = "Actions & Construction";
        if (groupBar) groupBar.style.display = "none";
        if (groupSiege) groupSiege.style.display = "none";
        const groupMerc = document.getElementById("group-mercenary-training");
        if (groupMerc) groupMerc.style.display = "none";
        const groupWalls = document.getElementById("group-walls");
        if (groupCiv && groupMil) {
            const isMilActive = document.getElementById("tab-military")?.classList.contains("active");
            const isCivActive = document.getElementById("tab-civilian")?.classList.contains("active");
            const isWallsActive = document.getElementById("tab-walls")?.classList.contains("active");
            const isLuxActive = document.getElementById("tab-luxuries")?.classList.contains("active");
            groupCiv.style.display = isCivActive ? "flex" : "none";
            groupMil.style.display = isMilActive ? "flex" : "none";
            if (groupWalls) groupWalls.style.display = isWallsActive ? "flex" : "none";
            const groupLuxuries = document.getElementById("group-luxuries");
            if (groupLuxuries) groupLuxuries.style.display = isLuxActive ? "flex" : "none";
        }
        const groupMultiUnits = document.getElementById("group-multi-units");
        if (groupMultiUnits) groupMultiUnits.style.display = "none";
        return;
    }
    const first = selectedEntities[0];
    if (rightControl) rightControl.style.display = "none";
    if (trainPanel) trainPanel.style.display = "none";
    if (wPanel) wPanel.style.display = "none";
    const mPanel = document.getElementById("market-panel");
    if (mPanel) mPanel.style.display = "none";
    const headerTabs = document.querySelector(".hud-tabs");
    const groupCiv = document.getElementById("group-civilian");
    const groupMil = document.getElementById("group-military");
    const groupBar = document.getElementById("group-barracks-training");
    const groupSiege = document.getElementById("group-siege-training");
    const defaultTabs = document.getElementById("default-header-tabs");
    const barHeader = document.getElementById("barracks-header-controls");
    const siegeHeader = document.getElementById("siegeshop-header-controls");
    const mktHeader = document.getElementById("market-header-controls");
    const actionHeaderTitle = document.querySelector(".action-header h3");
        const finePrint = document.getElementById("market-fine-print");
        if (finePrint) finePrint.style.display = "none";
        if (bldgFinePrint) bldgFinePrint.style.display = "inline";
        const multiUnitContainer = document.getElementById("multi-unit-header-container");
        if (multiUnitContainer) multiUnitContainer.style.display = "none";
    if (defaultTabs) defaultTabs.style.display = "flex";
    if (barHeader) barHeader.style.display = "none";
    if (siegeHeader) siegeHeader.style.display = "none";
    if (mktHeader) mktHeader.style.display = "none";
    if (actionHeaderTitle) actionHeaderTitle.innerText = "Actions & Construction";
    if (groupBar) groupBar.style.display = "none";
    if (groupSiege) groupSiege.style.display = "none";
    const groupMerc = document.getElementById("group-mercenary-training");
    if (groupMerc) groupMerc.style.display = "none";
    const groupWalls = document.getElementById("group-walls");
    if (groupCiv && groupMil) {
        const isMilActive = document.getElementById("tab-military")?.classList.contains("active");
        const isCivActive = document.getElementById("tab-civilian")?.classList.contains("active");
        const isWallsActive = document.getElementById("tab-walls")?.classList.contains("active");
        const isLuxActive = document.getElementById("tab-luxuries")?.classList.contains("active");
        groupCiv.style.display = isCivActive ? "flex" : "none";
        groupMil.style.display = isMilActive ? "flex" : "none";
        if (groupWalls) groupWalls.style.display = isWallsActive ? "flex" : "none";
        const groupLuxuries = document.getElementById("group-luxuries");
        if (groupLuxuries) groupLuxuries.style.display = isLuxActive ? "flex" : "none";
    }
    const groupMultiUnits = document.getElementById("group-multi-units");
    if (groupMultiUnits) groupMultiUnits.style.display = "none";
    const isMultiSameBuilding = selectedEntities.length > 1 && selectedEntities.every(ent => ent.type === first.type && ent.faction === first.faction && BUILDING_TYPES[ent.type]);
    // Toggle conditional control segments on Barracks or Workshops
    if (selectedEntities.length > 1 && !isMultiSameBuilding) {
        if (defaultTabs) defaultTabs.style.display = "none";
        const multiUnitContainer = document.getElementById("multi-unit-header-container");
        if (multiUnitContainer) multiUnitContainer.style.display = "flex";
        if (mktHeader) mktHeader.style.display = "none";
        if (actionHeaderTitle) actionHeaderTitle.innerText = "Multi-Selection";
        if (groupCiv) groupCiv.style.display = "none";
        if (groupMil) groupMil.style.display = "none";
        if (groupWalls) groupWalls.style.display = "none";
        const groupLuxuries = document.getElementById("group-luxuries");
        if (groupLuxuries) groupLuxuries.style.display = "none";
        if (groupMultiUnits) {
            groupMultiUnits.style.display = "flex";

            window.activeMultiUnitTab = window.activeMultiUnitTab || "all";
            
            // Calculate live counts for each category
            let counts = { all: selectedEntities.length, melee: 0, ranged: 0, cavalry: 0, siege: 0 };
            selectedEntities.forEach(ent => {
                if (isUnitInTypeCategory(ent, "melee")) counts.melee++;
                if (isUnitInTypeCategory(ent, "ranged")) counts.ranged++;
                if (isUnitInTypeCategory(ent, "cavalry")) counts.cavalry++;
                if (isUnitInTypeCategory(ent, "siege")) counts.siege++;
            });

            // Update tab badges & active states
            const tabKeys = ["all", "melee", "ranged", "cavalry", "siege"];
            tabKeys.forEach(tKey => {
                const countEl = document.getElementById("count-unit-" + tKey);
                if (countEl) countEl.innerText = counts[tKey];
                const btnEl = document.getElementById("tab-unit-" + tKey);
                if (btnEl) {
                    if (counts[tKey] === 0) {
                        btnEl.classList.add("disabled-tab");
                    } else {
                        btnEl.classList.remove("disabled-tab");
                    }
                    if (window.activeMultiUnitTab === tKey) {
                        btnEl.classList.add("active");
                    } else {
                        btnEl.classList.remove("active");
                    }
                }
            });

            // If active tab has 0 units, fall back to 'all'
            if (counts[window.activeMultiUnitTab] === 0) {
                window.activeMultiUnitTab = "all";
                const allBtn = document.getElementById("tab-unit-all");
                if (allBtn) allBtn.classList.add("active");
            }

            // Build the multi-selection content filtered by current tab
            const filteredUnits = selectedEntities.filter(ent => isUnitInTypeCategory(ent, window.activeMultiUnitTab));
            let weaponCounts = {};
            filteredUnits.forEach(ent => {
                let w = ent.weapon || (ent.type === "peasant" ? "Peasant" : (ent.type === "king" ? "King" : ent.type));
                if (w === "siege_shield") w = "Shield";
                if (w === "siege_ballista") w = "Ballista";
                if (w === "siege_catapult") w = "Catapult";
                if (w === "siege_mangonel") w = "Mangonel";
                if (w === "siege_trebuchet") w = "Trebuchet";
                if (w === "siege_ram") w = "Ram";
                if (w === "siege_tower" || w === "SiegeTower") w = "Siege Tower";
                if (!weaponCounts[w]) weaponCounts[w] = [];
                weaponCounts[w].push(ent);
            });
            const wKeys = Object.keys(weaponCounts);
            let html = '';
            if (wKeys.length > 1) {
                // Show weapon groups
                html += `<div style="font-weight: bold; margin-bottom: 5px; color: #3e2723; width: 100%;">Filter by Unit Type:</div>`;
                wKeys.forEach(w => {
                    html += `<button onmousedown="filterSelectionByWeapon(event, '${w}')" class="wood-btn barracks-train-btn" title="Click: Isolate ${w}&#10;Shift-Click: Remove ${w}">
                        <div class="train-label">${w}</div>
                        <div class="train-icons">
                            ${getWeaponSVG(w)}
                        </div>
                        <div class="train-numbers" style="font-size: 14px; margin-top: 5px; display: flex; justify-content: center; width: 100%;"><span class="stock-num">x${weaponCounts[w].length}</span></div>
                    </button>`;
                });
            } else if (wKeys.length === 1) {
                // Show armor combos for this single weapon type
                html += `<div style="font-weight: bold; margin-bottom: 5px; color: #3e2723; width: 100%;">${wKeys[0].toUpperCase()} - Filter by Armor:</div>`;
                let armorCounts = {};
                weaponCounts[wKeys[0]].forEach(ent => {
                    let a = (ent.armors && ent.armors.length > 0) ? ent.armors.join("+") : "bare";
                    if (ent.hasHorse) a += "+horse";
                    if (!armorCounts[a]) armorCounts[a] = [];
                    armorCounts[a].push(ent);
                });
                Object.keys(armorCounts).forEach(a => {
                    let displayA = a;
                    if (a === "bare") {
                        displayA = "Bare";
                    } else {
                        displayA = a.split('+').map(part => {
                            if (part === "cloth") return "👕";
                            if (part === "leather") return "👢";
                            if (part === "chain") return "⛓️";
                            if (part === "plate") return "🛡️";
                            if (part === "horse") return "🐎";
                            return part;
                        }).join('');
                    }
                    html += `<button onmousedown="filterSelectionByArmor(event, '${a}')" class="wood-btn barracks-train-btn" title="Click: Isolate ${a}&#10;Shift-Click: Remove ${a}">
                        <div class="train-label" style="font-size: 12px; line-height: 1.1; white-space: normal; overflow: hidden; max-height: 20px;">${displayA}</div>
                        <div class="train-icons">
                            ${getWeaponSVG(wKeys[0])}
                        </div>
                        <div class="train-numbers" style="font-size: 14px; margin-top: 2px; display: flex; justify-content: center; width: 100%;"><span class="stock-num">x${armorCounts[a].length}</span></div>
                    </button>`;
                });
            }
            groupMultiUnits.innerHTML = html;
        }
    } else if ((selectedEntities.length === 1 || isMultiSameBuilding) && first.faction === localFaction) {
        if (first.type === "barracks") {
            if (defaultTabs) defaultTabs.style.display = "none";
            if (mktHeader) mktHeader.style.display = "none";
            if (actionHeaderTitle) actionHeaderTitle.innerText = "Barracks Training";
            if (groupCiv) groupCiv.style.display = "none";
            if (groupMil) groupMil.style.display = "none";
            if (groupWalls) groupWalls.style.display = "none";
            const groupLuxuries = document.getElementById("group-luxuries");
            if (groupLuxuries) groupLuxuries.style.display = "none";
            if (groupBar && !first.isPlanned) groupBar.style.display = "flex";
            if (rightControl) rightControl.style.display = "none";
            if (barHeader && !first.isPlanned) barHeader.style.display = "flex";
            const armorCtrl = document.getElementById("barracks-armor-controls");
            if (armorCtrl) armorCtrl.style.display = (first.type === "mercenary_post") ? "none" : "flex";
            if (!first.isPlanned) {
                // Sync inventory numbers
                const keys = ["Spear", "Pike", "Halberd", "Poleaxe", "Axe", "Sword", "Mace", "ShortBow", "Longbow", "Crossbow", "cloth", "leather", "chain", "plate", "horse"];
                const hStats = getHorseStats(localFaction);
                const availableHorses = Math.max(0, hStats.cap - hStats.used);
                keys.forEach(k => {
                    const mapK = k === "ShortBow" ? "Short Bow" : k;
                    const el = document.getElementById("stock-" + k);
                    if (el) {
                        if (k === "horse") {
                            el.innerText = availableHorses;
                        } else {
                            el.innerText = first.inventory[mapK] || 0;
                        }
                    }
                });
                updateBarracksQueueUI();
            }
        } else if (first.type === "mercenary_post") {
            if (defaultTabs) defaultTabs.style.display = "none";
            if (mktHeader) mktHeader.style.display = "none";
            if (actionHeaderTitle) actionHeaderTitle.innerText = "Mercenary Recruitment";
            if (groupCiv) groupCiv.style.display = "none";
            if (groupMil) groupMil.style.display = "none";
            if (groupWalls) groupWalls.style.display = "none";
            const groupLuxuries = document.getElementById("group-luxuries");
            if (groupLuxuries) groupLuxuries.style.display = "none";
            const groupMerc = document.getElementById("group-mercenary-training");
            if (groupMerc && !first.isPlanned) groupMerc.style.display = "flex";
            if (rightControl) rightControl.style.display = "none";
            if (barHeader && !first.isPlanned) barHeader.style.display = "flex";
            const armorCtrl = document.getElementById("barracks-armor-controls");
            if (armorCtrl) armorCtrl.style.display = (first.type === "mercenary_post") ? "none" : "flex";
            if (!first.isPlanned) {
                updateBarracksQueueUI();
            }
        } else if (first.type === "siegeshop") {
            if (defaultTabs) defaultTabs.style.display = "none";
            if (mktHeader) mktHeader.style.display = "none";
            if (actionHeaderTitle) actionHeaderTitle.innerText = "Siege Training";
            if (groupCiv) groupCiv.style.display = "none";
            if (groupMil) groupMil.style.display = "none";
            if (groupWalls) groupWalls.style.display = "none";
            const groupLuxuries = document.getElementById("group-luxuries");
            if (groupLuxuries) groupLuxuries.style.display = "none";
            if (groupSiege && !first.isPlanned) groupSiege.style.display = "flex";
            if (rightControl) rightControl.style.display = "none";
            if (siegeHeader && !first.isPlanned) siegeHeader.style.display = "flex";
            if (!first.isPlanned) updateSiegeShopQueueUI();
        } else if (["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "bakery", "brewery", "carpenter", "jeweler", "whitesmith"].includes(first.type)) {
            rightControl.style.display = "flex";
            wPanel.style.display = "flex";
            document.getElementById("right-panel-title").innerText = "Shop Production";
            const options = WORKSHOP_PRODS[first.type];
            const p1 = options[0];
            const p2 = options[1];
            // Render buttons label and toggle active state
            const btn1 = document.getElementById("btn-product-1");
            const btn2 = document.getElementById("btn-product-2");
            btn1.innerText = p1.name.toUpperCase() + " (" + p1.time + "s)";
            btn1.className = (first.activeProductIdx === 0) ? "wood-btn-gold active-prod" : "wood-btn-gold";
            if (p2) {
                btn2.innerText = p2.name.toUpperCase() + " (" + p2.time + "s)";
                btn2.className = (first.activeProductIdx === 1) ? "wood-btn-gold active-prod" : "wood-btn-gold";
                btn2.style.display = "block";
            } else {
                btn2.style.display = "none";
            }
        } else if (first.type === "market") {
            if (rightControl) rightControl.style.display = "none";
            if (defaultTabs) defaultTabs.style.display = "none";
            if (barHeader) barHeader.style.display = "none";
            if (siegeHeader) siegeHeader.style.display = "none";
            if (mktHeader && !first.isPlanned) mktHeader.style.display = "flex";
            if (actionHeaderTitle) actionHeaderTitle.innerText = "Market Trade";
            if (finePrint && !first.isPlanned) {
                finePrint.style.display = "inline";
                if (window.currentAutoTradeItem) {
                    finePrint.innerText = "Hold Shift(x10) or Alt(x50) to adjust faster. Auto-trade checks once per second.";
                } else {
                    finePrint.innerText = "Click on item for autobuy/sell. Shift x10. Alt x50.";
                }
            }
            if (groupCiv) groupCiv.style.display = "none";
            if (groupMil) groupMil.style.display = "none";
            if (groupWalls) groupWalls.style.display = "none";
            const groupLuxuries = document.getElementById("group-luxuries");
            if (groupLuxuries) groupLuxuries.style.display = "none";
            if (mPanel && !first.isPlanned) {
                mPanel.style.display = "flex";
                const listEl = document.getElementById("market-list");
                let html = "";
                const marketPrices = {
                    "food": { buy: 4, sell: 2 },
                    "premium_food": { buy: 6, sell: 3 },
                    "brew": { buy: 6, sell: 3 },
                    "furniture": { buy: 12, sell: 6 },
                    "gem": { buy: 240, sell: 120 },
                    "fine_wares": { buy: 18, sell: 9 },
                    "wood": { buy: 2, sell: 1 },
                    "iron": { buy: 6, sell: 3 },
                    "stone": { buy: 4, sell: 2 },
                    "Spear": { buy: 30, sell: 15 },
                    "Pike": { buy: 60, sell: 30 },
                    "Halberd": { buy: 150, sell: 75 },
                    "Poleaxe": { buy: 300, sell: 150 },
                    "Axe": { buy: 90, sell: 45 },
                    "Sword": { buy: 180, sell: 90 },
                    "Mace": { buy: 180, sell: 90 },
                    "Short Bow": { buy: 60, sell: 30 },
                    "Longbow": { buy: 90, sell: 45 },
                    "Crossbow": { buy: 240, sell: 120 },
                    "cloth": { buy: 60, sell: 30 },
                    "leather": { buy: 120, sell: 60 },
                    "chain": { buy: 90, sell: 45 },
                    "plate": { buy: 180, sell: 90 }
                };
                const resourcesKeys = ["food", "wood", "iron", "stone"];
                const luxuriesKeys = ["premium_food", "brew", "furniture", "gem", "fine_wares"];
                const armorKeys = ["cloth", "leather", "chain", "plate"];
                const weaponsKeys = Object.keys(marketPrices).filter(k => !resourcesKeys.includes(k) && !luxuriesKeys.includes(k) && !armorKeys.includes(k));
                let activeKeys = [];
                if (window.currentMarketTab === "luxuries") activeKeys = luxuriesKeys;
                else if (window.currentMarketTab === "weapons") activeKeys = weaponsKeys;
                else if (window.currentMarketTab === "armor") activeKeys = armorKeys;
                else activeKeys = resourcesKeys;
                if (window.currentAutoTradeItem) {
                    const res = window.currentAutoTradeItem;
                    const displayRes = res.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
                    const fAuto = getFactionState(localFaction).autoTradeSettings;
                    window.autoTradeSettings = fAuto;
                    const s = fAuto[res] || { autoBuy: false, autoSell: false, buyAmount: 20, sellAmount: 21 };
                    const emoji = typeof getItemEmoji === "function" ? getItemEmoji(res) : "";
                    let initialAmt = 0;
                    const isRawRes = ["food", "wood", "iron", "stone", "premium_food", "brew", "furniture", "gem", "fine_wares", "gold"].includes(res);
                    if (isRawRes) {
                        let ldg = getLedger(localFaction);
                        if (ldg[res]) initialAmt = ldg[res].spendable;
                    } else {
                        let tType = res === "horse" ? "stables" : "barracks";
                        entities.forEach(e => {
                            if (e.type === tType && e.faction === localFaction && e.state !== "dead" && !e.isPlanned) {
                                initialAmt += (e.inventory && e.inventory[res]) || 0;
                            }
                        });
                    }
                    html += `
                        <div style="display:flex; flex-direction:column; width:100%; height:100%; background:rgba(0,0,0,0.1); padding:8px; border-radius:4px; border: 1px solid rgba(0,0,0,0.2); box-sizing:border-box;">
                            
                            <div style="display:flex; align-items:center; margin-bottom:8px; width:100%;">
                                <strong style="color:#3e2723; font-size:16px; min-width: 150px;">
                                    ${emoji} ${displayRes} <span id="mkt-inv-${res.replace(/\s+/g, '_')}" style="margin-left: 4px; color: #5d4037; font-weight: normal;">(${initialAmt})</span>
                                </strong>
                                <div style="display:flex; flex:1; justify-content: space-around; align-items:center; gap: 10px;">
                                    <div style="display:flex; align-items:center; gap:4px;">
                                        <div onclick="toggleAutoTrade('${res}', 'buy'); event.preventDefault();" style="display:flex; align-items:center; gap:4px; font-size:14px; cursor:pointer;">
                                            <input type="checkbox" ${s.autoBuy ? 'checked' : ''} style="width:16px; height:16px; pointer-events:none;">
                                            Auto Buy to:
                                        </div>
                                        <div style="display:flex; align-items:center; gap:4px;">
                                            <button onclick="adjustAutoTradeAmount(event, '${res}', 'buy', -1)" class="wood-btn-gold" style="padding:2px 6px;">-</button>
                                            <span style="width:30px; text-align:center;">${s.buyAmount}</span>
                                            <button onclick="adjustAutoTradeAmount(event, '${res}', 'buy', 1)" class="wood-btn-gold" style="padding:2px 6px;">+</button>
                                        </div>
                                    </div>

                                    <div style="display:flex; align-items:center; gap:4px;">
                                        <div onclick="toggleAutoTrade('${res}', 'sell'); event.preventDefault();" style="display:flex; align-items:center; gap:4px; font-size:14px; cursor:pointer;">
                                            <input type="checkbox" ${s.autoSell ? 'checked' : ''} style="width:16px; height:16px; pointer-events:none;">
                                            Auto Sell above:
                                        </div>
                                        <div style="display:flex; align-items:center; gap:4px;">
                                            <button onclick="adjustAutoTradeAmount(event, '${res}', 'sell', -1)" class="wood-btn-gold" style="padding:2px 6px;">-</button>
                                            <span style="width:30px; text-align:center;">${s.sellAmount}</span>
                                            <button onclick="adjustAutoTradeAmount(event, '${res}', 'sell', 1)" class="wood-btn-gold" style="padding:2px 6px;">+</button>
                                        </div>
                                    </div>
                                </div>
                                <button onclick="closeAutoTradeMenu()" class="wood-btn-gold" style="padding:2px 8px; margin-left: 10px;">Back</button>
                            </div>
                            
                        </div>
                    `;
                } else {
                                        for (let res of activeKeys) {
                        const price = marketPrices[res];
                        const displayRes = res.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
                        const emoji = typeof getItemEmoji === "function" ? getItemEmoji(res) : "";
                        let initialAmt = 0;
                        const isRawRes = ["food", "wood", "iron", "stone", "premium_food", "brew", "furniture", "gem", "fine_wares", "gold"].includes(res);
                        if (isRawRes) {
                            let ldg = getLedger(localFaction);
                            if (ldg[res]) initialAmt = ldg[res].spendable;
                        } else {
                            let tType = res === "horse" ? "stables" : "barracks";
                            entities.forEach(e => {
                                if (e.type === tType && e.faction === localFaction && e.state !== "dead" && !e.isPlanned) {
                                    initialAmt += (e.inventory && e.inventory[res]) || 0;
                                }
                            });
                        }
                        html += `
                            <div style="display:flex; flex: 1 1 120px; flex-direction:column; background:rgba(0,0,0,0.1); padding:4px; border-radius:4px; align-items:center; border: 1px solid rgba(0,0,0,0.2);">
                                <div style="width:100%; text-align:center; cursor:pointer;" onclick="openAutoTradeMenu('${res}')">
                                    <strong style="margin-bottom:4px; color:#3e2723; font-size:14px;">
                                        ${emoji} ${displayRes} <span id="mkt-inv-${res.replace(/\s+/g, '_')}" style="margin-left: 4px; color: #5d4037; font-weight: normal;">(${initialAmt})</span>
                                    </strong>
                                </div>
                                <div style="display:flex; gap:4px; width: 100%; justify-content: space-between;">
                                    <button onclick="tradeMarket(event, '${res}', 'buy')" class="wood-btn-gold" style="padding:4px; font-size:12px; flex:1;">Buy (${price.buy}g)</button>
                                    <button onclick="tradeMarket(event, '${res}', 'sell')" class="wood-btn-gold" style="padding:4px; font-size:12px; flex:1;">Sell (${price.sell}g)</button>
                                </div>
                            </div>
                        `;
                    }
                }
                let currentState = (window.currentMarketTab || "resources") + "_" + (window.currentAutoTradeItem || "none");
                if (listEl.dataset.renderedState !== currentState) {
                    listEl.innerHTML = html;
                    listEl.dataset.renderedState = currentState;
                }
            }
        }
    }
    let displayType = first.type;
    if (displayType === "siege_shield") displayType = "Shield";
    if (displayType === "siege_ballista") displayType = "Ballista";
    if (displayType === "siege_catapult") displayType = "Catapult";
    if (displayType === "siege_mangonel") displayType = "Mangonel";
    if (displayType === "siege_trebuchet") displayType = "Trebuchet";
    if (displayType === "siege_ram") displayType = "Battering Ram";
    if (displayType === "siege_tower") displayType = "Siege Tower";
    if (first.isWagon) displayType = "Loadhouse Wagon";
    let titleStr = displayType.toUpperCase() + " (" + first.faction.toUpperCase() + ")";
    if (first.type === "soldier") {
        let soldierName = "SOLDIER";
        if (first.weapon) {
            const wNameMap = {
                "Spear": "SPEARMAN",
                "Pike": "PIKEMAN",
                "Axe": "AXEMAN",
                "Halberd": "HALBERDIER",
                "Sword": "SWORDSMAN",
                "Mace": "MACEMAN",
                "Poleaxe": "MFER",
                "Crossbow": "CROSSBOWMAN",
                "Short Bow": "SHORTBOWMAN",
                "Longbow": "LONGBOWMAN",
                "Grunt": "🧢 MERCENARY GRUNT",
                "Thug": "🕶️ MERCENARY THUG",
                "Brute": "🦍 MERCENARY BRUTE",
                "Slinger": "🪢 MERCENARY SLINGER",
                "Spy": "🕵️ MERCENARY SPY",
                "Assassin": "🥷 MERCENARY ASSASSIN",
                "Doppelsoldner": "🪶 DOPPELSOLDNER",
                "RoyalKnight": "👑 ROYAL KNIGHT"
            };
            soldierName = wNameMap[first.weapon] || first.weapon.toUpperCase();
        }
        let armorIcons = "";
        if (first.armors && first.armors.length > 0) {
            first.armors.forEach(a => {
                if (a === "cloth") armorIcons += "👕";
                else if (a === "leather") armorIcons += "👢";
                else if (a === "chain") armorIcons += "⛓️";
                else if (a === "plate") armorIcons += "🛡️";
            });
        }
        if (first.hasHorse) {
            armorIcons += "🐎";
        }
        titleStr = `${soldierName} ${armorIcons} (${first.faction.toUpperCase()})`;
    }
    if (selectedEntities.length > 1) {
        titleStr = selectedEntities.length + " Units Selected";
    }
    const titleEl2 = document.getElementById("selection-title");
    if (titleEl2) titleEl2.innerText = titleStr;
    const aggroControls = document.getElementById("aggro-controls");
    const aggroBtn = document.getElementById("btn-toggle-aggro");
    const mountBtn = document.getElementById("btn-toggle-mount");
    const zzzControls = document.getElementById("zzz-controls");
    const zzzBtn = document.getElementById("btn-toggle-zzz");
    if (aggroControls && aggroBtn) {
        let hasMobiles = false;
        let aggroOnCount = 0;
        let aggroOffCount = 0;
        let rkCount = 0;
        let rkMountedCount = 0;
        selectedEntities.forEach(ent => {
            if ((ent.baseSpeed > 0 || ent.speed > 0 || ent.type === "peasant") && ent.faction === localFaction) {
                hasMobiles = true;
                if (ent.isAggro) aggroOnCount++;
                else aggroOffCount++;
                if ((ent.type === "soldier" && ent.weapon === "RoyalKnight") || ent.type === "king") {
                    rkCount++;
                    if (ent.hasHorse) rkMountedCount++;
                }
            }
        });
        if (hasMobiles) {
            aggroControls.style.display = "flex";
            if (aggroOnCount > 0 && aggroOffCount === 0) {
                aggroBtn.innerText = "😡";
                aggroBtn.title = "Aggro: ON (Click to turn OFF)";
            } else if (aggroOffCount > 0 && aggroOnCount === 0) {
                aggroBtn.innerText = "😌";
                aggroBtn.title = "Aggro: OFF (Click to turn ON)";
            } else {
                aggroBtn.innerText = "😐";
                aggroBtn.title = "Aggro: MIXED (Click to turn ON)";
            }
            if (mountBtn) {
                if (rkCount > 0) {
                    mountBtn.style.display = "flex";
                    if (rkMountedCount === rkCount) {
                        mountBtn.innerText = "\uD83D\uDC63";
                        mountBtn.title = "Dismount (Click to return horse to stable)";
                    } else {
                        mountBtn.innerText = "\uD83D\uDC0E";
                        mountBtn.title = "Mount (Requires 10s and available horse)";
                    }
                } else {
                    mountBtn.style.display = "none";
                }
            }
        } else {
            aggroControls.style.display = "none";
        }
    }
        if (zzzControls && zzzBtn) {
        if (selectedEntities.length > 0 && selectedEntities[0].faction === localFaction && selectedEntities[0].type !== "peasant" && selectedEntities[0].type !== "soldier" && selectedEntities[0].type !== "king" && !selectedEntities[0].type.startsWith("siege_") && selectedEntities[0].type !== "logistics_wagon") {
            // Exclude keeps, wall columns, gatehouses, barracks, towers, ramps
            const excludeTypes = ["keep", "wall_column", "gatehouse", "barracks", "tower", "tower_tile", "wall_ramp"];
            let hasValidBuilding = false;
            let zzzOnCount = 0;
            let zzzOffCount = 0;
            selectedEntities.forEach(ent => {
                if (!excludeTypes.includes(ent.type) && !ent.isRamp && !!BUILDING_TYPES[ent.type]) {
                    hasValidBuilding = true;
                    if (ent.isZzz) zzzOnCount++;
                    else zzzOffCount++;
                }
            });
            if (hasValidBuilding) {
                zzzControls.style.display = "flex";
                if (zzzOnCount > 0 && zzzOffCount === 0) {
                    zzzBtn.innerText = "OFF";
                    zzzBtn.style.color = "#88ccff";
                } else if (zzzOffCount > 0 && zzzOnCount === 0) {
                    zzzBtn.innerText = "ON";
                    zzzBtn.style.color = "#ffffff";
                } else {
                    zzzBtn.innerText = "MIX";
                    zzzBtn.style.color = "#aaaaaa";
                }
            } else {
                zzzControls.style.display = "none";
            }
        } else {
            zzzControls.style.display = "none";
        }
    }
    // Single Details Panel
    if (selectedEntities.length === 1) {
        const hpPercent = (first.health / first.maxHealth) * 100;
        let detailsHtml = `
            <div class="health-bar-container">
                <div class="health-bar-fill" style="width: ${hpPercent}%"></div>
                <div class="health-bar-text">${first.health} / ${first.maxHealth} HP</div>
            </div>
            <div style="margin-top: 8px;">
        `;
        if (first.baseSpeed > 0) {
            if (first.sillyName) {
                detailsHtml += `<div class="stat-row" style="color: #6d4c41; font-style: italic; border-bottom: 1px solid rgba(0,0,0,0.1); margin-bottom: 5px; padding-bottom: 5px; justify-content: center; gap: 10px;">
                    <span style="font-weight:bold;">${first.sillyName}</span>
                    <span style="font-size: 0.9em;">(Born ${first.spawnTime})</span>
                </div>`;
            }
            if (first.pilots && first.pilots.length > 0) {
                detailsHtml += `<div class="stat-row" style="color: #6d4c41; font-style: italic; border-bottom: 1px solid rgba(0,0,0,0.1); margin-bottom: 5px; padding-bottom: 5px; display: flex; flex-direction: column; align-items: flex-start;">
                    <div style="font-weight:bold; margin-bottom: 2px;">Crew:</div>`;
                first.pilots.forEach(p => {
                    detailsHtml += `<div style="font-size: 0.9em; margin-left: 10px;">- ${p.sillyName} (Born ${p.spawnTime})</div>`;
                });
                detailsHtml += `</div>`;
            }
            detailsHtml += `
                <div class="stat-row"><span>Armor Value:</span><span>🛡️ ${first.armor}</span></div>
                <div class="stat-row"><span>Walk Speed:</span><span>🏃 ${first.speed.toFixed(2)}</span></div>
                <div class="stat-row"><span>Kill Count:</span><span>💀 ${first.killCount}</span></div>
            `;
            let wStats = null;
            let displayWeaponName = "None";
            if (first.type === "siege_tower") {
                displayWeaponName = "Siege Assault Tower";
            } else if (first.type === "siege_shield") {
                displayWeaponName = "Siege Shield";
            } else if (first.weapon) {
                wStats = WEAPONS[first.weapon];
                displayWeaponName = first.weapon;
            } else if (first.type === "king" || first.type === "peasant" || first.type === "soldier") {
                wStats = { range: (first.type === "king" ? 1.3 : 0.9), dmg: (first.type === "king" ? 25 : 5), cd: 1.0, type: "melee" };
                displayWeaponName = first.type === "king" ? "Royal Sword" : "Fists / Tools";
            }
            if (wStats && wStats.dmg > 0) {
                let dmgDisplay = wStats.dmg;
                if (first.weapon === "Mangonel") dmgDisplay += " (x10)";
                detailsHtml += `
                    <div class="stat-row"><span>Weapon:</span><span>⚔️ ${displayWeaponName}</span></div>
                    <div class="stat-row"><span>Damage:</span><span>💥 ${dmgDisplay}</span></div>
                    <div class="stat-row"><span>Attack Range:</span><span>🎯 ${wStats.range}</span></div>
                    <div class="stat-row"><span>Attack Cooldown:</span><span>⏱️ ${wStats.cd}s</span></div>
                `;
                if (wStats.prepTime > 0) {
                    detailsHtml += `<div class="stat-row"><span>Windup Time:</span><span>⏳ ${wStats.prepTime}s</span></div>`;
                }
            } else if (first.type === "siege_tower") {
                const passengers = getSiegeTowerPassengers(first);
                detailsHtml += `
                    <div class="stat-row"><span>Type:</span><span>🏰 Siege Assault Tower</span></div>
                    <div class="stat-row"><span>Role:</span><span>Scales walls & transports infantry</span></div>
                    <div class="stat-row"><span>Troops Aboard:</span><span>👥 ${passengers.length}/4</span></div>
                `;
            } else if (first.type === "siege_shield") {
                detailsHtml += `
                    <div class="stat-row"><span>Type:</span><span>🛡️ Mobile Cover</span></div>
                    <div class="stat-row"><span>Role:</span><span>Protects troops from arrows</span></div>
                `;
            }
            let displayState = first.state.toUpperCase();
            if (first.type === "peasant" && first.state === "wander") displayState = "IDLE";
            if (first.type === "peasant" && first.state === "repairing") {
                const bType = first.workerBuilding ? (BUILDING_TYPES[first.workerBuilding.type]?.name || first.workerBuilding.type).toUpperCase() : "STRUCTURE";
                displayState = `REPAIRING (${bType})`;
            }
            detailsHtml += `<div class="stat-row"><span>Current Action:</span><span>${displayState}</span></div>`;
            if (first.isWagon && first.wagon) {
                const totalWagonGoods = Object.values(first.wagon).reduce((sum, val) => sum + val, 0);
                detailsHtml += `<div class="stat-row"><span>Wagon Cargo:</span><span>${totalWagonGoods}/200</span></div>`;
                let cargoBreakdown = [];
                for (let [item, amt] of Object.entries(first.wagon)) {
                    if (amt > 0) cargoBreakdown.push(`${amt} ${item}`);
                }
                if (cargoBreakdown.length > 0) {
                    detailsHtml += `<div class="stat-row" style="font-size:11px; color:#bbb;"><span>Contents:</span><span style="text-align:right; max-width:65%; word-break:break-word;">${cargoBreakdown.join(", ")}</span></div>`;
                }
            } else if (first.disbandGoods) {
                let items = [];
                if (first.disbandGoods.weapon) items.push(first.disbandGoods.weapon);
                if (first.disbandGoods.armors && first.disbandGoods.armors.length > 0) items.push(...first.disbandGoods.armors);
                if (first.disbandGoods.hasHorse) items.push("Horse");
                detailsHtml += `<div class="stat-row"><span>Returning Gear:</span><span style="font-size:11px; color:#bbb;">${items.join(", ")}</span></div>`;
            } else if (first.payloadAmount > 0) {
                detailsHtml += `<div class="stat-row"><span>Carrying:</span><span>${first.payloadAmount} ${(first.payloadResource || "Wood").toUpperCase()}</span></div>`;
            } else if (first.intendedFetchAmount > 0 && first.state === "constructing_fetching") {
                detailsHtml += `<div class="stat-row"><span>Fetching:</span><span>${first.intendedFetchAmount} ${(first.payloadResource || "Wood").toUpperCase()}</span></div>`;
            }
            if (first.type === "peasant" && first.faction === localFaction) {
                detailsHtml += `
                    <div style="margin-top: 15px;">
                        <button onmousedown="killEntity(${first.id})" style="width:100%; padding:8px; background: #d32f2f; color: white; border: 1px solid #b71c1c; cursor: pointer; font-weight: bold; border-radius: 4px;">SELF-DESTRUCT</button>
                    </div>
                `;
            }
        } else {
            const mat = first.material || (["wall_column", "wall_ramp", "gatehouse", "tower"].includes(first.type) ? "stone" : "wood");
            detailsHtml += `
                <div class="stat-row"><span>Armor Value:</span><span>🛡️ ${first.armor || 0}</span></div>
                <div class="stat-row"><span>Material:</span><span style="text-transform: capitalize;">${mat}</span></div>
            `;
            if (first.type === "wall_column" || first.type === "wall_ramp" || first.type === "gatehouse" || first.type === "tower") {
                const isDamaged = first.originalHeight && first.blocks && first.blocks.length < first.originalHeight;
                const actualH = (first.type === "wall_column" && first.blocks) ? first.blocks.length : (first.exactHeight !== undefined ? first.exactHeight.toFixed(1) : (first.height || first.dimY || 20));
                detailsHtml += `
                    <div class="stat-row"><span>${first.type === "tower" ? "Tower" : "Wall"} Height:</span><span>${actualH} m${isDamaged ? ' (Damaged)' : ''}</span></div>
                `;
            }
            if ((first.type === "gatehouse" || first.type === "keep") && first.faction === localFaction) {
                const mode = first.gateMode || "AUTO";
                if (first.type === "gatehouse" && first.isZzz) {
                    detailsHtml += `<div class="stat-row" style="color: #ff6b6b; font-weight: bold;"><span>Gate Status:</span><span>⚠️ CONTESTED (OFF)</span></div>`;
                }
                detailsHtml += `
                    <div style="margin-top: 10px; display: flex; gap: 5px;">
                        <button onmousedown="toggleGatehouse(${first.id}, 'AUTO')" style="flex:1; padding:5px; background: ${mode === 'AUTO' ? '#2196f3' : '#333'};">AUTO</button>
                        <button onmousedown="toggleGatehouse(${first.id}, 'OPEN')" style="flex:1; padding:5px; background: ${mode === 'OPEN' ? '#4caf50' : '#333'};">OPEN</button>
                        <button onmousedown="toggleGatehouse(${first.id}, 'CLOSED')" style="flex:1; padding:5px; background: ${mode === 'CLOSED' ? '#f44336' : '#333'};">CLOSED</button>
                    </div>
                `;
            }
            // Building local inventory display
            if (first.type === "barracks") {
                detailsHtml += `<div class="stat-row"><strong>Barracks Storage Stock:</strong></div>`;
                for (let k in first.inventory) {
                    if (first.inventory[k] > 0) {
                        detailsHtml += `<div class="stat-row"><span>${k}:</span><span>📦 ${first.inventory[k]}</span></div>`;
                    }
                }
            } else if (first.type === "mine") {
                const stock = first.storedResources || 0;
                detailsHtml += `
                    <div class="stat-row"><span>ResourceType:</span><span>⛏️ ${(first.mineResourceType || "gold").toUpperCase()}</span></div>
                    <div class="stat-row"><span>Mine Storage:</span><span>📦 ${stock} / 100</span></div>
                `;
            } else if (["poleturner", "gruntshop", "blacksmith", "fletcher", "knightarms", "tailor", "armorer", "bakery", "brewery", "carpenter", "jeweler", "whitesmith"].includes(first.type)) {
                const activeProd = WORKSHOP_PRODS[first.type][first.activeProductIdx || 0];
                detailsHtml += `<div class="stat-row"><span>Active Crafting:</span><span>${activeProd.name.toUpperCase()}</span></div>`;
                for (let r in activeProd.cost) {
                    detailsHtml += `<div class="stat-row"><span>- Needs ${r}:</span><span>${activeProd.cost[r]}</span></div>`;
                }
            } else if (first.type === "farm") {
                const isFertile = first.isFertile;
                const cycleTime = isFertile ? 20 : 60;
                detailsHtml += `<div class="stat-row"><span>Class:</span><span>Food Farm</span></div>`;
                detailsHtml += `<div class="stat-row"><span>Ground:</span><span style="color: ${isFertile ? '#4caf50' : '#ffa500'}">${isFertile ? 'Fertile' : 'Barren'}</span></div>`;
                detailsHtml += `<div class="stat-row"><span>Production:</span><span>20 Food / ${cycleTime}s</span></div>`;
            } else if (first.type === "house" || first.type === "keep") {
                const usedPop = entities.filter(e => e.homeBuilding === first && e.state !== "dead").length;
                const cap = BUILDING_TYPES[first.type].peasantCap;
                detailsHtml += `<div class="stat-row"><span>Population:</span><span>${usedPop} / ${cap}</span></div>`;
                if (first.spawnedPeasants && first.spawnedPeasants.length > 0) {
                    detailsHtml += `<div style="margin-top: 10px; border-top: 1px solid rgba(0,0,0,0.2); padding-top: 5px;"><strong>Living Residents:</strong></div>`;
                    first.spawnedPeasants.forEach(p => {
                        let state = p.state.toUpperCase();
                        if (p.type !== "peasant") state = "MILITARY (" + p.type.toUpperCase() + ")";
                        else if (p.state === "shop_worker") state = "WORKING IN SHOP";
                        else if (p.state === "wander") state = "IDLE";
                        detailsHtml += `<div class="stat-row"><span>${p.sillyName || "Resident"}:</span><span style="font-size: 0.8em; color: #388e3c; text-align: right;">Born ${p.spawnTime}<br>${state}</span></div>`;
                    });
                }
                if (first.deadPeasants && first.deadPeasants.length > 0) {
                    detailsHtml += `<div style="margin-top: 10px; border-top: 1px solid rgba(0,0,0,0.2); padding-top: 5px;"><strong>Graveyard:</strong></div>`;
                    first.deadPeasants.forEach(p => {
                        detailsHtml += `<div class="stat-row"><span style="text-decoration: line-through; color: #757575;">${p.name}:</span><span style="font-size: 0.8em; color: #d32f2f; text-align: right;">RIP ${p.died}<br>(${p.killerName})</span></div>`;
                    });
                }
            } else if (first.type === "stables") {
                const horsesMade = first.inventory && first.inventory.horse ? first.inventory.horse : 0;
                detailsHtml += `<div class="stat-row"><span>Horses Made:</span><span>${horsesMade} / 5</span></div>`;
                const stats = getHorseStats(first.faction);
                detailsHtml += `<div class="stat-row"><span>Global Horses Used:</span><span>${stats.used} / ${stats.cap}</span></div>`;
            } else if (first.type === "woodcutter") {
                const logs = first.logsCount || 0;
                detailsHtml += `<div class=\"stat-row\"><span>Stored Logs:</span><span>\uD83E\uDEB5 ${logs}</span></div>`;
            } else if (first.type === "loadhouse") {
                detailsHtml += `<div class="stat-row"><strong>Loadhouse Storage:</strong></div>`;
                if (first.storage) {
                    for (let k in first.storage) {
                        if (first.storage[k] > 0) {
                            detailsHtml += `<div class="stat-row"><span>${k.toUpperCase()}:</span><span>${first.storage[k]}</span></div>`;
                        }
                    }
                }
                if (first.hasHorse && first.wagon) {
                    detailsHtml += `<div class="stat-row"><strong>Wagon Storage:</strong></div>`;
                    for (let k in first.wagon) {
                        if (first.wagon[k] > 0) {
                            detailsHtml += `<div class="stat-row"><span>${k.toUpperCase()}:</span><span>${first.wagon[k]}</span></div>`;
                        }
                    }
                }
                if (first.faction === localFaction) {
                    const horseBtnColor = (first.wantsHorse !== false) ? '#4caf50' : '#f44336';
                    const horseBtnText = (first.wantsHorse !== false) ? 'ON' : 'OFF';
                    detailsHtml += `
                        <div style="margin-top: 10px; display: flex; align-items: center; justify-content: space-between;">
                            <span style="font-size: 14px; font-weight: bold; color: #3e2723;">Use Horse:</span>
                            <button onmousedown="toggleLoadhouseHorse(${first.id})" class="wood-btn-gold" style="padding: 4px 8px; flex: 0 0 auto; background: ${horseBtnColor}; color: white; border: 1px solid #2e1d15;">${horseBtnText}</button>
                        </div>
                    `;
                }
            }
            if (!first.isPlanned && !["keep", "house", "wall_column", "wall_ramp", "gatehouse", "tower", "barracks", "siegeshop"].includes(first.type)) {
                const workers = entities.filter(e => e.workerBuilding === first && e.state !== "dead");
                if (workers.length > 0) {
                    detailsHtml += `<div style="margin-top: 10px; border-top: 1px solid rgba(0,0,0,0.2); padding-top: 5px;"><strong>Assigned Workers:</strong></div>`;
                    workers.forEach(w => {
                        let displayState = w.state.toUpperCase();
                        if (w.state === "shop_worker") displayState = "WORKING IN SHOP";
                        detailsHtml += `<div class="stat-row"><span>${w.sillyName || "Worker"}:</span><span style="font-size: 0.85em; color: #5d4037;">${displayState}</span></div>`;
                    });
                } else {
                    detailsHtml += `<div style="margin-top: 10px; border-top: 1px solid rgba(0,0,0,0.2); padding-top: 5px; color: #d32f2f; font-weight: bold; font-style: italic;">Seeking Worker...</div>`;
                }
            }
        }
        if (first.isPlanned && first.faction === localFaction) {
            detailsHtml += `
                <div style="margin-top:10px;">
                    <button class="wood-btn-gold" style="background:#b71c1c; color:white; border-color:#5d4037;" onmousedown="cancelPlannedBuilding(${first.id})">Cancel Construction</button>
                </div>
            `;
        }
        if (!first.isPlanned && first.faction === localFaction && canStructureBeRepaired(first, localFaction)) {
            if (first.isMarkedForRepair) {
                detailsHtml += `
                    <div style="margin-top:10px;">
                        <button class="wood-btn-gold" style="width:100%; padding:8px; background:#e65100; color:white; border-color:#5d4037; font-weight:bold;" onmousedown="unmarkStructureForRepair(entities.find(e => e.id === ${first.id})); updateSelectionHUD();">CANCEL REPAIR (🔨)</button>
                    </div>
                `;
            } else {
                detailsHtml += `
                    <div style="margin-top:10px;">
                        <button class="wood-btn-gold" style="width:100%; padding:8px; background:#2e7d32; color:white; border-color:#5d4037; font-weight:bold;" onmousedown="markStructureForRepair(entities.find(e => e.id === ${first.id})); updateSelectionHUD();">MARK FOR REPAIR (🔨)</button>
                    </div>
                `;
            }
        }
        if (first.type !== "peasant" && !BUILDING_TYPES[first.type] && first.faction === localFaction && first.type !== "king") {
            detailsHtml += `
                <div style="margin-top: 15px; text-align: center;">
                    . . .<br>. . .<br>. . .<br>
                    <button onmousedown="disbandUnit(${first.id})" style="width:100%; padding:8px; background: #d32f2f; color: white; border: 1px solid #b71c1c; cursor: pointer; font-weight: bold; border-radius: 4px;">DISBAND</button>
                </div>
            `;
        }
        detailsHtml += `</div>`;
        const selDet = document.getElementById("selection-details");
        if (selDet) selDet.innerHTML = detailsHtml;
    } else {
        // Multi selection stats
        let avgHp = 0;
        let avgMaxHp = 0;
        selectedEntities.forEach(ent => {
            avgHp += ent.health;
            avgMaxHp += ent.maxHealth;
        });
        avgHp = Math.round(avgHp / selectedEntities.length);
        avgMaxHp = Math.round(avgMaxHp / selectedEntities.length);
        const hpPercent = (avgHp / avgMaxHp) * 100;
        const selDet2 = document.getElementById("selection-details");
        if (selDet2) {
            let breakdownHtml = `<div style="margin-top: 10px; font-weight: bold;">Unit Breakdown:</div>`;
            let typeCounts = {};
            let hasDisbandable = false;
            selectedEntities.forEach(ent => {
                let w = ent.weapon || (ent.type === "peasant" ? "Peasant" : (ent.type === "king" ? "King" : ent.type));
                if (w === "siege_shield") w = "Shield";
                if (w === "siege_ballista") w = "Ballista";
                if (w === "siege_catapult") w = "Catapult";
                if (w === "siege_mangonel") w = "Mangonel";
                if (w === "siege_trebuchet") w = "Trebuchet";
                if (w === "siege_ram") w = "Ram";
                if (w === "siege_tower") w = "Siege Tower";
                if (!typeCounts[w]) typeCounts[w] = 0;
                typeCounts[w]++;
                if (ent.faction === localFaction && ent.type !== "peasant" && ent.type !== "king" && !BUILDING_TYPES[ent.type]) {
                    hasDisbandable = true;
                }
            });
            for (let t in typeCounts) {
                breakdownHtml += `<div class="stat-row"><span>${t}:</span><span>${typeCounts[t]}</span></div>`;
            }

            let disbandHtml = "";
            if (hasDisbandable) {
                disbandHtml = `
                    <div style="margin-top: 15px; text-align: center;">
                        . . .<br>. . .<br>. . .<br>
                        <button onmousedown="disbandSelectedUnits()" style="width:100%; padding:8px; background: #d32f2f; color: white; border: 1px solid #b71c1c; cursor: pointer; font-weight: bold; border-radius: 4px;">DISBAND ALL</button>
                    </div>
                `;
            }

            selDet2.innerHTML = `
                <div class="health-bar-container">
                    <div class="health-bar-fill" style="width: ${hpPercent}%"></div>
                    <div class="health-bar-text">Avg HP: ${avgHp} / ${avgMaxHp}</div>
                </div>
                <div style="margin-top: 10px;">
                    <div class="stat-row"><span>Selected Units:</span><span>👥 ${selectedEntities.length}</span></div>
                </div>
                ${breakdownHtml}
                ${disbandHtml}
            `;
        }
    }
    if (bldgFinePrint) {
        const defaultTabs = document.getElementById("default-header-tabs");
        bldgFinePrint.style.display = (defaultTabs && defaultTabs.style.display !== "none") ? "inline" : "none";
    }
}
function showStatusLog(message, type = "normal") {
    const el = document.getElementById("game-status-text");
    if (!el) return;
    el.innerText = message;
    el.className = "";
    el.classList.add(type === "warning" ? "status-warning" : "status-normal");
}
window.filterSelectionByWeapon = function(e, w) {
    isFightMoveQueued = false;
    if (w === "siege_tower" || w === "SiegeTower") w = "Siege Tower";
    if (w === "siege_ram") w = "Ram";
    if (w === "siege_shield") w = "Shield";
    if (w === "siege_ballista") w = "Ballista";
    if (w === "siege_catapult") w = "Catapult";
    if (w === "siege_mangonel") w = "Mangonel";
    if (w === "siege_trebuchet") w = "Trebuchet";

    const getEntW = (ent) => {
        let entW = ent.weapon || (ent.type === "peasant" ? "Peasant" : (ent.type === "king" ? "King" : ent.type));
        if (entW === "siege_shield") entW = "Shield";
        if (entW === "siege_ballista") entW = "Ballista";
        if (entW === "siege_catapult") entW = "Catapult";
        if (entW === "siege_mangonel") entW = "Mangonel";
        if (entW === "siege_trebuchet") entW = "Trebuchet";
        if (entW === "siege_ram") entW = "Ram";
        if (entW === "siege_tower" || entW === "SiegeTower") entW = "Siege Tower";
        return entW;
    };

    if (e && e.shiftKey) {
        selectedEntities = selectedEntities.filter(ent => getEntW(ent) !== w);
    } else {
        selectedEntities = selectedEntities.filter(ent => getEntW(ent) === w);
    }
    entities.forEach(ent => {
        if (ent.selectionRing) {
            ent.selectionRing.visible = selectedEntities.includes(ent);
        }
    });
    updateSelectionHUD();
};
window.filterSelectionByArmor = function(e, aStr) {
    isFightMoveQueued = false;
    if (e && e.shiftKey) {
        selectedEntities = selectedEntities.filter(ent => {
            let a = (ent.armors && ent.armors.length > 0) ? ent.armors.join("+") : "bare";
            if (ent.hasHorse) a += "+horse";
            return a !== aStr;
        });
    } else {
        selectedEntities = selectedEntities.filter(ent => {
            let a = (ent.armors && ent.armors.length > 0) ? ent.armors.join("+") : "bare";
            if (ent.hasHorse) a += "+horse";
            return a === aStr;
        });
    }
    entities.forEach(ent => {
        if (ent.selectionRing) {
            ent.selectionRing.visible = selectedEntities.includes(ent);
        }
    });
    updateSelectionHUD();
};

window.isUnitInTypeCategory = function(ent, category) {
    if (category === "all") return true;
    const isSiege = (ent.type && ent.type.startsWith("siege_")) || 
                    ["Catapult", "Trebuchet", "Ballista", "Mangonel", "Ram", "Shield", "SiegeTower", "siege_shield", "siege_catapult", "siege_trebuchet", "siege_ballista", "siege_mangonel", "siege_ram", "siege_tower"].includes(ent.weapon);
    if (category === "siege") return isSiege;
    if (isSiege) return false;

    const isCavalry = ent.hasHorse === true || ent.type === "cavalry" || ent.weapon === "RoyalKnight";
    if (category === "cavalry") return isCavalry;

    const isRanged = ["Short Bow", "Longbow", "Crossbow", "Slinger"].includes(ent.weapon) || 
                    (WEAPONS[ent.weapon] && (WEAPONS[ent.weapon].type === "bow" || WEAPONS[ent.weapon].type === "crossbow"));
    if (category === "ranged") return isRanged;

    if (category === "melee") {
        return !isRanged;
    }
    return true;
};

let lastTabClickTime = 0;
let lastTabClicked = null;

window.handleMultiUnitTabClick = function(e, category) {
    if (e) e.stopPropagation();
    const now = Date.now();
    const isDouble = (lastTabClicked === category && now - lastTabClickTime < 350);
    lastTabClickTime = now;
    lastTabClicked = category;

    if (e && (e.shiftKey || isDouble)) {
        // Isolate this category
        selectedEntities = selectedEntities.filter(ent => isUnitInTypeCategory(ent, category));
        entities.forEach(ent => {
            if (ent.selectionRing) {
                ent.selectionRing.visible = selectedEntities.includes(ent);
            }
        });
        window.activeMultiUnitTab = "all";
        updateSelectionHUD();
        return;
    }

    window.activeMultiUnitTab = category;
    updateSelectionHUD();
};

window.deselectUnitCategory = function(e, category) {
    if (e) e.stopPropagation();
    if (category === "all") {
        selectedEntities = [];
    } else {
        selectedEntities = selectedEntities.filter(ent => !isUnitInTypeCategory(ent, category));
    }
    entities.forEach(ent => {
        if (ent.selectionRing) {
            ent.selectionRing.visible = selectedEntities.includes(ent);
        }
    });
    updateSelectionHUD();
};

window.setAllArmorCheckboxes = function(checked) {
    const ids = ["chk-cloth", "chk-leather", "chk-chain", "chk-plate", "chk-horse"];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.checked = checked;
    });
};

window.cancelPlannedBuilding = function(id, faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "cancel_bp_rep", cancelIds: [id], unrepairIds: [] });
        return;
    }
    const ownerFac = faction || localFaction;
    let ent = getEntityById(id);
    if (ent && ent.type === "tower_tile" && ent.parentId) {
        let parent = getEntityById(ent.parentId);
        if (parent) ent = parent;
    }
    if (ent && ent.isPlanned && ent.faction === ownerFac) {
        triggerDeath(ent, null);
        if (ownerFac === localFaction) {
            selectedEntities = [];
            updateSelectionHUD();
            updateUI();
            showStatusLog("Construction Canceled.");
        }
    }
}
window.undoLastBlueprint = function(faction) {
    if (!faction && window.isPvpCommandMode && window.isPvpCommandMode()) {
        window.PvpCommands.queue({ type: "undo_blueprint" });
        return;
    }
    const ownerFac = faction || localFaction;
    for (let i = entities.length - 1; i >= 0; i--) {
        const e = entities[i];
        if (e.isPlanned && e.faction === ownerFac && (!e.materialProvided || e.materialProvided === 0)) {
            window.cancelPlannedBuilding(e.id, ownerFac);
            return;
        }
    }
    if (ownerFac === localFaction) showStatusLog("No untouched blueprints to undo.");
}
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}
// --- GAME OVER LOGIC ---
function endGame(winner) {
    isGameOver = true;
    gameWinner = winner;
    const screen = document.getElementById("game-over-screen");
    const title = document.getElementById("game-over-title");
    const message = document.getElementById("game-over-message");
    screen.style.display = "flex";
    const enemyName = localFaction === "blue" ? "Red" : "Blue";
    const ownName = localFaction === "blue" ? "Blue" : "Red";
    if (winner === localFaction) {
        title.innerText = "VICTORY!";
        title.style.color = "#2e7d32";
        message.innerText = `The enemy ${enemyName} King has fallen! Your kingdom is victorious.`;
        if (typeof playSfx === "function") playSfx("victory");
    } else {
        title.innerText = "DEFEAT!";
        title.style.color = "#d32f2f";
        message.innerText = `Your ${ownName} King has been slain. The crown falls to the enemy.`;
        if (typeof playSfx === "function") playSfx("defeat");
    }
}
function restartGame() {
    if (window.PvpNetwork) {
        window.PvpNetwork.disconnect();
    }
    entities.forEach(ent => {
        if (ent.mesh) { scene.remove(ent.mesh); disposeHierarchy(ent.mesh); }
        if (ent.repairMarker) { scene.remove(ent.repairMarker); ent.repairMarker = null; }
        if (ent.healthBar) {
            scene.remove(ent.healthBar);
            if (ent.healthBar.material) {
                if (ent.healthBar.material.map) ent.healthBar.material.map.dispose();
                ent.healthBar.material.dispose();
            }
            if (ent.healthTexture) ent.healthTexture.dispose();
        }
    });
    projectiles.forEach(p => {
        if (p.mesh) {
            if (typeof releasePooledProjectile === "function") releasePooledProjectile(p.mesh);
            else { scene.remove(p.mesh); disposeHierarchy(p.mesh); }
        }
    });
    particleEffects.forEach(p => {
        if (p.isFloatingText && p.mesh) {
            p.mesh.visible = false;
            if (p.mesh.userData && p.mesh.userData.floatPool && window.FLOATING_TEXT_POOL) {
                window.FLOATING_TEXT_POOL.push(p.mesh.userData.floatPool);
            }
        } else {
            if (p.mesh) { scene.remove(p.mesh); disposeHierarchy(p.mesh); }
            if (p.parts && Array.isArray(p.parts)) {
                p.parts.forEach(part => {
                    if (part && part.mesh) { scene.remove(part.mesh); disposeHierarchy(part.mesh); }
                });
            }
        }
    });
    entities.length = 0;
    if (typeof resetPerformanceCaches === "function") resetPerformanceCaches();
    projectiles.length = 0;
    particleEffects.length = 0;
    selectedEntities.length = 0;
    soldierTrainingQueue = { "red": [], "blue": [] };
    siegeTrainingQueue = { "red": [], "blue": [] };
    controlGroups = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [], 8: [], 9: [], 0: [] };
    setLocalFaction("red");
    resetFactionStates();
    isDragging = false;
    isGameOver = false;
    gameWinner = null;
    nextEntityId = 1;
    zoomFactor = 1.0;
    isFightMoveQueued = false;
    // Reset game state and timers
    isGameStarted = false;
    globalGameTime = 0;
    simTick = 0;
    gameFrameCount = 0;
    simAccumulator = 0;
    unreachableClearTimer = 3.0;
    window.autoTradeTimer = 0;
    hardBotWaveTimer = 60.0;
    hardBotAiTimer = 10.0;
    if (typeof aiActionTimer !== "undefined") aiActionTimer = 5.0;
    waveReleaseQueue = [];
    cachedWaveTargets = null;
    cancelPlacement();
    if (!GameRNG.isSeedLocked()) {
        GameRNG.newRandomSeed();
    } else {
        GameRNG.resetSimulation();
    }
    if (typeof generateTerrainHeightMap === "function") generateTerrainHeightMap();
    if (typeof buildTerrain === "function") buildTerrain();
    if (typeof spawnResourceDeposits === "function") spawnResourceDeposits();
    growForest();
    window.minimapBgDirty = true;
    buildingGridDirty = true;
    needsPathGridUpdate = true;
    needsRegionGridUpdate = true;
    if (typeof window.syncMapCodeUI === "function") window.syncMapCodeUI();
    
    // Reset UI market tab state
    window.currentMarketTab = "resources";
    window.currentAutoTradeItem = null;

    document.getElementById("game-over-screen").style.display = "none";
    document.getElementById("start-screen").style.display = "flex";
    updateUI();
    updateSelectionHUD();
}


let minimapTerrainCanvas = null;
let minimapBgCanvas = null;

function generateMinimapTerrain(w, h) {
    if (!minimapTerrainCanvas || minimapTerrainCanvas.width !== w || minimapTerrainCanvas.height !== h) {
        minimapTerrainCanvas = document.createElement("canvas");
        minimapTerrainCanvas.width = w;
        minimapTerrainCanvas.height = h;
    }
    const ctx = minimapTerrainCanvas.getContext("2d");
    const imgData = ctx.createImageData(w, h);
    const data = imgData.data;

    const grassR = 76, grassG = 175, grassB = 80;
    const deadR = 210, deadG = 180, deadB = 140;
    const dirtR = 141, dirtG = 110, dirtB = 99;
    const stoneR = 120, stoneG = 144, stoneB = 156;
    
    for (let y = 0; y < h; y++) {
        const worldZ = (y / h) * MAP_HEIGHT - MAP_HALF_H;
        for (let x = 0; x < w; x++) {
            const worldX = (x / w) * MAP_WIDTH - MAP_HALF_W;
            
            const hL = getTerrainHeight(worldX - 1.5, worldZ);
            const hR = getTerrainHeight(worldX + 1.5, worldZ);
            const hU = getTerrainHeight(worldX, worldZ - 1.5);
            const hD = getTerrainHeight(worldX, worldZ + 1.5);
            
            const dhX = hR - hL;
            const dhZ = hD - hU;
            const nlen = Math.sqrt(dhX * dhX + 9.0 + dhZ * dhZ);
            const ny = 3.0 / nlen;
            
            let r, g, b;
            if (ny >= 0.996) {
                r = grassR; g = grassG; b = grassB;
            } else if (ny >= 0.95) {
                const t0 = (ny - 0.95) / (0.996 - 0.95);
                const t2 = t0 * t0;
                const t = t2 * t2;
                r = deadR + (grassR - deadR) * t;
                g = deadG + (grassG - deadG) * t;
                b = deadB + (grassB - deadB) * t;
            } else if (ny >= 0.8) {
                const t = (ny - 0.8) / (0.95 - 0.8);
                r = dirtR + (deadR - dirtR) * t;
                g = dirtG + (deadG - dirtG) * t;
                b = dirtB + (deadB - dirtB) * t;
            } else {
                const t = Math.max(0, (ny - 0.5) / (0.8 - 0.5));
                r = stoneR + (dirtR - stoneR) * t;
                g = stoneG + (dirtG - stoneG) * t;
                b = stoneB + (dirtB - stoneB) * t;
            }
            
            const idx = (y * w + x) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = 255;
        }
    }
    ctx.putImageData(imgData, 0, 0);

    if (typeof resourceDeposits !== "undefined") {
        for (let i = 0; i < resourceDeposits.length; i++) {
            const dep = resourceDeposits[i];
            const cx = ((dep.x + MAP_HALF_W) / MAP_WIDTH) * w;
            const cz = ((dep.z + MAP_HALF_H) / MAP_HEIGHT) * h;
            const rad = (dep.radius / MAP_WIDTH) * w;
            if (dep.type === "fertile") ctx.fillStyle = "rgba(56, 142, 60, 0.6)";
            else if (dep.type === "iron") ctx.fillStyle = "rgba(126, 87, 194, 0.8)";
            else if (dep.type === "stone") ctx.fillStyle = "rgba(120, 144, 156, 0.8)";
            else if (dep.type === "gold") ctx.fillStyle = "rgba(255, 179, 0, 0.8)";
            else ctx.fillStyle = "rgba(200, 200, 200, 0.5)";
            ctx.beginPath();
            ctx.arc(cx, cz, Math.max(1, rad), 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function generateMinimapStatic(ctx, w, h) {
    const treeList = (window.__gameStateCache && window.__gameStateCache.trees) ? window.__gameStateCache.trees : entities;
    ctx.fillStyle = "rgba(34, 139, 34, 0.8)";
    for (let i = 0; i < treeList.length; i++) {
        const e = treeList[i];
        if (e.type === "tree" && e.state !== "dead") {
            const cx = ((e.x + MAP_HALF_W) / MAP_WIDTH) * w;
            const cz = ((e.z + MAP_HALF_H) / MAP_HEIGHT) * h;
            ctx.fillRect(cx - 1, cz - 1, 2, 2);
        }
    }
    const bList = (window.__gameStateCache && window.__gameStateCache.buildings) ? window.__gameStateCache.buildings : entities;
    for (let i = 0; i < bList.length; i++) {
        const e = bList[i];
        if (e.state === "dead" || e.isPlanned || e.type === "tree" || e.baseSpeed > 0 || e.type === "projectile") continue;
        const cx = ((e.x + MAP_HALF_W) / MAP_WIDTH) * w;
        const cz = ((e.z + MAP_HALF_H) / MAP_HEIGHT) * h;
        ctx.fillStyle = e.faction === "red" ? "#aa4444" : (e.faction ? "#4444aa" : "rgba(100, 100, 100, 0.8)");
        const bw = (e.dimX || 2) / MAP_WIDTH * w;
        const bh = (e.dimZ || 2) / MAP_HEIGHT * h;
        ctx.fillRect(cx - bw / 2, cz - bh / 2, bw, bh);
    }
}

function drawMinimap() {
    const canvas = document.getElementById("minimap");
    if (!canvas) return;
    if (typeof syncMinimapCanvasSize === "function") syncMinimapCanvasSize();
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    
    if (!minimapTerrainCanvas || minimapTerrainCanvas.width !== w || minimapTerrainCanvas.height !== h || window.minimapTerrainDirty) {
        generateMinimapTerrain(w, h);
        window.minimapTerrainDirty = false;
        window.minimapBgDirty = true;
    }
    if (!minimapBgCanvas || minimapBgCanvas.width !== w || minimapBgCanvas.height !== h || window.minimapBgDirty) {
        if (!minimapBgCanvas || minimapBgCanvas.width !== w || minimapBgCanvas.height !== h) {
            minimapBgCanvas = document.createElement("canvas");
            minimapBgCanvas.width = w;
            minimapBgCanvas.height = h;
        }
        const bgCtx = minimapBgCanvas.getContext("2d");
        bgCtx.drawImage(minimapTerrainCanvas, 0, 0);
        generateMinimapStatic(bgCtx, w, h);
        window.minimapBgDirty = false;
    }
    
    ctx.drawImage(minimapBgCanvas, 0, 0);
    
    const activeUnits = window.__activeUnits;
    if (activeUnits && activeUnits.length > 0) {
        let activeArcColor = null;
        for (let i = 0; i < activeUnits.length; i++) {
            const e = activeUnits[i];
            if (e.state === "dead" || e.isPlanned || e.type === "tree") continue;
            const cx = ((e.x + MAP_HALF_W) / MAP_WIDTH) * w;
            const cz = ((e.z + MAP_HALF_H) / MAP_HEIGHT) * h;
            const col = e.type === "king" ? "yellow" : (e.faction === "red" ? "#ff4444" : "#4444ff");
            if (activeArcColor !== col) {
                if (activeArcColor !== null) ctx.fill();
                ctx.fillStyle = col;
                ctx.beginPath();
                activeArcColor = col;
            }
            ctx.moveTo(cx + 1.2, cz);
            ctx.arc(cx, cz, 1.2, 0, Math.PI * 2);
        }
        if (activeArcColor !== null) {
            ctx.fill();
        }
    }
    
    if (typeof cameraLookAt !== "undefined") {
        let camX = ((cameraLookAt.x + MAP_HALF_W) / MAP_WIDTH) * w;
        let camZ = ((cameraLookAt.z + MAP_HALF_H) / MAP_HEIGHT) * h;
        
        ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
        ctx.lineWidth = 1;
        let viewW = (80 * (typeof zoomFactor !== "undefined" ? zoomFactor : 1.0)) / MAP_WIDTH * w;
        let viewH = (60 * (typeof zoomFactor !== "undefined" ? zoomFactor : 1.0)) / MAP_HEIGHT * h;
        ctx.strokeRect(camX - viewW/2, camZ - viewH/2, viewW, viewH);
    }
}

