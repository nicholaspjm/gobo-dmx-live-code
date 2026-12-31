/**
 * gobo main entry point
 *
 * Wires together:
 *   - @gobo/core (scheduler, DMX state, eval, WS client)
 *   - CodeMirror editor
 *   - Canvas visualizer
 *   - Top-bar status updates
 */

import {
  start,
  stop,
  isRunning,
  resetPhase,
  isFollowingClock,
  getMidiClock,
  isMidiClockWanted,
  onTick,
  getBPM,
  setBPM,
  getCycleFraction,
  tick,
  getAllUniverses,
  getUniverseSnapshot,
  setLocationCollection,
  beginCues,
  forgetSceneTempo,
  releaseConnector,
  getCues,
  getPlayingLook,
  getSelectedCue,
  isCueDrivenByPattern,
  selectCue,
  restoreCue,
  selectCueIndex,
  onCueChange,
  getActiveUniverses,
  SCREEN_UNIVERSE,
  getUniverseBuffer,
  evalCode,
  initStrudel,
  isStrudelReady,
  getStrudelError,
  connectBridge,
  retryBridgeNow,
  watchForConnector,
  getConnectorInfo,
  APP_VERSION,
  onStatusChange,
  getOutputConfig,
  getConnectorNetworks,
  getConnectorProblems,
  getHeldUniverses,
  wheelColourAt,
  getDirectUrl,
  isDirectConnected,
  onDirectStatusChange,
  SendPacer,
  sendUniverseState,
  sendBlackout,
  sendUsbDmx,
  darkenUniverses,
  getAimChannels,
  isAnythingLit,
  getUsbUniverse,
  isUsbConnected,
  isUsbLost,
  isUsbNamed,
  isOutputNamed,
  watchUsbPorts,
  connectUsbDmx,
  disconnectUsbDmx,
  isUsbDmxSupported,
  reconnectUsbDmx,
  restoreMidi,
  onMidiStatusChange,
  enableMidi,
  isMidiEnabled,
  midiAskedFor,
  onMidiInput,
  type MidiControl,
  onUsbStatusChange,
  restoreLibraryFixtures,
  getSimFixtures,
  mixedLight,
  findFixtureDef,
  getScreens,
  readScreen,
  type ScreenPanel,
  clearDefs,
  controlWritten,
  getControls,
  getControlValue,
  getQueryFailures,
  getQueryFailureGeneration,
  type QueryFailure,
  type SimFixture,
} from '@gobo/core';

import { createEditor } from './editor.js';
import { paragraphAt, type Hunk } from './splice.js';
import { keepOffline } from './offline.js';
import { getRig, readRig, RIG_KEY, withRig } from './rig.js';
import { mountRigBox } from './rig-box.js';
import { type RecentScene, ago, RECENT_KEY, recentName, RecentScenes } from './recent-scenes.js';
import { keepsNothing, RunSession } from './run-session.js';
import { fileKey, isHeldRunKey, isMetaStop, runKey, tempoKey } from './run-keys.js';
import { showPending } from './pending-marks.js';
import { showErrorLine } from './error-mark.js';
import type { EditorView } from '@codemirror/view';
import { Transaction, type ChangeSet, type Text } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import {
  BUFFER_KEY,
  loadBuffer, saveBuffer, saveExample,
  isUnsavedSinceFileSave, markSavedToFile,
  listLegacyScenes, legacyNoticeDismissed, dismissLegacyNotice,
} from './buffer.js';
import { BufferSaver } from './buffer-saver.js';
import { placeScene, readArrival } from './scene-arrival.js';
import { ask } from './ask.js';
import { hasCmdKey, isHandheld } from './platform.js';
import { createBoxUniverse, hasMoreRight, shownUniverse, stripUniverses } from './level-strip.js';
import { DeliveryStatus } from './delivery-status.js';
import { firstVisitLine, isTouchOnly, readyHint, runKeys as keysToRun, stopKeys } from './hints.js';
import { endFirstVisit, isFirstVisit, noteVisit } from './first-visit.js';
import {
  DEFAULT_SCENE_NAME, downloadScene, openSceneFile, readDroppedScene, saveSceneFile, sceneFilename, sceneTitle,
  type OpenedScene, type SavedScene, type WrittenFile,
} from './scene-file.js';
import { fateOfRunning, landedLine, planLoad, type RigNow, type SceneSource } from './scene-loading.js';
import { mountPanel, PANEL_OPEN_EVENT, type PanelHost } from './panel.js';
import {
  BLOCKED_BY_BROWSER,
  browserBlocksConnector,
  getLocalAccess,
  onLocalAccessChange,
  servedLocally,
  watchLocalAccess,
} from './browser-access.js';
import { browserName, reportUrl, routeName, systemName, type Environment } from './report.js';
import {
  encodeShareLink, decodeShareFromLocation, clearShareFromLocation, hasSharePayload,
  isOwnHash, writeOwnHash,
} from './share.js';
import { EXAMPLES, exampleWithCode, getExample, type Example } from './examples.js';
import { initVisualizer, updateVisualizer } from './visualizer.js';
import {
  DOCS_TOPIC_EVENT, OPEN_PANEL_EVENT, docsTarget, renderDocs, renderScenes, wireRows, type SceneAction,
} from './docs.js';
import { mountPanelSearch, type Place } from './panel-search.js';
import { applyFont } from './fonts.js';
import { drawDark, onSliderLetGo, refreshViz } from './inline-viz.js';
import { sliderNumberAt, sliderText } from './slider-write.js';
import { mountLibraryPanel } from './library.js';
import { lightsFor } from './light-library.js';
import { isFixtureFileName } from './fixture-files.js';
import { registerPublicFixtures } from './public-fixtures.js';
import { formatEditor } from './formatter.js';
import { getSettings, mountSettingsPanel, onSettingsChange, type PanelSide } from './settings.js';
import type { EditorPrefs } from './editor.js';
import { captureConsole, mountConsolePanel } from './console-log.js';
import { tagLocations } from './mini-locations.js';
import { applyTheme } from './themes.js';
import { locateSyntaxError } from './syntax-line.js';
import { lightNamesByAddress } from './declared-lights.js';
import { mountAppUpdate } from './app-update.js';
import { patchInsertLine } from './patch-builder.js';
import { planTry } from './try-example.js';
import {
  mountOutputsPanel,
  connectionSummary,
  needsConnectorUnlock,
  blockedOutputMessage,
  appFor,
  DOWNLOAD_PAGE,
  connectorDownloadUrl,
  hasSeenConnector,
  rememberConnector,
  currentOutputId,
  isDesktopBuild,
  OUTPUTS,
} from './outputs.js';
import { describeLinks, runningStatus, type Links, type OutputState } from './output-status.js';
import { readBpm, showBpm, tappedBpm } from './tempo.js';
import { keepAwake } from './wake-lock.js';
import { keepPace } from './keep-pace.js';
import { controlCall, fits, learnSpot } from './midi-learn.js';
import { beforeLeaving, startUsage, usage } from './usage-live.js';
import { noteFailedRun, noteRun, noteSettings, OutputWatch, searchNote, whenIdle, type RunKind } from './usage-scene.js';
import { breakage } from './usage-words.js';

// First, so a failure during start-up is already in the log panel when
// someone opens it.
captureConsole();

// The engine only notes which source ranges are live when something is going
// to draw them, and the editor is that something.
setLocationCollection(true);

// Apply the persisted theme before the editor mounts and before any
// CSS-variable-dependent code runs, so the page does not flash the default
// ember palette while the editor constructs.
applyTheme(getSettings().theme, { black: getSettings().blackBackground });

/**
 * Editor type size, as a variable the stylesheet reads.
 *
 * Set on the document rather than the editor, so the gutter, the inline
 * widgets and the tooltips scale with the code.
 */
function applyFontSize(px: number): void {
  document.documentElement.style.setProperty('--editor-font-size', `${px}px`);
}
applyFontSize(getSettings().fontSize);
applyFont(getSettings().font);

/** Which edge the panel opens from. The stylesheet does the rest. */
function applyPanelSide(side: PanelSide): void {
  document.documentElement.dataset.panel = side;
}
applyPanelSide(getSettings().panelSide);

/**
 * Turn every transition and animation in the app off, or back on.
 *
 * One class on <html> rather than a rule per component, so components added
 * later are covered too.
 */
function applyAnimations(on: boolean): void {
  document.documentElement.classList.toggle('no-animations', !on);
}
applyAnimations(getSettings().animations);

// ─── DOM refs ────────────────────────────────────────────────────────────────

const editorEl = document.getElementById('editor')!;
const editorWrapEl = document.querySelector('.editor-wrap') as HTMLElement;
const visualizerEl = document.getElementById('visualizer') as HTMLCanvasElement;
const visualizerLabelEl = document.getElementById('visualizer-label') as HTMLElement;
const evalStatusEl = document.getElementById('eval-status')!;
const bpmValEl = document.getElementById('bpm-val') as HTMLElement;
const bpmLabelEl = document.getElementById('bpm-label') as HTMLElement;
const bpmTapEl = document.getElementById('bpm-tap') as HTMLButtonElement;
const bpmHalveEl = document.getElementById('bpm-halve') as HTMLButtonElement;
const bpmDoubleEl = document.getElementById('bpm-double') as HTMLButtonElement;
const bpmResyncEl = document.getElementById('bpm-resync') as HTMLButtonElement;
const cycleFillEl = document.getElementById('cycle-fill')!;
const wsDotEl = document.getElementById('ws-dot')!;
const wsLabelEl = document.getElementById('ws-label')!;
const wsLockEl = document.getElementById('ws-lock') as HTMLElement;
const outputStatusEl = document.getElementById('output-status') as HTMLButtonElement;


// Scene bar: the share button. Copying the code as text is inside the share
// dialog.
//
// There is no save or open. A scene is text, kept in whatever editor you
// already use or passed on as a link. There is no unsaved-changes dot either:
// with no files, it would be lit on every buffer ever typed into.
const sceneShareEl = document.getElementById('scene-share') as HTMLButtonElement;




// One-time notice for scenes saved under the pre-0.3 multi-scene model.
const legacyNoticeEl = document.getElementById('legacy-notice') as HTMLElement;
const legacyListEl = document.getElementById('legacy-list') as HTMLElement;
const legacyCloseEl = document.getElementById('legacy-close') as HTMLButtonElement;
const legacyDismissEl = document.getElementById('legacy-dismiss') as HTMLButtonElement;
const legacyDownloadAllEl = document.getElementById('legacy-download-all') as HTMLButtonElement;

// "You need the connector" banner.
const connectorBannerEl = document.getElementById('connector-banner') as HTMLElement;
const connectorBannerTextEl = document.getElementById('connector-banner-text') as HTMLElement;
const connectorBannerLinkEl = document.getElementById('connector-banner-link') as HTMLAnchorElement;
const connectorBannerDismissEl = document.getElementById('connector-banner-dismiss') as HTMLButtonElement;
const connectorBannerMoreEl = document.getElementById('connector-banner-more') as HTMLButtonElement;

// ─── Eval ────────────────────────────────────────────────────────────────────

/** Counts runs and stops, so a run that waited for the formatter can tell
 *  whether something newer has happened. */
let _runTurn = 0;

/** The pattern engine, loading. It never rejects: a failure is what
 *  isStrudelReady() and the status bar say. */
let _engine: Promise<void> = Promise.resolve();
let _engineSettled = false;

/** My rig as it was at the last run that worked. */
let _rigInUse: string | undefined;

async function runEval(code: string, opts: { format?: boolean; remaining?: Hunk[]; rig?: string } = {}): Promise<boolean> {
  // A cue press or a block run does not wait for the formatter, and must not
  // cancel a whole-file run that is.
  const turn = opts.format === false ? _runTurn : ++_runTurn;
  // Pressed before the pattern engine has loaded, which on a slow machine is
  // easy to do: the run waits for it rather than being refused.
  if (opts.format !== false && !_engineSettled) {
    setStatus('', 'loading · the scene runs in a moment');
    await _engine;
    if (turn !== _runTurn) return false;
    // Only the scene that was there when the key was pressed. One that came in
    // a link meanwhile is for reading first.
    if (editorView.state.doc.toString() !== code) return false;
  }
  // Format-on-run: if the setting is on, reformat the buffer before
  // evaluation. A failure (a syntax error mid-edit, say) falls through to
  // eval, which surfaces a clearer message than prettier's parse trace.
  // Same behaviour as Ctrl+Shift+F.
  let toRun = code;
  if (getSettings().formatOnRun && opts.format !== false) {
    await formatBuffer({ silent: true });
    // Stopped while waiting: the lights must not come back on by themselves.
    // Run again while waiting: that run has the newer text.
    if (turn !== _runTurn) return false;
    // What the editor holds now, which is the formatted text, or the text as
    // it was if formatting failed, or something typed in the meantime.
    toRun = editorView.state.doc.toString();
  }
  // Give the mini-notation strings their document offsets, so the editor can
  // outline whichever token is driving light. It skips anything it is unsure
  // of and leaves that source untouched. See mini-locations.ts.
  const tagged = tagLocations(toRun);

  const rig = opts.rig ?? getRig();
  // A light named by make and model comes out of the library first. Only the
  // first run that names one waits; after that they are all here.
  const lights = lightsFor(`${rig}\n${toRun}`);
  if (lights !== null) {
    setStatus('', 'loading the light library');
    try {
      await lights;
    } catch (err) {
      console.warn(`[gobo] ${(err as Error).message}`);
      usage.problem('library');
    }
    if (turn !== _runTurn) return false;
  }
  const kind: RunKind = opts.remaining ? 'block' : opts.rig !== undefined ? 'cue'
    : session.source === null || session.replaced ? 'new' : session.source === toRun ? 'same' : 'edited';
  // A loop that never ends freezes the page here, and the save that was waiting
  // for a pause in the typing would never come.
  if (getSettings().autosave) saver.saveEdits();
  let result = evalCode(tagged.code, { rig });
  // If the tagged copy fails but the original runs, the tagging is at fault:
  // drop the outlines and keep the scene. The retry runs once, on the
  // untouched source, and only when tagging rewrote something.
  if (!result.success && tagged.tagged > 0) {
    const plain = evalCode(toRun, { rig });
    if (plain.success) {
      console.warn(
        '[gobo] the inline decorations were dropped for this scene: tagging its mini() and '
        + `viz calls produced code that would not run (${result.error ?? 'unknown error'}). `
        + 'The scene itself ran.',
      );
    }
    // Either way the untagged run is the one to report: its error quotes the
    // scene as it was typed.
    result = plain;
  }
  if (result.success) {
    showErrorLine(editorView, null);
    // A scene that ran is kept in the address bar. See
    // rememberSceneInAddressBar.
    _rigInUse = rig;
    rememberSceneInAddressBar(toRun, rig);
    // What is on the rig now, and what the editor holds that is not. A block
    // run says what it left behind.
    if (opts.remaining) session.ranSplice(toRun, opts.remaining);
    else session.ran(toRun, editorView.state.doc.toString());
    _replaced = session.replaced;
    // Live again, so the next stop is a first stop and honours the setting.
    _stoppedAlready = false;
    refreshPendingMarks();
    // The scene may have picked a different output, so the connection light,
    // the lock badge and the outputs panel are resolved again before anything
    // is reported about this run.
    refreshOutputIndicator();
    const out = describeOutput();
    // A run can succeed and still have something to report: a dimmer it
    // raised, a channel two looks both set. The bar shows a short mark for it,
    // short enough to keep the output name on the line, and the log has the
    // full text.
    // A DMX line carries one universe, so a USB box gets only one. A scene
    // that names a second universe would lose that half of its output without
    // a word, so undeliveredUniverseNote() reports it in the same mark.
    _runNote = [result.warning ?? null, undeliveredUniverseNote()]
      .filter((n) => n !== null).join(' ') || null;
    showRunning();
    if (out && !out.delivered) showConnectorBanner(out.short);
    else if (out) setConnectorBannerOpen(false);
    if (!isRunning()) start();
    flashRun();
    // Rebuild inline editor visualizations to reflect any .viz() calls
    // in the new code. Widgets animate from the live universe buffer; this
    // call only (re)places them in the editor at the right lines. The
    // inlineViz setting opts out for big scenes or screen recordings.
    refreshInlineViz();
    // Rebuild the sim panel: one fixture-unit per SimFixture registered by
    // the new code.
    endFirstVisit();
    rebuildSimPanel();
    rebuildCueBar();
    rebuildScreens();
    refreshVisualizerLabel();
    // Refresh the library panel: a new defineFixture call may have added or
    // replaced a custom fixture that the user can now save.
    _refreshLibraryAfterEval();
    // Whatever the autosave setting, so the saved buffer is never older than
    // the scene in the address bar. Last, so that if the browser refuses, the
    // status line saying so is the one left up.
    saver.saveEdits();
    recent.keep(editorView.state.doc.toString(), true);
    showRecent();
    turnOnMidiIfUsed(true);
    whenIdle(() => noteRun(usage, { kind, code: toRun, theme: getSettings().theme, rig: rig.trim() !== '' }));
    // Armed now, not at the next look: closing can follow a run within the second.
    watchForClosing();
    return true;
  } else {
    // A scene that does not parse never ran, so it has no line from the
    // stack. The editor's parser finds one.
    // A block or cue run compiles something other than the editor holds, so its
    // line number is looked up before anyone reads it.
    const compiled = opts.remaining ? new RunSession() : session;
    if (opts.remaining) compiled.ranSplice(toRun, opts.remaining);
    const elsewhere = toRun === compiled.source && toRun !== editorView.state.doc.toString();
    const message = locateSyntaxError(result.error ?? 'unknown error', toRun)
      .replace(/^line (\d+):/, (whole, line: string) => {
        if (!elsewhere) return whole;
        const here = compiled.lineToBuffer(Number(line), editorView.state.doc);
        // A look picked from the last scene while another is in the editor.
        // The line is not on screen, so none is marked.
        return here === null ? `in the scene that is running, ${whole}` : `line ${here}:`;
      });
    // midi() with nothing in it stops the run, and the fader that is about to
    // fill it in has to be heard.
    turnOnMidiIfUsed(false);
    // The bar is one line and clips, and the useful part of an error (the line
    // number, the suggested rename, the channel name) is usually at the end.
    // The console copy lands in the log panel in full, with a timestamp.
    console.error(`[gobo] ${message}`);
    setStatus('error', message);
    showErrorLine(editorView, message);
    whenIdle(() => noteFailedRun(usage, kind, message, result.unread === true));
    return false;
  }
}

