/** Every school hiring on Edcruiter, with its open jobs. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { Building2, MapPin } from 'lucide-react';
import { getNetworkStore } from '@/lib/network/records';
import { schoolList } from '@/lib/network/schools';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Schools hiring teachers | Edcruiter',
  description: 'Schools hiring teachers on Edcruiter. Follow a school to hear about its new jobs first.',
};

export default async function SchoolsPage() {
  const net = getNetworkStore();
  const schools = net ? await schoolList(net) : [];
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-black text-slate-900">Schools hiring on Edcruiter</h1>
        <p className="text-slate-600">Follow a school and we email you when it posts a new job.</p>
      </header>
      {schools.length === 0 ? (
        <p className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-600">No schools to show yet. <Link href="/jobs" className="text-indigo-700 font-semibold">See open jobs</Link></p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {schools.map((s) => (
            <li key={s.id}>
              <Link href={`/schools/${s.id}`} className="flex flex-col bg-white border border-slate-200 rounded-2xl overflow-hidden hover:border-indigo-300 hover:shadow-sm h-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600">
                <div className="h-14 bg-gradient-to-br from-indigo-600 to-sky-500" aria-hidden="true" />
                <div className="px-5 pb-5 flex gap-4">
                  <div className="-mt-6 w-14 h-14 rounded-xl bg-white ring-1 ring-slate-200 border-2 border-white flex items-center justify-center overflow-hidden shrink-0">
                    {s.logo_url
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={s.logo_url} alt="" className="w-full h-full object-contain" />
                      : <Building2 className="w-7 h-7 text-indigo-600" aria-hidden="true" />}
                  </div>
                  <div className="min-w-0 space-y-1 pt-2">
                    <p className="font-bold text-slate-900 break-words">{s.name}</p>
                    {s.tagline && <p className="text-sm text-slate-600 line-clamp-2">{s.tagline}</p>}
                    {s.cities.length > 0 && <p className="text-xs text-slate-500 inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" aria-hidden="true" />{s.cities.join(', ')}</p>}
                    <p className="text-sm font-semibold text-indigo-700">{s.open_jobs === 0 ? 'No open jobs right now' : `${s.open_jobs} open job${s.open_jobs === 1 ? '' : 's'}`}</p>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
