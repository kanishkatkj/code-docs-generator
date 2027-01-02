import { settingRows } from '../map/lists.ts';
import type { CodeMap } from '../map/types.ts';
import type { Text } from './overview.ts';
import { services } from './setup.ts';

/** Something the code can't tell. Answers are saved under the id, so it must not change. */
export interface Question {
  id: string;
  text: Text;
  /** Which documents show it. */
  in: ('handover' | 'paper')[];
}

/** By the id of the question. */
export type Answers = Record<string, string>;

export const MAX_ANSWER = 2000;

export function questions(map: CodeMap): Question[] {
  const secret = settingRows(map).filter((s) => /(KEY|SECRET|TOKEN|PASS(WORD)?|CREDENTIAL)/i.test(s.name) && !/(EXPIR|MINUTES|HOURS|DAYS|SECONDS|LENGTH|_TTL)/i.test(s.name)).slice(0, 8);
  return [
    { id: 'problem', text: ['Which problem does this solve, and who uses it?'], in: ['handover', 'paper'] },
    { id: 'why', text: ['Why was it built this way, and what was tried before?'], in: ['handover', 'paper'] },
    { id: 'works', text: ['How well does it work? Were there measurements, or opinions of users?'], in: ['paper'] },
    { id: 'broken', text: ['What is broken or unfinished right now?'], in: ['handover'] },
    { id: 'next', text: ['What should be built next?'], in: ['handover', 'paper'] },
    { id: 'runs', text: ['Where does it run, and how does a new version get there?'], in: ['handover'] },
    ...services(map).map((s): Question => ({ id: `owner:${s.name}`, text: [`Who owns the account or server for ${s.name.replace(/^An /, 'the ')}, and how can someone get access?`], in: ['handover'] })),
    ...(secret.length ? [{ id: 'secrets', text: ['Where are the real values of ', ...secret.flatMap((s, i): Text => [...(i ? [', '] : []), { code: s.name }]), ' kept?'], in: ['handover'] } as Question] : []),
    { id: 'help', text: ['Who can someone ask when something goes wrong?'], in: ['handover'] },
  ];
}
