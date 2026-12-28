import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  buildEnttecFrame,
  isUsbDmxSupported,
  connectUsbDmx,
  disconnectUsbDmx,
  isUsbConnected,
  sendUsbDmx,
  getUsbDroppedFrames,
  isUsbLost,
  reconnectUsbDmx,
  watchUsbPorts,
} from './usb-dmx.js';

/**
 * No USB DMX interface is attached to CI, so the serial API is stubbed. What
 * these tests pin is the part that would be wrong silently on real hardware:
 * the byte layout of the frame, and the behaviour when the port stalls or is
 * unplugged mid-show.
 */

class FakeWriter {
  written: Uint8Array[] = [];
  private pending: Array<() => void> = [];
  constructor(public mode: 'instant' | 'manual' | 'reject' = 'instant') {}
  write(bytes: Uint8Array): Promise<void> {
    this.written.push(bytes);
    if (this.mode === 'reject') return Promise.reject(new Error('device gone'));
    if (this.mode === 'instant') return Promise.resolve();
    return new Promise((resolve) => this.pending.push(resolve));
  }
  flush(): void {
    for (const r of this.pending) r();
    this.pending = [];
  }
  close(): Promise<void> { return Promise.resolve(); }
  releaseLock(): void { /* no lock in the fake */ }
}

function stubSerial(writer: FakeWriter, opts: { failOpen?: boolean } = {}) {
  const port = {
    open: opts.failOpen ? () => Promise.reject(new Error('busy')) : () => Promise.resolve(),
    close: () => Promise.resolve(),
    writable: { getWriter: () => writer },
  };
  (globalThis as unknown as { navigator: unknown }).navigator = {
    serial: {
      requestPort: () => Promise.resolve(port),
      getPorts: () => Promise.resolve([port]),
    },
  };
  return port;
}

/** Connect, and get the dark frame that opens every connection out of the way. */
async function connectPast(out: { written: unknown[]; flush?: () => void }): Promise<void> {
  await connectUsbDmx();
  out.flush?.();
  await new Promise((r) => setTimeout(r, 0));
  out.written.length = 0;
}

beforeEach(async () => {
  await disconnectUsbDmx();
  delete (globalThis as unknown as { navigator?: unknown }).navigator;
});

describe('buildEnttecFrame', () => {
  it('wraps channel data in the Enttec Pro send-DMX message', () => {
    const frame = buildEnttecFrame(new Uint8Array([10, 20, 30]));
    expect(frame[0]).toBe(0x7e);            // start of message
    expect(frame[1]).toBe(6);               // label 6, output only send DMX
    expect(frame[2]).toBe(4);               // length low byte: 3 channels + start code
    expect(frame[3]).toBe(0);               // length high byte
    expect(frame[4]).toBe(0x00);            // DMX start code
    expect([...frame.slice(5, 8)]).toEqual([10, 20, 30]);
    expect(frame[frame.length - 1]).toBe(0xe7);
  });

  it('encodes a full 512 channel universe with the length split across two bytes', () => {
    const frame = buildEnttecFrame(new Uint8Array(512).fill(255));
    // 513 = start code + 512 channels, so low byte 1 and high byte 2.
    expect(frame[2]).toBe(513 & 0xff);
    expect(frame[3]).toBe(513 >> 8);
    expect(frame.length).toBe(512 + 1 + 5);
    expect(frame[frame.length - 1]).toBe(0xe7);
  });

  it('handles an empty universe without producing a malformed frame', () => {
    const frame = buildEnttecFrame(new Uint8Array(0));
    expect(frame[2]).toBe(1);               // just the start code
    expect(frame[0]).toBe(0x7e);
    expect(frame[frame.length - 1]).toBe(0xe7);
  });
});

describe('support detection', () => {
  it('reports unsupported when the browser has no serial API', () => {
    expect(isUsbDmxSupported()).toBe(false);
  });

  it('reports supported once the API is present', () => {
    stubSerial(new FakeWriter());
    expect(isUsbDmxSupported()).toBe(true);
  });

  it('refuses to connect with a message naming the browsers that work', async () => {
    await expect(connectUsbDmx()).rejects.toThrow(/WebSerial/);
  });
});

describe('connecting', () => {
  it('opens the chosen port and reports connected', async () => {
    stubSerial(new FakeWriter());
    await connectUsbDmx();
    expect(isUsbConnected()).toBe(true);
  });

  it('stays disconnected when the port cannot be opened', async () => {
    stubSerial(new FakeWriter(), { failOpen: true });
    await expect(connectUsbDmx()).rejects.toThrow();
    expect(isUsbConnected()).toBe(false);
  });
});

