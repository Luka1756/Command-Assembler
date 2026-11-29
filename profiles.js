// @ts-check
import { escapeSnbtString } from './escape.js';

/** @typedef {import('./types').BuildSettings} BuildSettings */
/** @typedef {import('./types').MachinePart} MachinePart */
/** @typedef {import('./types').VersionId} VersionId */
/** @typedef {import('./types').VersionChannel} VersionChannel */

/**
 * A version profile owns everything that differs between Minecraft versions:
 * how the parts of the machine are written and how they are wrapped in the summon.
 * To add a version, add a profile here and a fixture test; nothing else changes.
 *
 * @typedef {object} VersionProfile
 * @property {VersionId} id
 * @property {VersionChannel} channel  'release' for stable versions, 'snapshot' for development builds
 * @property {string} label
 * @property {string} hint
 * @property {string[]} cleanupCommands  commands this profile appends when self-cleaning is on
 * @property {BlockPlacement} placement  how the 3D editor writes block placement for this version
 * @property {(commands: string[], settings: BuildSettings) => MachinePart[]} buildParts
 * @property {(parts: MachinePart[], settings: BuildSettings) => string} render
 */

/**
 * Block placement syntax used by the 3D editor. `pos` arguments are already formatted ("~1 ~ ~2" or "10 64 -3").
 * setblock and fill have the same shape in every release profile listed here; a profile whose syntax
 * differs supplies its own functions.
 * @typedef {object} BlockPlacement
 * @property {(pos: string, block: string) => string} setblock
 * @property {(from: string, to: string, block: string) => string} fill
 * @property {(pos: string, block: string, facing: string, command: string, auto: boolean) => string} commandBlock
 *   one command block: facing state plus Command and auto data. The `{Command:"…",auto:1}` data form matches the
 *   reference cleanup command; the `[facing=…]` state is standard block-state syntax but was not tested in game.
 */

/** @type {BlockPlacement} */
const PLACEMENT = {
  setblock: (pos, block) => `setblock ${pos} ${block}`,
  fill: (from, to, block) => `fill ${from} ${to} ${block}`,
  commandBlock: (pos, block, facing, command, auto) =>
    `setblock ${pos} ${block}[facing=${facing}]{Command:"${escapeSnbtString(command)}"${auto ? ',auto:1' : ''}}`,
};

// Cleanup commands, taken from the reference output for 26.3+ (self-cleaning on).
// The fill depth (-3) is copied from that single sample, not derived.
const CLEANUP_FILL = 'fill ~ ~ ~ ~ ~-3 ~ air';
const CLEANUP_PLACE = `setblock ~ ~1 ~ command_block{Command:"${escapeSnbtString(CLEANUP_FILL)}",auto:1}`;
const CLEANUP_KILL = 'execute align xyz run kill @e[type=command_block_minecart,dy=0]';
const CLEANUP_COMMANDS = [CLEANUP_PLACE, CLEANUP_KILL];

// 1.12 has no `execute align`, writes block data as numbers, and calls the minecart commandblock_minecart.
// `replace` is the old-block handling argument; 1.12 needs it before the NBT of a setblock.
// Source: the WebSim version of this tool (cleanup commands) and the 1.12 setblock syntax. Not tested in-game.
const LEGACY_CLEANUP_PLACE = `setblock ~ ~1 ~ command_block 0 replace {Command:"${escapeSnbtString(CLEANUP_FILL)}",auto:1b}`;
const LEGACY_CLEANUP_KILL = 'kill @e[type=commandblock_minecart,r=2]';
const LEGACY_CLEANUP_COMMANDS = [LEGACY_CLEANUP_PLACE, LEGACY_CLEANUP_KILL];

/** 1.12 command block data values: the facing, plus 8 when conditional (conditional is not written). */
const LEGACY_FACING = /** @type {Record<string, number>} */ ({ down: 0, up: 1, north: 2, south: 3, west: 4, east: 5 });

