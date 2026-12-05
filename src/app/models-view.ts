// The models screen (#/models): the bundled models, the user's own (labelled unverified), and
// "Add model" from a Hugging Face link, a file on this device, or a model server on the user's own
// machine or network. A file is checked (GGUF header, size, sha256) before it can be saved.
import copy from '../copy.json';
import { parseGguf, formatBytes, type GgufMeta } from '../models/gguf';
import { checkEndpoint, EndpointRuntime } from '../models/endpoint';
import { validateProfile, type ModelProfile, type ProfileSource } from '../models/profile';
import { PROMPT_PROFILE_VERSION } from '../players/prompt';
import { presetIds, getPreset, limits, DEFAULT_OPPONENT } from '../players/preset';
import { button, fill, h } from './dom';
import { downloadHf, parseHfLink } from './hf';
import { listUserModels, newId, removeUserModel, saveUserModel, sha256Hex, USER_PREFIX } from './user-models';
import { deletePresetDownload, isPresetCached } from './models';

const M = copy.models;
const SAMPLING = { temperature: 0, top_p: 1, seed: 1, max_tokens: 48, retry_temperature: 0.8 };
const DEFAULT_CTX = 2048;

type Pending =
  | { kind: 'gguf'; source: ProfileSource; meta: GgufMeta; blob: Blob; suggestedName: string }
  | { kind: 'endpoint'; base: string; models: string[] };

