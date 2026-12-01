'use client';

/** The "please pay" notice a school admin sees until nothing is owed. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReceiptIndianRupee } from 'lucide-react';
import { buttonClass } from '@/components/admin/ui';
import { formatInr } from '@/lib/callBilling';

interface Reminder { sent_at: string; message?: string; due_inr: number; out_of_minutes: boolean }

export default function PaymentReminder({ schoolId }: { schoolId: string }) {
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    let live = true;
    fetch(`/api/call-billing?school_id=${schoolId}&alert=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live) setReminder(d?.reminder ?? null); })
      .catch(() => { /* the notice is not worth an error */ });
    return () => { live = false; };
  }, [schoolId, pathname]);

  if (!reminder) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <ReceiptIndianRupee className="h-5 w-5 shrink-0 text-amber-600" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {reminder.due_inr > 0 ? `Payment due: ${formatInr(reminder.due_inr)} for AI calling` : 'AI calls are paused: your calling minutes have run out'}
        </p>
        {reminder.message && <p>{reminder.message}</p>}
      </div>
      {pathname !== '/admin/ai-spend' && (
        <Link href="/admin/ai-spend" className={buttonClass('primary', 'sm')}>{reminder.due_inr > 0 ? 'View invoice and pay' : 'Buy minutes'}</Link>
      )}
    </div>
  );
}