/**
 * A brief flash across the editor when a run lands.
 *
 * The status bar reports the run too, but it sits at the bottom of the window
 * while the eyes are on the code. Strudel flashes for the same reason.
 *
 * Restarted on every run, so two runs a beat apart read as two flashes. Reflow
 * is forced between the two class writes so the browser cannot coalesce them
 * into a no-op.
 */
let _flashTimer: ReturnType<typeof setTimeout> | null = null;
function flashRun(): void {
  if (!getSettings().flashOnRun) return;
  if (_flashTimer) clearTimeout(_flashTimer);
  editorWrapEl.classList.remove('run-flash');
  void editorWrapEl.offsetWidth;
  editorWrapEl.classList.add('run-flash');
  _flashTimer = setTimeout(() => {
    editorWrapEl.classList.remove('run-flash');
    _flashTimer = null;
  }, 180);
}

/** Put the running scene's sliders, swatches and meters at its lines. */
function refreshInlineViz(): void {
  refreshViz(editorView, { disabled: !getSettings().inlineViz, running: session });
}

/** What runs the whole scene, for a hint. The "block on ctrl+enter" setting
 *  moves it to the shifted chord. */
function runKeys(): string {
  return keysToRun(isTouchOnly(), getSettings().blockEval);
}

/**
 * Whether the rig was already stopped when the last stop arrived.
 *
 * The second press of the panic key always blacks out, whatever the stop
 * action is set to. "freeze last frame" lets you stop the code at a gig
 * without blacking the stage, but then no other key clears the rig: the
 * scheduler is stopped, so nothing rewrites the buffers, and hush() needs a
 * scene to run to reach it.
 */
let _stoppedAlready = false;

function runStop(): void {
  _runTurn++;
  if (isRunning()) usage.count('use', 'stop');
  // Under 'freeze', pressing stop again is the blackout. Read before stop().
  const panic = _stoppedAlready || getSettings().stopAction === 'blackout';
  stop();
  // Stop-action setting decides whether to also zero the universe buffers.
  // 'blackout' wipes, but for where the heads point; 'freeze' leaves the last
  // frame on outputs so the rig holds its state until the next eval.
  //
  // The zeroing lives here rather than in clearDefs() so that an eval cannot
  // black the rig out as a side effect of clearing defs. clearDefs() stops
  // anything from being redriven, darkenUniverses() darkens the buffers now
  // (the scheduler tick that would rewrite them is stopped), and
  // sendBlackout() sends that, every time, in case the last one was lost.
  if (panic) {
    clearDefs();
    darkenUniverses();
    sendBlackout();
    // Also while the box is unplugged, so that it comes back dark.
    sendToUsb();
    updateVisualizer(getUniverseSnapshot(visualizedUniverse()));
    drawDark();
  }
  _stoppedAlready = true;
  // The blackout hint shows only while the rig is holding a frame.

  setStatus('', panic
    ? `stopped · ${runKeys()} to run`
    : `stopped, rig holding · ${stopKeys()} again to black out`);
}

// What is currently on the status bar. setStatus() is the only writer of
// evalStatusEl, so these mirror what is on screen. The tick loop compares
// against them to notice when an unrelated message has replaced a warning
// that is still true.
let _statusKind: '' | 'ok' | 'error' = '';
let _statusMsg = '';
let _statusAtMs = 0;

/** The state of every output link, for the status line. */
function outputLinks(): Links {
  const url = getDirectUrl();
  return {
    td: url === null ? null : { url, connected: isDirectConnected() },
    connector: getOutputConfig(),
    networks: getConnectorNetworks(),
    problems: getConnectorProblems(),
    held: getHeldUniverses(),
    universes: getActiveUniverses().filter((u) => u !== SCREEN_UNIVERSE),
    named: isOutputNamed(),
    runKeys: runKeys(),
    usb: { connected: isUsbConnected(), named: isUsbNamed(), lost: isUsbLost() },
  };
}

function describeOutput(): OutputState | null {
  return describeLinks(outputLinks());
}

/** What the last run had to say, kept so that a connection changing later does
 *  not take it off the bar. */
let _runNote: string | null = null;

/** Whether what the bar says about the output may be replaced, and by what. */
const _delivery = new DeliveryStatus();

/** The status line of the running scene, which may not be the one on screen. */
function runningLine(): ReturnType<typeof runningStatus> {
  return runningStatus(outputLinks(), _runNote, undeliveredHint(), session.replaced ? runKeys() : null);
}

/** Write the status line of a running scene. */
function showRunning(): void {
  const { kind, msg, full } = runningLine();
  setStatus(kind, msg, full);
  _delivery.wrote(msg);
}

/** Write it if it says something new and there is no error waiting to be read. */
function refreshRunningLine(): void {
  if (!isRunning()) return;
  if (_delivery.shouldWrite(runningLine().msg, { kind: _statusKind, msg: _statusMsg })) showRunning();
}

/** How long another message has the bar before the line about the last scene
 *  takes it back: long enough to read one. */
const LAST_SCENE_RECLAIM_MS = 4000;

/**
 * While the lights are a scene that is not in the editor, the bar is the only
 * thing that says so, and a "saved" or a "resynced" must not take that away
 * for good. An error stays until something is done about it.
 */
function reclaimRunningLine(): void {
  if (!_replaced || _statusKind === 'error' || !isRunning()) return;
  if (_delivery.owns({ kind: _statusKind, msg: _statusMsg })) return;
  if (performance.now() - _statusAtMs >= LAST_SCENE_RECLAIM_MS) showRunning();
}

function setStatus(kind: '' | 'ok' | 'error', msg: string, full?: string): void {
  // Errors are marked with × in the text as well as the colour. The two status
  // colours, --sage #7a8c6e and --error #cb6e6e, are the same brightness, which
  // is all that is left of them for somebody who does not see red from green,
  // and people read this bar at a glance in a dark room. Ok messages carry a ✓.
  //
  // _statusMsg keeps the unmarked text, because the tick loop compares it
  // against the pattern-failure warning to know whether that warning is still
  // the thing on the bar.
  evalStatusEl.textContent = kind === 'error' && !msg.startsWith('×') ? `× ${msg}` : msg;
  evalStatusEl.className = kind;
  // `full` is everything this run had to say, when that does not fit. An
  // error always has it: the bar is one line and clips, and the useful part of
  // an error (the line number, the suggested rename, the channel named) is
  // usually at the end. A successful run has it when it produced a warning.
  //
  // Appending it to the message would be clipped too, so it goes in the
  // element's title, where hovering shows it, and the bar becomes a way into
  // the log, which keeps it in full with a timestamp.
  const detail = full ?? (kind === 'error' ? msg : '');
  evalStatusEl.title = detail === '' ? '' : `${detail}\n\n(click to open the log)`;
  evalStatusEl.classList.toggle('clickable', detail !== '');
  _statusKind = kind;
  _statusMsg = msg;
  _statusAtMs = performance.now();
}

/**
 * Format the current editor buffer via Prettier. See formatEditor() for what
 * happens to text typed while it works.
 *
 * Returns the formatted string if changes were applied, or null if no change
 * was needed or the format failed. `silent: true` is a run waiting on the
 * result: it suppresses status-bar updates so format-on-run doesn't overwrite
 * the imminent eval status, and leaves a buffer that has moved on alone.
 */
async function formatBuffer(opts: { silent?: boolean } = {}): Promise<string | null> {
  if (!opts.silent) setStatus('', 'formatting…');
  try {
    const outcome = await formatEditor(editorView, { once: opts.silent });
    if (!opts.silent) setStatus('ok', outcome === 'unchanged' ? 'already formatted' : 'formatted');
    return outcome === 'formatted' ? editorView.state.doc.toString() : null;
  } catch (err) {
    if (!opts.silent) {
      const msg = (err as Error).message ?? 'format failed';
      setStatus('error', `format error: ${msg.split('\n')[0]}`);
    }
    return null;
  }
}

/** Manual Ctrl+Shift+F handler. Surfaces format errors and "already
 *  formatted" in the status bar. */
async function handleFormat(): Promise<void> {
  usage.count('use', 'format');
  await formatBuffer();
}

document.addEventListener('keydown', (e) => {
  // Alt+1..9 picks a cue, so a performer can switch looks without looking at
  // the keyboard. Alt rather than a bare digit because a bare digit is a
  // number you are typing into a scene, and alt+digit is not bound to anything
  // in the editor. preventDefault matters on macOS, where alt+1 would
  // otherwise insert a character.
  //
  // On a US Mac, option+1 types ¡, so `key` is never "1" there. Those nine
  // characters are read as their digits. Other layouts are left alone: on a
  // German, Nordic or French Mac, option+5 to 9 type [ ] { } |, which a scene
  // needs, and taking the physical key would stop anyone typing a brace.
  const US_MAC_OPTION_DIGITS = '¡™£¢∞§¶•ª';
  const macDigit = US_MAC_OPTION_DIGITS.indexOf(e.key);
  const cueDigit = /^[1-9]$/.test(e.key) ? e.key : macDigit >= 0 ? String(macDigit + 1) : null;
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && cueDigit !== null) {
    e.preventDefault();
    if (!e.repeat) selectCueIndex(Number(cueDigit));
    return;
  }
  // Handled wherever focus is, and before the browser offers to save the web
  // page or opens the file in place of it.
  const file = fileKey(e, hasCmdKey());
  if (file !== null) {
    e.preventDefault();
    if (e.repeat) return;
    if (file === 'save') void handleSaveFile();
    else void handleOpenFile();
    return;
  }
  // Ctrl+Shift+F formats the current buffer via prettier (lazy-loaded).
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'f' || e.key === 'F')) {
    e.preventDefault();
    handleFormat();
    return;
  }
});

// ─── Editor + working buffer ────────────────────────────────────────────────
// One document, autosaved to the browser so a refresh or a crash does not lose
// work. The copies that outlive the browser are files and share links.

noteVisit();
const boot = loadBuffer();

/**
 * Whether the buffer holds edits that have never been written to a file.
 *
 * The "replace your work?" prompts consult this rather than localStorage. It
 * stays correct when autosave is off, where the persisted copy is stale and
 * would under-report unsaved work, and reading it costs nothing, so the guard
 * can run on every buffer-replacing action.
 *
 * Seeded from the persisted state, which is accurate at boot: the previous
 * session's last write is the buffer we just loaded.
 */
let _dirtySinceFileSave = isUnsavedSinceFileSave();

/** When the buffer is written to the browser, and by which tab. */
const saver = new BufferSaver({
  write: saveBuffer,
  read: () => editorView.state.doc.toString(),
  onFailing: () => {
    usage.problem('storage');
    console.error('[gobo] this browser refused to store the scene: its storage is full or switched off for this site');
    setStatus('error', isTouchOnly()
      ? 'this browser is not saving your scene · use share to keep a copy'
      : 'this browser is not saving your scene · ctrl+s saves it to a file');
  },
});

/**
 * The source on the rig and the edits made since, which is what
 * Ctrl+Shift+Enter splices. See run-session.ts, and splice.ts for why the unit
 * is the edit rather than the syntactic block.
 */
const session = new RunSession();

/** Whether the editor holds a scene other than the one running, as of the last
 *  edit or run. Kept so the status line is written when that changes, and for
 *  the clock to read without working it out. */
let _replaced = false;

/**
 * What the scene in the editor is called as a file, and the file once it has
 * been saved to one. Not shown, because the scene has no name on screen.
 *
 * A new object for every scene that lands, so that a save which was waiting on
 * its dialog can tell whether its scene is still the one in the editor. The
 * file must never be handed to the next one, which would be saved over it.
 */
let _home: { name: string; file: WrittenFile | null } = { name: DEFAULT_SCENE_NAME, file: null };

/** The scenes that were in the editor before this one. See recent-scenes.ts. */
const recent = new RecentScenes(
  {
    read: () => { try { return localStorage.getItem(RECENT_KEY); } catch { return null; } },
    write: (value) => { try { localStorage.setItem(RECENT_KEY, value); return true; } catch { return false; } },
  },
  (code) => exampleWithCode(code) !== undefined,
);
recent.landed(boot.code);

function lineCount(code: string): string {
  const n = code.split('\n').length;
  return `${n} line${n === 1 ? '' : 's'}`;
}

/** Fill in the list on the scenes page. It is redrawn as the panel opens, so
 *  there is nothing to do while it is shut. */
function showRecent(): void {
  if (!_panel?.isOpen('scenes')) return;
  const rows = [...recent.list(), ...(_forgotten ? [_forgotten] : [])].sort((a, b) => b.at - a.at);
  scenesPanel.showRecent(rows.map((s) => ({
    id: s.id,
    name: recentName(s.code),
    about: `${ago(s.at, Date.now())} · ${lineCount(s.code)}`,
    gone: s === _forgotten,
  })));
}

/** The scene last taken off the list, for as long as the page is open: the ×
 *  sits beside "open", and a scene in the list may be nowhere else. */
let _forgotten: RecentScene | null = null;

/** Name the browser tab after the scene, so two of them can be told apart. */
function showTitle(code: string): void {
  const title = sceneTitle(code);
  const shown = title === '' ? 'gobo' : `${title} · gobo`;
  if (document.title !== shown) document.title = shown;
}

/**
 * Show which lines are not in the source that is running.
 *
 * Called after every edit and every run, so the marks track the difference
 * between the buffer and the rig rather than a snapshot of it.
 */
function refreshPendingMarks(): void {
  showPending(editorView, session.hunks().map((h) => [h.fromB, h.toB] as [number, number]));
}

function onEditorChange(code: string, changes: ChangeSet, before: Text): void {
  showTitle(code);
  // A paste over everything and an undo of a load are other scenes too, and
  // the next save must not write them over the last one's file. replaceBuffer()
  // gives a scene it loads its own name after this.
  if (keepsNothing(changes)) {
    _home = { name: DEFAULT_SCENE_NAME, file: null };
    recent.keep(before.toString());
    recent.landed(code);
    showRecent();
  }
  // A slider's own number is in the running source already.
  if (!_writingSlider) session.edited(changes, code);
  refreshPendingMarks();
  if (session.replaced !== _replaced) {
    _replaced = !_replaced;
    refreshRunningLine();
    // The running scene is back in the editor. Its sliders and swatches went
    // with its text.
    if (!_replaced) refreshInlineViz();
  }
  // Any edit differs from the last file, so the flag flips immediately
  // rather than waiting out the debounce.
  _dirtySinceFileSave = true;
  // Autosave can be disabled in settings; the browser copy then waits for the
  // next run or for the page to close. Read per edit, so switching it back on
  // takes effect from the next keystroke.
  saver.edited(getSettings().autosave);
}

let _writingSlider = false;

/**
 * Put a slider's position into the code once its handle is let go.
 *
 * Nothing runs, and the line is not marked as waiting to: the light is at that
 * level already. Undo puts the old number back, and the next run takes it.
 */
