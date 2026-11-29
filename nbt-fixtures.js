// @ts-check
// Test helper: writes binary NBT, so tests can use real files rather than trusting the decoder with its own output.

const encoder = new TextEncoder();

/** @typedef {{ type: number, bytes: number[] }} Out */

/** @param {number} n */
const u16 = (n) => [(n >> 8) & 255, n & 255];
/** @param {number} n */
const i32 = (n) => [(n >> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
/** @param {string} s */
const str = (s) => {
  const bytes = Array.from(encoder.encode(s));
  return [...u16(bytes.length), ...bytes];
};
/**
 * @param {number} size
 * @param {(view: DataView) => void} fill
 */
const raw = (size, fill) => {
  const view = new DataView(new ArrayBuffer(size));
  fill(view);
  return Array.from(new Uint8Array(view.buffer));
};

export const byte = (/** @type {number} */ v) => ({ type: 1, bytes: [v & 255] });
export const short = (/** @type {number} */ v) => ({ type: 2, bytes: u16(v) });
export const int = (/** @type {number} */ v) => ({ type: 3, bytes: i32(v) });
export const long = (/** @type {bigint} */ v) => ({ type: 4, bytes: raw(8, (d) => d.setBigInt64(0, v)) });
export const float = (/** @type {number} */ v) => ({ type: 5, bytes: raw(4, (d) => d.setFloat32(0, v)) });
export const double = (/** @type {number} */ v) => ({ type: 6, bytes: raw(8, (d) => d.setFloat64(0, v)) });
export const string = (/** @type {string} */ v) => ({ type: 8, bytes: str(v) });
export const byteArray = (/** @type {number[]} */ v) => ({ type: 7, bytes: [...i32(v.length), ...v.map((n) => n & 255)] });
export const intArray = (/** @type {number[]} */ v) => ({ type: 11, bytes: [...i32(v.length), ...v.flatMap(i32)] });
export const longArray = (/** @type {bigint[]} */ v) => ({ type: 12, bytes: [...i32(v.length), ...v.flatMap((n) => raw(8, (d) => d.setBigInt64(0, n)))] });
/** @param {number} itemType @param {Out[]} items */
export const list = (itemType, items) => ({ type: 9, bytes: [itemType, ...i32(items.length), ...items.flatMap((item) => item.bytes)] });
/** @param {[string, Out][]} entries */
export const compound = (entries) => ({
  type: 10,
  bytes: [...entries.flatMap(([name, tag]) => [tag.type, ...str(name), ...tag.bytes]), 0],
});

/**
 * A whole file: root compound with a name.
 * @param {Out} root
 * @param {string} [name]
 * @returns {ArrayBuffer}
 */
export function file(root, name = '') {
  return new Uint8Array([root.type, ...str(name), ...root.bytes]).buffer;
}

/**
 * A structure-block file.
 * @param {{ palette: { name: string, properties?: Record<string, string> }[], blocks: { state: number, pos: [number, number, number], nbt?: Out }[], size?: [number, number, number] }} spec
 */
export function structure({ palette, blocks, size = [4, 4, 4] }) {
  return file(
    compound([
      ['size', list(3, size.map(int))],
      [
        'palette',
        list(
          10,
          palette.map((p) =>
            compound([
              ['Name', string(p.name)],
              ...(p.properties ? [/** @type {[string, Out]} */ (['Properties', compound(Object.entries(p.properties).map(([k, v]) => /** @type {[string, Out]} */ ([k, string(v)])))])] : []),
            ]),
          ),
        ),
      ],
      [
        'blocks',
        list(
          10,
          blocks.map((b) =>
            compound([
              ['state', int(b.state)],
              ['pos', list(3, b.pos.map(int))],
              ...(b.nbt ? [/** @type {[string, Out]} */ (['nbt', b.nbt])] : []),
            ]),
          ),
        ),
      ],
      ['DataVersion', int(4000)],
    ]),
  );
}

/** Command block entity data as a structure stores it. */
export const commandBlockData = (/** @type {string} */ command, /** @type {boolean} */ auto) =>
  compound([
    ['id', string('minecraft:command_block')],
    ['Command', string(command)],
    ['auto', byte(auto ? 1 : 0)],
    ['x', int(0)],
    ['y', int(0)],
    ['z', int(0)],
  ]);
