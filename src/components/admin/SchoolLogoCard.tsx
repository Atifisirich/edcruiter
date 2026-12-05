'use client';

import React, { useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Card, CardHeader, buttonClass } from './ui';
import { useAdmin } from './adminContext';

/**
 * Makes a logo picture small enough to keep: at most 200 px tall and 600 px
 * wide, as a PNG so a see-through background stays see-through. A photo-like
 * logo that is still too big as a PNG is kept as a JPEG instead.
 */
function logoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG or WebP picture of your logo.'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 200 / img.naturalHeight, 600 / img.naturalWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) return reject(new Error('Your browser could not read this picture.'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL('image/png');
      if (png.length < 270_000) return resolve(png);
      // A JPEG has no see-through parts, so they become white rather than black.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This picture could not be opened. Choose a PNG or JPG.')); };
    img.src = url;
  });
}

/** The school's logo, at the top of every offer letter, the offer email and the school's public page. HR or the admin can change it. */
export default function SchoolLogoCard() {
  const { school, schoolId, setSchool, toast } = useAdmin();
  const [busy, setBusy] = useState(false);
  const logo = school?.logo_url;

  const call = async (method: 'PUT' | 'DELETE', logoData?: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/schools/${encodeURIComponent(school?.id || schoolId)}/logo`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(logoData ? { body: JSON.stringify({ logo: logoData }) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { toast(data.error || 'That could not be saved. Try again.', 'error'); return; }
      if (school) setSchool({ ...school, logo_url: data.logo_url || undefined });
      toast(method === 'PUT' ? 'Logo saved. It is on your offer letters now.' : 'Logo removed.', 'success');
    } catch {
      toast('Could not reach the server. Check your connection and try again.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      await call('PUT', await logoDataUrl(file));
    } catch (e) {
      toast(e instanceof Error ? e.message : 'This picture could not be used.', 'error');
    }
  };

  return (
    <Card>
      <CardHeader title="School logo" description="Shown at the top of every offer letter: on screen, on paper, in the email to the teacher and on their offer page. Also on your public school page." />
      <div className="flex flex-wrap items-center gap-4">
        <div className="h-20 w-40 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden">
          {logo
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={logo} alt={`${school?.name ?? 'School'} logo`} className="max-h-16 max-w-36 object-contain" />
            : <span className="text-xs text-slate-400">No logo yet</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <label className={`${buttonClass('secondary')} ${busy ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
            <ImagePlus className="w-4 h-4" /> {logo ? 'Change logo' : 'Upload logo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {logo && (
            <button type="button" disabled={busy} onClick={() => { if (window.confirm('Remove the logo from your offer letters and school page?')) void call('DELETE'); }} className={buttonClass('ghost')}>
              <Trash2 className="w-4 h-4" /> Remove
            </button>
          )}
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">PNG, JPG or WebP. A logo on a clear or white background looks best.</p>
    </Card>
  );
}
