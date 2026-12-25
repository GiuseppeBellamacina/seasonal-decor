# seasonal-decor

![Snowmen standing on the snow piled on top of a card](docs/preview.png)

Seasonal decorations for websites. For now, snow for the holidays: it falls over any element of a page, as a web component, a React component or a Svelte action, piles up on it, and visitors can play with it:

- Move the pointer through the snow to dig it; crumbs fly up.
- Fling the pointer through the air and the blizzard turns with it.
- Press on the snow to scoop a snowball, drag it along the snow to grow it, let go to throw it.
- Drop a ball gently onto a bigger one to stack it. A stack on a big enough base becomes a snowman with coal eyes that follow the pointer, a carrot nose and stick arms; three balls tall, it gets a scarf.
- Too tall, too top-heavy or too big, and it topples into a heap. Throw a ball too hard and it bursts.

## Use it

The snow falls over a wrapper element and piles on one element inside it (`box`), such as a card of your portfolio. Visitors can dig it, roll snowballs and stack snowmen. It follows the page's light or dark background, or takes `theme="light"` or `theme="dark"`. It needs no build step and has no dependencies.

**Any site, one script tag:**

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/GiuseppeBellamacina/seasonal-decor@main/web/element.js"></script>

<seasonal-snow box=".card">
  <article class="card">...</article>
</seasonal-snow>
```

**React / Next.js:** `npm i github:GiuseppeBellamacina/seasonal-decor`

```jsx
'use client' // Next.js app router
import { Snow } from 'seasonal-decor/react'

<Snow box=".card"><article className="card">...</article></Snow>
```

**Svelte / SvelteKit:** the same install

```svelte
<script>import { snow } from 'seasonal-decor/svelte'</script>
<section use:snow={{ box: '.card' }}><article class="card">...</article></section>
```

**Plain JavaScript:** `import { attach } from 'seasonal-decor'`, then `const stop = attach(wrapper, { box: '.card' })`; call `stop()` to remove it.

| Option | Default | What it does |
| --- | --- | --- |
| `box` | the element marked `data-snow-box`, else the wrapper's first child | A selector (or, in plain JavaScript, an element) inside the wrapper: the snow piles on it. |
| `theme` | follows the background | `light` or `dark`. |

Leave some room above the box for the snow to fall in, with padding on the wrapper. [`web/example.html`](web/example.html) shows a decorated card: serve the folder (for example `python -m http.server`) and open it.

To pin a version, put a tag or a commit in place of `main` in the script URL, or after a `#` in the npm install (`github:GiuseppeBellamacina/seasonal-decor#<commit>`).

## Develop

- `src/engine/` is a readable port of the snow engine of claude.ai; `web/` wraps it as a web component, a React component and a Svelte action.
- `node tests/*.cross.mjs` and `node tests/visual/compare.mjs` check the port against the original minified chunks. They need those chunks in a `neve/` folder, which is not in the repository; `compare.mjs` also needs `python -m http.server 8777` running.

## License

MIT
