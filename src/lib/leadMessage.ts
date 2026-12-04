/**
 * One WhatsApp template sent to many people on a lead list at once. HR fills
 * the blanks with words and with {tags} such as {first_name}; each person gets
 * the message with the tags filled from their own record. Pure.
 */

export const LEAD_MESSAGE_TAGS = ['name', 'first_name', 'school', 'subject', 'application_id', 'test_link', 'link_code'] as const;
export type LeadMessageTag = (typeof LEAD_MESSAGE_TAGS)[number];
export type LeadMessageValues = Record<LeadMessageTag, string>;

/** Puts one person's values into blanks that may hold {tags}. An unknown tag is left as typed. */
export function personalise(blanks: string[], values: LeadMessageValues): string[] {
  return blanks.map((b) => b.replace(/\{([a-z_]+)\}/g, (whole, tag: string) => ((LEAD_MESSAGE_TAGS as readonly string[]).includes(tag) ? values[tag as LeadMessageTag] : whole)));
}

/** The tags as they are typed into the blanks, for the composer's chips. */
export const TAG_PLACEHOLDERS: LeadMessageValues = {
  name: '{name}', first_name: '{first_name}', school: '{school}', subject: '{subject}',
  application_id: '{application_id}', test_link: '{test_link}', link_code: '{link_code}',
};
