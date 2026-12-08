import test from 'node:test';
import assert from 'node:assert/strict';
import { Parser } from '@cooklang/cooklang';
import { createRecipeParser } from '../recipe-parser.mjs';

const SOURCE = 'Heat the #oven{} to 500–550°F (260–290°C). Simmer @flour{2-3%cups} in a 12-inch #pan{} for ~{10%minutes}.';

function stepItems(parser) {
  const parsed = parser.parse(SOURCE, 1);
  return { parsed, items: parsed.recipe.sections[0].content[0].value.items };
}

const textOf = items => items.map(item => item.type === 'text' ? item.value : `[${item.type}]`).join('');

test('keeps amounts in plain step text exactly as written', () => {
  const { parsed, items } = stepItems(createRecipeParser());
  assert.equal(items.filter(item => item.type === 'inlineQuantity').length, 0);
  assert.equal(parsed.recipe.inline_quantities.length, 0);
  assert.equal(textOf(items), 'Heat the [cookware] to 500–550°F (260–290°C). Simmer [ingredient] in a 12-inch [cookware] for [timer].');
});

test('still parses ingredients, ranges, cookware, and timers', () => {
  const { parsed } = stepItems(createRecipeParser());
  const { recipe } = parsed;
  assert.deepEqual(recipe.ingredients.map(ingredient => ingredient.name), ['flour']);
  assert.equal(recipe.ingredients[0].quantity.value.type, 'range');
  assert.deepEqual(recipe.cookware.map(cookware => cookware.name), ['oven', 'pan']);
  assert.equal(recipe.timers.length, 1);
});

test('only the inline-quantities extension is turned off', () => {
  // If a parser update renumbers extension bits, this catches the mask
  // switching off something else.
  const official = new Parser();
  const ours = createRecipeParser();
  assert.equal(official.extensions & ~ours.extensions, 1 << 7);
  // And the default parser still extracts inline quantities with that bit on,
  // so the bit really is inline quantities.
  assert.ok(stepItems(official).items.some(item => item.type === 'inlineQuantity'));
});
