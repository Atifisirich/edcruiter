'use client';

/** A teacher's check-in pass: a QR code and the same code in letters, to show at the venue. */

import React, { useEffect, useState } from 'react';
import { Badge, Card, CardHeader } from '@/components/admin/ui';
import { qrSvg } from '@/lib/fairs/qr';
import { fairApi } from './api';

export default function QrPass({ url }: { url: string }) {
  const [pass, setPass] = useState<{ code: string; checked_in_at: string | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fairApi<{ code: string; checked_in_at: string | null }>(`${url}&part=pass`)
      .then((p) => { if (!cancelled) setPass(p); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [url]);
  if (!pass) return null;
  const spaced = `${pass.code.slice(0, 4)} ${pass.code.slice(4)}`;
  return (
    <Card>
      <CardHeader
        title="Your fair pass"
        description="Show this at the entrance. Staff scan it, or read out the code."
        action={pass.checked_in_at ? <Badge tone="emerald">Checked in</Badge> : <Badge tone="slate">Not checked in</Badge>}
      />
      <div className="flex flex-wrap items-center gap-4">
        <div className="h-40 w-40 shrink-0 rounded-lg border border-slate-200 bg-white p-1 [&>svg]:h-full [&>svg]:w-full" role="img" aria-label={`QR code for pass ${spaced}`} dangerouslySetInnerHTML={{ __html: qrSvg(pass.code) }} />
        <p className="text-2xl font-mono font-semibold tracking-widest text-slate-900">{spaced}</p>
      </div>
    </Card>
  );
}
