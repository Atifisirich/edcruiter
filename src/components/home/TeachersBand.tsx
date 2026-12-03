/** On the home page: the free side of Edcruiter, for teachers. */
import Link from 'next/link';
import { ArrowRight, GraduationCap } from 'lucide-react';

export default function TeachersBand() {
  return (
    <section className="w-full py-10 border-b border-emerald-100 bg-emerald-50">
      <div className="max-w-6xl mx-auto px-4 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-start gap-4">
          <span className="w-12 h-12 rounded-2xl bg-white border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0"><GraduationCap className="w-6 h-6" /></span>
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">For teachers, free</p>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900">Your teaching profile, schools that are hiring, and teachers like you</h2>
            <p className="text-sm text-slate-600">Make a profile schools can find, follow schools for job alerts, join teachers in your subject and city, and earn certificates.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Link href="/teacher/account?join=1" className="px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 inline-flex items-center gap-2">Join free <ArrowRight className="w-4 h-4" /></Link>
          <Link href="/teachers" className="px-5 py-3 rounded-xl bg-white border border-emerald-200 text-emerald-800 text-sm font-bold hover:bg-emerald-100">How it works</Link>
        </div>
      </div>
    </section>
  );
}
