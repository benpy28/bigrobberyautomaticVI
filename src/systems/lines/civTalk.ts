/**
 * Ordinary chat with civilians (talk and provoke). Owned keys: see keys.ts.
 * The lines live in civTalk/*.ts; this file only puts the bank together.
 */
import type { Bank } from './types';
import { JOBS1 } from './civTalk/jobs1';
import { JOBS2 } from './civTalk/jobs2';
import { JOBS3 } from './civTalk/jobs3';
import { JOBS4 } from './civTalk/jobs4';
import { JOBS5 } from './civTalk/jobs5';
import { JOBS6 } from './civTalk/jobs6';
import { GREET } from './civTalk/greet';
import { WEATHER } from './civTalk/weather';
import { DISTRICT } from './civTalk/districts';
import { TIP } from './civTalk/tips';
import {
  BACK_OFF, BRUSH_OFF, PATIENCE_OUT, PULL_GUN, SQUARE_UP, YOU_PROVOKE_1, YOU_PROVOKE_2, YOU_PROVOKE_3,
} from './civTalk/provoke';

const JOB_FILES = [JOBS1, JOBS2, JOBS3, JOBS4, JOBS5, JOBS6];

export const BANK: Bank = {
  greet: GREET,
  smalltalk: JOB_FILES.flatMap((f) => f.smalltalk),
  district: DISTRICT,
  weather: WEATHER,
  tip: TIP,
  patienceOut: PATIENCE_OUT,
  brushOff: BRUSH_OFF,
  retort: JOB_FILES.flatMap((f) => f.retort),
  backOff: BACK_OFF,
  squareUp: SQUARE_UP,
  pullGun: PULL_GUN,
  youProvoke1: YOU_PROVOKE_1,
  youProvoke2: YOU_PROVOKE_2,
  youProvoke3: YOU_PROVOKE_3,
};
