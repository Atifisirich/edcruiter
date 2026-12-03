'use client';

export default function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700">
      Print or save as PDF
    </button>
  );
}
