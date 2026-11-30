// Recording upload check (plan-recording-uploads): is this an MP3, and is it
// constant bitrate? Sync points map recording seconds to tab ticks, and a
// variable-bitrate file seeks inaccurately in browsers, so the recording drifts
// (docs/adding-songs.md step 7). Reads frame headers only — no decoding, no
// dependency (plan, Complexity Tracking).

/** How many frame headers must share one bitrate. */
const FRAMES_TO_CHECK = 50;
/** Largest possible MPEG audio frame (Layer II/III at 448 kbps / 32 kHz with padding is smaller; Layer III 320 kbps / 32 kHz + padding is 1441). */
const MAX_FRAME_BYTES = 1441;

export type Mp3Check = { ok: true } | { ok: false; reason: 'not-mp3' | 'vbr' };

// Bitrates in kbps, indexed [versionGroup][layer][bitrateIndex]; versionGroup 0 = MPEG-1, 1 = MPEG-2/2.5.
const BITRATES: number[][][] = [
  [
    [],
    [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], // Layer I
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], // Layer II
    [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // Layer III
  ],
  [
    [],
    [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  ],
];

// Sample rates in Hz, indexed by the header's version bits (0 = MPEG-2.5, 2 = MPEG-2, 3 = MPEG-1).
const SAMPLE_RATES: Record<number, number[]> = {
  0: [11025, 12000, 8000],
  2: [22050, 24000, 16000],
  3: [44100, 48000, 32000],
};

interface FrameHeader {
  bitrateKbps: number;
  length: number;
  isMpeg1: boolean;
  isMono: boolean;
}

function readFrameHeader(bytes: Uint8Array, at: number): FrameHeader | null {
  if (at + 4 > bytes.length) return null;
  const [b0, b1, b2, b3] = [bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 0x3; // 1 is reserved
  const layerBits = (b1 >> 1) & 0x3; // 0 is reserved
  const bitrateIndex = (b2 >> 4) & 0xf;
  const sampleRateIndex = (b2 >> 2) & 0x3;
  if (version === 1 || layerBits === 0 || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) return null;

  const layer = 4 - layerBits; // bits 3/2/1 mean Layer I/II/III
  const isMpeg1 = version === 3;
  const bitrateKbps = BITRATES[isMpeg1 ? 0 : 1]![layer]![bitrateIndex]!;
  const sampleRate = SAMPLE_RATES[version]![sampleRateIndex]!;
  const padding = (b2 >> 1) & 0x1;
  const bitrate = bitrateKbps * 1000;
  let length: number;
  if (layer === 1) length = (Math.floor((12 * bitrate) / sampleRate) + padding) * 4;
  else if (layer === 3 && !isMpeg1) length = Math.floor((72 * bitrate) / sampleRate) + padding;
  else length = Math.floor((144 * bitrate) / sampleRate) + padding;

  return { bitrateKbps, length, isMpeg1, isMono: ((b3 >> 6) & 0x3) === 3 };
}

/** Length of a leading ID3v2 tag (header, body and optional footer), or 0 if there is none. */
function id3Length(bytes: Uint8Array): number {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return 0;
  const size = ((bytes[6]! & 0x7f) << 21) | ((bytes[7]! & 0x7f) << 14) | ((bytes[8]! & 0x7f) << 7) | (bytes[9]! & 0x7f);
  const hasFooter = (bytes[5]! & 0x10) !== 0;
  return 10 + size + (hasFooter ? 10 : 0);
}

function hasTagAt(bytes: Uint8Array, at: number, name: string): boolean {
  if (at + name.length > bytes.length) return false;
  for (let i = 0; i < name.length; i++) if (bytes[at + i] !== name.charCodeAt(i)) return false;
  return true;
}

/**
 * How many bytes from the start of a file `checkMp3` needs, given its first 10
 * bytes: the ID3 tag (if any) plus room for the frames it reads.
 */
export function mp3HeadBytes(first10: Uint8Array): number {
  return id3Length(first10) + FRAMES_TO_CHECK * MAX_FRAME_BYTES + 4;
}

/**
 * Checks the start of a file (see `mp3HeadBytes`). The first bytes after any
 * ID3v2 tag must be an MPEG audio frame. The stream must be constant bitrate:
 * no `Xing` or `VBRI` tag in the first frame (`Info` is LAME's CBR marker and is
 * fine), and the first 50 frames share one bitrate.
 */
export function checkMp3(bytes: Uint8Array): Mp3Check {
  const start = id3Length(bytes);
  const first = readFrameHeader(bytes, start);
  if (!first) return { ok: false, reason: 'not-mp3' };

  const sideInfo = first.isMpeg1 ? (first.isMono ? 17 : 32) : first.isMono ? 9 : 17;
  if (hasTagAt(bytes, start + 4 + sideInfo, 'Xing') || hasTagAt(bytes, start + 36, 'VBRI')) return { ok: false, reason: 'vbr' };

  let at = start;
  for (let seen = 0; seen < FRAMES_TO_CHECK; seen++) {
    const header = readFrameHeader(bytes, at);
    if (!header) break; // end of the bytes read, or trailing data
    if (header.bitrateKbps !== first.bitrateKbps) return { ok: false, reason: 'vbr' };
    at += header.length;
  }
  return { ok: true };
}
