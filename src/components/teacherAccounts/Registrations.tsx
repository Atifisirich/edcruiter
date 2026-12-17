'use client';

/** How far the people moved from a lead list have got with registering. */

import React from 'react';
import { Badge, Card, CardHeader } from '@/components/admin/ui';

export type RegistrationStage = 'Link sent' | 'Registered' | 'Test started' | 'Test completed' | 'Interview booked';

export interface RegistrationData {
  enabled: boolean;
  link_sent: number;
  registered: number;
  started: number;
  completed: number;
  accounts: number;
  people: Record<string, { stage: RegistrationStage; account: boolean }>;
}

export type RegistrationStep = 'link' | 'registered' | 'started' | 'completed';

/** With `onPick`, each card is a button that shows just those people; `active` marks the chosen one. */
export default function Registrations({ data, onPick, active }: { data: RegistrationData; onPick?: (step: RegistrationStep) => void; active?: RegistrationStep | null }) {
  const steps = [
    ['Link sent', data.link_sent, 'link'],
    ['Registered', data.registered, 'registered'],
    ['Test started', data.started, 'started'],
    ['Test completed', data.completed, 'completed'],
  ] as const;

  return (
    <Card>
      <CardHeader title="Registrations" description="What the people moved to Candidates have done so far." />
      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {steps.map(([label, count, step], i) => {
          const body = (
            <>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">{count}</p>
              <p className="text-sm text-slate-600">{i + 1}. {label}</p>
            </>
          );
          return (
            <li key={label}>
              {onPick ? (
                <button type="button" onClick={() => onPick(step)} aria-pressed={active === step} title={`Show the ${count} ${count === 1 ? 'person' : 'people'}`}
                  className={`w-full text-left rounded-xl border p-3 cursor-pointer transition-colors ${active === step ? 'bg-indigo-50 border-indigo-300' : 'bg-slate-50 border-slate-200 hover:bg-indigo-50/50 hover:border-indigo-200'}`}>
                  {body}
                </button>
              ) : (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">{body}</div>
              )}
            </li>
          );
        })}
      </ol>
      {data.enabled && (
        <p className="mt-3 text-sm text-slate-600">
          <strong className="text-slate-900 tabular-nums">{data.accounts}</strong> {data.accounts === 1 ? 'teacher account' : 'teacher accounts'} created.
        </p>
      )}
    </Card>
  );
}

export function RegistrationBadges({ person }: { person?: { stage: RegistrationStage; account: boolean } }) {
  if (!person) return null;
  return (
    <>
      <Badge tone={person.stage === 'Test completed' || person.stage === 'Interview booked' ? 'emerald' : 'indigo'}>{person.stage}</Badge>
      {person.account && <Badge>Has account</Badge>}
    </>
  );
}
