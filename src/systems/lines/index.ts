import type { Bank } from './types';
import { BANK as civTalk } from './civTalk';
import { BANK as civSituation } from './civSituation';
import { BANK as roles } from './roles';
import { BANK as approach, EXCHANGES } from './exchanges';

export const BANKS: Bank[] = [civTalk, civSituation, roles, approach];
export { EXCHANGES };