function writeSlider(name: string, at: number): void {
  const entry = getControls().find((c) => c.name === name);
  const value = getControlValue(name);
  if (entry?.base === undefined || value === null || session.source === null) return;
  // One call that ran several times has several handles and one number.
  if (/#\d+$/.test(name) || getControls().some((c) => c.name.startsWith(`${name}#`))) return;
  const anchor = session.toSource(at);
  const number = anchor === null ? null : sliderNumberAt(session.source, anchor);
  if (anchor === null || number === null) return;
  const text = sliderText(value, entry);
  if (text === session.source.slice(number.from, number.to)) return;
  const changes = session.write(anchor, number.from, number.to, text);
  if (changes === null) return;
  controlWritten(name, Number(text));
  usage.count('use', 'slider');
  _writingSlider = true;
  try {
    editorView.dispatch({
      changes,
      annotations: [Transaction.userEvent.of('input.slider'), isolateHistory.of('full')],
    });
  } finally {
    _writingSlider = false;
  }
}

onSliderLetGo(writeSlider);

/**
 * Run only the edits inside the selection, on top of what is already running.
 *
 * Ctrl+Enter commits the whole buffer: nudge a level in the lit look and the
 * half-written look you were drafting for the next song goes live with it, as
 * long as it parses. This commits only the region you point at. Keeping other
 * looks alive is a separate matter: a whole-document re-run already does
 * that. See splice.ts.
 *
 * What is compiled is always a complete document, so nothing downstream sees a
 * fragment. The engine is untouched by this feature.
 */
async function runBlock(view: EditorView): Promise<void> {
  if (session.source === null) {
    setStatus('', `nothing is running yet · ${runKeys()} runs the whole file first`);
    return;
  }
  // The block would go into a scene it has nothing to do with. An empty one
  // has no text to compare, and everything in the editor would count as edited.
  if (session.replaced || session.source.trim() === '') {
    setStatus('', `none of this scene has run yet · ${runKeys()} runs the whole file first`);
    return;
  }
  const { state } = view;
  const sel = state.selection.main;
  // A selection if there is one, otherwise the run of non-blank lines around
  // the cursor, which matches how a performance file is laid out: one blank
  // line between looks.
  const region = sel.empty
    ? paragraphAt(state.doc.toString().split('\n'), state.doc.lineAt(sel.head).number - 1)
    : { from: sel.from, to: sel.to };

  const spliced = session.splice(region.from, region.to);
  if (spliced === null) {
    setStatus('', `nothing edited there · ${runKeys()} runs the whole file`);
    return;
  }

  // Formatting is skipped: it rewrites the whole document, which would mark
  // every line as edited.
  const ok = await runEval(spliced.source, { format: false, remaining: spliced.remaining });
  if (!ok) return;                                  // the rig is untouched; the edits stay pending
  // An output that is not reached, or a browser that will not save, matters
  // more than which block went out.
  if (_statusKind === 'error') return;
  const left = spliced.remaining.length;
  setStatus('ok', left === 0
    ? `✓ ran that block · ${describeOutput()?.text ?? 'no output chosen'}`
    : `✓ ran that block · ${left} edit${left === 1 ? '' : 's'} elsewhere not running`);
}

/**
 * The editor preferences, pulled out of the settings blob.
 *
 * Read from the same object every time rather than cached, because a toggle
 * has to reach a running editor: the compartments in editor.ts exist so that
 * changing one of these does not rebuild the state and lose the undo history,
 * the folds and the live decorations with it.
 */
function editorPrefs(): EditorPrefs {
  const s = getSettings();
  return {
    lineNumbers: s.lineNumbers,
    activeLine: s.activeLine,
    bracketMatching: s.bracketMatching,
    closeBrackets: s.closeBrackets,
    lineWrapping: s.lineWrapping,
    autocomplete: s.autocomplete,
    hoverHelp: s.hoverHelp,
    eventHighlight: s.eventHighlight,
    multiCursor: s.multiCursor,
    tabIndent: s.tabIndent,
    blockEval: s.blockEval,
  };
}

const goboEditor = createEditor(
  editorEl, runEval, runStop, editorPrefs(), onEditorChange, boot.code,
  (v) => { void runBlock(v); },
  (from, to) => session.rangeToBuffer(from, to),
);
const editorView = goboEditor.view;
showTitle(boot.code);

// Picking a look runs the file again with that one selected.
//
// Which function runs is decided at eval time, so selection cannot be a live
// value the way a fader is. Evaluating is atomic, so a re-run is a clean swap:
// the rig holds the previous look up to the commit, and a scene that throws
// leaves it where it was.
//
// It runs the source already on the rig, not the buffer. This fires from a
// chip, a key and a MIDI button, and none of those means the operator has
// decided their half-typed edits are ready. Running the buffer would let a cue
// press put an unfinished look on stage and reformat the document on the way.
// Falls back to the buffer only before anything has run.
//
// My rig is treated the same: edits to it wait for a run somebody asked for, or
// a press while an address is half typed would move the lights.
onCueChange((_name, previous) => {
  // Stopped, with another scene in the editor since: the look is the old
  // scene's, and running it would light the rig from code nobody can see.
  if (!isRunning() && session.replaced) {
    restoreCue(previous);
    setStatus('', `that look belongs to the last scene · ${runKeys()} runs this one`);
    return;
  }
  void (async (): Promise<void> => {
    const source = session.source ?? editorView.state.doc.toString();
    const ok = await runEval(source, { format: false, rig: _rigInUse });
    // A look that threw is not on the rig (the staged scene was discarded and
    // the previous one is still live), so the selection goes back to match.
    // Otherwise the bar shows what is lit, the selection holds something that
    // never ran, and the next run jumps somewhere nobody asked to go.
    if (!ok) {
      restoreCue(previous);
      rebuildCueBar();
    }
  })();
});


// ── Run and stop keys, bound at the document ─────────────────────────────────
//
// Run and stop work wherever focus is. The status bar promises them
// unconditionally and the app opens with focus on the body, so keys bound only
// in the editor's keymap would do nothing until the user clicked the code.
//
// Stop matters most. Opening the docs or the library mid-show moves focus out
// of the editor, and the panic stop still has to reach the rig. editor.ts notes
// that performers asked for a stop that does not depend on the easy-to-miss
// period key; one that depends on where the caret is would be worse.
//
// Bound in the capture phase, and this listener calls stopPropagation, so
// anything it handles never reaches the editor's own keymap. That is why the
// focus checks below matter.
document.addEventListener('keydown', (e) => {
  // A held key is one press. Before the check below, so a repeat does not
  // reach the editor's keymap either.
  if (isHeldRunKey(e)) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  const chord = runKey(e);
  if (chord === null) return;

  if (chord === 'run') {
    // Inside the editor, its keymap owns both Enter chords, including the
    // swap the "block on ctrl+enter" setting makes. Handling them here
    // as well would leave the editor's bindings unreachable, and the setting
    // would change nothing.
    // Only the editor's own text: an inline slider or swatch sits inside the
    // editor but CodeMirror ignores keys from widgets, so "drag a fader, then
    // run" has to be handled here or it does nothing. The find bar is in there
    // too, and would take the chord for a plain Enter and replace a match.
    const active = document.activeElement;
    if (active?.closest('.cm-content') && !active.closest('.gobo-slider, .gobo-picker')) return;
    e.preventDefault();
    e.stopPropagation();
    // Outside the editor there is no caret to watch, but the editor's own
    // selection is still where it was left, so the block gesture still has a
    // region to take. The setting swaps which chord means which, the same way
    // it does inside.
    if (getSettings().blockEval !== e.shiftKey) void runBlock(editorView);
    else void runEval(editorView.state.doc.toString());
    return;
  }

  e.preventDefault();
  e.stopPropagation();
  runStop();
}, true);

// A tab closed or hidden inside the debounce window would lose the last
// half-second of typing. pagehide fires on close, navigation and mobile
// app-switching, where beforeunload is unreliable and blocks the
// back/forward cache.
window.addEventListener('pagehide', () => {
  // With autosave off too. Off means "do not write on every keystroke", and
  // closing the page is the last chance to keep the work.
  saver.saveEdits();
  recent.keep(editorView.state.doc.toString());
  blackoutOnTheWayOut();
});

// Fires only in the other tabs of this browser, never in the one that wrote.
window.addEventListener('storage', (e) => {
  if (e.key === RECENT_KEY) showRecent();
  if (e.key === RIG_KEY) {
    readRig();
    rigBox.refresh();
  }
  if (e.key !== BUFFER_KEY || e.newValue === null || !saver.otherTabSaved(e.newValue)) return;
  if (_statusKind === 'error') return;
  setStatus('', 'another tab has saved a different scene · a refresh here would load that one');
});

/**
 * Darken the outputs the connector cannot darken for us.
 *
 * When the page goes away while driving artnet, sacn or osc, the connector
 * notices its last client leave and blacks out by itself (bridge/index.ts
 * calls blackoutAll('app disconnected')). usb() and td() never go through it:
 * one writes the serial port straight from the page and the other holds its own
 * socket to TouchDesigner. A DMX interface does not stop when its host does:
 * an Enttec Pro keeps re-transmitting the last frame it was handed. Without
 * this, closing the tab mid-show would leave the rig lit on whatever was up,
 * with nothing running that could change it.
 *
 * Done whatever the stop-action setting says. 'freeze' is a choice about what
 * `stop` means, made by someone still at the keyboard; this is the case where
 * nobody is. The connector does the same on the other three outputs.
 *
 * Best effort: pagehide gives no guarantee an async serial write lands. The
 * frame it sends is the same one .off() sends.
 */
function blackoutOnTheWayOut(): void {
  if (!isUsbConnected() && !isDirectConnected()) return;
  darkenUniverses();
  sendBlackout();
  if (isUsbConnected()) sendToUsb();
}

/** Send the interface its universe as it stands. */
function sendToUsb(): void {
  const universe = usbUniverse();
  sendUsbDmx(getUniverseBuffer(universe), getAimChannels(universe));
}

// ─── Visualizer ──────────────────────────────────────────────────────────────

/** The universe picked on the level strip, or null to follow the scene. */
let _pickedUniverse: number | null = null;

/** Every universe the strip can show. Screen lights are left out: they render
 *  themselves as panels, and nobody patched a fixture to their universe. */
function offeredUniverses(): number[] {
  return stripUniverses(
    getActiveUniverses(),
    getSimFixtures().map((f) => f.universe),
    SCREEN_UNIVERSE,
  );
}

/** Which universe the 512-channel level strip shows. See level-strip.ts. */
function visualizedUniverse(): number {
  return shownUniverse(offeredUniverses(), _pickedUniverse);
}

/**
 * Which universe the USB interface is fed.
 *
 * A DMX line carries one universe, so one of them has to be chosen: the lowest
 * the scene drives, or the one usb(n) names. Looking at another universe on
 * the level strip does not move it, since that would change the lights.
 *
 * Every call defaults to universe 0, so a scene reaches two universes only by
 * naming one, and a run that does says which are not being sent.
 */
function usbUniverse(): number {
  const active = getActiveUniverses().filter((u) => u !== SCREEN_UNIVERSE);
  const box = boxUniverse(active);
  return getUsbUniverse() ?? box;
}

const boxUniverse = createBoxUniverse();

/**
 * What a single-universe output cannot carry, or null.
 *
 * Only USB today: the connector paths send every universe, so nothing is lost
 * on them. The note names the universes by number and gives the cause,
 * because someone chasing a light that will not come up is not thinking in
 * universes.
 */
function undeliveredUniverseNote(): string | null {
  if (!isUsbConnected()) return null;
  const sent = usbUniverse();
  const dropped = getActiveUniverses().filter((u) => u !== SCREEN_UNIVERSE && u !== sent);
  if (dropped.length === 0) return null;
  return (
    `the usb interface carries one universe and is sending ${sent}, so universe `
    + `${dropped.join(' and ')} ${dropped.length === 1 ? 'is' : 'are'} not reaching it. `
    + 'Every call defaults to universe 0, so something in the scene is naming '
    + 'another one. Give them all one universe, or set the interface to the one '
    + 'you want with usb(n).'
  );
}

/** What the label was last built from, so the timer can leave it alone. */
let _labelFor = '';

/** Name the universe on the strip, with one button each when there are more. */
function refreshVisualizerLabel(): void {
  const offered = offeredUniverses();
  const shown = visualizedUniverse();
  const key = `${shown}:${offered.join()}`;
  if (key === _labelFor) return;
  _labelFor = key;
  visualizerEl.setAttribute('aria-label', `levels of the 512 channels of universe ${shown}`);
  visualizerLabelEl.textContent = offered.length > 1 ? 'universe' : `universe ${shown}`;
  if (offered.length <= 1) return;
  for (const u of offered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'viz-strip-universe';
    btn.textContent = String(u);
    btn.title = `show the levels of universe ${u}`;
    btn.setAttribute('aria-label', `universe ${u}`);
    btn.setAttribute('aria-pressed', String(u === shown));
    btn.addEventListener('click', () => {
      _pickedUniverse = u;
      refreshVisualizerLabel();
      // The buttons were just rebuilt, so the one pressed is gone.
      visualizerLabelEl.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
      updateVisualizer(getUniverseSnapshot(u));
    });
    visualizerLabelEl.append(' ', btn);
  }
}

initVisualizer(visualizerEl);

// ─── Scheduler tick ──────────────────────────────────────────────────────────

// Cap DMX output rate so 120/144/240 Hz displays don't flood a USB DMX node or
// a WiFi link. Configurable via settings.sendRate: default 40 Hz, just under
// what DMX itself carries, lower for wireless rigs. Read fresh each tick so it
// can change live without re-evaluating.
const _sendPacer = new SendPacer();

// Patterns run user code on every query, so a scene can start throwing long
// after evalCode() reported success. tick() contains that: the offending
// channel reads 0 and the frame still ships. Without a warning the bar would
// go on showing a green "✓ running" over a partly-dark rig.
//
// Polled rather than subscribed: one integer compare per frame, no callback
// re-entering the tick loop, and the snapshot is built only when the set of
// failing channels changes.
let _lastQueryFailureGen = getQueryFailureGeneration();

// The warning the bar should be carrying while channels are still failing, or
// null when nothing is failing.
//
// The core generation moves only when a new channel starts failing or the set
// is reset, so writing the warning once at that moment is not enough to keep
// it: any unrelated setStatus (a format, say) erases it, and with the
// failing set unchanged the generation never moves again. Holding the message
// here makes the warning a state rather than an event, so the tick loop can
// put it back once something else takes the bar.
let _queryFailureMsg: string | null = null;

// How long an unrelated message stays readable before the warning takes the bar
// back. Reclaiming on the next frame would flash a confirmation for ~16ms and
// make it look like the action failed. Waiting much longer leaves a dark
// channel unreported for most of a song. 1.5s is long enough to read a
// confirmation.
const QUERY_FAILURE_RECLAIM_MS = 1500;

function formatQueryFailures(failures: QueryFailure[]): string {
  const first = failures[0];
  const rest = failures.length - 1;
  const more = rest > 0 ? ` (+${rest} more channel${rest > 1 ? 's' : ''})` : '';
  // First line only: a pattern throwing a stack trace would blow out the top
  // bar. The console has the full error.
  const msg = first.message.split('\n')[0];
  return `pattern error · uni ${first.universe} ch ${first.channel} dark${more} · ${msg}`;
}

onTick((cyclePos, _delta) => {
  // 1. Resolve patterns → DMX channel values
  tick(cyclePos);
  showPlayingLook(cyclePos);

  // 2. Surface any channel whose pattern threw during that resolve, and keep
  //    it surfaced for as long as it is true. One integer compare per frame in
  //    the steady state, plus two string compares and a clock read on frames
  //    where a warning is live but overwritten. The DOM is written only when
  //    the failure set changes or the warning is reclaimed, never once per
  //    tick.
  const failureGen = getQueryFailureGeneration();
  if (failureGen !== _lastQueryFailureGen) {
    _lastQueryFailureGen = failureGen;
    const failures = getQueryFailures();
    // An empty set means the generation moved because the live scene was
    // replaced or dropped (re-eval, clearDefs). The failing defs are gone, so
    // the warning goes with them and runEval() keeps the status it just set.
    _queryFailureMsg = failures.length > 0 ? formatQueryFailures(failures) : null;
    if (_queryFailureMsg !== null) setStatus('error', _queryFailureMsg);
  } else if (
    _queryFailureMsg !== null
    && _statusMsg !== _queryFailureMsg
    && (_statusKind !== 'error' || _delivery.owns({ kind: _statusKind, msg: _statusMsg }))
    && performance.now() - _statusAtMs >= QUERY_FAILURE_RECLAIM_MS
  ) {
    // Something unrelated took the bar while those channels are still dark.
    // Reclaim it once that message has had its moment, but never over another
    // error: stomping an eval or format error the user has not read yet would
    // hide one problem behind another. An output that is not reached gives way,
    // because the connection light says that too. (The clock is
    // read last, so it costs nothing on frames where no warning is pending.)
    setStatus('error', _queryFailureMsg);
  }

  // 3. Push to the level strip, following whichever universe the scene drives.
  updateVisualizer(getUniverseSnapshot(visualizedUniverse()));

  // 4. Send to the outputs, at the configured send rate.
  if (_sendPacer.ready(performance.now(), getSettings().sendRate)) {
    sendUniverseState(getAllUniverses());
    // A USB DMX interface carries one universe, so it gets the primary one.
    // Anything on another universe is a network output's job. Sent on the same
    // throttle: the interface tops out near 40Hz and drops what it cannot take.
    if (isUsbConnected()) sendToUsb();
  }
});

// ─── Transport ───────────────────────────────────────────────────────────────
// Run and stop as buttons, next to the tempo, for a hand on the mouse and for
// anyone who has not read the status bar's key hints yet.
//
// Run is not disabled while a scene runs. Re-running is the core gesture of
// live coding, so every press does what ctrl+enter does. Stop carries state:
// it is lit while there is something to stop, so the pair also shows whether
// anything is going out.

const transportRunEl = document.getElementById('transport-run') as HTMLButtonElement;
const transportStopEl = document.getElementById('transport-stop') as HTMLButtonElement;

transportRunEl.addEventListener('click', () => {
  // Through the editor's own document, not a cached string: the button has to
  // run what is on screen, including edits made since the last run.
  runEval(editorView.state.doc.toString());
  // Focus goes back to the code. Clicking a button takes it, and the next
  // thing anyone does after pressing run is type.
  editorView.focus();
});

transportStopEl.addEventListener('click', () => {
  runStop();
  editorView.focus();
});

function refreshTransport(): void {
  const live = isRunning();
  transportStopEl.classList.toggle('live', live);
  transportStopEl.setAttribute('aria-disabled', String(!live));
}

// ─── Status bar updates ──────────────────────────────────────────────────────

// Update cycle bar continuously; BPM display updates too EXCEPT while the
// user is actively editing it (see bpm-edit section below).
let _bpmEditing = false;

/** The tempo as the top bar shows it. A MIDI clock is measured, not typed, so
 *  its second decimal would never sit still. */
function shownBpm(): string {
  return isFollowingClock() ? getBPM().toFixed(1) : showBpm(getBPM());
}

/** What the outputs panel last said about the clock. */
let _clockShown = '';

/** Say in the top bar when the tempo is somebody else's, and keep the outputs
 *  panel's row about it up to date. */
function refreshClock(): void {
  const following = isFollowingClock();
  const label = following ? 'midi clock' : 'bpm';
  if (bpmLabelEl.textContent !== label) {
    bpmLabelEl.textContent = label;
    bpmLabelEl.title = following ? 'the tempo comes from the midi clock · outputs panel, inputs' : '';
  }
  const heard = getMidiClock();
  const shown = heard === null ? '' : `${heard.from} ${isMidiClockWanted()}`;
  _outputsPanel?.refreshTempo();
  if (shown === _clockShown) return;
  _clockShown = shown;
  _outputsPanel?.refresh();
}

/** The music has the tempo, so setting one here would do nothing. */
function tempoIsTheirs(): boolean {
  if (!isFollowingClock()) return false;
  setStatus('', 'the tempo follows the midi clock · stop following in the outputs panel');
  return true;
}

setInterval(() => {
  refreshClock();
  if (!_bpmEditing) {
    // Written only when it changes: the same text again still makes the
    // browser lay the page out.
    const bpm = shownBpm();
    if (bpmValEl.textContent !== bpm) bpmValEl.textContent = bpm;
    if (bpmValEl.getAttribute('aria-valuenow') !== bpm) bpmValEl.setAttribute('aria-valuenow', bpm);
  }
  cycleFillEl.style.width = `${(getCycleFraction() * 100).toFixed(1)}%`;
  // Polled rather than pushed. A scene can stop itself, and the scheduler can
  // stop for reasons that never pass through runStop(), so reading the engine
  // on the same tick as the tempo keeps the buttons correct, where a callback
  // on each of our own entry points would miss some stops.
  refreshTransport();
  keepAwake(isRunning());
  // The desktop app asks for the same when it opens its window.
  keepPace(isRunning() && !isDesktopBuild() && hasLightsToSendTo());
  watchForConnector(_panel?.isOpen('outputs') ?? false);
  // A cue can bring in a universe that the last run did not use.
  refreshVisualizerLabel();
  reclaimRunningLine();
}, 100);

// ─── BPM inline edit ─────────────────────────────────────────────────────────
// The top-bar BPM span is contenteditable: click it, type a number, press
// Enter or blur to commit. Escape cancels and restores the live value.
// Clamped to the scheduler's 1..400 range; anything invalid reverts.

/** What the field read when the cursor went in. */
let _bpmBeforeEdit = '';

function commitBpmEdit(): void {
  const text = bpmValEl.textContent ?? '';
  // Clicking the number and leaving is not an edit. The field shows two
  // decimals, so writing it back would move a tempo that has more.
  if (text !== _bpmBeforeEdit && !tempoIsTheirs()) {
    const bpm = readBpm(text);
    if (bpm !== null) { setBPM(bpm); usage.count('use', 'bpm'); }
  }
  // Back to the tempo in force, which is the old one if the text was no use.
  bpmValEl.textContent = shownBpm();
}

bpmValEl.addEventListener('focus', () => {
  _bpmEditing = true;
  _bpmBeforeEdit = bpmValEl.textContent ?? '';
  // Select all so typing replaces the current value (matches typical
  // "click a field, type a number" UX).
  const range = document.createRange();
  range.selectNodeContents(bpmValEl);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
});

bpmValEl.addEventListener('blur', () => {
  _bpmEditing = false;
  commitBpmEdit();
});

bpmValEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    bpmValEl.blur();      // triggers commit
    // Back to the code. Left on the page, a t in the next word would tap.
    editorView.focus();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    bpmValEl.textContent = _bpmBeforeEdit;  // put back, so nothing is committed
    bpmValEl.blur();
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    // One BPM at a time, from what is typed there now.
    e.preventDefault();
    if (tempoIsTheirs()) return;
    const typed = readBpm(bpmValEl.textContent ?? '');
    setBPM((typed ?? getBPM()) + (e.key === 'ArrowUp' ? 1 : -1));
    bpmValEl.textContent = _bpmBeforeEdit = showBpm(getBPM());
    bpmValEl.setAttribute('aria-valuenow', showBpm(getBPM()));
  }
});