export function modelsView(): { el: HTMLElement; dispose(): void } {
  const root = h('section', { class: 'models', 'data-state': 'list' });
  const error = h('p', { class: 'notice error', 'data-testid': 'add-error', role: 'alert' }, '');
  const progress = h('p', { class: 'status', 'data-testid': 'add-progress', 'aria-live': 'polite' }, '');
  const saved = h('p', { class: 'status', 'data-testid': 'saved', 'aria-live': 'polite' }, '');
  const reviewBox = h('div', { class: 'card review', 'data-testid': 'review', hidden: '' });
  const list = h('ul', { class: 'model-list', 'data-testid': 'model-list' });
  let busy = false;
  let disposed = false;

  const setState = (s: 'list' | 'empty' | 'downloading' | 'error') => { root.dataset.state = s; };
  const fail = (msg: string) => { if (disposed) return; error.textContent = msg; progress.textContent = ''; reviewBox.hidden = true; setState('error'); };
  const clear = () => { error.textContent = ''; saved.textContent = ''; progress.textContent = ''; reviewBox.hidden = true; reviewBox.replaceChildren(); };

  // --- Hugging Face link
  const hfInput = h('input', { id: 'hf-url', type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: M.hf_placeholder }) as HTMLInputElement;
  const hfForm = h('form', { class: 'add-row' }, h('label', { for: 'hf-url' }, M.hf_label), hfInput, button(M.hf_submit, () => {}, { type: 'submit' })) as HTMLFormElement;
  hfForm.addEventListener('submit', (e) => { e.preventDefault(); void run(async () => {
    const url = parseHfLink(hfInput.value);
    if (!url) return fail(M.bad_link);
    setState('downloading');
    const bytes = await downloadHf(url, limits.maxModelFileBytes, (n, t) => { progress.textContent = fill(M.downloading, { loaded: formatBytes(n), total: formatBytes(t) }); });
    await checkFile(bytes, { type: 'hf', url }, decodeURIComponent(url.split('/').pop()!.replace(/\.gguf$/i, '')));
  }); });

  // --- local file
  const fileInput = h('input', { id: 'model-file', type: 'file', accept: '.gguf' }) as HTMLInputElement;
  const fileRow = h('div', { class: 'add-row' }, h('label', { for: 'model-file' }, M.file_label), fileInput);
  fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; if (f) void run(async () => {
    setState('downloading');
    progress.textContent = M.checking;
    const bytes = new Uint8Array(await f.arrayBuffer());
    await checkFile(bytes, { type: 'file', name: f.name }, f.name.replace(/\.gguf$/i, ''));
    fileInput.value = '';
  }); });

  // --- model server
  const serverInput = h('input', { id: 'server-url', type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: M.server_placeholder }) as HTMLInputElement;
  const serverForm = h('form', { class: 'add-row' }, h('label', { for: 'server-url' }, M.server_label), serverInput, button(M.server_submit, () => {}, { type: 'submit' }), h('p', { class: 'muted' }, M.server_help)) as HTMLFormElement;
  serverForm.addEventListener('submit', (e) => { e.preventDefault(); void run(async () => {
    const c = checkEndpoint(serverInput.value); // checked here, before anything is sent
    if (!c.ok) return fail(c.message);
    progress.textContent = M.connecting;
    const models = await EndpointRuntime.listModels(c.base);
    if (!models.length) return fail(M.no_models);
    review({ kind: 'endpoint', base: c.base, models });
  }); });

  // one thing at a time: while a file is checked or saved, the add controls are disabled
  const setBusy = (b: boolean) => { busy = b; addSet.disabled = b; };
  async function run(f: () => Promise<void>) {
    if (busy) return;
    setBusy(true); clear();
    try { await f(); } catch (e) { fail(String((e as Error)?.message ?? e)); } finally { setBusy(false); }
  }

  async function checkFile(bytes: Uint8Array, src: { type: 'hf'; url: string } | { type: 'file'; name: string }, suggestedName: string) {
    const r = parseGguf(bytes, bytes.length, limits.maxModelFileBytes);
    if (!r.ok) return fail(r.message);
    progress.textContent = M.checking;
    const sha256 = await sha256Hex(bytes as Uint8Array<ArrayBuffer>); // hashed in place, no copy
    const source: ProfileSource = src.type === 'hf' ? { type: 'hf', url: src.url, sha256, size: bytes.length } : { type: 'file', name: src.name, sha256, size: bytes.length };
    review({ kind: 'gguf', source, meta: r.meta, blob: new Blob([bytes as Uint8Array<ArrayBuffer>]), suggestedName: r.meta.name ?? suggestedName });
  }

  function review(p: Pending) {
    if (disposed) return;
    progress.textContent = '';
    setState('list');
    const name = h('input', { id: 'model-name', type: 'text', autocomplete: 'off' }) as HTMLInputElement;
    const ctx = h('input', { id: 'context', type: 'number', min: '128', max: '131072', step: '1' }) as HTMLInputElement;
    const rows: (HTMLElement | string)[] = [h('h2', {}, M.review_title), h('label', { for: 'model-name' }, M.name_label), name];
    let tpl: HTMLTextAreaElement | null = null;
    let serverModel: HTMLSelectElement | null = null;
    let runtime = 'wllama';
    if (p.kind === 'gguf') {
      name.value = p.suggestedName;
      const sha = p.source.type === 'hf' || p.source.type === 'file' ? p.source.sha256 : '';
      const size = p.source.type === 'hf' || p.source.type === 'file' ? p.source.size : 0;
      ctx.value = String(Math.min(p.meta.contextLength ?? DEFAULT_CTX, DEFAULT_CTX));
      tpl = h('textarea', { id: 'chat-template', rows: '5', spellcheck: 'false' }) as HTMLTextAreaElement;
      tpl.value = p.meta.chatTemplate ?? '';
      rows.push(
        h('p', {}, `${M.sha256}: `, h('code', { 'data-testid': 'sha256' }, sha)),
        h('p', {}, `${M.size}: ${formatBytes(size)}`),
        h('p', { 'data-testid': 'trained-context' }, p.meta.contextLength ? fill(M.trained_context, { n: p.meta.contextLength }) : ''),
        h('label', { for: 'context' }, M.context_label), ctx,
        h('label', { for: 'chat-template' }, M.template_label), tpl,
        p.meta.chatTemplate ? '' : h('p', { class: 'muted' }, M.template_none),
      );
    } else {
      runtime = 'endpoint';
      serverModel = h('select', { id: 'server-model' }) as HTMLSelectElement;
      for (const m of p.models) serverModel.append(h('option', { value: m }, m));
      name.value = p.models[0];
      ctx.value = '4096';
      rows.push(h('label', { for: 'server-model' }, M.server_model), serverModel, h('label', { for: 'context' }, M.context_label), ctx);
    }
    const draft = (): ModelProfile => ({
      id: newId(name.value || 'model'), name: name.value.trim() || 'model',
      source: p.kind === 'gguf' ? p.source : { type: 'endpoint', url: p.base, model: serverModel!.value },
      runtime, chatTemplate: p.kind === 'endpoint' ? 'server' : (!tpl!.value.trim() || tpl!.value === (p.meta.chatTemplate ?? '') ? 'gguf' : tpl!.value),
      contextLength: Number(ctx.value), sampling: { ...SAMPLING }, promptProfile: PROMPT_PROFILE_VERSION,
      moveModes: ['free', 'listed', 'constrained'], defaultMoveMode: 'listed',
    });
    const check = validateProfile(draft());
    if (check.ok && check.unsupportedModes.length) rows.push(h('p', { class: 'muted', 'data-testid': 'unsupported' }, M.unsupported));
    const saveBtn = button(M.save, () => void run2(), { class: 'primary' });
    const cancel = button(M.cancel, () => clear());
    rows.push(h('div', { class: 'controls' }, saveBtn, cancel));
    reviewBox.replaceChildren(...rows);
    reviewBox.hidden = false;
    async function run2() {
      const prof = draft();
      const v = validateProfile(prof);
      if (!v.ok) { error.textContent = v.errors.join('; '); return; }
      if (busy) return;
      saveBtn.disabled = true;
      setBusy(true);
      try {
        await saveUserModel(prof, p.kind === 'gguf' ? p.blob : undefined);
      } catch (e) { saveBtn.disabled = false; return fail(String((e as Error)?.message ?? e)); } finally { setBusy(false); }
      clear();
      saved.textContent = M.saved;
      renderList();
    }
  }

  function modelItem(id: string, name: string, badge: string, detail: string, seat: string, onRemove?: () => void) {
    const li = h('li', { 'data-model-id': id },
      h('span', { class: 'model-name' }, name),
      h('span', { class: `badge${badge === M.unverified ? ' unverified' : ''}`, 'data-testid': 'badge' }, badge),
      h('span', { class: 'muted' }, detail),
      h('span', { class: 'model-actions' },
        h('a', { class: 'button', href: `#/play?opponent=${encodeURIComponent(seat)}` }, M.play),
        h('a', { class: 'button', href: `#/watch?white=${encodeURIComponent(seat)}&black=${encodeURIComponent(seat)}` }, M.watch),
        h('a', { class: 'button', href: `#/coach?opponent=${encodeURIComponent(DEFAULT_OPPONENT)}&coach=${encodeURIComponent(seat)}` }, M.coach),
        onRemove ? button(M.remove, onRemove) : ''));
    return li;
  }

  function renderList() {
    const mine = listUserModels();
    const items: HTMLElement[] = mine.map((p) => modelItem(p.id, p.name, M.unverified,
      p.source.type === 'hf' ? M.source_hf : p.source.type === 'file' ? M.source_file : M.source_endpoint, `${USER_PREFIX}${p.id}`,
      () => { if (confirm(fill(M.remove_confirm, { name: p.name }))) void removeUserModel(p.id).then(renderList); }));
    const presets = presetIds().map((id) => { const pr = getPreset(id)!; const li = modelItem(id, pr.profile.name, M.bundled, formatBytes(pr.file.size), `preset:${id}`); items.push(li); return [id, li] as const; });
    list.replaceChildren(...items);
    // a downloaded preset can be deleted from this browser on its own (A25)
    for (const [id, li] of presets) {
      void isPresetCached(id).then((cached) => {
        if (!cached || disposed) return;
        const actions = li.querySelector('.model-actions')!;
        const del = button(M.delete_download, () => {
          if (!confirm(`${copy.states.confirm_destructive.title}\n${copy.states.confirm_destructive.body}`)) return;
          void deletePresetDownload(id).then(() => { del.remove(); mark.remove(); });
        });
        const mark = h('span', { class: 'badge', 'data-testid': 'downloaded' }, M.downloaded);
        li.querySelector('[data-testid=badge]')!.after(mark);
        actions.append(del);
      });
    }
    emptyNote.hidden = mine.length > 0;
    if (root.dataset.state !== 'error') setState(mine.length ? 'list' : 'empty');
  }

  const emptyNote = h('p', { class: 'muted', 'data-testid': 'empty' }, M.empty);
  const addSet = h('fieldset', { class: 'plain' }, hfForm, fileRow, serverForm) as HTMLFieldSetElement;
  root.append(
    h('h1', {}, M.title),
    h('div', { class: 'card add' }, h('h2', {}, M.add_title), h('p', {}, M.add_body), addSet, progress, error, saved),
    reviewBox,
    h('h2', {}, M.list_title), emptyNote, list,
  );
  renderList();
  return { el: root, dispose() { disposed = true; } };
}
