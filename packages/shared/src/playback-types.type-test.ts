/**
 * Compile-time type assertions pinning the playback vocabulary (constitution
 * Principle VI): `PlaybackSource`, `PlaybackAction` and `PlaybackStatus` are
 * each declared once and every field that carries one of them uses the name.
 * Type-checked by `pnpm check` (tsc --noEmit); emits no runtime behavior.
 */
import type { ClientMessage, PlaybackAction, PlaybackSource, PlaybackState, PlaybackStatus, Session } from './index.js';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Expect<T extends true> = T;

type _Source = Expect<Equal<PlaybackSource, 'synth' | 'recording'>>;
type _Action = Expect<Equal<PlaybackAction, 'start' | 'pause' | 'resume' | 'stop' | 'seek'>>;
type _Status = Expect<Equal<PlaybackStatus, 'stopped' | 'running' | 'paused'>>;

type _SessionSource = Expect<Equal<Session['playbackSource'], PlaybackSource>>;
type _StateStatus = Expect<Equal<PlaybackState['status'], PlaybackStatus>>;
type _SourceSet = Expect<Equal<Extract<ClientMessage, { type: 'playback-source-set' }>['source'], PlaybackSource>>;
type _Control = Expect<Equal<Extract<ClientMessage, { type: 'playback-control' }>['action'], PlaybackAction>>;
