<p align="center"><img src="docs/logo.png" alt="herdverse" width="420"></p>

A pixel-art world to watch and look after your [herdr](https://herdr.dev) agents.

Every agent is a small creature that works at its desk, goes for a coffee when it is free, celebrates when it finishes and raises a hand when it needs a permission. From the viewer you can read what it is doing, see its plan and answer it.

<p align="center"><img src="docs/herdverse-tour.gif" alt="herdverse tour: the cast of creatures, the agent states, answering a blocked agent and a compact" width="720"></p>

- **Free and open** (Apache 2.0).
- **Zero tokens while it runs.** It calls no model and no network. It only talks to herdr's local socket.
- **Any agent herdr detects** (Claude Code, Codex, Gemini, OpenCode and more). The agent type decides the creature's color and accessory.
- **Read-only by default.** Reading screens, reading histories and answering permissions are separate permissions that you turn on.

## Install

It is a herdr plugin. Node 20 or newer is required.

```sh
herdr plugin install felipevicens/herdverse
```

herdr shows a summary of what it is going to run and asks you to confirm. To update: `herdr plugin update`. To remove it: `herdr plugin uninstall herdverse`.

## Open it

From herdr, with the plugin action picker or `herdr plugin action invoke`:

| Action | What it does |
|---|---|
| `herdverse.demo` | simulated agents; it does not touch yours. Good for trying it out |
| `herdverse.open` | your real agents, **read-only** |
| `herdverse.open-controls` | your real agents with every permission |

Each action opens a herdr tab where the bridge runs, and the browser opens the viewer. If it does not open, copy the `viewer:` address from that tab. **Close the tab to stop it.**

On WSL, the browser is opened with `wslview`. Ubuntu on WSL ships `xdg-open` but not `wslview`, and then nothing opens. Install it once, close the Herdverse tab and run the action again:

```sh
sudo apt update && sudo apt install -y wslu
```

Without the plugin, with the repo cloned: `node bridge/cli.mjs --demo` (simulated agents) or `node bridge/cli.mjs` (your agents, with herdr running).

## What you see

| herdr state | What the creature does |
|---|---|
| `working` | works at its desk, facing away |
| `blocked` | raises a hand with a red `!` alert |
| `done` | jumps with confetti and a green `✓` alert |
| `idle` | walks around, sits on the sofa, plays the arcade or gets coffee |
| `unknown` | shows up as a grey ghost |

Every herdr workspace is a room, four at a time (a pager `‹ 1/2 ›` appears if you have more; the tag turns red if an agent on another page is blocked). Hover a creature for its title, state, tokens and folder. For Claude agents a thin bar shows how much context each one has, and when it drops (a compact or a `/clear`) the creature goes to the trash bin in the lounge and tosses some papers.

## Permissions

Anything beyond "just looking" is a flag you turn on.

| Flag | What it allows |
|---|---|
| (none) | see states and tokens |
| `--allow-read` | open the agent's terminal on click |
| `--allow-history` | history tab: messages, tools, plans and tasks of the Claude session |
| `--allow-actions` | accept once, reject or go to the pane of a blocked agent |
| `--allow-mode` | change the permission mode and the model from the panel |
| `--allow-input` | type a line to the agent from the panel |
| `--allow-launch` | open a new session, and close an agent |

`--anonymize` hides titles, paths and sessions. Answering permissions never sends a fixed key, re-checks the agent right before sending and never picks "don't ask again". Details, and every safeguard, in [docs/permissions.md](docs/permissions.md).

## Configuration

An optional `config.json` in the plugin's config folder (`herdr plugin config-dir herdverse`) changes the language, the look and the permissions. See [docs/configuration.md](docs/configuration.md) and [`herdverse.example.json`](herdverse.example.json). The interface is in English and Spanish.

## Limits

- Tested with herdr 0.9.0 and Claude Code 2.1 on Linux (WSL2). **Windows and macOS are not verified.**
- herdr's APIs still change before its 1.0.
- Codex and agy do not have the context bar yet.

## Contributing

Issues and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md): it covers how to report a bug, propose a change, run the tests and what a good PR looks like. Security problems go through [SECURITY.md](SECURITY.md), not a public issue.

## License

Apache License 2.0, see [`LICENSE`](LICENSE). Third-party notices, typography and art in [`NOTICE.md`](NOTICE.md).
