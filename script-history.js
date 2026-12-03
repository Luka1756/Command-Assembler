// @ts-check

/**
 * Undo and redo for the script textarea.
 *
 * The browser's own undo is lost whenever the script is set from code (a conversion, a replace, an import), and it
 * cannot reach across those changes, so the editor keeps its own history: every change is a snapshot, and a run of
 * typing is grouped into one step so a single undo takes back a burst of typing rather than one letter.
 */

/** @typedef {{ value: string, start: number, end: number }} Snapshot */
/** @typedef {'type' | 'edit'} ChangeKind  a typing burst can merge into one step; an edit never does */

/** Most steps kept. */
export const HISTORY_LIMIT = 200;
/** Typing closer together than this is one step. */
export const TYPING_MERGE_MS = 1000;

/**
 * @param {{ limit?: number, mergeMs?: number }} [options]
 */
export function createScriptHistory({ limit = HISTORY_LIMIT, mergeMs = TYPING_MERGE_MS } = {}) {
  /** @type {{ snap: Snapshot, kind: ChangeKind | 'base', at: number }[]} */
  let entries = [{ snap: { value: '', start: 0, end: 0 }, kind: 'base', at: 0 }];
  let index = 0;

  return {
    /** Start over from this text, with nothing to undo. */
    reset(/** @type {string} */ value, start = 0, end = start) {
      entries = [{ snap: { value, start, end }, kind: 'base', at: 0 }];
      index = 0;
    },

    /**
     * Note the script as it is now. Returns false when the text did not change (only the caret moved).
     * @param {string} value
     * @param {number} start  caret or selection start after the change
     * @param {number} end
     * @param {ChangeKind} kind
     * @param {number} now  milliseconds, from any steady clock
     */
    record(value, start, end, kind, now) {
      const current = entries[index];
      const snap = { value, start, end };
      if (current.snap.value === value) {
        current.snap = snap;
        return false;
      }
      entries.length = index + 1; // a new change ends the redo trail
      if (kind === 'type' && current.kind === 'type' && now - current.at <= mergeMs) {
        entries[index] = { snap, kind, at: now };
        return true;
      }
      entries.push({ snap, kind, at: now });
      index++;
      if (entries.length > limit) {
        entries.shift();
        index--;
      }
      return true;
    },

    /** The step before this one, or null when there is nothing to undo. */
    undo() {
      if (index === 0) return null;
      index--;
      return entries[index].snap;
    },

    /** The step after this one, or null when there is nothing to redo. */
    redo() {
      if (index >= entries.length - 1) return null;
      index++;
      return entries[index].snap;
    },

    canUndo: () => index > 0,
    canRedo: () => index < entries.length - 1,
    /** How many undo steps there are. */
    depth: () => index,
  };
}
