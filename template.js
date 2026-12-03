// @ts-check
import { COMMUNITY_TEMPLATE } from './community-template.js';
import { PLACER_TEMPLATE } from './placer-template.js';

/** Static page skeleton. It contains no user data; dynamic text is set with textContent. */
export const TEMPLATE = /* html */ `
<div class="shell">
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true">CB</span>
      <span class="brand-name">Command<br /><span>Assembler</span></span>
    </div>
    <nav class="topnav" aria-label="Pages">
      <a href="#/" data-route="assembler">Assembler</a>
      <a href="#/placer" data-route="placer">Block placer</a>
      <a href="#/community" data-route="community">Community</a>
    </nav>
  </header>

  <div id="notice-slot"></div>

  <div id="view-assembler">

  <nav class="tabs" aria-label="Sections">
    <div class="tabs-inner">
      <button type="button" class="tab" data-target="script">Script</button>
      <button type="button" class="tab" data-target="reader">Reader</button>
      <button type="button" class="tab" data-target="updater">Updater</button>
      <button type="button" class="tab" data-target="settings">Settings</button>
    </div>
  </nav>

  <section class="hero">
    <h1>Command Assembler</h1>
    <p class="lede">Turn a list of commands into one summon command.</p>
  </section>

  <div class="layout">
    <aside class="sidebar" aria-label="Examples and saved creations">
      <section class="panel" id="library">
        <div class="library-head">
          <span class="icon-box" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2.5" y="2.5" width="11" height="11"/><path d="M5 6h6M5 8h6M5 10h4"/></svg>
          </span>
          <div>
            <h2>Examples</h2>
            <p class="subtle">Working patterns to start from</p>
          </div>
        </div>
        <div class="library-body">
          <div class="source-list" role="group" aria-label="Library source">
            <button type="button" class="source-row" data-source="mine" aria-pressed="false">
              <span>My creations</span><span class="count" id="count-mine">0</span>
            </button>
            <button type="button" class="source-row" data-source="community" aria-pressed="true">
              <span>Examples</span><span class="count" id="count-community">0</span>
            </button>
          </div>
          <div class="load-row">
            <select id="example-select" aria-label="Example"></select>
            <button type="button" class="btn picker-btn" id="list-creations" aria-haspopup="dialog" hidden>List creations…</button>
            <button type="button" class="btn" id="load-example">Load example</button>
          </div>
          <p class="hint" id="example-desc"></p>
          <div id="mine-tools" hidden>
            <div class="save-row">
              <input type="text" id="creation-name" maxlength="60" placeholder="Name this creation" aria-label="Creation name" autocomplete="off" />
              <button type="button" class="btn" id="save-creation">Save current</button>
            </div>
            <div class="mine-actions">
              <button type="button" class="btn" id="publish-creation">Publish</button>
              <button type="button" class="btn btn-grey" id="delete-creation">Delete selected</button>
            </div>
          </div>
          <p class="status" id="library-status" role="status"></p>
        </div>
        <dialog class="creations-dialog" id="creations-dialog" aria-labelledby="creations-title">
          <div class="creations-head">
            <h2 id="creations-title">My creations</h2>
            <button type="button" class="collapse" id="creations-close" aria-label="Close">×</button>
          </div>
          <div class="creations-tools">
            <input type="search" id="creations-search" placeholder="Search by name" aria-label="Search creations" autocomplete="off" />
            <p class="hint" id="creations-count"></p>
          </div>
          <ul class="creations-list" id="creations-list"></ul>
          <p class="hint creations-empty" id="creations-empty" hidden></p>
        </dialog>
      </section>
    </aside>

    <main class="workspace">
      <section class="panel" id="script" aria-labelledby="script-title">
        <div class="panel-head">
          <span class="panel-num" aria-hidden="true">01</span>
          <h2 id="script-title">Command script</h2>
          <span class="live"><span class="dot" aria-hidden="true"></span>Live</span>
          <button type="button" class="collapse" aria-expanded="true" aria-controls="script-body" aria-label="Collapse Command script">−</button>
        </div>
        <div class="panel-body" id="script-body">
          <div class="toolbar">
            <span class="label">One command per line</span>
            <label class="inline-field">
              <span class="label">Wrap</span>
              <select id="wrap" class="compact"><option value="off">Off</option><option value="on">On</option></select>
            </label>
            <button type="button" class="tool-btn" id="select-rows" aria-pressed="false" aria-controls="rows-drawer">Select rows</button>
            <button type="button" class="tool-btn" id="find-toggle" aria-pressed="false" aria-controls="find-drawer" title="Find and replace (Ctrl+F in the script)">Find</button>
            <button type="button" class="tool-btn" id="script-undo" title="Undo (Ctrl+Z)" disabled>Undo</button>
            <button type="button" class="tool-btn" id="script-redo" title="Redo (Ctrl+Y or Ctrl+Shift+Z)" disabled>Redo</button>
            <span class="keys"><kbd>Ctrl</kbd> <span aria-hidden="true">+</span> <kbd>Enter</kbd> to generate</span>
          </div>
          <div class="rows-drawer" id="rows-drawer" hidden>
            <p class="hint" id="rows-summary">Click row numbers to choose rows, drag across them to choose many, Shift-click for a range, or type them below.</p>
            <div class="field-grid">
              <div class="field">
                <label for="rows-input">Rows</label>
                <input type="text" id="rows-input" placeholder="1-5, 8" spellcheck="false" autocomplete="off" />
              </div>
              <div class="field">
                <label for="rows-shape">Shape</label>
                <select id="rows-shape"></select>
              </div>
              <div class="field">
                <label for="rows-start">Start position</label>
                <input type="text" id="rows-start" value="~ ~-2 ~1" spellcheck="false" autocomplete="off" aria-describedby="rows-hint" />
              </div>
            </div>
            <p class="hint" id="rows-hint">The first chosen row becomes a repeating command block and the other chosen rows chain command blocks, all always active. They are placed from the start position, and the rows you did not choose stay as they are.</p>
            <div class="reader-actions">
              <button type="button" class="btn btn-primary" id="rows-apply">Make command blocks</button>
              <button type="button" class="btn btn-small" id="rows-all">Select all</button>
              <button type="button" class="btn btn-small" id="rows-none">Clear selection</button>
            </div>
            <p class="field-error" id="rows-error" role="alert" hidden></p>
          </div>
          <div class="find-drawer" id="find-drawer" hidden>
            <div class="field-grid">
              <div class="field">
                <label for="find-input">Find</label>
                <input type="text" id="find-input" spellcheck="false" autocomplete="off" aria-describedby="find-count" />
              </div>
              <div class="field">
                <label for="replace-input">Replace with</label>
                <input type="text" id="replace-input" spellcheck="false" autocomplete="off" />
              </div>
            </div>
            <div class="find-options">
              <button type="button" class="tool-btn" id="find-case" aria-pressed="false">Match case</button>
              <button type="button" class="tool-btn" id="find-word" aria-pressed="false">Whole word</button>
              <button type="button" class="tool-btn" id="find-regex" aria-pressed="false">Regular expression</button>
            </div>
            <div class="reader-actions">
              <button type="button" class="btn btn-small" id="find-prev">Previous</button>
              <button type="button" class="btn btn-small" id="find-next">Next</button>
              <button type="button" class="btn btn-small" id="replace-one">Replace</button>
              <button type="button" class="btn btn-small" id="replace-all">Replace all</button>
            </div>
            <p class="hint" id="find-count" role="status"></p>
            <p class="field-error" id="find-error" role="alert" hidden></p>
          </div>
          <div class="editor">
            <div class="row-bands" id="row-bands" aria-hidden="true"><div id="row-bands-inner"></div></div>
            <div class="gutter" id="gutter" aria-hidden="true"></div>
            <textarea id="code" class="code code-metrics" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off" aria-label="Command script, one command per line"></textarea>
            <div class="mirror code-metrics" id="mirror" aria-hidden="true"></div>
          </div>
          <div class="panel-foot">
            <span class="stats" id="script-stats"></span>
            <button type="button" class="link-btn" id="import-btn">Import .mcfunction <span aria-hidden="true">↑</span></button>
            <input type="file" id="import-file" accept=".mcfunction,.txt,text/plain" hidden />
          </div>
          <p class="status pad-x" id="script-status" role="status"></p>
        </div>
      </section>

      <section class="panel" id="reader" aria-labelledby="reader-title">
        <div class="panel-head">
          <span class="panel-num" aria-hidden="true">Tool</span>
          <h2 id="reader-title">Command reader</h2>
          <button type="button" class="collapse" aria-expanded="true" aria-controls="reader-body" aria-label="Collapse Command reader">−</button>
        </div>
        <div class="panel-body" id="reader-body">
          <div class="pad reader-form">
            <p class="reader-intro">Paste text with <code>Command:"…"</code> fields, or open a structure <code>.nbt</code> file. Everything is read in order and previewed; nothing is added until you confirm.</p>
            <details class="formats">
              <summary>Supported input</summary>
              <ul>
                <li>Minecraft NBT text (SNBT), such as <code>{id:command_block_minecart,Command:"say hi"}</code>, including the summon commands this tool generates.</li>
                <li>Falling command blocks, such as <code>{id:falling_block,BlockState:{Name:chain_command_block},TileEntityData:{Command:"say hi",auto:1b}}</code>, in the 26.3 compact, the 26.2 object and the 1.12 <code>Block:</code> forms.</li>
                <li>Output of <code>/data get</code> on command blocks and command block minecarts, where the field is written <code>Command: "say hi"</code>.</li>
                <li>JSON-style <code>{"Command":"say hi"}</code>, with double or single quotes.</li>
                <li>Structure files (<code>.nbt</code>) saved by a structure block, gzip or raw. Every block is turned into a <code>setblock</code>.</li>
                <li><code>Command</code> fields at any depth, with other data around them. The field name is case-sensitive.</li>
              </ul>
              <p>Minecart commands and always-active impulse blocks become plain commands. Chain blocks, repeating blocks and impulse blocks that are not always active have to stay blocks, so they become <code>setblock</code> lines laid out from the start position under Options.</p>
              <p>Not supported: Sponge <code>.schem</code>, Litematica, Bedrock <code>.mcstructure</code> and world files, text that sits inside another quoted string, lowercase <code>command</code> fields such as click events, and commands without a <code>Command</code> field (use Import .mcfunction for those).</p>
            </details>
            <label class="label" for="reader-input">Source text</label>
            <textarea id="reader-input" class="reader-input" rows="7" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" placeholder='{id:command_block_minecart,Command:"say hello"}'></textarea>
            <details class="formats reader-options" id="reader-options">
              <summary>Options</summary>
              <div class="toggle-row">
                <div>
                  <div class="toggle-title" id="reader-nested-label">Open nested one-commands</div>
                  <p class="hint" id="reader-nested-desc">A summon inside a command is replaced by the commands inside it. Kept as a summon, a nested set starts a tick later as its own machine.</p>
                </div>
                <button type="button" class="switch" id="reader-nested" role="switch" aria-checked="false" aria-labelledby="reader-nested-label" aria-describedby="reader-nested-desc"><span class="switch-thumb"></span></button>
              </div>
              <div class="toggle-row">
                <div>
                  <div class="toggle-title" id="reader-inner-label">Read Command values inside other commands</div>
                  <p class="hint" id="reader-inner-desc">For example the command in <code>summon command_block_minecart ~ ~ ~ {Command:"…"}</code>, added after the command that holds it.</p>
                </div>
                <button type="button" class="switch" id="reader-inner" role="switch" aria-checked="false" aria-labelledby="reader-inner-label" aria-describedby="reader-inner-desc"><span class="switch-thumb"></span></button>
              </div>
              <div class="toggle-row">
                <div>
                  <div class="toggle-title" id="reader-keep-label">Keep always-active impulse blocks as blocks</div>
                  <p class="hint" id="reader-keep-desc">Off: they become plain commands, since they run once anyway.</p>
                </div>
                <button type="button" class="switch" id="reader-keep" role="switch" aria-checked="false" aria-labelledby="reader-keep-label" aria-describedby="reader-keep-desc"><span class="switch-thumb"></span></button>
              </div>
              <div class="field-grid">
                <div class="field">
                  <label for="reader-start">Start position for blocks</label>
                  <input type="text" id="reader-start" value="~ ~-2 ~1" spellcheck="false" autocomplete="off" aria-describedby="reader-options-hint" />
                </div>
                <div class="field">
                  <label for="reader-layout">Layout</label>
                  <select id="reader-layout"></select>
                </div>
                <div class="field">
                  <label for="reader-stack">Blocks per column</label>
                  <input type="text" id="reader-stack" value="150" inputmode="numeric" autocomplete="off" />
                </div>
                <div class="field">
                  <label for="reader-spacing">Column spacing</label>
                  <input type="text" id="reader-spacing" value="1" inputmode="numeric" autocomplete="off" />
                </div>
              </div>
              <p class="hint" id="reader-options-hint">Coordinates are relative to the machine (<code>~ ~-2 ~1</code>) or absolute (<code>20000 -64 ~</code>). Columns and spacing apply to the straight layout.</p>
              <p class="field-error" id="reader-options-error" role="alert" hidden></p>
            </details>
            <div class="reader-actions">
              <button type="button" class="btn btn-primary" id="reader-read">Read commands</button>
              <button type="button" class="btn" id="reader-file-button">Open .nbt structure…</button>
              <button type="button" class="btn" id="reader-clear">Clear</button>
              <input type="file" id="reader-file" accept=".nbt" hidden />
            </div>
            <p class="status" id="reader-status" role="status"></p>
          </div>
          <div class="reader-preview" id="reader-preview" hidden>
            <div class="pad">
              <p class="reader-summary" id="reader-summary"></p>
              <ol class="reader-list" id="reader-list"></ol>
              <details class="reader-notes" id="reader-skipped-wrap" hidden>
                <summary id="reader-skipped-title"></summary>
                <ul id="reader-skipped"></ul>
              </details>
              <details class="reader-notes" id="reader-warnings-wrap" hidden>
                <summary id="reader-warnings-title"></summary>
                <ul id="reader-warnings"></ul>
              </details>
              <fieldset class="reader-mode" id="reader-mode">
                <legend class="label">Add to script</legend>
                <label><input type="radio" name="reader-mode" value="append" /> <span id="reader-mode-append"></span></label>
                <label><input type="radio" name="reader-mode" value="replace" /> <span id="reader-mode-replace"></span></label>
              </fieldset>
              <div class="reader-actions">
                <button type="button" class="btn btn-primary" id="reader-import">Import</button>
                <button type="button" class="btn" id="reader-cancel">Cancel</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="panel" id="updater" aria-labelledby="updater-title">
        <div class="panel-head">
          <span class="panel-num" aria-hidden="true">Tool</span>
          <h2 id="updater-title">Block state updater</h2>
          <button type="button" class="collapse" aria-expanded="true" aria-controls="updater-body" aria-label="Collapse Block state updater">−</button>
        </div>
        <div class="panel-body" id="updater-body">
          <div class="pad reader-form">
            <p class="reader-intro">Move a command between the two block state forms. 26.3 renamed <code>Name</code> to <code>id</code> and <code>Properties</code> to <code>properties</code>, and added the compact <code>BlockState:redstone_block</code>. Only <code>BlockState</code> compounds are changed, including those inside nested layers.</p>
            <div class="field-grid">
              <div class="field">
                <label for="updater-from">From</label>
                <select id="updater-from"></select>
              </div>
              <div class="field">
                <label for="updater-to">To</label>
                <select id="updater-to"></select>
              </div>
            </div>
            <label class="label" for="updater-input">Command or commands</label>
            <textarea id="updater-input" class="reader-input" rows="6" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" placeholder="summon falling_block ~ ~1 ~ {BlockState:{Name:redstone_block},Passengers:[…]}"></textarea>
            <div class="reader-actions">
              <button type="button" class="btn btn-primary" id="updater-run">Update</button>
              <button type="button" class="btn" id="updater-swap">Swap direction</button>
              <button type="button" class="btn" id="updater-clear">Clear</button>
            </div>
            <label class="label" for="updater-output">Result</label>
            <textarea id="updater-output" class="reader-input" rows="6" spellcheck="false" readonly></textarea>
            <div class="reader-actions">
              <button type="button" class="btn" id="updater-copy" disabled>Copy result</button>
            </div>
            <p class="status" id="updater-status" role="status"></p>
            <p class="hint">Only the block state text changes. <code>Time:1</code>, which versions before 26.3 write, is not added or removed here; use the version picker to generate a command for another version.</p>
          </div>
        </div>
      </section>

      <section class="panel" id="settings" aria-labelledby="settings-title">
        <div class="panel-head">
          <span class="panel-num" aria-hidden="true">02</span>
          <h2 id="settings-title">Build settings</h2>
          <button type="button" class="collapse" aria-expanded="true" aria-controls="settings-body" aria-label="Collapse Build settings">−</button>
        </div>
        <div class="panel-body" id="settings-body">
          <div class="pad">
            <div class="field-grid">
              <div class="field">
                <label for="version">Minecraft version</label>
                <select id="version" aria-describedby="version-hint"></select>
                <p class="hint" id="version-hint"></p>
              </div>
              <div class="field">
                <label for="spawn-height">Spawn height</label>
                <div class="input-suffix">
                  <input type="text" id="spawn-height" inputmode="numeric" autocomplete="off" aria-describedby="height-hint height-error" />
                  <span>blocks above you</span>
                </div>
                <p class="hint" id="height-hint">Relative to the player running the command</p>
                <p class="field-error" id="height-error" role="alert" hidden></p>
              </div>
            </div>
            <p class="hint version-note">26.3+ matches the reference output. Every other version is built from release notes and the WebSim tool, and none is tested in game.</p>
            <div class="toggle-row">
              <div>
                <div class="toggle-title" id="self-cleaning-label">Self-cleaning</div>
                <p class="hint" id="self-cleaning-desc">Remove the temporary rail and minecarts</p>
              </div>
              <button type="button" class="switch" id="self-cleaning" role="switch" aria-checked="true" aria-labelledby="self-cleaning-label" aria-describedby="self-cleaning-desc"><span class="switch-thumb"></span></button>
            </div>
          </div>
          <div class="panel-foot end">
            <button type="button" class="link-btn" id="reset-settings">Reset settings</button>
          </div>
        </div>
      </section>

      <section class="panel" id="output" aria-labelledby="output-title">
        <div class="panel-head">
          <span class="panel-num" aria-hidden="true">03</span>
          <h2 id="output-title">One command</h2>
          <button type="button" class="collapse" aria-expanded="true" aria-controls="output-body" aria-label="Collapse One command">−</button>
          <div class="panel-meta">
            <span id="stat-chars"></span>
            <span id="stat-max"></span>
            <span id="stat-chain"></span>
          </div>
        </div>
        <div class="panel-body" id="output-body">
          <div class="pad">
            <div class="output-grid">
              <pre class="output" id="output-text" tabindex="0" aria-label="Generated command"></pre>
              <aside class="limits" aria-label="Command length limits">
                <p class="limit" title="The longest command the command block text field accepts, counted in characters.">
                  <span class="limit-label">Max Command Block Length:</span> <strong id="limit-block"></strong>
                </p>
                <p class="limit" title="The largest string NBT can store, counted in bytes rather than characters. It applies to commands set through NBT or data editing, not typed into the block.">
                  <span class="limit-label">Max Edited Command Block Length:</span> <strong id="limit-edited"></strong>
                </p>
                <details class="limits-help">
                  <summary>What these mean</summary>
                  <p><strong>Max Command Block Length</strong> is the longest command the command block text field accepts, in characters. Command Assembler applies it to the generated command.</p>
                  <p><strong>Max Edited Command Block Length</strong> is the largest string NBT can store, in bytes rather than characters. It matters when a command is set through NBT or data editing instead of being typed into the block. Command Assembler never produces commands that long, and whether the game runs commands over 32,500 characters is not verified.</p>
                </details>
              </aside>
            </div>
            <ul class="diagnostics" id="diagnostics" hidden></ul>
          </div>
          <div class="caution">
            <span class="icon-circle" aria-hidden="true">!</span>
            <p>Check the target version and test in a backup world before running.</p>
          </div>
          <div class="pad actions-wrap">
            <div class="actions">
              <button type="button" class="btn" id="share-btn">Share setup <span aria-hidden="true">↗</span></button>
              <button type="button" class="btn btn-primary" id="copy-btn">Copy command</button>
            </div>
            <p class="status" id="output-status" role="status"></p>
            <div id="share-fallback" hidden>
              <label class="label" for="share-link">Share link</label>
              <input type="text" id="share-link" readonly />
            </div>
          </div>
        </div>
      </section>


    </main>
  </div>

  </div>

  ${PLACER_TEMPLATE}

  ${COMMUNITY_TEMPLATE}

  <footer class="footer">
    <p>Command Assembler is an independent tool for Minecraft Java Edition. Not affiliated with Mojang Studios or Microsoft.</p>
  </footer>
</div>
`;
