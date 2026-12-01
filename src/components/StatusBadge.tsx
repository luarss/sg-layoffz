import { EntryStatus, ENTRY_STATUS_DESCRIPTIONS, isEntryStatus } from '@/lib/entryStatus';

const BADGE_CLASSES: Record<EntryStatus, string> = {
  confirmed: 'status-confirmed',
  rumored: 'status-rumored',
  reference: 'status-reference',
  denied: 'status-denied',
  expired: 'status-expired',
};

interface StatusBadgeProps {
  status: string;
  className?: string;
}

export default function StatusBadge({ status, className = '' }: StatusBadgeProps) {
  const known = isEntryStatus(status);
  const badgeClass = known ? BADGE_CLASSES[status] : BADGE_CLASSES.rumored;
  return (
    <span
      className={`status-badge ${badgeClass} ${className}`.trim()}
      title={known ? ENTRY_STATUS_DESCRIPTIONS[status] : undefined}
    >
      {status}
    </span>
  );
}
