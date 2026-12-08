<p align="center">
  <img src="static/logo.svg" width="140" alt="Cooklang Kitchen">
</p>

<p align="center">A lightweight, self-hosted browser for your <a href="https://cooklang.org/">Cooklang</a> recipes.</p>

Point it at a folder of `.cook` files and you get a searchable recipe library in your browser. It's read-only: you keep editing recipes however you like, and the app picks up changes as you save them.

![Recipe library](/screenshots/main-page.png)
![Recipe page](/screenshots/recipe-page.png)

## Features

- Search by recipe name or tag. Press `/` to jump to the search box.
- Recipe pages with highlighted ingredients, cookware, and timers, plus your notes and sections.
- Scale servings up or down, and the ingredient quantities follow.
- Recipe photos, with a tidy placeholder when there isn't one.
- Five color themes, or Auto to follow your system's light or dark mode.
- Sample recipes to explore until you add your own.

## Getting started

You'll need Docker.

1. Put your recipes in `./recipes`. Files ending in `.cook`, `.txt`, or `.cook.txt` work, and subfolders are fine.
2. Run `docker compose up -d --build`.
3. Open <http://127.0.0.1:8080>.

Until `./recipes` has a recipe, the app shows a few samples instead.

To use a different port or recipe folder, copy `compose.override.yaml.example` to `compose.override.yaml` and edit it. Compose picks it up automatically, and Git ignores it. Its port setting needs Docker Compose v2.24.4 or later.

After pulling a new version, run `docker compose up -d --build` again. A plain restart keeps running the old version.

## Writing recipes

Recipes are standard Cooklang. A few things the app does with them:

- **Photos:** put an image next to the recipe with the same name (`Pancakes.cook` and `Pancakes.jpg`), or set `image:` in the front matter to a path relative to the recipe. JPG, PNG, WebP, AVIF, and GIF all work.
- **Description and tags:** `description:` and `tags:` in the front matter appear under the title.
- **Servings:** `servings:` sets the starting point for scaling.
- **Everything else** in the front matter shows up in a details table, as you wrote it.

Recipe links drop the file extension, so `Pancakes.cook` lives at `/#/recipe/Pancakes`.

## Security

There's no login. Anyone who can reach the app can read every recipe in your recipe folder, along with its photo. By default it only listens on your own machine. If you expose it to a network, put it behind a reverse proxy that handles sign-in and HTTPS.

The recipe folder is mounted read-only, and the app runs as an unprivileged user.

## Development

The app is a small Node.js server (`server.mjs`) and a plain HTML, CSS, and JavaScript page (`static/`), with no build step. It needs Node.js 26.

```sh
npm install
npm test
RECIPES_DIR=recipes IMAGE_CACHE_DIR=image-cache RECIPE_CACHE_DIR=recipe-cache npm start
```

The server listens on port 8080, so stop the Docker container first.

All Cooklang parsing is done by the official [`@cooklang/cooklang`](https://www.npmjs.com/package/@cooklang/cooklang) parser, and the app shows what the parser returns. Please keep it that way: no custom parsing, and no extra handling for front-matter keys the parser doesn't recognize. The one exception is notes. The parser's main output doesn't tell notes apart from steps, so the server parses each recipe a second time with `parse_ast()` and uses that only to mark which paragraphs are notes.

## License

[MIT](LICENSE)
