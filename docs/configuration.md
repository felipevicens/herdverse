# Configuration, languages, tokens and limits

## Configuration

An optional JSON file. The trusted base configuration is loaded from `--config PATH` or, if not given, from `config.json` in the plugin's config folder (`HERDR_PLUGIN_CONFIG_DIR`) or `~/.config/herdverse/config.json`. If a `./herdverse.json` also exists in the current folder, it can only override visual options (`lang`, `view`, `panelLines`, `species`). Flags take priority over the file, and URL parameters (`?scale=2`) take priority over everything. There is an example in [`herdverse.example.json`](../herdverse.example.json).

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

## Languages

The interface is in **English** (default) and **Spanish**. The viewer picks the language in this order:

1. `?lang=es` in the viewer address.
2. `"lang": "es"` in the configuration, or `--lang es` at startup.
3. The browser's language, which follows the operating system's.
4. English, if the browser's language is not available.

The terminal (`--help`, startup, configuration errors, demo texts) uses `--lang`, `HERDVERSE_LANG` or the usual `LC_ALL` and `LANG` variables. To add a language, create `web/i18n/<code>.js` with the same keys as `en.js` and register it in `web/i18n.js`; a test checks that no key is missing.

The bridge's error messages travel as a code and the viewer translates them; if one arrives without a translation, the bridge's English text is shown.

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

