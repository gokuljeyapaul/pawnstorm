// TEST BUILD ONLY (vite --mode test): drives real games in headless Chromium for the arena CLI,
// benches and real-model tests. Absent from the production build (A26).
import manifestJson from '../../scripts/model_manifest.json';
import profilesJson from '../../config/models.json';
import limitsJson from '../../config/limits.json';
import { loadLimits } from '../config/limits';
import { playGame } from '../game/controller';
import type { GameRecord, IllegalPolicy, MoveMode } from '../game/types';
import { makeLadderPlayer } from '../players/ladder-player';
import type { LadderLevel } from '../players/ladder';
import { makeModelPlayer } from '../players/model-player';
import { makeTokenChessPlayer, supportsChessTokens } from '../players/chess-tokens';
import type { ChatMessage } from '../players/prompt';
import type { Player } from '../players/types';
import { WllamaRuntime } from '../runtimes/wllama';

interface Profile { id: string; name: string; contextLength: number; protocol?: 'chat' | 'chess-tokens'; sampling: { temperature: number; top_p: number; seed: number; max_tokens: number }; chatTemplateKwargs?: Record<string, unknown>; }
interface ManifestModel { id: string; name: string; file: string; sha256: string; quant: string; }
const profiles = (profilesJson as { profiles: Profile[] }).profiles;
const manifest = (manifestJson as { models: ManifestModel[] }).models;
const limits = loadLimits(limitsJson);
const loaded = new Map<string, WllamaRuntime>();

export interface ArenaConfig {
  white: string; black: string; games: number; maxPlies: number; mode: MoveMode; policy: IllegalPolicy; seed: number;
  openings: { id: string; name: string; moves: string[] }[]; openingStart?: number; threads?: number; modelBase?: string;
  temperature?: number;
}

function device(): string {
  const ua = navigator.userAgent.match(/(Chrome|Firefox|Safari)\/[\d.]+/)?.[0] ?? 'browser';
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return `${navigator.hardwareConcurrency} cores${mem ? `, ${mem} GB` : ''}; ${navigator.platform}; ${ua}; isolated=${crossOriginIsolated}`;
}

async function load(presetId: string, o: { threads?: number; modelBase?: string } = {}) {
  let rt = loaded.get(presetId);
  if (!rt) {
    const prof = profiles.find((p) => p.id === presetId);
    const man = manifest.find((m) => m.id === presetId);
    if (!prof || !man) throw new Error(`unknown preset ${presetId}`);
    const t0 = performance.now();
    // in-memory Blob: the harness serves cached files locally; nothing is written to browser storage
    const res = await fetch(`${o.modelBase ?? '/models/'}${man.file}`);
    if (!res.ok) throw new Error(`model ${presetId}: HTTP ${res.status}`);
    const blob = await res.blob();
    rt = await WllamaRuntime.fromBlob(blob, { nCtx: prof.contextLength, threads: o.threads, seed: prof.sampling.seed, chatTemplateKwargs: prof.chatTemplateKwargs });
    if (prof.protocol === 'chess-tokens' && !(await supportsChessTokens(rt))) { await rt.unload(); throw new Error(`model ${presetId}: its vocabulary does not have the chess-token protocol`); }
    loaded.set(presetId, rt);
    console.log(`[arena] loaded ${presetId} in ${Math.round(performance.now() - t0)} ms`);
  }
  const info = rt.info();
  return { presetId, threads: info.threads, multithread: info.multithread, nCtx: info.nCtx, runtime: info.runtime, runtimeVersion: info.runtimeVersion, crossOriginIsolated };
}

async function seat(spec: string, cfg: ArenaConfig, gameSeed: number): Promise<Player> {
  const [kind, id] = spec.split(':');
  if (kind === 'ladder') return makeLadderPlayer(id as LadderLevel, gameSeed);
  if (kind !== 'preset') throw new Error(`unknown seat ${spec}`);
  await load(id, { threads: cfg.threads, modelBase: cfg.modelBase });
  const prof = profiles.find((p) => p.id === id)!;
  const man = manifest.find((m) => m.id === id)!;
  if (prof.protocol === 'chess-tokens') {
    return makeTokenChessPlayer({
      model: { id, name: man.name, file: man.file, sha256: man.sha256, quant: man.quant, verified: true },
      runtime: loaded.get(id)!, policy: cfg.policy, appVersion: __APP_VERSION__, device: device(), seed: gameSeed,
    });
  }
  return makeModelPlayer({
    model: { id, name: man.name, file: man.file, sha256: man.sha256, quant: man.quant, verified: true },
    runtime: loaded.get(id)!, sampling: { ...prof.sampling, ...(cfg.temperature !== undefined ? { temperature: cfg.temperature } : {}) },
    contextLength: prof.contextLength, mode: cfg.mode, policy: cfg.policy, maxRetries: limits.maxRetries,
    answerTimeoutMs: limits.answerTimeoutMs, appVersion: __APP_VERSION__, device: device(), seed: gameSeed,
  });
}

