'use client';

import React from 'react';
import Link from 'next/link';

export interface Person {
  teacher_id: string; name: string; handle: string | null; photo: string; headline: string;
  location?: string; subjects?: string[]; state: 'none' | 'sent' | 'received' | 'connected' | 'self';
}

export function Avatar({ name, photo, size = 'w-12 h-12 text-lg' }: { name: string; photo: string; size?: string }) {
  return (
    <div className={`${size} rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold overflow-hidden shrink-0`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : name.trim().charAt(0).toUpperCase()}
    </div>
  );
}

/** One teacher with their name, headline and whatever buttons fit. */
export default function PersonRow({ p, children }: { p: Person; children?: React.ReactNode }) {
  const sub = [p.headline, p.location, p.subjects?.slice(0, 3).join(', ')].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-3 py-3">
      <Avatar name={p.name} photo={p.photo} />
      <div className="min-w-0 flex-1">
        {p.handle ? <Link href={`/t/${p.handle}`} className="font-semibold text-slate-900 hover:text-indigo-700 break-words">{p.name}</Link> : <p className="font-semibold text-slate-900">{p.name}</p>}
        {sub && <p className="text-sm text-slate-500 line-clamp-2">{sub}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 shrink-0">{children}</div>
    </li>
  );
}
