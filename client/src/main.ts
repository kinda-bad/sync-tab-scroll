import { mount } from 'svelte';
import App from './App.svelte';
import { startSessionPersistence } from './session/session-persistence';
import { startDocumentTheme } from './preferences/theme';
import { loadAccount } from './account/account';
import { captureInviteFromUrl, redeemPendingInvite } from './account/invite';
import { __getPlaybackPositionForE2E } from './playback/playback-engine';
import './styles/tokens.css';
import './styles/motifs.css';
import './styles/alphatab.css';
import './lyrics/lyrics.css';
import './styles/horizontal-view.css';

// Read-only e2e test hook (T019, tasks-recording-drift-foundation) — no
// other window-reachable handle on the engine exists in the real (non-CT)
// build. See __getPlaybackPositionForE2E's own doc comment.
(window as unknown as { __getPlaybackPositionForE2E: typeof __getPlaybackPositionForE2E }).__getPlaybackPositionForE2E =
  __getPlaybackPositionForE2E;

startSessionPersistence();
// The document palette follows the theme preference for the page's lifetime.
startDocumentTheme();
// Resolve /me on load (ui.md Account & Sign-In). Fire-and-forget: the account
// store starts 'unknown' and updates when this resolves; a server with no DB
// resolves to 'unavailable' (affordances absent), never blocking boot.
// An invite link (`?invite=`) is remembered first and redeemed as soon as
// the person is signed in, here or after the sign-in round trip.
captureInviteFromUrl();
void loadAccount().then((state) => {
  if (state.status === 'signed-in') void redeemPendingInvite();
});
mount(App, { target: document.getElementById('app')! });
