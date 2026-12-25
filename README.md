# cosmic-seasons

Seasonal scenes behind your Claude Code conversation in the Claude desktop app.

**Winter** — snow falls behind the conversation and piles up on the prompt box and along the bottom of the window.

- Move the pointer through the snow to dig it; crumbs fly up.
- Fling the pointer through the air and the blizzard turns with it.
- Press on the snow to scoop a snowball, drag it along the snow to grow it, let go to throw it.
- Drop a ball gently onto a bigger one to stack it: a stack on a big enough base becomes a snowman with
  coal eyes that follow the pointer, a carrot nose and stick arms; three tall, it gets a scarf.
- Too tall, too top-heavy or too big, and it topples into a heap. Throw a ball too hard and it bursts.

## Install

```
/plugin marketplace add GiuseppeBellamacina/cosmic-plugins
/plugin install cosmic-seasons@cosmic-plugins
```

The scene plays in the desktop app (the Code tab). On mobile, with Reduce Motion, or where the GPU
shader cannot play, a still snowy scene shows instead. The terminal and editors draw no backdrop.

## Develop

- `hooks/winter.ts` is the GPU shader; `hooks/register.tsx` sets the backdrop.
- `claude plugin validate .` checks the shader and prints its cost; `claude plugin test .` runs `tests/*.test.tsx`.
- `src/engine/` is the readable port of the claude.ai snow engine, the basis for the web library.