/** @type {BlockPlacement} */
const LEGACY_PLACEMENT = {
  setblock: (pos, block) => `setblock ${pos} ${block}`,
  fill: (from, to, block) => `fill ${from} ${to} ${block}`,
  commandBlock: (pos, block, facing, command, auto) =>
    `setblock ${pos} ${block} ${LEGACY_FACING[facing] ?? 1} replace {Command:"${escapeSnbtString(command)}"${auto ? ',auto:1b' : ''}}`,
};

/**
 * Writes a block state as SNBT. Three forms exist, depending on the version:
 *
 *  - Compact (26.3 Snapshot 7 and later): `redstone_block` when the block has no properties, otherwise
 *    `{id:redstone_block,properties:{...}}`. In that release `Name` became `id` and `Properties`
 *    became `properties`.
 *  - Object (1.13 to 26.2): `{Name:redstone_block}` or `{Name:...,Properties:{...}}`.
 *    The compact string form is not accepted there.
 *  - Plain (1.12): the block id alone, under a `Block` key; block data is not written.
 *
 * Property values are written as strings, as block states store them. The machine's blocks
 * (redstone_block, activator_rail) are used in their default state, so no properties are emitted today.
 * @callback BlockStateWriter
 * @param {string} name  block id without the namespace, e.g. "redstone_block"
 * @param {Record<string, string>} [properties]
 * @returns {string}
 */

/** @param {Record<string, string> | undefined} properties */
const propertyList = (properties) =>
  Object.entries(properties ?? {})
    .map(([key, value]) => `${key}:"${escapeSnbtString(value)}"`)
    .join(',');

/** @type {BlockStateWriter} */
export const compactBlockState = (name, properties) => {
  const list = propertyList(properties);
  return list === '' ? name : `{id:${name},properties:{${list}}}`;
};

/** @type {BlockStateWriter} */
export const objectBlockState = (name, properties) => {
  const list = propertyList(properties);
  return list === '' ? `{Name:${name}}` : `{Name:${name},Properties:{${list}}}`;
};

/** @type {BlockStateWriter} */
const plainBlockState = (name) => name;

/**
 * @typedef {object} MachineInfo
 * @property {VersionId} id
 * @property {VersionChannel} channel
 * @property {string} label
 * @property {string} hint
 * @property {BlockStateWriter} blockState
 * @property {string} [stateKey]  the falling block's block field: `BlockState` (default) or `Block` (1.12)
 * @property {string} [minecartId]  `command_block_minecart` (default) or `commandblock_minecart` (1.12)
 * @property {boolean} [time]  write `Time:1` on the falling blocks (every version before 26.3)
 * @property {string[]} [cleanupCommands]
 * @property {BlockPlacement} [placement]
 */

/**
 * The machine: a redstone-block falling block carrying an activator rail and one command block
 * minecart per command. Profiles are created from here so they cannot drift apart by accident.
 * Entity ids stay `id:` in every version; only the block state, minecart name, Time and cleanup change.
 * @param {MachineInfo} info
 * @returns {VersionProfile}
 */
function machineProfile({
  id,
  channel,
  label,
  hint,
  blockState,
  stateKey = 'BlockState',
  minecartId = 'command_block_minecart',
  time = false,
  cleanupCommands = CLEANUP_COMMANDS,
  placement = PLACEMENT,
}) {
  const timeTag = time ? ',Time:1' : '';
  /** @param {string} command */
  const minecart = (command) => `{id:${minecartId},Command:"${escapeSnbtString(command)}"}`;
  return {
    id,
    channel,
    label,
    hint,
    cleanupCommands,
    placement,

    buildParts(commands, settings) {
      /** @type {MachinePart[]} */
      const parts = [{ kind: 'rail', snbt: `{id:falling_block,${stateKey}:${blockState('activator_rail')}${timeTag}}` }];
      for (const command of commands) parts.push({ kind: 'command', snbt: minecart(command) });
      if (settings.selfCleaning) {
        for (const command of cleanupCommands) parts.push({ kind: 'cleanup', snbt: minecart(command) });
      }
      return parts;
    },

    render(parts, settings) {
      const y = settings.spawnHeight === 0 ? '~' : `~${settings.spawnHeight}`;
      const passengers = parts.map((part) => part.snbt).join(',');
      return `summon falling_block ~ ${y} ~ {${stateKey}:${blockState('redstone_block')}${timeTag},Passengers:[${passengers}]}`;
    },
  };
}

