#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { resolveExistingWithin } from './path-security.mjs';
import { RECIPE_SUFFIXES, firstRecipeByUrlId, recipeUrlId } from './recipe-urls.mjs';
import {
  Parser,
  ingredient_display_name,
  ingredient_should_be_listed,
  ingredient_is_optional,
  cookware_display_name,
  cookware_should_be_listed,
  cookware_is_optional,
  quantity_display,
  grouped_quantity_display,
} from '@cooklang/cooklang';

const parser = new Parser();

const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const resolveRoot = value => {
  try { return fs.realpathSync(value); }
  catch { return path.resolve(value); }
};
const LIBRARY_ROOT = resolveRoot(process.env.RECIPES_DIR || '/recipes');
// Bundled sample recipes stand in for an empty library so new users have something to explore.
const SAMPLES_ROOT = resolveRoot(path.join(APP_DIR, 'samples'));
let ROOT = LIBRARY_ROOT;
const WEB_ROOT = resolveRoot(path.join(APP_DIR, 'static'));
const IMAGE_CACHE_DIR = path.resolve(process.env.IMAGE_CACHE_DIR || '/image-cache');
const PORT = 8080;
// Bound parsing and image work to files of a reasonable size. Override only for a trusted library.
const MAX_RECIPE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const IMAGE_SIZES = {
  card: { width: 800, height: 560, quality: 86 },
  detail: { width: 1440, height: 1200, quality: 84 },
};
const IMAGE_MIMES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif',
};
const STATIC_MIMES = {
  '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};
const parsedRecipes = new Map();
const imageJobs = new Map();
let recipeUrlLookup = null;
const normal = value => String(value ?? '').replace(/\s+/g, ' ').trim();

function hash(value, length = 32) {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, length);
}

const relativeId = file => path.relative(ROOT, file).split(path.sep).join('/');

// Front-matter keys the parser interprets. Only these spellings are standard:
// the parser decides, so other spellings from the Cooklang conventions
// (serves, category, ...) stay custom.
const STANDARD_METADATA_KEYS = [
  'title', 'description', 'tags', 'author', 'source', 'course',
  'servings', 'difficulty', 'cuisine', 'diet', 'image', 'locale',
];

// Everything in the front matter as written (so times stay "20 minutes"),
// with the parser's interpreted values for the standard keys.
function recipeMetadata(parsed) {
  const metadata = { ...parsed.recipe.raw_metadata.map, ...parsed.metadata.custom };
  for (const key of STANDARD_METADATA_KEYS) {
    const value = parsed.metadata[key === 'image' ? 'images' : key];
    if (value != null) metadata[key] = value;
  }
  return metadata;
}

function parseOfficialAst(source) {
  // `parse_ast` is the official structure-preserving parse. The full Recipe
  // model below remains the source of scaled quantities and component indexes.
  const result = parser.parse_ast(source, true);
  if (!result?.value || result.value === '<no output>') {
    throw new Error('The official Cooklang parser did not return an AST.');
  }
  return JSON.parse(result.value);
}

function annotateTextBlocksFromAst(ast, recipe) {
  // The full parse has the analyzed quantities/components the UI needs, but
  // currently flattens TextBlock content into ordinary text. Copy only that
  // missing structural distinction from the official AST onto the matching
  // full-parse content item, leaving the rest of the parsed recipe untouched.
  const sections = recipe?.sections || [];
  let sectionIndex = 0;
  let contentIndex = 0;
  let hasSection = false;
  let hasContentInCurrentSection = false;

  for (const block of ast?.blocks || []) {
    if (!block || typeof block !== 'object') continue;
    const type = Object.keys(block)[0];
    if (type === 'Section') {
      // The full parse omits an empty, unnamed default section. If source
      // content preceded the first header, however, that section is retained.
      if (hasSection || hasContentInCurrentSection) sectionIndex += 1;
      hasSection = true;
      contentIndex = 0;
      hasContentInCurrentSection = false;
      continue;
    }

    if (type !== 'Step' && type !== 'TextBlock') continue;
    const content = sections[sectionIndex]?.content?.[contentIndex];
    if (type === 'TextBlock' && content) content.type = 'textBlock';
    contentIndex += 1;
    hasContentInCurrentSection = true;
  }
}

