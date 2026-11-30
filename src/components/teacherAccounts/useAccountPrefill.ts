'use client';

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { EXPERIENCE_OPTIONS } from '@/lib/experience';
import { OTHER_QUALIFICATION, QUALIFICATION_OPTIONS } from '@/lib/qualifications';
import { readAccountState } from './api';

interface ApplyFields {
  name: string;
  email: string;
  phone: string;
  qualification: string;
  experience_band: string;
  prior_org: string;
}

/**
 * Fills the job application form from the signed-in teacher's account. Only
 * boxes the teacher can see and that are still empty are filled. Returns true
 * once something came from an account.
 */
export function useAccountPrefill<T extends ApplyFields>(
  setForm: Dispatch<SetStateAction<T>>,
  setOtherQualification: Dispatch<SetStateAction<string>>,
): boolean {
  const [filled, setFilled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void readAccountState().then((state) => {
      const me = state?.enabled ? state.account : null;
      if (cancelled || !me) return;
      const qualification = me.profile?.qualification || '';
      const listed = QUALIFICATION_OPTIONS.includes(qualification);
      const experience = me.profile?.experience_band || '';
      setForm((f) => ({
        ...f,
        name: f.name || me.name || '',
        email: f.email || me.email || '',
        phone: f.phone || me.phone || '',
        qualification: f.qualification || (qualification ? (listed ? qualification : OTHER_QUALIFICATION) : ''),
        experience_band: f.experience_band || (EXPERIENCE_OPTIONS.includes(experience) ? experience : ''),
        prior_org: f.prior_org || me.profile?.current_employer || '',
      }));
      if (qualification && !listed) setOtherQualification((v) => v || qualification);
      setFilled(true);
    });
    return () => { cancelled = true; };
  }, [setForm, setOtherQualification]);

  return filled;
}
