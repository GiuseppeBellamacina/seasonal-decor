# cosmic-seasons

Seasonal scenes behind your Claude Code conversation in the Claude desktop app.

**Winter** — snow falls behind the conversation and piles up on the prompt box and along the bottom of the window.

- Move the pointer through the snow to dig it; crumbs fly up.
- Fling the pointer through the air and the blizzard turns with it.
- Press on the snow to scoop a snowball, drag it along the snow to grow it, let go to throw it.
- Drop a ball gently onto a bigger one to stack it: a stack on a big enough base becomes a snowman with
  coal eyes that follow the pointer, a carrot nose and stick arms; three tall, it gets a scarf.
- Too tall, too top-heavy or too big, and it topples into a heap. Throw a ball too hard and it bursts.

**Summer** — a beach on the left slopes down to the sea on the right.

- Waves roll in from the right, rise near the shore, break in foam and spray and run up the sand;
  now and then a big one runs much further.
- Near the sand a beach spade follows the pointer: press to take a spadeful, let go over the beach to
  pour it. Pour it on bare sand and a castle starts; pour more on it and it grows a level, bigger
  each time: battlements and a flag, walls and side towers, a door and windows, cone roofs, outer
  towers, a keep, and at the ninth level shells pressed into the walls.
- A wave that reaches a castle slumps it into a heap of sand that sinks back into the beach, so
  build up the beach, away from the water. Press on the sea to splash it.

## Season

The `season` option picks the scene: `auto` (the default) shows summer from April to September and
winter otherwise; `winter` or `summer` keeps one. Set it in `/plugin` → cosmic-seasons → configure, or in
settings under `pluginConfigs`.

## Install

```
/plugin marketplace add GiuseppeBellamacina/cosmic-plugins
/plugin install cosmic-seasons@cosmic-plugins
```

The scene plays in the desktop app (the Code tab). On mobile, with Reduce Motion, or where the GPU
shader cannot play, a still snowy scene shows instead. The terminal and editors draw no backdrop.

## On a web page

Both seasons also decorate any element of a site. In winter, snow falls over a wrapper and piles on
the element you name (`box`); visitors dig it, roll snowballs and stack snowmen. In summer, a beach
and a sea fill the wrapper's foot; visitors build sandcastles with the spade (the cursor turns into
one near the sand) and the waves wash them away. `season` is `auto` (the default: summer April to
September, as in the mod), `winter` or `summer`. It follows the page's light or dark background, or
takes `theme="light"` / `theme="dark"`. Under Reduce Motion the sea holds still. Leave room at the
wrapper's foot for the beach (about a third of its height).

**Any site, one script tag** (no build step):

```html
<script type="module" src="https://cdn.jsdelivr.net/gh/GiuseppeBellamacina/cosmic-seasons@main/web/element.js"></script>

<cosmic-snow box=".card" season="summer">
  <article class="card">...</article>
</cosmic-snow>
```

**React / Next.js**: `npm i github:GiuseppeBellamacina/cosmic-seasons`

```jsx
'use client' // Next.js app router
import { Snow } from 'cosmic-seasons/react'

<Snow box=".card" season="summer"><article className="card">...</article></Snow>
```

**Svelte / SvelteKit**: same install

```svelte
<script>import { snow } from 'cosmic-seasons/svelte'</script>
<section use:snow={{ box: '.card', season: 'summer' }}><article class="card">...</article></section>
```

**Plain JavaScript**: `import { attach } from 'cosmic-seasons'`, then
`const stop = attach(wrapper, { box: '.card', season: 'auto' })`; call `stop()` to remove it.

Without `box`, the element marked `data-snow-box` is used, else the wrapper's first child.
`web/example.html` shows a winter card and a summer card.

## Develop

- `hooks/winter.ts` and `hooks/summer.ts` are the GPU shaders; `hooks/register.tsx` picks the season and sets the backdrop.
- `claude plugin validate .` checks the shader and prints its cost; `claude plugin test .` runs `tests/*.test.tsx`.
- `src/engine/` is the readable port of the claude.ai snow engine, `src/summer/` the summer scene on a 2D canvas, `src/index.js` the entry that picks the season; `web/` wraps it as a web component, a React component and a Svelte action.
- `node tests/visual/compare.mjs` (with `python -m http.server 8777` running and the original chunks in the git-ignored `neve/`) proves the port identical to the original.
