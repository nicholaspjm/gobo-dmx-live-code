/**
 * The fixtures page: UI over the core fixture-library storage.
 *
 * Lists every saved fixture with export / delete controls, plus any
 * session-only custom fixtures (declared via `defineFixture` in the
 * user's code but not yet saved) so the user can promote them into
 * persistent storage. Also hosts the "import from file" flow.
 *
 * It is one page of the side panel (panel.ts), which owns the tab strip and
 * the opening and closing. This module renders into the page and is told when
 * it comes into view.
 *
 * The panel's search shows rows from here too, out of every tier at once and
 * ranked by rankFixtures() at the bottom of this file.
 *
 * Every row carries a tag saying which of the four tiers its fixture came
 * from. The class names are shared with the docs panel and the colours behind
 * them live in style.css; see provenanceTag() below.
 */

import {
  getLibraryFixtures,
  saveToLibrary,
  removeFromLibrary,
  isInLibrary,
  toExportString,
  getCustomFixtures,
  defineFixture,
  isEmitterChannel,
  defineFixtureSource,
  BUILT_IN_FIXTURES,
  COLOR_NAMES,
  findFixtureDef,
  type FixtureDef,
} from '@gobo/core';
import { ask } from './ask.js';
import { FIXTURE_FILE_TYPES, readFixtureFile, type FixtureFormat } from './fixture-files.js';
import { findLights, libraryIfLoaded, loadLibrary, useLight, type LibraryLight } from './light-library.js';
import { getPublicFixtures } from './public-fixtures.js';
import { PANEL_OPEN_EVENT } from './panel.js';
import { usage } from './usage-live.js';
import { HELP_ENTRIES } from './help-data.js';
import { baseName, namesInUse, nextFreeAddress, planPatch } from './patch-builder.js';

/**
 * Names a scene cannot give a light, because gobo already binds them: every
 * function in the reference and every colour. A light called strobe or red
 * would stop the scene with "has already been declared".
 */
const RESERVED_NAMES: ReadonlySet<string> = new Set([
  ...HELP_ENTRIES.filter((e) => e.context === 'command').map((e) => e.label),
  ...COLOR_NAMES,
]);

/** Destination of the GitHub "share" flow. Kept here so a repo rename
 *  is a one-line change. */
const PUBLIC_REPO_SLUG = 'nicholaspjm/gobo-dmx-live-code';

/**
 * The four places a fixture on a row can have come from.
 *
 *   builtin  ships in the core, read-only, always there.
 *   public   from the open light library or contributed, bundled with the app.
 *   saved    pinned into this browser's storage by the user.
 *   session  declared with defineFixture() in the running scene, not saved.
 */
export type RowTier = 'builtin' | 'public' | 'saved' | 'session';

/** What the tag on a row says for each tier. Saved fixtures say "yours"
 *  because the tag names whose fixture it is. */
const TIER_LABEL: Record<RowTier, string> = {
  builtin: 'built-in',
  public: 'public',
  saved: 'yours',
  session: 'session',
};

/**
 * The provenance tag for one row.
 *
 * The class names are a contract shared with the docs panel, which tags
 * the fixtures it documents the same way. The colours behind them are
 * defined once in style.css rather than per panel, so the two cannot
 * drift into two colour codes for one set of words.
 *
 * The label is always written out. The colour says the same thing a
 * second way, so a reader who cannot separate the hues loses nothing, and
 * neither does anyone on the monochrome themes, which have no four hues
 * to give.
 */
export function provenanceTag(tier: RowTier): string {
  return `<span class="fx-tag fx-tag-${tier}">${TIER_LABEL[tier]}</span>`;
}

/** Render the fixture library into `bodyEl`. The panel shell handles being
 *  opened and closed; this wires up what happens when it comes into view. */
