import React from 'react';
import { COMPANY } from '@/lib/company';

/** "Edcruiter is a unit of …", once the company's registered name is filled in. */
export default function CompanyLine({ className = '' }: { className?: string }) {
  if (!COMPANY.legalName) return null;
  return (
    <p className={className}>
      Edcruiter is a unit of <strong>{COMPANY.legalName}</strong>.
      {COMPANY.address && <> Registered office: {COMPANY.address}.</>}
      {COMPANY.cin && <> CIN: {COMPANY.cin}.</>}
    </p>
  );
}
