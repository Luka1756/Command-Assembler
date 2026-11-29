// @ts-check

/**
 * Binary NBT: decode a Minecraft `.nbt` file, write a tag back out as SNBT, and read a structure file's blocks.
 *
 * Supported: the structure files saved by a structure block (`palette` or `palettes`, and `blocks`), gzip or raw.
 * Not supported: Sponge `.schem`, Litematica `.litematic`, Bedrock `.mcstructure`, and world or chunk files.
 */

/**
 * A decoded tag. `type` is the NBT tag id: 1 byte, 2 short, 3 int, 4 long, 5 float, 6 double, 7 byte array,
 * 8 string, 9 list, 10 compound, 11 int array, 12 long array.
 * `value` is a number (1 to 3, 5, 6), a bigint (4), a string (8), a number[] (7, 11), a bigint[] (12),
 * a Tag[] (9, each element of tag type `itemType`) or a Map of name to Tag (10).
 * @typedef {{ type: number, value: any, itemType?: number }} Tag
 */

/** Longest `.nbt` file accepted, and the longest it may be once decompressed. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_INFLATED_BYTES = 64 * 1024 * 1024;
/** Most blocks a structure may hold for it to be turned into commands. */
export const MAX_STRUCTURE_BLOCKS = 20_000;

const MAX_DEPTH = 128;

/**
 * Decode raw (already decompressed) binary NBT.
 * @param {ArrayBuffer} buffer
 * @returns {{ name: string, root: Tag }}
 */
export function decodeNbt(buffer) {
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');
  let offset = 0;

  /** @param {number} length */
  const need = (length) => {
    if (length < 0 || offset + length > view.byteLength) throw new Error('The .nbt file is incomplete or damaged.');
  };
  const u8 = () => {
    need(1);
    return view.getUint8(offset++);
  };
  const u16 = () => {
    need(2);
    const value = view.getUint16(offset);
    offset += 2;
    return value;
  };
  const string = () => {
    const length = u16();
    need(length);
    const value = decoder.decode(new Uint8Array(buffer, offset, length));
    offset += length;
    return value;
  };
  /** @param {number} elementSize */
  const arrayLength = (elementSize) => {
    need(4);
    const length = view.getInt32(offset);
    offset += 4;
    if (length < 0) throw new Error('The .nbt file has an array with a negative length.');
    need(length * elementSize);
    return length;
  };

  /**
   * @param {number} type
   * @param {number} depth
   * @returns {Tag}
   */
  function payload(type, depth) {
    if (depth > MAX_DEPTH) throw new Error('The .nbt file is nested too deeply.');
    switch (type) {
      case 1:
        need(1);
        return { type, value: view.getInt8(offset++) };
      case 2:
        need(2);
        offset += 2;
        return { type, value: view.getInt16(offset - 2) };
      case 3:
        need(4);
        offset += 4;
        return { type, value: view.getInt32(offset - 4) };
      case 4:
        need(8);
        offset += 8;
        return { type, value: view.getBigInt64(offset - 8) };
      case 5:
        need(4);
        offset += 4;
        return { type, value: view.getFloat32(offset - 4) };
      case 6:
        need(8);
        offset += 8;
        return { type, value: view.getFloat64(offset - 8) };
      case 7: {
        const length = arrayLength(1);
        const value = Array.from(new Int8Array(buffer, offset, length));
        offset += length;
        return { type, value };
      }
      case 8:
        return { type, value: string() };
      case 9: {
        const itemType = u8();
        need(4);
        const length = view.getInt32(offset);
        offset += 4;
        if (length < 0) throw new Error('The .nbt file has a list with a negative length.');
        // Every element takes at least one byte, except the elements of an empty "end" list.
        if (itemType === 0 ? length > 0 : length > view.byteLength - offset) throw new Error('The .nbt file is incomplete or damaged.');
        /** @type {Tag[]} */
        const items = [];
        for (let i = 0; i < length; i++) items.push(payload(itemType, depth + 1));
        return { type, itemType, value: items };
      }
      case 10: {
        /** @type {Map<string, Tag>} */
        const value = new Map();
        for (;;) {
          const childType = u8();
          if (childType === 0) break;
          const name = string();
          value.set(name, payload(childType, depth + 1));
        }
        return { type, value };
      }
      case 11: {
        const length = arrayLength(4);
        const value = [];
        for (let i = 0; i < length; i++) {
          value.push(view.getInt32(offset));
          offset += 4;
        }
        return { type, value };
      }
      case 12: {
        const length = arrayLength(8);
        const value = [];
        for (let i = 0; i < length; i++) {
          value.push(view.getBigInt64(offset));
          offset += 8;
        }
        return { type, value };
      }
      default:
        throw new Error(`The .nbt file has an unknown tag type (${type}).`);
    }
  }

  const rootType = u8();
  if (rootType !== 10) throw new Error('This is not a Minecraft .nbt file (it does not start with a compound).');
  const name = string();
  return { name, root: payload(10, 0) };
}

