import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { formatInr } from '@/lib/callBilling';
import { DEFAULT_PACKS, GST_PERCENT, quote } from '@/lib/callTopups';
import { STANDARD_PRICE_PER_MINUTE_INR } from '@/lib/screeningCall';

export const metadata: Metadata = {
  title: 'Pricing | Edcruiter',
  description: 'What schools pay for Edcruiter: AI screening call minutes, and a quote for the hiring software.',
};

export default function PricingPage() {
  return (
    <LegalDocument title="Pricing" updated="1 December 2026">
      <h2>AI screening calls</h2>
      <p>
        The standard rate is <strong>{formatInr(STANDARD_PRICE_PER_MINUTE_INR)} per minute plus {GST_PERCENT}% GST</strong> for an answered
        call. Calls are counted in whole minutes. Unanswered and busy calls are free. Minute packs at the standard rate:
      </p>
      <ul>
        {DEFAULT_PACKS.map((minutes) => (
          <li key={minutes}>
            {minutes.toLocaleString('en-IN')} minutes: {formatInr(minutes * STANDARD_PRICE_PER_MINUTE_INR)} + GST
            {' '}= {formatInr(quote(minutes, STANDARD_PRICE_PER_MINUTE_INR, 'added').total_inr)}
          </li>
        ))}
      </ul>
      <p>A school may be offered a lower rate. GST is then charged on that lower rate.</p>

      <h2>Hiring software</h2>
      <p>
        The price depends on the size of your school or group. <Link href="/contact#book-demo">Ask for a quote</Link>.
      </p>

      <p>
        See our <Link href="/refunds">Refunds and Cancellation</Link> policy.
      </p>
    </LegalDocument>
  );
}
