// ui-validate (in-repo; A31): an in-browser audit of one screen in one state, measured in real
// Chromium against docs/personality.json. `audit` is serialised into the page with page.evaluate,
// so it must be self-contained (no imports, no closures over module scope).
//
// Checks (profile "full"):
//   copy      banned words and internal details (ids, URLs, paths, digests, codes, runtime words)
//             in visible text outside a "How this works" disclosure (details[data-how])
//   primary   exactly the screen's one primary action (.primary), with the expected label
//   button    visible buttons: at most max_button_words words
//   colour    every painted colour (text, background, border) is a palette colour of this scheme
//             (elements marked data-art, the board and pieces, are artwork and exempt)
//   type      font sizes from the type scale; font families from the stacks
//   spacing   padding, margin and gap in multiples of space_unit
//   radius    corner radius 0, one of the radii, or a full pill/circle
//   clipping  no horizontal page scroll; no element whose text is cut off
//   contrast  text against its background: 4.5:1 (3:1 for large text)
//   target    interactive elements at least 44x44 px on phone (inline links in text exempt)
//   height    page height within the screen height budget for this viewport
//   line      paragraphs no wider than max_line_chars characters
//   repeat    the same sentence (4+ words) or the same link twice on one screen
//   structure one h1, no skipped heading levels, every form control labelled, a main landmark

export interface AuditConfig {
  scheme: 'light' | 'dark';
  viewport: 'phone' | 'desktop';
  primary: string | null;
  personality: {
    words: { banned: string[] };
    leak_allow: string[];
    palette: Record<'light' | 'dark', Record<string, string>>;
    type: { stacks: string[]; scale: number[] };
    radius: number[];
    space_unit: number;
    voice: { max_button_words: number };
    limits: { screen_height_budget_px: Record<'phone' | 'desktop', number>; max_line_chars: number };
  };
}
export interface Violation { check: string; detail: string; where: string }

