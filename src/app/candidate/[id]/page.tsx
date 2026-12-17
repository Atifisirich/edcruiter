'use client';

import CandidateScores from '@/components/candidate/CandidateScores';
import AccountInvite from '@/components/teacherAccounts/AccountInvite';
import AccountGate from '@/components/candidate/AccountGate';
import { readAccountState, type AccountState } from '@/components/teacherAccounts/api';
import { needsAccount } from '@/lib/teacherAccounts/accountGate';
import { experienceChoices } from '@/lib/experience';
import React, { useState, useEffect, useRef, use } from 'react';
import Link from 'next/link';
import {
  Sparkles, CheckCircle2, ShieldAlert, Award, FileText, Video,
  Clock, Lock, Check, UserCheck, AlertTriangle, Play, HelpCircle,
  Maximize2, Minimize2, Eye, Shield, Upload, FileCheck, Brain, ArrowRight,
  Camera, Monitor, ShieldCheck, Users, LogIn, ChevronRight, Loader2, Copy, KeyRound
} from 'lucide-react';
import { Candidate, StageConfig, StageKey, StageResult, QuestionnaireItem, AssessmentPack, HRPolicyDocument, ScheduledInterview, PolicyQuestion } from '@/lib/types';
import PolicyVideoStep, { type PolicyAnswerDraft } from '@/components/candidate/PolicyVideoStep';
import HelpAssistant from '@/components/shared/HelpAssistant';
import { SLOKA_DEFAULT_STAGES, DEFAULT_QUESTIONNAIRES } from '@/lib/defaultData';
import LiveProctoringWebcam from '@/components/candidate/LiveProctoringWebcam';
import ApplicationIdCard from '@/components/candidate/ApplicationIdCard';
import StageProgress from '@/components/candidate/StageProgress';
import StageIntro from '@/components/candidate/StageIntro';
import StageHub from '@/components/candidate/StageHub';
import StageBriefing from '@/components/candidate/StageBriefing';
import PracticeTest from '@/components/candidate/PracticeTest';
import IdentityPhoto from '@/components/candidate/IdentityPhoto';
import { stopAllMedia } from '@/lib/mediaRegistry';
import { ageFromDob, dobProblem } from '@/lib/age';
import { STAGE_ORDER } from '@/lib/candidateStageGuide';
import type { TypingRaw } from '@/lib/answerBehaviour';
import VideoRecorderUpload from '@/components/candidate/VideoRecorderUpload';
import PDFResumeUploader from '@/components/candidate/PDFResumeUploader';
import StructuredLessonPlanEditor from '@/components/candidate/StructuredLessonPlanEditor';
import { resolveSubjectPacket, subjectBucket, segmentTier } from '@/lib/questionBank';
import { enterFullscreen, inFullscreen } from '@/lib/fullscreen';
import { pickActivePack, sameSubject } from '@/lib/subjectMatch';
import { isUnresolvedSubject } from '@/lib/subjectCatalog';
import { MIN_LESSON_WORDS, countWords } from '@/lib/testRules';

// The Stage 1 subject/segment <select> options use exact-case canonical
// values ("Biology", not "biology") — a <select> whose bound value doesn't
// exactly match any <option value> silently renders as if the FIRST option
// were chosen, with no visual indication anything is wrong. A candidate
// record created through a path that doesn't write the canonical casing
// (seen in practice: WhatsApp lead capture storing "biology") would show
// "Physics" selected on screen while the real stored value stayed whatever
// it actually was — confusing for a candidate editing their own profile,
// and worth normalizing on load rather than requiring every write path to
// agree on exact casing forever.
const SUBJECT_OPTIONS = ['Physics', 'Mathematics', 'Biology', 'Chemistry', 'English', 'Social Studies'];
const SEGMENT_OPTIONS = ['Secondary (Grades 9-10)', 'Senior Secondary (Grades 11-12)', 'Middle School (Grades 6-8)', 'Primary (Grades 1-5)'];
import { OTHER_QUALIFICATION, QUALIFICATION_GROUPS, QUALIFICATION_OPTIONS } from '@/lib/qualifications';
import SalaryInput from '@/components/SalaryInput';
import { salaryOf } from '@/lib/salary';

function canonicalOption(raw: string | undefined, options: string[]): string {
  if (!raw) return '';
  const match = options.find((opt) => opt.toLowerCase() === raw.toLowerCase());
  return match || raw;
}

interface PageProps {
  params: Promise<{ id: string }>;
}

const STAGE_DISPLAY_INFO: Record<string, { shortTitle: string; subtitle: string; icon: any }> = {
  identity_verification: { shortTitle: 'Identity & CV', subtitle: 'Bio & Resume', icon: UserCheck },
  written_theory: { shortTitle: 'Written / Theory', subtitle: 'Pedagogy & Lesson', icon: FileText },
  micro_teaching_demo: { shortTitle: 'Teaching Demo', subtitle: '5-Min Video Demo', icon: Video },
  situational_scenario: { shortTitle: 'Situational Scenarios', subtitle: 'Classroom Cases', icon: Users },
  hr_policy_briefing: { shortTitle: 'HR Policies', subtitle: 'Signoff & Code', icon: ShieldCheck },
};

