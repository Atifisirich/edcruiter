/**
 * "Fill in my page from my CV": reads the CV and suggests work history,
 * education, certificates, skills and a headline. Nothing is saved here: the
 * teacher checks the suggestions in the editor and saves them. Server only.
 */
import { GoogleGenAI } from '@google/genai';
import { logAiUsage } from '../aiUsage';
import { MIN_CV_CHARS, readCvText } from '../cvText';
import { ApiError } from '../teacherAccounts/service';
import { cleanCertificates, cleanJobs, cleanSkills, cleanStudies, LIMITS, PageInputError, type TeacherPage } from './page';

const MODELS = ['gemini-3.5-flash', 'gemini-flash-lite-latest'];
export const MAX_CV_BYTES = 5 * 1024 * 1024;

export type CvSuggestion = Pick<TeacherPage, 'headline' | 'experience' | 'education' | 'certificates' | 'skills'>;

const PROMPT = `You read a teacher's CV and fill in their profile. Use only what the CV says; never invent anything.
Return JSON with exactly these keys:
{
  "headline": "one line, at most 100 characters, e.g. 'Maths teacher, CBSE, grades 6-10, 8 years'",
  "experience": [{"school": "", "role": "", "city": "", "start": "YYYY-MM or ''", "end": "YYYY-MM or ''", "current": false, "about": "at most 2 short sentences"}],
  "education": [{"degree": "e.g. B.Ed", "institution": "", "year": "YYYY or ''", "score": "e.g. 72% or ''"}],
  "certificates": [{"name": "e.g. CTET Paper II", "issuer": "", "year": "YYYY or ''", "score": ""}],
  "skills": ["at most 12 short teaching skills"]
}
Experience newest first; only teaching or school jobs and other jobs listed in the CV. When only a year is known, use January (YYYY-01).
Use '' for anything the CV does not say.

CV:
`;

/** Each part checked like the editor checks it; a part the AI got wrong is dropped, not the whole answer. */
function tidy(raw: Record<string, unknown>): CvSuggestion {
  const safe = <T,>(fn: () => T, fallback: T): T => {
    try { return fn(); } catch (e) { if (e instanceof PageInputError) return fallback; throw e; }
  };
  const jobs = Array.isArray(raw.experience) ? raw.experience : [];
  return {
    headline: typeof raw.headline === 'string' ? raw.headline.trim().slice(0, LIMITS.headline) : '',
    // A job with a bad date keeps the job and loses the date.
    experience: safe(() => cleanJobs(jobs), safe(() => cleanJobs(jobs.map((j) => ({ ...(j as object), start: '', end: '' }))), [])),
    education: safe(() => cleanStudies(raw.education), []),
    certificates: safe(() => cleanCertificates(raw.certificates), []),
    skills: cleanSkills(raw.skills),
  };
}

export async function suggestFromCv(bytes: Uint8Array): Promise<CvSuggestion> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ApiError(503, 'Reading CVs is not switched on yet. Please fill in your page by hand.');
  if (bytes.length === 0 || bytes.length > MAX_CV_BYTES) throw new ApiError(400, 'Choose a PDF of your CV under 5 MB.');
  if (Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') throw new ApiError(400, 'Your CV must be a PDF file.');
  const cv = await readCvText(bytes);
  if (cv.length < MIN_CV_CHARS) throw new ApiError(400, 'We could not read enough text in this CV. Try another PDF, or fill in your page by hand.');

  const ai = new GoogleGenAI({ apiKey: key });
  for (const model of MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: PROMPT + cv.slice(0, 20_000),
        config: { responseMimeType: 'application/json' },
      });
      logAiUsage('teacher-page-cv', response, model);
      const parsed: unknown = JSON.parse((response.text || '').replace(/```json|```/g, '').trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return tidy(parsed as Record<string, unknown>);
    } catch (e) {
      console.warn(`[network] cv import with ${model} failed:`, e instanceof Error ? e.message : e);
    }
  }
  throw new ApiError(503, 'We could not read your CV just now. Please try again in a minute.');
}
