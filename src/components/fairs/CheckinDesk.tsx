'use client';

/**
 * Fair-day check-in. Scans a teacher's QR pass with the phone camera when the
 * browser can read QR codes, and always lets staff type the code instead.
 * `endpoint` is the route to send { action: 'checkin', code } to.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { buttonClass, Card, CardHeader, inputClass } from '@/components/admin/ui';
import { ErrorNote, OkNote } from '@/components/teacherAccounts/parts';
import { fairApi } from './api';

interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
type DetectorClass = new (options: { formats: string[] }) => Detector;

export default function CheckinDesk({ endpoint, method, body, onDone }: {
  endpoint: string; method: 'POST' | 'PATCH'; body: Record<string, unknown>; onDone?: () => void;
}) {
  const [code, setCode] = useState('');
  const [ok, setOk] = useState('');
  const [error, setError] = useState('');
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);
  const canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

  const submit = useCallback(async (raw: string) => {
    if (busy.current || !raw.trim()) return;
    busy.current = true;
    setError('');
    try {
      const r = await fairApi<{ checkin: { name: string; already: boolean } }>(endpoint, method, { ...body, action: 'checkin', code: raw });
      setOk(r.checkin.already ? `${r.checkin.name} was already checked in.` : `${r.checkin.name} is checked in.`);
      setCode('');
      onDone?.();
    } catch (e) {
      setOk('');
      setError((e as Error).message);
    } finally {
      // A short pause so one pass held in front of the camera is not sent twice.
      window.setTimeout(() => { busy.current = false; }, 2000);
    }
  }, [endpoint, method, body, onDone]);

  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    const Detector = (window as unknown as { BarcodeDetector: DetectorClass }).BarcodeDetector;
    const detector = new Detector({ formats: ['qr_code'] });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (s) => {
        stream = s;
        if (stopped || !video.current) return;
        video.current.srcObject = s;
        await video.current.play();
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const found = await detector.detect(video.current);
            if (found[0]) await submit(found[0].rawValue);
          } catch { /* a frame that could not be read */ }
          window.setTimeout(() => void tick(), 400);
        };
        void tick();
      })
      .catch(() => { setError('The camera could not be opened. Type the code instead.'); setScanning(false); });
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [scanning, submit]);

  return (
    <Card className="space-y-3">
      <CardHeader title="Check in a teacher" description="Scan the QR pass on their phone, or type the code under it." />
      <ErrorNote>{error}</ErrorNote>
      <OkNote>{ok}</OkNote>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void submit(code); }}>
        <input aria-label="Pass code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Pass code" autoCapitalize="characters" autoComplete="off" className={`${inputClass} max-w-48 font-mono uppercase`} />
        <button type="submit" className={buttonClass('primary')}>Check in</button>
        {canScan && (
          <button type="button" className={buttonClass('secondary')} onClick={() => setScanning((s) => !s)}>{scanning ? 'Stop camera' : 'Scan with camera'}</button>
        )}
      </form>
      {scanning && <video ref={video} muted playsInline className="w-full max-w-sm rounded-lg bg-black" />}
    </Card>
  );
}