export function audit(cfg: AuditConfig): Violation[] {
  const out: Violation[] = [];
  const P = cfg.personality;
  const where = (el: Element) => {
    const id = el.id ? `#${el.id}` : '';
    const tid = el.getAttribute('data-testid') ? `[data-testid=${el.getAttribute('data-testid')}]` : '';
    const cls = el.classList.length ? `.${[...el.classList].join('.')}` : '';
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${id}${tid}${cls}${text ? ` "${text}"` : ''}`;
  };
  const add = (check: string, detail: string, el: Element | null) => out.push({ check, detail, where: el ? where(el) : 'page' });

  const visible = (el: Element): boolean => {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return false;
    if (el.closest('[hidden], details:not([open]) > :not(summary)')) return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const all = [...document.body.querySelectorAll('*')].filter(visible) as HTMLElement[];
  const isArt = (el: Element) => !!el.closest('[data-art]');
  const inHow = (el: Element) => !!el.closest('details[data-how]');
  const ownText = (el: Element) => [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join('').trim();

  // ---- colour helpers
  const parse = (c: string): [number, number, number, number] | null => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  };
  const hex = (c: string) => { const h = c.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
  const palette = Object.values(P.palette[cfg.scheme]).map(hex);
  const inPalette = (c: string) => {
    const p = parse(c);
    if (!p || p[3] === 0) return true;
    return palette.some((q) => Math.abs(q[0] - p[0]) <= 1 && Math.abs(q[1] - p[1]) <= 1 && Math.abs(q[2] - p[2]) <= 1);
  };
  const lum = ([r, g, b]: number[]) => {
    const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const bgOf = (el: Element): number[] => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const p = parse(getComputedStyle(e).backgroundColor);
      if (p && p[3] > 0.5) return p.slice(0, 3);
    }
    return hex(P.palette[cfg.scheme].bg);
  };

  // ---- copy leaks
  const banned = P.words.banned.map((w) => new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu'));
  const leaks: [string, RegExp][] = [
    ['seat id', /\b(preset|user|ladder|fixture):[\w.-]+/i],
    ['URL', /\bhttps?:\/\/\S+/i],
    ['file path', /(^|\s)[\w.-]*\/[\w./-]+\.(gguf|json|js|ts|wasm|html)\b/i],
    ['digest', /\b[0-9a-f]{16,}\b/i],
    ['error code', /\b(HTTP \d{3}|TypeError|RangeError|Error:|undefined|NaN|\[object)\b/],
    ['runtime detail', /\b(threads?|cores?|cross-origin|isolated|service worker|IndexedDB|Cache Storage|localStorage|sha256)\b/i],
  ];
  const allow = P.leak_allow.map((s) => new RegExp(s, 'i'));
  for (const el of all) {
    const t = ownText(el);
    if (!t || inHow(el) || el.closest('input, textarea, select, option')) continue;
    for (const re of banned) if (re.test(t)) add('copy', `banned word ${re.source.match(/\)(.+)\(/)?.[1] ?? ''}`, el);
    for (const [name, re] of leaks) if (re.test(t) && !allow.some((a) => a.test(t))) add('copy', `internal detail (${name}): ${t.match(re)![0]}`, el);
  }

  // ---- primary action
  const primaries = all.filter((el) => el.matches('.primary'));
  if (cfg.primary === null) { for (const p of primaries) add('primary', 'this screen has no primary action', p); }
  else if (primaries.length !== 1) add('primary', `expected 1 primary action "${cfg.primary}", found ${primaries.length}`, primaries[1] ?? null);
  else if ((primaries[0].textContent ?? '').trim() !== cfg.primary) add('primary', `primary action reads "${(primaries[0].textContent ?? '').trim()}", expected "${cfg.primary}"`, primaries[0]);

  // ---- buttons
  for (const el of all.filter((e) => e.matches('button, a.button, [role=button], summary'))) {
    const words = (el.textContent ?? '').trim().split(/\s+/).filter((w) => /\p{L}/u.test(w));
    if (words.length > P.voice.max_button_words) add('button', `${words.length} words (max ${P.voice.max_button_words})`, el);
  }

  // ---- colour, type, spacing, radius
  const stacks = P.type.stacks.map((s) => s.replace(/\s+/g, ''));
  for (const el of all) {
    if (isArt(el)) continue;
    const s = getComputedStyle(el);
    const text = ownText(el);
    if (text && !inPalette(s.color)) add('colour', `text colour ${s.color}`, el);
    if (!inPalette(s.backgroundColor)) add('colour', `background ${s.backgroundColor}`, el);
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none' && !inPalette(s[`border${side}Color`])) { add('colour', `border ${s[`border${side}Color`]}`, el); break; }
    }
    if (text) {
      const fs = parseFloat(s.fontSize);
      if (!P.type.scale.some((x) => Math.abs(x - fs) < 0.5)) add('type', `font size ${fs}px not in the scale`, el);
      if (!stacks.includes(s.fontFamily.replace(/\s+/g, '')) && !el.closest('input, select, textarea, button')) add('type', `font family ${s.fontFamily}`, el);
    }
    for (const prop of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'rowGap', 'columnGap'] as const) {
      const v = parseFloat(s[prop]);
      if (Number.isFinite(v) && v > 0 && Math.abs(v / P.space_unit - Math.round(v / P.space_unit)) > 0.01) { add('spacing', `${prop} ${v}px is not a multiple of ${P.space_unit}`, el); break; }
    }
    const r = parseFloat(s.borderTopLeftRadius);
    const box = el.getBoundingClientRect();
    if (r > 0 && !P.radius.some((x) => Math.abs(x - r) < 0.5) && r < Math.min(box.width, box.height) / 2 - 0.5) add('radius', `radius ${r}px`, el);
  }

  // ---- clipping
  if (document.documentElement.scrollWidth > innerWidth + 1) add('clipping', `page scrolls sideways (${document.documentElement.scrollWidth}px > ${innerWidth}px)`, null);
  for (const el of all) {
    if (isArt(el) || el.matches('input, select, textarea, ul, ol, table, tbody, thead, tr, html, body')) continue;
    const s = getComputedStyle(el);
    if ((s.overflowX === 'hidden' || s.overflowX === 'clip' || s.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && ownText(el)) add('clipping', 'text is cut off', el);
    const b = el.getBoundingClientRect();
    if (b.right > innerWidth + 1 && ownText(el)) add('clipping', 'text runs off the screen', el);
  }

  // ---- contrast
  for (const el of all) {
    const t = ownText(el);
    if (!t || isArt(el)) continue;
    const s = getComputedStyle(el);
    const c = parse(s.color);
    if (!c) continue;
    const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    const got = ratio(c.slice(0, 3), bgOf(el));
    if (got < need - 0.005) add('contrast', `${got.toFixed(2)}:1 (needs ${need}:1)`, el);
  }

  // ---- tap targets (phone)
  if (cfg.viewport === 'phone') {
    for (const el of all.filter((e) => e.matches('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button]'))) {
      if (isArt(el) && !el.matches('button')) continue;
      if (el.matches('a') && el.closest('p, li') && !el.matches('.button')) continue; // inline link in running text
      const target = el.matches('input[type=checkbox], input[type=radio]') ? (el.closest('label') ?? el) : el;
      const b = target.getBoundingClientRect();
      if (b.width < 43.5 || b.height < 43.5) add('target', `${Math.round(b.width)}x${Math.round(b.height)} px (min 44x44)`, el);
    }
  }

  // ---- height budget
  const budget = P.limits.screen_height_budget_px[cfg.viewport];
  const height = document.documentElement.scrollHeight;
  if (height > budget) add('height', `${height}px tall (budget ${budget}px)`, null);

  // ---- line length
  const ctx = document.createElement('canvas').getContext('2d')!;
  for (const el of all.filter((e) => e.matches('p, li, dd, label, summary, figcaption, blockquote'))) {
    if (!ownText(el) || isArt(el)) continue;
    const s = getComputedStyle(el);
    ctx.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const ch = ctx.measureText('0').width;
    const width = el.getBoundingClientRect().width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    const text = (el.textContent ?? '').trim();
    if (ch > 0 && width / ch > P.limits.max_line_chars + 0.5 && text.length > P.limits.max_line_chars) add('line', `about ${Math.round(width / ch)} characters per line (max ${P.limits.max_line_chars})`, el);
  }

  // ---- repeats
  const seen = new Map<string, Element>();
  for (const el of all) {
    const t = ownText(el).replace(/\s+/g, ' ');
    if (t.split(' ').length < 4 || inHow(el) || el.closest('[data-repeat-ok]')) continue;
    if (seen.has(t)) add('repeat', `the same sentence twice: "${t.slice(0, 50)}"`, el); else seen.set(t, el);
  }
  const links = new Map<string, Element>();
  for (const el of all.filter((e) => e.matches('a[href]'))) {
    const k = `${el.getAttribute('href')}|${(el.textContent ?? '').trim()}`;
    if (el.closest('[data-repeat-ok]')) continue;
    if (links.has(k)) add('repeat', `the same link twice: ${(el.textContent ?? '').trim()}`, el); else links.set(k, el);
  }

  // ---- structure
  const h1 = all.filter((e) => e.matches('h1'));
  if (h1.length !== 1) add('structure', `${h1.length} h1 headings (expected 1)`, h1[1] ?? null);
  let last = 0;
  for (const el of all.filter((e) => /^H[1-6]$/.test(e.tagName))) {
    const n = Number(el.tagName[1]);
    if (last && n > last + 1) add('structure', `heading level skips from h${last} to h${n}`, el);
    last = n;
  }
  if (!document.querySelector('main, [role=main]')) add('structure', 'no main landmark', null);
  for (const el of all.filter((e) => e.matches('input:not([type=hidden]), select, textarea'))) {
    const id = el.id;
    const labelled = el.closest('label') || (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby');
    if (!labelled) add('structure', 'form control without a label', el);
  }
  for (const el of all.filter((e) => e.matches('button, a[href]'))) {
    if (!(el.textContent ?? '').trim() && !el.getAttribute('aria-label')) add('structure', 'control without an accessible name', el);
  }
  return out;
}

/** Tab through the page: every focusable control must show a visible focus ring. */
export async function focusRings(page: import('@playwright/test').Page, max = 60): Promise<Violation[]> {
  const out: Violation[] = [];
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const seen = new Set<string>();
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || /(\d+px\s+){2,3}\d*px?\s*\S/.test(s.boxShadow) && s.boxShadow !== 'none';
      const key = `${el.tagName}|${el.id}|${el.textContent?.trim().slice(0, 30)}|${el.getBoundingClientRect().top}`;
      return { key, ring, where: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.textContent ?? el.getAttribute('aria-label') ?? '').trim().slice(0, 30)}"` };
    });
    if (!r || seen.has(r.key)) break;
    seen.add(r.key);
    if (!r.ring) out.push({ check: 'focus', detail: 'no visible focus ring', where: r.where });
  }
  return out;
}
