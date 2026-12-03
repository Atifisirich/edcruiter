import { GoogleGenAI } from '@google/genai';
import { logAiUsage } from './aiUsage';
import { DEFAULT_STEPS, MAX_STEPS, MIN_AI_STEPS, OWNERS, cleanSteps } from './onboarding';
import type { OnboardingStep } from './types';

/** Server only: turns a school's own words about onboarding into a checklist. */

const MODEL = 'gemini-flash-lite-latest';

export type ChecklistDraft = { steps: OnboardingStep[]; source: 'ai' | 'default'; note?: string };

function prompt(description: string, schoolName: string): string {
  return `You help ${schoolName || 'a school'} in India set up onboarding for teachers who have just joined.
The school described its onboarding process in its own words:
"""
${description}
"""
Turn it into a checklist of ${MIN_AI_STEPS} to ${MAX_STEPS} steps, in the order they happen. Only include what the school described, plus obvious parts of the same steps. Short, plain titles (at most 80 characters), like "Give a school email ID".
Reply with JSON only, in this shape:
{"steps": [{"title": "...", "description": "...", "owner": ${OWNERS.map((o) => `"${o}"`).join(' | ')}, "due_days": 0, "capture": "none" | "text" | "file", "capture_label": "..."}]}
- owner: who usually does it. TEACHER when the new teacher must do it themselves.
- due_days: whole days after the joining day it should be done by (0 = on the joining day), at most 90.
- capture: "text" when something short should be written down (the email ID given, the mentor's name), "file" when a document or photo should be kept (signed policy, ID card), else "none". capture_label says what to record, in a few words. Empty when capture is "none".
- description: one short sentence, or empty.`;
}

const starter = (note: string): ChecklistDraft => ({ steps: DEFAULT_STEPS.map((s) => ({ ...s })), source: 'default', note });

export async function generateChecklist(input: { description: string; schoolName: string }): Promise<ChecklistDraft> {
  const description = input.description.replace(/\s+/g, ' ').trim().slice(0, 3000);
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) return starter('AI is not set up, so this is a starter checklist. Change it to match your school.');
  try {
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
      model: MODEL,
      contents: prompt(description, input.schoolName),
      config: { responseMimeType: 'application/json', temperature: 0.3 },
    });
    logAiUsage('onboarding-checklist', res, MODEL);
    const parsed = JSON.parse((res.text || '').replace(/^```(?:json)?\s*|\s*```$/g, ''));
    const steps = cleanSteps(parsed);
    if (steps.length < MIN_AI_STEPS) return starter('The AI could not make a checklist from that, so this is a starter checklist. Change it, or write a little more and try again.');
    return { steps, source: 'ai' };
  } catch (e) {
    console.warn('Onboarding checklist failed:', e instanceof Error ? e.message : e);
    return starter('The AI could not be reached just now, so this is a starter checklist. Change it, or try again in a moment.');
  }
}
