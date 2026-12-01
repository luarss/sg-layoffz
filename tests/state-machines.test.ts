import { describe, it, expect } from 'vitest';
import { defineMachine, toMermaid } from '../src/lib/stateMachine';
import { MACHINES } from '../src/lib/machines';
import {
  ENTRY_STATUSES,
  ENTRY_STATUS_DESCRIPTIONS,
  ENTRY_STATUS_LABELS,
  RECHECK_OUTCOMES,
  entryStatusMachine,
  rollupStatus,
} from '../src/lib/entryStatus';
import { VERDICTS, candidateMachine, isAcceptVerdict, triageOutcome } from '../src/lib/verdict';

describe('defineMachine', () => {
  const light = defineMachine<'red' | 'green', 'go' | 'stop'>({
    name: 'light',
    description: 'test',
    entryStates: ['red'],
    transitions: { red: { go: 'green' }, green: { stop: 'red' } },
  });

  it('follows declared transitions and refuses everything else', () => {
    expect(light.next('red', 'go')).toBe('green');
    expect(light.next('red', 'stop')).toBeNull();
    expect(light.next('purple', 'go')).toBeNull();
    expect(light.next(undefined, 'go')).toBeNull();
    expect(light.next('red', 'toString')).toBeNull();
  });

  it('renders a mermaid state diagram', () => {
    expect(toMermaid(light)).toBe(
      ['stateDiagram-v2', '  [*] --> red', '  red --> green: go', '  green --> red: stop'].join('\n')
    );
  });
});

describe('every registered machine is well formed', () => {
  it.each(MACHINES.map((machine) => [machine.name, machine] as const))('%s', (_name, machine) => {
    const states = new Set<string>(machine.states);
    for (const entry of machine.entryStates) expect(states.has(entry)).toBe(true);
    for (const targets of Object.values(machine.transitions)) {
      for (const target of Object.values(targets as Record<string, string>)) {
        expect(states.has(target)).toBe(true);
      }
    }
  });
});

describe('entry status machine', () => {
  it('covers every status and gives each a label and description', () => {
    expect([...entryStatusMachine.states].sort()).toEqual([...ENTRY_STATUSES].sort());
    for (const status of ENTRY_STATUSES) {
      expect(ENTRY_STATUS_LABELS[status]).toBeTruthy();
      expect(ENTRY_STATUS_DESCRIPTIONS[status]).toBeTruthy();
    }
  });

  it('lets a rumor resolve to every recheck outcome', () => {
    expect(RECHECK_OUTCOMES.map((outcome) => entryStatusMachine.next('rumored', outcome))).toEqual([
      'confirmed',
      'denied',
      'expired',
      'rumored',
    ]);
  });

  it('never moves a resolved row to a different status', () => {
    for (const status of ENTRY_STATUSES.filter((s) => s !== 'rumored')) {
      expect(entryStatusMachine.isTerminal(status)).toBe(true);
      for (const outcome of RECHECK_OUTCOMES) {
        expect([null, status]).toContain(entryStatusMachine.next(status, outcome));
      }
    }
    expect(entryStatusMachine.isTerminal('rumored')).toBe(false);
    expect(entryStatusMachine.next('confirmed', 'expired')).toBeNull();
  });

  it('rolls an event up to its strongest row status', () => {
    expect(rollupStatus(['rumored', 'confirmed'])).toBe('confirmed');
    expect(rollupStatus(['expired', 'rumored'])).toBe('rumored');
    expect(rollupStatus(['expired', 'denied'])).toBe('denied');
    expect(rollupStatus(['expired'])).toBe('expired');
    expect(rollupStatus([])).toBe('rumored');
  });
});

describe('triage candidate machine', () => {
  it('routes every verdict out of the queue', () => {
    expect(VERDICTS.map((verdict) => triageOutcome(verdict))).toEqual([
      'accepted',
      'accepted',
      'rejected',
      'queued',
    ]);
    expect(triageOutcome('garbage')).toBe('queued');
  });

  it('accepts only verdicts that are valid entry statuses', () => {
    const accepted = VERDICTS.filter(isAcceptVerdict);
    expect(accepted).toEqual(['confirmed', 'rumored']);
    for (const verdict of accepted) expect(entryStatusMachine.entryStates).toContain(verdict);
  });

  it('returns held-back rows to the queue and commits the rest', () => {
    expect(candidateMachine.next('accepted', 'hold_back')).toBe('queued');
    expect(candidateMachine.next('rejected', 'hold_back')).toBe('queued');
    expect(candidateMachine.next('accepted', 'commit')).toBe('published');
    expect(candidateMachine.next('rejected', 'commit')).toBe('discarded');
    expect(candidateMachine.isTerminal('published')).toBe(true);
  });
});