// ─── Halve and double ────────────────────────────────────────────────────────
// Two buttons beside the readout, for the moment a scene turns out to be at
// twice or half the tempo of the room. Two characters each, to keep the top
// bar compact.

/**
 * Scale the tempo and put the result back through setBPM, the same call the
 * inline editor commits through, so there is one clamp rather than two.
 *
 * The ends hold rather than wrap, because setBPM clamps to 1..400: 400 doubled
 * stays 400, and 1 halved stays 1. The readout is repainted from getBPM()
 * rather than from the number computed here, so a clamped value shows the tempo
 * in force.
 */
function scaleBpm(factor: number): void {
  if (tempoIsTheirs()) return;
  setBPM(getBPM() * factor);
  usage.count('use', 'bpm');
  // Painted now rather than on the next 100ms status tick: a button that takes
  // a tenth of a second to show anything reads as a button that missed the
  // click.
  bpmValEl.textContent = showBpm(getBPM());
}

bpmHalveEl.addEventListener('click', () => scaleBpm(0.5));
bpmDoubleEl.addEventListener('click', () => scaleBpm(2));

// ─── Tap tempo ───────────────────────────────────────────────────────────────
// Click the `tap` button or press T (outside the editor and other inputs) to
// tap along with the beat. From the second tap on, the last few taps give a
// tempo, which goes straight into the scheduler. See tappedBpm().
// A 2-second gap without a tap resets the buffer so a new tempo starts clean.

const TAP_GAP_RESET_MS = 2000;
const TAP_BUFFER = 8;
let _taps: number[] = [];

/** `now` is the event's own time, so a busy page does not delay the tap. */
function tap(now: number): void {
  if (tempoIsTheirs()) return;
  if (_taps.length > 0 && now - _taps[_taps.length - 1] > TAP_GAP_RESET_MS) {
    _taps = [];
  }
  _taps.push(now);
  if (_taps.length > TAP_BUFFER) _taps.shift();

  const bpm = tappedBpm(_taps);
  if (bpm !== null) { setBPM(bpm); usage.count('use', 'tap'); }

  // 100ms flash on the button as feedback for the tap.
  bpmTapEl.classList.add('flash');
  setTimeout(() => bpmTapEl.classList.remove('flash'), 100);
}

bpmTapEl.addEventListener('click', (e) => tap(e.timeStamp));

// Global T hotkey, suppressed whenever focus is somewhere text is typed
// (editor, BPM field, search input) so it doesn't collide with text entry.
document.addEventListener('keydown', (e) => {
  if (e.key !== 't' && e.key !== 'T') return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const active = document.activeElement as HTMLElement | null;
  if (active?.closest(
    '.cm-editor, input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]',
  )) return;
  e.preventDefault();
  tap(e.timeStamp);
});

// ─── Address bar copy ────────────────────────────────────────────────────────
//
// The scene model is one working buffer, autosaved, with a share link as the
// copy that outlives this browser. A link that exists only when someone
// presses share is missing when the unexpected happens: a closed tab, a
// cleared site, a laptop swapped at the venue, a second window overwriting the
// first.
//
// So after a run that worked, the URL in the address bar carries that scene. A
// bookmark, a browser-restored tab or a copied address is then a durable copy,
// with nothing to remember.
//
// Written with replaceState, so it never adds a history entry: back keeps its
// meaning, and a scene run forty times in a set does not bury every other page
// behind forty copies of itself.
//
// Written only after a successful eval. A half-typed scene is not worth
// carrying, the encode is a compression pass, and the address bar would
// flicker while someone types.


/** How long a hash can get before it is left alone. */
const MAX_LIVE_HASH_CHARS = 60_000;

let _hashWriteId = 0;

function rememberSceneInAddressBar(code: string, rig: string): void {
  // Sequenced: the encode is async, and two fast runs must not land out of
  // order and leave the older scene in the bar.
  const id = ++_hashWriteId;
  void encodeShareLink(withRig(code, rig).code)
    .then((url) => {
      if (id !== _hashWriteId) return;
      const hash = new URL(url).hash;
      // A scene big enough to make the URL unusable is not carried: some
      // browsers and most chat apps truncate a very long one, and a truncated
      // scene that looks like a link is worse than no link.
      if (hash.length > MAX_LIVE_HASH_CHARS) return;
      if (globalThis.location.hash === hash) return;
      writeOwnHash(hash);
    })
    .catch(() => {
      // Losing the address-bar copy is not worth a word on the status bar,
      // which is carrying whether the rig is lit.
    });
}

// ─── Resync ──────────────────────────────────────────────────────────────────
// Tapping a tempo fixes the speed and says nothing about where the downbeat is,
// so a set can end up running at exactly the right BPM and half a bar out. This
// puts the count back to the top of a cycle and leaves the tempo alone.
//
// resetPhase() is a single assignment between ticks, so the clock keeps
// running and no frame is dropped. Stopping and starting the clock would zero
// the accumulator too, and would cost the few milliseconds a replacement
// worker takes to come up, which the rig shows as a stutter.

function resync(): void {
  if (!isRunning()) {
    // A stopped clock is already at zero, and starting one here would put a
    // scene on the rig that nobody asked to run.
    setStatus('', `nothing running · ${runKeys()} to run`);
    return;
  }
  resetPhase();
  usage.count('use', 'sync');
  // The message includes the tempo to show that resync left it alone.
  setStatus('ok', `resynced · cycle back to 1 · ${shownBpm()} bpm`);
}

bpmResyncEl.addEventListener('click', resync);

// Both from inside the editor, where the hands are when the music changes.
document.addEventListener('keydown', (e) => {
  const what = tempoKey(e);
  if (what === null) return;
  e.preventDefault();
  if (e.repeat) return;
  if (what === 'tap') tap(e.timeStamp);
  else resync();
});

// ─── Closing with the lights on ──────────────────────────────────────────────

/** Whether the frames go anywhere: a USB box, a receiver, or the connector's output. */
function hasLightsToSendTo(): boolean {
  if (isUsbConnected() || isDirectConnected()) return true;
  const out = getOutputConfig();
  return out !== null && out.config.mode !== 'mock';
}

/**
 * Closing this tab takes the lights down with it, and ctrl+W is one key away
 * from ctrl+E. So it asks first, but only while a scene here is what lights a
 * rig: a page that always asks is one people learn to click through.
 *
 * The listener is there only for that long. One that is always there keeps the
 * browser from bringing the page back as it was.
 */
function lightsAreOurs(): boolean {
  if (!isRunning() || !isAnythingLit()) return false;
  if (isUsbConnected() || isDirectConnected()) return true;
  const out = getOutputConfig();
  return out !== null && out.delivered && out.config.mode !== 'mock'
    && getActiveUniverses().some((u) => u !== SCREEN_UNIVERSE && !getHeldUniverses().includes(u));
}

function askBeforeClosing(e: BeforeUnloadEvent): void {
  if (lightsAreOurs()) e.preventDefault();
}

let _asking = false;
function watchForClosing(): void {
  const ask = isRunning();
  if (ask === _asking) return;
  _asking = ask;
  if (ask) window.addEventListener('beforeunload', askBeforeClosing);
  else window.removeEventListener('beforeunload', askBeforeClosing);
}
setInterval(watchForClosing, 1000);

// ─── Bridge connection ───────────────────────────────────────────────────────

// Assigned when the outputs panel is mounted further down. Declared here so the
// connection listeners registered just below can reach it once it exists, and
// see null rather than a temporal-dead-zone error if anything fires earlier.
let _outputsPanel: ReturnType<typeof mountOutputsPanel> | null = null;

/**
 * Repaint the connection light from every link at once.
 *
 * The bridge, direct output and a USB interface are independent, and a scene
 * can be using two of them. A label written from one socket alone would read
 * "disconnected" while a rig is driven over USB, so one resolver, called by
 * all three listeners, writes it.
 *
 * Also drives the lock badge and the outputs panel, so a connection appearing
 * updates every place that reports on it.
 */
function refreshOutputIndicator(): void {
  const summary = connectionSummary();
  wsDotEl.className = summary.state === 'connected'
    ? 'ws-dot connected'
    : summary.state === 'disconnected' ? 'ws-dot disconnected'
    : summary.state === 'ready' ? 'ws-dot ready'
    : 'ws-dot';
  wsLabelEl.textContent = summary.label;
  outputStatusEl.title = summary.title;
  wsLockEl.hidden = !needsConnectorUnlock();
  _outputsPanel?.refresh();
}

/**
 * Say on the bar what the indicator already knows.
 *
 * The status line is written when the eval finishes, but delivery can change
 * after that: the connector can go away mid-show, and the interface can be
 * unplugged. Without this, the bar would go on reading "✓ running · art-net →
 * 2.0.0.100" in green with nothing on the wire and the rig frozen on its last
 * frame. td() opens its socket after the run that asked for it, so its first
 * status always says "not reached" and is corrected here too.
 * What may be written over what is in delivery-status.ts.
 */
function refreshOutputStatus(): void {
  refreshOutputIndicator();
  if (describeOutput()) refreshRunningLine();
}

/** Problems already in the log, so each is written once while it lasts. */
let _loggedProblems = new Set<string>();

/** Keep the connector's side of the story in the log, where it can be read in
 *  full and later. The connector often has no window to read it in. */
function logConnectorProblems(): void {
  const now = getConnectorProblems();
  for (const p of now) {
    if (_loggedProblems.has(p.text)) continue;
    if (p.level === 'error') console.error(`[gobo] ${p.text}`);
    else console.warn(`[gobo] ${p.text}`);
  }
  _loggedProblems = new Set(now.map((p) => p.text));
}

onStatusChange(logConnectorProblems);
onStatusChange(refreshOutputStatus);
onUsbStatusChange(refreshOutputStatus);
onDirectStatusChange(refreshOutputStatus);

connectBridge();

// ─── Fixture simulation ──────────────────────────────────────────────────────
// Rebuilt from scratch after every successful eval. The core sim-fixture
// registry (populated by each fixture/rgbStrip/rgbwStrip call in the scene)
// says what to draw: one fixture-unit element per entry. No addresses are
// hardcoded here; the panel follows whatever the scene creates.

const simContainerEl = document.getElementById('fixture-lights') as HTMLElement;
const cueBarEl = document.getElementById('cue-bar') as HTMLElement;
const cueListEl = document.getElementById('cue-list') as HTMLElement;
const cueLabelEl = document.getElementById('cue-label') as HTMLElement;

/**
 * The cue bar: one chip per look the scene offered, the live one lit.
 *
 * Rebuilt after every eval, and hidden entirely when a scene offers none, so a
 * file that does not use cue() shows nothing extra. The chips carry their
 * number because that number is also the key that picks them and the program
 * change a controller sends.
 */
function rebuildCueBar(): void {
  const names = getCues();
  cueBarEl.hidden = names.length === 0;
  cueLabelEl.textContent = isCueDrivenByPattern() ? 'cue · chosen by the scene' : 'cue';
  if (names.length === 0) {
    cueListEl.replaceChildren();
    return;
  }
  // A scene with a selector chooses its own look, every frame, so none can be
  // pressed. showPlayingLook() marks the one it is on as it goes.
  const driven = isCueDrivenByPattern();
  cueBarEl.classList.toggle('driven', driven);
  const live = driven ? null : getSelectedCue();
  cueListEl.replaceChildren(...names.map((name, i) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = name === live ? 'cue-chip live' : 'cue-chip';
    chip.disabled = driven;
    chip.setAttribute('aria-pressed', String(name === live));
    // The number only claims a key for the first nine, because only the first
    // nine have one.
    if (i < 9) {
      const key = document.createElement('span');
      key.className = 'cue-key';
      key.textContent = String(i + 1);
      chip.append(key);
    }
    chip.append(document.createTextNode(name));
    chip.title = driven
      ? `"${name}" is one of the looks this scene is choosing between`
      : i < 9
        ? `run "${name}" · alt+${i + 1} · program change ${i}`
        : `run "${name}" · program change ${i}`;
    chip.addEventListener('click', () => selectCue(name));
    return chip;
  }));
}

/** Mark the look a self-playing scene is on. Called as it plays, and writes to
 *  the page only when the look changes. */
function showPlayingLook(cycle: number): void {
  if (!isCueDrivenByPattern()) return;
  const at = getCues().indexOf(getPlayingLook(cycle) ?? '');
  [...cueListEl.children].forEach((chip, i) => {
    if (chip.classList.contains('live') === (i === at)) return;
    chip.classList.toggle('live', i === at);
    chip.setAttribute('aria-pressed', String(i === at));
  });
}

const simEmptyEl     = document.getElementById('fixture-empty')  as HTMLElement;

interface RenderedSimFixture {
  core: SimFixture;
  unitEl: HTMLElement;
  /** The glowing bit (.fixture-globe for globes, .fixture-strip for strips). */
  mainEl: HTMLElement;
  /** Per-pixel elements when render.kind is a strip. Populated at build time. */
  pixelEls?: HTMLElement[];
  /** The colour each pixel was last drawn, as 0xrrggbb, so a still one is left alone. */
  drawn?: Int32Array;
  /** XY indicator + dot when the fixture has movement channels. */
  xyEl?: HTMLElement;
  xyDotEl?: HTMLElement;
}

let _renderedSim: RenderedSimFixture[] = [];

/**
 * What the sim says while it has no lamps to draw.
 *
 * Nothing is registered until the scene has been evaluated, so "no fixtures
 * in this scene" before a run, over `const wash = fixture(1, 'rgb')`, would
 * read as a fault in the scene. Before a run it says how to run, and on a
 * first visit what this is.
 */
function refreshSimEmpty(): void {
  const first = isFirstVisit();
  simEmptyEl.classList.toggle('first-visit', first);
  simEmptyEl.textContent = first
    ? firstVisitLine(isTouchOnly(), getSettings().blockEval)
    : isRunning() ? 'no fixtures in this scene' : `nothing running · ${runKeys()} to run`;
}

const simPanelEl = simContainerEl.parentElement as HTMLElement;
/** Fade the right edge of the sim while there are lamps past it. */
function refreshSimEdge(): void {
  simPanelEl.classList.toggle('more-right', hasMoreRight(simPanelEl));
}
simPanelEl.addEventListener('scroll', refreshSimEdge, { passive: true });
new ResizeObserver(refreshSimEdge).observe(simPanelEl);

/** Wipe the sim panel and recreate one unit per registered sim fixture.
 *  Called after every successful evalCode(). */
