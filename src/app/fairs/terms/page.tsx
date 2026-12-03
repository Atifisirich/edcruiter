import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalDocument } from '@/components/legal/LegalDocument';
import { SUPPORT_EMAIL, SUPPORT_PHONE } from '@/lib/company';

export const metadata: Metadata = {
  title: 'Hiring fair terms, privacy and refunds | Edcruiter',
  description: 'The rules for schools and teachers at Edcruiter online hiring fairs: what is shared, what is paid, and refunds.',
};

/** Keep in step with FAIR_CONSENT_VERSION in src/lib/fairs/rules.ts: raise it when what teachers agree to changes. */
export default function FairTermsPage() {
  return (
    <LegalDocument title="Hiring fair terms, privacy and refunds" updated="3 December 2026">
      <p>
        These terms apply to Edcruiter online hiring fairs, on top of our <Link href="/terms">Terms of Service</Link> and{' '}
        <Link href="/privacy">Privacy Policy</Link>. A fair is an online event where schools take a booth, teachers apply
        to them, and both meet in online interviews.
      </p>

      <h2>1. For teachers</h2>
      <ul>
        <li>Joining a fair, applying and interviewing are free. No school may ask you for money to apply or to get a job. Report any school that does.</li>
        <li>You decide which schools you apply to. Edcruiter does not promise you an interview or a job.</li>
        <li>Be honest in your profile, come to interviews you book, and cancel a booking you cannot keep so someone else can take it.</li>
      </ul>

      <h2>2. What is shared, and with whom</h2>
      <ul>
        <li>
          <strong>When you apply to a school</strong>, that school sees your name, email, mobile number and profile, including where
          you work now and the salary you expect. Other schools do not see your application.
        </li>
        <li>
          <strong>If you let schools find you</strong> (your choice, and you can turn it off at any time on the fair page), schools with
          a booth at that fair can see your first name and profile, but not your contact details, and may invite you to apply.
        </li>
        <li>A school can see your contact details for a limited time after the fair, shown in the fair&apos;s settings. After that it still sees that you applied.</li>
        <li>An interview room link is shown only to the teacher who booked it, or who is called from the queue.</li>
        <li>Messages you send at the fair go only to that school, and Edcruiter may read them if someone reports bad behaviour.</li>
        <li>
          <strong>Reminders.</strong> We email you before your interviews. If you agree, we also send WhatsApp reminders. You can turn
          WhatsApp reminders off on the fair page.
        </li>
        <li>
          <strong>Career pass tools.</strong> Your practice interview answers and your CV are sent to Google&apos;s Gemini AI service to
          write your feedback. They are not shown to schools. Your subject test badge is shown to schools you apply to and, if you let
          schools find you, in their search.
        </li>
        <li>
          Deleting your teacher account removes your fair registrations, applications, bookings, invitations, messages and career pass
          work. Reports made about you are kept for safety.
        </li>
      </ul>

      <h2>3. For schools</h2>
      <ul>
        <li>Post only real vacancies, with the real salary where you show one. Do not ask teachers for money for any reason.</li>
        <li>Use teachers&apos; details only to recruit for your school, and only for the vacancies at this fair. Do not share or sell them.</li>
        <li>Treat every teacher with respect in chat and interviews. Edcruiter may hide a booth, without refund, for breaking these rules.</li>
        <li>Invitations count against your booth&apos;s invite limit whether or not the teacher applies.</li>
      </ul>

      <h2>4. Prices and payment</h2>
      <ul>
        <li>Booth and add-on prices are shown before GST, which is added at the rate in force. Early-bird prices and discount codes apply only when you choose the booth.</li>
        <li>Your booth is public once the payment is confirmed. A UPI or bank payment is confirmed when Edcruiter finds it.</li>
        <li>The teacher career pass is optional and its price includes GST. Having it never changes which schools see you or in what order.</li>
      </ul>

      <h2>5. Refunds</h2>
      <h3>Schools</h3>
      <ul>
        <li>Cancel 14 days or more before the first day of the fair: a full refund, less payment gateway charges.</li>
        <li>Cancel 7 to 13 days before: half the booth price back, or the full amount as credit for a later fair.</li>
        <li>Cancel less than 7 days before, or after the fair starts: no refund. You may move the booth to the next fair once.</li>
        <li>If Edcruiter cancels or moves the fair, you choose a full refund or a booth at the new date.</li>
        <li>
          <strong>Booth guarantee.</strong> Where a fair shows a guarantee, and fewer different teachers than that apply to your paid booth,
          you get a code for half off your next booth. This is the only remedy for the guarantee, not a cash refund.
        </li>
      </ul>
      <h3>Teachers</h3>
      <ul>
        <li>Career pass: a full refund if you ask within 7 days of paying and have not used any of its tools.</li>
        <li>Once you have used a tool, there is no refund, unless a tool did not work and we could not fix it.</li>
      </ul>
      <p>
        If you pay twice, or pay too much, the extra is refunded. To ask for a refund, write to{' '}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or call {SUPPORT_PHONE} with the payment reference. An approved refund goes
        back to the account or card you paid from within 7 working days.
      </p>

      <h2>6. Reports</h2>
      <p>
        Teachers and schools can report bad behaviour from the fair page. Edcruiter looks at every report and may remove a teacher from a
        fair or hide a school&apos;s booth.
      </p>
    </LegalDocument>
  );
}
