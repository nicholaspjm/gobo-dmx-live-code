/**
 * The side panel: one sliding surface with a row of tabs.
 *
 * The reference, the fixture library, the log, the outputs and the settings
 * are all things you look at beside the code, so they share one panel and one
 * top-bar button. The tab strip gives mutual exclusion for free: only one page
 * shows at a time.
 *
 * This module owns the shell: which tab is showing, the tab strip itself, the
 * search field above them all, the close button and the Escape key. It owns no
 * content. Each page is an element
 * the caller has already filled, and the modules that fill them do not know
 * they are in a panel. They call `isOpen()` to skip work nobody can see, and
 * listen for PANEL_OPEN_EVENT on their own body to act when they come into
 * view.
 */

/**
 * Dispatched on a page's own element each time that page becomes visible.
 *
 * Bubbles, so a delegated listener higher up hears it too. Watching the
 * shell's `open` class cannot tell pages apart, because the shell is open for
 * every tab.
 */
export const PANEL_OPEN_EVENT = 'gobo:panel-open';

export interface PanelPage {
  /** Stable id, used by open() and toggle(). */
  id: string;
  /** What the tab says. */
  label: string;
  /** The element this page's content has been rendered into. */
  bodyEl: HTMLElement;
  /** Tooltip on the tab, for a label that cannot say the whole thing. */
  title?: string;
  /** People come to this page to find something, so the search field takes the
   *  focus as it opens. */
  find?: boolean;
}

/** The search over every page. */
export interface PanelSearch {
  inputEl: HTMLInputElement;
  clearEl: HTMLButtonElement;
  /** Shown in place of the page while there is something in the field. */
  resultsEl: HTMLElement;
  /** Draw what `query` finds. `tab` is the page it was typed on. */
  render: (query: string, tab: string) => void;
}

export interface PanelHost {
  /** Show the panel with `id` selected. Unknown ids are ignored. */
  open(id: string): void;
  /** Hide the panel. The selected tab is remembered for the next open. */
  close(): void;
  /** Open `id`, or close the panel if `id` is already the one showing. */
  toggle(id: string): void;
  /** Whether the panel is open (and, given an id, showing that page). */
  isOpen(id?: string): boolean;
  /** Look something up, as if it had been typed in the field. */
  search(query: string): void;
}

export function mountPanel(opts: {
  shellEl: HTMLElement;
  tabsEl: HTMLElement;
  closeEl: HTMLButtonElement;
  toggleEl: HTMLButtonElement;
  pages: PanelPage[];
  search: PanelSearch;
  /** Told when the panel closes, to put the caret somewhere it can type. */
  onClose?: () => void;
}): PanelHost {
  const { shellEl, tabsEl, closeEl, toggleEl, pages, search, onClose } = opts;
  const searching = (): boolean => search.inputEl.value.trim() !== '';

  // The tab that opens when the button is pressed with no page in mind. It
  // survives a close, so reopening lands on the page you left.
  let current = pages[0]?.id ?? '';
  let open = false;

  const tabs = new Map<string, HTMLButtonElement>();
  for (const page of pages) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'panel-tab';
    tab.textContent = page.label;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', page.bodyEl.id);
    if (page.title) tab.title = page.title;
    tab.addEventListener('click', () => show(page.id));
    tabs.set(page.id, tab);
    tabsEl.appendChild(tab);
    page.bodyEl.setAttribute('role', 'tabpanel');
  }
  // Left and right move along the strip, as in any row of tabs.
  tabsEl.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const at = pages.findIndex((page) => page.id === current);
    const next = pages[(at + step + pages.length) % pages.length];
    show(next.id);
    tabs.get(next.id)?.focus();
  });

  /** Put `id` on screen, opening the panel if it is not already. */
  function show(id: string): void {
    if (!tabs.has(id)) return;
    current = id;
    open = true;
    search.inputEl.value = '';
    render();
    // After render, so a listener that measures or focuses sees the page as
    // it will be shown.
    const page = pages.find((p) => p.id === id);
    page?.bodyEl.dispatchEvent(new CustomEvent(PANEL_OPEN_EVENT, { bubbles: true }));
    // Not from under somebody moving along the tabs with the keys, and not on
    // a phone, where it would bring the keyboard up over the page.
    if (!page?.find || document.activeElement?.matches('.panel-tab:focus-visible')) return;
    if (matchMedia('(pointer: coarse)').matches) return;
    // Deferred so the slide-in does not fight the focus.
    setTimeout(() => { if (open) search.inputEl.focus({ preventScroll: true }); }, 50);
  }

  search.inputEl.addEventListener('input', () => {
    if (searching()) search.render(search.inputEl.value, current);
    render();
    if (!searching()) {
      pages.find((p) => p.id === current)?.bodyEl.dispatchEvent(new CustomEvent(PANEL_OPEN_EVENT, { bubbles: true }));
    }
  });
  const clearSearch = (): void => {
    search.inputEl.value = '';
    search.inputEl.dispatchEvent(new Event('input'));
    search.inputEl.focus();
  };
  search.clearEl.addEventListener('click', clearSearch);
  // Escape empties the search first; only an empty one lets it close the panel.
  search.inputEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || search.inputEl.value === '') return;
    e.preventDefault();
    clearSearch();
  });

  function render(): void {
    shellEl.classList.toggle('open', open);
    // The code makes room for it. See "the side panel" in style.css.
    document.body.classList.toggle('panel-open', open);
    // Read before the panel goes inert, which drops the focus on the page.
    const hadFocus = !open && shellEl.contains(document.activeElement);
    // Closed is only slid off the edge, so without this Tab would walk
    // through controls nobody can see.
    shellEl.inert = !open;
    if (hadFocus) toggleEl.focus();
    toggleEl.classList.toggle('active', open);
    toggleEl.setAttribute('aria-expanded', open ? 'true' : 'false');
    const found = open && searching();
    search.resultsEl.hidden = !found;
    search.clearEl.classList.toggle('visible', found);
    for (const page of pages) {
      const showing = open && !found && page.id === current;
      // `hidden` rather than a class, so a page nobody is looking at is out of
      // the accessibility tree as well as off the screen. The panel holds the
      // whole reference; leaving it readable behind a closed panel would put
      // a few thousand words in front of a screen reader on every page.
      page.bodyEl.hidden = !showing;
      const tab = tabs.get(page.id);
      tab?.classList.toggle('active', showing);
      tab?.setAttribute('aria-selected', showing ? 'true' : 'false');
    }
  }

  const host: PanelHost = {
    open: show,
    close() {
      const was = open;
      open = false;
      render();
      if (was) onClose?.();
    },
    toggle(id) {
      if (open && current === id) host.close();
      else show(id);
    },
    isOpen(id) {
      return open && (id === undefined || (id === current && !searching()));
    },
    search(query) {
      show(current);
      search.inputEl.value = query;
      search.inputEl.dispatchEvent(new Event('input'));
    },
  };

  closeEl.addEventListener('click', () => host.close());
  toggleEl.addEventListener('click', () => {
    if (open) host.close();
    else show(current);
  });

  // Escape closes the panel only when nothing nearer took it: autocomplete,
  // the find bar, the add-to-rig form, a search field or the share dialog
  // each close themselves first, and the panel stays where it was.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    host.close();
  });

  render();
  return host;
}
