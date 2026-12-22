/**
 * Serveur de notifications de DayBoost.
 *
 * L'app (qui n'a pas de serveur) envoie ici, pour chaque appareil abonné, la liste de ses prochains rappels :
 * une tâche à son heure, le résumé du matin, un rendez-vous 30 minutes avant… Un « Durable Object » garde ces rappels
 * et se réveille tout seul à l'heure du prochain (alarme), puis envoie la notification push au téléphone.
 *
 * Les clés VAPID (qui signent les notifications) sont créées au premier appel et gardées ici : rien à configurer.
 */
import { DurableObject } from 'cloudflare:workers';
import { buildPushHTTPRequest } from '@pushforge/builder';

interface Env {
  HUB: DurableObjectNamespace<Hub>;
  ALLOWED_ORIGINS: string;
  /** Identifiant client OAuth (le même que dans public/config.js) */
  GOOGLE_CLIENT_ID?: string;
  /** Secret du client OAuth (secret Cloudflare, jamais dans le code) : sans lui, pas de reconnexion invisible. */
  GOOGLE_CLIENT_SECRET?: string;
}

interface Item {
  id: string;
  at: number; // ms UTC
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface Sub {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  items: Item[];
  sent: string[];
  updatedAt: number;
}

const MAX_ITEMS = 300;
const LATE_LIMIT = 6 * 3600_000; // un rappel manqué de plus de 6 h n'est plus envoyé

export class Hub extends DurableObject<Env> {
  private async keys(): Promise<{ publicKey: string; privateJWK: JsonWebKey }> {
    const saved = await this.ctx.storage.get<{ publicKey: string; privateJWK: JsonWebKey }>('vapid');
    if (saved) return saved;
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const privateJWK = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
    const raw = new Uint8Array((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer);
    const publicKey = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const keys = { publicKey, privateJWK };
    await this.ctx.storage.put('vapid', keys);
    return keys;
  }

  async publicKey(): Promise<string> {
    return (await this.keys()).publicKey;
  }

  async save(subscription: Sub['subscription'], items: Item[]): Promise<number> {
    const key = 'sub:' + (await hash(subscription.endpoint));
    const prev = await this.ctx.storage.get<Sub>(key);
    const now = Date.now();
    const clean = items
      .filter((i) => i && typeof i.id === 'string' && Number.isFinite(i.at) && i.at > now - LATE_LIMIT && i.at < now + 40 * 86400_000)
      .slice(0, MAX_ITEMS)
      .map((i) => ({ id: i.id.slice(0, 200), at: i.at, title: String(i.title).slice(0, 120), body: String(i.body || '').slice(0, 400), url: i.url?.slice(0, 500), tag: i.tag?.slice(0, 100) }));
    const ids = new Set(clean.map((i) => i.id));
    await this.ctx.storage.put<Sub>(key, { subscription, items: clean, sent: (prev?.sent || []).filter((id) => ids.has(id)), updatedAt: now });
    await this.plan();
    return clean.length;
  }

  // ---------- Accès Google permanent ----------
  // Google ne donne un accès de plus d'une heure qu'à un serveur (« refresh token »). Il est gardé ici, rangé sous
  // l'empreinte d'une clé aléatoire que seul l'appareil connaît : sans cette clé, impossible de s'en servir.

  async getRefresh(key: string): Promise<string | undefined> {
    return this.ctx.storage.get<string>('g:' + (await hash(key)));
  }

  async setRefresh(key: string, refresh: string) {
    await this.ctx.storage.put('g:' + (await hash(key)), refresh);
  }

  async forgetRefresh(key: string) {
    await this.ctx.storage.delete('g:' + (await hash(key)));
  }

  async remove(endpoint: string) {
    await this.ctx.storage.delete('sub:' + (await hash(endpoint)));
  }

  async test(subscription: Sub['subscription']) {
    return this.send(subscription, { id: 'test', at: Date.now(), title: 'DayBoost', body: 'Les notifications fonctionnent sur cet appareil.' });
  }

  /** Programme l'alarme sur le prochain rappel à envoyer. */
  private async plan() {
    const subs = await this.ctx.storage.list<Sub>({ prefix: 'sub:' });
    let next = Infinity;
    for (const s of subs.values()) for (const i of s.items) if (!s.sent.includes(i.id)) next = Math.min(next, i.at);
    if (next === Infinity) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(next, Date.now() + 1000));
  }

  async alarm() {
    const now = Date.now();
    const subs = await this.ctx.storage.list<Sub>({ prefix: 'sub:' });
    for (const [key, s] of subs) {
      const due = s.items.filter((i) => i.at <= now + 30_000 && !s.sent.includes(i.id));
      if (!due.length) continue;
      let gone = false;
      for (const i of due) {
        if (i.at < now - LATE_LIMIT) continue;
        const status = await this.send(s.subscription, i).catch((e) => (console.log('envoi impossible', String(e)), 0));
        console.log('rappel', i.id, 'statut', status);
        // 404/410 : l'appareil s'est désabonné, on l'oublie.
        if (status === 404 || status === 410) gone = true;
      }
      if (gone) await this.ctx.storage.delete(key);
      else await this.ctx.storage.put<Sub>(key, { ...s, items: s.items.filter((i) => i.at > now - 86400_000), sent: [...s.sent, ...due.map((i) => i.id)].slice(-1000) });
    }
    await this.plan();
  }

