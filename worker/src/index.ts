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

    if (request.method === 'GET' && (path === '/' || path === '/vapid')) return json({ ok: true, publicKey: await hub.publicKey() });
    if (request.method !== 'POST') return json({ error: 'not found' }, 404);
    if (!allowed.includes(origin)) return json({ error: 'origin not allowed' }, 403);
    if (Number(request.headers.get('Content-Length') || 0) > 200_000) return json({ error: 'too large' }, 413);
    const body = (await request.json().catch(() => null)) as { subscription?: unknown; items?: Item[] } | null;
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
