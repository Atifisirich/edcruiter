/**
 * The message templates Meta has on file for a school's WhatsApp number, read
 * straight from Meta so the list is always what can actually be sent. A
 * template's fixed words were approved by Meta word for word and cannot be
 * changed at send time: only its blanks ({{1}}, {{2}}, …) are filled in. New
 * wording is a new template, sent to Meta for approval from here.
 */

import type { School } from './types';
import { graphGet, graphPost, resolveCredentials, wabaIdFor } from './whatsappClient';

export interface TemplateButton {
  type: string;
  text: string;
  url?: string;
  /** True when the URL ends in {{1}}: the sender supplies that last part. */
  urlHasVar?: boolean;
}

export interface WaTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  /** Text header, or the kind of media header (IMAGE, DOCUMENT, VIDEO), if any. */
  header?: { format: string; text?: string };
  body: string;
  footer?: string;
  buttons: TemplateButton[];
  /** How many blanks the body has ({{1}} … {{n}}). */
  bodyVars: number;
  headerVars: number;
  /** Meta's sample values, shown as hints in the blanks. */
  examples: string[];
  /** Whether the inbox can send it. Media headers need a file, which the inbox does not attach yet. */
  sendable: boolean;
}

interface GraphComponent {
  type: string;
  format?: string;
  text?: string;
  example?: { body_text?: string[][]; header_text?: string[] };
  buttons?: { type: string; text: string; url?: string }[];
}
interface GraphTemplate { id: string; name: string; language: string; status: string; category: string; components?: GraphComponent[] }

/** The highest {{n}} in a piece of text. */
export function countVars(text: string | undefined): number {
  let max = 0;
  for (const m of (text || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** Puts values into a template's blanks. A blank with no value stays visible as [1], [2], … so nothing is sent half-filled unnoticed. */
export function fillTemplate(text: string, values: string[]): string {
  return (text || '').replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => {
    const v = values[Number(n) - 1];
    return v && v.trim() ? v : `[${n}]`;
  });
}

export function normalizeTemplate(t: GraphTemplate): WaTemplate {
  const comps = t.components ?? [];
  const header = comps.find((c) => c.type === 'HEADER');
  const body = comps.find((c) => c.type === 'BODY');
  const footer = comps.find((c) => c.type === 'FOOTER');
  const buttons = (comps.find((c) => c.type === 'BUTTONS')?.buttons ?? []).map((b) => ({
    type: b.type,
    text: b.text,
    url: b.url,
    urlHasVar: b.type === 'URL' && /\{\{\s*1\s*\}\}/.test(b.url || ''),
  }));
  const headerFormat = header?.format || (header ? 'TEXT' : undefined);
  return {
    id: t.id,
    name: t.name,
    language: t.language,
    status: t.status,
    category: t.category,
    header: header ? { format: headerFormat!, text: header.text } : undefined,
    body: body?.text || '',
    footer: footer?.text,
    buttons,
    bodyVars: countVars(body?.text),
    headerVars: headerFormat === 'TEXT' ? countVars(header?.text) : 0,
    examples: body?.example?.body_text?.[0] ?? [],
    sendable: t.status === 'APPROVED' && (!headerFormat || headerFormat === 'TEXT'),
  };
}

const cache = new Map<string, { at: number; list: WaTemplate[] }>();
const CACHE_MS = 5 * 60_000;

/** Every template on the school's WhatsApp account, approved ones first. */
export async function listTemplates(school: School, opts?: { fresh?: boolean }): Promise<{ ok: true; templates: WaTemplate[] } | { ok: false; error: string }> {
  const waba = wabaIdFor(school);
  if (!waba) return { ok: false, error: 'This school has not connected a WhatsApp number yet.' };
  const hit = cache.get(waba);
  if (hit && !opts?.fresh && Date.now() - hit.at < CACHE_MS) return { ok: true, templates: hit.list };
  let creds;
  try {
    creds = resolveCredentials(school);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'WhatsApp is not set up.' };
  }
  const res = await graphGet<{ data: GraphTemplate[] }>(creds, `${waba}/message_templates?fields=id,name,language,status,category,components&limit=200`);
  if (!res.ok) return { ok: false, error: `Meta did not return the templates: ${res.title}` };
  const order = (s: string) => (s === 'APPROVED' ? 0 : s === 'PENDING' ? 1 : 2);
  const list = res.data.data.map(normalizeTemplate).sort((a, b) => order(a.status) - order(b.status) || a.name.localeCompare(b.name));
  cache.set(waba, { at: Date.now(), list });
  return { ok: true, templates: list };
}

export async function findTemplate(school: School, name: string, language: string): Promise<WaTemplate | undefined> {
  const res = await listTemplates(school);
  return res.ok ? res.templates.find((t) => t.name === name && t.language === language) : undefined;
}

/** Meta's rules for a template name: lower case letters, digits and underscores. */
export function templateNameFrom(label: string): string {
  return label.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 512);
}

/**
 * Checks new wording before it goes to Meta, with the rules Meta refuses most
 * often, so the recruiter hears about it here and not a day later.
 */
export function checkNewTemplate(input: { name: string; body: string; examples: string[]; footer?: string }): string | null {
  if (!input.name) return 'Give the template a name.';
  const body = input.body.trim();
  if (!body) return 'Write the message.';
  if (body.length > 1024) return 'The message can be at most 1,024 characters.';
  if (input.footer && input.footer.length > 60) return 'The footer can be at most 60 characters.';
  const n = countVars(body);
  for (let i = 1; i <= n; i++) {
    if (!new RegExp(`\\{\\{\\s*${i}\\s*\\}\\}`).test(body)) return `The blanks must be numbered in order: {{${i}}} is missing.`;
  }
  if (/^\s*\{\{/.test(body) || /\}\}\s*[.!?]?\s*$/.test(body)) return 'Meta does not accept a message that starts or ends with a blank. Add words before the first blank and after the last one.';
  if (/\}\}\s*\{\{/.test(body)) return 'Two blanks cannot sit next to each other. Put words between them.';
  for (let i = 0; i < n; i++) if (!input.examples[i]?.trim()) return `Give a sample value for {{${i + 1}}}. Meta needs one for every blank.`;
  return null;
}

/** Sends new wording to Meta for approval. It appears in the list as Pending until Meta decides. */
export async function createTemplate(school: School, input: {
  name: string;
  category: 'UTILITY' | 'MARKETING';
  language: string;
  body: string;
  footer?: string;
  examples: string[];
}): Promise<{ ok: true; id: string; status: string } | { ok: false; error: string }> {
  const waba = wabaIdFor(school);
  if (!waba) return { ok: false, error: 'This school has not connected a WhatsApp number yet.' };
  const problem = checkNewTemplate(input);
  if (problem) return { ok: false, error: problem };
  let creds;
  try {
    creds = resolveCredentials(school);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'WhatsApp is not set up.' };
  }
  const n = countVars(input.body);
  const components: Record<string, unknown>[] = [
    { type: 'BODY', text: input.body.trim(), ...(n ? { example: { body_text: [input.examples.slice(0, n).map((e) => e.trim())] } } : {}) },
  ];
  if (input.footer?.trim()) components.push({ type: 'FOOTER', text: input.footer.trim() });
  const res = await graphPost<{ id: string; status: string }>(creds, `${waba}/message_templates`, {
    name: input.name,
    category: input.category,
    language: input.language || 'en',
    components,
  });
  if (!res.ok) return { ok: false, error: `Meta refused the template: ${res.title}` };
  cache.delete(waba);
  return { ok: true, id: res.data.id, status: res.data.status };
}
