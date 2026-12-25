// Framework-agnostic entry point for the snow engine.
//
//   import { attach } from './engine/index.js';
//   const stop = attach(document.querySelector('main'));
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

// Default look: light or dark, from the page background luminance.
export function autoTheme(doc) {
  const rgb = getComputedStyle(doc.body).backgroundColor.match(/\d+/g);
  return rgb && Number(rgb[0]) + Number(rgb[1]) + Number(rgb[2]) > 384
    ? 'light'
    : 'dark';
}

/**
 * Attach the snow engine to a container element.
 * @param {HTMLElement} container  Positioned ancestor of the greeting + box.
 * @param {() => string} [theme]   Returns the current look key each frame.
 * @returns {() => void}           Tear-down function.
 */
export function attach(container, theme) {
  const doc = container.ownerDocument;
  const look = theme ?? (() => autoTheme(doc));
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
  };
}