export default function CandidateAssessmentPage({ params }: PageProps) {
  const resolvedParams = use(params);
  const candidateId = resolvedParams.id;

  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [stageResults, setStageResults] = useState<StageResult[]>([]);
  const [activeStageKey, setActiveStageKey] = useState<StageKey>('identity_verification');
  const [loading, setLoading] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Live AI Proctoring Telemetry State
  const [proctoringWarnings, setProctoringWarnings] = useState<number>(0);
  const [proctoringTrustScore, setProctoringTrustScore] = useState<number>(100);
  const [proctoringStatus, setProctoringStatus] = useState<string>('Clear & Verified');
  const [customQuestions, setCustomQuestions] = useState<QuestionnaireItem[]>([]);
  // Which screen the candidate is on. Each stage is taken on its own: the list of
  // stages, then a briefing, then the stage itself, then back to the list.
  const [view, setView] = useState<'hub' | 'practice' | 'briefing' | 'stage'>('hub');
  const [hubNotice, setHubNotice] = useState('');
  const [attemptInfo, setAttemptInfo] = useState<{ id: string; number: number; allowed: number; resumed: boolean } | null>(null);
  // The questions and task wording for the go in progress. They arrive when the stage is
  // opened, not when the page loads, and are different if a stage was left and restarted.
  const [attemptContent, setAttemptContent] = useState<{
    mcqs?: { id: string; question_text: string; options: string[]; category: 'subject' | 'pedagogy' }[];
    prompt?: string;
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoLocked, setPhotoLocked] = useState(false);
  // Read by handlers that were created before the stage changed.
  const stageKeyRef = useRef<StageKey>('identity_verification');
  const attemptIdRef = useRef('');
  // The moment fullscreen may drop for a reason that is not the candidate's doing (a browser prompt).
  const fsGraceUntilRef = useRef(0);
  const [schoolPolicies, setSchoolPolicies] = useState<HRPolicyDocument[]>([]);
  const [scheduledInterviews, setScheduledInterviews] = useState<ScheduledInterview[]>([]);
  const [codeCopied, setCodeCopied] = useState(false);
  const [schoolName, setSchoolName] = useState<string>('');
  const [loadError, setLoadError] = useState<string | null>(null);
  // Set when the person must create or sign in to their Edcruiter account before the test opens.
  const [accountGate, setAccountGate] = useState<AccountState | null>(null);
  const [schoolSubjects, setSchoolSubjects] = useState<string[]>([]);
  const [schoolSegments, setSchoolSegments] = useState<string[]>([]);
  const [packState, setPackState] = useState<'checking' | 'ready' | 'preparing' | 'failed' | 'needs_subject' | 'missing'>('checking');
  // The subjects this school has an active test for, and the grade levels of each: the teacher chooses from these.
  const [subjectChoices, setSubjectChoices] = useState<{ subject: string; segments: string[] }[]>([]);
  const [laterSubject, setLaterSubject] = useState('');
  const [laterSubjectError, setLaterSubjectError] = useState('');
  // The subject and grades the test was last confirmed ready for.
  const [readyFor, setReadyFor] = useState('');
  const [packError, setPackError] = useState('');
  // Shown inside the page. A browser pop-up (alert) takes some browsers out of
  // fullscreen, which the proctoring then counts against the candidate.
  const [stageError, setStageError] = useState('');
  const [highlightUnanswered, setHighlightUnanswered] = useState(false);

  // The error sits next to the button that caused it; bring it into view.
  useEffect(() => {
    if (!stageError) return;
    document.getElementById('stage-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [stageError]);

  // Stage 1: Identity & PDF CV State
  const [identityData, setIdentityData] = useState({
    name: '',
    dob: '',
    age: '',
    phone: '',
    qualification: '',
    experience_band: '',
    prior_org: '',
    current_salary: '',
    expected_salary: '',
    current_location: '',
    relocation_branches: [] as string[],
    languages: [] as string[],
    notice_period: '',
    applied_segment: '',
    applied_subject: ''
  });
  // Salaries are rupees a month, digits only. "Not working now" stands in for a current salary.
  const [notWorking, setNotWorking] = useState(false);
  const [oldSalaryText, setOldSalaryText] = useState<{ current?: string; expected?: string }>({});
  const [resumePdfUrl, setResumePdfUrl] = useState<string>('');
  const [otherQualification, setOtherQualification] = useState('');

  // Stage 2: Written / Theory Response
  const [writtenTheoryResponse, setWrittenTheoryResponse] = useState<string>('');
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, string>>({});
  // How the written stage was answered, for the reviewer: when each question was first
  // answered, and how the lesson plan was typed.
  const mcqFirstAnswerRef = useRef<Record<string, number>>({});
  const mcqChangesRef = useRef(0);
  const typingRef = useRef<TypingRaw>({ chars_typed: 0, deletions: 0, pauses_over_4s: 0, active_seconds: 0, touch: false });
  const recordMcqAnswer = (id: string) => {
    if (mcqFirstAnswerRef.current[id] === undefined) mcqFirstAnswerRef.current[id] = Date.now();
    else mcqChangesRef.current += 1;
  };

  // Stage 3: Micro-Teaching 5-Min Video Demo
  const [microDemoVideoUrl, setMicroDemoVideoUrl] = useState<string>('');

  // Stage 4: Situational Scenario Video & Notes
  const [situationalVideoUrl, setSituationalVideoUrl] = useState<string>('');
  const [situationalNotes, setSituationalNotes] = useState<string>('');

  // Stage 5: HR Policy Agreement
  const [hrNoticeConfirmed, setHrNoticeConfirmed] = useState<boolean>(false);
  const [hrSafeguardingConfirmed, setHrSafeguardingConfirmed] = useState<boolean>(false);
  const [hrCustomStatement, setHrCustomStatement] = useState<string>('');
  // Stage 5: the school's policy video and the questions after it (none when the school has not set them up).
  const [policyInfo, setPolicyInfo] = useState<{ video: { id: string; title: string } | null; questions: PolicyQuestion[]; asks: boolean }>({ video: null, questions: [], asks: false });
  const [policyWatched, setPolicyWatched] = useState(false);
  const [policyAnswers, setPolicyAnswers] = useState<Record<string, PolicyAnswerDraft>>({});

  const [submitting, setSubmitting] = useState(false);
  const [allCompleted, setAllCompleted] = useState<boolean>(false);
  const [showTabViolationModal, setShowTabViolationModal] = useState<boolean>(false);

  // Age is worked out from the date of birth, so it shows on screen as soon as the date
  // is chosen, and again whenever the page is opened. It is never typed.
  const ageYears = ageFromDob(identityData.dob);
  const handleDobChange = (newDob: string) => {
    setIdentityData(prev => ({ ...prev, dob: newDob, age: ageFromDob(newDob)?.toString() ?? '' }));
  };

  useEffect(() => {
    fetchCandidateData();
  }, [candidateId]);

  // The school's test for this candidate's subject and grade level. If it has
  // not been written yet, the server writes it and this keeps asking until it
  // is ready, so the candidate waits on a clear screen instead of getting two
  // stray questions or another subject's paper.
  const packKey = candidate ? `${candidate.applied_subject}|${candidate.applied_segment}` : '';
  useEffect(() => {
    if (!candidate || loadError) return;
    if (readyFor === packKey) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const res = await fetch('/api/assessment-packs/ensure');
        const data = await res.json();
        if (cancelled) return;
        if (data.state === 'ready') {
          setPackState('ready');
          setReadyFor(packKey);
          return;
        }
        if (data.state === 'failed') {
          setPackState('failed');
          setPackError(data.error || '');
        } else if (data.state === 'needs_subject' || data.state === 'missing') {
          setPackState(data.state);
        } else {
          setPackState('preparing');
        }
      } catch {
        if (!cancelled) setPackState('preparing');
      }
      if (!cancelled) timer = setTimeout(check, 5000);
    };
    check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidate?.id, packKey, readyFor, loadError]);
  const packReady = readyFor === packKey && packKey !== '';

  // Fullscreen is left once everything is done, and the camera is switched off
  // whenever the candidate is on the list of stages, not in a stage.
  useEffect(() => {
    if (allCompleted && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }, [allCompleted]);
  useEffect(() => {
    if (allCompleted || view === 'hub') stopAllMedia();
  }, [allCompleted, view]);

  // A stage the candidate is sitting right now (stage 1 is a form and is not watched).
  const proctored = view === 'stage' && activeStageKey !== 'identity_verification';

  // Tell the server this stage is still open. A page that goes quiet for a few
  // minutes counts as left, and opening the stage again then gives new questions.
  useEffect(() => {
    if (view !== 'stage' || !attemptInfo) return;
    const body = JSON.stringify({ attempt_id: attemptInfo.id });
    const ping = () => { fetch('/api/stage-attempt/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {}); };
    const timer = setInterval(ping, 20_000);
    const onHide = () => {
      try { navigator.sendBeacon('/api/stage-attempt/ping', new Blob([body], { type: 'application/json' })); } catch { /* best effort */ }
    };
    window.addEventListener('pagehide', onHide);
    return () => { clearInterval(timer); window.removeEventListener('pagehide', onHide); };
  }, [view, attemptInfo]);

  // A refresh or a dropped connection should not lose the answers typed so far.
  useEffect(() => {
    if (view !== 'stage' || !attemptInfo || activeStageKey !== 'written_theory') return;
    const timer = setTimeout(() => {
      try { sessionStorage.setItem(`edc-draft-${attemptInfo.id}`, JSON.stringify({ mcq: mcqAnswers, lesson: writtenTheoryResponse })); } catch { /* storage may be blocked */ }
    }, 800);
    return () => clearTimeout(timer);
  }, [view, attemptInfo, activeStageKey, mcqAnswers, writtenTheoryResponse]);

  // Visibility & Fullscreen Telemetry & Active Alert Modal
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && proctored) {
        setProctoringWarnings(prev => prev + 1);
        setProctoringTrustScore(prev => Math.max(10, prev - 15));
        setProctoringStatus('Tab Switch Detected');
        setShowTabViolationModal(true);
        logProctoringEvent('TAB_SWITCH', 'Candidate switched away from assessment tab.');
      }
    };

    const handleFullscreenChange = () => {
      const isFS = !!document.fullscreenElement;
      setIsFullscreen(isFS);
      if (!isFS && proctored && !allCompleted) {
        setShowTabViolationModal(true);
        // The browser can drop fullscreen by itself when it shows a permission question. That is
        // not the candidate's doing, so it is not written against them; they are just asked to return.
        if (Date.now() < fsGraceUntilRef.current) return;
        logProctoringEvent('FULLSCREEN_EXIT', 'Candidate exited fullscreen mode during proctored exam.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [proctored, allCompleted]);

  // Overlays and other windows. A floating app, a screen-share overlay or a
  // chat window on top of the test does not change the tab, so the tab-switch
  // check never sees it, but the page loses keyboard focus. Check for that, and
  // for a second screen, while a proctored stage is open.
  useEffect(() => {
    if (!proctored || allCompleted) return;
    let lastLogged = 0;
    const reportFocusLoss = () => {
      if (document.hidden || document.hasFocus()) return;
      const now = Date.now();
      if (now - lastLogged < 15_000) return;
      lastLogged = now;
      handleProctoringAnomaly('FOCUS_LOST', 'The test window lost focus: another window or an overlay may be on top of it.');
    };
    const onBlur = () => { setTimeout(reportFocusLoss, 800); };
    window.addEventListener('blur', onBlur);
    const poll = setInterval(reportFocusLoss, 3000);

    const screenInfo = window.screen as Screen & { isExtended?: boolean };
    if (screenInfo.isExtended) {
      handleProctoringAnomaly('MULTIPLE_DISPLAYS', 'More than one screen is connected to this computer.');
    }
    return () => {
      window.removeEventListener('blur', onBlur);
      clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proctored, allCompleted]);

  const toggleFullscreen = () => {
    if (!inFullscreen()) {
      enterFullscreen();
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const fetchCandidateData = async () => {
    try {
      // The candidate's real school_id is only known once this first fetch
      // resolves — questionnaires/assessment-packs/hr-policies all reject a
      // school_id that doesn't match the authenticated candidate's own
      // school (403 "Not your school"), so those three can't fire with a
      // guessed id the way this used to hardcode the seeded demo school's
      // id for every candidate. A candidate from any other school would
      // silently get empty quiz questions, no assessment pack, and no HR
      // policy text at stage 5 — not a visible error, just a broken stage.
      const [cRes, intvRes] = await Promise.all([
        fetch(`/api/candidates/${candidateId}`),
        fetch(`/api/interviews?candidate_id=${candidateId}`)
      ]);
      const cData = await cRes.json();
      const intvData = await intvRes.json().catch(() => ({}));
      setScheduledInterviews((intvData.interviews || []).filter((i: ScheduledInterview) => i.status === 'scheduled'));

      if (cData.candidate) {
        const realSchoolId = cData.candidate.school_id;
        const [qRes, polRes, pvRes] = await Promise.all([
          fetch(`/api/questionnaires?school_id=${realSchoolId}`),
          fetch(`/api/hr-policies?school_id=${realSchoolId}`),
          fetch(`/api/policy-video?school_id=${realSchoolId}`)
        ]);
        const qData = await qRes.json();
        const polData = await polRes.json();
        const pvData = await pvRes.json().catch(() => ({}));
        if (pvRes.ok) setPolicyInfo({ video: pvData.video || null, questions: pvData.questions || [], asks: !!pvData.asks_questions });
        if (qData.questionnaires) setCustomQuestions(qData.questionnaires);
        setSchoolPolicies(polData.policies || []);
        setSchoolName(cData.schoolName || '');
        setSchoolSubjects(cData.schoolSubjects || []);
        setSubjectChoices(cData.subjectChoices || []);
        setSchoolSegments(cData.schoolSegments || []);

        setCandidate(cData.candidate);
        setStageResults(cData.stageResults || []);
        setPhotoUrl(cData.candidate.face_reference?.photo_url || '');
        setPhotoLocked(Array.isArray(cData.stageAttempts) && cData.stageAttempts.length > 0);

        // Not yet in an account and nothing started: ask for the account first. If accounts
        // are off or cannot be read, nobody is held back.
        {
          const started = (cData.stageResults?.length || 0) + (cData.stageAttempts?.length || 0);
          const acct = await readAccountState();
          const claim = acct?.enabled ? acct.claim : null;
          setAccountGate(acct && claim && needsAccount(cData.candidate, claim.linked, started) ? acct : null);
        }

        {
          const cur = salaryOf(cData.candidate, 'current');
          const exp = salaryOf(cData.candidate, 'expected');
          setNotWorking(cur.monthly === 0);
          setOldSalaryText({ current: cur.fromText, expected: exp.fromText });
        }
        setIdentityData({
          name: cData.candidate.name || '',
          dob: cData.candidate.dob || '',
          age: ageFromDob(cData.candidate.dob)?.toString() ?? '',
          phone: cData.candidate.phone || '',
          // Left blank when not already on file, not defaulted to a specific
          // plausible-looking choice (a fresher candidate silently
          // pre-marked "2 – 4 years", or "30 days" notice for someone with
          // none, changes what a school decides to offer). Each dropdown
          // below now opens on an explicit "Select…" option instead.
          qualification: cData.candidate.qualification && !QUALIFICATION_OPTIONS.includes(cData.candidate.qualification)
            ? OTHER_QUALIFICATION
            : (cData.candidate.qualification || ''),
          experience_band: cData.candidate.experience_band || '',
          prior_org: cData.candidate.prior_org || '',
          // Only a typed monthly number is put back in the box; older free text is shown beside it to retype.
          current_salary: (() => { const r = salaryOf(cData.candidate, 'current'); return r.monthly && !r.fromText ? String(r.monthly) : ''; })(),
          expected_salary: (() => { const r = salaryOf(cData.candidate, 'expected'); return r.monthly && !r.fromText ? String(r.monthly) : ''; })(),
          current_location: cData.candidate.current_location || '',
          relocation_branches: cData.candidate.relocation_branches || [],
          languages: cData.candidate.languages || [],
          notice_period: cData.candidate.notice_period || '',
          applied_segment: canonicalOption(cData.candidate.applied_segment, SEGMENT_OPTIONS),
          // "General" and "All subjects" are not subjects: the teacher chooses theirs.
          applied_subject: isUnresolvedSubject(cData.candidate.applied_subject) ? '' : canonicalOption(cData.candidate.applied_subject, SUBJECT_OPTIONS)
        });

        if (cData.candidate.resume_url) setResumePdfUrl(cData.candidate.resume_url);
        if (cData.candidate.qualification && !QUALIFICATION_OPTIONS.includes(cData.candidate.qualification)) {
          setOtherQualification(cData.candidate.qualification);
        }

        // The questions come from this candidate's own draw (see the effect that
        // calls /api/assessment-packs/ensure), never from a list shared with everyone.

        const completedKeys = (cData.stageResults || []).map((r: StageResult) => r.stage_key);
        const nextStage = SLOKA_DEFAULT_STAGES.find(s => !completedKeys.includes(s.key));
        if (nextStage) {
          setActiveStageKey(nextStage.key);
        } else if (completedKeys.length >= SLOKA_DEFAULT_STAGES.length && (cData.candidate.interview_mode ?? 'five_stage') === 'five_stage') {
          // Only the five-stage test ends on this screen. With the AI interview, the list shows what is left.
          setAllCompleted(true);
        }
        // Whatever stage they were on when they left, they come back to the list.
        setView('hub');
      } else {
        // A genuine failure to load (bad link, deleted record, backend
        // error) used to be invisible — this branch fabricated a complete
        // plausible-looking profile (a 1996 DOB, "Hyderabad", a Manneguda
        // branch assignment) and let the candidate proceed as if nothing
        // were wrong, which also meant a real bug here would never surface
        // as a bug report. Show the failure instead.
        setLoadError(cData.error || 'We could not load your application. The link may be invalid or expired — contact the school you applied to.');
      }
    } catch (err) {
      console.error('Error loading candidate profile:', err);
      setLoadError('We could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const logProctoringEvent = async (type: string, description: string, metrics?: Record<string, number>) => {
    try {
      await fetch('/api/proctoring', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate_id: candidateId,
          // A ref, because the camera's callbacks were made when an earlier stage was open.
          stage_key: stageKeyRef.current,
          event_type: type,
          details: description,
          metrics,
        })
      });
    } catch (err) {}
  };

  // A quiet note (a reading summary, a voice check) is recorded for the reviewer
  // without telling the candidate, so they cannot learn what is noticed.
  const handleProctoringAnomaly = (type: string, detail: string, extra?: { metrics?: Record<string, number>; quiet?: boolean }) => {
    if (extra?.quiet) {
      logProctoringEvent(type, detail, extra.metrics);
      return;
    }
    setProctoringWarnings(prev => prev + 1);
    setProctoringTrustScore(prev => Math.max(10, prev - 8));
    setProctoringStatus(detail);
    logProctoringEvent(type, detail);
  };

  // Exact-string subject matching ('Physics' === 'Physics') almost never
  // succeeds against DEFAULT_QUESTIONNAIRES, which only defines ONE subject
  // per grade segment (English for pre-primary, Math for primary, Science
  // for middle, Physics for secondary/senior) as a generic last-resort set —
  // it was never meant to cover every subject. The old fallback chain, on a
  // miss, grabbed the first entry anywhere matching just the stage key —
  // ignoring subject AND segment — which for most candidates meant the
  // Pre-primary/English prompt regardless of what they actually applied
  // for. Bucket/tier matching (shared with resolveSubjectPacket) and
  // honouring the explicit 'ALL' wildcard fixes the common case; when
  // nothing genuinely matches this candidate's subject, this now returns
  // undefined so callers fall through to their own subject-correct generic
  // copy instead of showing another subject's content.
  const getDynamicQuestion = (stageKey: StageKey) => {
    const candSubject = subjectBucket(candidate?.applied_subject);
    const candSegment = segmentTier(candidate?.applied_segment);
    const subjectOk = (s: string) => s.toUpperCase() === 'ALL' || subjectBucket(s) === candSubject;
    const segmentOk = (s: string) => s.toUpperCase() === 'ALL' || segmentTier(s) === candSegment;

    const custom = customQuestions.find(q => q.stage_key === stageKey && subjectOk(q.subject) && segmentOk(q.segment))
      || customQuestions.find(q => q.stage_key === stageKey && subjectOk(q.subject));
    if (custom) return custom;

    return DEFAULT_QUESTIONNAIRES.find(q => q.stage_key === stageKey && subjectOk(q.subject) && segmentOk(q.segment))
      || DEFAULT_QUESTIONNAIRES.find(q => q.stage_key === stageKey && subjectOk(q.subject));
  };

  const handleSubmitStage = async (stageKey: StageKey, customResponseText?: string) => {
    setStageError('');
    const fail = (message: string) => {
      setStageError(message);
      setSubmitting(false);
    };
    // The click that submits is the one moment the browser lets us go back
    // into fullscreen if something knocked the candidate out of it.
    if (stageKey !== 'identity_verification') enterFullscreen();

    if (stageKey === 'identity_verification') {
      if (!identityData.name.trim()) return fail('Please fill in your Full Legal Name before proceeding.');
      if (!identityData.phone.trim()) return fail('Please provide your WhatsApp / Contact Phone number.');
      const dobIssue = dobProblem(identityData.dob);
      if (dobIssue) return fail(dobIssue);
      if (isUnresolvedSubject(identityData.applied_subject)) return fail('Please choose the subject you teach.');
      if (!identityData.qualification) return fail('Please choose your highest qualification.');
      if (identityData.qualification === OTHER_QUALIFICATION && !otherQualification.trim()) {
        return fail('Please type your qualification.');
      }
      if (!identityData.experience_band) return fail('Please choose your teaching experience.');
      if (!notWorking && !identityData.current_salary) return fail('Please type your current monthly salary in rupees (numbers only, e.g. 35000), or tick "I am not working now".');
      if (!identityData.expected_salary) return fail('Please type the monthly salary you expect, in rupees (numbers only, e.g. 35000).');
      if (Number(identityData.expected_salary) < 1000 || (!notWorking && Number(identityData.current_salary) < 1000)) {
        return fail('Salaries are monthly, in rupees. Type the full monthly figure, for example 35000, not 35 or 3.5.');
      }
      if (!resumePdfUrl && !candidate?.resume_url) {
        return fail('Please upload your CV as a PDF. It must be a proper CV with your name, qualifications and experience.');
      }
      if (!photoUrl) return fail('Please take your photo before you continue. The next stages are checked against it.');
    }

    setSubmitting(true);
    try {
      let submissionData: any = {};

      if (stageKey === 'identity_verification') {
        const effectiveResume = resumePdfUrl || candidate?.resume_url || '';
        
        submissionData = {
          candidate_updates: {
            ...(() => { const { current_salary: _c, expected_salary: _e, ...rest } = identityData; void _c; void _e; return rest; })(),
            current_salary_monthly: notWorking ? 0 : Number(identityData.current_salary),
            expected_salary_monthly: Number(identityData.expected_salary),
            qualification: identityData.qualification === OTHER_QUALIFICATION ? otherQualification.trim() : identityData.qualification,
            name: identityData.name.trim(),
            phone: identityData.phone.trim(),
            resume_url: effectiveResume
          },
          written_submission: `Candidate Profile Saved & Dossier Verified. Name: ${identityData.name}, Subject: ${identityData.applied_subject}, Qualification: ${identityData.qualification}, Experience: ${identityData.experience_band}. Resume: ${effectiveResume}`
        };

        // Update local candidate state immediately
        setCandidate(prev => prev ? ({
          ...prev,
          name: identityData.name.trim(),
          phone: identityData.phone.trim(),
          applied_subject: identityData.applied_subject,
          applied_segment: identityData.applied_segment,
          qualification: identityData.qualification,
          experience_band: identityData.experience_band,
          resume_url: effectiveResume
        }) : prev);
      } else if (stageKey === 'written_theory') {
        const textToSubmit = customResponseText !== undefined ? customResponseText : writtenTheoryResponse;
        const words = countWords(textToSubmit);
        const questions = attemptContent?.mcqs;
        if (!questions) return fail('Your questions did not load. Go back to your list of stages and open this stage again.');
        const unanswered = questions.filter((q) => !mcqAnswers[q.id]);
        if (unanswered.length > 0) {
          setHighlightUnanswered(true);
          const numbers = unanswered.map((q) => questions.findIndex((m) => m.id === q.id) + 1);
          const shown = numbers.slice(0, 8).join(', ') + (numbers.length > 8 ? ` and ${numbers.length - 8} more` : '');
          return fail(`Please answer every question in Part A. Still open: ${shown}.`);
        }
        if (words < MIN_LESSON_WORDS) {
          return fail(`Part B: your lesson plan has ${words} words. Please write at least ${MIN_LESSON_WORDS} words.`);
        }
        // Only the picks go to the server. It marks them against the answer key,
        // which never reaches this page.
        const answeredAt = Object.values(mcqFirstAnswerRef.current);
        const firstAt = answeredAt.length ? Math.min(...answeredAt) : 0;
        const touch = navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        submissionData = {
          mcq_answers: mcqAnswers,
          lesson_plan: textToSubmit,
          behaviour: {
            typing: { ...typingRef.current, touch },
            mcq: { first_answer_ms: answeredAt.map((t) => t - firstAt), changes: mcqChangesRef.current },
          },
        };
      } else if (stageKey === 'micro_teaching_demo') {
        if (!microDemoVideoUrl) {
          return fail('Please complete the live teaching demo recording before submitting.');
        }
        submissionData = {
          media_url: microDemoVideoUrl,
          video_url: microDemoVideoUrl,
          written_submission: '5-minute teaching demo recorded and submitted.'
        };
      } else if (stageKey === 'situational_scenario') {
        if (!situationalVideoUrl) {
          return fail('Please complete the live classroom scenario recording before submitting.');
        }
        submissionData = {
          media_url: situationalVideoUrl,
          video_url: situationalVideoUrl,
          written_submission: situationalNotes || 'Classroom scenario video submitted.'
        };
      } else if (stageKey === 'hr_policy_briefing') {
        if (policyInfo.asks) {
          if (policyInfo.video && !policyWatched) {
            return fail('Please watch the school’s policy video to the end first.');
          }
          const left = policyInfo.questions.filter((q) => typeof policyAnswers[q.id]?.agreed !== 'boolean').length;
          if (left > 0) {
            return fail(`Please answer every policy question. ${left} still ${left === 1 ? 'needs' : 'need'} an answer.`);
          }
        }
        if (!hrNoticeConfirmed || !hrSafeguardingConfirmed) {
          return fail('Please confirm all HR policy conditions to complete the assessment.');
        }
        submissionData = {
          ...(policyInfo.asks ? { policy_answers: policyAnswers, policy_video_watched: policyWatched } : {}),
          written_submission: `HR Policy Confirmation:
- School policies accepted (${schoolPolicies.length ? schoolPolicies.map((p) => p.title).join(', ') : 'none published yet'}): ${hrNoticeConfirmed ? 'YES' : 'NO'}
- Child Safeguarding Code of Conduct Signed: ${hrSafeguardingConfirmed ? 'YES' : 'NO'}
- Additional Statement: ${hrCustomStatement || 'None'}`
        };
      }

      const res = await fetch('/api/stage-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate_id: candidateId,
          stage_key: stageKey,
          proctoring_trust_score: proctoringTrustScore,
          ...submissionData
        })
      });

      const data = await res.json();
      const returnedResult = data.stageResult || data.result;

      if (returnedResult) {
        setStageResults(prev => [...prev.filter(r => r.stage_key !== stageKey), returnedResult]);
        if (attemptInfo) { try { sessionStorage.removeItem(`edc-draft-${attemptInfo.id}`); } catch { /* ignore */ } }
        attemptIdRef.current = '';
        setAttemptInfo(null);
        setAttemptContent(null);

        const currentStageIndex = SLOKA_DEFAULT_STAGES.findIndex(s => s.key === stageKey);
        const nextStage = SLOKA_DEFAULT_STAGES[currentStageIndex + 1];
        const withInterview = (candidate?.interview_mode ?? 'five_stage') !== 'five_stage';
        if (withInterview && (candidate?.interview_mode === 'ai' || !nextStage)) {
          setHubNotice(stageKey === 'identity_verification'
            ? 'Your details are saved. Your spoken interview is next.'
            : candidate?.interview_mode === 'both' ? 'Stage 5 saved. Your spoken interview is next.' : 'Saved. Thank you.');
          setActiveStageKey(nextStage?.key ?? stageKey);
          setView('hub');
          window.scrollTo({ top: 0 });
        } else if (nextStage) {
          const number = currentStageIndex + 1;
          setHubNotice(number === 1
            ? 'Stage 1 saved. Take Stage 2 whenever you are ready.'
            : `Stage ${number} saved. ${number === 4 ? 'One short stage left.' : 'You can carry on now or come back later.'}`);
          setActiveStageKey(nextStage.key);
          setView('hub');
          window.scrollTo({ top: 0 });
        } else {
          setAllCompleted(true);
        }
      } else if (res.status === 409 && data.code === 'no_open_attempt') {
        attemptIdRef.current = '';
        setAttemptInfo(null);
        setAttemptContent(null);
        setHubNotice('That stage was closed because it was left for a while. Open it again to get a fresh set of questions.');
        setView('hub');
      } else {
        throw new Error(data.error || 'Failed to record stage result');
      }
    } catch (err: any) {
      setStageError(err.message || 'Failed to submit stage response. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Opens a timed stage: the server hands over this go's questions (the same ones if
  // the page was only refreshed, new ones if the stage was left and restarted).
  const beginStage = async (key: StageKey) => {
    setStartError('');
    setStarting(true);
    try {
      const res = await fetch('/api/stage-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage_key: key }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStartError(data.error || 'We could not open this stage. Please try again.');
        return;
      }

      setStageError('');
      setHighlightUnanswered(false);
      let restored: { mcq?: Record<string, string>; lesson?: string } = {};
      if (data.attempt.resumed) {
        try { restored = JSON.parse(sessionStorage.getItem(`edc-draft-${data.attempt.id}`) || '{}'); } catch { restored = {}; }
      } else {
        mcqFirstAnswerRef.current = {};
        mcqChangesRef.current = 0;
        typingRef.current = { chars_typed: 0, deletions: 0, pauses_over_4s: 0, active_seconds: 0, touch: false };
      }
      setMcqAnswers(restored.mcq || {});
      setWrittenTheoryResponse(restored.lesson || '');
      if (!data.attempt.resumed) {
        setMicroDemoVideoUrl('');
        setSituationalVideoUrl('');
        setSituationalNotes('');
        setHrNoticeConfirmed(false);
        setHrSafeguardingConfirmed(false);
      }

      stageKeyRef.current = key;
      attemptIdRef.current = data.attempt.id;
      // Entering fullscreen and the first camera use can each shake the browser; do not count that.
      fsGraceUntilRef.current = Date.now() + 8000;
      setAttemptInfo(data.attempt);
      setAttemptContent(data.content);
      setActiveStageKey(key);
      setView('stage');
      window.scrollTo({ top: 0 });
    } catch {
      setStartError('We could not reach the server. Check your connection and try again.');
    } finally {
      setStarting(false);
    }
  };

  const openStage = (key: StageKey) => {
    setStageError('');
    setStartError('');
    setHubNotice('');
    setActiveStageKey(key);
    stageKeyRef.current = key;
    setView(key === 'identity_verification' ? 'stage' : 'briefing');
    window.scrollTo({ top: 0 });
  };

  if (loading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-12 text-center text-slate-500 space-y-3">
        <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
        <div className="text-sm font-medium">Loading secure AI assessment environment...</div>
      </div>
    );
  }

  if (loadError || !candidate) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-12 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-rose-500" />
        <div className="text-sm font-bold text-slate-900">Couldn&apos;t load your application</div>
        <div className="text-sm text-slate-500 max-w-sm">{loadError || 'Something went wrong. Please try again.'}</div>
      </div>
    );
  }

  if (accountGate) {
    return (
      <AccountGate
        state={accountGate}
        name={candidate.name}
        email={candidate.email || ''}
        phone={candidate.phone || ''}
        schoolName={schoolName}
        onDone={() => setAccountGate(null)}
      />
    );
  }

  const currentStageConfig = SLOKA_DEFAULT_STAGES.find(s => s.key === activeStageKey);
  const mcqAnswered = attemptContent?.mcqs ? attemptContent.mcqs.filter((q) => mcqAnswers[q.id]).length : 0;
  const mcqTotal = attemptContent?.mcqs ? attemptContent.mcqs.length : 0;
  const stageErrorBox = stageError ? (
    <div id="stage-error" role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-900 font-semibold flex items-start gap-2.5">
      <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
      <span>{stageError}</span>
    </div>
  ) : null;

  return (
    <div className="no-copy min-h-screen bg-[#f8fafc] text-slate-900 pb-16">
      
      {/* Top Header Bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-8 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-600 text-white flex items-center justify-center font-black text-xl shadow-md">
              E
            </div>
            <div className="min-w-0">
              <p className="font-black text-sm text-slate-900 truncate">
                {candidate.name || identityData.name || 'Your application'}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {candidate.applied_subject || identityData.applied_subject || 'Teacher'} · {schoolName || 'Your school'}
              </p>
              {candidate.invite_code && (
                <p className="text-[11px] text-slate-500 truncate">
                  Application ID: <span className="allow-select font-mono font-bold text-slate-700">{candidate.invite_code}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {candidate.invite_code && (
              <button
                type="button"
                onClick={async () => {
                  // One link that opens the application anywhere, rather than a
                  // code the candidate has to pair with their phone or email.
                  try {
                    const res = await fetch('/api/candidates/my-link');
                    const data = await res.json();
                    if (!res.ok || !data.url) throw new Error('no link');
                    await navigator.clipboard.writeText(data.url);
                    setCodeCopied(true);
                    setTimeout(() => setCodeCopied(false), 2500);
                  } catch {
                    setStageError('Could not copy your link. Write down your application ID instead: ' + candidate.invite_code);
                  }
                }}
                title="Copies one link that opens your application on any phone or computer for 7 days. Paste it into WhatsApp (message yourself) or your notes. Do not share it."
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold hover:bg-amber-100 transition-colors cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {codeCopied ? 'Link copied' : 'Save my link'}
                {codeCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors cursor-pointer"
              title={isFullscreen ? 'Leave fullscreen' : 'Fullscreen'}
              aria-label={isFullscreen ? 'Leave fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-6">

        {/* Scheduled leadership interview, if the school has allotted one */}
        {scheduledInterviews.length > 0 && (
          <div className="space-y-3">
            {scheduledInterviews.map((intv) => (
              <div key={intv.id} className="p-4 sm:p-5 rounded-2xl bg-indigo-50 border-2 border-indigo-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-wide text-indigo-600">Your interview is scheduled</p>
                  <p className="text-sm font-black text-slate-900 mt-0.5">
                    With {intv.assigned_user_name} · {new Date(intv.scheduled_at).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">{intv.duration_minutes} minutes over video call</p>
                </div>
                <a
                  href={intv.meeting_link}
                  target="_blank"
                  rel="noreferrer"
                  className="brand-primary-btn px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 shrink-0"
                >
                  <Video className="w-4 h-4" /> Join meeting
                </a>
              </div>
            ))}
          </div>
        )}

        {(candidate.interview_mode ?? 'five_stage') !== 'ai' && <StageProgress
          activeKey={allCompleted ? '' : (STAGE_ORDER.find((k) => !stageResults.some((r) => r.stage_key === k)) ?? activeStageKey)}
          completedKeys={allCompleted ? SLOKA_DEFAULT_STAGES.map((st) => st.key) : stageResults.map((r) => r.stage_key)}
          onSelect={() => { if (!proctored) { setStageError(''); setView('hub'); } }}
        />}

        {/* STAGE 1: Full-Width Layout (No unnecessary right-side box) */}
        {allCompleted ? (
          <div className="max-w-2xl mx-auto">
            <div className="glass-card p-8 sm:p-12 rounded-3xl border border-indigo-200 text-center space-y-4 bg-white shadow-2xl">
              <div className="w-16 h-16 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto border border-indigo-200">
                <Award className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-black text-slate-900">Well done, you&apos;ve finished</h3>
              <p className="text-sm text-slate-600 max-w-md mx-auto">
                Thank you for your time. {schoolName || 'The school'} now has everything it needs to review your application.
              </p>
              <ol className="text-left text-xs space-y-2 max-w-md mx-auto pt-2">
                {[
                  ['The school reviews your answers and videos.', 'People at the school read every application. AI only helps them.'],
                  ['If you are shortlisted, you get an interview invite.', 'On WhatsApp and on this page, with the time and a meeting link.'],
                  ['Interviews happen in up to three short rounds.', 'Subject lead, then principal, then management.'],
                ].map(([title, detail], i) => (
                  <li key={title} className="flex gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-100">
                    <span className="w-6 h-6 shrink-0 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center text-[11px]">{i + 1}</span>
                    <span><strong className="block text-slate-900">{title}</strong><span className="text-slate-500">{detail}</span></span>
                  </li>
                ))}
              </ol>
              {(candidate.ai_interview?.status === 'invited' || candidate.ai_interview?.status === 'in_progress') && (
                <div className="p-5 rounded-3xl bg-indigo-600 text-white text-left space-y-2">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-200">The school has invited you</p>
                  <p className="text-lg font-black">Your spoken AI interview</p>
                  <p className="text-sm text-indigo-100">About 18 minutes, by voice, from this device. You need a quiet room and a microphone.</p>
                  <Link href={`/interview/${candidate.id}`} className="inline-block px-5 py-3 rounded-2xl bg-white text-indigo-700 text-sm font-black">Start the interview</Link>
                </div>
              )}
              <CandidateScores candidateId={candidate.id} />
              {candidate.invite_code && <ApplicationIdCard code={candidate.invite_code} />}
              <AccountInvite />
              <div className="pt-2">
                <Link
                  href="/jobs"
                  className="brand-primary-btn px-6 py-2.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 shadow-xl"
                >
                  <span>Back to teaching jobs</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          </div>
        ) : view === 'hub' ? (
          <>
            {(candidate.interview_mode ?? 'five_stage') === 'five_stage' && (candidate.ai_interview?.status === 'invited' || candidate.ai_interview?.status === 'in_progress') && (
              <div className="max-w-3xl mx-auto mb-5 p-5 rounded-3xl bg-indigo-600 text-white flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-200">The school has invited you</p>
                  <p className="text-lg font-black">Your spoken AI interview</p>
                  <p className="text-sm text-indigo-100">About 18 minutes, by voice, from this device. You need a quiet room and a microphone.</p>
                </div>
                <Link href={`/interview/${candidate.id}`} className="px-5 py-3 rounded-2xl bg-white text-indigo-700 text-sm font-black">Start the interview</Link>
              </div>
            )}
            {/* Sent a link before their subject was known, and already past stage 1: they choose it here. */}
            {isUnresolvedSubject(candidate.applied_subject) && stageResults.some((r) => r.stage_key === 'identity_verification') && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                <p className="text-sm font-bold text-amber-950">Which subject do you teach?</p>
                <p className="text-xs text-amber-900/80">Your test is set for your subject, so choose it before you start.</p>
                <div className="flex flex-wrap gap-2">
                  <select value={laterSubject} onChange={(e) => setLaterSubject(e.target.value)} className="p-2.5 rounded-xl border border-amber-200 bg-white text-sm font-semibold">
                    <option value="">Choose your subject…</option>
                    {subjectChoices.map((c) => <option key={c.subject} value={c.subject}>{c.subject}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!laterSubject}
                    onClick={async () => {
                      const res = await fetch('/api/candidates/my-subject', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: laterSubject, segment: candidate.applied_segment }) });
                      const d = await res.json().catch(() => ({}));
                      if (!res.ok) { setLaterSubjectError(d.error || 'Could not save your subject.'); return; }
                      setLaterSubjectError('');
                      setCandidate((prev) => (prev ? { ...prev, applied_subject: d.subject, applied_segment: d.segment } : prev));
                    }}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:opacity-50"
                  >
                    Save my subject
                  </button>
                </div>
                {laterSubjectError && <p role="alert" className="text-xs font-semibold text-rose-700">{laterSubjectError}</p>}
              </div>
            )}
            <StageHub
              doneKeys={stageResults.map((r) => r.stage_key)}
              candidateName={candidate.name || identityData.name}
              candidateId={candidate.id}
              mode={candidate.interview_mode ?? 'five_stage'}
              interviewDone={candidate.ai_interview?.status === 'completed'}
              schoolName={schoolName}
              applicationId={candidate.invite_code}
              testReady={packReady}
              notice={hubNotice || undefined}
              onStart={(key) => openStage(key as StageKey)}
              onPractice={() => { setHubNotice(''); setView('practice'); window.scrollTo({ top: 0 }); }}
            />
            {/* Only on the list of stages and the finished screen, never during a stage. */}
            <AccountInvite className="max-w-3xl mx-auto" />
          </>
        ) : view === 'practice' ? (
          <PracticeTest onBack={() => { setView('hub'); window.scrollTo({ top: 0 }); }} />
        ) : view === 'briefing' ? (
          <StageBriefing
            key={activeStageKey}
            stageKey={activeStageKey}
            number={currentStageConfig?.order ?? 2}
            applicationId={candidate.invite_code}
            faceReference={candidate.face_reference}
            // The school policy step uses no subject test, so it never waits for one.
            testReady={packReady || activeStageKey === 'hr_policy_briefing'}
            testWait={packState === 'missing' ? 'Your school is confirming your test. Please check back soon.' : packState === 'needs_subject' ? 'Choose your subject in stage 1 first.' : undefined}
            starting={starting}
            startError={startError}
            onStart={() => beginStage(activeStageKey)}
            onBack={() => { setStartError(''); setView('hub'); window.scrollTo({ top: 0 }); }}
          />
        ) : activeStageKey === 'identity_verification' ? (
          <div className="max-w-4xl mx-auto space-y-6">
            
            <button type="button" onClick={() => { setStageError(''); setView('hub'); }} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer">
              <ArrowRight className="w-3.5 h-3.5 rotate-180" /> Back to my stages
            </button>

            <StageIntro stageKey="identity_verification" number={1} />

            {typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && (
              <div role="note" className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-950">
                <strong className="block">You are on a phone.</strong>
                Stages 2 to 5 work best on a laptop or desktop with a camera. Some checks, like fullscreen, are not available on phones. If you can, open your link on a computer before you continue.
              </div>
            )}

            {/* Stage 1 Form Card */}
            <div className="glass-card p-6 sm:p-8 rounded-3xl border border-slate-200 bg-white space-y-6 shadow-xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Full name <span className="text-indigo-600">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="As on your certificates"
                    value={identityData.name}
                    onChange={e => setIdentityData({...identityData, name: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none placeholder-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Date of birth <span className="text-indigo-600">*</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={identityData.dob}
                      max={new Date().toISOString().slice(0, 10)}
                      onChange={e => handleDobChange(e.target.value)}
                      className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                    <div
                      aria-live="polite"
                      className="shrink-0 min-w-24 px-3 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-900 flex flex-col items-center justify-center leading-tight"
                    >
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">Age</span>
                      <span className="text-base font-black">{ageYears !== null ? `${ageYears} yrs` : '—'}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    WhatsApp number <span className="text-indigo-600">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    placeholder="+91 98765 00000"
                    value={identityData.phone}
                    onChange={e => setIdentityData({...identityData, phone: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none placeholder-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Highest qualification <span className="text-indigo-600">*</span>
                  </label>
                  <select
                    required
                    value={identityData.qualification}
                    onChange={e => setIdentityData({...identityData, qualification: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="" disabled>Select your qualification…</option>
                    {QUALIFICATION_GROUPS.map((g) => (
                      <optgroup key={g.label} label={g.label}>
                        {g.options.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </optgroup>
                    ))}
                    <option value={OTHER_QUALIFICATION}>Other degree or qualification (type below)</option>
                  </select>
                  {identityData.qualification === OTHER_QUALIFICATION && (
                    <input
                      type="text"
                      placeholder="Type your qualification (e.g. B.Tech Computer Science with B.Ed)"
                      value={otherQualification}
                      onChange={e => setOtherQualification(e.target.value)}
                      className="mt-2 w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none placeholder-slate-400"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Teaching experience <span className="text-indigo-600">*</span>
                  </label>
                  <select
                    required
                    value={identityData.experience_band}
                    onChange={e => setIdentityData({...identityData, experience_band: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="" disabled>Select your experience…</option>
                    {experienceChoices(identityData.experience_band).map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">Last school or organisation <span className="text-slate-400 font-normal">(optional)</span></label>
                  <input
                    type="text"
                    placeholder="Write Fresher if this is your first job"
                    value={identityData.prior_org}
                    onChange={e => setIdentityData({...identityData, prior_org: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none placeholder-slate-400"
                  />
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Salary: current and expected <span className="text-indigo-600">*</span>
                  </label>
                  <p className="text-xs text-slate-500 mb-2">Monthly, in rupees, numbers only (e.g. 35000). Not yearly, not in lakhs.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <SalaryInput
                        label="Current monthly salary"
                        value={notWorking ? '' : identityData.current_salary}
                        disabled={notWorking}
                        onChange={(v) => setIdentityData({ ...identityData, current_salary: v })}
                        hint={oldSalaryText.current ? `You wrote “${oldSalaryText.current}” before. Type the monthly figure.` : undefined}
                      />
                      <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                        <input type="checkbox" checked={notWorking} onChange={(e) => setNotWorking(e.target.checked)} className="accent-indigo-600" />
                        I am not working now
                      </label>
                    </div>
                    <SalaryInput
                      label="Expected monthly salary"
                      value={identityData.expected_salary}
                      onChange={(v) => setIdentityData({ ...identityData, expected_salary: v })}
                      hint={oldSalaryText.expected ? `You wrote “${oldSalaryText.expected}” before. Type the monthly figure.` : undefined}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Notice Period <span className="text-indigo-600">*</span>
                  </label>
                  <select
                    required
                    value={identityData.notice_period}
                    onChange={e => setIdentityData({...identityData, notice_period: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="" disabled>Select notice period…</option>
                    <option value="Immediate">Immediate</option>
                    <option value="7 days">7 days</option>
                    <option value="15 days">15 days</option>
                    <option value="30 days (1 month)">30 days (1 month)</option>
                    <option value="60 days (2 months)">60 days (2 months)</option>
                  </select>
                </div>

                {/* Applied through a vacancy: the vacancy already decided the subject and grades, so they are shown, not asked again. */}
                {candidate?.job_id ? (
                  <div className="sm:col-span-2 rounded-2xl bg-indigo-50 border border-indigo-100 px-4 py-3 text-indigo-950">
                    <span className="block text-xs font-bold uppercase tracking-wide text-indigo-700">You are applying for</span>
                    <strong className="block text-sm">{identityData.applied_subject}{identityData.applied_segment ? ` · ${identityData.applied_segment}` : ''}</strong>
                    <span className="block text-xs text-indigo-900/70">Set by the vacancy you applied to.</span>
                  </div>
                ) : (
                <>
                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">
                    Subject you are applying for <span className="text-indigo-600">*</span>
                  </label>
                  <select
                    value={identityData.applied_subject}
                    onChange={e => setIdentityData({...identityData, applied_subject: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 font-bold focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="" disabled>Choose the subject you teach…</option>
                    {(() => {
                      // Only subjects the school has a test for: whatever is chosen here gets the right test.
                      const own = schoolSubjects.filter((s) => !isUnresolvedSubject(s));
                      const base = subjectChoices.length ? subjectChoices.map((c) => c.subject) : own.length ? own : SUBJECT_OPTIONS;
                      const list = identityData.applied_subject && !isUnresolvedSubject(identityData.applied_subject) && !base.some((s) => sameSubject(s, identityData.applied_subject))
                        ? [identityData.applied_subject, ...base]
                        : base;
                      return list.map((s) => <option key={s} value={s}>{s}</option>);
                    })()}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">Your test is set for this subject, so choose the one you teach.</p>
                </div>

                <div>
                  <label className="block text-slate-600 font-bold mb-1.5">Grades you are applying for</label>
                  <select
                    value={identityData.applied_segment}
                    onChange={e => setIdentityData({...identityData, applied_segment: e.target.value})}
                    className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 focus:border-indigo-500 focus:outline-none"
                  >
                    {(() => {
                      // The grade levels the school has a test for in the chosen subject, when it has any.
                      const forSubject = subjectChoices.find((c) => sameSubject(c.subject, identityData.applied_subject))?.segments ?? [];
                      const base = forSubject.length ? forSubject : schoolSegments.length ? schoolSegments : SEGMENT_OPTIONS;
                      const list = identityData.applied_segment && !base.includes(identityData.applied_segment)
                        ? [identityData.applied_segment, ...base]
                        : base;
                      return list.map((s) => <option key={s} value={s}>{s}</option>);
                    })()}
                  </select>
                </div>
                </>
                )}
              </div>

              {/* PDF Resume Uploader */}
              <div className="pt-2 border-t border-slate-200">
                <PDFResumeUploader
                  schoolId={candidate.school_id}
                  candidateId={candidate.id}
                  defaultResumeUrl={resumePdfUrl || candidate.resume_url}
                  claimedName={identityData.name}
                  claimedQualification={identityData.qualification}
                  claimedExperience={identityData.experience_band}
                  claimedSubject={identityData.applied_subject || candidate.applied_subject}
                  claimedPriorOrg={identityData.prior_org}
                  onUploadComplete={(url: string) => setResumePdfUrl(url)}
                />
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-3">
                <div>
                  <h3 className="text-sm font-black text-slate-900">Your photo <span className="text-indigo-600">*</span></h3>
                  <p className="text-xs text-slate-500 mt-0.5">We take one photo now and check it is you in the next stages. Allow the camera and microphone when your browser asks.</p>
                </div>
                <IdentityPhoto
                  existingUrl={photoUrl || undefined}
                  locked={photoLocked}
                  onSaved={(url, measured) => {
                    setPhotoUrl(url);
                    setCandidate((prev) => prev ? ({ ...prev, face_reference: { photo_url: url, descriptors: [], captured_at: new Date().toISOString(), measured } }) : prev);
                  }}
                />
              </div>

              {stageErrorBox}
                  <div className="pt-4 flex sm:justify-end">
                <button
                  type="button"
                  onClick={() => handleSubmitStage('identity_verification')}
                  disabled={submitting}
                  className="brand-primary-btn w-full sm:w-auto justify-center px-8 py-3.5 rounded-2xl font-bold text-sm shadow-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving…</span>
                    </>
                  ) : (
                    <>
                      <span>Save and continue</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>

          </div>
        ) : (
          /* STAGES 2 to 5: Responsive Split Layout with AI Proctoring Vision HUD */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            
            {/* Left Column: Stage Tasks */}
            <div className="lg:col-span-8 space-y-6">
              
              <StageIntro stageKey={activeStageKey} number={currentStageConfig?.order ?? 2} />

              {/* STAGE 2: Written / Theory */}
              {activeStageKey === 'written_theory' && (
                <div className="space-y-6">
                  {!attemptContent?.mcqs ? (
                    <div className="glass-card p-6 rounded-3xl border border-slate-200 bg-white text-center space-y-3">
                      <AlertTriangle className="w-7 h-7 text-amber-600 mx-auto" />
                      <h3 className="text-sm font-black text-slate-900">Your questions did not load</h3>
                      <p className="text-xs text-slate-600">
                        {packError || 'Go back to your list of stages and open this stage again.'}
                      </p>
                    </div>
                  ) : (
                    <div className="glass-card p-5 rounded-3xl border border-slate-200 bg-white space-y-4">
                      <div className="sticky top-0 z-30 -mx-5 -mt-5 px-5 pt-4 pb-3 bg-white/95 backdrop-blur rounded-t-3xl border-b border-slate-100 space-y-2">
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <p className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-700">Part A</p>
                            <h3 className="text-base font-black text-slate-900">Subject questions</h3>
                          </div>
                          <span className={`shrink-0 whitespace-nowrap text-sm font-black ${mcqAnswered === mcqTotal ? 'text-emerald-700' : 'text-slate-700'}`}>
                            {mcqAnswered} of {mcqTotal} done
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden" aria-hidden="true">
                          <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${mcqTotal ? (mcqAnswered / mcqTotal) * 100 : 0}%` }} />
                        </div>
                      </div>
                      {attemptContent.mcqs.map((q, idx) => (
                        <fieldset key={q.id} className={`space-y-2.5 pt-4 ${idx > 0 ? 'border-t border-slate-100' : ''} ${highlightUnanswered && !mcqAnswers[q.id] ? 'rounded-2xl ring-2 ring-rose-300 bg-rose-50/50 px-3 pb-3' : ''}`}>
                          <legend className="text-sm font-bold text-slate-900 leading-snug">
                            {idx + 1}. {q.question_text}
                          </legend>
                          <div className="space-y-1.5">
                            {q.options.map((opt) => (
                              <label
                                key={opt}
                                className={`flex items-start gap-3 p-3.5 rounded-xl border text-sm cursor-pointer transition-colors ${
                                  mcqAnswers[q.id] === opt
                                    ? 'border-indigo-500 bg-indigo-50 text-indigo-900 font-semibold'
                                    : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={q.id}
                                  value={opt}
                                  checked={mcqAnswers[q.id] === opt}
                                  onChange={() => { recordMcqAnswer(q.id); setMcqAnswers((prev) => ({ ...prev, [q.id]: opt })); }}
                                  className="mt-1 w-4 h-4 accent-indigo-600"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ))}
                    </div>
                  )}

                  <StructuredLessonPlanEditor
                    subject={candidate.applied_subject || identityData.applied_subject || 'Physics'}
                    segment={candidate.applied_segment || identityData.applied_segment || 'Secondary (Grades 9-10)'}
                    questionPrompt={attemptContent?.prompt || getDynamicQuestion('written_theory')?.question_text}
                    rubricHint={getDynamicQuestion('written_theory')?.rubric_hint}
                    initialValue={writtenTheoryResponse}
                    onChange={(compiled) => setWrittenTheoryResponse(compiled)}
                    typingRef={typingRef}
                  />

                  {stageErrorBox}
                  <div className="pt-4 flex sm:justify-end">
                    <button
                      type="button"
                      onClick={() => handleSubmitStage('written_theory', writtenTheoryResponse)}
                      disabled={submitting || !attemptContent?.mcqs}
                      className="brand-primary-btn w-full sm:w-auto justify-center px-8 py-3.5 rounded-2xl font-bold text-sm shadow-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Saving your answers…</span>
                        </>
                      ) : (
                        <>
                          <span>Submit and go to Stage 3</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* STAGE 3: Micro-Teaching 5-Min Video Demo */}
              {activeStageKey === 'micro_teaching_demo' && (
                <div className="space-y-6">
                  <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs space-y-2">
                    <span className="text-indigo-600 font-bold uppercase text-[10px] tracking-wider block">
                      Your topic · {candidate.applied_subject || 'Subject'}
                    </span>
                    <p className="text-slate-900 font-semibold text-[15px] leading-relaxed">
                      {attemptContent?.prompt || getDynamicQuestion('micro_teaching_demo')?.question_text || `Deliver a 5-minute micro-teaching demo introducing a core concept in ${candidate.applied_subject}.`}
                    </p>
                  </div>

                  <VideoRecorderUpload
                    label="Live teaching demo"
                    defaultVideoUrl={microDemoVideoUrl}
                    prepSeconds={60}
                    maxRecordSeconds={300}
                    onVideoSubmit={(url: string) => setMicroDemoVideoUrl(url)}
                  />

                  {stageErrorBox}
                  <div className="pt-4 flex sm:justify-end">
                    <button
                      type="button"
                      onClick={() => handleSubmitStage('micro_teaching_demo')}
                      disabled={submitting}
                      className="brand-primary-btn w-full sm:w-auto justify-center px-8 py-3.5 rounded-2xl font-bold text-sm shadow-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Saving your video…</span>
                        </>
                      ) : (
                        <>
                          <span>Submit and go to Stage 4</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* STAGE 4: Situational Scenario */}
              {activeStageKey === 'situational_scenario' && (
                <div className="space-y-6">
                  {/* The situation is shown inside the recorder and hidden while the candidate
                      answers, with a short think time, so there is no time to look an answer
                      up on a phone and read it out. */}
                  <VideoRecorderUpload
                    label="Classroom scenario (live)"
                    defaultVideoUrl={situationalVideoUrl}
                    prepSeconds={20}
                    maxRecordSeconds={120}
                    question={attemptContent?.prompt || getDynamicQuestion('situational_scenario')?.question_text || 'Explain your 3-step de-escalation protocol when a student repeatedly disrupts class and refuses to engage.'}
                    questionTitle="The situation"
                    hideQuestionWhileRecording
                    onQuestionReviewed={() => handleProctoringAnomaly('QUESTION_REVIEWED', 'Showed the hidden question again while answering.', { quiet: true })}
                    onVideoSubmit={(url: string) => setSituationalVideoUrl(url)}
                  />

                  <div className="space-y-2">
                    <label className="block text-slate-600 font-bold text-xs">
                      Written notes <span className="text-slate-400 font-normal">(optional)</span>
                    </label>
                    <textarea
                      rows={4}
                      placeholder="Anything you want to add, for example how you would speak to the parents."
                      value={situationalNotes}
                      onChange={e => setSituationalNotes(e.target.value)}
                      className="w-full p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:border-indigo-500 focus:outline-none placeholder-slate-400"
                    />
                  </div>

                  {stageErrorBox}
                  <div className="pt-4 flex sm:justify-end">
                    <button
                      type="button"
                      onClick={() => handleSubmitStage('situational_scenario')}
                      disabled={submitting}
                      className="brand-primary-btn w-full sm:w-auto justify-center px-8 py-3.5 rounded-2xl font-bold text-sm shadow-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Saving your video…</span>
                        </>
                      ) : (
                        <>
                          <span>Submit and go to the last stage</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* STAGE 5: HR Policies & Safeguarding */}
              {activeStageKey === 'hr_policy_briefing' && (
                <div className="glass-card p-6 sm:p-8 rounded-3xl border border-slate-200 bg-white space-y-5 shadow-xl">
                  {policyInfo.asks && candidate && (
                    <PolicyVideoStep
                      schoolId={candidate.school_id}
                      video={policyInfo.video}
                      onVideoChange={(video) => setPolicyInfo((prev) => ({ ...prev, video }))}
                      questions={policyInfo.questions}
                      watched={policyWatched}
                      onWatched={() => setPolicyWatched(true)}
                      answers={policyAnswers}
                      onAnswer={(id, a) => setPolicyAnswers((prev) => ({ ...prev, [id]: a }))}
                    />
                  )}
                  {schoolPolicies.length > 0 && (
                    <div className="space-y-3">
                      {schoolPolicies.map((p) => (
                        <article key={p.id} className="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-100 text-sm">
                          <h4 className="font-black text-slate-900 mb-1">{p.title}</h4>
                          <pre className="whitespace-pre-wrap font-sans text-slate-700 leading-relaxed max-h-72 overflow-y-auto pr-1">{p.content}</pre>
                        </article>
                      ))}
                    </div>
                  )}

                  <div className="space-y-3 text-xs">
                    <label className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3 cursor-pointer hover:border-indigo-300 transition-colors">
                      <input
                        type="checkbox"
                        checked={hrNoticeConfirmed}
                        onChange={e => setHrNoticeConfirmed(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <strong className="text-slate-900 block">
                          {schoolPolicies.length > 0 ? "I accept this school's policies shown above" : "I agree to follow the school's HR policies"}
                        </strong>
                        <span className="text-slate-500 text-[11px]">
                          {schoolPolicies.length > 0
                            ? 'Including its notice period, working hours, and the other terms in each policy.'
                            : 'This school has not published its policies here yet. They will be shared with you before any offer.'}
                        </span>
                      </div>
                    </label>

                    <label className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3 cursor-pointer hover:border-indigo-300 transition-colors">
                      <input
                        type="checkbox"
                        checked={hrSafeguardingConfirmed}
                        onChange={e => setHrSafeguardingConfirmed(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <div>
                        <strong className="text-slate-900 block">Child safety promise</strong>
                        <span className="text-slate-500 text-[11px]">
                          I will follow the school’s child protection rules and agree to a background check.
                        </span>
                      </div>
                    </label>
                  </div>

                  {stageErrorBox}
                  <div className="pt-4 flex sm:justify-end">
                    <button
                      type="button"
                      onClick={() => handleSubmitStage('hr_policy_briefing')}
                      disabled={submitting}
                      className="brand-primary-btn w-full sm:w-auto justify-center px-8 py-3.5 rounded-2xl font-bold text-sm shadow-xl flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Finishing…</span>
                        </>
                      ) : (
                        <>
                          <span>Submit and finish</span>
                          <CheckCircle2 className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

            </div>

            {/* Right Column: AI Proctoring Webcam HUD & Stage Scores */}
            <div className="lg:col-span-4 space-y-6">
              
              <div className="lg:sticky lg:top-4 space-y-3">
                <LiveProctoringWebcam
                  key={attemptInfo?.id || activeStageKey}
                  stageKey={activeStageKey}
                  schoolId={candidate.school_id}
                  candidateId={candidate.id}
                  onViolation={(type, details, extra) => handleProctoringAnomaly(type, details, extra)}
                />
                <p className="text-xs text-slate-500 leading-relaxed px-1">
                  Your camera is checked while you take this test. The school sees short notes, such as leaving the page, next to your answers. A person reviews them.
                  {proctoringWarnings > 0 ? ` Notes so far: ${proctoringWarnings}.` : ''}
                </p>
              </div>
            </div>

          </div>
        )}

      </div>

      {/* Active Tab Violation & Fullscreen Exit Alert Modal */}
      {showTabViolationModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="max-w-md w-full bg-white p-8 rounded-3xl border border-amber-200 shadow-2xl space-y-5 text-center">
            <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
              <AlertTriangle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-black text-slate-900">You left the test window</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {proctoringWarnings <= 1
                  ? "That's okay if it was an accident, like a notification. Please stay on this page until you submit this stage."
                  : `This has happened ${proctoringWarnings} times. Each time is noted for the school, so please stay on this page until you submit.`}
              </p>
              <p className="text-[11px] text-slate-500">
                The school sees these notes alongside your answers. A person reviews them, so one slip will not cost you the job.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowTabViolationModal(false);
                enterFullscreen();
              }}
              className="w-full py-3.5 rounded-2xl font-bold text-xs brand-primary-btn shadow-xl flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>Back to my test</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* The help bot is only here between stages; it is never on screen during a stage, and the server refuses it then too. */}
      {view === 'hub' && !proctored && <HelpAssistant audience="candidate" />}
    </div>
  );
}
