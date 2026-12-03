import { describe, expect, it } from 'vitest';
import {
  OFFER_DECLINE_REASONS,
  acceptOffer,
  cannotAnswer,
  checkDeclineReason,
  declineOffer,
  describeDecline,
  looksLikeOfferToken,
  makeOfferToken,
  offerAnswer,
  offerWhatsAppLink,
  waNumber,
} from './offerResponse';

const NOW = '2026-12-01T10:00:00.000Z';
const sent = { offer_letter_sent_at: '2026-11-30T10:00:00.000Z' };

describe('the offer link token', () => {
  it('is long, url-safe and different each time', () => {
    const a = makeOfferToken();
    const b = makeOfferToken();
    expect(a.length).toBeGreaterThanOrEqual(24);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    expect(looksLikeOfferToken(a)).toBe(true);
    expect(looksLikeOfferToken('short')).toBe(false);
    expect(looksLikeOfferToken('../../etc/passwd-aaaaaaaaaaaaaaaaaaaa')).toBe(false);
  });
});

describe('answering the offer', () => {
  it('accepts, and says how', () => {
    const r = acceptOffer(sent, 'link', NOW);
    expect(r).toEqual({ ok: true, updates: { offer_accepted_at: NOW, offer_accepted_via: 'link' } });
    expect(offerAnswer({ ...sent, offer_accepted_at: NOW })).toBe('accepted');
    expect(offerAnswer(sent)).toBe('pending');
  });

  it('refuses when no offer was sent, the school turned them down, or it was already answered', () => {
    expect(acceptOffer({}, 'link', NOW).ok).toBe(false);
    expect(cannotAnswer({ ...sent, rejected_by_school_at: NOW })).toMatch(/no longer open/);
    expect(acceptOffer({ ...sent, offer_accepted_at: NOW }, 'link', NOW).ok).toBe(false);
    expect(declineOffer({ ...sent, rejected_by_candidate_at: NOW }, { reason_key: 'salary' }, 'link', NOW).ok).toBe(false);
    expect(declineOffer({ ...sent, offer_accepted_at: NOW }, { reason_key: 'salary' }, 'link', NOW).ok).toBe(false);
  });

  it('declines with a reason from the list, words optional', () => {
    const r = declineOffer(sent, { reason_key: 'salary', reason: ' Too low for my experience ' }, 'link', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.updates).toMatchObject({
      status: 'rejected',
      rejected_by_candidate_at: NOW,
      rejected_by_candidate_reason: 'Too low for my experience',
      rejected_by_candidate_reason_key: 'salary',
      rejected_by_candidate_via: 'link',
    });
    const done = { ...sent, ...r.updates };
    expect(offerAnswer(done)).toBe('declined');
    expect(describeDecline(done)).toBe('Declined by candidate — Salary: Too low for my experience');

    const bare = declineOffer(sent, { reason_key: 'location' }, 'link', NOW);
    expect(bare.ok && describeDecline({ ...sent, ...bare.updates })).toBe('Declined by candidate — Location or travel');
  });

  it('needs a reason, and words when the reason is "other", under 500 characters', () => {
    expect(declineOffer(sent, {}, 'link', NOW).ok).toBe(false);
    expect(declineOffer(sent, { reason_key: 'bogus' }, 'link', NOW).ok).toBe(false);
    expect(declineOffer(sent, { reason_key: 'other' }, 'link', NOW).ok).toBe(false);
    expect(declineOffer(sent, { reason_key: 'other', reason: 'x'.repeat(501) }, 'link', NOW).ok).toBe(false);
    const r = declineOffer(sent, { reason_key: 'other', reason: 'Moving abroad' }, 'link', NOW);
    expect(r.ok && describeDecline({ ...sent, ...r.updates })).toBe('Declined by candidate — Moving abroad');
  });

  it('lets staff record words alone, the older way', () => {
    expect(checkDeclineReason(undefined, 'Found a job nearer home', { allowWordsOnly: true })).toEqual({ ok: true, text: 'Found a job nearer home' });
    expect(checkDeclineReason(undefined, 'Found a job nearer home').ok).toBe(false);
  });

  it('has every reason the school asked for', () => {
    expect(OFFER_DECLINE_REASONS.map((r) => r.key)).toEqual(['salary', 'location', 'other_offer', 'timing', 'personal', 'role_fit', 'other']);
  });
});

describe('sending the link on WhatsApp', () => {
  it('cleans the phone number and writes the message', () => {
    expect(waNumber('+91 98765-43210')).toBe('919876543210');
    expect(waNumber('09876543210')).toBe('919876543210');
    expect(waNumber('9876543210')).toBe('919876543210');
    expect(waNumber('123')).toBeNull();
    const url = offerWhatsAppLink('9876543210', 'Meena', 'Sunrise School', 'https://x.test/offer/abc');
    expect(url.startsWith('https://wa.me/919876543210?text=')).toBe(true);
    expect(decodeURIComponent(url.split('text=')[1])).toContain('https://x.test/offer/abc');
    expect(offerWhatsAppLink('', 'Meena', '', 'L').startsWith('https://wa.me/?text=')).toBe(true);
  });
});
