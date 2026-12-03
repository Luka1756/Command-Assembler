# Command Assembler

An independent remake of Command Assembler, a Minecraft Java Edition tool. You write a list of commands, tune a few build settings, and it generates **one command** that, when pasted into a command block, builds a machine that runs your commands.

Static site, no build step, no runtime dependencies, no network requests except loading `community.json`. Everything runs in the browser.

## Run it

The page uses ES modules, so it must be served over HTTP (opening `index.html` by double-click will not work).

```sh
npm start            # python3 -m http.server 8080, then open http://localhost:8080
# or any static server, e.g.  npx serve .
```

## Deploy

There is nothing to build. Upload the repository as-is to any static host.

- **GitHub Pages:** Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
- **Netlify, Vercel, Cloudflare Pages:** import the repo, leave the build command empty, publish directory `.`.

All asset paths are relative, so it also works from a sub-path such as `https://user.github.io/command-assembler/`.

## Test

```sh
npm test             # Node's built-in test runner (Node 20+), no install needed
npm install && npm run check   # optional: type-checks the JSDoc types with TypeScript
```

The `*.test.js` files cover escaping, parsing, validation, limits, share-link encoding, the version profiles, the Command Reader, the 3D editor's geometry, editing, history and command generation, the viewport's projection and picking, and every bundled example. One test pins the generator to the output in the reference screenshot (`say Hello, world!` → exactly the screenshot's command, 382 characters).

**Not tested automatically:** the generated command running inside Minecraft. See *Verified vs assumed*.

## How it works

The output is a single `summon falling_block` command. The falling block carries an activator rail and one `command_block_minecart` per script line as passengers, so the commands run in order from one pasted command. With **self-cleaning** on, two final minecarts remove the machine.

All files live in one directory (the repository root). Every path in `index.html` and every `import` is `./name`.

```
index.html, main.js       page and entry point
tokens.css, base.css, components.css   styles (colours are in tokens.css)

parse.js, escape.js, profiles.js (per-version syntax), build.js, limits.js   generator: pure logic, no DOM
settings.js (defaults + validation), store.js, storage.js (localStorage), share.js (link encoding)   state
examples.js              bundled example library
app.js, template.js, editor.js, library.js, settings-panel.js, output-panel.js, chrome.js, dom.js, clipboard.js   UI
types.d.ts               shared types (checked via JSDoc)

reader.js (Command Reader parser), reader-layout.js (commands and structures -> script lines), nbt.js (binary .nbt decoder), reader-panel.js (its UI)   Command Reader
updater.js (BlockState 26.2 <-> 26.3), updater-panel.js (its UI)   Block state updater
nbt-fixtures.js   test helper that writes binary NBT
blocks.js, structure.js (model), structure-commands.js (structure -> commands), structure-io.js (save format), history.js   Block placer model
projection.js (perspective maths), viewport.js (canvas), palette.js, preview.js   Block placer rendering
placer-template.js, placer-panel.js, placer-creations.js, router.js   Block placer UI and routing
script-to-structure.js   Command reader for the 3D view (setblock / fill)
creations-store.js   My creations (scripts and structures)
community.js, community.json, community-template.js, community-panel.js   Community library and publish flow

*.test.js   automated tests (node --test)
3D-EDITOR-REQUIREMENTS.md   specification of the Block placer (rules, formats, what is unverified)
```

### Script format

One command per line. Blank lines and lines starting with `#` are ignored (so `.mcfunction` files import cleanly). A single leading `/` is removed. Nothing is generated while any line has an error, and the Copy button stays disabled.

### Version profiles

| Profile | Channel | Notes |
| --- | --- | --- |
| `26.3+` | Release | Verified against the reference screenshot. Compact `BlockState:redstone_block`, no `Time`. |
| `1.21.5–26.2`, `1.20–1.21.4`, `1.19–1.19.4`, `1.13–1.18.2` | Release | `BlockState` as an object (`{Name:…}`) and `Time:1`. Taken from the WebSim version of this tool, which writes the same machine for all four. The object form is confirmed by the 26.3 Snapshot 7 notes. **Not tested in game.** |
| `1.12–1.12.2` | Release | Legacy names (`commandblock_minecart`, `Block:`), numeric block data, `kill @e[type=commandblock_minecart,r=2]` instead of `execute align`. From the WebSim version and the 1.12 `setblock` syntax. **Not tested in game.** |
| `26.4 Snapshot 4` (`26.4-snapshot-4`) | Snapshot | Reuses the `26.3+` syntax. The official snapshot notes and the wiki list no change to the falling-block, `summon`, `setblock` or `fill` syntax used here. **Not tested in game.** Snapshots can change before release, and I did not find Mojang or the wiki calling Snapshot 4 the final snapshot, so the app does not say that. |

**What differs before 26.3:** 26.3 Snapshot 7 renamed the Block State fields (`Name` → `id`, `Properties` → `properties`) and added the compact form that names a block's default state directly. So for 26.2 and older the summon is `{BlockState:{Name:redstone_block},Time:1,Passengers:[{id:falling_block,BlockState:{Name:activator_rail},Time:1},…]}` instead of `{BlockState:redstone_block,…}`. Entity ids (`id:falling_block`, `id:command_block_minecart`) and the `Command` fields are the same. The machine's blocks are used in their default state, so no `Properties` are emitted; `profiles.js` has a writer for each form (`objectBlockState`, `compactBlockState`) that writes them when given properties.

The four object-form ranges give identical output. They are kept as separate entries so the picker matches the versions people know, and so one can be changed alone once it is tested.

**Checked against the WebSim generator:** every profile's output was compared with the WebSim tool's own `generate()` for 126 combinations of version, script, spawn height and self-cleaning, and matched exactly. The one difference is the spawn height range (see Limits).

The 3D editor writes block placement through the selected profile. In 1.12 that means `setblock … minecraft:chain_command_block 1 replace {Command:"…",auto:1b}`: the facing as a number, and `replace`, which 1.12 needs before the NBT. (The WebSim reader leaves `replace` out there; I believe that is invalid in 1.12, so this tool includes it. Not tested in game.)

The version picker groups profiles by channel, and the selected profile is the one the generator uses. Adding another profile means one entry in `profiles.js` plus a test.

### Limits

- Output is limited to **32,500** characters, the most a command block accepts. Over that, the app shows an error and disables Copy.
- Beside the output, two labels show **Max Command Block Length: 32,500** and **Max Edited Command Block Length: 65,535**. 32,500 is the limit the app enforces. 65,535 is the largest string NBT can store (counted in bytes); it is **not documented as a command-block limit**, so the app does not enforce it. The "What these mean" note beside the labels says the same.
- The chain-block counter shows `N / 65,536` (the default `maxCommandChainLength`). `N` is counted from the generated structure; this machine uses none, so it is `0`.
- Spawn height accepts whole numbers from -16 to 255. Negative values spawn the machine below the player; the WebSim tool allows -16 to 64, and the upper bound here stays at 255 (my choice; the reference does not state any).

### Turning rows into command blocks

Press **Select rows** above the script, then choose rows by clicking row numbers, **dragging across them** (press on an unchosen row and drag to choose, press on a chosen row and drag to un-choose; dragging past the top or bottom scrolls), Shift-clicking for a range, or typing them (`1-5, 8`). The first chosen row becomes a repeating command block and every other chosen row a chain command block, all always active, written as `setblock` lines from the start position (default `~ ~-2 ~1`, in the syntax of the selected version). Rows you did not choose stay as they are. **Shape** is *Straight chain* (a line running east), *Square* or *Cube* (a snaking path in which each block faces the next). Blank and comment rows cannot be chosen. A warning appears when blocks would sit in the column Self-cleaning clears. The chosen rows are dropped if lines are added or removed, since the numbers would no longer point at the same commands. Not tested in game.

### Undo and redo

**Undo** and **Redo** sit above the script, and **Ctrl+Z**, **Ctrl+Y** and **Ctrl+Shift+Z** (Cmd on a Mac) work too, wherever focus is on the page, as long as the script is showing and you are not typing in another text box (those keep their own undo) or in an open dialog. They cover typing, pasting, row conversions, replacements, and scripts loaded from an example or an import, up to 200 steps. A burst of typing is one step (a pause of about a second starts a new one); a paste, a conversion or a replacement is a step of its own. The history is kept in memory only and starts again when the page is reloaded.

### Find and replace

**Find** opens a bar above the script (or press **Ctrl+F** with the cursor in the script). Lines that contain a match are tinted, and the line of the selected match is stronger. **Next** / **Previous** (or Enter / Shift+Enter in the Find box) move between matches, wrapping round; **Replace** replaces the selected match and moves on (if no match is selected yet, the first press only selects the next one); **Replace all** replaces every match and says how many. Options: **Match case**, **Whole word** (no letter, digit or underscore next to the match), and **Regular expression** (JavaScript syntax; `^` and `$` match at each line; `$1`, `$&` and `$<name>` work in the replacement). Plain search is literal, so characters like `(`, `@` and `$` need no escaping. A match of no characters is never counted or replaced. Over 20,000 matches are reported as "over". Every replacement can be undone with Ctrl+Z. A very costly regular expression can make the page slow, as in any editor.

### Command Reader

The **Reader** tab pulls commands out of pasted text or a structure file and imports them into the script.

1. Paste text and press **Read commands** (or Ctrl+Enter), or press **Open .nbt structure…** (or drop a file on the panel).
2. The preview shows the lines that will be added, how many are plain commands and how many place blocks, entries that were skipped (with the line and reason) and warnings.
3. Choose **Append** (after the existing commands) or **Replace** (the script is replaced, with a confirmation if it holds unsaved work), then **Import**, or **Cancel**. Nothing changes until Import.

**What carries a command decides how it is imported.** The reader looks at the NBT around each `Command` field:

- A `command_block_minecart` (or the 1.12 `commandblock_minecart`), and an **always-active impulse** command block, run once and in order, so they become the plain command.
- A **chain** block, a **repeating** block, and an impulse block that is not always active have to stay blocks, so they become `setblock` lines (`setblock ~ ~-2 ~1 minecraft:chain_command_block[facing=up]{Command:"…",auto:1}`), written in the syntax of the selected version.
- **Falling command blocks** are read too: `{id:falling_block,BlockState:{Name:chain_command_block},TileEntityData:{Command:"…",auto:1b}}`, the 26.3 compact `BlockState:chain_command_block`, the 26.3 `{id:…,properties:…}` form, and the 1.12 `Block:chain_command_block`.
- A `Command` with no carrier in the text is a plain command.

(The WebSim reader turns a plain minecart command into a non-always-active command block. This reader does not: a minecart command stays a command.)

**Options** (remembered in this browser):

- **Open nested one-commands:** a `summon falling_block …` inside a command is replaced by the commands inside it, in order, to any depth up to 12. Opened, they run inline; kept as a summon, a nested set starts a tick later as its own machine, so the timing can differ.
- **Read Command values inside other commands:** for example the command in `summon command_block_minecart ~ ~ ~ {Command:"…"}`, added after the command that holds it.
- **Keep always-active impulse blocks as blocks:** off by default.
- **Start position, layout, blocks per column, column spacing:** where and how the blocks are placed. *Straight columns* stack upward and step sideways by the spacing; *Square* and *Cube* snake along rows and layers, each block facing the next. A warning appears when blocks would sit in the column Self-cleaning clears.

**Structure files (`.nbt`):** gzip, zlib or raw files saved by a structure block. Every block becomes a `setblock` from the start position, with its block state and saved block data. Air is skipped (and counted in a warning). Always-active impulse command blocks become plain commands, as with pasted text. Command blocks keep the facing and conditional state saved in the file (the WebSim tool forced them to face up). Files over 8 MB, over 64 MB decompressed, or with over 20,000 blocks are refused. In 1.12 block states cannot be written, so only command blocks keep their facing; other blocks are placed in their default state, and their saved data is left out with a warning. For other versions, saved data such as chest contents is copied as it was saved and may need changes for the selected version (a warning says so).

**Supported input:**

- SNBT such as `Command:"say hi"` and `Command:'say hi'`, including the output of `/data get`.
- JSON-style keys: `"Command":"say hi"`.
- Item or block-entity data that contains a `Command` field, and lines pasted one per line.
- The summon command this tool generates (the nested `Command:\"…\"` inside the setblock cleanup minecart is not read as an extra command unless an option above is on).

**How it reads:** the text is tokenised, so a quoted string is one unit and a `Command:"…"` written inside another string is never mistaken for a field. Only the exact, case-sensitive key `Command` is read; `CustomName`, `LastOutput`, `command`, `Command2` and similar are ignored. Escapes `\\ \" \' \/ \n \r \t \b \f \s \xHH \uHHHH \UHHHHHHHH` are decoded; an unknown escape is kept as written and reported.

**Skipped, with a reason:** an empty value, a command containing a line break or control character (a script holds one command per line), a command starting with `#` (the script treats it as a comment), a value that is not a quoted string, and an unterminated string. Commands over 32,500 characters import with a warning. Commands matching the cleanup commands that Self-cleaning adds also give a warning.

**Known limitations:** it does not read Sponge `.schem`, Litematica, Bedrock `.mcstructure`, `.dat` or world files; the block type is inferred from the NBT near the field, so an unusual layout may be read as having no carrier (a plain command); the conditional state of a pasted command block is not carried over; text that is itself inside a quoted string (an escaped copy) is explained and skipped; input over 1,000,000 characters is refused; the preview lists the first 300 commands but imports all of them.

### Block state updater

The **Updater** tab converts the `BlockState` NBT in a pasted command between the 26.2 and 26.3 forms: `Name` ↔ `id` and `Properties` ↔ `properties`. Only keys directly inside a `BlockState:{…}` compound change, never other NBT or text. Going to 26.2, a compact `BlockState:redstone_block` is also written out as `{Name:redstone_block}`, because 26.2 does not accept the compact form (the WebSim updater leaves it as it is). Nested layers inside escaped `Command:"…"` strings are converted as well, with their escapes kept. `Time:1` is not added or removed; use the version picker to generate a command for another version.

### Block placer (`#/placer`)

A perspective 3D editor with 3D / Script / Settings tabs. Full rules are in `3D-EDITOR-REQUIREMENTS.md`; in short:

- **Size:** Width (x) × Height (y) × Length (z), 1 to 48 each, including the boundary. Origin (0, 0, 0) is the west, bottom, north corner; +x east, +y up, +z south.
- **Shell:** Floor (F), Wall (W), Ceiling (C) blocks (defaults bedrock / glass / bedrock; priority Floor, Ceiling, Wall). "Encased command blocks" turns the shell on or off.
- **Command blocks:** Impulse, Chain and Repeat, each with a facing, a command and an Always-active flag. They are emitted as `setblock … {Command:"…",auto:1}` individually, after the merged fill boxes.
- **Editing:** place, erase, select, restore, undo/redo, Clear all, default facing; edits survive resizing.
- **Generate command** produces the placement commands; **Add to script** appends, replaces or updates the script. Over-length output is warned about, never truncated.
- **Read script (3D):** paste `setblock` / `fill` commands to rebuild them as a structure. Unsupported commands are listed, not silently dropped.
- **My creations:** save, reopen, rename, delete; structures are stored with the script. Old script-only creations keep working.
- **Limits:** 16,000 blocks per structure, 48 per dimension, fill limit 32,768.

Known limitations: nothing was run in Minecraft; `[facing=…]` on command blocks and relative coordinates are unverified; block ids are checked for form only.

### Community library (`#/community`)

Browse and search shared structures and scripts, and open them in the editor. The library is a static file, `community.json`, so nothing is hosted or collected on a server and it costs nothing. It ships empty. **Publish** (from My creations) validates the item and produces a submission: open a prefilled GitHub issue (`Luka1756/Command-Assembler`), download the JSON, or copy it. A maintainer reviews it and adds the entry to `community.json`, then redeploys. Entries are deduplicated by a content hash. Real-time publishing would need a backend (e.g. a free-tier database plus moderation); none is included.

### Sharing and storage

- **Share setup** copies a link with the script and build settings in the URL fragment: a compressed `#setup=z1.…` link when shorter, otherwise the plain `#setup=…` form. Old links keep working. Structures are not included in links. The fragment is never sent to a server. Anyone with the link can read the script, so do not put secrets in scripts you share.
- Links are validated on open; damaged or unsupported links show an error and are ignored.
- Your working script, settings and **My creations** are stored in this browser's `localStorage` only.

## Verified vs assumed

| Item | Status |
| --- | --- |
| Output structure and exact text for `26.3+`, spawn height 1, self-cleaning on | **Verified** against the reference screenshot (including its 382-character count) |
| Character limit 32,500 and chain-block budget 65,536 | Labels **verified** from the screenshot; their meaning (command-block text limit, default `maxCommandChainLength`) is my reading |
| "Max Edited Command Block Length: 65,535" | Shown as requested. 65,535 matches the NBT string limit in bytes; **not documented** as a command-block limit and not enforced |
| `1.13` to `26.2` profiles (`Name` / `Properties` block states, `Time:1`) | Object form **checked against the official 26.3 Snapshot 7 notes**; the rest from the WebSim tool; output matches that tool exactly; **not tested in game**. That all four ranges share one output is WebSim's choice, not something I verified |
| `1.12–1.12.2` profile and its 3D editor syntax | From the WebSim tool and the 1.12 `setblock` syntax; the `replace` before NBT is my reading of that syntax; **not tested in game** |
| Updater: 26.2 ↔ 26.3 renames | Rename pairs **checked against the 26.3 Snapshot 7 notes** and agree with the WebSim updater; expanding compact block states for 26.2 is my addition; automated tests only |
| `26.4-snapshot-4` profile id and syntax | Id and the absence of relevant syntax changes **checked against official notes**; **not tested in game**; not confirmed as the final snapshot |
| Command Reader, carriers, nested sets, layouts | Covered by automated tests and run in a real browser; **not tested** against a real `/data get` or a placed chain in game. That a minecart command should stay a plain command is my reading, and differs from the WebSim reader |
| `.nbt` structure import | Decoder tested on binary files built by the test suite (gzip, zlib, raw, truncated, hostile) and one file in a real browser; **not tested** on files from a real structure block, nor the resulting `setblock` lines in game |
| Block placer geometry, priority rule, edits, history, command generation | Covered by automated tests, including a simulator that applies the generated commands to a block grid and compares it with the structure |
| Block placer picking and projection | Tested against an exact ray cast; mouse, touch, pinch and keyboard exercised in a real browser |
| Generated structure commands working in game | **Not tested** (no Minecraft available here) |
| Relative `~` coordinates meaning "this far from the player" | **Not verified**: they are relative to the command block minecart, whose position relative to the player was not confirmed |
| Fill limit 32,768 | From the Minecraft Wiki (default `commandModificationBlockLimit`); **not tested** in game |
| Cleanup depth `fill … ~-3 …` | Copied from one sample; **not known** whether the original varies it |
| Spawn height maps to the `~N` in the summon | Inferred from one sample (height 1 → `~1`) |
| Self-cleaning off = omit the two cleanup minecarts | **Assumed** from the setting's description |
| Output working in-game | **Not tested** (no Minecraft available here); test in a backup world |
| Tabs (Script, Settings) scroll to their section | **Assumed**; the reference shows only the tab strip |
| "Live" means the output updates as you type; Ctrl+Enter jumps to the output | **Assumed** |
| Example library: "My creations" and "Community library" as two sources feeding one dropdown | **Assumed** from the layout |
| The **Save current** / **Delete selected** controls for My creations | **Added**; the reference does not show how creations are made |
| Example scripts | Written for this project; they generate cleanly, but are **not run in-game** |

## Deliberately left out

- **Block placer extras:** block states, copy/paste, structures inside share links. (`.nbt` files can be read in the Command Reader, not written.)
- **Not ported from the WebSim version:** the first-person player mode in the 3D editor, group select / move / copy there, block textures and control remapping, its community library (it needs that site's server; this app has its own static one), and its `#simple=` / `#setup=` share links (this app has its own link format). Those were not asked for in the port so far, or need much more than a profile or a module.
- **The second toggle in Build settings.** It is hidden behind the tab strip in the screenshots, so its name and behaviour are unknown.
- **Accounts and any backend.** Community submissions are reviewed by hand (see above).

## Adding examples

Append an object to `examples.js` (`id`, `category`, `title`, `description`, `script`). `examples.test.js` checks it generates cleanly.

## Fonts

The interface uses system font stacks. The reference's typefaces could not be confirmed, so none are bundled. To use a specific font, add it with an `@font-face` rule and update `--font-sans` / `--font-mono` in `tokens.css`.

## Notes

Not affiliated with Mojang Studios or Microsoft. No licence file is included; add one before publishing if you want others to reuse the code.
