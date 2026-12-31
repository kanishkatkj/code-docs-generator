export * from '../../server/src/map/lists.ts';

export const matches = (search: string, ...texts: string[]) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const all = texts.join(' ').toLowerCase();
  return words.every((w) => all.includes(w));
};