function rebuildSimPanel(): void {
  simContainerEl.innerHTML = '';
  _renderedSim = [];
  // Its lamp is gone, and with it the mouseleave that would have closed it.
  _hoveredSim = null;
  tooltipEl.classList.remove('open');

  const fixtures = getSimFixtures();
  simEmptyEl.classList.toggle('hidden', fixtures.length > 0);
  refreshSimEmpty();

  // Labelled with the names the scene gave its lights where they can be
  // matched by address, so the sim reads like the code. See declared-lights.ts.
  // From the running source, because the editor may hold another scene.
  const names = new Map([
    ...lightNamesByAddress(getRig()),
    ...lightNamesByAddress(session.source ?? editorView.state.doc.toString()),
  ]);

  for (const fix of fixtures) {
    const unit = document.createElement('div');
    unit.className = 'fixture-unit';

    let mainEl: HTMLElement;
    let pixelEls: HTMLElement[] | undefined;

    if (fix.render.kind === 'strip-rgb' || fix.render.kind === 'strip-rgbw' || fix.render.kind === 'strip-mono') {
      mainEl = document.createElement('div');
      mainEl.className = 'fixture-strip';
      const grid = fix.render.grid;
      const cols = grid?.columns ?? fix.render.pixelCount;
      const rows = grid?.rows ?? 1;

      // A grid is drawn as a grid. Cells are square when there is more than one
      // row and tall when there is not, because a single row of pixels is a
      // strip and reads like one. Either way the element ends up the shape of
      // the light: a 12 x 4 wash is three times wider than it is tall.
      if (rows > 1) mainEl.classList.add('is-grid');
      // A glow and a fade on every pixel is most of the work of drawing a wall,
      // and on cells this close together neither shows.
      if (fix.render.pixelCount > PLAIN_PIXELS) mainEl.classList.add('is-plain');
      // Sized to fit a budget rather than a fixed cell, so 48 pixels and 8 do
      // not come out the same width and neither runs off the panel.
      const cell = Math.max(3, Math.min(rows > 1 ? 11 : 9, Math.round(150 / cols)));
      mainEl.style.setProperty('--cols', String(cols));
      mainEl.style.setProperty('--cell-w', `${cell}px`);
      mainEl.style.setProperty('--cell-h', rows > 1 ? `${cell}px` : '26px');

      pixelEls = [];
      // Built in picture order and told which wire pixel each square shows, so
      // serpentine wiring and a bottom-right origin land where the eye expects.
      for (let i = 0; i < fix.render.pixelCount; i++) {
        const p = document.createElement('div');
        p.className = 'fixture-strip-pixel';
        mainEl.appendChild(p);
        pixelEls.push(p);
      }
      if (grid) {
        // pixelEls[i] is the square at picture position i; it reads wire pixel
        // grid.order[i].
        const reordered: HTMLElement[] = [];
        for (let i = 0; i < pixelEls.length; i++) reordered[grid.order[i]] = pixelEls[i];
        pixelEls = reordered;
      }
    } else {
      mainEl = document.createElement('div');
      mainEl.className = 'fixture-globe';
    }
    unit.appendChild(mainEl);

    // Optional XY indicator: a small grid with a dot tracking the fixture's
    // movement channels. Built only when the SimFixture has movement hints;
    // otherwise the slot stays empty and the layout matches a static fixture.
    let xyEl: HTMLElement | undefined;
    let xyDotEl: HTMLElement | undefined;
    if (fix.movement) {
      xyEl = document.createElement('div');
      xyEl.className = 'fixture-xy';
      // Crosshair guides (horizontal and vertical). Decoration only, with no
      // class hooks, so the renderer never has to find them.
      const hRule = document.createElement('div');
      hRule.className = 'fixture-xy-rule fixture-xy-rule-h';
      const vRule = document.createElement('div');
      vRule.className = 'fixture-xy-rule fixture-xy-rule-v';
      xyDotEl = document.createElement('div');
      xyDotEl.className = 'fixture-xy-dot';
      xyEl.append(hRule, vRule, xyDotEl);
      unit.appendChild(xyEl);
    }

    const label = document.createElement('span');
    label.className = 'fixture-name';
    const named = names.get(`${fix.universe}:${fix.patchChannel ?? fix.startChannel}`);
    // An embedded strip keeps the part after the dot: bar · pixels.
    const part = fix.patchChannel !== undefined ? fix.label.split(' · ').slice(1).join(' · ') : '';
    label.textContent = named === undefined ? fix.label : part ? `${named} · ${part}` : named;
    unit.appendChild(label);

    simContainerEl.appendChild(unit);
    const rendered: RenderedSimFixture = { core: fix, unitEl: unit, mainEl, pixelEls, drawn: pixelEls && new Int32Array(pixelEls.length).fill(-1), xyEl, xyDotEl };
    _renderedSim.push(rendered);
    bindTooltip(rendered);
  }
  refreshSimEdge();
}

/** The colour and glow each globe has now. */
const _globeLooks = new WeakMap<HTMLElement, string>();

/** Give a globe its colour and glow, unless it has them already. */
function paintGlobe(el: HTMLElement, background: string, glow: string): void {
  const look = `${background} ${glow}`;
  if (_globeLooks.get(el) === look) return;
  _globeLooks.set(el, look);
  el.style.background = background;
  el.style.boxShadow = glow;
}

/** Single-dimmer globe: fixed white tint scaled by the dimmer value. */
function updateGlobeDim(el: HTMLElement, dimmer: number): void {
  const d = dimmer / 255;
  // With no inline background the CSS rule's `var(--bg)` takes over, and
  // follows the active theme instead of a hardcoded ember tone.
  if (d < 0.02) { paintGlobe(el, '', 'none'); return; }
  const c = Math.round(255 * d);
  const glow = Math.min(255, Math.round(c * 1.5));
  paintGlobe(
    el,
    `rgb(${c},${c},${c})`,
    `0 0 ${Math.round(d * 24)}px ${Math.round(d * 12)}px rgba(${glow},${glow},${glow},${(d * 0.7).toFixed(2)})`,
  );
}

/** Colour globe, given what the lamps add up to under their dimmer. */
function updateGlobeRGB(el: HTMLElement, rr: number, gg: number, bb: number): void {
  const brightness = Math.max(rr, gg, bb) / 255;
  if (brightness < 0.02) { paintGlobe(el, '', 'none'); return; }
  // Brighter than the lamp, by the same amount in all three, or amber glows yellow.
  const lift = Math.min(1.5, 255 / Math.max(rr, gg, bb));
  const [glowR, glowG, glowB] = [rr, gg, bb].map((v) => Math.round(v * lift));
  paintGlobe(
    el,
    `rgb(${rr},${gg},${bb})`,
    `0 0 ${Math.round(brightness * 24)}px ${Math.round(brightness * 12)}px rgba(${glowR},${glowG},${glowB},${(brightness * 0.7).toFixed(2)})`,
  );
}

/** Above this many pixels a light is drawn without the glow round each one. */
const PLAIN_PIXELS = 64;

/** Pixel `i` of a strip. Plain RGB render; the caller pre-mixes W if needed. */
function updateStripPixel(sim: RenderedSimFixture, i: number, r: number, g: number, b: number): void {
  const el = sim.pixelEls?.[i];
  if (el === undefined || sim.drawn === undefined) return;
  const colour = (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
  if (sim.drawn[i] === colour) return;
  sim.drawn[i] = colour;
  const brightness = Math.max(r, g, b) / 255;
  if (brightness < 0.02) {
    el.style.background = '';
    el.style.boxShadow = 'none';
    return;
  }
  el.style.background = `rgb(${r},${g},${b})`;
  if (sim.drawn.length > PLAIN_PIXELS) return;
  el.style.boxShadow = `0 0 ${Math.round(brightness * 6)}px rgba(${r},${g},${b},${(brightness * 0.7).toFixed(2)})`;
}

/**
 * Reposition the XY indicator dot from the fixture's movement channels.
 *
 *   pan        → x axis (0=left, 1=right)
 *   tilt       → y axis (0=top, 1=bottom)
 *   direction  → x axis (if pan absent). Bars carry direction but no
 *                pan/tilt, so the x axis shows their travel.
 *
 * Absent axes anchor to centre (0.5). The dot moves within the XY box via
 * `left` / `top` percentages, so it scales with whatever size CSS gives
 * the grid.
 */
function applyMovement(r: RenderedSimFixture): void {
  const m = r.core.movement;
  const dot = r.xyDotEl;
  if (!m || !dot) return;
  const buf = getUniverseBuffer(r.core.universe);
  const read = (ch: number | undefined, fallback = 0.5): number => {
    if (ch === undefined) return fallback;
    return (buf[ch - 1] ?? 0) / 255;
  };
  // Prefer pan for x; fall back to direction for fixtures that only
  // expose `direction` (like the demo bar).
  const x = m.pan !== undefined ? read(m.pan)
          : m.direction !== undefined ? read(m.direction)
          : 0.5;
  const y = m.tilt !== undefined ? read(m.tilt) : 0.5;
  dot.style.left = `${(x * 100).toFixed(1)}%`;
  dot.style.top  = `${(y * 100).toFixed(1)}%`;
}

// ─── Screen lights ───────────────────────────────────────────────────────────
//
// A screen() in the scene claims a panel here and is painted from its DMX
// values, so what you see is what a fixture patched to those channels would
// receive. Rebuilt when the scene changes, painted on the same 30fps loop as
// the sim.

const screenWrapEl = document.getElementById('screen-wrap') as HTMLElement;
const screenLightsEl = document.getElementById('screen-lights') as HTMLElement;

/** A declared panel and the cell elements painting it. */
interface RenderedScreen {
  panel: ScreenPanel;
  cells: HTMLElement[];
}
let _renderedScreens: RenderedScreen[] = [];
/** The screen that lights the page behind the code, if the scene has one. */
let _backdrop: ScreenPanel | null = null;

/** Rebuild the screen panels from whatever the current scene declared. */
function rebuildScreens(): void {
  _renderedScreens = [];
  screenLightsEl.innerHTML = '';
  const all = getScreens();
  // The background screen is painted onto the editor area, not into a panel.
  _backdrop = all.find((p) => p.background) ?? null;
  document.body.classList.toggle('screen-backdrop-on', _backdrop !== null);
  if (_backdrop === null) editorWrapEl.style.removeProperty('--backdrop');
  const panels = all.filter((p) => !p.background);
  // Hidden rather than empty, so a scene with no screen() costs no layout.
  screenWrapEl.hidden = panels.length === 0;
  if (panels.length === 0) return;

  for (const panel of panels) {
    const el = document.createElement('div');
    el.className = 'screen-panel';
    el.style.gridTemplateColumns = `repeat(${panel.width}, 1fr)`;
    el.style.gridTemplateRows = `repeat(${panel.height}, 1fr)`;

    const cells: HTMLElement[] = [];
    for (let i = 0; i < panel.pixelCount; i++) {
      const cell = document.createElement('div');
      cell.className = 'screen-cell';
      el.appendChild(cell);
      cells.push(cell);
    }

    const label = document.createElement('span');
    label.className = 'screen-panel-label';
    label.textContent = panel.label;
    el.appendChild(label);

    screenLightsEl.appendChild(el);
    _renderedScreens.push({ panel, cells });
  }
}

/** Paint every screen panel from the current buffer. */
function paintScreens(): void {
  if (_backdrop !== null) {
    const [red, green, blue] = readScreen(_backdrop)[0] ?? [0, 0, 0];
    editorWrapEl.style.setProperty('--backdrop', `rgb(${red}, ${green}, ${blue})`);
  }
  for (const r of _renderedScreens) {
    const colours = readScreen(r.panel);
    for (let i = 0; i < r.cells.length; i++) {
      const [red, green, blue] = colours[i] ?? [0, 0, 0];
      r.cells[i].style.background = `rgb(${red}, ${green}, ${blue})`;
    }
  }
}

// ~30fps driver loop. Reads universe buffers, paints each rendered sim fixture
// according to its render kind, then applies movement.
setInterval(() => {
  paintScreens();
  for (const r of _renderedSim) {
    const buf = getUniverseBuffer(r.core.universe);
    const base = r.core.startChannel - 1; // 0-indexed
    const render = r.core.render;

    // A shut shutter lets nothing out, whatever the colours say.
    const shut = r.core.shutters?.some((s) => (buf[s.channel - 1] ?? 0) <= s.to) === true;

    if (shut && render.kind.startsWith('globe')) {
      updateGlobeDim(r.mainEl, 0);
    } else if (render.kind === 'globe-rgbw') {
      updateGlobeRGB(r.mainEl, ...mixedLight(buf, base, render, render.dim));
    } else if (render.kind === 'globe-dim') {
      const dim = buf[base + render.dim] ?? 0;
      const { wheel } = render;
      const colour = wheel === undefined ? null : wheelColourAt(wheel.slots, buf[base + wheel.offset] ?? 0);
      if (colour === null) updateGlobeDim(r.mainEl, dim);
      else updateGlobeRGB(r.mainEl, ...(colour.map((c) => Math.round(c * dim)) as [number, number, number]));
    } else if (render.kind === 'strip-rgb' || render.kind === 'strip-rgbw' || render.kind === 'strip-mono') {
      // A master dimmer over the fixture dims its pixels on the rig, so it has
      // to dim them here. Otherwise a wash whose master is at zero, emitting
      // nothing, would be drawn on screen at full.
      const m = shut ? 0 : r.core.master !== undefined ? (buf[r.core.master - 1] ?? 0) / 255 : 1;
      if (render.kind === 'strip-rgb') {
        for (let i = 0; i < render.pixelCount; i++) {
          const pb = base + i * 3;
          updateStripPixel(r, i, (buf[pb] ?? 0) * m, (buf[pb + 1] ?? 0) * m, (buf[pb + 2] ?? 0) * m);
        }
      } else if (render.kind === 'strip-rgbw') {
        for (let i = 0; i < render.pixelCount; i++) {
          const pb = base + i * 4;
          const wv = buf[pb + 3] ?? 0;
          // Mix W additively into RGB for the on-screen pixel.
          updateStripPixel(
            r, i,
            Math.min(255, (buf[pb] ?? 0) + wv) * m,
            Math.min(255, (buf[pb + 1] ?? 0) + wv) * m,
            Math.min(255, (buf[pb + 2] ?? 0) + wv) * m,
          );
        }
      } else {
        // One channel per cell, so the level is the colour. Drawn white,
        // because that is what a segmented strobe strip emits.
        for (let i = 0; i < render.pixelCount; i++) {
          const v = (buf[base + i] ?? 0) * m;
          updateStripPixel(r, i, v, v, v);
        }
      }
    }

    applyMovement(r);
  }
}, 33);

// ─── Fixture sim tooltips ────────────────────────────────────────────────────
// Hover any unit in the sim panel → tooltip with name, type, universe,
// channel range and live DMX values. Data comes from the SimFixture registry,
// so whatever the scene creates gets a tooltip. Bound per fixture at rebuild
// time so the elements line up after the panel is wiped and rebuilt.

const tooltipEl = document.getElementById('fixture-tooltip') as HTMLElement;
let _hoveredSim: RenderedSimFixture | null = null;

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Render the tooltip body for a sim fixture based on its render kind.
 *  Globes expose their named channels as percentages; strips show the first
 *  pixel's raw values. */
function renderTooltip(r: RenderedSimFixture): void {
  const { label, type, universe, startChannel, channelCount, render } = r.core;
  const buf = getUniverseBuffer(universe);
  const base = startChannel - 1;

  const rows: string[] = [];
  let note = '';

  if (render.kind === 'globe-rgbw') {
    const push = (name: string, off?: number): void => {
      if (off === undefined) return;
      const v = buf[base + off] ?? 0;
      rows.push(
        `<div class="tt-row"><span class="tt-key">${name}</span><span class="tt-val">${Math.round((v / 255) * 100)}%</span></div>`,
      );
    };
    push('red',   render.r);
    push('green', render.g);
    push('blue',  render.b);
    push('white', render.w);
    for (const extra of render.extras ?? []) push(escapeHtml(extra.name), extra.offset);
    push('cyan',    render.flags?.red);
    push('magenta', render.flags?.green);
    push('yellow',  render.flags?.blue);
    push('dim',   render.dim);
  } else if (render.kind === 'globe-dim') {
    const v = buf[base + render.dim] ?? 0;
    rows.push(
      `<div class="tt-row"><span class="tt-key">dim</span><span class="tt-val">${Math.round((v / 255) * 100)}%</span></div>`,
    );
  } else {
    // Strip: first-pixel preview.
    const layout = render.kind === 'strip-rgbw'
      ? { stride: 4, names: ['r', 'g', 'b', 'w'], label: 'RGBW' }
      : render.kind === 'strip-mono'
        ? { stride: 1, names: ['level'], label: 'single channel' }
        : { stride: 3, names: ['r', 'g', 'b'], label: 'RGB' };
    for (let j = 0; j < layout.stride; j++) {
      const v = buf[base + j] ?? 0;
      rows.push(
        `<div class="tt-row"><span class="tt-key">px0.${layout.names[j]}</span><span class="tt-val">${v}</span></div>`,
      );
    }
    note = `${render.pixelCount} ${render.kind === 'strip-mono' ? 'cells' : 'pixels'} × ${layout.label}`;
  }

  // Where it points, and whether anything shuts it.
  const share = (channel: number): string => `${Math.round(((buf[channel - 1] ?? 0) / 255) * 100)}%`;
  for (const [name, channel] of Object.entries(r.core.movement ?? {})) {
    if (typeof channel === 'number') rows.push(`<div class="tt-row"><span class="tt-key">${name}</span><span class="tt-val">${share(channel)}</span></div>`);
  }
  if (r.core.shutters) {
    const shut = r.core.shutters.some((s) => (buf[s.channel - 1] ?? 0) <= s.to);
    rows.push(`<div class="tt-row"><span class="tt-key">shutter</span><span class="tt-val">${shut ? 'shut' : 'open'}</span></div>`);
  }

  const chRange = channelCount > 1
    ? `ch ${startChannel}-${startChannel + channelCount - 1}`
    : `ch ${startChannel}`;

  // What this fixture answers to, and the call that patched it, so nobody has
  // to look up in the docs a light that is already on screen.
  const { fixtureId, patchChannel, commands } = r.core;
  const patchLine = fixtureId !== undefined
    ? `<div class="tt-call">fixture(${patchChannel ?? startChannel}, '${escapeHtml(fixtureId)}'${universe !== 0 ? `, ${universe}` : ''})</div>`
    : '';
  const commandList = commands && commands.length > 0
    ? `<div class="tt-divider"></div>` +
      `<div class="tt-section">responds to</div>` +
      `<div class="tt-commands">${commands.map((c) => `<span class="tt-cmd">${escapeHtml(c)}</span>`).join('')}</div>`
    : '';

  tooltipEl.innerHTML =
    `<div class="tt-name">${escapeHtml(label)}</div>` +
    `<div class="tt-meta">${escapeHtml(type)} · uni ${universe} · ${chRange}</div>` +
    (note ? `<div class="tt-meta">${escapeHtml(note)}</div>` : '') +
    patchLine +
    `<div class="tt-divider"></div>` +
    rows.join('') +
    commandList;
}

function positionTooltip(rect: DOMRect): void {
  // Above the fixture. The lights are drawn at the foot of the page, so a card
  // too tall to fit above goes beside it, at the top. Clamped to the window so
  // a long label does not push it off the side.
  const tt = tooltipEl.getBoundingClientRect();
  const margin = 10;
  const above = rect.top - tt.height - margin;
  const top = Math.max(8, above);
  let left = rect.left + rect.width / 2 - tt.width / 2;
  if (above < 8) left = rect.right + margin + tt.width < window.innerWidth ? rect.right + margin : rect.left - margin - tt.width;
  left = Math.max(8, Math.min(left, window.innerWidth - tt.width - 8));
  tooltipEl.style.top = `${top}px`;
  tooltipEl.style.left = `${left}px`;
}

function bindTooltip(rendered: RenderedSimFixture): void {
  rendered.mainEl.addEventListener('mouseenter', () => {
    // Honour settings.simTooltips at hover time, not bind time, so toggling
    // the setting takes effect without rebuilding the panel.
    if (!getSettings().simTooltips) return;
    _hoveredSim = rendered;
    renderTooltip(rendered);
    tooltipEl.classList.add('open');
    requestAnimationFrame(() => positionTooltip(rendered.mainEl.getBoundingClientRect()));
  });
  rendered.mainEl.addEventListener('mouseleave', () => {
    if (_hoveredSim === rendered) {
      _hoveredSim = null;
      tooltipEl.classList.remove('open');
    }
  });
}

// Live-refresh values while hovered (10 Hz, cheap).
setInterval(() => {
  if (_hoveredSim) renderTooltip(_hoveredSim);
}, 100);

// ─── Stop from anywhere ──────────────────────────────────────────────────────
//
// Cmd+. and cmd+space, the Mac spellings of the stop keys. The ctrl and alt
// ones are bound with run, above; its capture listener also drops the repeats
// of a held key before they get here.
document.addEventListener('keydown', (e) => {
  if (!isMetaStop(e) || e.defaultPrevented) return;
  e.preventDefault();
  runStop();
});

// ─── Scene bar ───────────────────────────────────────────────────────────────
// One button: share. Bundled examples are on the docs panel, beside the
// reference that explains them, with new, open and save above them. There is
// no scene list and no name, because the browser holds one working buffer: it
// is the document on screen, and nothing else exists for a name to tell it
// apart from.

/** Shorten a name for a status line. A legal filename can still be too long
 *  to read in a one-line status message. */
function short(name: string): string {
  return name.length > 32 ? `${name.slice(0, 31)}…` : name;
}

/**
 * Shorten a filename for a status line, keeping its extension.
 *
 * The extension says what kind of file the download wrote, so the ellipsis
 * eats the middle of the name rather than the tail of the string.
 * `short()` on a long name would leave a status line that never says `.js`.
 */
function shortFilename(filename: string): string {
  const dot = filename.lastIndexOf('.');
  // dot > 0, not >= 0: a leading dot is part of the name, not an extension.
  if (dot <= 0) return short(filename);
  const base = filename.slice(0, dot);
  return base.length > 31 ? `${base.slice(0, 30)}…${filename.slice(dot)}` : filename;
}

// ─── Choosing an output from the panel ──────────────────────────────────────

/** A live output call on a line of its own, trailing comment and all. */
const OUTPUT_LINE = /^[ \t]*(?:artnet|sacn|osc|mock|usb|td)[ \t]*\([^()]*\)[ \t]*;?[ \t]*(?:\/\/.*)?$/m;

/**
 * Write an output call into the scene from the outputs panel.
 *
 * The output lives in the code, like everything else a scene does, so the
 * panel writes the line rather than switching anything behind the scene's
 * back. It replaces the scene's own output line if there is one, and otherwise
 * goes in under the comments at the top. It does not run the scene: ctrl+enter
 * does that, so nothing reaches the rig until the person says so.
 */
function useOutputCode(code: string): void {
  const doc = editorView.state.doc;
  const text = doc.toString();
  const existing = OUTPUT_LINE.exec(text);
  let from: number;
  let to: number;
  let insert: string;
  if (existing) {
    from = existing.index;
    to = existing.index + existing[0].length;
    insert = code;
  } else {
    let line = 1;
    while (line <= doc.lines && /^\s*\/\//.test(doc.line(line).text)) line++;
    from = to = line <= doc.lines ? doc.line(line).from : doc.length;
    insert = `${code}\n`;
  }
  editorView.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + code.length },
    scrollIntoView: true,
  });
  editorView.focus();
  setStatus('', `${code} is in the scene · ${runKeys()} to run it`);
}

