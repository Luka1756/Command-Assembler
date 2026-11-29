// @ts-check
import { isValidSpawnHeight } from './limits.js';
import { EXAMPLES } from './examples.js';
import { parseScript } from './parse.js';
import { PROFILES } from './profiles.js';
import { DEFAULT_SCRIPT } from './settings.js';
import { MAX_NAME_CHARS } from './storage.js';
import { button, createStatus, el, input, select } from './dom.js';

/** @typedef {import('./types').Creation} Creation */

/**
 * Example library: bundled community examples (read-only) and the user's own
 * creations (saved in this browser).
 * @param {HTMLElement} root
 * @param {ReturnType<typeof import('./store.js').createStore>} store
 * @param {ReturnType<typeof import('./creations-store.js').createCreationsStore>} creationsStore
 * @param {{ confirmReplace: () => boolean, onPublish?: (creation: Creation) => void }} options
 */
export function initLibrary(root, store, creationsStore, { confirmReplace, onPublish }) {
  const sourceButtons = Array.from(root.querySelectorAll('.source-row'), (b) => /** @type {HTMLButtonElement} */ (b));
  const countMine = el(root, '#count-mine');
  const countCommunity = el(root, '#count-community');
  const exampleSelect = select(root, '#example-select');
  const loadButton = button(root, '#load-example');
  const listButton = button(root, '#list-creations');
  const dialog = /** @type {HTMLDialogElement} */ (el(root, '#creations-dialog'));
  const dialogClose = button(root, '#creations-close');
  const dialogSearch = input(root, '#creations-search');
  const dialogCount = el(root, '#creations-count');
  const dialogList = el(root, '#creations-list');
  const dialogEmpty = el(root, '#creations-empty');
  const deleteButton = button(root, '#delete-creation');
  const publishButton = button(root, '#publish-creation');
  const description = el(root, '#example-desc');
  const mineTools = el(root, '#mine-tools');
  const nameInput = input(root, '#creation-name');
  const saveButton = button(root, '#save-creation');
  const setStatus = createStatus(el(root, '#library-status'));

  /** @type {'mine' | 'community'} */
  let source = 'community';
  /** The chosen creation in My creations (the Examples list keeps its choice in the select). */
  let selectedMine = '';
  const findCreation = (/** @type {string} */ id) => creationsStore.get(id);
  /** The id of whatever is chosen in the current source. */
  const currentId = () => (source === 'mine' ? selectedMine : exampleSelect.value);

  function fillSelect(selectedId = '') {
    exampleSelect.replaceChildren();
    exampleSelect.add(new Option('Choose an example…', ''));
    /** @type {Map<string, HTMLOptGroupElement>} */
    const groups = new Map();
    for (const example of EXAMPLES) {
      let group = groups.get(example.category);
      if (!group) {
        group = document.createElement('optgroup');
        group.label = example.category;
        groups.set(example.category, group);
        exampleSelect.append(group);
      }
      group.append(new Option(example.title, example.id));
    }
    exampleSelect.value = selectedId;
    if (exampleSelect.value !== selectedId) exampleSelect.value = '';
  }

  /** The My creations button: says what it does, or which creation is chosen. */
  function updateListButton() {
    const total = creationsStore.all().length;
    const chosen = selectedMine ? findCreation(selectedMine) : undefined;
    listButton.disabled = total === 0;
    listButton.textContent = total === 0 ? 'No saved creations yet' : chosen ? `${chosen.name} · change…` : 'List creations…';
  }

  /** Rows of the My creations menu, newest first, filtered by the search box. */
  function renderDialogList() {
    const query = dialogSearch.value.trim().toLowerCase();
    const all = [...creationsStore.all()].sort((a, b) => b.savedAt - a.savedAt);
    const shown = all.filter((creation) => creation.name.toLowerCase().includes(query));
    dialogCount.textContent = query ? `${shown.length} of ${all.length}` : `${all.length} saved`;
    dialogList.replaceChildren(
      ...shown.map((creation) => {
        const li = document.createElement('li');
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'creation-row';
        row.dataset.id = creation.id;
        row.setAttribute('aria-pressed', String(creation.id === selectedMine));

        const main = document.createElement('span');
        main.className = 'creation-main';
        const name = document.createElement('span');
        name.className = 'creation-name';
        name.textContent = creation.name;
        main.append(name);
        if (creation.structure) {
          const badge = document.createElement('span');
          badge.className = 'creation-badge';
          badge.textContent = '3D';
          main.append(badge);
        }

        const commands = parseScript(creation.script).commands.length;
        const meta = document.createElement('span');
        meta.className = 'creation-meta';
        meta.textContent = `${commands} command${commands === 1 ? '' : 's'} · ${PROFILES[creation.settings.version]?.label ?? creation.settings.version} · ${new Date(creation.savedAt).toLocaleDateString()}`;

        row.append(main, meta);
        li.append(row);
        return li;
      }),
    );
    dialogEmpty.hidden = shown.length > 0;
    dialogEmpty.textContent = all.length === 0 ? 'No saved creations yet. Use Save current to add one.' : 'No creation matches that search.';
  }

  function openDialog() {
    dialogSearch.value = '';
    renderDialogList();
    if (!dialog.open) dialog.showModal();
    // Put the chosen row (if any) in view; otherwise start in the search box.
    const chosen = dialogList.querySelector('[aria-pressed="true"]');
    if (chosen) chosen.scrollIntoView({ block: 'nearest' });
    dialogSearch.focus();
  }

  function describeSelection() {
    const id = currentId();
    loadButton.disabled = !id;
    deleteButton.disabled = !id;
    publishButton.disabled = !id;
    if (!id) {
      description.textContent =
        source === 'community'
          ? 'Examples that come with the tool. Loading one replaces the script and keeps your build settings.'
          : 'Your saved scripts and their build settings, stored in this browser only.';
    } else if (source === 'community') {
      description.textContent = EXAMPLES.find((example) => example.id === id)?.description ?? '';
    } else {
      const creation = findCreation(id);
      description.textContent = creation
        ? `Saved ${new Date(creation.savedAt).toLocaleDateString()}. Loading restores the script and its build settings.${creation.structure ? ' It also holds a 3D structure: open it from My creations in the Block placer.' : ''}`
        : '';
    }
  }

  function refresh(selectedId = '') {
    countMine.textContent = String(creationsStore.all().length);
    countCommunity.textContent = String(EXAMPLES.length);
    for (const b of sourceButtons) b.setAttribute('aria-pressed', String(b.dataset.source === source));
    mineTools.hidden = source !== 'mine';
    deleteButton.hidden = source !== 'mine';
    publishButton.hidden = source !== 'mine' || !onPublish;
    exampleSelect.hidden = source === 'mine';
    listButton.hidden = source !== 'mine';
    loadButton.textContent = source === 'mine' ? 'Load creation' : 'Load example';
    fillSelect(source === 'community' ? selectedId : '');
    if (source === 'mine') selectedMine = selectedId && findCreation(selectedId) ? selectedId : findCreation(selectedMine) ? selectedMine : '';
    updateListButton();
    if (dialog.open) renderDialogList();
    describeSelection();
  }

  for (const b of sourceButtons) {
    b.addEventListener('click', () => {
      source = /** @type {'mine' | 'community'} */ (b.dataset.source);
      setStatus('');
      refresh();
    });
  }
  exampleSelect.addEventListener('change', describeSelection);

  listButton.addEventListener('click', openDialog);
  dialogClose.addEventListener('click', () => dialog.close());
  dialogSearch.addEventListener('input', renderDialogList);
  // A click on the dimmed area outside the menu closes it.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialogList.addEventListener('click', (event) => {
    const row = /** @type {HTMLElement} */ (event.target).closest('.creation-row');
    if (!(row instanceof HTMLElement) || !row.dataset.id) return;
    selectedMine = row.dataset.id;
    dialog.close();
    updateListButton();
    describeSelection();
    loadButton.focus();
  });

  loadButton.addEventListener('click', () => {
    const id = currentId();
    if (!id) return;

    if (source === 'community') {
      const example = EXAMPLES.find((item) => item.id === id);
      if (!example || !confirmReplace()) return;
      store.set({ script: example.script });
      setStatus(`Loaded "${example.title}". Your build settings were kept.`, 'ok');
    } else {
      const creation = findCreation(id);
      if (!creation || !confirmReplace()) return;
      store.set({ script: creation.script, settings: { ...creation.settings } });
      setStatus(`Loaded "${creation.name}" with its saved build settings.`, 'ok');
    }
  });

  saveButton.addEventListener('click', () => {
    const name = nameInput.value.trim();
    const { script, settings } = store.get();
    if (!name) return setStatus('Enter a name for this creation.', 'error');
    if (name.length > MAX_NAME_CHARS) return setStatus(`Names can be up to ${MAX_NAME_CHARS} characters.`, 'error');
    if (!script.trim()) return setStatus('Nothing to save: the script is empty.', 'error');
    if (!isValidSpawnHeight(settings.spawnHeight)) return setStatus('Fix the spawn height before saving.', 'error');

    // Saving from here stores the script and settings; a 3D structure already saved under this name is kept.
    const existing = creationsStore.findByName(name);
    const saved = creationsStore.save({ name, script, settings, structure: existing?.structure });
    if (!saved.ok) return setStatus(saved.error, 'error');

    source = 'mine';
    nameInput.value = '';
    refresh(saved.id);
    setStatus(saved.updated ? `Updated "${name}".` : `Saved "${name}".`, 'ok');
  });

  publishButton.addEventListener('click', () => {
    const creation = findCreation(currentId());
    if (creation) onPublish?.(creation);
  });

  deleteButton.addEventListener('click', () => {
    const creation = findCreation(currentId());
    if (!creation) return;
    if (!window.confirm(`Delete "${creation.name}"? This cannot be undone.`)) return;
    const removed = creationsStore.remove(creation.id);
    if (!removed.ok) return setStatus(removed.error, 'error');
    refresh();
    setStatus(`Deleted "${creation.name}".`, 'ok');
  });

  // The placer can add, rename and delete too, so keep this list in step.
  creationsStore.subscribe(() => refresh(source === 'mine' ? selectedMine : ''));

  refresh();

  return {
    /**
     * True when the script has content that exists nowhere else
     * (not the default, an example or a saved creation).
     * @param {string} script
     */
    hasUnsavedWork(script) {
      const trimmed = script.trim();
      if (trimmed === '' || trimmed === DEFAULT_SCRIPT) return false;
      if (EXAMPLES.some((example) => example.script.trim() === trimmed)) return false;
      return !creationsStore.all().some((creation) => creation.script.trim() === trimmed);
    },
  };
}
