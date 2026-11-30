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

export default function Registrations({ data }: { data: RegistrationData }) {
  const steps = [
    ['Link sent', data.link_sent],
    ['Registered', data.registered],
    ['Test started', data.started],
    ['Test completed', data.completed],
  ] as const;

  return (
    <Card>
      <CardHeader title="Registrations" description="What the people moved to Candidates have done so far." />
      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {steps.map(([label, count], i) => (
          <li key={label} className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <p className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums">{count}</p>
            <p className="text-sm text-slate-600">{i + 1}. {label}</p>
          </li>
        ))}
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
