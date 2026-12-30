import { readFileSync } from 'fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { db, deleted, onDelete, resetDb, tokens } from './helpers/fake-supabase';
import { DELETE as deleteRoute, PATCH as patchMe } from '@/app/api/auth/me/route';
import { GET as exportRoute } from '@/app/api/auth/export/route';
import { POST as forgotRoute } from '@/app/api/auth/password/route';
import { POST as linkRoute } from '@/app/api/care-relationships/link/route';
import { GET as homeRoute } from '@/app/api/home/route';
import { POST as syncRoute } from '@/app/api/sync/route';
import { CONSENT_VERSION, consentText } from '@/lib/consent';

vi.mock('@/lib/supabase', () => import('./helpers/fake-supabase'));
const emails = vi.hoisted(() => ({ sent: [] as any[], error: null as any }));
vi.mock('@/lib/auth-server', () => ({
  visitorAuth: () => ({
    resetPasswordForEmail: async (email: string, o: any) => (emails.sent.push({ email, ...o }), { error: emails.error }),
    signInWithPassword: async ({ email, password }: any) => {
      const user = db.users.find((u) => u.email === email);
      return password === 'right' && user ? { data: { user }, error: null } : { data: { user: null }, error: { status: 400 } };
    },
  }),
}));

/** Consent, export, deletion and password reset. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [RECEIVER, ANITA, VIKRAM, NEW, CIRCLE, PILL] = [1, 2, 3, 4, 10, 20].map(id);
const person = (uid: string, name: string, role: string, more = {}) => ({ id: uid, email: `${name}@x.com`, name, nickname: null, role, care_code: null, language: 'en', consent_version: 1, ...more });
const call = (route: any, as: string, body?: unknown, method = 'POST') =>
  route(new NextRequest('http://localhost/api/x', { method, headers: { Authorization: `Bearer ${as}` }, body: body ? JSON.stringify(body) : undefined }));
const notes = (uid: string) => (db.notifications || []).filter((n) => n.user_id === uid);

let run = 0;
beforeEach(() => {
  emails.sent = [];
  emails.error = null;
  deleted.length = 0;
  onDelete.run = () => {};
  resetDb({
    users: [person(RECEIVER, 'Ramesh', 'care_receiver', { care_code: 'ABC234', language: 'hi' }), person(ANITA, 'Anita', 'caregiver'), person(VIKRAM, 'Vikram', 'caregiver'), person(NEW, 'Meera', 'caregiver', { consent_version: null })],
    care_relationships: [{ id: CIRCLE, caregiver_id: ANITA, care_receiver_id: RECEIVER }],
    care_members: [
      { id: 'm1', care_relationship_id: CIRCLE, user_id: ANITA, member_role: 'primary', status: 'active' },
      { id: 'm2', care_relationship_id: CIRCLE, user_id: VIKRAM, member_role: 'member', status: 'active' },
    ],
    medications: [{ id: PILL, care_relationship_id: CIRCLE, name: 'Dolo 650' }, { id: id(21), care_relationship_id: id(11), name: 'Someone else' }],
    messages: [{ id: 'a', care_relationship_id: CIRCLE, from_user_id: ANITA, text: 'Hello' }, { id: 'b', care_relationship_id: CIRCLE, from_user_id: RECEIVER, text: 'Private' }],
    medication_logs: Array.from({ length: 1005 }, (_, i) => ({ id: String(i).padStart(5, '0'), medication_id: PILL, date: 'x', time: String(i) })),
  });
  for (const u of [RECEIVER, ANITA, VIKRAM, NEW]) tokens[u] = u;
  run++;
});

describe('consent', () => {
  it('comes before anything about health is read or saved', async () => {
    const op = { id: id(90), kind: 'wellness', circle: CIRCLE, level: 'okay', at: new Date().toISOString() };
    expect((await call(syncRoute, NEW, { items: [op] })).status).toBe(403);
    expect((await call(linkRoute, NEW, { care_code: 'ABC234' })).status).toBe(403);
    const home = await (await call(homeRoute, NEW, undefined, 'GET')).json();
    expect(home).toMatchObject({ user: { consent: false }, circles: [] });

    expect((await call(patchMe, NEW, { consent: CONSENT_VERSION + 1 }, 'PATCH')).status).toBe(400);
    expect((await call(patchMe, NEW, { consent: CONSENT_VERSION, language: 'mr' }, 'PATCH')).status).toBe(200);
    expect(db.users.find((u) => u.id === NEW)).toMatchObject({ consent_version: CONSENT_VERSION, language: 'mr', consent_at: expect.any(String) });
    expect((await call(linkRoute, NEW, { care_code: 'ABC234' })).status).toBe(200);
  });

  it('is needed from the person taking the medicines too', async () => {
    db.users.find((u) => u.id === RECEIVER)!.consent_version = null;
    expect((await call(linkRoute, VIKRAM, { care_code: 'ABC234' })).status).toBe(409);
  });

  it('says the same in the Android app, in every language', () => {
    const app = '../app/app/src/main';
    expect(readFileSync(`${app}/java/com/sahayplus/app/ConsentScreen.java`, 'utf8')).toContain(`VERSION = ${CONSENT_VERSION};`);
    for (const [lang, folder] of [['en', 'values'], ['hi', 'values-hi'], ['mr', 'values-mr']] as const) {
      const xml = readFileSync(`${app}/res/${folder}/strings.xml`, 'utf8');
      const say = (name: string) => xml.match(new RegExp(`name="consent_${name}">(.*?)</string>`))?.[1].replace(/\\(['"])/g, '$1');
      const { title, intro, agree, leave, points } = consentText[lang];
      expect([say('title'), say('intro'), say('agree'), say('leave')]).toEqual([title, intro, agree, leave]);
      expect([1, 2, 3, 4, 5].map((n) => [say(`title_${n}`), say(`text_${n}`)])).toEqual(points.map((p) => [p.title, p.text]));
    }
  });
});

describe('export', () => {
  const exported = async (as: string) => (await call(exportRoute, as, undefined, 'GET')).json();

  it('gives a care receiver their whole circle, past the 1000 rows of one read', async () => {
    const data = await exported(RECEIVER);
    expect(data.account.name).toBe('Ramesh');
    expect(data.medications.map((m: any) => m.name)).toEqual(['Dolo 650']);
    expect(new Set(data.medication_logs.map((l: any) => l.id)).size).toBe(1005);
    expect(data.caregivers.map((c: any) => c.name)).toEqual(['Anita', 'Vikram']);
    expect(JSON.stringify(data)).not.toContain('Anita@x.com');
  });

  it("gives a caregiver only what is theirs", async () => {
    const data = await exported(ANITA);
    expect(data.messages.map((m: any) => m.text)).toEqual(['Hello']);
    expect(JSON.stringify(data)).not.toMatch(/Dolo|Private/);
  });
});

describe('deleting an account', () => {
  it('needs the right password', async () => {
    expect((await call(deleteRoute, ANITA, { password: 'wrong' }, 'DELETE')).status).toBe(403);
    expect((await call(deleteRoute, ANITA, {}, 'DELETE')).status).toBe(403);
    expect(deleted).toEqual([]);
  });

  it('tells the next main caregiver and the receiver, in their language', async () => {
    onDelete.run = () => (db.care_relationships[0].caregiver_id = VIKRAM);
    expect((await call(deleteRoute, ANITA, { password: 'right' }, 'DELETE')).status).toBe(200);
    expect(deleted).toEqual([ANITA]);
    expect(notes(VIKRAM)[0].title).toBe("You're the main caregiver now");
    expect(notes(RECEIVER)[0].body).toBe('अब आपकी दवाएँ Vikram सँभालेंगे।');
  });

  it('says plainly when nobody is left, and the next one with the code takes over', async () => {
    onDelete.run = () => {
      db.care_relationships[0].caregiver_id = null;
      db.care_members = [{ id: 'm2', care_relationship_id: CIRCLE, user_id: VIKRAM, member_role: 'member', status: 'pending' }];
    };
    await call(deleteRoute, ANITA, { password: 'right' }, 'DELETE');
    expect(notes(RECEIVER)[0].body).toMatch(/SOS किसी को नहीं मिलेगा/);
    expect((await call(homeRoute, RECEIVER, undefined, 'GET')).status).toBe(200);
    expect(await (await call(linkRoute, VIKRAM, { care_code: 'ABC234' })).json()).toMatchObject({ status: 'active', access: 'primary' });
    expect(db.care_relationships[0].caregiver_id).toBe(VIKRAM);
    expect(db.care_members).toEqual([expect.objectContaining({ user_id: VIKRAM, member_role: 'primary', status: 'active' })]);
  });

  it('tells the caregivers when the receiver leaves', async () => {
    await call(deleteRoute, RECEIVER, { password: 'right' }, 'DELETE');
    expect(notes(ANITA)[0].title).toBe('Ramesh deleted their account');
    expect(notes(VIKRAM)).toHaveLength(1);
  });
});

describe('forgotten password', () => {
  const ask = (email: string) => forgotRoute(new NextRequest('http://localhost/api/auth/password', { method: 'POST', headers: { 'x-forwarded-for': `10.0.0.${run}` }, body: JSON.stringify({ email }) }));

  it('sends a link, and never says whether the account exists', async () => {
    const ok = await ask(' Anita@X.com ');
    expect(emails.sent).toEqual([{ email: 'anita@x.com', redirectTo: 'http://localhost/reset-password' }]);
    emails.error = { message: 'Email address not authorized' };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const no = await ask('nobody@x.com');
    expect([no.status, await no.json()]).toEqual([ok.status, await ok.json()]);
    expect((await ask('nonsense')).status).toBe(400);
  });

  it('stops after a few tries', async () => {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await ask('busy@x.com')).status);
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});
