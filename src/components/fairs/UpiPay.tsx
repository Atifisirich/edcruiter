'use client';

/** Pay by UPI, then send the reference number for the platform owner to check. */

import React, { useState } from 'react';
import { buttonClass, inputClass } from '@/components/admin/ui';
import { formatInr } from '@/lib/callBilling';

export interface PayTo {
  business_name: string;
  upi_id: string;
  qr_image: string | null;
}

export default function UpiPay({ payTo, amountInr, onSend }: { payTo: PayTo; amountInr: number; onSend: (utr: string) => Promise<void> }) {
  const [utr, setUtr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onSend(utr).finally(() => setBusy(false));
      }}
    >
      <p className="text-sm text-slate-700 break-words">
        Pay {formatInr(amountInr)} to <strong>{payTo.business_name}</strong>
        {payTo.upi_id && <> at UPI ID <strong>{payTo.upi_id}</strong></>}, then enter the reference number.
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL */}
      {payTo.qr_image && <img src={payTo.qr_image} alt="Payment QR code" className="w-40 h-40 object-contain border border-slate-200 rounded-xl" />}
      <div className="flex flex-wrap gap-2">
        <input required value={utr} onChange={(e) => setUtr(e.target.value)} placeholder="UPI or bank reference" aria-label="UPI or bank reference" className={`${inputClass} max-w-xs`} />
        <button type="submit" disabled={busy} className={buttonClass('secondary')}>{busy ? 'Sending…' : 'I have paid'}</button>
      </div>
    </form>
  );
}
