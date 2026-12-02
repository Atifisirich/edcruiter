'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, PageHeader } from '@/components/admin/ui';
import { fairApi } from '@/components/fairs/api';
import { ErrorNote } from '@/components/teacherAccounts/parts';
import { fairDates } from '@/lib/fairs/rules';

interface Row { slug: string; name: string; city: string; starts_on: string; ends_on: string }

export default function FairsPage() {
  const [fairs, setFairs] = useState<Row[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fairApi<{ fairs: Row[] }>('/api/fairs/public').then((d) => setFairs(d.fairs)).catch((e) => setError(e.message));
  }, []);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-5">
      <PageHeader title="Teacher hiring fairs" description="Meet schools online, apply and book your interviews. Free for teachers." />
      <ErrorNote>{error}</ErrorNote>
      {fairs?.length === 0 && <Card><p className="text-sm text-slate-600">No fair is open right now.</p></Card>}
      {fairs?.map((f) => (
        <Link key={f.slug} href={`/fairs/${f.slug}`} className="block">
          <Card className="hover:border-indigo-300 transition-colors">
            <h2 className="text-lg font-bold text-slate-900">{f.name}</h2>
            <p className="text-sm text-slate-500">{fairDates(f)}{f.city && `, ${f.city}`}</p>
          </Card>
        </Link>
      ))}
    </div>
  );
}
