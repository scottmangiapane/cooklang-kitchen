import { Parser } from '@cooklang/cooklang';

// The inline-quantities extension rewrites amounts written in plain step text
// (e.g. "500–550°F (260–290°C)") and drops parts of the surrounding text.
// Those amounts don't scale, so keep the text exactly as written. The JS
// bindings don't name extension bits; test/recipe-parser.test.mjs checks that
// this bit still means inline quantities.
export const INLINE_QUANTITIES_EXTENSION = 1 << 7;

/** Create the official Cooklang parser with the extensions this app uses. */
export function createRecipeParser() {
  const parser = new Parser();
  parser.extensions &= ~INLINE_QUANTITIES_EXTENSION;
  return parser;
}