/**
 * Write patch lines from the fixtures tab into the scene, under the lights it
 * already declares. Like the outputs panel's lines it does not run them: the
 * lines are code in the buffer, and ctrl+enter puts them on the rig. The new
 * lines are selected so they are easy to see and to undo.
 */
function insertPatch(code: string, summary: string): void {
  usage.count('use', 'add-light');
  const doc = editorView.state.doc;
  const line = patchInsertLine(doc.toString());
  let from: number;
  let insert: string;
  if (line < doc.lines) {
    from = doc.line(line + 1).from;
    insert = `${code}\n`;
  } else {
    from = doc.length;
    insert = doc.length === 0 || doc.toString().endsWith('\n') ? `${code}\n` : `\n${code}\n`;
  }
  const start = insert.startsWith('\n') ? from + 1 : from;
  editorView.dispatch({
    changes: { from, insert },
    selection: { anchor: start, head: start + code.length },
    scrollIntoView: true,
  });
  setStatus('', `added ${summary} · ${runKeys()} to run`);
}

/**
 * Add a docs example to the end of the scene, and a light for each one it
 * needs under those already there. It is one edit, so one undo takes it out.
 */
function tryExample(example: string): void {
  const doc = editorView.state.doc;
  const text = doc.toString();
  const plan = planTry(example, `${getRig()}\n${text}`, (id) => findFixtureDef(id)?.channelCount);
  if (!plan.ok) {
    setStatus('error', plan.error);
    return;
  }
  usage.count('use', 'docs-example');
  const line = patchInsertLine(text);
  const atEnd = line >= doc.lines;
  const changes = [];
  if (plan.patch !== '' && !atEnd) {
    changes.push({ from: doc.line(line + 1).from, insert: `${plan.patch}\n` });
  }
  const gap = doc.length === 0 ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  const tail = plan.patch !== '' && atEnd ? `${plan.patch}\n\n` : '';
  changes.push({ from: doc.length, insert: `${gap}${tail}${plan.code}\n` });
  const end = doc.length + changes.reduce((n, c) => n + c.insert.length, 0) - 1;
  editorView.dispatch({
    changes,
    selection: { anchor: end - plan.code.length, head: end },
    scrollIntoView: true,
  });
  setStatus('', `example added to the scene · ${runKeys()} to run`);
}

// ─── Replacing the buffer ────────────────────────────────────────────────────

/** Replace the editor's document, cursor back at the top. */
function loadCodeIntoEditor(code: string): void {
  const current = editorView.state.doc;
  editorView.dispatch({
    changes: { from: 0, to: current.length, insert: code },
    selection: { anchor: 0 },
    scrollIntoView: true,
  });
}

/**
 * Ask before throwing away work that exists nowhere else.
 *
 * It usually goes to recent scenes, and then there is nothing to ask. The
 * question is for a browser that will not store it.
 *
 * Resolves true when it is safe to proceed. Called by every path that replaces
 * the whole buffer: a share link, an example, a file or a new scene.
 */
async function confirmReplace(title: string, source: SceneSource): Promise<boolean> {
  if (!_dirtySinceFileSave || recent.keep(editorView.state.doc.toString())) return true;
  const plan = planLoad({ onLoad: getSettings().onLoad, source, running: isRunning() });
  return ask({
    title,
    body: 'It replaces the scene in the editor, which has changes saved nowhere else. '
      + 'Undo brings them back until you reload the page.'
      + (isRunning() ? ` ${fateOfRunning(plan)}` : ''),
    yes: 'replace my scene',
    no: 'keep my scene',
  });
}

/** What the rig is doing. Stopped with something still lit is a look held by
 *  "freeze last frame". */
function rigNow(): RigNow {
  if (isRunning()) return 'running';
  return isAnythingLit() ? 'holding' : 'dark';
}

/**
 * Swap the whole buffer for another scene.
 *
 * What becomes of the one that is running is up to the "loading a scene"
 * setting, and by default it is left alone: see scene-loading.ts. The new code
 * runs only when the operator asks for it.
 *
 * `what` says on the status bar what has landed, and `name` is what a save
 * would call it.
 */
/**
 * A run that names no output keeps the one it had, so a show survives a change
 * of scene. An artnet() line from a scene opened for a look, on a computer that
 * has never had anything to send it, would then warn over every scene after it.
 */
function letGoOfUnreachedOutput(): void {
  const out = describeOutput();
  if (out === null || out.delivered || !needsConnector(out) || hasSeenConnector()) return;
  releaseConnector();
  if (_connectorPromptTimer) clearTimeout(_connectorPromptTimer);
  _connectorPromptTimer = null;
  setConnectorBannerOpen(false);
  refreshOutputIndicator();
}

function replaceBuffer(code: string, what: string, source: SceneSource, name?: string): void {
  const plan = planLoad({ onLoad: getSettings().onLoad, source, running: isRunning() });
  // A run still waiting for the formatter was asked for on the scene that is
  // going, and would pick up this one instead.
  _runTurn++;
  forgetSceneTempo();
  letGoOfUnreachedOutput();
  loadCodeIntoEditor(code);
  // A link or a file can hold an untouched bundled scene, so this goes by the
  // text. The browser copy has to know which one was opened on purpose, or the
  // next refresh takes it for an old opening scene and swaps it for the new.
  const text = editorView.state.doc.toString();
  const bundled = exampleWithCode(text);
  _home = { name: name ?? bundled?.id ?? DEFAULT_SCENE_NAME, file: null };
  // After the dispatch above, whose change event set the flag true. A scene
  // out of a link or the recent list exists nowhere outside this browser, so
  // it still counts as unsaved. The others do, or hold nothing.
  _dirtySinceFileSave = (source === 'link' || source === 'recent') && bundled === undefined;
  if (plan.stop) runStop();
  if (!isRunning()) {
    // The looks on the bar were the last scene's.
    beginCues();
    rebuildCueBar();
  }
  // The running scene opened again has nothing to swap in.
  if (isRunning() && session.source === text) showRunning();
  else setStatus('', landedLine(what, runKeys(), rigNow()));
  // Persist immediately, and regardless of the autosave setting: the editor
  // is showing the new scene, so the browser copy has to be it too. Last, so a
  // browser that refuses gets the final word on the status bar.
  if (bundled) saveExample(bundled.id, text);
  saver.save();
  if (!_dirtySinceFileSave) markSavedToFile(text);
  if (plan.run) void runEval(text);
}

// ─── Scene files ─────────────────────────────────────────────────────────────
// A file is the copy that outlives this browser, and the one to edit somewhere
// else, keep in git or carry to the gig. The rows for these three are at the
// top of the panel's scenes tab, and save and open have keys.

/** An empty editor to write in. The last scene keeps the lights until this one
 *  runs, which is what makes it a way to build the next thing during a set. */
async function handleNewScene(): Promise<void> {
  if (!await confirmReplace('Start a new scene?', 'new')) {
    setStatus('', 'new scene not started · nothing replaced');
    return;
  }
  replaceBuffer('', 'new scene', 'new');
  usage.count('use', 'new-scene');
  editorView.focus();
}

/** Open one of the recent scenes. The one it replaces takes its place there. */
async function openRecent(id: string): Promise<void> {
  const scene = recent.get(id);
  if (scene === undefined) {                      // another tab has let it go
    showRecent();
    return;
  }
  const name = recentName(scene.code);
  if (!await confirmReplace(`Open "${name}"?`, 'recent')) {
    setStatus('', 'scene not opened · nothing replaced');
    return;
  }
  replaceBuffer(scene.code, `opened "${name}"`, 'recent');
  usage.count('use', 'recent-scene');
}

/** The scene being opened is the one on screen. If it is also what is playing,
 *  the line about that stays. */
function sayAlreadyHere(what: string): void {
  if (isRunning() && session.source === editorView.state.doc.toString()) showRunning();
  else setStatus('', `${what} is already in the editor · ${runKeys()} to run`);
}

/** Put a scene read from a file in the editor. */
async function placeFile(opened: OpenedScene): Promise<void> {
  const file = shortFilename(opened.filename);
  if (editorView.state.toText(opened.code).eq(editorView.state.doc)) {
    // Already here, which makes the file the copy of what is on screen.
    _home = { name: opened.name, file: null };
    markSaved();
    sayAlreadyHere(file);
    return;
  }
  if (!await confirmReplace(`Open ${file}?`, 'file')) {
    setStatus('', 'file not opened · nothing replaced');
    return;
  }
  replaceBuffer(opened.code, `opened ${file}`, 'file', opened.name);
  usage.count('use', 'open-file');
}

/** Open what `read` comes back with, or say why it could not be opened. */
async function openWith(read: () => Promise<OpenedScene | null>): Promise<void> {
  let opened: OpenedScene | null;
  try {
    opened = await read();
  } catch (err) {
    setStatus('error', (err as Error).message || 'that file could not be opened');
    return;
  }
  if (opened !== null) await placeFile(opened);   // null: the picker was closed
}

const handleOpenFile = (): Promise<void> => openWith(openSceneFile);

/** Record that what is on screen is in a file. */
function markSaved(): void {
  // Only this tab's own edits: with none, what is stored may be newer work
  // from another tab.
  saver.saveEdits();
  markSavedToFile(editorView.state.doc.toString());
  _dirtySinceFileSave = false;
}

let _saving = false;

/** Save the scene to a file. The key writes to the file it was last saved to;
 *  `ask` is the row in the docs, which always asks, for a second copy. */
async function handleSaveFile(ask = false): Promise<void> {
  const home = _home;
  const doc = editorView.state.doc;
  const code = doc.toString();
  if (code.trim() === '') {
    setStatus('', 'nothing to save · the editor is empty');
    return;
  }
  // One dialog at a time. A second one is refused by the browser, which would
  // look like a browser that has none and download a copy as well.
  if (_saving) return;
  _saving = true;
  let saved: SavedScene | null;
  try {
    const name = home.name === DEFAULT_SCENE_NAME ? sceneTitle(code) || home.name : home.name;
    saved = await saveSceneFile(name, code, ask ? null : home.file);
  } catch (err) {
    setStatus('error', `the file could not be saved: ${(err as Error).message}`);
    return;
  } finally {
    _saving = false;
  }
  if (saved === null) return;                     // the dialog was closed
  if (_home === home) _home = { name: saved.name, file: saved.file };
  // Anything that changed while the dialog was up is not in the file.
  if (editorView.state.doc.eq(doc)) markSaved();
  const file = shortFilename(saved.filename);
  setStatus('ok', saved.file === null ? `downloading ${file}` : `✓ saved ${file}`);
  usage.count('use', 'save-file');
}

// A scene file dropped anywhere on the page opens. Left alone, the editor would
// paste one dropped on the code into the middle of the scene, and a browser may
// open one dropped beside it in place of gobo, which takes the lights down.
// Caught on the way down, before either sees it. Dragged text is not a file and
// is left to the editor.
const holdsFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes('Files') ?? false;
window.addEventListener('dragover', (e) => {
  if (!holdsFiles(e)) return;
  e.preventDefault();
  e.stopPropagation();
}, true);
window.addEventListener('drop', (e) => {
  if (!holdsFiles(e)) return;
  e.preventDefault();
  e.stopPropagation();
  // Taken now: the browser empties the list once this handler returns.
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length > 0 && files.every((f) => isFixtureFileName(f.name))) {
    // Opened first, so what became of them is on screen.
    _panel?.open('fixtures');
    void (async () => { for (const f of files) await libraryPanel.importFile(f); })();
    return;
  }
  void openWith(() => readDroppedScene(files));
}, true);

// ─── Share link ──────────────────────────────────────────────────────────────

/**
 * Length past which a link starts being risky to paste around. Browsers handle
 * far longer URLs, but chat clients, mail gateways and QR codes truncate
 * somewhere around here (see the note in share.ts). A truncated link fails at
 * the other end, not this one, so the status line states the length.
 */
const LONG_LINK_CHARS = 2000;

/** Copy text to the clipboard. False when the browser refuses: no permission,
 *  or a page that is not a secure context. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Say "copied" on the button itself for a moment.
 *
 * The status bar reports it too, but that is at the far end of the window from
 * the button, so the confirmation goes where the eye already is.

 */
const _flashTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
function flashCopied(button: HTMLElement, restore: string): void {
  const held = _flashTimers.get(button);
  if (held) clearTimeout(held);
  button.textContent = 'copied';
  button.classList.add('copied');
  _flashTimers.set(button, setTimeout(() => {
    button.textContent = restore;
    button.classList.remove('copied');
    _flashTimers.delete(button);
  }, 1600));
}

const shareDialogEl = document.getElementById('share-dialog') as HTMLDialogElement;
const shareUrlEl = document.getElementById('share-url') as HTMLTextAreaElement;
const shareNoteEl = document.getElementById('share-note') as HTMLElement;
const shareResultEl = document.getElementById('share-result') as HTMLElement;
const shareCopyEl = document.getElementById('share-copy') as HTMLButtonElement;
const shareCodeEl = document.getElementById('share-code') as HTMLButtonElement;

/**
 * Build the link, put it on the clipboard, and say so.
 *
 * The top bar has one button for this. Link versus plain code is a
 * distinction about storage, too fine to ask someone to work out from a top
 * bar, so copying the code is a second button inside the dialog, where there
 * is room to say what it is.
 *
 * The copy happens before the dialog opens rather than on a button inside it.
 * Clipboard writes need a user gesture and this click is one; deferring to a
 * second click inside a modal spends that gesture on opening the modal.
 */
async function handleShare(): Promise<void> {
  usage.count('use', 'share');
  const { code, added, clash } = withRig(editorView.state.doc.toString(), getRig());
  let url: string;
  try {
    url = await encodeShareLink(code);
  } catch (err) {
    setStatus('error', `couldn't build a share link: ${(err as Error).message}`);
    return;
  }

  shareUrlEl.value = url;
  shareNoteEl.textContent = url.length > LONG_LINK_CHARS
    ? `${url.length} characters. Some chat apps cut links this long. Send the code instead for a long scene.`
    : `${url.length} characters. The whole scene is in the link, so it cannot expire.`;
  if (added > 0) shareNoteEl.textContent += ' The lights it uses from my rig are written at the top of it.';
  if (clash !== undefined) {
    shareNoteEl.textContent += ` It uses lights from my rig and has its own ${clash}, so those lights could not be written in. `
      + `Rename ${clash} in the scene first, or it will not run for anyone else.`;
  }

  const copied = await copyText(url);
  // The link is on screen and selected either way, so a browser that refuses
  // the clipboard leaves something to do rather than nothing.
  shareResultEl.textContent = copied
    ? '✓ link copied to the clipboard'
    : 'clipboard unavailable · the link is selected below to copy by hand';
  shareResultEl.classList.toggle('ok', copied);
  shareCopyEl.textContent = 'copy link';
  shareCodeEl.textContent = 'copy the code instead';

  shareDialogEl.showModal();
  shareUrlEl.select();
}

/** Copy the link again, for a second paste or a first one that did not take. */
shareCopyEl.addEventListener('click', () => {
  void (async (): Promise<void> => {
    if (await copyText(shareUrlEl.value)) {
      flashCopied(shareCopyEl, 'copy link');
      shareResultEl.textContent = '✓ link copied to the clipboard';
      return;
    }
    shareCopyEl.textContent = 'copy it by hand';
    shareUrlEl.select();
  })();
});

