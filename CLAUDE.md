# sync-tab-scroll

This project uses [artifact-driven-dev](https://github.com/moui72/artifact-driven-dev).
See `.project/WORKFLOW.md` for the artifact list and skill commands, and
`.project/STATUS.md` for current artifact status and open questions.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/) format:
`<type>(<optional scope>): <description>`, e.g. `feat(client): add
light-mode theme toggle` or `fix(server): reset lobbyCursorTick on
playback start`. Common types: `feat`, `fix`, `refactor`, `test`, `docs`,
`chore`.

## Catalog

Song files live in `catalog/`, a separate private repo
(`kinda-bad/sts-catalog`) with its own `AGENTS.md`. To add a band member's
own version of a part, follow `docs/custom-parts.md`. Corrections to a song's
original tracks are recorded in `docs/catalog-patches.md`. Adding a whole
song (tab, lyrics, lyric timing, recording): `docs/adding-songs.md`.
