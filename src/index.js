// cosmic-seasons for web pages: one entry point for every season.
//
//   import { attach } from 'cosmic-seasons'
//   const stop = attach(section, { box: '.card' })                    // the season of the date
//   const stop = attach(section, { box: '.card', season: 'summer' })  // or a chosen one
//   stop()
import { attach as attachWinter, autoTheme } from './engine/index.js';
import { mountSummer } from './summer/index.js';

export { autoTheme };

/** April to September is summer, the rest winter (northern hemisphere), as in the mod. */
export const seasonOf = (date = new Date()) => {
  const month = date.getMonth();
  return month >= 3 && month <= 8 ? 'summer' : 'winter';
};

/**
 * Decorate a container with a season.
 * @param {HTMLElement} container  The scene fills it.
 * @param {object} [options]
 * @param {'auto'|'winter'|'summer'} [options.season]  Default 'auto': by the date.
 * @param {Element|string} [options.box]  The element the snow or sand piles on (an element or a selector inside).
 * @param {Element|string} [options.greeting]  Winter only: what bounds the snow ridge above the box.
 * @param {'light'|'dark'|(() => string)} [options.theme]  Default: follows the background.
 * @returns {() => void} Tear-down function.
 */
export function attach(container, { season = 'auto', ...options } = {}) {
  const chosen = season === 'winter' || season === 'summer' ? season : seasonOf();
  if (chosen === 'winter') return attachWinter(container, options);

  const { box, theme } = options;
  const look = typeof theme === 'function' ? theme : theme ? () => theme : () => autoTheme(container);
  const prev = [container.style.position, container.style.isolation];
  container.style.position = 'relative';
  container.style.isolation = 'isolate';
  const stop = mountSummer(container, {
    box: typeof box === 'string' ? container.querySelector(box) : box ?? null,
    theme: look,
  });
  return () => {
    stop();
    [container.style.position, container.style.isolation] = prev;
  };
}
