import axios from 'axios';
import crypto from 'node:crypto';
import { GENUKA_PAY } from '../config/env.js';

/** Paiement tel que renvoyé par Genuka Pay (https://pay.genuka.com/fr/docs/api-reference/payments). */
export type GenukaPayment = {
  track_id: string;
  status: string;
  amount: number | string;
  currency: string;
  idempotency_key?: string | null;
  payment_token?: string | null;
  redirect_url?: string | null;
  failure?: { code?: string; message?: string } | null;
};

export const genukaPayEnabled = () => Boolean(GENUKA_PAY.publicKey && GENUKA_PAY.secretKey);

/** HMAC-SHA256 de timestamp + méthode + chemin (avec sa recherche ?…, telle qu'envoyée) + corps brut. */
export const signRequest = (secret: string, timestamp: string, method: string, path: string, body = '') =>
  crypto.createHmac('sha256', secret).update(`${timestamp}${method}${path}${body}`).digest('hex');

/** Signature d'un webhook : HMAC-SHA256 du corps brut avec le secret du webhook. */
export const validWebhookSignature = (secret: string, body: Buffer | undefined, signature: unknown) => {
  if (!secret || !body || typeof signature !== 'string') return false;
  const expected = Buffer.from(crypto.createHmac('sha256', secret).update(body).digest('hex'));
  const received = Buffer.from(signature.trim());
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
};

const call = async (method: 'GET' | 'POST', path: string, payload?: object) => {
  const body = payload ? JSON.stringify(payload) : '';
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const { data } = await axios.request({
    method,
    url: GENUKA_PAY.url + path,
    // Le corps envoyé est exactement celui qui est signé
    data: body || undefined,
    transformRequest: [(d) => d],
    timeout: 20_000,
    headers: {
      Accept: 'application/json',
      ...(body && { 'Content-Type': 'application/json' }),
      'X-Public-Key': GENUKA_PAY.publicKey,
      'X-Timestamp': timestamp,
      'X-Signature': signRequest(GENUKA_PAY.secretKey, timestamp, method, path, body),
    },
  });
  return data.data;
};

export const startCollect = (payload: {
  amount: number; currency: 'XAF'; payer_phone: string; external_id: string; return_url: string; metadata: object;
}): Promise<GenukaPayment> => call('POST', '/api/v1/payments', payload);

export const getCollect = (trackId: string): Promise<GenukaPayment> =>
  call('GET', `/api/v1/payments/status/${encodeURIComponent(trackId)}`);

/** Retrouve un paiement par notre référence, quand la réponse à sa création s'est perdue. */
export const findCollect = async (externalId: string): Promise<GenukaPayment | undefined> => {
  const list: GenukaPayment[] = await call('GET', `/api/v1/payments?filter%5Bsearch%5D=${encodeURIComponent(externalId)}`);
  return list.find((p) => p.idempotency_key === externalId);
};

/** Page de paiement hébergée par Genuka Pay (https://pay.genuka.com/en/docs/api-reference/checkout). */
export type Checkout = {
  token: string;
  status: string; // CREATED, INITIATED, PROCESSING, SUCCESS, FAILED, EXPIRED, CANCELLED
  amount: number | string;
  currency: string;
  expires_at: string;
  urls: { checkout: string };
  payins?: { status: string; net_amount?: number | string | null }[];
};

export const createCheckout = (payload: {
  amount: number; currency: 'XAF'; description: string; return_url: string; cancel_url: string; expires_at: string; metadata: object;
}): Promise<Checkout> => call('POST', '/api/v1/checkout', payload);

export const getCheckout = (token: string): Promise<Checkout> => call('GET', `/api/v1/checkout/${encodeURIComponent(token)}`);

/** Retrait (https://pay.genuka.com/en/docs/api-reference/payouts) : validé à la main par Genuka Pay, sans webhook. */
export type GenukaPayout = {
  id: string;
  status: string;
  failure?: { message?: string } | null;
  rejection_reason?: string | null;
};

export const createPayout = (payload: {
  amount: number; currency: 'XAF'; country: 'CM'; recipient_phone: string; operator_code: string;
  recipient_first_name: string; recipient_last_name: string; external_id: string; description: string; metadata: object;
}): Promise<GenukaPayout> => call('POST', '/api/v1/payouts', payload);

export const getPayout = (id: string): Promise<GenukaPayout> => call('GET', `/api/v1/payouts/${encodeURIComponent(id)}`);
