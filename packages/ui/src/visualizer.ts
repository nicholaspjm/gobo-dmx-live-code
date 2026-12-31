/**
 * Canvas-based DMX visualizer.
 *
 * Renders 512 vertical bars representing channels 1-512.
 * Updates at ~30 fps with smooth interpolation toward the current value.
 *
 * Colours come from the active theme (COLORS): a bar blends from the accent
 * to accent2 as its value rises.
 */

import { COLORS } from './theme.js';

const TARGET_FPS = 30;
const SMOOTHING = 0.25; // 0 = instant, 1 = never moves
const CHANNEL_COUNT = 512;

let _canvas: HTMLCanvasElement;
let _ctx: CanvasRenderingContext2D;
let _displayValues = new Float32Array(CHANNEL_COUNT); // smoothed 0-255
let _targetValues = new Float32Array(CHANNEL_COUNT);  // from scheduler
let _rafId: number | null = null;
let _lastFrameTime = 0;
const _FRAME_INTERVAL = 1000 / TARGET_FPS;
/** The size and colours last drawn. Empty when the canvas has to be drawn again. */
let _drawn = '';
/** Closer to its target than this, a bar is there: it is under a tenth of a pixel. */
const SETTLED = 0.05;

export function initVisualizer(canvas: HTMLCanvasElement): void {
  _canvas = canvas;
  _ctx = canvas.getContext('2d')!;
  _displayValues.fill(0);
  _targetValues.fill(0);

  // Watch the canvas itself, not its container: the canvas is what is being
  // measured, and observing the parent misses a change that alters only the
  // canvas's own box.
  const ro = new ResizeObserver(() => resize());
  ro.observe(canvas);
  resize();
  // The browser can drop a canvas's picture, and hands it back blank.
  canvas.addEventListener('contextrestored', () => { _drawn = ''; });

  requestAnimationFrame(renderLoop);
}

export function updateVisualizer(channels: number[]): void {
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    _targetValues[i] = channels[i] ?? 0;
  }
}

/**
 * Match the backing store to the size CSS has given the canvas.
 *
 * Only the width/height ATTRIBUTES are set, never the style: the stylesheet
 * decides how big the strip is, and this follows it. Writing the style as
 * well would overwrite any height set in CSS on the next resize, and the
 * canvas would always fill its container.
 */
function resize(): void {
  const rect = _canvas.getBoundingClientRect();
  // A hidden or not-yet-laid-out canvas measures 0, and a zero-sized backing
  // store throws on some draw calls, so never go below one pixel.
  _canvas.width = Math.max(1, Math.round(rect.width * devicePixelRatio));
  _canvas.height = Math.max(1, Math.round(rect.height * devicePixelRatio));
  // Setting either one clears the canvas, even to the size it was.
  _drawn = '';
}

function renderLoop(now: number): void {
  _rafId = requestAnimationFrame(renderLoop);

  if (now - _lastFrameTime < _FRAME_INTERVAL) return;
  _lastFrameTime = now;

  // Nothing on screen to update. The performance view hides the strip with
  // display:none, which the resize observer sees as a zero-sized canvas, and
  // resize() floors the backing store at one pixel. Smoothing 512 values and
  // drawing 512 bars into that, thirty times a second, on a machine that is
  // also driving a show, is wasted work. A backgrounded tab needs no handling
  // here: the browser stops calling rAF by itself.
  //
  // The values are carried across rather than frozen, so the strip shows the
  // rig as it is the instant it comes back instead of sliding up from wherever
  // it was when it went away.
  if (_canvas.width <= 1) {
    _displayValues.set(_targetValues);
    return;
  }

  // Smooth toward targets
  let moved = false;
  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const gap = _targetValues[i] - _displayValues[i];
    if (gap === 0) continue;
    moved = true;
    _displayValues[i] = Math.abs(gap) < SETTLED ? _targetValues[i] : _displayValues[i] + gap * (1 - SMOOTHING);
  }

  // A stopped or still scene looks the same every frame. Drawing it again
  // thirty times a second kept the machine awake for nothing.
  const look = [_canvas.width, _canvas.height, COLORS.surface, COLORS.accent, COLORS.accent2, COLORS.border].join();
  if (!moved && look === _drawn) return;
  _drawn = look;
  draw();
}

function draw(): void {
  const w = _canvas.width;
  const h = _canvas.height;

  // Background
  _ctx.fillStyle = COLORS.surface;
  _ctx.fillRect(0, 0, w, h);

  if (w < 1 || h < 1) return;

  const barW = w / CHANNEL_COUNT;
  const maxH = h - 4; // leave 2px top/bottom padding

  // Parse accent color for gradient
  const accentRgb = hexToRgb(COLORS.accent);
  const accent2Rgb = hexToRgb(COLORS.accent2);
  const dimRgb = hexToRgb(COLORS.border);

  for (let i = 0; i < CHANNEL_COUNT; i++) {
    const value = _displayValues[i];
    if (value < 0.5) {
      // Very dim: draw a tick mark instead of a bar
      const t = value / 0.5;
      _ctx.fillStyle = `rgba(${dimRgb},${0.3 + t * 0.3})`;
      _ctx.fillRect(i * barW, h - 2, Math.max(1, barW - 0.5), 2);
      continue;
    }

    const t = value / 255; // 0-1
    const barH = Math.max(2, t * maxH);
    const x = i * barW;
    const y = h - barH;

    // Colour: blend accent → accent2 as the value increases
    const r = Math.round(lerp(accentRgb[0], accent2Rgb[0], t));
    const g = Math.round(lerp(accentRgb[1], accent2Rgb[1], t));
    const b = Math.round(lerp(accentRgb[2], accent2Rgb[2], t));
    const alpha = 0.5 + t * 0.5;

    _ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
    _ctx.fillRect(x, y, Math.max(1, barW - 0.5), barH);

    // Bright top cap for lit channels
    if (t > 0.05) {
      _ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(1, alpha + 0.4)})`;
      _ctx.fillRect(x, y, Math.max(1, barW - 0.5), Math.min(2, barH));
    }
  }

  // Channel number labels every 64 channels
  _ctx.fillStyle = COLORS.textMuted;
  _ctx.font = `${Math.round(9 * devicePixelRatio)}px monospace`;
  _ctx.textAlign = 'left';
  for (let i = 0; i < CHANNEL_COUNT; i += 64) {
    const x = i * barW + 2;
    _ctx.fillText(String(i + 1), x, h - 4);
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

