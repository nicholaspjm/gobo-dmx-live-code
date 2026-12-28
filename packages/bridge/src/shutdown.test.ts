import { EventEmitter } from 'node:events';
import { describe, it, expect, vi } from 'vitest';
import { createShutdown, ignoreLostOutput, stopOnSignals, type ShutdownSteps } from './shutdown.js';

function steps(over: Partial<ShutdownSteps> = {}): { order: string[]; steps: ShutdownSteps } {
  const order: string[] = [];
  return {
    order,
    steps: {
      stopInput: () => order.push('stop input'),
      darken: () => order.push('darken'),
      repeating: () => false,
      farewell: () => order.push('farewell'),
      flushed: () => Promise.resolve(void order.push('flushed')),
      ...over,
    },
  };
}

describe('shutdown', () => {
  it('stops listening to the page before it darkens the rig', async () => {
    const s = steps();
    await createShutdown(s.steps)();
    expect(s.order).toEqual(['stop input', 'darken', 'farewell', 'flushed']);
  });

  it('waits for the repeats of the blackout', async () => {
    const s = steps({ repeating: () => true });
    const from = Date.now();
    await createShutdown(s.steps)();
    expect(Date.now() - from).toBeGreaterThanOrEqual(120);
  });

  it('runs once, because npm passes on a ctrl+c the terminal already sent', async () => {
    const s = steps();
    const shutdown = createShutdown(s.steps);
    await Promise.all([shutdown(), shutdown()]);
    expect(s.order.filter((x) => x === 'darken')).toHaveLength(1);
  });

  it('gives up on a packet that never leaves', async () => {
    const s = steps({ flushed: () => new Promise(() => {}) });
    const from = Date.now();
    await createShutdown(s.steps, 50)();
    expect(Date.now() - from).toBeLessThan(1000);
  });
});

describe('being told to stop', () => {
  function listen(platform: string) {
    const on = new Map<string, (...args: never[]) => void>();
    const exits: number[] = [];
    stopOnSignals(
      { on: (event, fn) => on.set(event, fn) },
      () => Promise.resolve(),
      (code) => exits.push(code),
      platform,
    );
    return { on, exits };
  }

  it('leaves with 0, so a supervisor does not start it again', async () => {
    const { on, exits } = listen('linux');
    expect([...on.keys()].filter((k) => k.startsWith('SIG'))).toEqual(['SIGINT', 'SIGTERM', 'SIGHUP']);
    on.get('SIGTERM')?.();
    await new Promise((r) => setTimeout(r));
    expect(exits).toEqual([0]);
    expect([...listen('win32').on.keys()]).toContain('SIGBREAK');
  });

  it('leaves with 1 after an unexpected error', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { on, exits } = listen('linux');
    (on.get('uncaughtException') as unknown as (e: Error) => void)(new Error('boom'));
    await new Promise((r) => setTimeout(r));
    expect(exits).toEqual([1]);
    said.mockRestore();
  });
});

describe('when the terminal has gone', () => {
  it('takes an error from the output as nothing to report', () => {
    const out = new EventEmitter();
    ignoreLostOutput([out]);
    expect(() => out.emit('error', new Error('EPIPE'))).not.toThrow();
  });
});