function recipeDisplayHelpers(parsed) {
  const ast = parsed.recipe;
  return {
    ingredientNames: ast.ingredients.map(ingredient_display_name),
    ingredientListed: ast.ingredients.map(ingredient_should_be_listed),
    ingredientOptional: ast.ingredients.map(ingredient_is_optional),
    ingredientQuantities: ast.ingredients.map(ingredient => ingredient.quantity ? quantity_display(ingredient.quantity) : ''),
    cookwareNames: ast.cookware.map(cookware_display_name),
    cookwareOptional: ast.cookware.map(cookware_is_optional),
    timerQuantities: ast.timers.map(timer => timer.quantity ? quantity_display(timer.quantity) : ''),
    inlineQuantities: ast.inline_quantities.map(quantity_display),
    groupedIngredients: parser.group_ingredients(parsed)
      .filter(({ index }) => ingredient_should_be_listed(ast.ingredients[index]))
      .map(({ index, quantity }) => ({ index, quantity: grouped_quantity_display(quantity) })),
    groupedCookware: parser.group_cookware(parsed)
      .filter(({ index }) => cookware_should_be_listed(ast.cookware[index]))
      .map(({ index, quantity }) => ({ index, quantity: grouped_quantity_display(quantity) })),
  };
}

const recipeBaseName = recipePath => recipeUrlId(path.basename(recipePath));

function safeExistingPath(candidate) {
  return resolveExistingWithin(ROOT, candidate);
}

function isFileWithin(file, maxBytes) {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() && stat.size <= maxBytes;
  } catch {
    return false;
  }
}

const hasRecipeSuffix = file => RECIPE_SUFFIXES.some(suffix => file.toLowerCase().endsWith(suffix));
const recipeTitle = (recipePath, metadata = {}) =>
  normal(metadata.title || recipeBaseName(recipePath).replace(/[_-]/g, ' ')) || 'Untitled recipe';
const recipeTags = metadata => [metadata.tags ?? []].flat().map(normal).filter(Boolean);
const isRecipeFile = file => hasRecipeSuffix(file) && isFileWithin(file, MAX_RECIPE_BYTES);

function recipePhotoPath(recipePath, metadata = {}) {
  const named = [metadata.image].flat()
    .filter(value => typeof value === 'string' && value.trim() && !path.isAbsolute(value.trim()))
    .map(value => value.trim());
  const sameName = Object.keys(IMAGE_MIMES).map(suffix => recipeBaseName(recipePath) + suffix);
  for (const name of [...named, ...sameName]) {
    const found = safeExistingPath(path.resolve(path.dirname(recipePath), name));
    if (found && IMAGE_MIMES[path.extname(found).toLowerCase()] && isFileWithin(found, MAX_IMAGE_BYTES)) return found;
  }
  return null;
}

function photoVersion(photoPath) {
  if (!photoPath) return '';
  try {
    const stat = fs.statSync(photoPath, { bigint: true });
    return `${hash(relativeId(photoPath), 8)}-${stat.mtimeNs.toString(16)}-${stat.size.toString(16)}`;
  } catch {
    return '';
  }
}

async function optimizedPhoto(photoPath, requestedVariant) {
  const variant = Object.hasOwn(IMAGE_SIZES, requestedVariant) ? requestedVariant : 'detail';
  // The version is part of the name, so an edited photo gets a new cache file.
  const output = path.join(IMAGE_CACHE_DIR, `${hash(`${relativeId(photoPath)}::${photoVersion(photoPath)}::${variant}`)}.webp`);
  try { return { data: fs.readFileSync(output), contentType: 'image/webp' }; }
  catch { /* Not cached yet. */ }

  if (!imageJobs.has(output)) {
    imageJobs.set(output, resizePhoto(photoPath, variant, output).finally(() => imageJobs.delete(output)));
  }
  return imageJobs.get(output);
}

