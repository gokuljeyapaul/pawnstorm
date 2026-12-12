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
import { supportsChessTokens } from '../players/chess-tokens';
import { getPreset, makePresetPlayer, deviceString as device } from '../players/preset';
import type { ChatMessage } from '../players/prompt';
import type { Player } from '../players/types';
import { WllamaRuntime } from '../runtimes/wllama';
import { Board } from '../game/rules';
import { COACH_SAMPLING, modelCoach, moveCoach, rulesCoach, type Coach } from '../coach/coach';
import { ladderMove } from '../players/ladder';
import { makeRng, pick } from '../util/rng';
import { runTournament, type TournamentSettings } from '../bench/tournament';
import { parsePuzzles, runPuzzles } from '../bench/puzzles';
import { ENGINE_SEAT, engineBudget } from '../players/gambit/pin';
import { loadEngine } from '../players/gambit/browser';
import copy from '../copy.json';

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
  if (ENGINE_SEAT.test(spec)) return (await loadEngine(copy.game.engine_damaged))(engineBudget(spec, navigator.hardwareConcurrency || 1, crossOriginIsolated));
  if (kind !== 'preset') throw new Error(`unknown seat ${spec}`);
  await load(id, { threads: cfg.threads, modelBase: cfg.modelBase });
  return makePresetPlayer(getPreset(id)!, loaded.get(id)!, { policy: cfg.policy, mode: cfg.mode, appVersion: __APP_VERSION__, device: device(), seed: gameSeed, temperature: cfg.temperature });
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

// ---- coach bench (A18): the same coach code as guided mode, on fixture positions and in games
async function coachFor(spec: string, threads?: number): Promise<Coach> {
  if (spec === 'rules') return rulesCoach('rules');
  const id = spec.replace(/^preset:/, '');
  await load(id, { threads });
  const prof = profiles.find((p) => p.id === id)!;
  if (prof.protocol === 'chess-tokens') return moveCoach(spec, id, makePresetPlayer(getPreset(id)!, loaded.get(id)!, { policy: 'casual', appVersion: __APP_VERSION__, device: device(), seed: 1 }));
  return modelCoach(spec, id, loaded.get(id)!, { sampling: COACH_SAMPLING, timeoutMs: limits.answerTimeoutMs });
}

interface FixtureItem { id: string; fen: string; last: { uci: string; san: string } | null }
async function coachFixtureHints(spec: string, items: FixtureItem[], levels: (1 | 2 | 3)[], threads?: number) {
  const coach = await coachFor(spec, threads);
  const out = [];
  for (const it of items) {
    for (const level of levels) {
      const t0 = performance.now();
      const s = await coach.hint(it.fen, [], level, it.last);
      out.push({ id: it.id, level, source: s.source, problems: s.problems, text: s.text, move: s.move ?? null, raw: s.raw ?? null, ms: Math.round(performance.now() - t0) });
    }
    console.log(`[coach] ${spec} ${it.id} done`);
  }
  return out;
}

export interface LearnerConfig { coach: string; games: number; seed: number; maxPlies: number; followProb: number; blunderRate: number; opponent: LadderLevel; openings: { id: string; moves: string[] }[]; threads?: number; from?: number }
/**
 * The simulated learner (plan "Coach (S3)"): L1 that plays a random legal move at `blunderRate`,
 * asks for a level-3 hint every turn and plays the hinted move with probability `followProb`.
 * The random draws are taken every turn in every condition, so conditions stay paired.
 */
