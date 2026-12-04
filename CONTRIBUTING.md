# Contributing to herdverse

Thanks for wanting to help. herdverse is a small, local, zero-dependency tool, and the goal is to keep it that way: easy to read, easy to trust.

## Reporting a bug or asking for something

Open an [issue](../../issues/new/choose) and pick a template.

- **Bug:** say what you did, what you expected and what happened. Include your herdr version (`herdr --version`), Node version, operating system and the agent involved (Claude, Codex, Gemini...). If it is visual, a screenshot or a short GIF helps a lot. Running with `--demo` or `--anonymize` is a good way to share one without leaking your own paths or titles.
- **Idea:** describe the problem you have first, then what you would like. Small, focused ideas get answered faster than big ones.
- **Security:** do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## Sending a pull request

1. Fork the repo and create a branch from `main`.
2. Make a focused change: one thing per pull request.
3. Run the tests: `npm test`. They have no dependencies and take a few seconds. Add or update a test for anything you change in `bridge/` or `web/`.
4. Open the pull request and fill in the template. Say what changed and why, and how you checked it.

Only the maintainer can merge into `main`, and every change goes through a pull request and a review. Please be patient: it is a side project.

## What to keep in mind

- **No runtime dependencies.** If a change needs one, open an issue first to talk about it.
- **No network, no tokens.** herdverse must keep working with zero calls to any model or remote service.
- **Read-only by default.** A feature that acts on an agent (answers, types, opens, closes) must sit behind its own flag, and must re-check the agent's state right before acting. See [docs/permissions.md](docs/permissions.md) before touching `bridge/actions.mjs`.
- **Text is text.** Anything that comes from a terminal or a transcript is painted as text, never as HTML.
- **Match the surrounding code:** naming, comment density and idiom. The code and the docs are in English; the viewer and the CLI are translated through `web/i18n/` (add each new string to both `en.js` and `es.js`; a test checks that none is missing).
- **Art:** the creatures are original. Do not add logos or third-party art. See [NOTICE.md](NOTICE.md).

## Running it while you work

```sh
npm test                    # all tests
node bridge/cli.mjs --demo  # the viewer with simulated agents, no herdr needed
node bridge/cli.mjs         # your real agents, with herdr running
```

Useful URL parameters while developing: `?q=1` (lightest drawing quality), `?lang=es`, `?scale=2`.

## Licensing

By sending a pull request you agree that your contribution is licensed under the [Apache License 2.0](LICENSE), like the rest of the project.