/**
 * @param {ArrayBuffer} buffer
 * @param {'gzip' | 'deflate'} format
 * @returns {Promise<ArrayBuffer>}
 */
async function inflate(buffer, format) {
  const reader = new Blob([buffer]).stream().pipeThrough(new DecompressionStream(format)).getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_INFLATED_BYTES) {
      await reader.cancel();
      throw new Error('The .nbt file is too large once decompressed.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out.buffer;
}

/**
 * Read a `.nbt` file: gzip (what Minecraft writes), zlib, or raw NBT.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{ name: string, root: Tag }>}
 */
export async function readNbtFile(buffer) {
  if (buffer.byteLength === 0) throw new Error('The file is empty.');
  if (buffer.byteLength > MAX_FILE_BYTES) throw new Error('The file is larger than 8 MB, which is more than this tool reads.');
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot decompress .nbt files.');
  const first = new Uint8Array(buffer)[0];
  if (first === 0x0a) return decodeNbt(buffer);
  const gzip = first === 0x1f && new Uint8Array(buffer)[1] === 0x8b;
  try {
    return decodeNbt(await inflate(buffer, gzip ? 'gzip' : 'deflate'));
  } catch (error) {
    if (error instanceof Error && /too large|incomplete|damaged|not a Minecraft|unknown tag|nested too/.test(error.message)) throw error;
    throw new Error('This does not look like a Minecraft .nbt file.');
  }
}

// ---------- SNBT ----------

/**
 * Shortest text that reads back as the same 32-bit float.
 * @param {number} value
 */
function floatText(value) {
  if (!Number.isFinite(value)) return '0';
  for (let digits = 1; digits <= 9; digits++) {
    const text = String(Number(value.toPrecision(digits)));
    if (Math.fround(Number(text)) === value) return text;
  }
  return String(value);
}

/** @param {string} key */
const keyText = (key) => (/^[A-Za-z0-9._+-]+$/.test(key) ? key : JSON.stringify(key));

/**
 * Write a tag as SNBT, with the type suffixes (1b, 2s, 3L, 1.5f, 2.5d) a command needs.
 * @param {Tag} tag
 * @param {{ skipKeys?: ReadonlySet<string> }} [options]  keys to leave out of the outermost compound
 * @returns {string}
 */
export function toSnbt(tag, options = {}) {
  switch (tag.type) {
    case 1:
      return `${tag.value}b`;
    case 2:
      return `${tag.value}s`;
    case 3:
      return String(tag.value);
    case 4:
      return `${tag.value}L`;
    case 5:
      return `${floatText(tag.value)}f`;
    case 6:
      return Number.isFinite(tag.value) ? `${tag.value}d` : '0d';
    case 7:
      return `[B;${tag.value.map((/** @type {number} */ n) => `${n}b`).join(',')}]`;
    case 8:
      return JSON.stringify(tag.value);
    case 9:
      return `[${tag.value.map((/** @type {Tag} */ item) => toSnbt(item)).join(',')}]`;
    case 10: {
      const parts = [];
      for (const [key, child] of tag.value) {
        if (options.skipKeys?.has(key)) continue;
        parts.push(`${keyText(key)}:${toSnbt(child)}`);
      }
      return `{${parts.join(',')}}`;
    }
    case 11:
      return `[I;${tag.value.join(',')}]`;
    case 12:
      return `[L;${tag.value.map((/** @type {bigint} */ n) => `${n}L`).join(',')}]`;
    default:
      return '0';
  }
}

// ---------- structure files ----------

/**
 * @typedef {object} StructureBlock
 * @property {[number, number, number]} pos  offset from the structure's origin
 * @property {string} name  namespaced block id, e.g. minecraft:chain_command_block
 * @property {Record<string, string>} properties  block state, e.g. { facing: 'up', conditional: 'false' }
 * @property {string | null} nbt  the block entity data as SNBT, without id / x / y / z; null when there is none
 * @property {string | null} command  the Command text of a command block
 * @property {boolean | null} auto  the `auto` flag of a command block
 */

/** @param {Tag | undefined} tag */
const asCompound = (tag) => (tag?.type === 10 ? /** @type {Map<string, Tag>} */ (tag.value) : null);
/** @param {Tag | undefined} tag */
const asList = (tag) => (tag?.type === 9 ? /** @type {Tag[]} */ (tag.value) : null);

const ENTITY_KEYS = new Set(['id', 'x', 'y', 'z']);

/**
 * Read the blocks of a structure file's root compound.
 * @param {Tag} root
 * @returns {{ ok: true, blocks: StructureBlock[], size: number[] | null } | { ok: false, error: string }}
 */
export function readStructure(root) {
  const top = asCompound(root);
  const blocksList = asList(top?.get('blocks'));
  const palettes = asList(top?.get('palettes'));
  const palette = asList(top?.get('palette')) ?? asList(palettes?.[0]);
  if (!top || !blocksList || !palette) {
    return {
      ok: false,
      error: 'This is not a structure file saved by a structure block (it has no palette and blocks). Sponge .schem, Litematica and Bedrock files are not supported.',
    };
  }
  if (blocksList.length > MAX_STRUCTURE_BLOCKS) {
    return { ok: false, error: `This structure has ${blocksList.length.toLocaleString('en-US')} blocks, over the ${MAX_STRUCTURE_BLOCKS.toLocaleString('en-US')} that can be turned into commands.` };
  }

  /** @type {{ name: string, properties: Record<string, string> }[]} */
  const states = palette.map((entry) => {
    const compound = asCompound(entry);
    const name = compound?.get('Name');
    /** @type {Record<string, string>} */
    const properties = {};
    const props = asCompound(compound?.get('Properties'));
    if (props) for (const [key, tag] of props) if (tag.type === 8) properties[key] = tag.value;
    return { name: name?.type === 8 ? name.value : '', properties };
  });

  /** @type {StructureBlock[]} */
  const blocks = [];
  for (const entry of blocksList) {
    const block = asCompound(entry);
    const stateTag = block?.get('state');
    const posList = asList(block?.get('pos'));
    const state = stateTag && stateTag.type === 3 ? states[stateTag.value] : undefined;
    if (!block || !state || !state.name || !/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/i.test(state.name)) continue;
    if (!posList || posList.length !== 3 || posList.some((tag) => tag.type !== 3)) continue;

    const data = asCompound(block.get('nbt'));
    const command = data?.get('Command');
    const auto = data?.get('auto');
    const nbt = data && block.get('nbt') ? toSnbt(/** @type {Tag} */ (block.get('nbt')), { skipKeys: ENTITY_KEYS }) : null;
    blocks.push({
      pos: /** @type {[number, number, number]} */ (posList.map((tag) => tag.value)),
      name: state.name.includes(':') ? state.name : `minecraft:${state.name}`,
      properties: state.properties,
      nbt: nbt && nbt !== '{}' ? nbt : null,
      command: command?.type === 8 ? command.value : null,
      auto: auto && (auto.type === 1 || auto.type === 3) ? auto.value !== 0 : null,
    });
  }
  if (blocks.length === 0) return { ok: false, error: 'No blocks were found in this structure.' };

  const sizeList = asList(top.get('size'));
  const size = sizeList && sizeList.length === 3 ? sizeList.map((tag) => Number(tag.value)) : null;
  return { ok: true, blocks, size };
}