/**
 * The scene as text rather than as a link.
 *
 * A link has a length ceiling and a paste does not: past a couple of thousand
 * characters the link is the worse of the two, and a scene that long is worth
 * keeping in a file of your own.
 */
shareCodeEl.addEventListener('click', () => {
  void (async (): Promise<void> => {
    const { code } = withRig(editorView.state.doc.toString(), getRig());
    if (await copyText(code)) {
      flashCopied(shareCodeEl, 'copy the code instead');
      shareResultEl.textContent = '✓ code copied to the clipboard';
      setStatus('ok', `copied ${code.length} characters · paste it somewhere you keep files`);
      return;
    }
    shareCodeEl.textContent = 'clipboard unavailable';
  })();
});

sceneShareEl.addEventListener('click', () => { void handleShare(); });

// ─── Bundled examples ────────────────────────────────────────────────────────
// The demos that ship with gobo. They are source, not saved state: loading one
// fills the working buffer and from that moment it is the user's buffer.
//
// They are listed under the panel's scenes tab rather than a menu of
// their own, so the scenes sit next to the reference that explains them. The
// panel announces a click; deciding what that does to the buffer is here.

/** Load a bundled scene into the working buffer, warning about unsaved work.
 *  `source` is 'link' for a short link to one, which never starts it. */
async function loadExample(ex: Example, source: 'example' | 'link' = 'example'): Promise<void> {
  // Opening the link again, or a refresh that still carries it, finds the
  // scene already there and possibly running.
  if (ex.code === editorView.state.doc.toString()) {
    saveExample(ex.id, ex.code);
    _dirtySinceFileSave = false;
    sayAlreadyHere(`example: ${ex.label}`);
    if (planLoad({ onLoad: getSettings().onLoad, source, running: isRunning() }).run) void runEval(ex.code);
    return;
  }
  if (!await confirmReplace(`Load the "${ex.label}" example?`, source)) {
    setStatus('', 'example not loaded · nothing replaced');
    return;
  }
  replaceBuffer(ex.code, `example: ${ex.label}`, source);
  usage.count('example', ex.id);
}

// ─── Shared scenes ───────────────────────────────────────────────────────────
// Scene code is evaluated with full page privileges (SECURITY.md,
// packages/core/src/eval.ts), so a scene that arrived in a link can read what
// is saved on this origin and repoint DMX output.
//
// A shared scene is never auto-run, and opening one asks before it replaces
// the buffer, so nothing from a link executes until the user presses
// ctrl+enter on code they can see. There is no warning banner on top of that:
// it would put a paragraph of reading in the way on every open.

/** Whether this session started from a link, so the ready message does not
 *  overwrite the line saying so. */
let _openedFromLink = false;

/**
 * Act on the URL hash, if there is one: at boot, and whenever a link is pasted
 * into the open tab.
 *
 * Never auto-runs the code, and never replaces unsaved work without asking.
 */
async function handleArrival(loading: boolean): Promise<void> {
  const arrival = readArrival(globalThis.location?.hash ?? '');
  if (arrival === null) return;

  // A short link to a bundled scene, gobolive.cc/#example=showcase: the same
  // as picking it in the panel's scenes tab, except that it never runs
  // by itself.
  if (arrival.kind === 'example') {
    clearShareFromLocation();
    const ex = getExample(arrival.id);
    _openedFromLink = true;
    if (!ex) {
      setStatus('error', `no bundled example called "${arrival.id}"`);
      return;
    }
    await loadExample(ex, 'link');
    return;
  }

  // gobolive.cc/#docs=fixtures. Nothing to do with the scene, which stays.
  if (arrival.kind === 'docs') {
    clearShareFromLocation();
    openDocs(arrival.topic);
    return;
  }

  if (arrival.kind === 'usage-off') {
    clearShareFromLocation();
    _openedFromLink = true;
    usage.choose('off');
    setStatus('ok', 'usage data is off in this browser · settings turns it back on');
    return;
  }

  // Read before the decode, which takes a moment.
  const own = isOwnHash();
  const shared = await decodeShareFromLocation();
  if (shared === null) {
    // A link that is there but does not read is said out loud; otherwise the
    // scene already in the editor stays up and looks like the one linked.
    if (hasSharePayload()) {
      clearShareFromLocation();
      _openedFromLink = true;
      usage.problem('link');
      setStatus('error', 'this share link could not be read: it was probably cut short or changed when it was copied. Your scene is untouched.');
    }
    return;
  }

  const buffer = editorView.state.doc.toString();
  // The address has the rig's lines in it as well, for whoever it is sent to.
  const incoming = shared.code === withRig(buffer, getRig()).code ? buffer : shared.code;
  const place = placeScene({ incoming, buffer, own, loading });
  // Already here, or this tab's own last run with newer edits on top. Marked
  // as this tab's from now on, so the next refresh does not ask about it.
  if (place !== 'open') {
    writeOwnHash(globalThis.location.hash);
    return;
  }

  _openedFromLink = true;
  if (!await confirmReplace('Open the shared scene?', 'link')) {
    // The link stays in the address bar. It is the only copy of somebody
    // else's scene the page has, and keeping it lets the user secure their own
    // work first and open the link afterwards. A refresh asks again, which is
    // the lesser cost.
    setStatus('', 'shared scene not loaded · your work is untouched, the link is still in the address bar');
    return;
  }
  // Stripped only once it has been taken, so a refresh does not offer to
  // replace the scene with itself.
  clearShareFromLocation();
  replaceBuffer(shared.code, 'shared scene · read it first', 'link');
  usage.count('use', 'shared-scene');
}

// ─── Legacy scenes notice ────────────────────────────────────────────────────
// Scenes saved under the pre-0.3 multi-scene model. Their storage keys are
// only read (see listLegacyScenes), never written or cleared. The panel offers
// to take copies out as files; dismissing it changes nothing but whether the
// panel appears again.

function closeLegacyNotice(): void {
  legacyNoticeEl.classList.remove('open');
  legacyNoticeEl.setAttribute('aria-hidden', 'true');
  dismissLegacyNotice();
}

function mountLegacyNotice(): void {
  const scenes = listLegacyScenes();
  if (scenes.length === 0 || legacyNoticeDismissed()) return;

  for (const scene of scenes) {
    const row = document.createElement('div');
    row.className = 'legacy-row';

    const name = document.createElement('span');
    name.className = 'legacy-row-name';
    name.textContent = scene.name;   // user data, possibly odd: text only
    name.title = scene.name;

    const size = document.createElement('span');
    size.className = 'legacy-row-size';
    size.textContent = `${Math.max(1, Math.round(scene.code.length / 1024))} kB`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scene-action';
    btn.textContent = 'download';
    btn.addEventListener('click', () => {
      downloadScene(scene.name, scene.code);
      setStatus('ok', `downloaded ${shortFilename(sceneFilename(scene.name))}`);
    });

    row.append(name, size, btn);
    legacyListEl.appendChild(row);
  }

  legacyDownloadAllEl.addEventListener('click', () => {
    // Spaced out rather than fired in a burst: browsers treat several
    // downloads from one gesture as "multiple downloads" and may drop all but
    // the first, so each file gets its own turn.
    scenes.forEach((scene, i) => {
      setTimeout(() => downloadScene(scene.name, scene.code), i * 400);
    });
    setStatus('ok', `downloading ${scenes.length} old scene${scenes.length === 1 ? '' : 's'} as .js files · your browser may ask to allow multiple files`);
  });

  legacyCloseEl.addEventListener('click', closeLegacyNotice);
  legacyDismissEl.addEventListener('click', closeLegacyNotice);

  legacyNoticeEl.classList.add('open');
  legacyNoticeEl.setAttribute('aria-hidden', 'false');
}

// ─── Report a problem ────────────────────────────────────────────────────────
// What the bug form's environment field is filled with. Read at the moment the
// button is pressed, so it describes the setup as it is while something is
// wrong, not as it was at load. What goes in, and what is kept out, is in
// report.ts: a report is public, so this names the setup and nothing of yours.

function currentEnvironment(): Environment {
  const nav = navigator as Navigator & {
    userAgentData?: { brands?: { brand: string; version: string }[]; platform?: string };
  };
  const desktop = isDesktopBuild();
  const connector = getConnectorInfo();
  return {
    version: APP_VERSION,
    route: routeName({ desktop, hostname: window.location.hostname, port: window.location.port }),
    browser: browserName(nav.userAgent, nav.userAgentData?.brands),
    system: systemName(nav.userAgent, nav.userAgentData?.platform),
    output: currentOutputId() ?? 'none chosen',
    connector: connector
      ? (connector.version ?? 'connected, too old to say its version')
      : desktop ? 'built into the app, not connected' : 'not connected',
    localAccess: servedLocally() ? 'not asked (served from this computer)' : getLocalAccess(),
  };
}

// ─── The side panel ──────────────────────────────────────────────────────────
// One panel: the reference, the scenes, the fixture library, the outputs, the
// settings and the log, with one search over all of it.
//
// panel.ts owns the shell. Each module below renders into the page it is
// handed and is told when that page comes into view.

const panelEl        = document.getElementById('panel')         as HTMLElement;
const searchBodyEl   = document.getElementById('search-body')   as HTMLElement;
const docsBodyEl     = document.getElementById('docs-body')     as HTMLElement;
const scenesBodyEl   = document.getElementById('scenes-body')   as HTMLElement;
const libraryBodyEl  = document.getElementById('library-body')  as HTMLElement;
const logBodyEl      = document.getElementById('log-body')      as HTMLElement;
const outputsBodyEl  = document.getElementById('outputs-body')  as HTMLElement;
const settingsBodyEl = document.getElementById('settings-body') as HTMLElement;

// Declared before the pages are mounted, because each of them asks whether it
// is the one on screen and the panel does not exist yet at that point. Null
// until mountPanel() returns, which is before anything can be clicked.
let _panel: PanelHost | null = null;
const pageIsOpen = (id: string) => (): boolean => _panel?.isOpen(id) ?? false;

const docsPanel = renderDocs(docsBodyEl);
const scenesPanel = renderScenes(scenesBodyEl);
wireRows(searchBodyEl);

/** Open the docs at a tab, a section, or whatever a word finds. */
function openDocs(topic: string): void {
  const target = docsTarget(topic);
  if ('page' in target) { _panel?.open(target.page); return; }
  // Opened first: a section can only be scrolled to while it is on screen.
  _panel?.open('docs');
  if ('search' in target) _panel?.search(target.search);
  else docsPanel.show(target);
}
panelEl.addEventListener(DOCS_TOPIC_EVENT, (ev) => openDocs((ev as CustomEvent<string>).detail));

// Raised when a row for a bundled scene is clicked, on its own page or in a
// search. It carries the id rather than the scene itself, so an unknown id
// fails visibly here instead of quietly loading the wrong thing.
panelEl.addEventListener('gobo:load-example', (ev) => {
  const id = (ev as CustomEvent<string>).detail;
  const ex = getExample(id);
  if (!ex) {
    setStatus('error', `no bundled example called "${id}"`);
    return;
  }
  void loadExample(ex);
});

panelEl.addEventListener('gobo:open-recent', (ev) => {
  void openRecent((ev as CustomEvent<string>).detail);
});
panelEl.addEventListener('gobo:forget-recent', (ev) => {
  _forgotten = recent.remove((ev as CustomEvent<string>).detail) ?? null;
  showRecent();
});
panelEl.addEventListener('gobo:restore-recent', () => {
  if (_forgotten) recent.restore(_forgotten);
  _forgotten = null;
  showRecent();
});
scenesBodyEl.addEventListener(PANEL_OPEN_EVENT, () => {
  _forgotten = null;
  showRecent();
});

panelEl.addEventListener('gobo:scene-action', (ev) => {
  const action = (ev as CustomEvent<SceneAction>).detail;
  if (action === 'new') void handleNewScene();
  else if (action === 'open') void handleOpenFile();
  else void handleSaveFile(true);
});

panelEl.addEventListener('gobo:try-example', (ev) => {
  tryExample((ev as CustomEvent<string>).detail);
});

const libraryPanel = mountLibraryPanel({
  bodyEl: libraryBodyEl,
  resultsEl: searchBodyEl,
  getDoc: () => `${getRig()}\n${editorView.state.doc.toString()}`,
  onPatch: insertPatch,
  onLibrary: () => {
    const input = document.getElementById('panel-search') as HTMLInputElement;
    if (input.value.trim() !== '') input.dispatchEvent(new Event('input'));
  },
});
const rigBox = mountRigBox({ bodyEl: libraryBodyEl, getScene: () => editorView.state.doc.toString() });

// Recording starts before anything else runs, so a failure during start-up is
// already in the log by the time anyone opens it.
mountConsolePanel({
  bodyEl: logBodyEl,
  isOpen: pageIsOpen('log'),
  // In the desktop app this new window is handed to the system browser.
  onReport: () => { usage.count('use', 'report-problem'); window.open(reportUrl(currentEnvironment()), '_blank', 'noopener'); },
});

const settingsPanel = mountSettingsPanel({ bodyEl: settingsBodyEl, usage });

// Kept in _outputsPanel so the connection listeners can repaint it.
_outputsPanel = mountOutputsPanel({
  bodyEl: outputsBodyEl,
  isOpen: pageIsOpen('outputs'),
  // Choosing a serial port needs a user gesture, and a click on the panel row
  // is one, so the row can share the top-bar button's handler.
  onUsbRequest: () => { void handleUsbButton(); },
  onUseCode: useOutputCode,
  onUseControl: useControl,
});

const PANEL_PAGES = new Map<HTMLElement, string>([
  [docsBodyEl, 'docs'], [scenesBodyEl, 'scenes'], [libraryBodyEl, 'fixtures'],
  [outputsBodyEl, 'outputs'], [settingsBodyEl, 'settings'], [logBodyEl, 'log'],
]);

_panel = mountPanel({
  // On a touch screen the caret would bring the keyboard up over the scene.
  onClose: () => { if (!isTouchOnly()) editorView.focus(); },
  shellEl:  panelEl,
  tabsEl:   document.getElementById('panel-tabs')   as HTMLElement,
  closeEl:  document.getElementById('panel-close')  as HTMLButtonElement,
  toggleEl: document.getElementById('panel-toggle') as HTMLButtonElement,
  pages: [
    { id: 'docs', label: 'docs', bodyEl: docsBodyEl, find: true,
      title: 'every function a scene can call, and how to start' },
    { id: 'scenes', label: 'scenes', bodyEl: scenesBodyEl, find: true,
      title: 'new, open and save, the scenes you had before, and the bundled ones' },
    { id: 'fixtures', label: 'fixtures', bodyEl: libraryBodyEl, find: true,
      title: 'my rig, and the lights you can add to a scene' },
    { id: 'outputs', label: 'outputs', bodyEl: outputsBodyEl,
      title: 'where light is going and whether it is arriving, and MIDI coming in' },
    { id: 'settings', label: 'settings', bodyEl: settingsBodyEl },
    { id: 'log', label: 'log', bodyEl: logBodyEl,
      title: 'what the scene has printed, and what went wrong' },
  ],
  search: {
    inputEl: document.getElementById('panel-search') as HTMLInputElement,
    clearEl: document.getElementById('panel-search-clear') as HTMLButtonElement,
    resultsEl: searchBodyEl,
    render: mountPanelSearch({
      bodyEl: searchBodyEl, places: panelPlaces, fixtures: libraryPanel.search, onSearch: searchNote(usage),
    }),
  },
});

panelEl.addEventListener(PANEL_OPEN_EVENT, (ev) => {
  const id = PANEL_PAGES.get(ev.target as HTMLElement);
  if (id !== undefined) usage.count('panel', id);
});

/** Everywhere the panel's search can go that is not an entry of the docs. */
function panelPlaces(): Place[] {
  const output = (id: string): void => {
    _panel?.open('outputs');
    outputsBodyEl.querySelector(`[data-output="${id}"]`)?.scrollIntoView({ block: 'center' });
  };
  return [
    ...recent.list().map((s) => ({
      name: recentName(s.code), about: `yours, from ${ago(s.at, Date.now())}`, tab: 'scenes',
      go: () => { void openRecent(s.id); },
    })),
    ...EXAMPLES.map((ex) => ({
      name: ex.label, about: ex.blurb, tab: 'scenes', go: () => { void loadExample(ex); },
    })),
    ...OUTPUTS.map((o) => ({ name: o.label, about: o.plain, tab: 'outputs', go: () => output(o.id) })),
    { name: 'midi in', about: 'Faders, knobs and pads from a controller, and following a clock.', tab: 'outputs', go: () => output('midi') },
    ...settingsPanel.list().map((s) => ({
      name: s.label, about: s.hint, tab: 'settings',
      go: () => { _panel?.open('settings'); s.show(); },
    })),
  ];
}

// The connection light also opens the outputs tab. It is what a lighting
// person looks at when the rig is dark.
outputStatusEl.addEventListener('click', () => _panel?.toggle('outputs'));
// The welcome page's "connect your lights" goes to the live panel, not a doc.
document.addEventListener(OPEN_PANEL_EVENT, (e) => {
  const id = (e as CustomEvent<string>).detail;
  if (id) _panel?.open(id);
});

// An error on the bar is usually longer than the bar. Clicking it opens the
// log, which has the whole thing; the hover title has it too, for anyone who
// would rather not lose the editor width. Wired here rather than in
// setStatus so the handler is installed once instead of per message.
evalStatusEl.addEventListener('click', () => {
  if (evalStatusEl.classList.contains('clickable')) _panel?.open('log');
});

// Re-apply the theme whenever the setting changes. Other settings are read at
// the point of use and need no subscription; themes need one because they
// write CSS variables onto :root to take effect.
let _settingsBefore = getSettings();
onSettingsChange((s) => {
  noteSettings(usage, _settingsBefore, s);
  _settingsBefore = s;
  applyTheme(s.theme, { black: s.blackBackground });
  applyFontSize(s.fontSize);
  applyFont(s.font);
  applyPanelSide(s.panelSide);
  goboEditor.setPrefs(editorPrefs());
  applyAnimations(s.animations);
});

