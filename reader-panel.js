// @ts-check
import { parseScript } from './parse.js';
import { DEFAULT_SCRIPT } from './settings.js';
import { defaultImportMode, mergeIntoScript, readCommands } from './reader.js';
import { DEFAULT_START, LAYOUTS, planCommands, planStructure } from './reader-layout.js';
import { readNbtFile, readStructure } from './nbt.js';
import { button, createStatus, el, formatNumber, input, select, textarea } from './dom.js';

/** @typedef {import('./types').ReadResult} ReadResult */
/** @typedef {import('./nbt.js').StructureBlock} StructureBlock */
/** @typedef {import('./reader-layout.js').ImportPlan} ImportPlan */
/** @typedef {import('./reader-layout.js').LayoutOptions} LayoutOptions */

/** Rows rendered in the preview; every command is still imported. */
const PREVIEW_LIMIT = 300;
const OPTIONS_KEY = 'command-assembler:reader:v1';

/**
 * @param {number} n
 * @param {string} noun
 */
const plural = (n, noun) => `${formatNumber(n)} ${noun}${n === 1 ? '' : 's'}`;

/**
 * Command Reader panel: paste text or open a structure file, preview, then import into the script on confirmation.
 * Nothing touches the script until "Import" is pressed.
 * @param {HTMLElement} root
 * @param {ReturnType<typeof import('./store.js').createStore>} store
 * @param {{ confirmReplace: () => boolean, onImported: () => void }} options
 */
