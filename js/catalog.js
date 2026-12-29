// Turns block definitions into the records the page works with, and joins vanilla blocks with the mods that are on.
import { cellsOf } from './orient.js';
import { iconPath } from './pictures.js';
export const CATEGORIES = {
  'Light armor': '#9aa3ad', 'Heavy armor': '#5d6670', 'Windows': '#7cc4e8', 'Control': '#3f8fe0', 'Automation': '#3fb7c9', 'Thrusters': '#e8752c', 'Power': '#e3b71c',
  'Gas and production': '#8a62d6', 'Cargo and conveyors': '#2fa58b', 'Tools': '#d2453f', 'Weapons': '#b03a2e', 'Moving parts': '#c07b3c', 'Doors': '#6f9a4d',
  'Living quarters': '#c98fb5', 'Lights': '#ffe9a8', 'Signs and screens': '#5a78b8', 'Structure': '#c9cdd2',
};
const TYPES = {
  'Control': 'Cockpit RemoteControl Gyro CameraBlock RadioAntenna LaserAntenna Beacon OreDetector GravityGenerator GravityGeneratorSphere VirtualMass SpaceBall JumpDrive',
  'Automation': 'BasicMissionBlock BroadcastController ButtonPanel DefensiveCombatBlock EventControllerBlock FlightMovementBlock MyProgrammableBlock OffensiveCombatBlock PathRecorderBlock Projector SensorBlock SoundBlock TerminalBlock TimerBlock TransponderBlock TurretControlBlock EmotionControllerBlock',
  'Thrusters': 'Thrust', 'Power': 'Reactor BatteryBlock SolarPanel HydrogenEngine WindTurbine',
  'Gas and production': 'OxygenGenerator OxygenTank OxygenFarm AirVent Refinery Assembler SurvivalKit UpgradeModule',
  'Cargo and conveyors': 'CargoContainer Conveyor ConveyorConnector ConveyorSorter ShipConnector Collector',
  'Tools': 'Drill ShipGrinder ShipWelder', 'Weapons': 'InteriorTurret LargeGatlingTurret LargeMissileTurret SmallGatlingGun SmallMissileLauncher SmallMissileLauncherReload Warhead Decoy TargetDummyBlock',
  'Moving parts': 'ExtendedPistonBase PistonBase PistonTop MotorStator MotorRotor MotorAdvancedStator MotorAdvancedRotor MotorSuspension Wheel LandingGear MergeBlock Parachute',
  'Doors': 'Door AdvancedDoor AirtightHangarDoor AirtightSlideDoor', 'Living quarters': 'MedicalRoom CryoChamber Kitchen Planter StoreBlock ContractBlock SafeZoneBlock VendingMachine Jukebox',
  'Lights': 'InteriorLight ReflectorLight', 'Signs and screens': 'TextPanel LCDPanelsBlock', 'Structure': 'Passage Ladder2',
};
const BY_TYPE = Object.fromEntries(Object.entries(TYPES).flatMap(([c, t]) => t.split(' ').map(x => [x, c])));

export function categoryOf(def, name = '') {
  if (def.topology === 'StandaloneBox') return 'Structure';
  if (def.topology) return /heavy/i.test(def.subtype) ? 'Heavy armor' : 'Light armor';
  const s = `${def.subtype} ${name}`;
  if (def.type === 'CubeBlock') {
    if (/window/i.test(s)) return 'Windows';
    if (/symbol|sign|poster|decal|banner/i.test(s)) return 'Signs and screens';
    if (/conveyor/i.test(s)) return 'Cargo and conveyors';
    if (/^(Small)?Armor(Center|Corner|InvCorner|Side)$/.test(def.subtype)) return 'Structure';
    if (/armor/i.test(s)) return /heavy|_HA_/i.test(s) ? 'Heavy armor' : 'Light armor';
    if (/plushie|statue/i.test(s)) return 'Living quarters';
    return 'Structure';
  }
  if (def.type === 'FunctionalBlock') return /farm/i.test(s) ? 'Gas and production' : /SeparationCharge/i.test(s) ? 'Moving parts' : /emitter/i.test(s) ? 'Control' : 'Living quarters';
  return Object.hasOwn(BY_TYPE, def.type) ? BY_TYPE[def.type] : 'Structure';
}