// After every successful eval, any new defineFixture() calls land in the
// runtime registry. Refresh the library panel so those show up in the
// "Defined this session" section as save-able.
const _refreshLibraryAfterEval = (): void => libraryPanel.refresh();

// ─── Minimal view ────────────────────────────────────────────────────────────
// One key hides everything that is not the code: the top bar, the sim panel
// and the level strip. The screen lights stay, because a scene using screen()
// is aiming at them and they are output. So does the status bar, where a
// pattern error turns up mid-set.
//
// Strudel calls this zen mode; "minimal view" says what it is to someone who
// has not met strudel. Three ways in: alt+m, the button in the bar, and
// clicking the mark on the left (Strudel's own gesture). What it hides is
// tucked away and comes back on hover (the CSS in style.css), so nothing is
// out of reach while it is on.
//
// Bound on the document, not in the editor's keymap: a CodeMirror keymap only
// fires while the editor has focus. Tests that focus the editor before
// pressing a key will not catch that.
//
// alt+m rather than a ctrl+shift combination: ctrl+shift+m switches profile in
// Chrome and opens responsive mode in Firefox, and a page cannot take either
// back. CodeMirror's default keymap binds alt+l, alt+shift+a, ctrl+m and, on
// macOS, shift+alt+m; the autocomplete keymap binds no alt at all. Plain alt+m
// is bound by none of them. Shift is rejected below because shift+alt+m is
// macOS's tab-focus toggle, and taking it would cost an accessibility control.
//
// Not persisted: the Settings type in settings.ts has no key for it, so the
// view starts off on every load. That is the safer default, since nobody then
// opens gobo into a window with no controls and has to work out why.


const zenExitEl = document.getElementById('zen-exit') as HTMLButtonElement;
const zenToggleEl = document.getElementById('zen-toggle') as HTMLButtonElement;
const wordmarkEl = document.getElementById('wordmark') as HTMLButtonElement;

let _zenMode = false;

function setZenMode(on: boolean): void {
  _zenMode = on;
  document.body.classList.toggle('zen-mode', on);
  // Which parts the view hides are settings; the key stays a single toggle.
  // Read on every toggle rather than cached, so changing a setting with the
  // view open takes effect when it is next turned on.
  const s = getSettings();
  document.body.classList.toggle('zen-hide-chrome', on && s.zenHideChrome);
  document.body.classList.toggle('zen-hide-sim', on && s.zenHideSim);
  document.body.classList.toggle('zen-hide-levels', on && s.zenHideLevels);
  document.body.classList.toggle('zen-hide-cues', on && s.zenHideCues);
  document.body.classList.toggle('zen-hide-status', on && s.zenHideStatus);
  document.body.classList.toggle('zen-black', on && s.zenBlackBackground);
  zenToggleEl.setAttribute('aria-pressed', String(on));
  wordmarkEl.setAttribute('aria-pressed', String(on));
  // The exit button is the only thing on screen naming this mode, and clicking
  // it is the way out, so forgetting the key does not strand anyone.
  zenExitEl.hidden = !on;
  if (!on) return;
  usage.count('use', 'minimal-view');
  // A panel left open would sit over the code this view is for. It is a
  // hover away: the button that opens it is in the tucked-away top bar.
  _panel?.close();
  // Whatever had focus may have just become display:none, which drops focus to
  // the body. The code is the only thing left to type into.
  editorView.focus();
}

document.addEventListener('keydown', (e) => {
  // Ctrl is rejected as well as the other modifiers because Windows sends
  // ctrl+alt for AltGr, so an international layout typing a character on that
  // key must not toggle the layout out from under the typist.
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  // Either identifier matches. e.code is the physical key, which holds up
  // where alt composes a character (alt+m is µ on macOS) or the layout is
  // not Latin. e.key covers the sources that send no code at all: on-screen
  // keyboards, some remote-desktop clients, and the browser automation this was
  // tested through, all of which would otherwise find the shortcut dead.
  if (e.code !== 'KeyM' && e.key.toLowerCase() !== 'm') return;
  // Holding the key repeats at the OS rate, which would strobe the layout.
  if (e.repeat) return;
  e.preventDefault();
  setZenMode(!_zenMode);
});

zenExitEl.addEventListener('click', () => setZenMode(false));
zenToggleEl.addEventListener('click', () => setZenMode(!_zenMode));
wordmarkEl.addEventListener('click', () => setZenMode(!_zenMode));

// ─── Init ────────────────────────────────────────────────────────────────────

// Register the bundled public-library fixtures so `fixture(1, 'any-public-id')`
// works without clicking "add" first. Public fixtures go in first; the user's
// localStorage library is restored next so a user-pinned version of a public
// id (if any) wins.
registerPublicFixtures();

// Nothing updates the desktop app automatically, so it asks GitHub whether a
// newer release is out and says so in the top bar. See app-update.ts.
document.getElementById('get-app')!.hidden = isDesktopBuild() || servedLocally() || isHandheld();

if (isDesktopBuild()) {
  const desktopVersion = (globalThis as { gobo?: { version?: string } }).gobo?.version ?? 'unknown';
  void mountAppUpdate({
    button: document.getElementById('app-update') as HTMLButtonElement,
    current: desktopVersion,
  });
}
restoreLibraryFixtures();

// Resolve the connection light once at boot. The markup ships reading
// "disconnected", which is wrong before a scene has chosen any output at all.
refreshOutputIndicator();

// Defensive: ensure the scheduler is in the stopped state on boot. Vite's
// HMR can keep the worker / animation loop alive across reloads in dev,
// which makes the page look like it's "already playing" before the user
// hits Ctrl+Enter. Calling stop() unconditionally is a no-op on a cold
// load and a reset under HMR.
runStop();
refreshSimEmpty();

// One-time offer to export the pre-0.3 multi-scene saves as files. Reads the
// legacy keys; never writes or clears them.
mountLegacyNotice();

// Lights the scene names out of the library, so hovering one says what it is
// before the first run. Nothing is fetched for a scene that names none.
void lightsFor(`${getRig()}\n${editorView.state.doc.toString()}`)?.catch(() => { /* the run says so */ });

// Before the hash is read and taken away: a link to a scene is where a visit
// came from.
const _arrivedBy = readArrival(globalThis.location?.hash ?? '');
const _sharedVisit = _arrivedBy?.kind === 'example' || (_arrivedBy?.kind === 'maybe-scene' && !isOwnHash());

// A scene may have arrived in the URL hash. Handled after the editor and the
// stop above exist, so the incoming code lands in a halted app. It is loaded
// for the user to read, never started for them.
void handleArrival(true);

// After the hash, which may be the one that turns it off.
startUsage('editor', APP_VERSION, _sharedVisit);
const outputWatch = new OutputWatch(usage);
beforeLeaving(() => outputWatch.leave(performance.now()));

/** Off the clock that runs the lights, and seldom. */
setInterval(() => whenIdle(() => {
  if (!usage.on) return;
  outputWatch.look({
    running: isRunning(),
    id: currentOutputId(),
    delivered: describeOutput()?.delivered ?? false,
    failing: getConnectorProblems().some((p) => p.level === 'error'),
  }, performance.now());
  if (isFollowingClock()) usage.count('use', 'midi-clock');
  if (_queryFailureMsg !== null) usage.problem('scene-running');
}), 5_000);

// A link pasted into a tab that already has gobo open changes only the hash,
// which is a same-document navigation: nothing reloads, so the boot handler
// never runs. Without this listener the scene would not arrive, the address
// bar would keep a payload nobody read, and no message would say why. Pasting
// a link into the tab you are already in is an ordinary way to open one.
//
// replaceState does not fire this event, so the permalink the app writes after
// every successful run cannot trigger it; only a navigation the user made can.
window.addEventListener('hashchange', () => {
  void handleArrival(false);
});

_engine = initStrudel().finally(() => { _engineSettled = true; }).then(() => {
  // No pattern engine means no waveforms, and evalCode() refuses every run
  // rather than resolving scenes to something else. Say so in the status bar
  // and leave it there.
  if (!isStrudelReady()) {
    setStatus('error', `pattern engine failed to load: ${getStrudelError() ?? 'unknown error'}`);
    usage.problem('engine', { message: breakage(new Error(getStrudelError() ?? '')) });
    return;
  }
  console.log('[gobo] ready');
  // Don't stomp what the shared-scene flow put here. These two resolve in
  // whichever order the network decides, and its message, that the code on
  // screen came from a link, says more than the generic hint.
  if (!_openedFromLink) {
    setStatus('', readyHint(isTouchOnly(), getSettings().blockEval));
  }
});

// ─── USB DMX ─────────────────────────────────────────────────────────────────
//
// The one output that needs nothing installed: WebSerial talks to an Enttec
// DMX USB Pro style interface directly. Choosing the device needs a user
// gesture, so a scene cannot do it and something has to be clicked; that
// something is the usb row in the outputs panel, alongside the other five
// outputs, rather than a button of its own in the top bar.

onUsbStatusChange(() => {
  // The panel draws the connected state from isUsbConnected(), so a change
  // only has to make it repaint.
  _outputsPanel?.refresh();
});

// Reopen an interface this origin has already been granted, without asking
// again. Browsers remember the grant but not the open port, so without this a
// reload would leave a plugged-in box disconnected until someone clicked
// through the chooser a second time. Nothing is prompted here: getPorts() only ever
// returns devices the user has already picked, so this is silent when there
// are none, and silent when it fails.
watchUsbPorts();
void reconnectUsbDmx().then((reconnected) => {
  if (reconnected) setStatus('ok', 'usb interface reconnected');
});

// The same for MIDI in, when it was on last time and the browser still allows
// it.
onMidiStatusChange(() => _outputsPanel?.refresh());
void restoreMidi();

/**
 * Turn MIDI on for a scene that uses it. A run is somebody pressing a key,
 * which is what the browser wants before it will ask them, so there is no
 * setting to find first.
 */
function turnOnMidiIfUsed(sayIfOn: boolean): void {
  if (!midiAskedFor() || isMidiEnabled()) return;
  void enableMidi().then(
    () => { usage.count('use', 'midi'); if (sayIfOn) setStatus('ok', 'midi is on · the scene is listening for your faders and pads'); },
    (err: unknown) => {
      const why = (err as Error).name === 'NotAllowedError' || (err as Error).name === 'SecurityError'
        ? 'The browser is not letting this page use MIDI. Allow it from the icon beside the address, then run again.'
        : (err as Error).message;
      console.warn(`[gobo] midi: ${why}`);
      usage.problem('midi');
      if (sayIfOn) setStatus('error', why);
    },
  );
}

/**
 * The next fader to move, or pad to be hit, writes its number where the cursor
 * is waiting for one. It does not run the scene. See midi-learn.ts.
 */
onMidiInput((control) => {
  _outputsPanel?.midiMoved(control);
  const { main } = editorView.state.selection;
  if (!main.empty) return;
  const spot = learnSpot(editorView.state.doc.toString(), main.head);
  if (spot === null || !fits(spot, control)) return;
  writeControl(String(control.number), spot.from, spot.to, control);
});

/** Put a control into the scene at the cursor, for the panel's list. */
function useControl(control: MidiControl): void {
  const { main } = editorView.state.selection;
  const spot = learnSpot(editorView.state.doc.toString(), main.head);
  if (spot !== null && fits(spot, control)) writeControl(String(control.number), spot.from, spot.to, control);
  else writeControl(controlCall(control), main.from, main.to, control);
  editorView.focus();
}

function writeControl(insert: string, from: number, to: number, control: MidiControl): void {
  editorView.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true });
  usage.count('use', 'midi-learn');
  setStatus('', `${control.kind} ${control.number} is in the scene · ${runKeys()} to run it`);
}

/** Connect or disconnect the interface. Called by the outputs panel's usb
 *  row, which is why it is a named function rather than an inline handler. */
async function handleUsbButton(): Promise<void> {
  if (isUsbConnected()) {
    await disconnectUsbDmx();
    setStatus('', 'usb interface disconnected');
    return;
  }
  if (!isUsbDmxSupported()) {
    setStatus('error', 'this browser has no WebSerial · use Chrome or Edge');
    return;
  }
  try {
    await connectUsbDmx();
    setStatus('ok', 'usb interface connected · add usb() to your scene and press ' + runKeys());
  } catch (err) {
    // Cancelling the chooser is the common case and is not an error.
    const msg = err instanceof Error ? err.message : String(err);
    if (/No port selected|cancell?ed/i.test(msg)) setStatus('', 'no interface chosen');
    else {
      usage.problem('usb');
      setStatus('error', `could not open the interface: ${msg}`);
    }
  }
}


// ─── Connector prompt ────────────────────────────────────────────────────────
//
// A browser cannot open a UDP socket, so Art-Net and sACN need a native helper.
// Someone running from a checkout has one command for that. Someone on the
// hosted site has no repository to run anything from, and an npm command is no
// use to them, so they get the app, or the connector where there is no app.

// appFor(), hasSeenConnector() and rememberConnector() come from outputs.ts, which the panel reads from too, so the banner and the
// panel cannot drift apart on what to offer or whom to offer it to.

/**
 * How long to let the socket finish connecting before calling it a failure.
 *
 * Pressing ctrl+enter as the page loads beats the WebSocket to it, so declaring
 * "nothing is listening" straight away would flash a download prompt at someone
 * whose connector is running.
 */
const CONNECT_GRACE_MS = 2500;
let _connectorPromptTimer: ReturnType<typeof setTimeout> | null = null;

function undeliveredHint(): string {
  const out = describeOutput();
  if (out?.short === 'td()') return 'Is the receiver listening?';
  if (out?.short.startsWith('usb')) return 'Open the outputs panel from the connection light and pick the interface.';
  if (browserBlocksConnector()) {
    return 'Your browser is blocking this page from reaching this computer: allow local network '
      + 'access for this site, or run gobo locally.';
  }
  // A hosted visitor has no checkout to run anything from, so point them at the
  // outputs panel by name: it says what does work here as well as what to get.
  return servedLocally()
    ? 'Start it with: npm start'
    : 'Click the connection light for the outputs panel, which says what works here.';
}

function setConnectorBannerOpen(open: boolean): void {
  connectorBannerEl.classList.toggle('open', open);
  connectorBannerEl.setAttribute('aria-hidden', open ? 'false' : 'true');
}

/** Whether the output being reported is one the connector carries. */
function needsConnector(out: OutputState): boolean {
  return out.short !== 'td()' && out.short !== 'usb()';
}

function showConnectorBanner(target: string): void {
  // Wait out the grace period, and say nothing if the bridge turns up meanwhile.
  if (_connectorPromptTimer) clearTimeout(_connectorPromptTimer);
  _connectorPromptTimer = setTimeout(() => {
    _connectorPromptTimer = null;
    const out = describeOutput();
    if (!out || out.delivered || !needsConnector(out)) {
      setConnectorBannerOpen(false);
      return;
    }
    renderConnectorBanner(target);
  }, CONNECT_GRACE_MS);
}

function renderConnectorBanner(target: string): void {
  connectorBannerLinkEl.href = appFor() === null ? connectorDownloadUrl() : DOWNLOAD_PAGE;
  connectorBannerLinkEl.textContent = appFor() === null ? 'get the connector' : 'get the app';

  if (isHandheld()) {
    connectorBannerTextEl.textContent = blockedOutputMessage(target);
    connectorBannerLinkEl.hidden = true;
    setConnectorBannerOpen(true);
    return;
  }

  if (browserBlocksConnector()) {
    usage.problem('blocked');
    // Offering the download here would send someone to fetch a program they
    // may have running already. The browser's permission is what is missing.
    connectorBannerTextEl.textContent = `${target} is going nowhere. ${BLOCKED_BY_BROWSER}`;
    connectorBannerLinkEl.hidden = true;
    setConnectorBannerOpen(true);
    return;
  }

  usage.problem('no-connector');
  if (hasSeenConnector()) {
    // The connector is installed here but not running.
    connectorBannerTextEl.textContent =
      `Nothing is listening for DMX, so ${target} is going nowhere. The connector has run on this `
      + 'machine before, so start it again. It normally starts itself when you log in.';
    connectorBannerLinkEl.hidden = true;
    setConnectorBannerOpen(true);
    return;
  }
  connectorBannerLinkEl.hidden = false;

  if (servedLocally()) {
    connectorBannerTextEl.textContent =
      `Nothing is listening for DMX, so ${target} is going nowhere. Run npm start, `
      + 'which serves this page and sends the output from one process.';
    connectorBannerLinkEl.hidden = true;
  } else {
    // Same sentence the outputs panel gives for this output, so the banner and
    // the panel agree.
    connectorBannerTextEl.textContent = blockedOutputMessage(target);
  }
  setConnectorBannerOpen(true);
}

connectorBannerDismissEl.addEventListener('click', () => setConnectorBannerOpen(false));

// The banner says one output is blocked. This opens the panel that says which
// outputs are not, which is the more useful answer for anyone unwilling to
// install anything.
connectorBannerMoreEl.addEventListener('click', () => _panel?.open('outputs'));

// Ask the browser once whether this page may reach the computer at all, and
// keep listening. Allowing it takes effect at once rather than after whatever
// the reconnect backoff has stretched to, and every surface that explains the
// connector is redrawn with the new answer.
if (!servedLocally()) {
  onLocalAccessChange((state) => {
    if (state === 'granted') retryBridgeNow();
    refreshOutputStatus();
    if (connectorBannerEl.classList.contains('open')) {
      const out = describeOutput();
      if (out && !out.delivered && needsConnector(out)) renderConnectorBanner(out.short);
      else setConnectorBannerOpen(false);
    }
  });
  void watchLocalAccess();
}

if (!servedLocally()) keepOffline(() => {
  // Never by itself: a reload takes the lights down.
  if (_statusKind !== 'error') setStatus('', 'a new version of gobo is ready · refresh when it suits you');
  else console.log('[gobo] a new version is ready. Refresh when it suits you.');
});

// Once something is listening, the banner closes.

onStatusChange((connected) => {
  if (!connected) return;
  // Seeing one is proof they have it, so never offer the download again.
  rememberConnector();
  if (!isDesktopBuild()) usage.count('use', 'connector');
  if (_connectorPromptTimer) {
    clearTimeout(_connectorPromptTimer);
    _connectorPromptTimer = null;
  }
  setConnectorBannerOpen(false);
});
onUsbStatusChange((connected) => { if (connected) setConnectorBannerOpen(false); });
