# Permissions and safety

Everything herdverse can do beyond "just looking" is behind a flag you turn on yourself. This page explains each one and the safeguards behind it.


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

## How it answers permissions

Answering a permission from the browser is delicate, so there are several safeguards:

- It only answers Claude's permission prompts. With other agents you can read and jump to the pane (the mode change also works for agy and Codex, and Codex's folder trust prompt can be answered too).
- It reads the options on the screen and picks by their text (exactly `Yes` or `No`). It never sends a fixed number, because the order changes with the question. It never picks "don't ask again" or "switch to auto mode".
- Before sending, and right as it sends, it checks that the agent is still blocked and has the same state sequence you saw. If something changed, it sends nothing.
- Forms with Claude's own options (the ones ending in "Enter to select") appear as one button per option. The bridge moves the selection with the arrow keys, checks on screen that it landed on that option and only then presses Enter. "Type something" and "Chat about this" are not offered.
- The folder trust prompt is a separate action: a "Trust this folder" button, which asks you to confirm by showing the path, and only if the prompt is recognized in full. It is never accepted as "Accept once".
- The request requires its own origin, a token in a header and a small JSON body.

## Changing the mode of Claude, agy and Codex

With `--allow-mode` the panel shows four buttons (Manual, Edit, Plan, Auto) and marks the mode the agent shows in its footer. It works with Claude Code, with Antigravity (`agy`) and with Codex, which only toggles between normal and plan (it shows "Plan mode" at the right of its last line), so its panel shows only those two buttons. All of them change mode with Shift+Tab, which is a cycle (agy goes through it in another order and shows the mode at the right of its last line, with no label when it is manual), so the bridge presses one key at a time, reads the footer after each press and stops when it arrives. If it goes all the way around without arriving (for example, a Claude without auto mode), it stops and says so. It does not change the mode while the agent is blocked on a question. Switching to **Auto** asks for confirmation, because Claude stops asking about permissions.

## Changing the model

With `--allow-mode` the panel has a **Model** button. When you press it, the bridge types `/model` into the agent (so it only works with a free agent, just like typing it a line), reads the models offered by its own selector, closes it and shows them to you as buttons. When you pick one, it moves the selection to it, checks on screen that it landed there and confirms. The models and their names are the ones each agent gives, not a fixed list.

What gets saved, according to what I checked with each agent (2026-12-04):

- **Claude:** uses the "this session only" key, so it does not change your default model.
- **Codex:** also this session only (it accepts the reasoning level the selector marks).
- **agy:** its selector saves the chosen model as the default for new sessions. That is why the viewer asks for confirmation before changing it.

If Claude's conversation is already cached, Claude warns ("Switch model?") that changing the model makes it reread the whole history on the next message: it is slower and uses more tokens. The bridge never accepts that warning on its own: it cancels it and the viewer asks you; if you accept, it repeats the change and presses "Yes, switch to ..." only if the warning is about the model you asked for. Every time you open the model list, Claude's history records a couple of `/model` lines ("Kept model as ..."), because the bridge opens and closes its selector.

The reasoning level is not touched. If an agent's selector changes its look and is not recognized, the button fails without pressing anything and you can change it in herdr's panel.

## Each agent's context

For Claude agents, the viewer shows how much context each one has **without touching the agent**: it is what was sent to the model in its last response (input, cache reads and cache creation from the transcript), so it updates while the agent works and costs nothing. You see it in the hover box (`ctx 161k/600k · 27%`), in the panel header and as a thin bar under each creature that goes from green to amber to red.

