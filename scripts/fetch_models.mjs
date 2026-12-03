#!/usr/bin/env node
// Download pinned preset models once into .cache/models/ and verify size + sha256
// against scripts/model_manifest.json. Retries transient failures up to 6 times.
//   node scripts/fetch_models.mjs            # every model
//   node scripts/fetch_models.mjs --ci       # only models marked "ci": true
//   node scripts/fetch_models.mjs --id qwen2.5-0.5b
// Test overrides (hermetic tests only): PAWNSTORM_MODEL_MANIFEST, PAWNSTORM_MODEL_DIR,
// PAWNSTORM_MODEL_BASE_URL (instead of https://huggingface.co), PAWNSTORM_FETCH_ATTEMPTS,
// PAWNSTORM_FETCH_BACKOFF_MS.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync, readFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const manifest = JSON.parse(readFileSync(path.resolve(ROOT, env.PAWNSTORM_MODEL_MANIFEST ?? 'scripts/model_manifest.json'), 'utf8'));
const dir = path.resolve(ROOT, env.PAWNSTORM_MODEL_DIR ?? '.cache/models');
const baseUrl = env.PAWNSTORM_MODEL_BASE_URL ?? 'https://huggingface.co';
const attempts = Number(env.PAWNSTORM_FETCH_ATTEMPTS ?? 6);
const backoffMs = Number(env.PAWNSTORM_FETCH_BACKOFF_MS ?? 2000);
mkdirSync(dir, { recursive: true });
const args = process.argv.slice(2);
let models = manifest.models;
if (args.includes('--ci')) models = models.filter((m) => m.ci);
const idIdx = args.indexOf('--id');
if (idIdx >= 0) models = models.filter((m) => m.id === args[idIdx + 1]);

async function sha256(file) {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
}

async function verify(m, file) {
  if (!existsSync(file)) return 'missing';
  const size = statSync(file).size;
  if (size !== m.size) return `size ${size} != ${m.size}`;
  const sum = await sha256(file);
  if (sum !== m.sha256) return `sha256 ${sum} != ${m.sha256}`;
  return 'ok';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
for (const m of models) {
  const file = path.join(dir, m.file);
  const state = await verify(m, file);
  if (state === 'ok') { console.log(`[cached] ${m.id} ${m.file} sha256 ok`); continue; }
  const url = `${baseUrl}/${m.repo}/resolve/${m.revision}/${m.file}`;
  let ok = false;
  for (let attempt = 1; attempt <= attempts && !ok; attempt++) {
    const t0 = Date.now();
    try {
      console.log(`[download] ${m.id} attempt ${attempt}: ${url}`);
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const tmp = file + '.part';
      await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
      renameSync(tmp, file);
      const v = await verify(m, file);
      if (v !== 'ok') { unlinkSync(file); throw new Error(`verify failed: ${v}`); }
      console.log(`[ok] ${m.id} ${(m.size / 1e6).toFixed(0)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s, sha256 ok`);
      ok = true;
    } catch (e) {
      console.log(`[retry] ${m.id}: ${e.message}`);
      if (attempt < attempts) await sleep(Math.min(30000, backoffMs * 2 ** attempt));
    }
  }
  if (!ok) { console.log(`[FAIL] ${m.id} could not be downloaded and verified`); failed++; }
}
process.exit(failed ? 1 : 0);
