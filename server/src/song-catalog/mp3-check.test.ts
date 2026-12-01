import { describe, expect, it } from 'vitest';
import { checkMp3, mp3HeadBytes } from './mp3-check.js';

// MPEG-1 Layer III, 44.1 kHz, no padding: frame length = 144 * bitrate / 44100.
const BITRATE_INDEX: Record<number, number> = { 128: 9, 192: 11, 256: 13, 320: 14 };

function frame(kbps: number, tag?: { name: string; offset: number }): Uint8Array {
  const length = Math.floor((144 * kbps * 1000) / 44100);
  const bytes = new Uint8Array(length);
  bytes[0] = 0xff;
  bytes[1] = 0xfb; // sync, MPEG-1, Layer III, no CRC
  bytes[2] = (BITRATE_INDEX[kbps]! << 4) | (0 << 2); // 44.1 kHz, no padding
  bytes[3] = 0x00; // stereo
  if (tag) bytes.set(new TextEncoder().encode(tag.name), tag.offset);
  return bytes;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function frames(kbps: number, count: number): Uint8Array[] {
  return Array.from({ length: count }, () => frame(kbps));
}

function id3(size: number): Uint8Array {
  const tag = new Uint8Array(10 + size);
  tag.set([0x49, 0x44, 0x33, 4, 0, 0]); // "ID3" v2.4, no flags
  tag[6] = (size >> 21) & 0x7f;
  tag[7] = (size >> 14) & 0x7f;
  tag[8] = (size >> 7) & 0x7f;
  tag[9] = size & 0x7f;
  return tag;
}

// Xing/Info sit after the side info: 32 bytes into a stereo MPEG-1 frame, plus the 4-byte header.
const XING_OFFSET = 36;

describe('checkMp3', () => {
  it('accepts a constant-bitrate stream', () => {
    expect(checkMp3(concat(...frames(320, 60)))).toEqual({ ok: true });
  });

  it('skips a leading ID3v2 tag', () => {
    expect(checkMp3(concat(id3(1000), ...frames(192, 60)))).toEqual({ ok: true });
  });

  it('accepts an Info tag, the constant-bitrate marker', () => {
    expect(checkMp3(concat(frame(320, { name: 'Info', offset: XING_OFFSET }), ...frames(320, 60)))).toEqual({ ok: true });
  });

  it('accepts fewer than 50 frames when they agree', () => {
    expect(checkMp3(concat(...frames(128, 5)))).toEqual({ ok: true });
  });

  it('refuses a Xing tag', () => {
    expect(checkMp3(concat(frame(128, { name: 'Xing', offset: XING_OFFSET }), ...frames(128, 60)))).toEqual({ ok: false, reason: 'vbr' });
  });

  it('refuses a VBRI tag', () => {
    expect(checkMp3(concat(frame(128, { name: 'VBRI', offset: 36 }), ...frames(128, 60)))).toEqual({ ok: false, reason: 'vbr' });
  });

  it('refuses frames whose bitrates differ', () => {
    expect(checkMp3(concat(...frames(128, 20), ...frames(256, 20)))).toEqual({ ok: false, reason: 'vbr' });
  });

  it.each([
    ['empty input', new Uint8Array()],
    ['random bytes', new Uint8Array(4096).map((_, i) => (i * 37 + 11) & 0x7f)],
    ['a truncated header', new Uint8Array([0xff, 0xfb])],
    ['an ID3 tag with nothing after it', id3(100)],
    ['a reserved bitrate index', concat(new Uint8Array([0xff, 0xfb, 0xf0, 0x00]), new Uint8Array(400))],
    ['a reserved sample rate', concat(new Uint8Array([0xff, 0xfb, 0x9c, 0x00]), new Uint8Array(400))],
  ])('refuses %s as not an MP3', (_label, bytes) => {
    expect(checkMp3(bytes)).toEqual({ ok: false, reason: 'not-mp3' });
  });
});

describe('mp3HeadBytes', () => {
  it('covers the ID3 tag plus room for the frames checkMp3 reads', () => {
    expect(mp3HeadBytes(id3(1000).subarray(0, 10))).toBe(10 + 1000 + 50 * 1441 + 4);
    expect(mp3HeadBytes(frame(320).subarray(0, 10))).toBe(50 * 1441 + 4);
  });
});