export function initReaderPanel(root, store, { confirmReplace, onImported }) {
  const panel = el(root, '#reader');
  const source = textarea(root, '#reader-input');
  const readButton = button(root, '#reader-read');
  const clearButton = button(root, '#reader-clear');
  const fileButton = button(root, '#reader-file-button');
  const fileInput = input(root, '#reader-file');
  const importButton = button(root, '#reader-import');
  const cancelButton = button(root, '#reader-cancel');
  const preview = el(root, '#reader-preview');
  const summary = el(root, '#reader-summary');
  const list = el(root, '#reader-list');
  const skippedWrap = /** @type {HTMLDetailsElement} */ (el(root, '#reader-skipped-wrap'));
  const skippedTitle = el(root, '#reader-skipped-title');
  const skippedList = el(root, '#reader-skipped');
  const warningsWrap = /** @type {HTMLDetailsElement} */ (el(root, '#reader-warnings-wrap'));
  const warningsTitle = el(root, '#reader-warnings-title');
  const warningsList = el(root, '#reader-warnings');
  const modeSet = el(root, '#reader-mode');
  const modeAppendLabel = el(root, '#reader-mode-append');
  const modeReplaceLabel = el(root, '#reader-mode-replace');
  const radios = Array.from(root.querySelectorAll('input[name="reader-mode"]'), (r) => /** @type {HTMLInputElement} */ (r));
  const setStatus = createStatus(el(root, '#reader-status'));

  const nestedSwitch = button(root, '#reader-nested');
  const innerSwitch = button(root, '#reader-inner');
  const keepSwitch = button(root, '#reader-keep');
  const startField = input(root, '#reader-start');
  const layoutField = select(root, '#reader-layout');
  const stackField = input(root, '#reader-stack');
  const spacingField = input(root, '#reader-spacing');
  const optionsError = el(root, '#reader-options-error');

  layoutField.replaceChildren(...LAYOUTS.map((layout) => new Option(layout.label, layout.id)));

  /** @param {HTMLButtonElement} toggle */
  const isOn = (toggle) => toggle.getAttribute('aria-checked') === 'true';
  /**
   * @param {HTMLButtonElement} toggle
   * @param {boolean} on
   */
  const setOn = (toggle, on) => toggle.setAttribute('aria-checked', String(on));

  // ---------- remembered options (this browser only) ----------

  function loadOptions() {
    try {
      const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null');
      if (typeof saved !== 'object' || saved === null) return;
      if (typeof saved.nested === 'boolean') setOn(nestedSwitch, saved.nested);
      if (typeof saved.inner === 'boolean') setOn(innerSwitch, saved.inner);
      if (typeof saved.keep === 'boolean') setOn(keepSwitch, saved.keep);
      if (typeof saved.start === 'string') startField.value = saved.start;
      if (LAYOUTS.some((layout) => layout.id === saved.layout)) layoutField.value = saved.layout;
      if (typeof saved.stack === 'string') stackField.value = saved.stack;
      if (typeof saved.spacing === 'string') spacingField.value = saved.spacing;
    } catch {
      /* unreadable saved options: keep the defaults */
    }
  }
  function saveOptions() {
    try {
      localStorage.setItem(
        OPTIONS_KEY,
        JSON.stringify({
          nested: isOn(nestedSwitch),
          inner: isOn(innerSwitch),
          keep: isOn(keepSwitch),
          start: startField.value,
          layout: layoutField.value,
          stack: stackField.value,
          spacing: spacingField.value,
        }),
      );
    } catch {
      /* storage is blocked or full: the options just are not remembered */
    }
  }
  startField.value = DEFAULT_START;
  loadOptions();

  // ---------- state ----------

  /** @type {{ kind: 'text', read: ReadResult } | { kind: 'structure', blocks: StructureBlock[], fileName: string } | null} */
  let pending = null;
  /** @type {ImportPlan | null} */
  let plan = null;

  const existingCommands = () => parseScript(store.get().script).commands.length;

  /** @returns {'append' | 'replace'} */
  const chosenMode = () => (radios.find((r) => r.checked)?.value === 'append' ? 'append' : 'replace');

  /** @returns {LayoutOptions} */
  const layoutOptions = () => {
    const { settings } = store.get();
    return {
      version: settings.version,
      layout: /** @type {import('./reader-layout.js').ChainLayout} */ (layoutField.value),
      stackHeight: Number(stackField.value),
      columnSpacing: Number(spacingField.value),
      start: startField.value,
      keepImpulse: isOn(keepSwitch),
      selfCleaning: settings.selfCleaning,
    };
  };

  /**
   * @param {HTMLElement} target
   * @param {{ line: number, message: string }[]} items  line 0 means the note is about the whole import
   */
  function fillIssues(target, items) {
    target.replaceChildren(
      ...items.map((item) => {
        const li = document.createElement('li');
        li.textContent = item.line > 0 ? `Line ${item.line}: ${item.message}` : item.message;
        return li;
      }),
    );
  }

  /** Keep the add-to-script choice and the Import label in step with the current script and plan. */
  function refreshMode() {
    if (!pending || !plan) return;
    const { script } = store.get();
    const existing = existingCommands();
    const hasExisting = existing > 0;
    modeSet.hidden = !hasExisting;
    modeAppendLabel.textContent = `Append after the ${plural(existing, 'command')} already in the script`;
    modeReplaceLabel.textContent = `Replace the current script (${plural(existing, 'command')} will be removed)`;

    const wanted = defaultImportMode(script, DEFAULT_SCRIPT, existing);
    if (!radios.some((r) => r.checked) || !hasExisting) {
      for (const r of radios) r.checked = r.value === (hasExisting ? wanted : 'replace');
    }
    importButton.textContent = `Import ${plural(plan.items.length, 'command')}`;
  }

  function hidePreview() {
    pending = null;
    plan = null;
    preview.hidden = true;
    optionsError.hidden = true;
    for (const r of radios) r.checked = false;
  }

  /** Build the plan for what was read, with the current options and version, and show it. */
  function refresh() {
    if (!pending) return;
    const options = layoutOptions();
    const planned = pending.kind === 'text' ? planCommands(pending.read.commands, options) : planStructure(pending.blocks, options);
    if (!planned.ok) {
      plan = null;
      preview.hidden = true;
      optionsError.textContent = planned.error;
      optionsError.hidden = false;
      setStatus(planned.error, 'error');
      return;
    }
    optionsError.hidden = true;
    setStatus('');
    plan = planned.plan;

    const skipped = pending.kind === 'text' ? pending.read.skipped : [];
    /** @type {{ line: number, message: string }[]} */
    const warnings = [...(pending.kind === 'text' ? pending.read.warnings : []), ...plan.warnings.map((message) => ({ line: 0, message }))];

    const origin = pending.kind === 'text' ? plural(plan.items.length, 'command') : `${plural(plan.items.length, 'command')} from ${pending.fileName}`;
    const nested = pending.kind === 'text' && pending.read.nestedSets > 0 ? ` · ${plural(pending.read.nestedSets, 'nested set')} opened` : '';
    summary.textContent =
      `${origin} found · ${formatNumber(plan.plain)} plain · ${formatNumber(plan.blocks)} placed as blocks` +
      `${nested} · ${formatNumber(skipped.length)} skipped · ${plural(warnings.length, 'warning')}`;

    const shown = plan.items.slice(0, PREVIEW_LIMIT);
    list.replaceChildren(
      ...shown.map((item) => {
        const li = document.createElement('li');
        const code = document.createElement('code');
        code.textContent = item.text;
        const where = document.createElement('span');
        where.className = 'reader-line';
        where.textContent = item.block ? `${item.label} · block` : item.label;
        li.append(code, where);
        return li;
      }),
    );
    if (plan.items.length > shown.length) {
      const more = document.createElement('li');
      more.className = 'reader-more';
      more.textContent = `…and ${formatNumber(plan.items.length - shown.length)} more. All ${formatNumber(plan.items.length)} will be imported.`;
      list.append(more);
    }
    list.hidden = plan.items.length === 0;

    skippedWrap.hidden = skipped.length === 0;
    skippedWrap.open = skipped.length > 0;
    skippedTitle.textContent = `${plural(skipped.length, 'entry')} skipped`;
    fillIssues(skippedList, skipped);

    warningsWrap.hidden = warnings.length === 0;
    warningsWrap.open = warnings.length > 0;
    warningsTitle.textContent = plural(warnings.length, 'warning');
    fillIssues(warningsList, warnings);

    importButton.disabled = plan.items.length === 0;
    preview.hidden = false;
    refreshMode();
  }

  /** Read the pasted text (again) with the current nesting options. */
  function run() {
    const result = readCommands(source.value, { openNested: isOn(nestedSwitch), readInner: isOn(innerSwitch) });
    if (result.error) {
      hidePreview();
      setStatus(result.error, 'error');
      return;
    }
    if (result.commands.length === 0 && result.skipped.length === 0) {
      hidePreview();
      setStatus('No Command fields were found in this text. See "Supported input" for what can be read.', 'error');
      return;
    }
    pending = { kind: 'text', read: result };
    for (const r of radios) r.checked = false;
    refresh();
  }

  /** @param {File} file */
  async function openStructure(file) {
    if (!/\.nbt$/i.test(file.name)) {
      setStatus('Choose a Minecraft .nbt structure file.', 'error');
      return;
    }
    setStatus(`Reading ${file.name}…`, 'info');
    try {
      const { root } = await readNbtFile(await file.arrayBuffer());
      const structure = readStructure(root);
      if (!structure.ok) throw new Error(structure.error);
      pending = { kind: 'structure', blocks: structure.blocks, fileName: file.name };
      for (const r of radios) r.checked = false;
      refresh();
    } catch (error) {
      hidePreview();
      setStatus(error instanceof Error ? error.message : 'Could not read this file.', 'error');
    }
  }

  // ---------- events ----------

  readButton.addEventListener('click', run);
  source.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      run();
    }
  });
  // Editing the source makes the preview stale, so it is dropped rather than imported by mistake.
  source.addEventListener('input', () => {
    if (pending) {
      hidePreview();
      setStatus('The text changed. Read it again to refresh the preview.', 'info');
    }
  });

  clearButton.addEventListener('click', () => {
    source.value = '';
    hidePreview();
    setStatus('');
    source.focus();
  });

  cancelButton.addEventListener('click', () => {
    hidePreview();
    setStatus('Import cancelled. Your script was not changed.', 'info');
  });

  fileButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void openStructure(file);
  });

  // Drop a structure file anywhere on the panel.
  /** @param {DragEvent} event */
  const hasFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  for (const type of ['dragenter', 'dragover']) {
    panel.addEventListener(type, (event) => {
      if (!hasFiles(/** @type {DragEvent} */ (event))) return;
      event.preventDefault();
      panel.classList.add('is-file-dragging');
    });
  }
  panel.addEventListener('dragleave', (event) => {
    if (!panel.contains(/** @type {Node | null} */ (/** @type {DragEvent} */ (event).relatedTarget))) panel.classList.remove('is-file-dragging');
  });
  panel.addEventListener('drop', (event) => {
    event.preventDefault();
    panel.classList.remove('is-file-dragging');
    const file = /** @type {DragEvent} */ (event).dataTransfer?.files?.[0];
    if (file) void openStructure(file);
  });

  // Options: nesting changes what is read, the rest only how it is laid out.
  for (const toggle of [nestedSwitch, innerSwitch]) {
    toggle.addEventListener('click', () => {
      setOn(toggle, !isOn(toggle));
      saveOptions();
      if (pending?.kind === 'text') run();
    });
  }
  keepSwitch.addEventListener('click', () => {
    setOn(keepSwitch, !isOn(keepSwitch));
    saveOptions();
    refresh();
  });
  for (const field of [startField, layoutField, stackField, spacingField]) {
    field.addEventListener('input', () => {
      saveOptions();
      refresh();
    });
  }

  importButton.addEventListener('click', () => {
    if (!plan || plan.items.length === 0) return;
    const mode = chosenMode();
    const before = existingCommands();
    if (mode === 'replace' && before > 0 && !confirmReplace()) return;

    const imported = plan;
    const script = mergeIntoScript(store.get().script, imported.items.map((item) => ({ text: item.text, line: 0 })), mode);
    store.set({ script });
    hidePreview();
    const what = imported.blocks > 0 ? `${plural(imported.items.length, 'command')} (${formatNumber(imported.blocks)} placing blocks)` : plural(imported.items.length, 'command');
    setStatus(
      mode === 'append' && before > 0
        ? `Imported ${what} after the existing ${plural(before, 'command')}.`
        : `Imported ${what}${before > 0 ? ', replacing the previous script' : ''}.`,
      'ok',
    );
    onImported();
  });

  return { refreshMode: refresh };
}
