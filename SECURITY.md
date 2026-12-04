# Security policy

herdverse can read agent screens and, if you turn the flags on, answer permission prompts and type to agents. That makes security reports important.

## Reporting a vulnerability

Please **do not open a public issue**. Use GitHub's private reporting: go to the repository's **Security** tab and choose **Report a vulnerability**.

Include what you found, how to reproduce it and what an attacker could do. You will get an answer as soon as possible; this is a side project, so please allow a few days.

## What is in scope

- The bridge accepting requests it should not (origin, token, `Host` checks).
- Anything that makes herdverse send a key or text to an agent without the matching flag or without the checks described in [docs/permissions.md](docs/permissions.md).
- Content from a terminal or a transcript being rendered as HTML or script in the viewer.

## Supported versions

Only the latest commit on `main`.
