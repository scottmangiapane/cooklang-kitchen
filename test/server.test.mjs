import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The server reads its configuration from the environment when imported, so
// point it at an empty temporary library before importing it.
const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cooklang-server-')));
const library = path.join(sandbox, 'recipes');
fs.mkdirSync(library);
process.env.RECIPES_DIR = library;
process.env.IMAGE_CACHE_DIR = path.join(sandbox, 'image-cache');

const samples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
const { createKitchenServer } = await import('../server.mjs');
const server = createKitchenServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

test.after(() => {
  server.close();
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const get = urlPath => fetch(base + urlPath);
const getJson = async urlPath => (await get(urlPath)).json();
const listRecipes = () => getJson('/api/recipes');
const recipe = name => getJson(`/api/recipes/${encodeURIComponent(name)}`);
const write = (name, source) => fs.writeFileSync(path.join(library, name), source);

function stepTypes(data) {
  return data.recipe.sections.map(section => section.content.map(content => content.type));
}

test('serves the bundled samples while the library is empty', async () => {
  const list = await listRecipes();
  assert.equal(list.samples, true);
  assert.equal(list.directory_ok, true);
  assert.deepEqual(list.recipes.map(item => item.title).sort(), [
    'Butternut Squash Soup', 'Chocolate Chip Cookies', 'Greek Salad',
    'Margherita Pizza', 'Miso Salmon Rice Bowl', 'Shakshuka',
  ]);
  assert.ok(list.recipes.every(item => item.photo_available && !item.parser_error));

  const pizza = await recipe('Margherita Pizza');
  assert.equal(pizza.display_metadata.title, 'Margherita Pizza');
  const photo = await get('/api/photos/Shakshuka?size=card');
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get('content-type'), 'image/webp');
});

test('shows only the user library once it has a recipe', async () => {
  write('Toast.cook', '---\ntitle: Toast\n---\nToast @bread{2%slices}.\n');
  const list = await listRecipes();
  assert.equal(list.samples, false);
  assert.deepEqual(list.recipes.map(item => item.title), ['Toast']);
  assert.equal((await get('/api/recipes/Shakshuka')).status, 404);
});

test('opens a recipe added after the library was listed', async () => {
  write('Tea.cook', '---\ntitle: Tea\n---\nSteep @tea{1%bag}.\n');
  const tea = await recipe('Tea');
  assert.equal(tea.display_metadata.title, 'Tea');
});

test('treats only keys the parser interprets as standard metadata', async () => {
  write('Keys.cook', [
    '---',
    'title: Keys',
    'description: A short intro.',
    'servings: 4',
    'serves: 6',
    'yield: 500%ml',
    'category: dinner',
    'tag: quick',
    'introduction: Not a description.',
    'prep time: 10 minutes',
    '---',
    'Boil @water{1%l}.',
  ].join('\n'));
  await listRecipes();
  const meta = (await recipe('Keys')).display_metadata;
  assert.equal(meta.description, 'A short intro.');
  assert.equal(meta.servings, 4);
  // Not interpreted by the parser: kept exactly as written.
  assert.equal(meta.serves, 6);
  assert.equal(meta.yield, '500%ml');
  assert.equal(meta.category, 'dinner');
  assert.equal(meta.tag, 'quick');
  assert.equal(meta.introduction, 'Not a description.');
  assert.equal(meta['prep time'], '10 minutes');
});

test('sends the same title and tags to the library and recipe pages', async () => {
  write('one_pot-stew.cook', '---\ntags: 5\n---\nBoil @water{1%l}.\n');
  const listed = (await listRecipes()).recipes.find(item => item.id === 'one_pot-stew.cook');
  const opened = await recipe('one_pot-stew');
  for (const item of [listed, opened]) {
    assert.equal(item.title, 'one pot stew');
    assert.deepEqual(item.tags, ['5']);
  }
});

test('finds photos only from image: or a file with the same name', async () => {
  fs.copyFileSync(path.join(samples, 'Shakshuka.jpg'), path.join(library, 'cover.jpg'));
  fs.copyFileSync(path.join(samples, 'Shakshuka.jpg'), path.join(library, 'Same Name.jpg'));
  write('Image Key.cook', '---\nimage: cover.jpg\n---\nBoil @water{1%l}.\n');
  write('Photo Key.cook', '---\nphoto: cover.jpg\n---\nBoil @water{1%l}.\n');
  write('Same Name.cook', 'Boil @water{1%l}.\n');
  write('Escape.cook', '---\nimage: ../outside.jpg\n---\nBoil @water{1%l}.\n');
  fs.copyFileSync(path.join(samples, 'Shakshuka.jpg'), path.join(sandbox, 'outside.jpg'));

  const photos = Object.fromEntries((await listRecipes()).recipes.map(item => [item.id, item.photo_available]));
  assert.equal(photos['Image Key.cook'], true);
  assert.equal(photos['Photo Key.cook'], false);
  assert.equal(photos['Same Name.cook'], true);
  assert.equal(photos['Escape.cook'], false);
});

test('marks notes separately from steps', async () => {
  write('Notes.cook', '> Read this first.\n\nSalt @water{1%l}.\n\n> About that step.\n\n== Finish ==\n\nServe.\n');
  await listRecipes();
  assert.deepEqual(stepTypes(await recipe('Notes')), [['textBlock', 'step', 'textBlock'], ['step']]);
});

test('displays inline quantities from step text', async () => {
  write('Oven.cook', 'Heat the #oven{} to 425°F and add @salt{1%tsp}.\n');
  await listRecipes();
  const oven = await recipe('Oven');
  assert.deepEqual(oven.display.inlineQuantities, ['425 °F']);
  const items = oven.recipe.sections[0].content[0].value.items;
  assert.ok(items.some(item => item.type === 'inlineQuantity'));
});

test('scales ingredient quantities and rejects invalid scales', async () => {
  write('Rice.cook', '---\nservings: 2\n---\nCook @rice{1%cup} in @water{2%cups}.\n');
  await listRecipes();
  const doubled = await getJson('/api/recipes/Rice?scale=2');
  // The parser abbreviates cups as "c".
  assert.deepEqual(doubled.display.ingredientQuantities, ['2 c', '4 c']);
  for (const scale of ['0', '-1', '101', 'abc']) {
    assert.equal((await get(`/api/recipes/Rice?scale=${scale}`)).status, 400, `scale ${scale}`);
  }
});

test('refuses paths outside the recipe and static folders', async () => {
  for (const urlPath of [
    '/api/recipes/..%2F..%2Fetc%2Fpasswd',
    '/api/recipes/%2Fetc%2Fpasswd',
    '/api/photos/..%2Foutside.jpg',
    '/api/photos/Toast.cook%2F..%2F..%2Foutside.jpg',
    '/static/..%2Fserver.mjs',
    '/static/..%2F..%2Fpackage.json',
  ]) {
    assert.equal((await get(urlPath)).status, 404, urlPath);
  }
  assert.equal((await fetch(base + '/api/recipes', { method: 'POST' })).status, 405);
});

test('ignores oversized recipes and links that leave the recipe folder', async () => {
  fs.writeFileSync(path.join(sandbox, 'secret.cook'), 'DO NOT SERVE');
  fs.symlinkSync(path.join(sandbox, 'secret.cook'), path.join(library, 'Linked.cook'));
  fs.symlinkSync(path.join(sandbox, 'outside.jpg'), path.join(library, 'Toast.jpg'));
  write('Huge.cook', 'a'.repeat(5 * 1024 * 1024 + 1));
  for (const urlPath of ['/api/recipes/Linked', '/api/recipes/Huge', '/api/photos/Toast']) {
    assert.equal((await get(urlPath)).status, 404, urlPath);
  }

  // A recipe swapped for a link after it was listed is refused too.
  write('Swapped.cook', 'Boil @water{1%l}.');
  assert.equal((await get('/api/recipes/Swapped')).status, 200);
  fs.rmSync(path.join(library, 'Swapped.cook'));
  fs.symlinkSync(path.join(sandbox, 'secret.cook'), path.join(library, 'Swapped.cook'));
  assert.equal((await get('/api/recipes/Swapped')).status, 404);
});

test('serves the page and its static assets', async () => {
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.equal((await get('/static/app.js')).status, 200);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
});
