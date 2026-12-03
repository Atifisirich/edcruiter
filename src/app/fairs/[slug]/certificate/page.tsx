'use client';

/** A printable certificate for a teacher with the career pass. Save as PDF from the print dialog. */

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { buttonClass } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import { errorText } from '@/components/teacherAccounts/api';
import { ErrorNote } from '@/components/teacherAccounts/parts';
import { fairDates } from '@/lib/fairs/rules';

interface Cert {
  name: string;
  fair: { name: string; city: string; starts_on: string; ends_on: string };
  practice_rounds: number;
  practice_average: number | null;
  test: { subject: string; score: number } | null;
  cv_reviewed: boolean;
  certificate_id: string;
}

export default function CertificatePage() {
  const slug = String(useParams().slug ?? '');
  const [cert, setCert] = useState<Cert | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fairApi<Cert>(`/api/fairs/public/career?slug=${encodeURIComponent(slug)}&part=certificate`).then(setCert).catch((e) => setError(errorText(e)));
  }, [slug]);

  if (!cert) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10 space-y-4">
        <ErrorNote>{error}</ErrorNote>
        {error ? <Link href={`/fairs/${slug}`} className={buttonClass('secondary')}>Back to the fair</Link> : <div className="h-96 rounded-2xl bg-slate-100 animate-pulse" aria-label="Loading" />}
      </div>
    );
  }

  const done = [
    cert.practice_rounds > 0 && `${cert.practice_rounds} practice interview${cert.practice_rounds > 1 ? 's' : ''}${cert.practice_average !== null ? `, average ${cert.practice_average} out of 10` : ''}`,
    cert.test && `${cert.test.subject} subject test passed with ${cert.test.score}%`,
    cert.cv_reviewed && 'CV reviewed',
  ].filter(Boolean) as string[];

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-4">
      <div className="flex gap-2 print:hidden">
        <Link href={`/fairs/${slug}`} className={buttonClass('secondary', 'sm')}>Back to the fair</Link>
        <button type="button" className={buttonClass('primary', 'sm')} onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      <article className="border-8 border-double border-indigo-200 rounded-2xl bg-white p-10 sm:p-14 text-center space-y-5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-indigo-600">Edcruiter</p>
        <h1 className="text-3xl sm:text-4xl font-black text-slate-900">Certificate of participation</h1>
        <p className="text-slate-600">This is to certify that</p>
        <p className="text-3xl font-bold text-slate-900 break-words">{cert.name}</p>
        <p className="text-slate-600">
          took part in <strong>{cert.fair.name}</strong>{cert.fair.city ? `, ${cert.fair.city}` : ''}, {fairDates(cert.fair)}, with the Edcruiter career pass.
        </p>
        {done.length > 0 && (
          <ul className="inline-block text-left text-slate-700 list-disc pl-5 space-y-1">
            {done.map((d) => <li key={d}>{d}</li>)}
          </ul>
        )}
        <p className="pt-6 text-xs text-slate-400">Certificate {cert.certificate_id}</p>
      </article>
    </div>
  );
}