// Names come as plain text, as a text key, or as {LOC:key}.
export function resolveName(key, subtype, ...texts) {
  const raw = String(key ?? '').trim(), k = /^\{LOC:(.+)\}$/i.exec(raw)?.[1].trim() ?? raw;
  for (const t of texts) if (Object.hasOwn(t, k) && t[k].trim()) return t[k].trim();
  if (k && k === raw && !/^(DisplayName|Description)_/i.test(k)) return k;
  return (subtype || k.replace(/^DisplayName_/i, '')).replace(/[_\s]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim() || 'Unnamed block';
}

export const modelPath = p => p?.replace(/[\\/]+/g, '/').toLowerCase();
const MOVING = /^(MotorStator|MotorAdvancedStator|MotorSuspension|ExtendedPistonBase|PistonBase)$/;
export const needsHead = b => MOVING.test(b.type);
// A block the page can work with: whole, sensible size.
export const usable = d => d.size.every(n => Number.isInteger(n) && n > 0) && d.size[0] * d.size[1] * d.size[2] <= 50000;

export function toBlock(def, { texts, components, corners, facts }) {
  const { nameKey, public: _p, dlc: _d, model, icons = [], ...keep } = def, name = resolveName(nameKey, def.subtype, ...texts);
  return {
    ...keep, name, category: categoryOf(def, name), ...(model && { model: modelPath(model) }), icons: icons.map(iconPath), corners, ...facts,
    mass: Math.round(def.components.reduce((t, [c, n]) => t + n * (components[c]?.mass || 0), 0) * 100) / 100,
  };
}

// Mods in list order, later ones winning. A clash is a block that two of them define.
export function buildCatalog(vanilla, mods) {
  const catalog = new Map(vanilla.map(b => [b.key, b])), by = new Map();
  for (const m of mods) for (const b of m.blocks) { catalog.set(b.key, b); if (!by.has(b.key)) by.set(b.key, []); by.get(b.key).push(m.id); }
  return { catalog, clashes: [...by].filter(([, ids]) => ids.length > 1).map(([key, ids]) => ({ key, mods: ids })) };
}
const sameBody = (a, b) => a.grid === b.grid && String(a.size) === String(b.size);
// Whether a design needs the mod itself: not for a vanilla block that the mod only changes the look or cost of.
export const needsMod = (def, vanilla) => !!def.mod && !(vanilla.has(def.key) && sameBody(vanilla.get(def.key), def));
export const modsNeeded = (design, vanilla) => [...new Set([...design.blocks.values()].filter(b => needsMod(b.def, vanilla)).map(b => b.def.mod))];

// What switching to another set of blocks does to a design: the blocks that go, how many more no longer fit, and
// whether undo has to start over. It must when a block changes size, or when no mod can bring an old block back.
export function planSwitch(design, catalog, mods) {
  const placed = [...design.blocks.values()], known = [...design.known().values()], gone = placed.filter(b => !catalog.has(b.def.key));
  const resized = d => catalog.has(d.key) && !sameBody(catalog.get(d.key), d), lost = d => { const m = !catalog.has(d.key) && mods.find(x => x.id === d.mod); return !!m && !m.blocks.some(b => b.key === d.key); };
  let squeezed = 0;
  if (placed.some(b => resized(b.def))) {
    const taken = new Set();
    for (const b of placed.sort((a, c) => a.id - c.id)) {
      const def = catalog.get(b.def.key); if (!def) continue;
      const cells = def.grid === design.grid ? cellsOf(b.min, def.size, b).map(String) : null;
      if (!cells || cells.some(c => taken.has(c))) squeezed++; else for (const c of cells) taken.add(c);
    }
  }
  return { gone, squeezed, final: known.some(d => resized(d) || lost(d)) };
}
