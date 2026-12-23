type Child = Node | string | null | false | undefined;
type Props = Record<string, string | number | boolean | ((event: Event) => void) | null | undefined>;

/** Makes a piece of the page. Props that start with "on" are listeners, and the rest are attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === 'function') element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, '');
    else if (value !== false && value !== null && value !== undefined) element.setAttribute(name, String(value));
  }
  element.append(...children.filter((child): child is Node | string => Boolean(child)));
  return element;
}

/** Stars, some of them earned. `fresh` ones were earned just now. */
export function stars(met: readonly boolean[], fresh: readonly boolean[] = []): HTMLElement {
  const box = h('span', { class: 'stars', role: 'img', 'aria-label': `${met.filter(Boolean).length} of ${met.length} stars` });
  met.forEach((done, i) => box.append(h('span', { class: `star${done ? ' done' : ''}${fresh[i] ? ' fresh' : ''}`, 'aria-hidden': 'true' }, '★')));
  return box;
}
