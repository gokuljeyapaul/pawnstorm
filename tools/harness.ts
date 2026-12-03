// Dev/bench/CI harness (not part of the product): serves dist-test/ with COOP/COEP and the
// cached models, and drives the test-build page in headless Chromium. Implemented in S0 GREEN.
import type { Browser, Page } from 'playwright';

export interface Served { url: string; close(): Promise<void>; }
export async function serve(_opts: { root: string; headers?: 'coop-coep' | 'none'; base?: string }): Promise<Served> {
  return { url: '', close: async () => {} };
}
export interface LoadedInfo { presetId: string; threads: number; multithread: boolean; nCtx: number; runtime: string; runtimeVersion: string; }
export async function openArena(_browser: Browser, _url: string): Promise<Page | null> { return null; }
export async function loadPreset(_page: Page, _presetId: string, _opts?: { threads?: number }): Promise<LoadedInfo | null> { return null; }
export async function countPromptTokens(_page: Page, _presetId: string, _messages: unknown[]): Promise<number> { return 0; }