/** The 1.13 to 26.2 machine: BlockState objects and Time:1. */
const objectStateProfile = (/** @type {Pick<MachineInfo, 'id' | 'label'>} */ { id, label }) =>
  machineProfile({
    id,
    channel: 'release',
    label,
    hint: 'Uses BlockState objects ({Name:…}) and Time:1',
    blockState: objectBlockState,
    time: true,
  });

/** The 26.3+ machine, written with compact BlockState syntax (BlockState:redstone_block). */
const compactBlockStateProfile = (/** @type {Omit<MachineInfo, 'blockState'>} */ info) =>
  machineProfile({ ...info, blockState: compactBlockState });

/** @type {Record<VersionId, VersionProfile>} */
export const PROFILES = {
  '26.3+': compactBlockStateProfile({
    id: '26.3+',
    channel: 'release',
    label: '26.3+',
    hint: 'Uses compact BlockState syntax',
  }),

  // The ranges below come from the WebSim version of this tool. It writes the same machine for all of
  // 1.13 to 26.2: BlockState objects with Name, and Time:1 (26.3 dropped the need for it). The object form
  // (Name / Properties) is confirmed by the 26.3 Snapshot 7 notes, which renamed those fields. The ranges are
  // kept separate so the picker matches the versions people know. None of them is tested in-game here.
  '1.21.5-26.2': objectStateProfile({ id: '1.21.5-26.2', label: '1.21.5–26.2' }),
  '1.20-1.21.4': objectStateProfile({ id: '1.20-1.21.4', label: '1.20–1.21.4' }),
  '1.19-1.19.4': objectStateProfile({ id: '1.19-1.19.4', label: '1.19–1.19.4' }),
  '1.13-1.18.2': objectStateProfile({ id: '1.13-1.18.2', label: '1.13–1.18.2' }),

  '1.12-1.12.2': machineProfile({
    id: '1.12-1.12.2',
    channel: 'release',
    label: '1.12–1.12.2',
    hint: 'Uses the 1.12 names (commandblock_minecart, Block) and numeric block data. Not tested in game.',
    blockState: plainBlockState,
    stateKey: 'Block',
    minecartId: 'commandblock_minecart',
    time: true,
    cleanupCommands: LEGACY_CLEANUP_COMMANDS,
    placement: LEGACY_PLACEMENT,
  }),

  // Launcher id verified as "26.4-snapshot-4" (minecraft.net and minecraft.wiki, 2026-10-13).
  // Neither source lists a change to summon, falling_block, command_block_minecart or
  // SNBT in any 26.4 snapshot, so the 26.3+ syntax is reused. Not tested in-game.
  '26.4-snapshot-4': compactBlockStateProfile({
    id: '26.4-snapshot-4',
    channel: 'snapshot',
    label: '26.4 Snapshot 4',
    hint: 'Snapshot (26.4-snapshot-4). Its notes list no changes to this syntax; snapshots can change before release.',
  }),
};

export const PROFILE_LIST = Object.values(PROFILES);

/** Display groups for the version selector, in order. Stable releases come before snapshots. */
export const CHANNELS = /** @type {const} */ ([
  { id: 'release', label: 'Release' },
  { id: 'snapshot', label: 'Snapshot' },
]);

/** Every command any profile appends for self-cleaning (used to recognise them when reading). */
export const KNOWN_CLEANUP_COMMANDS = new Set(PROFILE_LIST.flatMap((profile) => profile.cleanupCommands));