async function resizePhoto(photoPath, variant, output) {
  try {
    const { width, height, quality } = IMAGE_SIZES[variant];
    const data = await sharp(photoPath, { animated: false, limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate()
      .resize({ width, height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality, effort: 5 })
      .toBuffer();
    const temporary = `${output}.${process.pid}.tmp`;
    fs.mkdirSync(IMAGE_CACHE_DIR, { recursive: true });
    fs.writeFileSync(temporary, data);
    fs.renameSync(temporary, output);
    return { data, contentType: 'image/webp' };
  } catch {
    return { data: fs.readFileSync(photoPath), contentType: IMAGE_MIMES[path.extname(photoPath).toLowerCase()] };
  }
}

function fileSignature(recipePath) {
  const stat = fs.statSync(recipePath, { bigint: true });
  return `${stat.mtimeNs}-${stat.size}-${stat.ino}`;
}

function parseRecipeSource(source, scale) {
  const parsed = parser.parse(source, scale);
  if (!Array.isArray(parsed?.recipe?.sections)) {
    throw new Error('The official Cooklang parser returned an unexpected recipe structure.');
  }
  const display = recipeDisplayHelpers(parsed);
  annotateTextBlocksFromAst(parseOfficialAst(source), parsed.recipe);
  return { ...parsed, display, display_metadata: recipeMetadata(parsed) };
}

// Always returns a recipe; one that can't be read or parsed carries parser_error.
function loadRecipe(recipePath, scale = 1) {
  const id = relativeId(recipePath);
  const file = {
    id,
    url_id: recipeUrlId(id),
    title: recipeTitle(recipePath),
    tags: [],
    source: '',
    source_name: path.basename(recipePath),
  };
  try {
    const signature = fileSignature(recipePath);
    const cached = parsedRecipes.get(recipePath);
    let recipe = scale === 1 && cached?.signature === signature ? cached.recipe : null;
    if (!recipe) {
      file.source = fs.readFileSync(recipePath, 'utf8');
      const parsed = parseRecipeSource(file.source, scale);
      recipe = {
        ...file,
        ...parsed,
        title: recipeTitle(recipePath, parsed.display_metadata),
        tags: recipeTags(parsed.display_metadata),
      };
      if (scale === 1) parsedRecipes.set(recipePath, { signature, recipe });
    }
    // Photos can change without the recipe changing, so they are never cached.
    const photo = recipePhotoPath(recipePath, recipe.display_metadata);
    return { ...recipe, photo_available: Boolean(photo), photo_version: photoVersion(photo) };
  } catch (error) {
    return { ...file, parser_error: String(error?.message || error), photo_available: false, photo_version: '' };
  }
}

function isDirectory(directory) {
  try { return fs.statSync(directory).isDirectory(); }
  catch { return false; }
}

function* recipeFiles(directory) {
  let entries;
  try { entries = fs.readdirSync(directory, { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* recipeFiles(file);
    else if (entry.isFile() && isRecipeFile(file)) yield file;
  }
}

// Serve the user's library, or the bundled samples while it has no recipes.
function selectRoot() {
  const libraryIsEmpty = recipeFiles(LIBRARY_ROOT).next().done;
  const next = libraryIsEmpty && isDirectory(SAMPLES_ROOT) ? SAMPLES_ROOT : LIBRARY_ROOT;
  if (next === ROOT) return;
  ROOT = next;
  recipeUrlLookup = null;
  parsedRecipes.clear();
}

// Rescans the library and returns the recipe paths by URL ID.
function refreshRecipeUrls() {
  const ids = [...recipeFiles(ROOT)].map(relativeId)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  recipeUrlLookup = firstRecipeByUrlId(ids);
  return [...recipeUrlLookup.values()].map(id => path.join(ROOT, id));
}

function listRecipes() {
  const recipePaths = refreshRecipeUrls();
  const active = new Set(recipePaths);
  for (const recipePath of parsedRecipes.keys()) {
    if (!active.has(recipePath)) parsedRecipes.delete(recipePath);
  }

  return recipePaths.map(recipePath => {
    const recipe = loadRecipe(recipePath);
    const steps = (recipe.recipe?.sections ?? []).flatMap(section => section.content)
      .filter(content => content.type === 'step' || content.type === 'text' && content.value.trim());
    return {
      id: recipe.id,
      url_id: recipe.url_id,
      title: recipe.title,
      tags: recipe.tags,
      ingredient_count: recipe.display?.groupedIngredients.length ?? 0,
      step_count: steps.length,
      photo_available: recipe.photo_available,
      photo_version: recipe.photo_version,
      parser_error: recipe.parser_error,
    };
  });
}

function recipePathFromUrlId(id) {
  // Only recipes found by scanning the library can be opened. The lookup is
  // rebuilt on a miss so recipes added since the last listing still open, and
  // the file is rechecked in case it changed since the scan.
  if (!recipeUrlLookup?.has(id)) refreshRecipeUrls();
  const fileId = recipeUrlLookup.get(id);
  const recipePath = fileId && safeExistingPath(path.join(ROOT, fileId));
  return recipePath && isRecipeFile(recipePath) ? recipePath : null;
}

function send(res, data, contentType, status = 200, cacheControl = 'no-store') {
  if (res.destroyed) return;
  const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
  });
  res.end(body);
}

function sendJson(res, value, status = 200) {
  send(res, JSON.stringify(value), 'application/json; charset=utf-8', status);
}

function sendText(res, text, status) {
  send(res, text, 'text/plain; charset=utf-8', status);
}

async function handleRequest(req, res) {
  let url;
  let pathname;
  try {
    url = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    sendText(res, 'Bad request', 400);
    return;
  }

  if (req.method !== 'GET') {
    sendText(res, 'Method not allowed', 405);
    return;
  }

  if (pathname.startsWith('/api/')) selectRoot();

  if (pathname === '/api/recipes') {
    sendJson(res, { recipes: listRecipes(), directory_ok: isDirectory(LIBRARY_ROOT), samples: ROOT === SAMPLES_ROOT });
    return;
  }

  if (pathname.startsWith('/api/photos/')) {
    const recipePath = recipePathFromUrlId(pathname.slice('/api/photos/'.length));
    const photo = recipePath && recipePhotoPath(recipePath, loadRecipe(recipePath).display_metadata);
    if (!photo) { sendText(res, 'Photo not found', 404); return; }
    try {
      const { data, contentType } = await optimizedPhoto(photo, url.searchParams.get('size'));
      send(res, data, contentType, 200, 'public, max-age=31536000, immutable');
    } catch {
      sendText(res, 'Photo not found', 404);
    }
    return;
  }

  if (pathname.startsWith('/api/recipes/')) {
    const id = pathname.slice('/api/recipes/'.length);
    const scale = Number(url.searchParams.get('scale') ?? 1);
    if (!Number.isFinite(scale) || scale <= 0 || scale > 100) {
      sendJson(res, { error: 'Scale must be a number greater than 0 and at most 100.' }, 400);
      return;
    }
    const recipePath = recipePathFromUrlId(id);
    if (!recipePath) { sendJson(res, { error: 'Recipe not found.' }, 404); return; }
    sendJson(res, loadRecipe(recipePath, scale));
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    try { send(res, fs.readFileSync(path.join(WEB_ROOT, 'index.html')), 'text/html; charset=utf-8'); }
    catch { sendText(res, 'Frontend file missing.', 500); }
    return;
  }

  if (pathname.startsWith('/static/')) {
    const candidate = resolveExistingWithin(WEB_ROOT, path.resolve(WEB_ROOT, pathname.slice('/static/'.length)));
    if (!candidate || !isFileWithin(candidate, Infinity)) { sendText(res, 'Not found', 404); return; }
    const contentType = STATIC_MIMES[path.extname(candidate).toLowerCase()] || 'application/octet-stream';
    const cache = ['app.js', 'style.css', 'icons.js', 'theme.js'].includes(path.basename(candidate)) ? 'no-cache' : 'public, max-age=3600';
    send(res, fs.readFileSync(candidate), contentType, 200, cache);
    return;
  }

  if (pathname.startsWith('/api/')) {
    sendJson(res, { error: 'Not found.' }, 404);
    return;
  }
  sendText(res, 'Not found', 404);
}

/** Create the HTTP server. Configuration comes from the environment at import time. */
export function createKitchenServer() {
  return createServer((req, res) => {
    handleRequest(req, res).catch(error => {
      // Keep stack traces in the container logs; don't reflect internal details to clients.
      console.error(`Request failed: ${error?.stack || error}`);
      if (!res.headersSent) sendText(res, 'Internal server error', 500);
      else res.destroy();
    });
  });
}

// Listen only when run directly, so tests can import the server.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createKitchenServer().listen(PORT, '0.0.0.0', () => {
    console.log(`Cooklang Kitchen serving ${LIBRARY_ROOT} on :${PORT}; image cache ${IMAGE_CACHE_DIR}`);
  });
}
