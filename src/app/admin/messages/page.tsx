'use client';

/** The school's conversations with teachers it invited from Find teachers, or who wrote to it. */

import React, { Suspense, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAdmin } from '@/components/admin/adminContext';
import { PageHeader } from '@/components/admin/ui';
import Inbox, { type ThreadCard } from '@/components/network/Inbox';

export default function SchoolMessagesPage() {
  return <Suspense fallback={null}><SchoolMessages /></Suspense>;
}

function SchoolMessages() {
  const { schoolId } = useAdmin();
  const params = useSearchParams();
  const to = params.get('to');
  const name = params.get('name') ?? '';
  const start = useMemo(() => (to ? { match: (t: ThreadCard) => t.with.handle === to, title: name || 'New message', body: { handle: to } } : null), [to, name]);
  return (
    <div className="space-y-5">
      <PageHeader title="Teacher messages" description="Talk to teachers you invited from Find teachers. They see your school's name, and your own name on each message. Their phone and email stay private until they apply." />
      <Inbox
        api={`/api/network/school-messages?school_id=${schoolId}`}
        start={start}
        empty={<>No conversations yet. <Link href="/admin/talent" className="text-indigo-700 font-semibold">Invite teachers</Link>, then message them here.</>}
      />
    </div>
  );
}
