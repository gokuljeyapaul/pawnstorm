// Pick the players (A35): one list of every seat — the built-in engine, the bundled models, your own
// models and the ladder bots — grouped, and a list of coaches. A change starts a new game with the
// chosen players (the caller rewrites the address).
import copy from '../copy.json';
import { h } from './dom';
import { presetIds } from '../players/preset';
import { listUserModels, USER_PREFIX } from './user-models';
import { ENGINE_LEVEL_SEATS } from '../players/gambit/pin';

export type Groups = [group: string, values: string[]][];

const yours = () => listUserModels().map((p) => `${USER_PREFIX}${p.id}`);

export function playerGroups(): Groups {
  return [
    [copy.game.group_engine, ENGINE_LEVEL_SEATS],
    [copy.game.group_models, presetIds().map((id) => `preset:${id}`)],
    [copy.game.group_yours, yours()],
    [copy.game.group_bots, ['ladder:L0', 'ladder:L1', 'ladder:L2', 'ladder:L3']],
  ];
}

export function coachGroups(): Groups {
  return [
    ['', ['rules']],
    [copy.game.group_models, presetIds().map((id) => `preset:${id}`)],
    [copy.game.group_yours, yours()],
  ];
}

/** a labelled select; groups with a name become option groups, empty groups are left out */
export function pickField(id: string, text: string, groups: Groups, value: string, labelOf: (v: string) => string, onPick: (v: string) => void): HTMLElement {
  const select = h('select', { id }) as HTMLSelectElement;
  const option = (v: string) => h('option', { value: v }, labelOf(v));
  // a player named in the address but not in the lists (a test seat, a removed model) stays choosable
  if (!groups.some(([, vs]) => vs.includes(value))) select.append(option(value));
  for (const [group, vs] of groups) {
    if (!vs.length) continue;
    if (group) select.append(h('optgroup', { label: group }, ...vs.map(option)));
    else select.append(...vs.map(option));
  }
  select.value = value;
  select.addEventListener('change', () => { if (select.value !== value) onPick(select.value); });
  return h('div', { class: 'pick' }, h('label', { for: id }, text), select);
}
