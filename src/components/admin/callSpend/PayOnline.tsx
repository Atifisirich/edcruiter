'use client';

/** The "Pay online" button: opens Razorpay's own payment window and confirms the result with our server. */

import React, { useState } from 'react';
import { formatInr } from '@/lib/callBilling';
import { buttonClass } from '@/components/admin/ui';

interface RazorpayWindow {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
}

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

/** Loaded only when someone is about to pay. */
function loadCheckout(): Promise<void> {
  if ((window as RazorpayWindow).Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(new Error('Could not load the payment window. Check your connection.')); };
    document.body.appendChild(script);
  });
}

export default function PayOnline({ schoolId, endpoint, order, amountInr, test, onPaid }: {
  schoolId?: string;
  /** Another payment route with the same POST (start) and PUT (finish) shape. */
  endpoint?: string;
  order: { kind: 'topup'; minutes: number } | { kind: 'bill'; bill_id: string } | Record<string, string>;
  amountInr: number;
  test: boolean;
  onPaid: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const url = endpoint ?? `/api/online-payments?school_id=${schoolId}`;
  const send = async (method: 'POST' | 'PUT', body: unknown) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    // 202: received but not yet captured; the webhook will finish it.
    if (!res.ok || res.status === 202) throw new Error(data.error || 'Could not make the payment.');
    return data;
  };
  const fail = (err: unknown) => setMessage({ ok: false, text: err instanceof Error ? err.message : 'Could not make the payment.' });

  const pay = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await loadCheckout();
      const started = await send('POST', order);
      const Razorpay = (window as RazorpayWindow).Razorpay!;
      new Razorpay({
        key: started.key_id,
        order_id: started.order_id,
        amount: started.amount,
        currency: 'INR',
        name: 'Edcruiter',
        description: started.description,
        prefill: started.prefill,
        theme: { color: '#4f46e5' },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (response: Record<string, string>) => {
          try {
            await send('PUT', response);
            setMessage({ ok: true, text: 'Payment received. Thank you.' });
            await onPaid();
          } catch (err) {
            fail(err);
          } finally {
            setBusy(false);
          }
        },
      }).open();
    } catch (err) {
      fail(err);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <button type="button" onClick={() => void pay()} disabled={busy} className={buttonClass('primary')}>
        {busy ? 'Opening…' : `Pay ${formatInr(amountInr)} online`}
      </button>
      <p className="text-xs text-slate-500">UPI, cards or net banking through Razorpay. Confirmed automatically.</p>
      {test && <p className="text-xs font-semibold text-amber-700">Test mode: no real money is taken.</p>}
      {message && <p role="status" className={`text-sm font-semibold ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{message.text}</p>}
    </div>
  );
}
