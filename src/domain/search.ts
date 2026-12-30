/** Lower-case, accents removed, punctuation turned into single spaces, trimmed. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Portuguese and English words that don't say what a food is: "peito de frango" is "Frango, peito". */
const SMALL_WORDS = new Set(
  'a o e as os ao aos de do da dos das em no na nos nas com the of and with in'.split(' '),
);

/** Words of a query, normalized. Small words are left out unless there is nothing else. */
export function queryWords(query: string): string[] {
  const words = normalize(query).split(' ').filter(Boolean);
  const telling = words.filter((w) => !SMALL_WORDS.has(w));
  return telling.length > 0 ? telling : words;
}

/** Word endings (accents removed) and what they turn into, from plural to singular and back. */
const ENDINGS: [from: string, to: string][] = [
  // Plural to singular
  ['s', ''], // ovos, eggs
  ['es', ''], // nozes, potatoes
  ['oes', 'ao'], // limões
  ['aes', 'ao'], // pães
  ['aos', 'ao'], // grãos
  ['ais', 'al'], // cereais
  ['eis', 'el'], // pastéis
  ['ois', 'ol'], // caracóis
  ['ns', 'm'], // atuns
  ['ies', 'y'], // blueberries
  // Singular to plural, where the plural isn't the singular with more letters
  ['ao', 'oes'],
  ['ao', 'aes'],
  ['al', 'ais'],
  ['el', 'eis'],
  ['ol', 'ois'],
  ['m', 'ns'],
  ['y', 'ies'],
];

/** The other number of a word: "ovos" gives "ovo", "limao" gives "limoes". Some results aren't real words. */
function otherNumber(word: string): string[] {
  if (word.length < 3) return [];
  return ENDINGS.filter(([from]) => word.endsWith(from)).map(([from, to]) => word.slice(0, -from.length) + to);
}

/** True when every query word is the start of some word in `key`, or the plural or singular of one. */
export function matchesKey(words: string[], key: string): boolean {
  if (words.length === 0) return false;
  const padded = ` ${key} `;
  return words.every((word) => padded.includes(` ${word}`) || otherNumber(word).some((other) => padded.includes(` ${other} `)));
}

/** True when every word of the query is the start of some word in the name, ignoring case and accents. */
export function matches(query: string, name: string): boolean {
  return matchesKey(queryWords(query), normalize(name));
}

/** Words of a food as it is, not a dish made with it: raw, cooked, natural, with its peel… */
const PLAIN_WORDS = new Set(
  (
    'cru crua crus cruas cozido cozida cozidos cozidas natural simples fresco fresca frescos frescas casca pele ' +
    'pasteurizado uht raw cooked boiled plain fresh'
  ).split(' '),
);

/** Group names some USDA foods start with; the food comes after them ("Nuts, almonds, raw"). */
const GROUP_WORDS = new Set('nuts seeds fish crustaceans mollusks spices beverages'.split(' '));

/**
 * How well a name that matches answers the search; lower comes first. The food itself ("Arroz
 * cozido" for "arroz"), then its other number ("Ovo" for "ovos"), then names that start with a
 * longer word, then foods that only contain it ("Bolo de arroz"). Within each, plain foods come
 * before dishes.
 */
export function searchRank(words: string[], key: string): number {
  const inKey = key.split(' ');
  const first = (GROUP_WORDS.has(inKey[0]!) && !words.includes(inKey[0]!) ? inKey[1] : inKey[0]) ?? '';
  const place = words.some((w) => first === w || (first.startsWith(w) && otherNumber(first).includes(w)))
    ? 0
    : words.some((w) => otherNumber(w).includes(first))
      ? 1
      : words.some((w) => first.startsWith(w))
        ? 2
        : 3;
  const plain = inKey.some((w) => PLAIN_WORDS.has(w)) || inKey.every((w) => words.includes(w));
  return place * 2 + (plain ? 0 : 1);
}
