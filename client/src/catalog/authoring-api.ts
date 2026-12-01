/**
 * The in-app authoring HTTP calls (ui.md In-App Authoring, Phase 2), kept
 * out of AuthoringModal.svelte so the component only holds form state. Each
 * call resolves to a result, never throws: the modal shows `error` inline,
 * next to the form (ui.md: authoring errors are not toasts).
 */

export type ApiResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface CatalogueOwner {
  userId: string;
  displayName: string;
}

export interface NewCatalogue {
  slug: string;
  name: string;
  visibility: 'public' | 'private';
  /** Sent only for a private catalogue. */
  key: string;
}

export interface NewSong {
  artist: string;
  title: string;
  submitterName: string;
  file: File;
}

const NETWORK_ERROR = 'Network error — please try again.';

function cataloguePath(catalogueId: string, rest: string): string {
  return `/catalogues/${encodeURIComponent(catalogueId)}/${rest}`;
}

async function requestJson<B extends { error?: string }>(url: string, init?: RequestInit): Promise<{ res: Response; body: B } | { error: string }> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json()) as B;
    return { res, body };
  } catch {
    return { error: NETWORK_ERROR };
  }
}

export async function createCatalogue({ slug, name, visibility, key }: NewCatalogue): Promise<ApiResult<{ catalogueId: string }>> {
  const reply = await requestJson<{ ok?: boolean; catalogueId?: string; error?: string }>('/catalogues', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ slug, name, visibility, key: visibility === 'private' ? key : undefined }),
  });
  if ('error' in reply) return { ok: false, error: reply.error };
  const { res, body } = reply;
  if (!res.ok || !body.ok) return { ok: false, error: body.error ?? `Failed (${res.status})` };
  return { ok: true, catalogueId: body.catalogueId ?? slug };
}

export async function fetchOwners(catalogueId: string): Promise<ApiResult<{ owners: CatalogueOwner[] }>> {
  const reply = await requestJson<{ owners?: CatalogueOwner[]; error?: string }>(cataloguePath(catalogueId, 'owners'));
  if ('error' in reply) return { ok: false, error: reply.error };
  const { res, body } = reply;
  if (!res.ok) return { ok: false, error: body.error ?? `Failed (${res.status})` };
  return { ok: true, owners: body.owners ?? [] };
}

/** Creates an owner invite and returns the link to share (`origin` is the app's own). */
export async function createInvite(catalogueId: string, origin: string): Promise<ApiResult<{ link: string }>> {
  const reply = await requestJson<{ token?: string; error?: string }>(cataloguePath(catalogueId, 'invite'), { method: 'POST' });
  if ('error' in reply) return { ok: false, error: reply.error };
  const { res, body } = reply;
  if (!res.ok || !body.token) return { ok: false, error: body.error ?? `Failed (${res.status})` };
  return { ok: true, link: `${origin}/?invite=${encodeURIComponent(body.token)}` };
}

export interface UploadSongOptions {
  /**
   * Called once the file has fully left the client; what's left is the
   * server's pipeline extraction (a few seconds, infrastructure.md).
   */
  onSent?: () => void;
  /** Tests only; real code uses the global `XMLHttpRequest`. */
  xhrFactory?: () => XMLHttpRequest;
}

interface SendFileOptions {
  contentType?: string;
  onSent?: () => void;
  /** Fraction of the file sent so far, 0 to 1. */
  onProgress?: (fraction: number) => void;
  xhrFactory: () => XMLHttpRequest;
}

/**
 * Sends a file and resolves to the parsed JSON reply, or the server's error.
 * XHR, not fetch, because only XHR reports upload progress.
 */
function sendFile<T>(method: string, url: string, file: File, { contentType, onSent, onProgress, xhrFactory }: SendFileOptions): Promise<ApiResult<{ body: T }>> {
  return new Promise((resolve) => {
    const xhr = xhrFactory();
    xhr.open(method, url);
    if (contentType) xhr.setRequestHeader('content-type', contentType);
    // A tiny body can finish before any 'progress' tick fires at all (real
    // browser behavior, not just a test artifact), so the upload's own
    // 'load' event is the reliable fallback signal for "fully sent".
    let sent = false;
    const markSent = () => {
      if (sent) return;
      sent = true;
      onSent?.();
    };
    xhr.upload.addEventListener('progress', (e) => {
      if (!e.lengthComputable) return;
      onProgress?.(e.total > 0 ? e.loaded / e.total : 1);
      if (e.loaded >= e.total) markSent();
    });
    xhr.upload.addEventListener('load', markSent);
    xhr.addEventListener('load', () => {
      let body: (T & { error?: string }) | undefined;
      try {
        body = JSON.parse(xhr.responseText) as T & { error?: string };
      } catch {
        // Not JSON: keep the status.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: true, body: (body ?? {}) as T });
        return;
      }
      resolve({ ok: false, error: body?.error ?? `Failed (${xhr.status})` });
    });
    xhr.addEventListener('error', () => resolve({ ok: false, error: NETWORK_ERROR }));
    xhr.send(file);
  });
}

/**
 * Uploads a Guitar Pro file to a catalogue. Progress is how the modal tells
 * "uploading" from "processing".
 */
export async function uploadSong(
  catalogueId: string,
  { artist, title, submitterName, file }: NewSong,
  { onSent, xhrFactory = () => new XMLHttpRequest() }: UploadSongOptions = {},
): Promise<ApiResult> {
  const qs = new URLSearchParams({ artist, title, submitterName }).toString();
  const result = await sendFile('POST', `${cataloguePath(catalogueId, 'songs')}?${qs}`, file, { onSent, xhrFactory });
  return result.ok ? { ok: true } : result;
}

export interface RecordingStatus {
  id: string;
  name: string;
  artist: string;
  hasRecording: boolean;
  hasSyncPoints: boolean;
}

/** The catalogue's songs with whether each has a recording and sync points (owner only). */
export async function fetchRecordings(catalogueId: string): Promise<ApiResult<{ songs: RecordingStatus[] }>> {
  const reply = await requestJson<{ songs?: RecordingStatus[]; error?: string }>(cataloguePath(catalogueId, 'recordings'));
  if ('error' in reply) return { ok: false, error: reply.error };
  const { res, body } = reply;
  if (!res.ok) return { ok: false, error: body.error ?? `Failed (${res.status})` };
  return { ok: true, songs: body.songs ?? [] };
}

export interface UploadRecordingOptions {
  /** Fraction of the file sent so far, 0 to 1. */
  onProgress?: (fraction: number) => void;
  /** Tests only; real code uses the global `XMLHttpRequest`. */
  xhrFactory?: () => XMLHttpRequest;
}

/**
 * Adds or replaces a song's `recording.mp3`. Resolves with whether the song
 * has sync points: without them the recording is stored but doesn't play yet.
 */
export async function uploadRecording(
  catalogueId: string,
  songId: string,
  file: File,
  { onProgress, xhrFactory = () => new XMLHttpRequest() }: UploadRecordingOptions = {},
): Promise<ApiResult<{ hasSyncPoints: boolean }>> {
  const url = cataloguePath(catalogueId, `songs/${encodeURIComponent(songId)}/recording`);
  const result = await sendFile<{ hasSyncPoints?: boolean }>('PUT', url, file, { contentType: 'audio/mpeg', onProgress, xhrFactory });
  return result.ok ? { ok: true, hasSyncPoints: result.body.hasSyncPoints === true } : result;
}
