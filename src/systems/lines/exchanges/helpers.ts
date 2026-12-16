import type { Exchange, When } from '../types';

/** One conversation: its turns, alternating a, b, a, ... */
export type Turns = string[];

/** Conversations whose turns alternate between the two speakers, all with the same filters. */
export function talk(when: When | undefined, whenB: When | undefined, convs: Turns[]): Exchange[] {
  return convs.map((c) => {
    const e: Exchange = { turns: c.map((t, i) => ({ who: i % 2 ? ('b' as const) : ('a' as const), t })) };
    if (when) e.when = when;
    if (whenB) e.whenB = whenB;
    return e;
  });
}

/** One speaker only (a phone call): every line is a turn by 'a'. */
export function solo(when: When | undefined, convs: Turns[]): Exchange[] {
  return convs.map((c) => {
    const e: Exchange = { turns: c.map((t) => ({ who: 'a' as const, t })) };
    if (when) e.when = when;
    return e;
  });
}