export function mountLibraryPanel(opts: {
  bodyEl: HTMLElement;
  /** Where the panel's search draws the rows it is given. */
  resultsEl?: HTMLElement;
  /** The scene as it stands, for the next free address and the names in use. */
  getDoc?: () => string;
  /** Put patch lines into the scene. `summary` is for the status line. */
  onPatch?: (code: string, summary: string) => void;
  /** The light library has arrived, so a search can be drawn again. */
  onLibrary?: () => void;
}): {
  refresh: () => void;
  /** Read a fixture file and keep what is in it. */
  importFile: (file: File) => Promise<void>;
  /** Rows for the fixtures a query finds, at most `limit`, and how many did. */
  search: (query: string, limit: number) => { html: string; found: number };
} {
  const { bodyEl, getDoc, onPatch } = opts;

  // The banner is apart from the list, so it survives the redraw that follows
  // the action it is reporting on.
  bodyEl.innerHTML = `
    <div class="lib-banner" id="lib-banner"></div>
    <div id="lib-list"></div>`;

  const bannerEl = bodyEl.querySelector<HTMLElement>('#lib-banner')!;
  const listEl = bodyEl.querySelector<HTMLElement>('#lib-list')!;

  bodyEl.addEventListener(PANEL_OPEN_EVENT, () => {
    // A fixture may have been defined by a run since this was last drawn.
    refresh();
    fetchLibrary();
  });

  // Click delegation. Buttons are rebuilt on every refresh, so the action is
  // read off the clicked element's data attributes.
  const onClick = (ev: MouseEvent): void => {
    // The template's copy button, which is not a lib-action: it touches no
    // library state and only copies the code, to paste into a scene. It says
    // "copied" on itself, the way the share button does, because a clipboard
    // write is otherwise invisible.
    const copyBtn = (ev.target as HTMLElement).closest<HTMLElement>('[data-copy-id]');
    if (copyBtn) {
      const code = copyBtn.parentElement?.querySelector('.lib-row-template-code')?.textContent ?? '';
      void navigator.clipboard?.writeText(code).then(
        () => {
          copyBtn.textContent = 'copied';
          setTimeout(() => { copyBtn.textContent = 'copy'; }, 1600);
        },
        () => { copyBtn.textContent = 'clipboard blocked'; },
      );
      return;
    }
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-lib-action]');
    if (!btn) return;
    const action = btn.dataset.libAction;
    const id = btn.dataset.libId ?? '';
    switch (action) {
      case 'patch':     togglePatchForm(id, btn); break;
      case 'save':      handleSave(id);         break;
      case 'delete':    void handleDelete(id);  break;
      case 'export':    handleExport(id);       break;
      case 'import':    openFilePicker();       break;
      case 'share':     void handleShare(id);   break;
      case 'mode':      toggleMode(id, btn);    break;
    }
  };
  bodyEl.addEventListener('click', onClick);
  opts.resultsEl?.addEventListener('click', onClick);

  // File input lives outside the panel body (hidden) so its click doesn't
  // race the body's delegated listener. Re-used for every import.
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = FIXTURE_FILE_TYPES;
  fileInput.multiple = true;
  fileInput.style.display = 'none';
  document.body.appendChild(fileInput);
  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    for (const file of files) await importFile(file);
  });

  function openFilePicker(): void {
    fileInput.click();
  }

  /** Get the light library, once, and draw what was waiting for it. */
  let asked = false;
  function fetchLibrary(): void {
    if (asked || libraryIfLoaded() !== null) return;
    asked = true;
    loadLibrary().then(() => {
      refresh();
      opts.onLibrary?.();
    }, (err: unknown) => {
      asked = false;                                // the next look tries again
      console.warn(`[gobo] ${(err as Error).message}`);
      drawMakers();
    });
  }

  /** Show one mode of a light from the library under its row, or put it away. */
  function toggleMode(id: string, btn: HTMLElement): void {
    const row = btn.closest<HTMLElement>('.lib-light');
    const slot = row?.querySelector<HTMLElement>('.lib-mode-row');
    if (!row || !slot) return;
    const wasOpen = btn.getAttribute('aria-pressed') === 'true';
    for (const other of row.querySelectorAll('[data-lib-action="mode"]')) other.setAttribute('aria-pressed', 'false');
    slot.innerHTML = '';
    if (wasOpen) return;
    const def = useLight(id);
    if (def === undefined) return;
    btn.setAttribute('aria-pressed', 'true');
    slot.innerHTML = renderRow({ id, def }, 'public');
  }

  /**
   * The patch form under a row: how many, from which address, on which
   * universe, and what to call them. The lines it will write are shown as the
   * fields change, before anything goes into the scene. See patch-builder.ts.
   */
  function togglePatchForm(id: string, btn: HTMLElement): void {
    const row = btn.closest<HTMLElement>('.lib-row');
    const meta = row?.querySelector<HTMLElement>('.lib-row-meta');
    if (!row || !meta || !onPatch) return;
    const open = meta.querySelector('.lib-patch');
    if (open) {
      open.remove();
      return;
    }
    const def = findFixtureDef(id);
    if (!def) {
      flashBanner(`"${id}" is not registered yet. Run the scene that defines it first.`, 'error');
      return;
    }
    const doc = getDoc?.() ?? '';
    const channelsOf = (fid: string): number | undefined => findFixtureDef(fid)?.channelCount;

    const form = document.createElement('div');
    form.className = 'lib-patch';
    const field = (label: string, key: string, value: string, attrs: Record<string, string> = {}): HTMLInputElement => {
      const wrap = document.createElement('label');
      wrap.className = 'lib-patch-field';
      const span = document.createElement('span');
      span.textContent = label;
      const input = document.createElement('input');
      input.dataset.f = key;
      input.value = value;
      input.spellcheck = false;
      for (const [k, v] of Object.entries(attrs)) input.setAttribute(k, v);
      wrap.append(span, input);
      form.appendChild(wrap);
      return input;
    };
    const nameEl = field('name', 'name', baseName(id, def.type), { size: '10' });
    const countEl = field('count', 'count', '1', { type: 'number', min: '1', max: '64' });
    const startEl = field('address', 'start', String(nextFreeAddress(doc, 0, channelsOf)), { type: 'number', min: '1', max: '512' });
    const uniEl = field('universe', 'universe', '0', { type: 'number', min: '0' });
    const preview = document.createElement('pre');
    preview.className = 'lib-row-usage lib-patch-preview';
    const error = document.createElement('p');
    error.className = 'lib-patch-error';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'lib-action lib-primary';
    go.textContent = 'add to scene';
    form.append(preview, error, go);

    // The address follows the universe until someone types one: a new
    // universe starts from its own first free channel.
    let startTouched = false;
    startEl.addEventListener('input', () => { startTouched = true; });
    uniEl.addEventListener('input', () => {
      if (startTouched) return;
      const u = Number(uniEl.value);
      if (Number.isInteger(u) && u >= 0) startEl.value = String(nextFreeAddress(getDoc?.() ?? '', u, channelsOf));
    });

    const plan = () => planPatch({
      id,
      channelCount: def.channelCount,
      name: nameEl.value,
      count: Number(countEl.value),
      start: Number(startEl.value),
      universe: Number(uniEl.value),
    }, new Set([...RESERVED_NAMES, ...namesInUse(getDoc?.() ?? '')]));

    const update = (): void => {
      const r = plan();
      preview.textContent = r.ok ? r.plan.code : '';
      preview.hidden = !r.ok;
      error.textContent = r.ok ? '' : r.error;
      go.disabled = !r.ok;
    };
    form.addEventListener('input', update);

    const add = (): void => {
      const r = plan();
      if (!r.ok) return;
      const { names, first, last } = r.plan;
      const lights = names.length > 1 ? `${names[0]} to ${names[names.length - 2]}` : names[0];
      onPatch(r.plan.code, `${lights} on ${first}–${last}`);
      form.remove();
    };
    go.addEventListener('click', add);
    form.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); add(); }
      if (ev.key === 'Escape') { ev.preventDefault(); form.remove(); }
    });

    meta.appendChild(form);
    update();
    nameEl.focus();
    nameEl.select();
  }

  function handleSave(id: string): void {
    usage.count('use', 'save-light');
    const def = getCustomFixtures()[id];
    if (!def) {
      flashBanner(`No fixture named "${id}" in this session.`, 'error');
      return;
    }
    if (saveToLibrary(id, def)) flashBanner(`Saved "${id}" to library.`);
    else flashBanner(`"${id}" was not saved: this browser is not storing anything for this site.`, 'error');
    refresh();
  }

  async function handleDelete(id: string): Promise<void> {
    if (!await ask({
      title: `Remove "${id}" from your library?`,
      body: 'This cannot be undone. Running code is not affected.',
      yes: 'remove it',
      no: 'keep it',
    })) return;
    removeFromLibrary(id);
    flashBanner(`Removed "${id}" from library.`);
    refresh();
  }

  /** Look up a fixture def by id across all three registries (public,
   *  saved library, session). Public is checked last so a user-owned
   *  version wins if ids happen to match. */
  function findDef(id: string): FixtureDef | null {
    return (
      getCustomFixtures()[id]
        ?? getLibraryFixtures().find((e) => e.id === id)?.def
        ?? getPublicFixtures().find((e) => e.id === id)?.def
        ?? libraryIfLoaded()?.modes.get(id)?.def
        ?? null
    );
  }

  function handleExport(id: string): void {
    const def = findDef(id);
    if (!def) return;
    const blob = new Blob([toExportString(id, def)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${id}.gobo-fixture.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Defer the revoke so the download has time to start.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * Open a GitHub pre-filled new-file page so the user can propose this
   * fixture as a PR to the public library. GitHub's web UI accepts
   * `filename` and `value` query params on /new routes, which lands the
   * user on a "create new file in fork" page with everything filled in.
   * They click "propose change" and the PR is open.
   */
  async function handleShare(id: string): Promise<void> {
    const def = findDef(id);
    if (!def) return;
    const body = toExportString(id, def);

    const confirmed = await ask({
      title: `Propose "${id}" for the public library?`,
      body: `A new tab opens on GitHub with the fixture filled into fixtures/${id}.json. `
        + 'Click "Propose change" there; GitHub forks the repo for you and opens a pull request. '
        + 'Once it is reviewed and merged, the fixture ships to everyone using gobo.',
      yes: 'open github',
      no: 'not now',
    });
    if (!confirmed) return;

    const url =
      `https://github.com/${PUBLIC_REPO_SLUG}/new/main/fixtures` +
      `?filename=${encodeURIComponent(`${id}.json`)}` +
      `&value=${encodeURIComponent(body)}`;
    // New tab, opener-safe.
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function importFile(file: File): Promise<void> {
    let read: Awaited<ReturnType<typeof readFixtureFile>>;
    let format: FixtureFormat = 'unknown';
    try {
      read = await readFixtureFile(file, (is) => { format = is; });
      // Register in runtime immediately, then persist.
      for (const { id, def } of read.fixtures) defineFixture(id, def);
    } catch (err) {
      flashBanner(`${file.name}: ${(err as Error).message}`, 'error');
      usage.count('import', format, 'failed');
      return;
    }
    usage.count('import', format, 'ok');
    const { name, fixtures } = read;
    const what = fixtures.length === 1 ? `"${fixtures[0].id}"` : `${name}, ${fixtures.length} modes`;
    const kept = fixtures.map(({ id, def }) => saveToLibrary(id, def)).every(Boolean);
    if (kept) flashBanner(`Imported ${what}.`);
    else {
      flashBanner(
        `${what} works until you reload, but was not saved: this browser is not storing anything for this site.`,
        'error',
      );
    }
    refresh();
  }

  // ── Rendering ──────────────────────────────────────────────────────────

  function channelSummary(def: FixtureDef): string {
    const pieces: string[] = [];
    const manufacturer = def.manufacturer && def.manufacturer !== 'Generic' ? `${def.manufacturer} · ` : '';
    pieces.push(`${manufacturer}${def.channelCount} channel${def.channelCount === 1 ? '' : 's'}`);
    const stripChs = def.channels.filter((c) => c.type === 'strip');
    for (const sc of stripChs) {
      const layout = sc.pixelLayout ?? 'rgb';
      pieces.push(`${sc.pixelCount} × ${layout.toUpperCase()} pixels`);
    }
    return pieces.join(' · ');
  }

  /** `match` is set only in the search view, where it names the field the
   *  query landed on. */
  function renderRow(
    entry: { id: string; def: FixtureDef },
    tier: RowTier,
    match?: MatchField,
  ): string {
    const idAttr = escapeAttr(entry.id);
    // Action buttons differ per tier:
    //   builtin  shipped with the core, always present, view-only.
    //   public   community-contributed, already usable in code, can export.
    //   saved    user-pinned locally, can export / share / delete.
    //   session  defined in current code but not yet pinned, can save /
    //            export / share.
    let actions = '';
    if (tier === 'builtin') {
      // No actions. Built-ins are part of the core and can't be edited or
      // removed. Listed so users can see what's available.
      actions = '';
    } else if (tier === 'public') {
      actions = `
        <button type="button" class="lib-action" data-lib-action="export" data-lib-id="${idAttr}">export</button>`;
    } else if (tier === 'saved') {
      actions = `
        <button type="button" class="lib-action" data-lib-action="export" data-lib-id="${idAttr}">export</button>
        <button type="button" class="lib-action" data-lib-action="share"  data-lib-id="${idAttr}" title="Propose this fixture for the public library">share</button>
        <button type="button" class="lib-action lib-danger" data-lib-action="delete" data-lib-id="${idAttr}">delete</button>`;
    } else {
      actions = `
        <button type="button" class="lib-action lib-primary" data-lib-action="save"   data-lib-id="${idAttr}">save to library</button>
        <button type="button" class="lib-action"            data-lib-action="export" data-lib-id="${idAttr}">export</button>
        <button type="button" class="lib-action"            data-lib-action="share"  data-lib-id="${idAttr}" title="Propose this fixture for the public library">share</button>`;
    }
    // Every row, whatever its tier, can be patched into the scene.
    if (onPatch) {
      actions = `
        <button type="button" class="lib-action lib-primary" data-lib-action="patch" data-lib-id="${idAttr}" title="Write fixture() lines for this light into the scene">add to scene</button>${actions}`;
    }
    const extraClass =
      tier === 'session' ? ' lib-row-unsaved' :
      tier === 'builtin' ? ' lib-row-builtin' : '';
    // Every row says where its fixture came from. A block heading scrolls
    // away and a search result sits outside its block, so provenance goes on
    // the row.
    //
    // A search result adds a second tag for the field the query landed on.
    // Without it, a fixture found through a channel description looks like a
    // wrong match, since the word is not visible on the row. That tag uses
    // the plain pill so it does not read as a fifth tier.
    const tags =
      ` ${provenanceTag(tier)}` +
      (match ? ` <span class="fx-tag">${MATCH_LABEL[match]}</span>` : '');
    return `
      <div class="lib-row${extraClass}">
        <div class="lib-row-meta">
          <div class="lib-row-title">
            <span class="lib-row-id">${escapeText(entry.id)}</span>
            <span class="lib-row-name">${escapeText(entry.def.name)}</span>${tags}
          </div>
          <div class="lib-row-sub">${escapeText(channelSummary(entry.def))} · ${escapeText(channelNamesSummary(entry.def))}</div>
          <details class="lib-row-template">
            <summary class="lib-row-template-summary">example and definition</summary>
            <pre class="lib-row-usage">${escapeText(usageExample(entry.id, entry.def))}</pre>
            <pre class="lib-row-template-code">${escapeText(defineFixtureSource(entry.id, entry.def))}</pre>
            <button type="button" class="scene-action lib-template-copy" data-copy-id="${escapeText(entry.id)}">copy</button>
          </details>
        </div>
        <div class="lib-row-actions">${actions}</div>
      </div>`;
  }

  /** Comma-joined channel names, so users can see which setters and
   *  generics will be available on a fixture instance. */
  function channelNamesSummary(def: FixtureDef): string {
    return def.channels.map((c) => c.name).join(', ');
  }

  /**
   * A worked example of patching and driving this fixture.
   *
   * The row lists what a fixture has; this shows how to use it. It is written
   * with the fixture's own id and one of its channels, so it can be copied
   * straight into a scene.
   *
   * The channel shown is the first one that emits light, because driving a
   * pan or a gobo wheel proves nothing about whether the patch is right.
   */
  function usageExample(id: string, def: FixtureDef): string {
    const lines = [`const light = fixture(1, '${id}')`];

    const strip = def.channels.find((c) => c.type === 'strip');
    const emitter = def.channels.find((c) => c.type !== 'strip' && isEmitterChannel(c));

    if (emitter) {
      lines.push(`light.${emitter.name}(sine.slow(4))`);
    }
    if (strip) {
      const args = strip.pixelLayout === 'rgbw' ? '1, 0, 0, 0'
        : strip.pixelLayout === 'mono' ? '1'
        : '1, 0, 0';
      lines.push(`light.${strip.name}.fill(${args})`);
      lines.push(`light.${strip.name}.each(sine.slow(2))`);
    }
    // A slotted channel is written differently from every other kind, so it
    // is shown even when the fixture already has an emitter example.
    const slotted = def.channels.find((c) => c.slots !== undefined && c.slots.length > 0);
    if (slotted) {
      // A shutter is shown open: its first position is the one that shuts it.
      const { open } = slotted;
      const slot = (open === undefined ? undefined
        : slotted.slots?.find((s) => (s.value ?? s.from ?? 0) <= open && open <= (s.value ?? s.to ?? 0))) ?? slotted.slots?.[0];
      lines.push(`light.${slotted.name}('${slot?.name ?? 'open'}')`);
    }
    if (lines.length === 1) {
      // Nothing that emits and no strip: a control-only fixture, so show the
      // generic escape hatch rather than inventing a setter.
      lines.push(`light.set('${def.channels[0]?.name ?? 'dim'}', 0.5)`);
    }
    return lines.join('\n');
  }

  /** One light from the library. Its modes are buttons, because the channel
   *  count on the light's own menu is what says which one it is set to. */
  function renderLight(light: LibraryLight, withMaker: boolean): string {
    const buttons = light.modes.map((m, i) => {
      const count = m.def.channelCount;
      const twin = light.modes.some((other, j) => j !== i && other.def.channelCount === count);
      return `<button type="button" class="lib-action lib-mode" aria-pressed="false" data-lib-action="mode" data-lib-id="${escapeAttr(m.id)}" title="${escapeAttr(m.def.name)}">${count}ch${twin && m.mode ? ` ${escapeText(m.mode.slice(0, 18))}` : ''}</button>`;
    }).join('');
    return `
      <div class="lib-row lib-light">
        <div class="lib-row-meta">
          <div class="lib-row-title">
            <span class="lib-row-name">${escapeText(light.name)}</span>${withMaker ? `
            <span class="lib-row-sub">${escapeText(light.manufacturer)}</span>` : ''}
          </div>
          <div class="lib-modes">${buttons}</div>
          <div class="lib-mode-row"></div>
        </div>
      </div>`;
  }

  /** The makers in the library, and the lights of the one chosen. */
  function drawMakers(): void {
    const box = listEl.querySelector<HTMLElement>('.lib-makers');
    if (!box) return;
    const library = libraryIfLoaded();
    if (library === null) {
      box.innerHTML = `<p class="lib-note">${asked ? 'Loading the light library…' : 'The light library did not load. Open this tab again to retry.'}</p>`;
      return;
    }
    const makers = new Map<string, LibraryLight[]>();
    for (const light of library.lights) makers.set(light.manufacturer, [...(makers.get(light.manufacturer) ?? []), light]);
    box.innerHTML = `
      <p class="lib-note">${library.lights.length.toLocaleString('en')} lights from ${makers.size} makers. Search above by make, model or channel count, or choose a maker.</p>
      <select class="setting-select lib-maker" aria-label="maker">
        <option value="">choose a maker…</option>
        ${[...makers].map(([maker, lights]) => `<option value="${escapeAttr(maker)}">${escapeText(maker)} (${lights.length})</option>`).join('')}
      </select>
      <div class="lib-maker-lights"></div>`;
    const select = box.querySelector<HTMLSelectElement>('.lib-maker')!;
    const list = box.querySelector<HTMLElement>('.lib-maker-lights')!;
    const show = (): void => {
      maker = select.value;
      list.innerHTML = (makers.get(maker) ?? []).map((light) => renderLight(light, false)).join('');
    };
    select.addEventListener('change', show);
    if (makers.has(maker)) { select.value = maker; show(); }
  }
  /** The maker being looked at, kept through a redraw. */
  let maker = '';

  /** What there is, by where it came from. */
  function tiers() {
    const publicFixtures = getPublicFixtures();
    const saved = getLibraryFixtures();
    // Built-ins straight from the core registry. Session entries that
    // shadow a built-in (defineFixture('rgbw', …)) are filtered out here
    // and surface in the session block instead.
    const builtIns = Object.entries(BUILT_IN_FIXTURES)
      .map(([id, def]) => ({ id, def }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const runtime = Object.entries(getCustomFixtures())
      .map(([id, def]) => ({ id, def }))
      // Session entries already in the library or in the public bundle
      // would show up twice, so drop them here.
      .filter((e) =>
        !isInLibrary(e.id) &&
        !publicFixtures.some((p) => p.id === e.id) &&
        libraryIfLoaded()?.modes.get(e.id)?.def.name !== e.def.name &&
        !(e.id in BUILT_IN_FIXTURES),
      )
      .sort((a, b) => a.id.localeCompare(b.id));

    return { publicFixtures, saved, builtIns, runtime };
  }

  function search(query: string, limit: number): { html: string; found: number } {
    const { publicFixtures, saved, builtIns, runtime } = tiers();
    const all: Array<{ id: string; def: FixtureDef; tier: RowTier }> = [
      ...builtIns.map((e) => ({ ...e, tier: 'builtin' as const })),
      ...publicFixtures.map((e) => ({ ...e, tier: 'public' as const })),
      ...saved.map((e) => ({ ...e, tier: 'saved' as const })),
      ...runtime.map((e) => ({ ...e, tier: 'session' as const })),
    ];
    const hits = rankFixtures(all, query);
    const library = libraryIfLoaded();
    if (library === null) fetchLibrary();
    const lights = library === null ? [] : findLights(library, query);
    // Room is kept for both: a make typed in full should not be hidden behind
    // a dozen generics that mention one of its letters.
    const own = Math.max(limit - lights.length, Math.ceil(limit / 2));
    const shown = hits.slice(0, own);
    return {
      html: shown.map((h) => renderRow(h.entry, h.entry.tier, h.where)).join('')
        + lights.slice(0, limit - shown.length).map((light) => renderLight(light, true)).join(''),
      found: hits.length + lights.length,
    };
  }

  function refresh(): void {
    const { publicFixtures, saved, builtIns, runtime } = tiers();
    const builtInBlock = builtIns.map((e) => renderRow(e, 'builtin')).join('');

    const publicBlock = publicFixtures.length
      ? publicFixtures.map((e) => renderRow(e, 'public')).join('')
      : `<div class="lib-empty">No public fixtures bundled.</div>`;

    const savedBlock = saved.length
      ? saved.map((e) => renderRow(e, 'saved')).join('')
      : `<div class="lib-empty">None saved in this browser yet. One you write with defineFixture() shows up here once you run it.</div>`;

    const runtimeBlock = runtime.length
      ? `<h3 class="lib-heading">In this scene</h3>${runtime.map((e) => renderRow(e, 'session')).join('')}`
      : '';

    // Yours first: somebody who has made or saved a fixture is here for it.
    listEl.innerHTML = `
      ${runtimeBlock}

      <h3 class="lib-heading">Your fixtures</h3>
      ${savedBlock}
      <button type="button" class="lib-action lib-primary lib-import" data-lib-action="import">import fixture files…</button>
      <p class="lib-note lib-import-note">GDTF, QLC+ (.qxf), Open Fixture Library and gobo files. Dropping one on the page does the same.</p>

      <h3 class="lib-heading">Generic lights</h3>
      <p class="lib-note">One of these fits most LED pars. Count the channels in the light's menu.</p>
      ${builtInBlock}

      <h3 class="lib-heading">Real lights</h3>
      <div class="lib-makers"></div>
      ${publicBlock}
    `;
    drawMakers();
  }

  let bannerTimer: ReturnType<typeof setTimeout> | undefined;

  function flashBanner(msg: string, kind: 'ok' | 'error' = 'ok'): void {
    bannerEl.textContent = msg;
    bannerEl.className = `lib-banner visible lib-banner-${kind}`;
    // One timer, restarted for each message, so the first message's timeout
    // cannot hide a second one early.
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { bannerEl.className = 'lib-banner'; }, 2400);
  }

  return { refresh, search, importFile };
}

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

// ─── Searching the library ───────────────────────────────────────────────────
//
// This ranks apart from the reference. That one looks for a name
// half-remembered from a scene, ranked over the prose written about an API.
// This one looks for a fixture definition, and the person typing usually has
// the light in front of them: they know the make on the badge, the channel
// count the desk is asking for, or roughly what it is called.
//
// So identity ranks first (id, name, make), then what the fixture amounts to
// (its type, its channel layout, the colour mix its channels add up to), then
// its channel names, and last the sentences describing individual channels. A
// fixture whose name carries the word beats one that mentions it three levels
// down.
//
// A number is read as a channel count before it is read as text, because "8"
// typed into a fixture library usually means an 8-channel fixture.

/**
 * Where a query term landed. Carried on every hit so a result row can say why
 * it is in the list: a fixture matched by a sentence about one of its channels
 * looks like a wrong match unless the row says where it matched.
 */
export type MatchField =
  | 'id'
  | 'name'
  | 'manufacturer'
  | 'channelCount'
  | 'pixelCount'
  | 'tag'
  | 'channel'
  | 'description';

/** What the tag on a result row says for each field. */
const MATCH_LABEL: Record<MatchField, string> = {
  id: 'id',
  name: 'name',
  manufacturer: 'make',
  channelCount: 'channels',
  pixelCount: 'pixels',
  tag: 'type',
  channel: 'channel',
  description: 'channel notes',
};

/** A ranked entry: whatever the caller passed in, its total score, and the
 *  strongest single place a term landed. */
export interface FixtureMatch<T> {
  entry: T;
  score: number;
  where: MatchField;
}

/** One term's best landing place in one fixture. */
interface TermHit {
  score: number;
  where: MatchField;
}

/** A fixture flattened into everything the search looks at. Rebuilt per
 *  query: the library is a few dozen entries, so there is nothing to cache
 *  and a cache would only go stale as fixtures are saved and deleted. */
interface SearchText {
  id: string;
  idWords: string[];
  name: string;
  nameWords: string[];
  manufacturer: string;
  /** What the fixture amounts to, in words someone might type: its declared
   *  type, the types of its channels, the layout of any pixel strip, and the
   *  colour mix its channels add up to. Folded, so 'moving-head' is reached
   *  by typing it with the hyphen or without. */
  tags: string[];
  channelCount: number;
  /** Pixel counts of any strip channels, so "8" finds an 8-pixel bar. */
  pixelCounts: number[];
  channelNames: string[];
  /** Every channel description, joined. Searched last. */
  notes: string;
}

function lower(s: string | undefined): string {
  return (s ?? '').toLowerCase();
}

/**
 * Lowercase, and drop everything that is not a letter or a digit. Spaces,
 * hyphens and underscores are noise in a fixture id: "moving head",
 * "moving-head" and "movinghead" are one thing typed three ways. The core
 * folds slot names the same way for the same reason.
 */
function fold(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** The words of a string, any of which someone might type on its own:
 *  "Moving Head Wash (14ch, 16-bit)" gives moving, head, wash, 14ch, 16, bit. */
function searchWords(s: string | undefined): string[] {
  return (s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * The colour mix a def adds up to, spelled the way a person says it: a def
 * with red, green, blue and white channels is an rgbw fixture whether or not
 * anything in it says so. Derived because "rgbw" is what people type for that
 * light, and many fixtures are named after the product and never mention the
 * mix. Returns null unless all three primaries are there, since two of them
 * are not a mix anyone searches for.
 */
const MIX_ROLES: Array<[role: string, letter: string]> = [
  ['red', 'r'], ['green', 'g'], ['blue', 'b'],
  ['white', 'w'], ['amber', 'a'], ['uv', 'uv'],
];

function mixTag(channelNames: ReadonlySet<string>): string | null {
  if (!channelNames.has('red') || !channelNames.has('green') || !channelNames.has('blue')) {
    return null;
  }
  return MIX_ROLES
    .filter(([role]) => channelNames.has(role))
    .map(([, letter]) => letter)
    .join('');
}

/** A def reaching here can come from `defineFixture` in a user's scene, so a
 *  field the type says is there may not be. Missing ones are skipped rather
 *  than throwing: a half-written fixture should still be findable. */
function searchTextFor(id: string, def: FixtureDef): SearchText {
  const channelNames = def.channels.map((c) => fold(c.name));
  const tags = new Set<string>();
  const pixelCounts: number[] = [];
  if (def.type) tags.add(fold(def.type));
  for (const c of def.channels) {
    if (c.type) tags.add(fold(c.type));
    if (c.type === 'strip') {
      if (c.pixelCount !== undefined) pixelCounts.push(c.pixelCount);
      tags.add(fold(c.pixelLayout ?? 'rgb'));
    }
  }
  const mix = mixTag(new Set(channelNames));
  if (mix) tags.add(mix);

  return {
    id: id.toLowerCase(),
    idWords: searchWords(id),
    name: lower(def.name),
    nameWords: searchWords(def.name),
    manufacturer: lower(def.manufacturer),
    tags: [...tags],
    channelCount: def.channelCount,
    pixelCounts,
    channelNames,
    notes: def.channels.map((c) => c.description ?? '').join(' ').toLowerCase(),
  };
}

/** Endings a word in the text may carry and still be the word that was typed,
 *  so "pixel" finds a sentence about pixels. The empty string first, because
 *  the word standing on its own is the ordinary case. */
const SUFFIXES = ['', 's', 'es', 'ed', 'ing'];

/** charAt off the end of a string is '', which is not a word character, so
 *  the start and end of the text count as boundaries without a special case. */
function isWordChar(c: string): boolean {
  return c !== '' && /[a-z0-9]/.test(c);
}

/**
 * Where `term` appears in `text` as a whole word, or -1.
 *
 * Whole words only, because plain containment makes "red" match "required"
 * and "off" match "offset", which across channel descriptions is most of the
 * library. Done by hand because a query is typed by the user, and "c++" must
 * not compile as a regex quantifier.
 */
function wordIndex(text: string, term: string): number {
  let at = text.indexOf(term);
  while (at >= 0) {
    if (!isWordChar(text.charAt(at - 1))) {
      for (const suffix of SUFFIXES) {
        const end = at + term.length + suffix.length;
        if (text.slice(at + term.length, end) !== suffix) continue;
        if (!isWordChar(text.charAt(end))) return at;
      }
    }
    at = text.indexOf(term, at + 1);
  }
  return -1;
}

/** A number, optionally carrying the unit someone would say out loud: "8",
 *  "14ch", "12channels", "48px". */
const NUMBER_TERM = /^(\d+)(chs?|chans?|channels?|px|pixels?)?$/;

/** The same units written as a word of their own, so "12 channels" is one
 *  question rather than two. Only ever joined onto a bare number: on its own,
 *  "pixels" is a channel someone is looking for. */
const UNIT_WORDS = new Set([
  'ch', 'chs', 'chan', 'chans', 'channel', 'channels', 'px', 'pixel', 'pixels',
]);

/**
 * A numeric term against the counts a fixture has. Returns null for
 * anything that is not a number, and for a number this fixture does not
 * carry, so the text ladder can still match: "154" finds atomic-strobe-154ch
 * by its id.
 */
function scoreNumber(term: string, t: SearchText): TermHit | null {
  const m = NUMBER_TERM.exec(term);
  if (!m) return null;
  const n = Number(m[1]);
  const saidPixels = (m[2] ?? '').startsWith('p');
  if (!saidPixels && t.channelCount === n) return { score: 9_800, where: 'channelCount' };
  if (t.pixelCounts.includes(n)) {
    // Unprompted, a pixel count is the weaker reading of a bare number; asked
    // for by name, it is the whole question.
    return { score: saidPixels ? 9_800 : 5_600, where: 'pixelCount' };
  }
  return null;
}

/**
 * One term against everything textual, best landing first.
 *
 * The ladder is ordered, so the first hit is the best one: an id someone
 * typed in full beats a word inside a name, which beats a channel called
 * that, which beats a sentence mentioning it.
 */
function scoreText(term: string, t: SearchText): TermHit | null {
  const f = fold(term);
  if (f === '') return null;

  const id = fold(t.id);
  const name = fold(t.name);
  const make = fold(t.manufacturer);

  if (id === f) return { score: 10_000, where: 'id' };
  if (name === f) return { score: 9_600, where: 'name' };
  if (make === f) return { score: 9_200, where: 'manufacturer' };

  if (t.idWords.includes(term)) return { score: 8_400, where: 'id' };
  if (t.nameWords.includes(term)) return { score: 8_200, where: 'name' };

  // Shorter is a closer match: "rgb" typed against `rgba` and a 14-channel
  // `rgbw-moving-head` means the first one.
  if (id.startsWith(f)) return { score: 7_400 - id.length, where: 'id' };
  if (name.startsWith(f)) return { score: 7_000 - name.length, where: 'name' };
  if (t.idWords.some((w) => w.startsWith(term))) return { score: 6_600, where: 'id' };
  if (t.nameWords.some((w) => w.startsWith(term))) return { score: 6_200, where: 'name' };
  if (make.startsWith(f)) return { score: 5_800, where: 'manufacturer' };

  if (id.includes(f)) return { score: 5_400, where: 'id' };
  if (name.includes(f)) return { score: 5_000, where: 'name' };
  if (make.includes(f)) return { score: 4_600, where: 'manufacturer' };

  if (t.tags.includes(f)) return { score: 4_200, where: 'tag' };
  if (t.tags.some((tag) => tag.startsWith(f))) return { score: 3_800, where: 'tag' };

  if (t.channelNames.includes(f)) return { score: 3_400, where: 'channel' };
  if (t.channelNames.some((n) => n.startsWith(f))) return { score: 3_000, where: 'channel' };
  if (t.channelNames.some((n) => n.includes(f))) return { score: 2_600, where: 'channel' };

  // Last resort: the term appears only in a channel description. An earlier
  // position scores higher, which is a weak signal; this whole tier ranks
  // below everything above it.
  const at = wordIndex(t.notes, term);
  if (at >= 0) return { score: 1_000 - Math.min(at, 900), where: 'description' };

  return null;
}

function scoreTerm(term: string, t: SearchText): TermHit | null {
  const byNumber = scoreNumber(term, t);
  const byText = scoreText(term, t);
  if (!byNumber) return byText;
  if (!byText) return byNumber;
  return byNumber.score >= byText.score ? byNumber : byText;
}

/** Split a typed query into terms, dropping punctuation people type around
 *  them: "(14ch)" is 14ch, "rgbw," is rgbw. */
function queryTerms(query: string): string[] {
  const parts = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/^[^a-z0-9]+/, '').replace(/[^a-z0-9]+$/, ''))
    .filter(Boolean);

  const terms: string[] = [];
  for (const part of parts) {
    const prev = terms[terms.length - 1];
    if (prev !== undefined && /^\d+$/.test(prev) && UNIT_WORDS.has(part)) {
      terms[terms.length - 1] = prev + part;
      continue;
    }
    terms.push(part);
  }
  return terms;
}

/**
 * Rank fixture entries against a typed query, best first.
 *
 * Terms are ANDed: every word has to land somewhere, so "chauvet 8" is the
 * 8-channel Chauvet rather than everything Chauvet plus everything 8-channel.
 * The score is the sum across terms, and `where` names the strongest single
 * landing, which is what the row shows.
 *
 * Ties break on id so the list is stable while typing: a result that has not
 * changed rank must not jump.
 *
 * A blank query ranks nothing, and the panel shows its normal grouped list.
 */
export function rankFixtures<T extends { id: string; def: FixtureDef }>(
  entries: readonly T[],
  query: string,
): Array<FixtureMatch<T>> {
  const terms = queryTerms(query);
  if (terms.length === 0) return [];

  const out: Array<FixtureMatch<T>> = [];
  for (const entry of entries) {
    const text = searchTextFor(entry.id, entry.def);
    let total = 0;
    let best: TermHit | null = null;
    let all = true;
    for (const term of terms) {
      const hit = scoreTerm(term, text);
      if (!hit) { all = false; break; }
      total += hit.score;
      if (!best || hit.score > best.score) best = hit;
    }
    if (!all || !best) continue;
    out.push({ entry, score: total, where: best.where });
  }
  out.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
  return out;
}
