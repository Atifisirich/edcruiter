'use client';

/** Sets the subject of every ticked teacher in one go, from the school's own list. */

import React, { useEffect, useState } from 'react';
import { buttonClass, selectClass } from './ui';

export default function BulkSubject({ schoolId, ids, onDone }: { schoolId: string; ids: string[]; onDone: (message: string, ok: boolean) => void }) {
  const [subjects, setSubjects] = useState<string[]>([]);
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch(`/api/candidates/subject?school_id=${encodeURIComponent(schoolId)}`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setSubjects(d.subjects));
  }, [schoolId]);

  const apply = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/candidates/subject?school_id=${encodeURIComponent(schoolId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, subject }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not set the subject.');
      onDone(`${subject} set for ${data.updated} ${data.updated === 1 ? 'teacher' : 'teachers'}.${data.skipped ? ` ${data.skipped} skipped: ${data.first_problem}` : ''}`, true);
    } catch (err) {
      onDone(err instanceof Error ? err.message : 'Could not set the subject.', false);
    } finally { setBusy(false); }
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <select value={subject} onChange={(e) => setSubject(e.target.value)} className={`${selectClass} py-1.5 text-xs`} aria-label="Subject for the selected teachers">
        <option value="">Set subject…</option>
        {subjects.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <button type="button" disabled={!subject || busy || !ids.length} onClick={() => void apply()} className={buttonClass('secondary', 'sm')}>{busy ? 'Saving…' : 'Apply'}</button>
    </span>
  );
}
