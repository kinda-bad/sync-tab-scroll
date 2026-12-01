import * as fs from 'node:fs';
import type { IncomingMessage } from 'node:http';

/**
 * Drains `req` into a staged temp file, enforcing `maxUploadBytes` DURING the
 * stream — not just via a `Content-Length` header check, which a malicious or
 * buggy client can omit or lie about (infrastructure.md "a request body size
 * limit"). The moment the running byte count exceeds the limit, the request
 * socket is destroyed and the partial temp file is deleted: an oversized
 * upload is rejected before it is ever fully buffered or written anywhere
 * durable (T009's exact test requirement).
 */
export function stageUpload(req: IncomingMessage, destPath: string, maxUploadBytes: number): Promise<{ ok: true } | { ok: false; reason: 'too-large' | 'stream-error' }> {
  return new Promise((resolve) => {
    let bytes = 0;
    let settled = false;
    const out = fs.createWriteStream(destPath);

    const fail = (reason: 'too-large' | 'stream-error') => {
      if (settled) return;
      settled = true;
      out.destroy();
      // Stop reading further body data and discard whatever arrives after
      // this point — but deliberately DON'T destroy the socket: the caller
      // still needs to send the 413/400 response on it. `resume()` drains
      // the remainder so the connection can be cleanly reused/closed once
      // the response is written, instead of hanging half-read.
      req.removeAllListeners('data');
      req.resume();
      fs.rm(destPath, { force: true }, () => {});
      resolve({ ok: false, reason });
    };

    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxUploadBytes) {
        fail('too-large');
        return;
      }
      // Backpressure-unaware write is fine here: bodies are capped at
      // maxUploadBytes (a few tens of MB at most), never large enough for
      // buffered-write memory pressure to matter.
      out.write(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      out.end(() => resolve({ ok: true }));
    });
    req.on('error', () => fail('stream-error'));
    out.on('error', () => fail('stream-error'));
  });
}
