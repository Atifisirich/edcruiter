'use client';

/** Report bad behaviour at a fair. Opens a box for what happened. */

import React, { useState } from 'react';
import { buttonClass, inputClass } from '@/components/admin/ui';

export default function ReportButton({ onReport, label = 'Report this teacher' }: { onReport: (reason: string) => Promise<void>; label?: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <button type="button" className="text-xs font-semibold text-rose-700 hover:underline" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); await onReport(reason); setOpen(false); setReason(''); }}>
      <textarea required minLength={5} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What happened?" aria-label="What happened" className={inputClass} />
      <div className="flex gap-2">
        <button type="submit" className={buttonClass('secondary', 'sm')}>Send report</button>
        <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
