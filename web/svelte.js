// use:snow: snow over an element, piling on one element inside it.
//
//   <script>import { snow } from 'cosmic-seasons/svelte'</script>
//   <section use:snow={{ box: '.card' }}><div class="card">...</div></section>
//
// Options: `box` (a selector inside, default [data-snow-box] or the first
// child), `theme` ('light' | 'dark', default follows the background).
import { attach } from '../src/engine/index.js';

export function snow(node, options = {}) {
  const start = ({ box, theme } = {}) =>
    attach(node, {
      box: node.querySelector(box ?? '[data-snow-box]') ?? node.firstElementChild,
      theme,
    });
  let stop = start(options);
  return {
    update(next) {
      stop();
      stop = start(next);
    },
    destroy() {
      stop();
    },
  };
}
