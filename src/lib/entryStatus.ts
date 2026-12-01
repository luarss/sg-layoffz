import { defineMachine } from './stateMachine';

export const ENTRY_STATUSES = ['rumored', 'confirmed', 'reference', 'denied', 'expired'] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export const RECHECK_OUTCOMES = ['confirmed', 'denied', 'expired', 'still-rumored'] as const;
export type RecheckOutcome = (typeof RECHECK_OUTCOMES)[number];

export const entryStatusMachine = defineMachine<EntryStatus, RecheckOutcome>({
  name: 'entry-status',
  description:
    'Status of one row in data/layoffs.csv. Rows enter as rumored, confirmed or reference. ' +
    'The weekly rumor recheck is the only automated transition and it only moves rows out of rumored; ' +
    're-applying the outcome a row already has is a no-op.',
  entryStates: ['rumored', 'confirmed', 'reference'],
  transitions: {
    rumored: {
      confirmed: 'confirmed',
      denied: 'denied',
      expired: 'expired',
      'still-rumored': 'rumored',
    },
    confirmed: { confirmed: 'confirmed' },
    reference: {},
    denied: { denied: 'denied' },
    expired: { expired: 'expired' },
  },
});

export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = {
  rumored: 'Rumored',
  confirmed: 'Confirmed',
  reference: 'Reference',
  denied: 'Denied',
  expired: 'Expired',
};

export const ENTRY_STATUS_DESCRIPTIONS: Record<EntryStatus, string> = {
  rumored: 'Reported but not independently verified',
  confirmed: 'Reported by at least one credible news source',
  reference: 'Official MOM statistics for context',
  denied: 'Rumor denied or walked back by the company or credible reporting',
  expired: 'Rumor with no follow-up coverage; never substantiated',
};

export const STATUS_PRECEDENCE: readonly EntryStatus[] = [
  'confirmed',
  'reference',
  'rumored',
  'denied',
  'expired',
];

export function isEntryStatus(value: unknown): value is EntryStatus {
  return (ENTRY_STATUSES as readonly unknown[]).includes(value);
}

export function countsAsConfirmed(status: unknown): boolean {
  return status === 'confirmed' || status === 'reference';
}

export function rollupStatus(statuses: readonly unknown[]): EntryStatus {
  return STATUS_PRECEDENCE.find((status) => statuses.includes(status)) ?? 'rumored';
}
