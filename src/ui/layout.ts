// Classes of the exercise screens made from what they show: a long word or option gets a smaller type, a long gloss
// too, and a word's letter boxes are grouped by its words.

// A word, an option or a noun: " len-l" from 13 characters, " len-xl" from 19.
export const lenClass = (s: string): string => (s.length > 18 ? " len-xl" : s.length > 12 ? " len-l" : "");

// The gloss under an exercise's title: " long" from 35 characters, else " long-word" with a word of 15 or more (it
// would break inside the word at the big type).
export const glossClass = (ru: string): string =>
  ru.length > 34 ? " long" : ru.split(/\s+/).some((w) => w.length > 14) ? " long-word" : "";

// The letter boxes of a word: " small" from 13 characters.
export const boxesClass = (chars: readonly string[]): string => (chars.length > 12 ? " small" : "");

// The indexes of a word's characters, grouped by its words (a space starts a group), so phrases wrap at spaces.
export function charGroups(chars: readonly string[]): number[][] {
  const groups: number[][] = [[]];
  chars.forEach((c, i) => {
    if (c === " ") groups.push([]);
    else groups.at(-1)!.push(i);
  });
  return groups;
}