async function playGames(cfg: ArenaConfig): Promise<GameRecord[]> {
  const out: GameRecord[] = [];
  for (let g = 0; g < cfg.games; g++) {
    const opening = cfg.openings.length ? cfg.openings[((cfg.openingStart ?? 0) + Math.floor(g / 2)) % cfg.openings.length] : undefined;
    const swap = g % 2 === 1;
    const gameSeed = cfg.seed * 1000 + g;
    const white = await seat(swap ? cfg.black : cfg.white, cfg, gameSeed);
    const black = await seat(swap ? cfg.white : cfg.black, cfg, gameSeed + 500);
    const t0 = performance.now();
    const rec = await playGame({
      white, black, opening, maxPlies: cfg.maxPlies,
      run: { game_index: g, seed: gameSeed, app_version: __APP_VERSION__, move_mode: cfg.mode, illegal_policy: cfg.policy, device: device() },
      onMove: (r) => {
        const m = r.moves[r.moves.length - 1];
        if (m && m.by !== 'opening') console.log(`[arena] g${g} ply ${m.ply} ${m.by} ${m.san}${m.flagged ? ' (flagged)' : ''} ${m.latencyMs ?? 0}ms tries=${m.attempts?.length ?? 0}`);
      },
    });
    rec.metadata.run.wall_ms = Math.round(performance.now() - t0);
    console.log(`[arena] game ${g + 1}/${cfg.games} ${rec.white} vs ${rec.black}: ${rec.result} (${rec.termination}, ${rec.moves.length} plies)`);
    out.push(rec);
  }
  return out;
}

async function countTokens(presetId: string, messages: ChatMessage[]) { await load(presetId); return loaded.get(presetId)!.countTokens(messages); }
async function templatedTokens(presetId: string, messages: ChatMessage[]) { await load(presetId); return loaded.get(presetId)!.templatedTokens(messages); }
async function chat(presetId: string, messages: ChatMessage[], maxTokens = 48, sampling?: Partial<{ temperature: number; top_p: number; seed: number }>, grammar?: string, chatTemplateKwargs?: Record<string, unknown>) {
  await load(presetId);
  const prof = profiles.find((p) => p.id === presetId)!;
  return loaded.get(presetId)!.chat(messages, { sampling: { ...prof.sampling, ...sampling, max_tokens: maxTokens }, grammar, chatTemplateKwargs, timeoutMs: chatTemplateKwargs ? 300000 : limits.answerTimeoutMs });
}
/** Dev probes: load any file under /models/ as `key` (default sampling, 2048 context). */
async function loadFile(key: string, file: string, threads?: number) {
  const res = await fetch(`/models/${file}`);
  const blob = await res.blob();
  loaded.set(key, await WllamaRuntime.fromBlob(blob, { nCtx: 2048, threads, seed: 1 }));
  return loaded.get(key)!.info();
}
async function timed(key: string, messages: ChatMessage[]) {
  const rt = loaded.get(key)!;
  let t = performance.now();
  const promptTokens = await rt.templatedTokens(messages);
  const ppMs = performance.now() - t;
  t = performance.now();
  const r = await rt.chat(messages, { sampling: { temperature: 0, top_p: 1, seed: 1, max_tokens: 48 }, timeoutMs: 120000 });
  return { promptTokens, ppMs, chatMs: performance.now() - t, completionTokens: r.completionTokens, text: r.text };
}
async function complete(key: string, prompt: string, o: Parameters<WllamaRuntime['complete']>[1]) { return loaded.get(key)!.complete(prompt, o); }
async function tokenizeRaw(key: string, text: string) { return loaded.get(key)!.tokenize(text); }
async function unload(presetId: string) { await loaded.get(presetId)?.unload(); loaded.delete(presetId); }

async function clearOpfs() {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) await root.removeEntry(name, { recursive: true });
  } catch { /* no OPFS */ }
}

declare global { interface Window { __pawnstorm: unknown } }
window.__pawnstorm = { ready: true, load, loadFile, complete, tokenizeRaw, timed, playGames, countTokens, templatedTokens, chat, unload, device };
void clearOpfs().then(() => { document.body.dataset.ready = '1'; });
