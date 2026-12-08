/**
 * Recovery-phrase confirmation helpers. After writing the phrase down, the
 * user proves they have it by typing back randomly chosen words. Pure and
 * fully unit-tested; randomness here is a memory check, not a secret.
 */

/** Picks `count` distinct random word indexes in [0, wordCount). */
export function pickConfirmationIndexes(wordCount: number, count = 3, random: () => number = Math.random): number[] {
  if (wordCount < count) throw new Error("Phrase is shorter than the confirmation asks for");
  const indexes = new Set<number>();
  while (indexes.size < count) {
    indexes.add(Math.floor(random() * wordCount));
  }
  return [...indexes].sort((a, b) => a - b);
}

/** Returns the subset of picks whose value does not match the phrase word (case-insensitive). */
export function findConfirmationMismatches(words: string[], picks: Array<{ index: number; value: string }>): number[] {
  return picks
    .filter(({ index, value }) => (words[index] ?? "").toLowerCase() !== value.trim().toLowerCase() || value.trim() === "")
    .map(({ index }) => index);
}
