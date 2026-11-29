// @ts-check

/**
 * BlockState updater: rewrites the BlockState NBT in pasted commands between the 26.2 and 26.3 forms.
 *
 * 26.3 Snapshot 7 renamed the fields of a block state (`Name` -> `id`, `Properties` -> `properties`) and
 * added a compact form that names a block's default state directly (`BlockState:redstone_block`).
 *
 *   26.2:  BlockState:{Name:redstone_block}      BlockState:{Name:oak_stairs,Properties:{facing:"north"}}
 *   26.3:  BlockState:{id:redstone_block}  or  BlockState:redstone_block
 *
 * Only the keys of a `BlockState:{…}` compound are renamed, never other NBT. Going to 26.2, a compact
 * `BlockState:<block>` is also written out as `{Name:<block>}`, because 26.2 does not accept the compact form.
 *
 * Nested layers are updated too. A one-command that summons another one-command carries that command as an escaped
 * string, so a `BlockState:{…}` can sit inside a `Command:"…"` string. It is found there as well, with its keys
 * and quotes written the way they already are (escaped quotes stay escaped).
 */

/** @typedef {'26.2' | '26.3'} UpdaterVersion */

/** @type {readonly { id: UpdaterVersion, label: string }[]} */
export const UPDATER_VERSIONS = [
  { id: '26.2', label: '26.2 · Name / Properties' },
  { id: '26.3', label: '26.3 · id / properties' },
];

/** @type {Record<UpdaterVersion, Record<string, string>>} keys to rename when converting FROM that version */
const RENAMES_FROM = {
  '26.2': { Name: 'id', Properties: 'properties' },
  '26.3': { id: 'Name', properties: 'Properties' },
};

const WORD_START = /[A-Za-z_]/;
const WORD_CHAR = /[A-Za-z0-9_]/;
const SPACE = /\s/;
/** A block id as it is written unquoted in SNBT. */
const BARE_BLOCK_ID = /^[A-Za-z0-9_.:/-]+/;
/** A quoted block id; the quote may be escaped (nested layers), so backslashes are allowed before each quote. */
const QUOTED_BLOCK_ID = /^(\\*)(["'])[A-Za-z0-9_.:/-]+\1\2/;

/**
 * @param {string} text
 * @param {number} from
 */
function skipSpace(text, from) {
  let i = from;
  while (i < text.length && SPACE.test(text[i])) i++;
  return i;
}

/**
 * Index of the `}` that closes the `{` at `open`, or -1. Block states hold no braces inside strings,
 * so braces are counted as they are; that also works inside an escaped nested layer.
 * @param {string} text
 * @param {number} open
 */
function findCompoundEnd(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

/**
 * @typedef {object} Edit
 * @property {number} start
 * @property {number} end
 * @property {string} replacement
 * @property {'rename' | 'expand'} kind
 */

/**
 * Rename the keys that sit directly inside the compound at [open, close].
 * @param {string} text
 * @param {number} open
 * @param {number} close
 * @param {Record<string, string>} renames
 * @returns {Edit[]}
 */
function keyEdits(text, open, close, renames) {
  /** @type {Edit[]} */
  const edits = [];
  let i = open + 1;
  while (i < close) {
    // Skip separators and any quote (with its escaping backslashes) that opens a key.
    while (i < close && (SPACE.test(text[i]) || text[i] === ',')) i++;
    while (i < close && (text[i] === '\\' || text[i] === '"' || text[i] === "'")) i++;
    const keyStart = i;
    if (i < close && WORD_START.test(text[i])) {
      i++;
      while (i < close && WORD_CHAR.test(text[i])) i++;
    }
    const key = text.slice(keyStart, i);
    let afterKey = i;
    while (afterKey < close && (text[afterKey] === '\\' || text[afterKey] === '"' || text[afterKey] === "'")) afterKey++;
    afterKey = skipSpace(text, afterKey);
    if (key === '' || text[afterKey] !== ':') {
      // Not a key: step over this character so the loop always makes progress.
      i = Math.max(i, keyStart + 1);
      continue;
    }
    if (Object.hasOwn(renames, key)) edits.push({ start: keyStart, end: keyStart + key.length, replacement: renames[key], kind: 'rename' });

    // Skip the value: up to the next comma that is not inside {} or [].
    i = afterKey + 1;
    let depth = 0;
    while (i < close) {
      const ch = text[i];
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') depth--;
      else if (ch === ',' && depth === 0) break;
      i++;
    }
  }
  return edits;
}

/**
 * @typedef {object} UpdateResult
 * @property {string} text  the converted text
 * @property {number} renamed  block-state keys renamed
 * @property {number} expanded  compact block states written out as {Name:…} (only when going to 26.2)
 */

/**
 * Convert the BlockState NBT in `text` from one version's form to the other's.
 * Nothing else in the text is changed. Converting a version to itself returns the text as it is.
 * @param {string} text
 * @param {UpdaterVersion} from
 * @param {UpdaterVersion} to
 * @returns {UpdateResult}
 */
export function updateBlockStates(text, from, to) {
  if (from === to) return { text, renamed: 0, expanded: 0 };
  const renames = RENAMES_FROM[from];
  /** @type {Edit[]} */
  const edits = [];

  for (let i = 0; i < text.length; ) {
    if (!(WORD_START.test(text[i]) && (i === 0 || !WORD_CHAR.test(text[i - 1])))) {
      i++;
      continue;
    }
    let end = i + 1;
    while (end < text.length && WORD_CHAR.test(text[end])) end++;
    if (text.slice(i, end) !== 'BlockState') {
      i = end;
      continue;
    }

    // BlockState, an optional closing quote (a quoted key), then ':' and the value.
    let cursor = end;
    while (cursor < text.length && (text[cursor] === '\\' || text[cursor] === '"' || text[cursor] === "'")) cursor++;
    cursor = skipSpace(text, cursor);
    if (text[cursor] !== ':') {
      i = end;
      continue;
    }
    cursor = skipSpace(text, cursor + 1);

    if (text[cursor] === '{') {
      const close = findCompoundEnd(text, cursor);
      if (close < 0) {
        i = end;
        continue;
      }
      edits.push(...keyEdits(text, cursor, close, renames));
      i = close + 1;
    } else if (to === '26.2') {
      // 26.3's compact form: write the block out as an object. Anything that is not a block id is left alone.
      const rest = text.slice(cursor);
      const token = QUOTED_BLOCK_ID.exec(rest)?.[0] ?? BARE_BLOCK_ID.exec(rest)?.[0];
      if (token) {
        edits.push({ start: cursor, end: cursor + token.length, replacement: `{Name:${token}}`, kind: 'expand' });
        i = cursor + token.length;
      } else {
        i = end;
      }
    } else {
      i = end;
    }
  }

  // Apply from the end so earlier offsets stay valid.
  let output = text;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  }
  return {
    text: output,
    renamed: edits.filter((edit) => edit.kind === 'rename').length,
    expanded: edits.filter((edit) => edit.kind === 'expand').length,
  };
}
