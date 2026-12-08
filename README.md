<p align="center">
  <img src="static/logo.svg" width="140" alt="Cooklang Kitchen">
</p>

<p align="center">A lightweight, self-hosted browser for Cooklang recipes.</p>

## Features

- Browse and search a personal recipe collection, with optional recipe photos and tags.
- Read Cooklang instructions with linked ingredients, cookware, and timers.
- View official Cooklang notes, sections, and recipe front matter.
- Scale ingredient quantities with the serving controls, including instruction-step tags and section-grouped sidebar ingredients.
- Use clean, extensionless recipe URLs while keeping the original recipe filenames unchanged.
- Cache recipe data and optimized photos for faster browsing.
- Pick a color theme, or leave it on Auto to follow your system's light or dark mode. Your choice is remembered per browser.

## Parsing and rendering

Cooklang syntax is parsed by the official `@cooklang/cooklang` WASM bindings to `cooklang-rs`. The viewer uses the full parsed recipe returned by `Parser.parse()` for sections, components, quantities, metadata, and scaling. It also asks `Parser.parse_ast()` for the official source-structure AST because the full recipe model currently represents both plain text and note blocks as text content. The server uses the AST only to annotate the corresponding full-parse content items as `textBlock`, so the UI can consume one unified section/content structure. Cooklang syntax is never parsed by application-specific rules. The parser's inline-quantities extension is turned off, so amounts written in plain step text, such as oven temperatures, appear exactly as written.

Metadata is assembled once on the server from the parser's raw metadata map and interpreted standard fields. Arbitrary custom key/value pairs are supported; there is no frontend allowlist. The recipe `description` appears as an introductory paragraph under the title. The metadata table omits fields already represented elsewhere on the page (title, description, tags, and servings aliases), and hides photo-path metadata when a recipe photo is actually displayed. Time values stay in their source-readable form rather than being reinterpreted for display.

## Screenshots

![Recipe collection](/screenshots/main-page.png)
![Recipe detail](/screenshots/recipe-page.png)

## Run it

1. Put recipe files in `./recipes`. Files ending in `.cook`, `.txt`, and `.cook.txt` are supported. Until the folder has a recipe, the app shows a few bundled sample recipes from `./samples` so you can try it out; they step aside as soon as you add your own.
2. Start the app:

   ```sh
   docker compose up -d --build
   ```

3. Open <http://127.0.0.1:8080>.

The app uses Node.js's built-in HTTP server and listens on port `8080` inside the container. Compose publishes it on the host's loopback interface by default. Recipes are mounted read-only, and the app runs as the unprivileged Node user.

## Configure deployment

Keep machine-specific changes in `compose.override.yaml`; Docker Compose merges it automatically, and Git ignores it. Copy the example to get started:

```sh
cp compose.override.yaml.example compose.override.yaml
```

The example publishes on <http://127.0.0.1:3000>. You can also change the recipe mount, image-cache and recipe-cache mounts, or container user in the override. The `!override` port syntax requires Docker Compose v2.24.4 or later.

**Security note:** this application has no user authentication; anyone who can reach it can browse and download the configured recipe library and its photos. Keep the port bound to loopback unless network exposure is intentional. When exposing it through a reverse proxy or to a LAN/Internet, require authentication at that boundary and use TLS. Do not publish the container port directly to an untrusted network. The server only serves recipe and photo files from the configured recipe directory; keep that directory limited to content you intend to publish.

Useful commands:

```sh
docker compose logs -f
docker compose down
```

## Recipes and photos

The app supports Cooklang recipes with YAML front matter, sections, notes, ingredients, cookware, and timers. Photos are optional: put an image beside a recipe with the same base name, or set `photo:`, `image:`, `images:`, `picture:`, or `pictures:` to a relative path in front matter. JPG, PNG, WebP, AVIF, and GIF are supported. Recipe files are limited to 5 MiB and photo files to 25 MiB; image decoding is limited to 40 megapixels to reduce resource-exhaustion risk.

Recipe links omit the supported `.cook`, `.txt`, and `.cook.txt` filename suffixes. If two files map to the same extensionless URL, the first one in the sorted recipe inventory is shown.

On a recipe page, use the serving controls to scale ingredient quantities. Press `/` to focus search, or `Escape` to clear it.
