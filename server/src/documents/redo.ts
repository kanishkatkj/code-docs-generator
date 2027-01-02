import type { Written } from './readers.ts';

/** One section that is written again, while the rest stays as it is. */
export interface Redo {
  id: string;
  /** Its place in the document, from 0. */
  section: number;
  /** What the person wants to read more about. Empty for just another text. */
  about: string;
  /** With "nothing", no other text passed the checks, and the old one stayed. */
  status: 'waiting' | 'done' | 'nothing' | 'failed';
}

/** The list of features has everything the map knows, so the AI has nothing to choose there. */
export const canRedo = ({ part }: Pick<Written['sections'][number], 'part'>) => part !== 'features';
