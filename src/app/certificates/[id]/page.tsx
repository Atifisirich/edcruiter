/** A course certificate anyone can check by its number. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { Award } from 'lucide-react';
import { certificate } from '@/lib/network/courses';
import { getNetworkStore } from '@/lib/network/records';
import { getTeacherStore } from '@/lib/teacherAccounts/store';
import PrintButton from '@/components/network/PrintButton';

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  const net = getNetworkStore();
  const teachers = getTeacherStore();
  return net && teachers ? certificate(net, teachers, id) : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const cert = await load((await params).id);
  return cert ? { title: `${cert.name}: ${cert.course} certificate | Edcruiter`, robots: { index: false } } : { title: 'Certificate | Edcruiter', robots: { index: false } };
}

export default async function CertificatePage({ params }: Props) {
  const { id } = await params;
  const cert = await load(id);
  if (!cert) notFound();
  const date = new Date(cert.passed_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-4">
      <div className="bg-white border-4 border-double border-indigo-200 rounded-2xl p-8 sm:p-12 text-center space-y-4">
        <Award className="w-14 h-14 text-indigo-600 mx-auto" />
        <p className="text-sm uppercase tracking-[0.2em] text-slate-500 font-semibold">Certificate of completion</p>
        <p className="text-slate-600">This is to certify that</p>
        <p className="text-3xl sm:text-4xl font-black text-slate-900 break-words">{cert.name}</p>
        <p className="text-slate-600">completed the Edcruiter course</p>
        <p className="text-2xl font-bold text-indigo-800">{cert.course}</p>
        <p className="text-slate-600">{cert.lessons} lesson{cert.lessons === 1 ? '' : 's'} · quiz score {cert.score}% · {date}</p>
        <p className="text-xs text-slate-400 pt-4">Certificate number {cert.id}. Check it at this page&apos;s address.</p>
      </div>
      <div className="flex justify-center gap-3 print:hidden">
        <PrintButton />
        <Link href="/courses" className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-800">More courses</Link>
      </div>
    </div>
  );
}
