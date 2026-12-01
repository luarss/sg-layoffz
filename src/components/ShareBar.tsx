'use client';

import { useEffect, useRef, useState } from 'react';
import { DATA_CSV_PATH, DATA_JSON_PATH, FEED_PATH } from '@/lib/site';

type CopyState = 'idle' | 'copied' | 'failed';

const COPY_LABELS: Record<CopyState, string> = {
  idle: 'Copy link to this view',
  copied: 'Link copied',
  failed: 'Copy failed — copy the address bar instead',
};

const RESET_AFTER_MS = 2500;
const LINK_CLASS = 'underline decoration-gray-300 underline-offset-2 hover:text-gray-900 hover:decoration-gray-900';

export default function ShareBar() {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const resetTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  async function copyLink() {
    window.clearTimeout(resetTimer.current);
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    resetTimer.current = window.setTimeout(() => setCopyState('idle'), RESET_AFTER_MS);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
      <button type="button" onClick={copyLink} aria-label={COPY_LABELS.idle} className={`${LINK_CLASS} cursor-pointer`}>
        {COPY_LABELS[copyState]}
      </button>
      <span role="status" className="sr-only">
        {copyState === 'idle' ? '' : COPY_LABELS[copyState]}
      </span>
      <a href={DATA_CSV_PATH} download className={LINK_CLASS}>
        Download CSV
      </a>
      <a href={DATA_JSON_PATH} download className={LINK_CLASS}>
        JSON
      </a>
      <a href={FEED_PATH} className={LINK_CLASS}>
        RSS feed
      </a>
    </div>
  );
}
