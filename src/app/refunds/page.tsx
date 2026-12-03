import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { SUPPORT_EMAIL, SUPPORT_PHONE } from '@/lib/company';

export const metadata: Metadata = {
  title: 'Refunds and Cancellation | Edcruiter',
  description: 'When Edcruiter refunds a payment, how to cancel, and how paid services are delivered.',
};

export default function RefundsPage() {
  return (
    <LegalDocument title="Refunds and Cancellation" updated="1 December 2026">
      <p>
        This policy covers payments that schools make to Edcruiter for its software and AI calling. Hiring fair booths and the
        teacher career pass have their own rules in the <Link href="/fairs/terms">hiring fair terms</Link>.
      </p>

      <h2>1. How you receive what you pay for</h2>
      <p>
        Everything is delivered online; nothing is shipped. AI calling minutes are added to your school’s
        account once we have confirmed your payment, usually within one working day.
      </p>

      <h2>2. Cancelling</h2>
      <ul>
        <li>You can cancel a minute pack before the minutes are added, and we refund it in full.</li>
        <li>You can stop AI calling at any time. You pay only for calls already answered.</li>
      </ul>

      <h2>3. Refunds</h2>
      <ul>
        <li>If you pay twice, or pay too much, the extra amount is refunded.</li>
        <li>If you paid and the minutes could not be added, the payment is refunded.</li>
        <li>If we stop offering AI calling, unused paid minutes are refunded.</li>
        <li>Otherwise, minutes already added to your account are not refunded as money. They stay available while your account is active.</li>
        <li>Charges for calls already answered are not refunded. If you think a bill is wrong, tell us within 15 days and we will correct any error.</li>
      </ul>

      <h2>4. How to ask, and how long it takes</h2>
      <p>
        Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or call {SUPPORT_PHONE} with your school
        name, invoice number and payment reference. An approved refund is sent to the account or card you paid
        from within 7 working days. Your bank may take longer to show it.
      </p>

      <p>
        See also our <Link href="/terms">Terms of Service</Link> and <Link href="/pricing">Pricing</Link>.
      </p>
    </LegalDocument>
  );
}
