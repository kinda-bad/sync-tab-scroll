import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalogue, createInvite, fetchOwners, fetchRecordings, uploadRecording, uploadSong } from './authoring-api';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('createCatalogue', () => {
  it('POSTs the form as JSON and returns the new id', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(200, { ok: true, catalogueId: 'my-band' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await createCatalogue({ slug: 'my-band', name: 'My Band', visibility: 'public', key: 'ignored' });
    expect(result).toEqual({ ok: true, catalogueId: 'my-band' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/catalogues');
    expect(init.method).toBe('POST');
    // The key is sent only for a private catalogue.
    expect(JSON.parse(init.body as string)).toEqual({ slug: 'my-band', name: 'My Band', visibility: 'public' });
  });

  it("returns the server's error message", async () => {
    vi.stubGlobal('fetch', async () => jsonResponse(409, { error: 'catalogue "my-band" already exists' }));
    expect(await createCatalogue({ slug: 'my-band', name: 'x', visibility: 'private', key: 'k' })).toEqual({
      ok: false,
      error: 'catalogue "my-band" already exists',
    });
  });

  it('reports a network failure', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    expect(await createCatalogue({ slug: 'a', name: 'b', visibility: 'public', key: '' })).toEqual({ ok: false, error: 'Network error — please try again.' });
  });
});

describe('fetchOwners and createInvite', () => {
  it('lists owners', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      expect(url).toBe('/catalogues/my%20band/owners');
      return jsonResponse(200, { owners: [{ userId: 'u1', displayName: 'Ada' }] });
    });
    expect(await fetchOwners('my band')).toEqual({ ok: true, owners: [{ userId: 'u1', displayName: 'Ada' }] });
  });

  it('builds the invite link from the token', async () => {
    vi.stubGlobal('fetch', async () => jsonResponse(200, { token: 'tok 1' }));
    expect(await createInvite('my-band', 'https://example.test')).toEqual({ ok: true, link: 'https://example.test/?invite=tok%201' });
  });

  it('treats a missing token as a failure', async () => {
    vi.stubGlobal('fetch', async () => jsonResponse(200, {}));
    expect(await createInvite('my-band', 'https://example.test')).toEqual({ ok: false, error: 'Failed (200)' });
  });
});

class FakeXhr {
  status = 0;
  responseText = '';
  method = '';
  url = '';
  sent: unknown;
  headers: Record<string, string> = {};
  private listeners: Record<string, (() => void)[]> = {};
  private uploadListeners: Record<string, ((e: { lengthComputable: boolean; loaded: number; total: number }) => void)[]> = {};
  upload = {
    addEventListener: (type: string, fn: (e: { lengthComputable: boolean; loaded: number; total: number }) => void) => {
      (this.uploadListeners[type] ??= []).push(fn);
    },
  };
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value;
  }
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  send(body: unknown) {
    this.sent = body;
  }
  fireUpload(type: string, loaded = 1, total = 1) {
    for (const fn of this.uploadListeners[type] ?? []) fn({ lengthComputable: true, loaded, total });
  }
  finish(status: number, responseText = '') {
    this.status = status;
    this.responseText = responseText;
    for (const fn of this.listeners.load ?? []) fn();
  }
  fail() {
    for (const fn of this.listeners.error ?? []) fn();
  }
}

describe('uploadSong', () => {
  const file = new Blob(['x']) as File;
  const fields = { artist: 'A', title: 'B', submitterName: 'S' };

  it('POSTs the file with the fields in the query, and reports when it has been sent', async () => {
    const xhr = new FakeXhr();
    const onSent = vi.fn();
    const done = uploadSong('my-band', { ...fields, file }, { onSent, xhrFactory: () => xhr as unknown as XMLHttpRequest });
    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe('/catalogues/my-band/songs?artist=A&title=B&submitterName=S');
    expect(xhr.sent).toBe(file);
    xhr.fireUpload('load');
    expect(onSent).toHaveBeenCalled();
    xhr.finish(200, '{"ok":true}');
    expect(await done).toEqual({ ok: true });
  });

  it("returns the server's error, or the status when the body isn't JSON", async () => {
    const xhr = new FakeXhr();
    const done = uploadSong('c', { ...fields, file }, { xhrFactory: () => xhr as unknown as XMLHttpRequest });
    xhr.finish(413, '{"error":"too big"}');
    expect(await done).toEqual({ ok: false, error: 'too big' });

    const xhr2 = new FakeXhr();
    const done2 = uploadSong('c', { ...fields, file }, { xhrFactory: () => xhr2 as unknown as XMLHttpRequest });
    xhr2.finish(500, 'oops');
    expect(await done2).toEqual({ ok: false, error: 'Failed (500)' });
  });

  it('reports a network failure', async () => {
    const xhr = new FakeXhr();
    const done = uploadSong('c', { ...fields, file }, { xhrFactory: () => xhr as unknown as XMLHttpRequest });
    xhr.fail();
    expect(await done).toEqual({ ok: false, error: 'Network error — please try again.' });
  });
});

describe('fetchRecordings', () => {
  it("lists the catalogue's songs with their recording status", async () => {
    const songs = [{ id: 's1', name: 'Song', artist: 'A', hasRecording: true, hasSyncPoints: false }];
    vi.stubGlobal('fetch', async (url: string) => {
      expect(url).toBe('/catalogues/my%20band/recordings');
      return jsonResponse(200, { songs });
    });
    expect(await fetchRecordings('my band')).toEqual({ ok: true, songs });
  });

  it("returns the server's error", async () => {
    vi.stubGlobal('fetch', async () => jsonResponse(403, { error: 'not an owner of this catalogue' }));
    expect(await fetchRecordings('c')).toEqual({ ok: false, error: 'not an owner of this catalogue' });
  });
});

describe('uploadRecording', () => {
  const file = new Blob(['mp3']) as File;

  it('PUTs the file as audio/mpeg, reports progress, and returns whether the song has sync points', async () => {
    const xhr = new FakeXhr();
    const onProgress = vi.fn();
    const done = uploadRecording('my-band', 'a song', file, { onProgress, xhrFactory: () => xhr as unknown as XMLHttpRequest });
    expect(xhr.method).toBe('PUT');
    expect(xhr.url).toBe('/catalogues/my-band/songs/a%20song/recording');
    expect(xhr.headers['content-type']).toBe('audio/mpeg');
    expect(xhr.sent).toBe(file);
    xhr.fireUpload('progress', 1, 4);
    expect(onProgress).toHaveBeenLastCalledWith(0.25);
    xhr.finish(200, '{"ok":true,"hasSyncPoints":false}');
    expect(await done).toEqual({ ok: true, hasSyncPoints: false });
  });

  it("returns the server's error message as is", async () => {
    const xhr = new FakeXhr();
    const done = uploadRecording('c', 's', file, { xhrFactory: () => xhr as unknown as XMLHttpRequest });
    xhr.finish(400, '{"error":"not an MP3 file"}');
    expect(await done).toEqual({ ok: false, error: 'not an MP3 file' });
  });

  it('reports a network failure', async () => {
    const xhr = new FakeXhr();
    const done = uploadRecording('c', 's', file, { xhrFactory: () => xhr as unknown as XMLHttpRequest });
    xhr.fail();
    expect(await done).toEqual({ ok: false, error: 'Network error — please try again.' });
  });
});
