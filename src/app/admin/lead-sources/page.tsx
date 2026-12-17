'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Trash2 } from 'lucide-react';
import { useAdmin } from '@/components/admin/adminContext';
import { Card, CardHeader, PageHeader, buttonClass, inputClass, selectClass } from '@/components/admin/ui';

interface Source { id: string; name: string; kind: string; token: string; link: string }
interface Row { name: string; leads: number; candidates: number; tested: number; shortlisted: number; joined: number; joinedPercent: number }
interface Data {
  kinds: { key: string; label: string }[];
  sources: Source[];
  stats: Row[];
  vacancies: { id: string; title: string }[];
  meta: { page_id: string; form_id?: string } | null;
  intake: { secret: string } | null;
  urls: { meta: string; intake: string; go: string };
  meta_ready: boolean;
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={buttonClass('secondary', 'sm')}
      onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}
    >
      {done ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {done ? 'Copied' : label}
    </button>
  );
}

/** Where leads and candidates come from, and how many of each source end up joining. */
export default function LeadSourcesPage() {
  const { schoolId } = useAdmin();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState('naukri');
  const [jobId, setJobId] = useState('');
  const [pageId, setPageId] = useState('');
  const [formId, setFormId] = useState('');
  const [showKey, setShowKey] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch(`/api/lead-sources?school_id=${encodeURIComponent(schoolId)}`);
    const d = await r.json().catch(() => ({}));
    if (r.ok) { setData(d); setPageId(d.meta?.page_id ?? ''); setFormId(d.meta?.form_id ?? ''); } else setError(d.error || 'Could not load.');
  }, [schoolId]);
  useEffect(() => { const t = setTimeout(() => void load(), 0); return () => clearTimeout(t); }, [load]);

  async function send(url: string, method: string, body?: unknown) {
    setError('');
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify({ school_id: schoolId, ...(body as object) }) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setError(d.error || 'That did not work. Try again.');
    await load();
    return r.ok;
  }

  const linkFor = (s: Source) => (jobId ? `${s.link}&job=${encodeURIComponent(jobId)}` : s.link);

  return (
    <div className="space-y-6">
      <PageHeader title="Lead sources" description="Know which Naukri post, ad or newspaper advert brings the teachers who actually join. Make a link for each place you advertise." />
      {error && <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2">{error}</p>}

      <Card>
        <CardHeader title="Results by source" description="Everyone who came through a tracked link, an ad or a webhook, and how far they got." />
        {!data ? <p className="text-sm text-slate-500">Loading...</p> : data.stats.length === 0 ? (
          <p className="text-sm text-slate-500">Nobody yet. Share a link below and people will show up here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500">
                <th className="py-2 pr-4 font-medium">Source</th><th className="py-2 pr-4 font-medium">Leads</th><th className="py-2 pr-4 font-medium">Registered</th>
                <th className="py-2 pr-4 font-medium">Took the test</th><th className="py-2 pr-4 font-medium">Shortlisted</th><th className="py-2 pr-4 font-medium">Joined</th>
              </tr></thead>
              <tbody>{data.stats.map((r) => (
                <tr key={r.name} className="border-t border-slate-100">
                  <td className="py-2 pr-4 font-medium text-slate-900">{r.name}</td>
                  <td className="py-2 pr-4 tabular-nums">{r.leads}</td>
                  <td className="py-2 pr-4 tabular-nums">{r.candidates}</td>
                  <td className="py-2 pr-4 tabular-nums">{r.tested}</td>
                  <td className="py-2 pr-4 tabular-nums">{r.shortlisted}</td>
                  <td className="py-2 pr-4 tabular-nums">{r.joined} <span className="text-slate-400">({r.joinedPercent}%)</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Tracked apply links" description="Put one link in each place you advertise. Everyone who applies through it is tagged with that name." />
        <form className="flex flex-wrap gap-2 mb-4" onSubmit={async (e) => { e.preventDefault(); if (await send('/api/lead-sources', 'POST', { name: name.trim() || data?.kinds.find((k) => k.key === kind)?.label, kind })) setName(''); }}>
          <select aria-label="Kind of source" className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
            {data?.kinds.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
          <input aria-label="Name of the source" className={`${inputClass} max-w-xs`} placeholder="Name, such as Naukri - November post" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className={buttonClass('primary')}><Link2 className="w-4 h-4" /> Create link</button>
        </form>
        {data && data.vacancies.length > 0 && (
          <label className="block text-xs text-slate-500 mb-3">Open the link on this vacancy{' '}
            <select className={selectClass} value={jobId} onChange={(e) => setJobId(e.target.value)}>
              <option value="">The school's open vacancy</option>
              {data.vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
            </select>
          </label>
        )}
        <ul className="divide-y divide-slate-100">
          {data?.sources.map((s) => (
            <li key={s.id} className="py-2 flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-900 min-w-40">{s.name}</span>
              <code className="text-xs text-slate-500 truncate max-w-md flex-1">{linkFor(s)}</code>
              <CopyButton text={linkFor(s)} label="Copy link" />
              <button type="button" aria-label={`Remove ${s.name}`} className={buttonClass('secondary', 'sm')} onClick={() => void send(`/api/lead-sources?school_id=${encodeURIComponent(schoolId)}&id=${encodeURIComponent(s.id)}`, 'DELETE')}><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
          {data && data.sources.length === 0 && <li className="py-2 text-sm text-slate-500">No links yet.</li>}
        </ul>
        <p className="text-xs text-slate-500 mt-3">Removing a link only hides it here. People who already use it are still tagged.</p>
      </Card>

      <Card>
        <CardHeader title="Facebook and Instagram lead ads" description="People who fill in your lead form appear in your Inbound leads list." />
        <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-700 mb-4">
          <li>Enter your Facebook Page ID below (and a form ID if you want only one form) and save.</li>
          <li>Ask your Edcruiter contact to switch on lead ads for your account. This needs a Meta app set up once by us.{data && !data.meta_ready ? ' It is not switched on yet.' : ''}</li>
          <li>In Meta, subscribe the Page to leads and use this address as the callback: <code className="text-xs">{data?.urls.meta}</code></li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Facebook Page ID" className={`${inputClass} max-w-xs`} placeholder="Facebook Page ID" inputMode="numeric" value={pageId} onChange={(e) => setPageId(e.target.value)} />
          <input aria-label="Form ID (optional)" className={`${inputClass} max-w-xs`} placeholder="Form ID (optional)" inputMode="numeric" value={formId} onChange={(e) => setFormId(e.target.value)} />
          <button type="button" className={buttonClass('primary')} onClick={() => void send('/api/lead-sources/meta', 'POST', { page_id: pageId, form_id: formId })}>Save</button>
          {data?.meta && <button type="button" className={buttonClass('secondary')} onClick={() => void send(`/api/lead-sources/meta?school_id=${encodeURIComponent(schoolId)}`, 'DELETE')}>Disconnect</button>}
        </div>
      </Card>

      <Card>
        <CardHeader title="Other tools (Zapier, Make, Google Ads, job portals)" description="Send leads from any tool that can post to a web address." />
        {!data?.intake ? (
          <button type="button" className={buttonClass('primary')} onClick={() => void send('/api/lead-sources/intake', 'POST', {})}>Create my lead key</button>
        ) : (
          <div className="space-y-3 text-sm text-slate-700">
            <p>1. Make the tool send a POST to this address: <code className="text-xs">{data.urls.intake}</code> <CopyButton text={data.urls.intake} /></p>
            <p>2. Add a header named <code className="text-xs">x-lead-key</code> with your key:{' '}
              <code className="text-xs">{showKey ? data.intake.secret : '••••••••••••••••'}</code>{' '}
              <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setShowKey((v) => !v)}>{showKey ? 'Hide' : 'Show'}</button>{' '}
              <CopyButton text={data.intake.secret} label="Copy key" />
            </p>
            <p>3. Send the lead as JSON, for example <code className="text-xs">{'{"name":"Asha Rao","phone":"9876543210","email":"asha@example.com","subject":"Maths","job":"Maths teacher","source":"Naukri"}'}</code>. Name and phone are needed; the rest is optional.</p>
            <p className="text-xs text-slate-500">The same phone or email is never added twice. Keep the key private. If it leaks, make a new one and the old one stops working.</p>
            <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => { if (confirm('Make a new key? The old key stops working at once.')) void send('/api/lead-sources/intake', 'POST', {}); }}>Make a new key</button>
          </div>
        )}
      </Card>
    </div>
  );
}
