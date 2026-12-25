import { describe, it, expect } from 'vitest';
import { createStatusBoard, STATUS_GAP_MS, STATUS_SETTLE_MS, type ConnectorStatus } from './status.js';

function harness() {
  let clock = 0;
  let timer: { at: number; fn: () => void } | null = null;
  const output: ConnectorStatus['output'] = { mode: 'artnet', target: 'artnet → 2.0.0.1:6454' };
  const heard: ConnectorStatus[] = [];
  const board = createStatusBoard({
    output: () => ({ ...output }),
    broadcast: (s) => heard.push(s),
    setTimer: (fn, ms) => { timer = { at: clock + ms, fn }; },
    now: () => clock,
  });
  const advance = (ms: number): void => {
    const end = clock + ms;
    while (timer && timer.at <= end) {
      const { at, fn } = timer;
      timer = null;
      clock = at;
      fn();
    }
    clock = end;
  };
  return { board, heard, advance, output };
}

describe('the status message', () => {
  it('carries the output and every problem', () => {
    const h = harness();
    h.board.raise('send:Art-Net:EACCES', 'error', 'refused');
    h.advance(STATUS_SETTLE_MS);
    expect(h.heard).toEqual([{
      type: 'status',
      output: { mode: 'artnet', target: 'artnet → 2.0.0.1:6454' },
      problems: [{ id: 'send:Art-Net:EACCES', level: 'error', text: 'refused' }],
    }]);
  });

  it('is not sent again while nothing changes', () => {
    const h = harness();
    for (let i = 0; i < 100; i++) {
      h.board.raise('a', 'error', 'same');
      h.advance(25);
    }
    expect(h.heard).toHaveLength(1);
  });

  it('is sent no more often than the gap, and ends on the last state', () => {
    const h = harness();
    for (let i = 0; i < 40; i++) {
      h.board.raise('a', 'error', `number ${i}`);
      h.advance(25);
    }
    h.advance(STATUS_GAP_MS);
    expect(h.heard.length).toBeLessThanOrEqual(1000 / STATUS_GAP_MS + 2);
    expect(h.heard.at(-1)?.problems[0].text).toBe('number 39');
  });

  it('does not blink a problem that a new run reports again', () => {
    const h = harness();
    h.board.raise('sacn-clash:1', 'warning', 'both');
    h.advance(5000);
    h.board.clear('sacn-clash');
    h.advance(25);
    h.board.raise('sacn-clash:1', 'warning', 'both');
    h.advance(5000);
    expect(h.heard).toHaveLength(1);
  });

  it('clears a kind of problem by its first part', () => {
    const h = harness();
    h.board.raise('send:OSC:EACCES', 'error', 'x');
    h.board.raise('sender', 'error', 'y');
    h.board.clear('send');
    expect(h.board.snapshot().problems.map((p) => p.id)).toEqual(['sender']);
  });

  it('says when the output moves', () => {
    const h = harness();
    h.board.refresh();
    h.advance(1000);
    h.output.target = 'artnet → 2.0.0.2:6454';
    h.board.refresh();
    h.advance(1000);
    expect(h.heard.map((s) => s.output.target)).toEqual(['artnet → 2.0.0.1:6454', 'artnet → 2.0.0.2:6454']);
  });
});
