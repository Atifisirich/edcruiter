'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AccountLink from '@/components/teacherAccounts/AccountLink';
import {
  Briefcase, KeyRound, ArrowRight, GraduationCap, Link2, MessagesSquare, UserCircle2, Users
} from 'lucide-react';

// Pasting a link goes straight to that page (the candidate gate asks for a
// login if needed). A bare code is one of the two login factors, so it goes to
// the login screen rather than being exchanged for a candidate ID here — the
// old lookup that did that was an unauthenticated API returning the full
// candidate record to anyone holding a code.
function resolveInvite(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const urlMatch = t.match(/\/candidate\/([a-zA-Z0-9_-]+)/i);
  if (urlMatch) return `/candidate/${urlMatch[1]}`;
  return '/candidate/login';
}

export default function TeacherWorkspacePage() {
  const router = useRouter();
  const [invite, setInvite] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [appliedNote, setAppliedNote] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('applied') === '1') {
      setAppliedNote(true);
    }
  }, []);

  const startTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = resolveInvite(invite);
    if (!target) {
      setInviteError('Paste the WhatsApp invite link or the test code your school sent.');
      return;
    }
    setInviteError(null);
    router.push(target);
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] pb-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-100 text-xs font-bold text-indigo-700">
            <GraduationCap className="w-3.5 h-3.5" />
            Teacher workspace
          </div>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900">
            Your teaching career, in one place
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Build your free profile so schools can find you, follow schools for job alerts, connect with other teachers, and take a school&apos;s assessment when it sends you a link.
          </p>
        </div>

        {appliedNote && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm font-semibold text-emerald-800">
            Application submitted. When the school processes your CV, they will send the assessment code or link on WhatsApp.
          </div>
        )}

        <AccountLink />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { href: '/teacher/account', Icon: UserCircle2, title: 'My profile', line: 'Your page, job alerts, invitations and messages.' },
            { href: '/network', Icon: MessagesSquare, title: 'Community', line: 'Posts and groups by subject, board and city.' },
            { href: '/people', Icon: Users, title: 'Find teachers', line: 'Connect with teachers you know.' },
          ].map(({ href, Icon, title, line }) => (
            <Link key={href} href={href} className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm hover:border-indigo-200 hover:shadow-md transition-all space-y-2">
              <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Icon className="w-5 h-5" /></div>
              <h2 className="font-extrabold text-slate-900">{title}</h2>
              <p className="text-sm text-slate-500">{line}</p>
            </Link>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Link
            href="/jobs"
            className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:border-indigo-200 hover:shadow-md transition-all space-y-3"
          >
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Briefcase className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">Open teaching jobs</h2>
            <p className="text-sm text-slate-500 leading-relaxed">
              See vacancies across schools, filter by subject and board, and submit your application. The assessment starts later from the invite your school sends.
            </p>
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-indigo-600">
              Browse jobs <ArrowRight className="w-4 h-4" />
            </span>
          </Link>

          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Start an assessment</h2>
              <p className="text-sm text-slate-500 leading-relaxed mt-1">
                Use the code or test link from WhatsApp after the school uploads your CV or lead list.
              </p>
            </div>
            <form onSubmit={startTest} className="space-y-3">
              <label className="block text-xs font-bold text-slate-700">Assessment code or invite link</label>
              <div className="relative">
                <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={invite}
                  onChange={(e) => setInvite(e.target.value)}
                  placeholder="SAMPLE-PHY-2026 or https://edcruiter.ai/candidate/…"
                  className="w-full pl-9 pr-3 py-3 rounded-xl bg-slate-50 border border-slate-300 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              {inviteError && <p className="text-xs text-rose-600 font-semibold">{inviteError}</p>}
              <button
                type="submit"
                className="w-full brand-primary-btn py-3 rounded-xl text-sm font-bold"
              >
                Open assessment
              </button>
            </form>
          </div>
        </div>

        <p className="text-sm text-slate-500 text-center">
          New to Edcruiter? <Link href="/teacher/account?join=1" className="text-indigo-700 font-bold">Make your free teacher profile</Link>
          {' · '}<Link href="/courses" className="text-indigo-700 font-bold"><GraduationCap className="w-4 h-4 inline -mt-0.5" /> Free courses</Link>
        </p>
      </div>
    </div>
  );
}