describe('sending', () => {
  it('does nothing when no interface is connected', () => {
    const writer = new FakeWriter();
    expect(() => sendUsbDmx(new Uint8Array(512))).not.toThrow();
    expect(writer.written).toHaveLength(0);
  });

  it('writes one frame per call while the port keeps up', async () => {
    const writer = new FakeWriter('instant');
    stubSerial(writer);
    await connectPast(writer);

    sendUsbDmx(new Uint8Array([1]));
    await Promise.resolve(); await Promise.resolve();
    sendUsbDmx(new Uint8Array([2]));
    await Promise.resolve(); await Promise.resolve();

    expect(writer.written).toHaveLength(2);
  });

  it('holds the newest frame when the interface stalls, rather than losing it', async () => {
    // This used to discard every frame that arrived mid-write. Fine for an
    // ordinary frame, which the next tick corrects — and wrong for the last
    // one, which is why the blackout test below exists.
    const writer = new FakeWriter('manual');
    stubSerial(writer);
    await connectPast(writer);
    const before = getUsbDroppedFrames();

    sendUsbDmx(new Uint8Array([1]));   // in flight, never resolves yet
    sendUsbDmx(new Uint8Array([2]));   // held
    sendUsbDmx(new Uint8Array([3]));   // displaces 2, which never reaches the wire

    // Still one write in flight: holding a frame is not queueing them up.
    expect(writer.written).toHaveLength(1);
    // Only the displaced frame counts as dropped. DMX is state, so superseding
    // an unsent frame with a newer one loses nothing that mattered.
    expect(getUsbDroppedFrames()).toBe(before + 1);

    // Draining sends the held frame by itself, with no further call.
    writer.flush();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(writer.written).toHaveLength(2);
    expect([...writer.written[1].slice(5, 6)]).toEqual([3]);
  });

  it('still delivers a blackout that lands while a write is in flight', async () => {
    // The one frame that cannot be dropped. .off() sends a single zero frame
    // and the scheduler then stops, so nothing follows to correct it: losing it
    // leaves the interface repeating the last lit frame with the app reading
    // "stopped". packages/bridge/src/frames.ts hardened the connector against
    // this; the USB path had no equivalent.
    const writer = new FakeWriter('manual');
    stubSerial(writer);
    await connectPast(writer);

    sendUsbDmx(new Uint8Array([255, 255, 255]));   // lit, in flight
    sendUsbDmx(new Uint8Array([0, 0, 0]));         // the blackout, mid-write

    writer.flush();
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();

    expect(writer.written).toHaveLength(2);
    const last = writer.written[writer.written.length - 1];
    expect([...last.slice(5, 8)]).toEqual([0, 0, 0]);
  });

  it('disconnects when the interface is unplugged mid-show', async () => {
    const writer = new FakeWriter();
    stubSerial(writer);
    await connectPast(writer);
    writer.mode = 'reject';
    expect(isUsbConnected()).toBe(true);

    sendUsbDmx(new Uint8Array([1]));
    // The rejection handler starts an async disconnect that awaits two closes,
    // so a real task turn is needed rather than a handful of microtasks.
    await new Promise((r) => setTimeout(r, 0));

    expect(isUsbConnected()).toBe(false);
  });
});

describe('reconnecting after a drop', () => {
  it('sends again after an unplug left a write in flight', async () => {
    // Regression: the in-flight flag survived the disconnect, so every send on
    // the next connection took the "already writing" branch and the rig stayed
    // dark with no error anywhere.
    const stalled = new FakeWriter('manual');
    stubSerial(stalled);
    await connectPast(stalled);
    sendUsbDmx(new Uint8Array([1]));      // never settles
    await disconnectUsbDmx();             // unplugged mid-write

    const fresh = new FakeWriter('instant');
    stubSerial(fresh);
    await connectPast(fresh);
    sendUsbDmx(new Uint8Array([9]));
    await Promise.resolve(); await Promise.resolve();

    expect(fresh.written).toHaveLength(1);
  });
});

/** A box that can be unplugged, on a port that behaves like a browser's. */
class FakeBox {
  written: number[] = [];
  opened = 0;
  gone = false;
  hang = false;
  writable: WritableStream<Uint8Array> | null = null;
  async open(): Promise<void> {
    if (this.gone) throw new Error('device gone');
    if (this.writable) throw new Error('already open');
    this.opened++;
    this.writable = new WritableStream<Uint8Array>({
      write: (bytes) => {
        if (this.hang) return new Promise(() => {});
        if (this.gone) throw new Error('device gone');
        this.written.push(bytes[5]);
        return undefined;
      },
    });
  }
  async close(): Promise<void> {
    if (this.writable?.locked) throw new Error('locked');
    this.writable = null;
  }
}

function plugIn(...ports: FakeBox[]) {
  const on: Record<string, (e: { target: unknown }) => void> = {};
  (globalThis as unknown as { navigator: unknown }).navigator = {
    serial: {
      requestPort: async () => ports[0],
      getPorts: async () => ports,
      addEventListener: (type: string, fn: (e: { target: unknown }) => void) => { on[type] = fn; },
    },
  };
  watchUsbPorts();
  return {
    unplug(box: FakeBox) { box.gone = true; on.disconnect({ target: box }); },
    replug(box: FakeBox) { box.gone = false; box.writable = null; on.connect({ target: box }); },
  };
}

const level = (v: number): Uint8Array => new Uint8Array(512).fill(v);
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 10));

