/**
 * The calls to Razorpay's API and the two signature checks. Server only.
 * Keys come from the environment; without them online payment is off.
 */

import crypto from 'crypto';

const API = 'https://api.razorpay.com/v1';

export function razorpayEnv() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) return null;
  const test = keyId.startsWith('rzp_test_');
  // A test key on the live site would hand out real minutes for pretend money.
  if (test && process.env.NODE_ENV === 'production' && process.env.RAZORPAY_ALLOW_TEST !== '1') return null;
  return { keyId, keySecret, test, webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null };
}

export interface RazorpayPayment {
  id: string;
  order_id: string | null;
  amount: number;
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const env = razorpayEnv();
  if (!env) throw new Error('Razorpay is not set up.');
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.keyId}:${env.keySecret}`).toString('base64')}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(`Razorpay ${res.status}: ${data?.error?.description ?? 'no reply'}`);
  return data as T;
}

export const createRazorpayOrder = (amountPaise: number, receipt: string, notes: Record<string, string>) =>
  call<{ id: string }>('/orders', { amount: amountPaise, currency: 'INR', receipt, notes });

export const fetchRazorpayPayment = (paymentId: string) => call<RazorpayPayment>(`/payments/${encodeURIComponent(paymentId)}`);

/** For a payment Razorpay is still holding because the account does not capture automatically. */
export const captureRazorpayPayment = (paymentId: string, amountPaise: number) =>
  call<RazorpayPayment>(`/payments/${encodeURIComponent(paymentId)}/capture`, { amount: amountPaise, currency: 'INR' });

function matches(secret: string, message: string, signature: string): boolean {
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(message).digest('hex'));
  const given = Buffer.from(signature);
  return given.length === expected.length && crypto.timingSafeEqual(expected, given);
}

/** The signature Checkout hands the browser. orderId must be the one this server stored. */
export function checkoutSignatureValid(orderId: string, paymentId: string, signature: string): boolean {
  const env = razorpayEnv();
  return !!env && matches(env.keySecret, `${orderId}|${paymentId}`, signature);
}

/** rawBody must be exactly what arrived, before any parsing. */
export function webhookSignatureValid(rawBody: string, signature: string): boolean {
  const secret = razorpayEnv()?.webhookSecret;
  return !!secret && matches(secret, rawBody, signature);
}
