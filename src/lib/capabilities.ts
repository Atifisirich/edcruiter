/**
 * What school management cannot do until the school admin allows it.
 *
 * Management sees everything and can add and edit, but a few things are the
 * school admin's: changing school settings, the team and roles, billing and
 * payments, connections such as WhatsApp, and deleting. A route that guards one
 * of these names it (`capability` in auth.ts). When management is refused, they
 * can ask the admin for it; once the admin approves, that one thing opens up for
 * management in that school, and the admin can take it back any time.
 */

export interface Capability {
  id: string;
  label: string;
  /** What it lets management do, in plain words. */
  allows: string;
}

export const CAPABILITIES: Capability[] = [
  { id: 'settings', label: 'School settings', allows: 'Change school settings, such as the hourly cost used to work out what Edcruiter saves, branches and hiring stages.' },
  { id: 'team', label: 'Team and roles', allows: 'Add, change or remove team members, and change role names.' },
  { id: 'billing', label: 'Billing and payments', allows: 'Choose how calls are paid for, top up minutes, pay bills and change call settings.' },
  { id: 'integrations', label: 'WhatsApp and calendar connections', allows: 'Connect, verify or test the school\'s WhatsApp number and Google Calendar.' },
  { id: 'delete', label: 'Deleting', allows: 'Delete candidates, vacancies, tests, policies and other records.' },
];

export function capabilityOf(id: string | undefined | null): Capability | undefined {
  return CAPABILITIES.find((c) => c.id === id);
}

export function isCapabilityId(id: unknown): id is string {
  return typeof id === 'string' && CAPABILITIES.some((c) => c.id === id);
}

/** Whether management in this school has been given the capability. */
export function managementHas(school: { management_grants?: string[] } | null | undefined, id: string): boolean {
  return !!school?.management_grants?.includes(id);
}
