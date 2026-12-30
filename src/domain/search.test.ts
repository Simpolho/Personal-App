import { expect, test } from 'vitest';
import { matches, normalize, queryWords, searchRank } from './search';

test('normalize strips accents and punctuation', () => expect(normalize('Açúcar, Amarelo!')).toBe('acucar amarelo'));
test('matches word starts across accents', () => {
  expect(matches('acucar', 'Açúcar amarelo')).toBe(true);
  expect(matches('rice', 'Rice, white, cooked')).toBe(true);
  expect(matches('rice', 'Brown rice')).toBe(true);
  expect(matches('rice', 'Price list')).toBe(false);
  expect(matches('arroz coz', 'Arroz agulha, cozido')).toBe(true);
  expect(matches('', 'Arroz')).toBe(false);
});
test('small words like "de" are optional, unless there is nothing else', () => {
  expect(matches('peito de frango', 'Frango, peito sem pele, cru')).toBe(true);
  expect(matches('salmon with skin', 'Salmon, skin on')).toBe(true);
  expect(matches('de', 'Arroz de pato')).toBe(true);
  expect(matches('sem sal', 'Manteiga com sal')).toBe(false); // "sem" matters
});
test('plurals find the singular and the other way round, in both languages', () => {
  const pairs = [
    ['ovos', 'Ovo de galinha, cozido'], ['mirtilos', 'Mirtilo'], ['claras', 'Clara de ovo'], ['nozes', 'Noz, miolo'],
    ['limões', 'Limão'], ['limão', 'Limões'], ['pães', 'Pão de trigo'], ['grãos', 'Grão de bico'], ['cereais', 'Cereal, trigo'],
    ['pastel', 'Pastéis de nata'], ['atuns', 'Atum fresco cru'],
    ['eggs', 'Egg, whole, raw'], ['blueberry', 'Blueberries, raw'], ['blueberries', 'Blueberry pie'], ['potatoes', 'Potato, baked'],
  ];
  expect(pairs.filter(([query, name]) => !matches(query!, name!))).toEqual([]);
});
test('a plural only finds the whole singular word', () => {
  expect(matches('ovos', 'Ovomaltine')).toBe(false);
  expect(matches('pass', 'Pato')).toBe(false);
});
test('searchRank: the food itself, plain before dishes, then foods that only contain it', () => {
  const order = (query: string, names: string[]) =>
    [...names].sort((a, b) => searchRank(queryWords(query), normalize(a)) - searchRank(queryWords(query), normalize(b)));
  expect(order('arroz', ['Bolo de arroz', 'Arroz doce', 'Arroz cozido simples'])).toEqual(['Arroz cozido simples', 'Arroz doce', 'Bolo de arroz']);
  expect(order('ovos', ['Massa com ovo cozida', 'Ovo de galinha, cozido'])).toEqual(['Ovo de galinha, cozido', 'Massa com ovo cozida']);
  expect(order('mel', ['Melancia', 'Bolo de mel', 'Mel'])).toEqual(['Mel', 'Melancia', 'Bolo de mel']);
  expect(order('banana', ['Pepper, banana, raw', 'Banana'])).toEqual(['Banana', 'Pepper, banana, raw']);
  expect(order('maçã', ['Maçã assada com açúcar', 'Maçã com casca'])).toEqual(['Maçã com casca', 'Maçã assada com açúcar']);
  // The word as typed before its other number, looking past USDA's group names ("Nuts, almonds").
  expect(order('oats', ['Oat bran, raw', 'Oats, rolled'])).toEqual(['Oats, rolled', 'Oat bran, raw']);
  expect(order('almonds', ['Almond milk, plain', 'Nuts, almonds, raw'])).toEqual(['Nuts, almonds, raw', 'Almond milk, plain']);
});
