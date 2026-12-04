<p align="center"><img src="docs/logo.png" alt="herdverse" width="420"></p>

A pixel-art world to watch and look after your [herdr](https://herdr.dev) agents.

Every agent is a small creature that works at its desk, goes for a coffee when it is free, celebrates when it finishes and raises a hand when it needs a permission. From the viewer itself you can read what it is doing, see its plan and answer it.

It is a local, free, zero-token viewer. It shows every AI agent herdr detects (Claude Code, Codex, Gemini, OpenCode and more) as a creature in a live world, alerts you when one is blocked, and can optionally show its terminal and history and accept or reject Claude permission prompts. There is a demo action that needs no agents.

<p align="center"><img src="docs/herdverse-tour.gif" alt="herdverse tour: the cast of creatures, the agent states, answering a blocked agent and a compact" width="720"></p>

## What it promises

- **Free and open** (Apache 2.0).
- **Zero tokens while it runs.** It calls no model and no network. It only talks to herdr's local socket.
- **Any agent herdr detects.** The agent type decides the creature's color and accessory.
- **Read-only by default.** Reading screens, reading histories and answering permissions are separate permissions, and you have to ask for them.

## Install

It is a herdr plugin. Once:

```sh
herdr plugin install felipevicens/herdverse
```

(Published at https://github.com/felipevicens/herdverse.) herdr shows a summary of what it is going to run and asks you to confirm. Node 20 or newer is required.

## Open it

From herdr, with the plugin action picker or with `herdr plugin action invoke`:

| Action | What it does |
|---|---|
| `herdverse.demo` | simulated agents (with fake permissions, plans and history); it does not touch your agents. Good for trying it out and for recording |
| `herdverse.open` | your real agents, **read-only** |
| `herdverse.open-controls` | your real agents with every permission: read screens and history, answer permissions, type, change mode and open sessions |

Each action opens a herdr tab where the bridge runs, and the browser opens the viewer by itself. If it does not open, copy the `viewer:` address you will see in that tab. **Close the tab to stop it.**

To open it with a shortcut, add this to your herdr `config.toml`:

```toml
[[keys.command]]
key = "prefix+v"
type = "plugin_action"
command = "herdverse.open"
description = "herdverse"
```

To update: `herdr plugin update`. To remove it: `herdr plugin uninstall herdverse`.

The permissions of `herdverse.open-controls` are the ones behind the flags below. If you want different ones, or a different look, create `config.json` in the plugin's config folder (`herdr plugin config-dir herdverse`) and herdverse will use it without asking anything else.

## Try it without the plugin

With the repo cloned and nothing installed: `node bridge/cli.mjs --demo`. With your agents, with herdr running: `node bridge/cli.mjs`.

## What you see

| herdr state | What the creature does |
|---|---|
| `working` | works at its desk, facing away |
| `blocked` | raises a hand with a red `!` alert |
| `done` | jumps with confetti and a green `✓` alert |
| `idle` | walks around the room, sits on the sofa, plays the arcade or gets coffee |
| `unknown` | shows up as a grey ghost |

Every herdr workspace is a room. Four rooms are shown at a time: if you have more, a pager `‹ 1/2 ›` appears in the header (use the mouse or the `←` and `→` keys). The tag for agents on other pages turns red if any of them is blocked. The room header adds up its agents' tokens (`↑` input, `↓` output, `◇` cache reads) and drops them from the right if the room is too narrow for all of them. The tab title counts the blocked agents and, if you allow it, the browser notifies you when one gets blocked while the tab is hidden.

The agent type under each creature has its own color: `claude` in orange, `codex` in blue and `agy` in rainbow, with a rainbow that runs through the letters.

Hover a creature to see its title, state, tokens and folder.

## Permissions

Anything beyond "just looking" has to be turned on with a flag.

| Flag | What it allows |
|---|---|
| (none) | see states and tokens |
| `--allow-read` | open the agent's terminal on click: screen and last lines |
| `--allow-history` | history tab: messages, tools, **plans** and tasks of the Claude session |
| `--allow-actions` | besides reading, **accept once**, **reject** or **go to the pane** of a blocked agent |
| `--allow-mode` | besides reading, **change the permission mode and the model of Claude, agy or Codex** from the panel (modes: manual, edit, plan or auto; Codex only has normal and plan) |
| `--allow-launch` | **open a new session** of Claude, Codex or agy in a folder, from the "+ Session" button, and **close an agent** with the panel's "Close agent" button |
| `--allow-input` | besides reading, **type a line** to the agent from the panel, like typing it and pressing Enter |

`--no-allow-read`, `--no-allow-history`, `--no-allow-actions`, `--no-allow-input`, `--no-allow-mode` and `--no-allow-launch` turn a permission off even if the config file turns it on. `--no-tokens` disables the token sum. `--anonymize` hides titles, paths and sessions, so it cannot be combined with reading or history.

### How it answers permissions

Answering a permission from the browser is delicate, so there are several safeguards:

- It only answers Claude's permission prompts. With other agents you can read and jump to the pane (the mode change also works for agy and Codex, and Codex's folder trust prompt can be answered too).
- It reads the options on the screen and picks by their text (exactly `Yes` or `No`). It never sends a fixed number, because the order changes with the question. It never picks "don't ask again" or "switch to auto mode".
- Before sending, and right as it sends, it checks that the agent is still blocked and has the same state sequence you saw. If something changed, it sends nothing.
- Forms with Claude's own options (the ones ending in "Enter to select") appear as one button per option. The bridge moves the selection with the arrow keys, checks on screen that it landed on that option and only then presses Enter. "Type something" and "Chat about this" are not offered.
- The folder trust prompt is a separate action: a "Trust this folder" button, which asks you to confirm by showing the path, and only if the prompt is recognized in full. It is never accepted as "Accept once".
- The request requires its own origin, a token in a header and a small JSON body.

### Changing the mode of Claude, agy and Codex

With `--allow-mode` the panel shows four buttons (Manual, Edit, Plan, Auto) and marks the mode the agent shows in its footer. It works with Claude Code, with Antigravity (`agy`) and with Codex, which only toggles between normal and plan (it shows "Plan mode" at the right of its last line), so its panel shows only those two buttons. All of them change mode with Shift+Tab, which is a cycle (agy goes through it in another order and shows the mode at the right of its last line, with no label when it is manual), so the bridge presses one key at a time, reads the footer after each press and stops when it arrives. If it goes all the way around without arriving (for example, a Claude without auto mode), it stops and says so. It does not change the mode while the agent is blocked on a question. Switching to **Auto** asks for confirmation, because Claude stops asking about permissions.

### Changing the model

With `--allow-mode` the panel has a **Model** button. When you press it, the bridge types `/model` into the agent (so it only works with a free agent, just like typing it a line), reads the models offered by its own selector, closes it and shows them to you as buttons. When you pick one, it moves the selection to it, checks on screen that it landed there and confirms. The models and their names are the ones each agent gives, not a fixed list.

What gets saved, according to what I checked with each agent (2026-12-04):

- **Claude:** uses the "this session only" key, so it does not change your default model.
- **Codex:** also this session only (it accepts the reasoning level the selector marks).
- **agy:** its selector saves the chosen model as the default for new sessions. That is why the viewer asks for confirmation before changing it.

If Claude's conversation is already cached, Claude warns ("Switch model?") that changing the model makes it reread the whole history on the next message: it is slower and uses more tokens. The bridge never accepts that warning on its own: it cancels it and the viewer asks you; if you accept, it repeats the change and presses "Yes, switch to ..." only if the warning is about the model you asked for. Every time you open the model list, Claude's history records a couple of `/model` lines ("Kept model as ..."), because the bridge opens and closes its selector.

The reasoning level is not touched. If an agent's selector changes its look and is not recognized, the button fails without pressing anything and you can change it in herdr's panel.

### Each agent's context

For Claude agents, the viewer shows how much context each one has **without touching the agent**: it is what was sent to the model in its last response (input, cache reads and cache creation from the transcript), so it updates while the agent works and costs nothing. You see it in the hover box (`ctx 161k/600k · 27%`), in the panel header and as a thin bar under each creature that goes from green to amber to red.

The context limit is not in the transcript. It is the "Auto-compact window" that `/context` shows, that is, Claude's `autoCompactWindow` setting, and it is read from its settings: `.claude/settings.local.json` and `.claude/settings.json` in the agent's folder and, failing that, `~/.claude/settings.json`. Only that number is read. If Claude does not have it set, the usage is shown without a percentage, and you can give herdverse a limit in the configuration (`contextWindow`, per model, which takes priority over Claude's):

```json
{ "contextWindow": { "claude-sonnet-5-5": 600000, "default": 200000 } }
```

`default` is used when there is no other limit. Codex and agy do not have this bar yet (I have not found where they store the data), but they do have the button below.

With `--allow-input`, the Claude and agy panel has a **Context** button: it types `/context` into the agent (only if it is free), waits for it to finish painting and shows you the "Context Usage" block exactly as the agent shows it, with its colors and the breakdown by category. The command stays in the agent's history, just like with `/model`.

**Compact.** When a Claude agent's context drops between two consecutive responses (normally it only grows), the viewer takes it for a compact: the creature leaves its desk, goes to the lounge's trash bin, tosses some papers and goes back to work. A `/clear` causes a similar drop and is treated the same. Old compacts are not replayed when you open the viewer, only the ones that happen while it is open.

### Typing to the agent

`--allow-input` is the most delicate permission, because what you type is run by an agent with your permissions. That is why:

- It is a separate flag from `--allow-actions`.
- Only one line (800 characters at most) and no control characters.
- It is never sent while the agent is blocked on a question: there you answer with the buttons. The bridge checks it and herdr also rejects it on its own.
- Esc inside the line only leaves it; Esc outside closes the panel.

"Go to pane" focuses that pane in herdr (it changes workspace and tab), but the browser stays in front: you have to look at your terminal to see it.

### Opening a new session

With `--allow-launch` the **+ Session** button appears. You pick the agent (Claude, Codex or agy) and the folder in a tree that starts at your home folder: press the arrow to open a level and the name to pick it. You can also type the path by hand, and the folders of the agents you already see appear as shortcuts. The tree only shows folder names (never files), hides the ones starting with a dot unless you ask for them and is requested from the bridge level by level, with the same permission. It is a separate permission, because it starts a new process with your permissions, and it does not imply reading screens. What the bridge does:

- Validates that the agent is one of the three and that the path is absolute, one line and a folder that exists.
- Opens a tab in the workspace that already has that folder or, if there is none, a new workspace, without taking your focus.
- Waits for the shell to start, enters the folder and checks with herdr that it is really there. If not, it closes what it created and starts nothing.
- Starts the agent with no arguments and without sending it any text, so it uses no tokens. A new folder gets the agent's trust prompt (Claude's or Codex's), which is answered with the panel button.
- Only one opening at a time, with a couple of seconds of wait between them. It is not available with `--demo` or `--anonymize`.

With the same permission, each agent's panel has the **Close agent** button. It asks for confirmation (with the agent's name, type and folder, and an extra warning if it is working) and, if you accept, closes its pane in herdr: the process ends and anything unsaved is lost. The bridge only checks the permission and that the pane exists; the confirmation belongs to the viewer.

### Bridge security

The bridge listens only on `127.0.0.1`, requires a random token that is new on every start, validates `Host` and `Origin` (against DNS rebinding and other web pages) and sends no CORS headers. The text of terminals and histories is always painted as text, never as HTML.

When opening the browser on Linux/macOS, the bridge uses a one-time boot code (`?code=`) through a temporary HTML file (`0600`) in `HERDR_PLUGIN_STATE_DIR` (or `/tmp` outside the plugin) and exchanges it for the session token in a header, so the token does not end up in the process list, the history or `Referer`. On WSL/Windows the one-time code is passed with a short expiry (60 s); with `--no-open` no process is launched and you copy the URL. Keep in mind that herdr plugins do not run in a sandbox: `herdverse.open` runs read-only and `herdverse.open-controls` turns on every permission (if you prefer granular permissions, use `herdverse.open` together with `HERDR_PLUGIN_CONFIG_DIR/config.json`).

## Languages

The interface is in **English** (default) and **Spanish**. The viewer picks the language in this order:

1. `?lang=es` in the viewer address.
2. `"lang": "es"` in the configuration, or `--lang es` at startup.
3. The browser's language, which follows the operating system's.
4. English, if the browser's language is not available.

The terminal (`--help`, startup, configuration errors, demo texts) uses `--lang`, `HERDVERSE_LANG` or the usual `LC_ALL` and `LANG` variables. To add a language, create `web/i18n/<code>.js` with the same keys as `en.js` and register it in `web/i18n.js`; a test checks that no key is missing.

The bridge's error messages travel as a code and the viewer translates them; if one arrives without a translation, the bridge's English text is shown.

## Configuration

An optional JSON file. The trusted base configuration is loaded from `--config PATH` or, if not given, from `config.json` in the plugin's config folder (`HERDR_PLUGIN_CONFIG_DIR`) or `~/.config/herdverse/config.json`. If a `./herdverse.json` also exists in the current folder, it can only override visual options (`lang`, `view`, `panelLines`, `species`). Flags take priority over the file, and URL parameters (`?scale=2`) take priority over everything. There is an example in [`herdverse.example.json`](herdverse.example.json).

```json
{
  "lang": "en",
  "view": { "scale": 1.6, "bg": "slow", "cell": 8, "look": "agent" },
  "panelLines": 400,
  "species": {
    "claude": { "accessory": "scarf", "eyes": "chevron" },
    "aider":  { "accessory": "wizard", "eyes": "dots", "color": "#38bdf8" }
  }
}
```

- `lang`: interface language, `en` or `es`. Without it, the browser's wins.
- `view.scale`: size of the creatures (0.5 to 4). `view.bg`: `still`, `slow` or `full` for the animated background. `view.cell`: size of the background grid.
- `view.look`: `agent` (default) gives each agent its own color, accessory and eyes, stable per pane; `species` makes all agents of the same type identical.
- `species.<type>`: `accessory` (`cap`, `sunglasses`, `scarf`, `guitar`, `maracas`, `headphones`, `party`, `crown`, `wizard`, `mustache` or `none`), `eyes` (`chevron`, `ticks`, `dots`, `caret`) and `color`. With `view.look` set to `species`, a type you have not configured gets a stable accessory and eyes based on its name; whatever you set here also wins over each agent's randomness.
- The permissions (`allowRead`, `allowHistory`, `allowActions`, `allowInput`, `allowMode`, `allowLaunch`) **are not accepted in a `herdverse.json` in the current folder**, because it could come from someone else's repository. Put them in the plugin's config folder, in `~/.config/herdverse/config.json` or use `--config`.

The file is validated at startup and the errors are all reported together.

## Tokens

For Claude agents, the `usage` field of their transcript (`~/.claude/projects/...`) is summed, subagents included. Only those numbers are read, never the content of the conversation. Every message appears several times in the file, so it is counted once per identifier. It is usage, not money: the real cost depends on the model and your plan.

## Requirements and limits

- Node 20 or newer and [herdr](https://herdr.dev) running. Tested with herdr 0.9.0 and Claude Code 2.1.
- Tested on Linux (WSL2). **Windows and macOS are not verified** (the plugin manifest declares linux and macos; on Windows herdr uses a named pipe that the bridge does not speak yet); herdr uses a Unix socket and its path can vary. `HERDR_SOCKET` or `--socket PATH` are accepted.
- herdr's APIs still change before its 1.0.
- The panel's terminal keeps herdr's colors and styles (bold, underline, 16, 256 and 24-bit colors; the first 16 use a dark palette of its own, not your terminal's theme). It refreshes by reading only the agent's visible screen, which does not touch it. The **Full history** button loads the whole scrollback once; herdr has to scroll the agent's screen to read it, so for a second or two you will see that terminal move in herdr. With the browser tab hidden nothing is read.
- The history reads the last 3 MB of the transcript.
- If your Claude starts in auto mode, it does not ask permissions and there is nothing to answer.
- The viewer draws at up to 3x resolution on large or high-density screens so the text stays sharp; `?q=1` forces the lightest mode.

## Development

```sh
npm test          # 197 tests, no dependencies
npm run demo      # the viewer with simulated agents
```

It has no runtime dependencies. The structure is `bridge/` (Node bridge: socket client, state, server, actions, history and tokens) and `web/` (the viewer, on Canvas 2D). The logo is generated by `assets/logo/make-logo.py`.

## License

Apache License 2.0, see [`LICENSE`](LICENSE). Third-party notices, typography and art in [`NOTICE.md`](NOTICE.md).
