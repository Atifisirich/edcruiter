/** The teachers' side of Edcruiter, explained: free profile, jobs, schools, community, courses. */
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight, Award, Bell, Briefcase, Building2, Eye, GraduationCap, MessageSquare, MessagesSquare, ShieldCheck, UserCircle2, Users,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'For teachers: your free teaching profile | Edcruiter',
  description: 'Make a free teaching profile schools can find, follow schools for job alerts, join teachers in your subject and city, and earn certificates.',
};

const FEATURES = [
  { Icon: UserCircle2, title: 'A profile that shows your teaching', line: 'Your subjects, experience, certificates, skills and a short demo lesson video. Upload your CV and we fill it in for you.' },
  { Icon: Eye, title: 'Schools find you', line: 'Schools on Edcruiter search profiles all year and invite teachers to apply. You choose who sees your page.' },
  { Icon: Bell, title: 'Job alerts', line: 'Follow schools you like, or choose subjects and a city. We tell you when a new job is posted.' },
  { Icon: Users, title: 'Connect with teachers', line: 'Connect with teachers you know, endorse their skills and write recommendations that show on their profile.' },
  { Icon: MessagesSquare, title: 'Groups and community', line: 'Ask questions and share what works in class, in groups for your subject, board and city.' },
  { Icon: MessageSquare, title: 'Messages', line: 'Talk to teachers you are connected with, and reply to schools that invite you.' },
  { Icon: GraduationCap, title: 'Free courses', line: 'Short courses with a quiz. Pass and get a certificate and a badge on your profile.' },
  { Icon: ShieldCheck, title: 'Your contact details stay private', line: 'Schools never see your phone or email unless you apply to them.' },
];

const STEPS = [
  'Join free with your name, email and mobile number.',
  'Fill in your profile, or upload your CV to fill it in for you.',
  'Choose who can see it: everyone, only schools, or only you.',
  'Follow schools, join groups, and apply to jobs with one tap.',
];

export default function TeachersPage() {
  return (
    <div className="bg-[#f8fafc]">
      <section className="max-w-5xl mx-auto px-4 pt-14 pb-12 text-center space-y-5">
        <p className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">Free for teachers</p>
        <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-slate-900">The professional network for teachers</h1>
        <p className="text-lg text-slate-600 max-w-2xl mx-auto">Your teaching profile, schools that are hiring, and thousands of teachers like you, in one place.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link href="/teacher/account?join=1" className="px-6 py-3.5 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 inline-flex items-center gap-2">Make my free profile <ArrowRight className="w-4 h-4" /></Link>
          <Link href="/teacher/account" className="px-6 py-3.5 rounded-xl bg-white border border-slate-300 text-slate-800 font-bold hover:bg-slate-50">Sign in</Link>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-4 pb-14">
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {FEATURES.map(({ Icon, title, line }) => (
            <li key={title} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
              <span className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Icon className="w-5 h-5" /></span>
              <h2 className="font-bold text-slate-900">{title}</h2>
              <p className="text-sm text-slate-600">{line}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-white border-y border-slate-200">
        <div className="max-w-4xl mx-auto px-4 py-14 space-y-6">
          <h2 className="text-2xl font-black text-slate-900 text-center">Ready in five minutes</h2>
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-3 items-start">
                <span className="w-8 h-8 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0">{i + 1}</span>
                <p className="text-slate-700 pt-1">{s}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 py-14 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link href="/jobs" className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-indigo-300 space-y-1">
          <Briefcase className="w-6 h-6 text-indigo-600" /><p className="font-bold text-slate-900">Open teaching jobs</p><p className="text-sm text-slate-600">See who is hiring now.</p>
        </Link>
        <Link href="/schools" className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-indigo-300 space-y-1">
          <Building2 className="w-6 h-6 text-indigo-600" /><p className="font-bold text-slate-900">Schools</p><p className="text-sm text-slate-600">Follow schools for job alerts.</p>
        </Link>
        <Link href="/courses" className="bg-white border border-slate-200 rounded-2xl p-5 hover:border-indigo-300 space-y-1">
          <Award className="w-6 h-6 text-indigo-600" /><p className="font-bold text-slate-900">Courses</p><p className="text-sm text-slate-600">Earn certificates for your profile.</p>
        </Link>
      </section>

      <section className="max-w-3xl mx-auto px-4 pb-16 text-center space-y-4">
        <h2 className="text-2xl font-black text-slate-900">Join the teachers already on Edcruiter</h2>
        <Link href="/teacher/account?join=1" className="px-6 py-3.5 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 inline-flex items-center gap-2">Make my free profile <ArrowRight className="w-4 h-4" /></Link>
        <p className="text-sm text-slate-500">Hiring for a school? <Link href="/" className="text-indigo-700 font-semibold">See Edcruiter for schools</Link></p>
      </section>
    </div>
  );
}