The context limit is not in the transcript. It is the "Auto-compact window" that `/context` shows, that is, Claude's `autoCompactWindow` setting, and it is read from its settings: `.claude/settings.local.json` and `.claude/settings.json` in the agent's folder and, failing that, `~/.claude/settings.json`. Only that number is read. If Claude does not have it set, the usage is shown without a percentage, and you can give herdverse a limit in the configuration (`contextWindow`, per model, which takes priority over Claude's):

```json
{ "contextWindow": { "claude-sonnet-5-5": 600000, "default": 200000 } }
```

`default` is used when there is no other limit. Codex and agy do not have this bar yet (I have not found where they store the data), but they do have the button below.

With `--allow-input`, the Claude and agy panel has a **Context** button: it types `/context` into the agent (only if it is free), waits for it to finish painting and shows you the "Context Usage" block exactly as the agent shows it, with its colors and the breakdown by category. The command stays in the agent's history, just like with `/model`.

**Compact.** The viewer notices a compact in three ways, all from local data and without touching the agent: the `compact_boundary` line that Claude writes in the transcript the moment it compacts (automatic or `/compact`), a drop of the context between two consecutive responses (older Claude versions, or when the context is trimmed in place), and a new session in the same pane (`/clear`). Then the creature leaves its desk, goes to the lounge's trash bin, tosses some papers and goes back to work. Synthetic error messages do not count. Old compacts are not replayed when you open the viewer, only the ones that happen while it is open.

## Typing to the agent

`--allow-input` is the most delicate permission, because what you type is run by an agent with your permissions. That is why:

- It is a separate flag from `--allow-actions`.
- Only one line (800 characters at most) and no control characters.
- It is never sent while the agent is blocked on a question: there you answer with the buttons. The bridge checks it and herdr also rejects it on its own.
- Esc inside the line only leaves it; Esc outside closes the panel.

"Go to pane" focuses that pane in herdr (it changes workspace and tab), but the browser stays in front: you have to look at your terminal to see it.

## Opening a new session

With `--allow-launch` the **+ Session** button appears. You pick the agent (Claude, Codex or agy) and the folder in a tree that starts at your home folder: press the arrow to open a level and the name to pick it. You can also type the path by hand, and the folders of the agents you already see appear as shortcuts. The tree only shows folder names (never files), hides the ones starting with a dot unless you ask for them and is requested from the bridge level by level, with the same permission. It is a separate permission, because it starts a new process with your permissions, and it does not imply reading screens. What the bridge does:

- Validates that the agent is one of the three and that the path is absolute, one line and a folder that exists.
- Opens a tab in the workspace that already has that folder or, if there is none, a new workspace, without taking your focus.
- Waits for the shell to start, enters the folder and checks with herdr that it is really there. If not, it closes what it created and starts nothing.
- Starts the agent with no arguments and without sending it any text, so it uses no tokens. A new folder gets the agent's trust prompt (Claude's or Codex's), which is answered with the panel button.
- Only one opening at a time, with a couple of seconds of wait between them. It is not available with `--demo` or `--anonymize`.

With the same permission, each agent's panel has the **Close agent** button. It asks for confirmation (with the agent's name, type and folder, and an extra warning if it is working) and, if you accept, closes its pane in herdr: the process ends and anything unsaved is lost. The bridge only checks the permission and that the pane exists; the confirmation belongs to the viewer.

## Bridge security

The bridge listens only on `127.0.0.1`, requires a random token that is new on every start, validates `Host` and `Origin` (against DNS rebinding and other web pages) and sends no CORS headers. The text of terminals and histories is always painted as text, never as HTML.

When opening the browser on Linux/macOS, the bridge uses a one-time boot code (`?code=`) through a temporary HTML file (`0600`) in `HERDR_PLUGIN_STATE_DIR` (or `/tmp` outside the plugin) and exchanges it for the session token in a header, so the token does not end up in the process list, the history or `Referer`. On WSL/Windows the one-time code is passed with a short expiry (60 s); with `--no-open` no process is launched and you copy the URL. Keep in mind that herdr plugins do not run in a sandbox: `herdverse.open` runs read-only and `herdverse.open-controls` turns on every permission (if you prefer granular permissions, use `herdverse.open` together with `HERDR_PLUGIN_CONFIG_DIR/config.json`).

