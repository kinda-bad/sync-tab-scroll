import { describe, expect, it } from 'vitest';
import { authCookieOptions, clearCookie, parseCookies, serializeCookie, signValue, verifySignedValue } from './cookies.js';

const SECRET = 'a-long-enough-test-secret-for-hmac';

describe('signValue / verifySignedValue', () => {
  it('round-trips a value, including non-ASCII text', () => {
    const value = JSON.stringify({ state: 'abc', note: 'héllo ✓' });
    expect(verifySignedValue(signValue(value, SECRET), SECRET)).toBe(value);
  });

  it('rejects a tampered payload', () => {
    const signed = signValue('{"catalogueId":"mine"}', SECRET);
    const [, mac] = signed.split('.');
    const forged = `${Buffer.from('{"catalogueId":"yours"}').toString('base64url')}.${mac}`;
    expect(verifySignedValue(forged, SECRET)).toBeNull();
  });

  it('rejects a tampered MAC of the same length', () => {
    const signed = signValue('value', SECRET);
    const last = signed.at(-1) === 'A' ? 'B' : 'A';
    expect(verifySignedValue(signed.slice(0, -1) + last, SECRET)).toBeNull();
  });

  it('rejects a MAC of the wrong length without throwing', () => {
    const signed = signValue('value', SECRET);
    expect(verifySignedValue(signed + 'x', SECRET)).toBeNull();
    expect(verifySignedValue(signed.slice(0, -4), SECRET)).toBeNull();
  });

  it('rejects a value signed with a different secret', () => {
    expect(verifySignedValue(signValue('value', 'another-secret-entirely'), SECRET)).toBeNull();
  });

  it('rejects input with no MAC separator', () => {
    expect(verifySignedValue('no-dot-here', SECRET)).toBeNull();
    expect(verifySignedValue('', SECRET)).toBeNull();
  });
});

describe('parseCookies', () => {
  it('parses name=value pairs, trimming and URL-decoding', () => {
    expect(parseCookies(' a=1; sts_session=x%3Dy ;b= two ')).toEqual({ a: '1', sts_session: 'x=y', b: 'two' });
  });

  it('keeps an "=" inside a value and skips parts without one', () => {
    expect(parseCookies('tok=ab.c=d; junk; =nameless')).toEqual({ tok: 'ab.c=d' });
  });

  it('returns an empty map for a missing header', () => {
    expect(parseCookies(undefined)).toEqual({});
  });
});

describe('serializeCookie / clearCookie', () => {
  it('writes the value URL-encoded with the requested attributes', () => {
    expect(serializeCookie('n', 'a b;c', { httpOnly: true, secure: true, sameSite: 'Lax', path: '/x', maxAgeSeconds: 60 })).toBe(
      'n=a%20b%3Bc; Path=/x; Max-Age=60; HttpOnly; Secure; SameSite=Lax',
    );
  });

  it('defaults Path to / and omits unset flags', () => {
    expect(serializeCookie('n', 'v')).toBe('n=v; Path=/');
  });

  it('clears with an empty value and Max-Age=0, keeping the other attributes', () => {
    expect(clearCookie('n', { httpOnly: true, secure: false })).toBe('n=; Path=/; Max-Age=0; HttpOnly');
  });
});

describe('authCookieOptions', () => {
  it('marks the auth cookies Secure when the app is served over https', () => {
    expect(authCookieOptions('https://app.example')).toEqual({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
  });

  it('leaves Secure off for a plain-http base URL (local dev)', () => {
    expect(authCookieOptions('http://localhost:5173').secure).toBe(false);
  });
});
