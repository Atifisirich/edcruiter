'use client';

/** A teacher's messages with connected teachers and with schools. */

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { buttonClass } from '@/components/admin/ui';
import Inbox, { type ThreadCard } from '@/components/network/Inbox';
import TeacherNav from '@/components/network/TeacherNav';

export default function MessagesPage() {
  return <Suspense fallback={null}><Messages /></Suspense>;
}

function Messages() {
  const params = useSearchParams();
  const to = params.get('to');
  const school = params.get('school');
  const name = params.get('name') ?? '';
  const [signedOut, setSignedOut] = useState(false);
  const onUnauthorized = useCallback(() => setSignedOut(true), []);

  const start = useMemo((): { match: (t: ThreadCard) => boolean; title: string; body: Record<string, string> } | null => {
    if (to) return { match: (t: ThreadCard) => t.with.handle === to, title: name || 'New message', body: { handle: to } };
    if (school) return { match: (t: ThreadCard) => t.with.school_id === school, title: name || 'Message the school', body: { school_id: school } };
    return null;
  }, [to, school, name]);

  if (signedOut) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-3xl font-black text-slate-900">Messages</h1>
        <Link href="/teacher/account" className={buttonClass('primary')}>Sign in to see your messages</Link>
      </div>
    );
  }

  return (
    <>
      <TeacherNav />
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-5">
        <h1 className="text-2xl font-black text-slate-900">Messages</h1>
        <Inbox
          api="/api/network/messages"
          start={start}
          onUnauthorized={onUnauthorized}
          empty={<>No messages yet. You can message teachers you are <Link href="/people" className="text-indigo-700 font-semibold">connected with</Link>, and reply to schools that invite you.</>}
        />
      </div>
    </>
  );
}
