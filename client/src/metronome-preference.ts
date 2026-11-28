/**
 * The metronome is a personal, this-device-only preference (ui.md Settings ›
 * Audio) — each participant's own alphaTab instance generates its metronome
 * clicks locally, so no other participant is affected and the server doesn't
 * know about it. Reversal of the original host-controlled
 * Session.metronomeEnabled design, user-confirmed 2026-07-04
 * (plan-worktree-ui-improvements).
 *
 * Two settings (feedback-settings-playback-and-view-tabs-5d21 F007): the
 * **visual** metronome (the Bar's beat widget pulsing on each beat) and the
 * **audible** one (alphaTab's `metronomeVolume` click). Both default off.
 *
 * Migration: before the split, one toggle (`LEGACY_STORAGE_KEY`) drove both.
 * A setting with no stored value of its own falls back to it, so an old "on"
 * keeps both on and an old "off" (or nothing) keeps both off. Persisting
 * either one writes both new keys (the other at its current value) and
 * retires the old one, so the other setting keeps its migrated value.
 */
import { writable } from 'svelte/store';

export const VISUAL_STORAGE_KEY = 'sync-tab-scroll:metronome-visual';
export const AUDIBLE_STORAGE_KEY = 'sync-tab-scroll:metronome-audible';
export const LEGACY_STORAGE_KEY = 'sync-tab-scroll:metronome';

function load(key: string): boolean {
  return (localStorage.getItem(key) ?? localStorage.getItem(LEGACY_STORAGE_KEY)) === 'on';
}

export function loadStoredVisualMetronome(): boolean {
  return load(VISUAL_STORAGE_KEY);
}

export function loadStoredAudibleMetronome(): boolean {
  return load(AUDIBLE_STORAGE_KEY);
}

/**
 * Reactive mirror of the visual setting (count-in-metronome-beat-widget,
 * ui.md): the Bar's beat widget gates its playback mode on it, and needs to
 * react when the user flips the Settings toggle mid-session — a plain
 * localStorage read can't notify. Kept in sync by `persistVisualMetronome`
 * (the toggle's single write path).
 */
export const visualMetronomeStore = writable(typeof localStorage !== 'undefined' ? loadStoredVisualMetronome() : false);

function persistBoth(visual: boolean, audible: boolean): void {
  localStorage.setItem(VISUAL_STORAGE_KEY, visual ? 'on' : 'off');
  localStorage.setItem(AUDIBLE_STORAGE_KEY, audible ? 'on' : 'off');
  localStorage.removeItem(LEGACY_STORAGE_KEY);
}

export function persistVisualMetronome(enabled: boolean): void {
  persistBoth(enabled, loadStoredAudibleMetronome());
  visualMetronomeStore.set(enabled);
}

export function persistAudibleMetronome(enabled: boolean): void {
  persistBoth(loadStoredVisualMetronome(), enabled);
}