async function learnerGames(cfg: LearnerConfig) {
  const coach = cfg.coach === 'none' ? null : await coachFor(cfg.coach, cfg.threads);
  const out = [];
  for (let g = cfg.from ?? 0; g < cfg.games; g++) {
    const learner = g % 2 === 0 ? 'w' : 'b';
    const b = new Board();
    const opening = cfg.openings[Math.floor(g / 2) % cfg.openings.length];
    for (const m of opening?.moves ?? []) b.play(m);
    const rng = makeRng(cfg.seed * 1000 + g);
    const opp = makeRng(cfg.seed * 1000 + g + 500);
    let lastMove: { uci: string; san: string } | null = null;
    let plies = 0; let hints = 0; let coachHints = 0; let fallbacks = 0; let followed = 0; let blunders = 0;
    const t0 = performance.now();
    while (!b.outcome().over && plies < cfg.maxPlies) {
      const fen = b.fen();
      let move: string;
      if (b.turn() === learner) {
        const blunder = rng() < cfg.blunderRate;
        const own = blunder ? pick(rng, b.legal()).uci : ladderMove('L1', fen, rng);
        const follow = rng() < cfg.followProb;
        move = own;
        if (blunder) blunders++;
        if (coach) {
          const h = await coach.hint(fen, b.history(), 3, lastMove);
          hints++;
          if (h.source === 'coach') coachHints++;
          if (h.source === 'fallback') fallbacks++;
          if (follow && h.move) { move = h.move; followed++; }
        }
      } else {
        move = ladderMove(cfg.opponent, fen, opp);
      }
      const mv = b.play(move);
      if (!mv) throw new Error(`game ${g}: ${move} is not legal in ${fen}`);
      lastMove = mv;
      plies++;
    }
    const o = b.outcome();
    const result = o.over ? o.result : '1/2-1/2';
    const score = result === '1/2-1/2' ? 0.5 : (result === '1-0') === (learner === 'w') ? 1 : 0;
    out.push({ g, learner, opening: opening?.id, result, termination: o.over ? o.termination : 'adjudication_max_plies', plies, score, hints, coachHints, fallbacks, followed, blunders, ms: Math.round(performance.now() - t0) });
    console.log(`[learner] ${cfg.coach} g${g} learner=${learner} ${result} score=${score} plies=${plies} hints=${hints} coach=${coachHints} fallback=${fallbacks}`);
  }
  return out;
}


// ---- S4 bench: tournaments (A19, A20) and puzzles (A21) with the same code as the arena screen
async function tournament(c: TournamentSettings & { threads?: number; temperature?: number; date?: string; resume?: { id: string; created: string; games: GameRecord[] }; maxGames?: number }) {
  const cfg: ArenaConfig = { white: '', black: '', games: 0, maxPlies: c.maxPlies, mode: c.mode, policy: c.policy, seed: c.seed, openings: c.openings, threads: c.threads, temperature: c.temperature };
  const { players, gamesPerPair, openings, openingStart, seed, maxPlies, mode, policy, date } = c;
  const settings: TournamentSettings = { players, gamesPerPair, openings, openingStart, seed, maxPlies, mode, policy };
  return runTournament(settings, {
    makePlayer: (spec, seed) => seat(spec, cfg, seed), resume: c.resume, maxGames: c.maxGames,
    run: { app_version: __APP_VERSION__, device: device(), ...(date ? { date } : {}) },
    onGame: (r) => { const g = r.games[r.games.length - 1]; console.log(`[arena] tournament game ${r.games.length}: ${g.white} vs ${g.black} ${g.result} (${g.termination}, ${g.moves.length} plies)`); },
  });
}
async function puzzles(c: { player: string; set: 'ci' | 'all'; jsonl: string; threads?: number; seed?: number; mode?: MoveMode; from?: number; limit?: number; resume?: Parameters<typeof runPuzzles>[4] extends infer O ? O extends { resume?: infer R } ? R : never : never; max?: number }) {
  const all = parsePuzzles(c.jsonl).filter((p) => c.set === 'all' || p.ci);
  const list = all.slice(c.from ?? 0, c.limit ? (c.from ?? 0) + c.limit : undefined);
  const cfg: ArenaConfig = { white: '', black: '', games: 0, maxPlies: 200, mode: c.mode ?? 'listed', policy: 'benchmark', seed: c.seed ?? 1, openings: [], threads: c.threads };
  let n = 0;
  return runPuzzles(c.set, list, c.player, (seed) => seat(c.player, { ...cfg, mode: c.mode ?? defaultMode(c.player) }, seed), {
    seed: c.seed ?? 1, mode: c.mode ?? defaultMode(c.player), resume: c.resume, max: c.max,
    onPuzzle: (r) => { n++; if (n % 10 === 0) console.log(`[arena] puzzles ${c.player}: ${r.attempts.length}/${list.length}, first ${r.report.total.first}, full ${r.report.total.full}`); },
  });
}
function defaultMode(spec: string): MoveMode {
  const id = spec.replace(/^preset:/, '');
  return profiles.find((p) => p.id === id)?.protocol === 'chess-tokens' ? 'constrained' : 'listed';
}

declare global { interface Window { __pawnstorm: unknown } }
window.__pawnstorm = { ready: true, load, loadFile, complete, tokenizeRaw, timed, playGames, countTokens, templatedTokens, chat, unload, device, coachFixtureHints, learnerGames, tournament, puzzles };
void clearOpfs().then(() => { document.body.dataset.ready = '1'; });
