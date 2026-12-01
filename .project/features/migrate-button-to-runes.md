---
slug: migrate-button-to-runes
status: backlogged
logged: 2026-12-01
---

Migrate `Button.svelte` from legacy `export let` props to Svelte 5 runes (`$props`), as the constitution's Quality Standards ask of a legacy component when it is touched (user, 2026-12-01).
Why: PR #111 added Button's `tooltip` prop in legacy mode as an owner-approved exception to that rule, so the migration is owed. Button is used across the app; check how callers pass content and click handlers before changing its API.
