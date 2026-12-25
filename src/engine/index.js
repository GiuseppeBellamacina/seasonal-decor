// Framework-agnostic entry point for the snow engine.
//
//   import { attach } from './engine/index.js';
//   const stop = attach(document.querySelector('main'));            // claude.ai's page
//   const stop = attach(section, { box: section.querySelector('.card') }); // any page
//   // ...later: stop();
//
// `attach` is the clean equivalent of neve/main.js's mount step: it creates the
// two decoration canvases, wires them to the engine, and returns a stop
// function that tears everything down. (The app-specific polling that finds the
// new-chat page and avoids double-mounting lives in the host, not here.)

import { mountSnow } from './snow.js';

export { mountSnow };

function makeCanvas(doc, css) {
  const canvas = doc.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.efDecoration = '';
  canvas.dataset.neve = '';
  canvas.style.cssText = 'position:absolute;left:0;top:0;' + css;
  return canvas;
}

// Default look: light or dark, from the first opaque background at or above `el`.
export function autoTheme(el) {
  for (let node = el; node; node = node.parentElement) {
    const [r, g, b, a = 1] = (getComputedStyle(node).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    if (a > 0.5) return r + g + b > 384 ? 'light' : 'dark';
  }
  return 'light'; // no background anywhere: the browser's white
}

const BOX = 'cdsPart'; // data-cds-part="composer-card": where the snow piles
const GREETING = 'newPageGreetingText'; // data-new-page-greeting-text: the ridge's top

const pick = (container, target) =>
  typeof target === 'string' ? container.querySelector(target) : target ?? null;

/**
 * Attach the snow engine to a container element.
 *
 * On claude.ai's page the engine finds the prompt box and the greeting itself.
 * Anywhere else, name the element the snow piles on: `box` (an element or a
 * selector inside the container), and optionally `greeting`, the element above
 * it that bounds the ridge (the box itself when left out).
 *
 * @param {HTMLElement} container  Positioned ancestor; the snow falls across it.
 * @param {object} [options]
 * @param {Element|string} [options.box]       Where the snow piles.
 * @param {Element|string} [options.greeting]  What bounds the ridge above it.
 * @param {'light'|'dark'|(() => string)} [options.theme]  Look; follows the page by default.
 * @returns {() => void} Tear-down function.
 */
export function attach(container, { box, greeting, theme } = {}) {
  const doc = container.ownerDocument;
  const look =
    typeof theme === 'function' ? theme : theme ? () => theme : () => autoTheme(container);

  // mark the chosen elements the way the claude.ai page marks its own
  const marked = [];
  const mark = (el, key, value) => {
    if (!el || el.dataset[key] !== undefined) return;
    el.dataset[key] = value;
    marked.push([el, key]);
  };
  const boxEl = pick(container, box);
  mark(boxEl, BOX, 'composer-card');
  mark(pick(container, greeting) ?? boxEl, GREETING, '');

  const prevPosition = container.style.position;
  const prevIsolation = container.style.isolation;
  container.style.position = 'relative';
  container.style.isolation = 'isolate';

  const back = makeCanvas(
    doc,
    'width:100%;height:100%;z-index:-1;pointer-events:none;cursor:grab',
  );
  const front = makeCanvas(doc, 'z-index:10;pointer-events:none');
  front.hidden = true;
  container.append(back, front);

  const stop = mountSnow(back, front, container, look);

  return () => {
    stop?.();
    back.remove();
    front.remove();
    container.style.position = prevPosition;
    container.style.isolation = prevIsolation;
    for (const [el, key] of marked) delete el.dataset[key];
  };
}
