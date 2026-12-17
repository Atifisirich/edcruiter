/** How complete a school page is, and what to add next. */
export interface CompletenessInput { tagline: string; about: string; website: string; why_join: string[]; photos: string[]; salary_note: string }

const CHECKS: { key: string; label: string; weight: number; done: (f: CompletenessInput) => boolean }[] = [
  { key: 'tagline', label: 'Add a one-line description', weight: 15, done: (f) => f.tagline.trim().length >= 10 },
  { key: 'about', label: 'Write about the school (60+ characters)', weight: 25, done: (f) => f.about.trim().length >= 60 },
  { key: 'why', label: 'Add 3 or more reasons to teach here', weight: 25, done: (f) => f.why_join.filter((w) => w.trim()).length >= 3 },
  { key: 'photos', label: 'Add 2 or more photos', weight: 20, done: (f) => f.photos.length >= 2 },
  { key: 'website', label: 'Add your website', weight: 10, done: (f) => f.website.trim().length > 3 },
  { key: 'pay', label: 'Say something about pay and benefits', weight: 5, done: (f) => f.salary_note.trim().length > 5 },
];

export function completeness(f: CompletenessInput) {
  const todo = CHECKS.filter((c) => !c.done(f));
  const percent = CHECKS.reduce((n, c) => n + (c.done(f) ? c.weight : 0), 0);
  return { percent, todo: todo.map((c) => ({ key: c.key, label: c.label })) };
}
