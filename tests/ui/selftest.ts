// Calibration pages for the in-repo ui-validate (A31): one clean page that must pass with zero
// violations, and seeded pages that must each be caught by the named check.
import personality from '../../docs/personality.json' with { type: 'json' };

const pal = personality.palette.light;
const font = personality.type.stacks[0];
const base = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: ${pal.bg}; color: ${pal.text}; font-family: ${font}; font-size: 16px; }
  main { padding: 16px; max-width: 600px; }
  h1 { font-size: 32px; margin: 0 0 16px; }
  p { margin: 0 0 16px; }
  button, a.button { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; padding: 8px 16px; border-radius: 12px;
    border: 1px solid ${pal.border}; background: ${pal.surface}; color: ${pal.text}; font: inherit; font-size: 16px; text-decoration: none; }
  .primary { background: ${pal.accent}; color: ${pal['accent-text']}; border-color: ${pal.accent}; }
  summary { display: flex; align-items: center; min-height: 44px; }
  button:focus-visible, a:focus-visible, summary:focus-visible { outline: 3px solid ${pal.accent}; outline-offset: 2px; }
`;
const page = (body: string, css = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${base}${css}</style></head><body><main>${body}</main></body></html>`;

export const CLEAN = page(`<h1>Arena</h1><p>Pick models and the number of games.</p><button class="primary">Start tournament</button> <button>Stop</button>
  <details data-how><summary>How this works</summary><p>Model preset:lfm2.5-230m-chess, sha256 d9951f640ea38f1c52a2969f6cdfe1d8, 4 threads.</p></details>`);

/** check name -> a page that violates only (or at least) that check */
export const SEEDED: Record<string, string> = {
  copy: page(`<h1>Arena</h1><p>We leverage wllama on preset:qwen with 4 threads.</p><button class="primary">Start tournament</button>`),
  primary: page(`<h1>Arena</h1><button class="primary">Start tournament</button> <button class="primary">Run puzzles</button>`),
  button: page(`<h1>Arena</h1><button class="primary">Start tournament</button> <button>Start a brand new tournament now</button>`),
  colour: page(`<h1>Arena</h1><p style="color:#ff00ff">Pink text.</p><button class="primary">Start tournament</button>`),
  type: page(`<h1>Arena</h1><p style="font-size:15px">Odd size.</p><p style="font-family:Georgia,serif">Odd face.</p><button class="primary">Start tournament</button>`),
  spacing: page(`<h1>Arena</h1><p style="padding:5px">Off grid.</p><button class="primary">Start tournament</button>`),
  radius: page(`<h1>Arena</h1><p style="border-radius:7px;background:${pal.surface}">Odd corners.</p><button class="primary">Start tournament</button>`),
  clipping: page(`<h1>Arena</h1><p style="width:2000px">Too wide.</p><p style="width:60px;overflow:hidden;white-space:nowrap">This text is cut off here</p><button class="primary">Start tournament</button>`),
  contrast: page(`<h1>Arena</h1><p style="color:${pal.border}">Faint text.</p><button class="primary">Start tournament</button>`),
  target: page(`<h1>Arena</h1><button class="primary">Start tournament</button> <button style="min-height:0;min-width:0;padding:0 4px;font-size:12px">Stop</button>`),
  height: page(`<h1>Arena</h1><div style="height:4000px"></div><button class="primary">Start tournament</button>`),
  line: page(`<h1>Arena</h1><p style="max-width:none;width:1200px">${'Every pairing plays with colours swapped over the opening suite. '.repeat(3)}</p><button class="primary">Start tournament</button>`, 'main { max-width: none; }'),
  repeat: page(`<h1>Arena</h1><p>Every pairing plays twice here.</p><p>Every pairing plays twice here.</p><a class="button" href="#/x">Leaderboard</a> <a class="button" href="#/x">Leaderboard</a><button class="primary">Start tournament</button>`),
  structure: page(`<h1>Arena</h1><h1>Again</h1><h4>Deep</h4><input id="x"><button class="primary">Start tournament</button>`),
  focus: page(`<h1>Arena</h1><button class="primary" style="outline:none">Start tournament</button>`, 'button:focus-visible { outline: none !important; }'),
};
