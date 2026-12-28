const PATHS = {
  drop: '<path d="M12 3c3.6 4.3 6 7.4 6 10.6A6 6 0 0 1 6 13.6C6 10.4 8.4 7.3 12 3Z"/><path d="M9.2 14.200a2.9 2.9 0 0 0 2.2 2.6"/>',
  line: '<path d="M4 20 15.5 8.5"/><path d="m14 7 3-3a2.1 2.1 0 0 1 3 3l-3 3Z"/>',
  comb: '<path d="M4 5h16v4H4z"/><path d="M6 9v10M10 9v10M14 9v10M18 9v10"/>',
  swirl: '<path d="M12 12a2 2 0 1 1 2 2c-3.5 0-6-2-6-5s2.6-5 6-5c4 0 6.5 3 6.5 7.5 0 5-4 8.5-9 8.5-3.5 0-6-1.5-7.5-4"/>',
  undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h9.500a5.5 5.5 0 0 1 0 11H9"/>',
  redo: '<path d="m16 5 4 4-4 4"/><path d="M20 9h-9.500a5.5 5.5 0 0 0 0 11H15"/>',
  clear: '<path d="M4 8c2.7-2 5.3-2 8 0s5.3 2 8 0"/><path d="M4 13c2.7-2 5.3-2 8 0s5.3 2 8 0"/><path d="M4 18c2.7-2 5.3-2 8 0s5.3 2 8 0"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.100a4 4 0 0 0-5.7-5.700L12 6.3"/><path d="M14 10a4 4 0 0 0-5.7 0l-3.1 3.100a4 4 0 0 0 5.7 5.700l1.1-1.1"/>',
  save: '<path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  play: '<path d="M8 5v14l11-7Z"/>',
  skip: '<path d="M5 5v14l9-7Z"/><path d="M18 5v14"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  error: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.500v5.500M12 16.300v.2"/>',
} as const;

export type Icon = keyof typeof PATHS;

export const icon = (name: Icon): string =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;

/** Fill every `<i data-icon="…">` left in the markup. */
export function fillIcons(root: ParentNode = document): void {
  for (const slot of root.querySelectorAll<HTMLElement>('i[data-icon]')) slot.outerHTML = icon(slot.dataset.icon as Icon);
}