  private async send(subscription: Sub['subscription'], item: Item): Promise<number> {
    const { privateJWK } = await this.keys();
    const req = await buildPushHTTPRequest({
      privateJWK: privateJWK as never,
      subscription,
      message: {
        payload: { title: item.title, body: item.body, url: item.url || './', tag: item.tag || item.id },
        adminContact: 'https://github.com/eliastamellin-ui/dayboost',
        options: { ttl: 6 * 3600, urgency: 'high' },
      },
    });
    const res = await fetch(req.endpoint, { method: 'POST', headers: req.headers, body: req.body });
    return res.status;
  }
}

async function hash(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

interface GoogleToken {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function googleToken(params: Record<string, string>): Promise<GoogleToken> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  return (await res.json().catch(() => ({ error: 'bad_response' }))) as GoogleToken;
}

const randomKey = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Routes /google/… : échange du code de la fenêtre Google, puis nouveaux jetons sans fenêtre. */
async function google(path: string, body: { code?: string; key?: string; revoke?: boolean }, env: Env, hub: DurableObjectStub<Hub>, json: (d: unknown, s?: number) => Response) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: 'not configured' }, 501);
  const creds = { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET };
  const key = typeof body.key === 'string' && /^[0-9a-f]{64}$/.test(body.key) ? body.key : '';
  const out = (t: GoogleToken, k: string, offline: boolean) => json({ ok: true, access_token: t.access_token, expires_in: t.expires_in, scope: t.scope, key: k, offline });

  if (path === '/google/code') {
    if (typeof body.code !== 'string' || !body.code) return json({ error: 'missing code' }, 400);
    // « postmessage » : le code vient de la fenêtre Google ouverte par l'app (Google Identity Services).
    const t = await googleToken({ ...creds, code: body.code, grant_type: 'authorization_code', redirect_uri: 'postmessage' });
    if (!t.access_token) return json({ error: t.error_description || t.error || 'échange refusé' }, 400);
    const k = key || randomKey();
    if (t.refresh_token) await hub.setRefresh(k, t.refresh_token);
    return out(t, k, !!t.refresh_token || !!(key && (await hub.getRefresh(key))));
  }
  if (!key) return json({ error: 'missing key' }, 400);
  if (path === '/google/token') {
    const refresh = await hub.getRefresh(key);
    if (!refresh) return json({ error: 'unknown key' }, 401);
    const t = await googleToken({ ...creds, refresh_token: refresh, grant_type: 'refresh_token' });
    if (t.error === 'invalid_grant') {
      // Accès retiré par toi, ou expiré : l'app rouvrira la fenêtre Google.
      await hub.forgetRefresh(key);
      return json({ error: 'expired' }, 401);
    }
    if (!t.access_token) return json({ error: t.error_description || t.error || 'refus' }, 502);
    return out(t, key, true);
  }
  if (path === '/google/forget') {
    const refresh = await hub.getRefresh(key);
    await hub.forgetRefresh(key);
    // Déconnexion d'un seul appareil (revoke: false) : Google garde l'accord, sinon tous les autres seraient déconnectés.
    if (refresh && body.revoke !== false) await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(refresh), { method: 'POST' }).catch(() => {});
    return json({ ok: true });
  }
  return json({ error: 'not found' }, 404);
}

const validSub = (s: unknown): s is Sub['subscription'] => {
  const x = s as Sub['subscription'];
  return !!x && typeof x.endpoint === 'string' && /^https:\/\//.test(x.endpoint) && !!x.keys?.p256dh && !!x.keys?.auth;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin') || '';
    const allowed = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
    const cors: Record<string, string> = allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
      : {};
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...cors } });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const hub = env.HUB.get(env.HUB.idFromName('main'));
    const path = new URL(request.url).pathname;

    if (request.method === 'GET' && (path === '/' || path === '/vapid'))
      return json({ ok: true, publicKey: await hub.publicKey(), google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    if (!allowed.includes(origin)) return json({ error: 'origin not allowed' }, 403);
    if (Number(request.headers.get('Content-Length') || 0) > 200_000) return json({ error: 'too large' }, 413);
    const body = (await request.json().catch(() => null)) as { subscription?: unknown; items?: Item[]; code?: string; key?: string; revoke?: boolean } | null;
    if (body && path.startsWith('/google/')) return google(path, body, env, hub, json);
    if (!body || !validSub(body.subscription)) return json({ error: 'bad subscription' }, 400);

    if (path === '/sync') return json({ ok: true, count: await hub.save(body.subscription, Array.isArray(body.items) ? body.items : []) });
    if (path === '/test') return json({ ok: true, status: await hub.test(body.subscription) });
    if (path === '/unsubscribe') {
      await hub.remove(body.subscription.endpoint);
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  },
};