describe('opening the interface', () => {
  it('darkens a box still holding the look of a page that crashed', async () => {
    const box = new FakeBox();
    plugIn(box);
    await reconnectUsbDmx();                 // what a page does as it loads
    await settle();
    expect(box.written).toEqual([0]);
  });

  it('darkens it when it is chosen by hand as well, for a browser that forgot it', async () => {
    const box = new FakeBox();
    plugIn(box);
    await connectUsbDmx();
    await settle();
    expect(box.written).toEqual([0]);
  });

  it('asks for room for a whole frame, so the last one leaves with the page', async () => {
    const box = new FakeBox();
    const open = vi.spyOn(box, 'open');
    plugIn(box);
    await connectUsbDmx();
    const [options] = open.mock.calls[0] as unknown as [{ baudRate: number; bufferSize: number }];
    expect(options.baudRate).toBe(115200);
    expect(options.bufferSize).toBeGreaterThanOrEqual(buildEnttecFrame(level(0)).length);
  });
});

describe('letting go of the interface', () => {
  it('leaves the rig dark when it is disconnected by hand', async () => {
    const box = new FakeBox();
    plugIn(box);
    await connectPast(box);
    sendUsbDmx(level(200));
    await disconnectUsbDmx();
    expect(box.written).toEqual([200, 0]);
    expect(box.writable).toBeNull();
    expect(isUsbLost()).toBe(false);
  });

  it('leaves the heads pointing where they are when it is disconnected by hand', async () => {
    const writer = new FakeWriter();
    stubSerial(writer);
    await connectUsbDmx();
    sendUsbDmx(level(200), [3, 4]);
    await disconnectUsbDmx();
    const dark = [...writer.written.at(-1)!.subarray(5, -1)];
    expect(dark).toHaveLength(512);
    expect(dark.slice(0, 6)).toEqual([0, 0, 200, 200, 0, 0]);
  });

  it('finishes even when a write never does', async () => {
    const box = new FakeBox();
    plugIn(box);
    await connectUsbDmx();
    box.hang = true;
    sendUsbDmx(level(200));
    const done = disconnectUsbDmx();
    expect(isUsbConnected()).toBe(false);
    await done;
  });

  it('keeps the interface in use when the chooser is closed without a choice', async () => {
    const box = new FakeBox();
    plugIn(box);
    await connectUsbDmx();
    (globalThis as unknown as { navigator: { serial: { requestPort: unknown } } }).navigator.serial.requestPort =
      () => Promise.reject(new Error('No port selected'));
    await expect(connectUsbDmx()).rejects.toThrow(/No port/);
    expect(isUsbConnected()).toBe(true);
  });
});

describe('unplugging and plugging back in', () => {
  it('notices with no frame being sent, and picks up again with no click', async () => {
    const box = new FakeBox();
    const usb = plugIn(box);
    await connectPast(box);
    usb.unplug(box);
    expect(isUsbConnected()).toBe(false);
    expect(isUsbLost()).toBe(true);
    await settle();
    usb.replug(box);
    await settle();
    expect(isUsbConnected()).toBe(true);
    expect(isUsbLost()).toBe(false);
    sendUsbDmx(level(80));
    await settle();
    expect(box.written).toEqual([0, 80]);
  });

  it('brings back the look a stopped rig was holding', async () => {
    const box = new FakeBox();
    const usb = plugIn(box);
    await connectPast(box);
    sendUsbDmx(level(80));
    await settle();
    usb.unplug(box); await settle();
    usb.replug(box); await settle();
    expect(box.written).toEqual([80, 80]);
  });

  it('comes back dark when stop was pressed while it was out', async () => {
    const box = new FakeBox();
    const usb = plugIn(box);
    await connectPast(box);
    sendUsbDmx(level(80));
    await settle();
    usb.unplug(box); await settle();
    sendUsbDmx(level(0));
    usb.replug(box); await settle();
    expect(box.written).toEqual([80, 0]);
  });

  it('opens the box that was plugged in, not the first one ever granted', async () => {
    const other = new FakeBox();
    const box = new FakeBox();
    other.gone = true;
    const usb = plugIn(other, box);
    usb.replug(box);
    await settle();
    expect(box.opened).toBe(0);              // disconnected by hand in beforeEach
    await reconnectUsbDmx(box);
    usb.unplug(box); await settle();
    other.gone = false;
    usb.replug(box); await settle();
    expect([other.opened, box.opened]).toEqual([0, 2]);
  });

  it('leaves an interface alone that was disconnected by hand', async () => {
    const box = new FakeBox();
    const usb = plugIn(box);
    await connectUsbDmx();
    await disconnectUsbDmx();
    usb.replug(box);
    await settle();
    expect(isUsbConnected()).toBe(false);
  });

  it('tries once more when the system is slow to bring the box up', async () => {
    const box = new FakeBox();
    const usb = plugIn(box);
    await connectUsbDmx();
    usb.unplug(box); await settle();
    vi.useFakeTimers();
    const open = box.open.bind(box);
    box.open = () => Promise.reject(new Error('busy'));
    usb.replug(box);
    await vi.advanceTimersByTimeAsync(20);
    box.open = open;
    expect(isUsbConnected()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(isUsbConnected()).toBe(true);
  });
});

afterEach(() => { vi.useRealTimers(); });
