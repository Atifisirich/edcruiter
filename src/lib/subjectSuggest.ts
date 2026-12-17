/**
 * Suggests a subject for teachers who have none ("General", "Not stated", blank).
 * Looks at the vacancy they applied to, their qualification and past school, their
 * CV text and what they said on the screening call. Pure, so it is tested without
 * a server. A suggestion is only ever shown to HR; nothing is saved from here.
 */

import { isUnresolvedSubject, matchSubject, suggestSubject } from './subjectCatalog';

export type SuggestionSource = 'vacancy' | 'qualification' | 'cv' | 'screening_call';
export type Confidence = 'high' | 'medium' | 'low';

export interface SuggestInput {
  id: string;
  name: string;
  applied_subject?: string;
  /** The subject of the vacancy they applied to. */
  vacancy_subject?: string;
  qualification?: string;
  prior_org?: string;
  resume_text?: string;
  /** What they said on a screening call: answers and the summary. */
  call_texts?: string[];
  /** Answers from the lead form they came in on. */
  lead_texts?: string[];
}

export interface SubjectSuggestion {
  candidate_id: string;
  name: string;
  current: string;
  subject: string;
  confidence: Confidence;
  source: SuggestionSource;
  reason: string;
  /** Other subjects the other sources pointed to. When any, the confidence is lowered. */
  other: string[];
}

export const SOURCE_LABEL: Record<SuggestionSource, string> = {
  vacancy: 'The vacancy they applied to',
  qualification: 'Qualification',
  cv: 'CV',
  screening_call: 'Screening call',
};

/** The part of a CV that says who the person is: its top, where "M.Sc Physics, Physics teacher" usually sits. */
const CV_TOP = 600;

/** One suggestion for this person, or null when no source names a single subject. */
export function suggestFor(input: SuggestInput, list: readonly string[]): SubjectSuggestion | null {
  const found: { source: SuggestionSource; subject: string; confidence: Confidence; reason: string }[] = [];

  const fromVacancy = matchSubject(input.vacancy_subject, list);
  if (fromVacancy) found.push({ source: 'vacancy', subject: fromVacancy, confidence: 'high', reason: `They applied to a ${fromVacancy} vacancy.` });

  const fromQualification = suggestSubject([input.qualification ?? '', input.prior_org ?? ''], list);
  if (fromQualification) found.push({ source: 'qualification', subject: fromQualification, confidence: 'medium', reason: `Their qualification or past role names ${fromQualification}.` });

  const cv = input.resume_text ?? '';
  const cvTop = suggestSubject([cv.slice(0, CV_TOP)], list);
  const cvAll = cvTop ?? suggestSubject([cv], list);
  if (cvAll) found.push({ source: 'cv', subject: cvAll, confidence: cvTop ? 'medium' : 'low', reason: `Their CV ${cvTop ? 'starts with' : 'only mentions'} ${cvAll}.` });

  const fromCall = suggestSubject([...(input.call_texts ?? []), ...(input.lead_texts ?? [])], list);
  if (fromCall) found.push({ source: 'screening_call', subject: fromCall, confidence: 'low', reason: `On the call or lead form they spoke about ${fromCall}.` });

  if (!found.length) return null;
  const best = found[0];
  const agreeing = found.filter((f) => f.subject === best.subject);
  const other = [...new Set(found.filter((f) => f.subject !== best.subject).map((f) => f.subject))];
  let confidence: Confidence = best.confidence;
  // Two independent sources saying the same thing is stronger; sources that disagree are weaker.
  if (agreeing.length > 1 && confidence !== 'high') confidence = 'high';
  if (other.length && confidence === 'high' && best.source !== 'vacancy') confidence = 'medium';
  if (other.length && best.source !== 'vacancy') confidence = confidence === 'high' ? 'medium' : 'low';
  return {
    candidate_id: input.id,
    name: input.name,
    current: input.applied_subject ?? '',
    subject: best.subject,
    confidence,
    source: best.source,
    reason: agreeing.length > 1 ? `${agreeing.map((a) => SOURCE_LABEL[a.source].toLowerCase()).join(' and ')} agree.` : best.reason,
    other,
  };
}

/** Suggestions for everyone who still has no real subject; people who already have one are left out. */
export function suggestAll(inputs: readonly SuggestInput[], list: readonly string[]): { suggestions: SubjectSuggestion[]; without: number; total: number } {
  const open = inputs.filter((i) => isUnresolvedSubject(i.applied_subject));
  const suggestions = open.map((i) => suggestFor(i, list)).filter((s): s is SubjectSuggestion => !!s);
  return { suggestions, without: open.length - suggestions.length, total: open.length };
}

/** How many suggestions come from each source, for the report. */
export function countBySource(suggestions: readonly SubjectSuggestion[]): Record<SuggestionSource, number> {
  const out: Record<SuggestionSource, number> = { vacancy: 0, qualification: 0, cv: 0, screening_call: 0 };
  for (const s of suggestions) out[s.source] += 1;
  return out;
}
