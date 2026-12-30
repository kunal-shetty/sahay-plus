import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetDb, tokens } from './helpers/fake-supabase';
import { one, project, script } from './helpers/postgres';
import { PATCH as setLanguage } from '@/app/api/auth/me/route';
import { GET as homeRoute } from '@/app/api/home/route';
import { GET as messagesRoute } from '@/app/api/messages/route';
import { POST as syncRoute } from '@/app/api/sync/route';
import { GET as reminderRoute } from '@/app/api/voice/reminder/route';
import { POST as processRoute } from '@/app/api/voice/process/route';
import { POST as intakeRoute } from '@/app/api/voice/intake/route';
import { protect, restore, translateMessage } from '@/lib/translate-message';
import { encodeMedicationNotes } from '@/lib/medication-meta';

vi.mock('@/lib/supabase', () => import('./helpers/fake-supabase'));
vi.setConfig({ testTimeout: 30_000 }); // one test starts Postgres

/** Languages and voice, with a stand-in for Sarvam. */

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RECEIVER = id(1), PRIMARY = id(2), MEMBER = id(3), STRANGER = id(4), CIRCLE = id(10), PILL = id(20);
const person = (uid: string, name: string, role: string, language: string) => ({ id: uid, email: `${name}@x.com`, name, nickname: null, role, care_code: null, language, consent_version: 1 });
const member = (user_id: string, member_role: string) => ({
  id: `${user_id}-m`, care_relationship_id: CIRCLE, user_id, member_role, status: 'active', created_at: '2026-11-01T00:00:00Z',
  care_relationships: { id: CIRCLE, caregiver_id: PRIMARY, care_receiver_id: RECEIVER },
});

/** What was asked of Sarvam, and how it answers. */
let asked: { path: string; body: any }[] = [];
let sarvam: (path: string, body: any) => Response;

beforeEach(() => {
  asked = [];
  sarvam = (path, body) =>
    path === '/translate' ? Response.json({ translated_text: `[${body.target_language_code}] ${body.input}`, source_language_code: 'en-IN' })
    : path === '/speech-to-text' ? Response.json({ transcript: 'maine dolo le li' })
    : new Response('mp3');
  vi.stubEnv('SARVAM_API_KEY', 'test');
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    const path = url.replace('https://api.sarvam.ai', '');
    const body = init.body instanceof FormData ? init.body : JSON.parse(init.body);
    expect(init.headers['api-subscription-key']).toBe('test');
    asked.push({ path, body });
    return sarvam(path, body);
  });
  resetDb({
    users: [person(RECEIVER, 'Ramesh', 'care_receiver', 'hi'), person(PRIMARY, 'Anita', 'caregiver', 'en'), person(MEMBER, 'Vikram', 'caregiver', 'mr'), person(STRANGER, 'Eve', 'caregiver', 'en')],
    care_relationships: [{ id: CIRCLE, caregiver_id: PRIMARY, care_receiver_id: RECEIVER }],
    care_members: [member(PRIMARY, 'primary'), member(MEMBER, 'member')],
    medications: [{
      id: PILL, care_relationship_id: CIRCLE, name: 'Dolo 650', dosage: '650 mg', time_of_day: 'morning', time: '08:00:00', times: ['08:00:00'],
      weekdays: [], notes: encodeMedicationNotes('', { foodInstruction: 'after_meal' }), is_active: true, stock: null, per_dose: 1, created_at: '2026-11-01T00:00:00Z',
    }],
  });
  for (const u of [RECEIVER, PRIMARY, MEMBER, STRANGER]) tokens[u] = u;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const request = (uid: string, path: string, init: any = {}) => new Request(`http://x${path}`, { ...init, headers: { Authorization: `Bearer ${uid}` } }) as any;
const send = (uid: string, text: string) =>
  syncRoute(request(uid, '/api/sync', { method: 'POST', body: JSON.stringify({ items: [{ id: crypto.randomUUID(), circle: CIRCLE, at: new Date().toISOString(), kind: 'message', text }] }) }));
const read = async (uid: string) => (await (await messagesRoute(request(uid, `/api/messages?care_relationship_id=${CIRCLE}`))).json()).messages[0];
const told = (uid: string) => db.notifications.find((n) => n.user_id === uid)?.body;

describe('messages', () => {
  it('reach each person in their language, with the original kept', async () => {
    await send(PRIMARY, 'Take Dolo 650 after lunch');
    expect(asked.map((a) => a.body.input)).toEqual(['Take {1} after lunch', 'Take {1} after lunch']); // the name never leaves
    expect(db.messages[0].text).toBe('Take Dolo 650 after lunch');
    expect(await read(RECEIVER)).toMatchObject({ text: 'Take Dolo 650 after lunch', translation: '[hi-IN] Take Dolo 650 after lunch' });
    expect(await read(MEMBER)).toMatchObject({ translation: '[mr-IN] Take Dolo 650 after lunch' });
    expect((await read(PRIMARY)).translation).toBeNull(); // they wrote it
    expect(told(RECEIVER)).toBe('[hi-IN] Take Dolo 650 after lunch');
  });

  it('still arrive when translation fails or is not set up', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    sarvam = () => new Response('you said: Take your pill', { status: 500 });
    await send(PRIMARY, 'Take your pill');
    expect(told(RECEIVER)).toBe('Take your pill');
    expect((await read(RECEIVER)).translation).toBeNull();
    expect(JSON.stringify(log.mock.calls)).not.toContain('Take your pill'); // health words stay out of the logs
    vi.stubEnv('SARVAM_API_KEY', '');
    asked = [];
    await send(PRIMARY, 'Take your pill');
    expect(asked).toEqual([]);
  });

  it('never change a name, a dose or a link', async () => {
    const from = protect('Give Dolo 650, 2.5 mg, see https://a.b/c', ['Dolo', 'Dolo 650']);
    expect(from).toEqual({ text: 'Give {1}, {2}, see {3}', kept: ['Dolo 650,'.slice(0, -1), '2.5 mg', 'https://a.b/c'] });
    expect(restore('{3} {1} {2}', from)).toBe('https://a.b/c Dolo 650 2.5 mg');
    expect(restore('{1} {2}', from)).toBeNull();
    expect(restore('{1} {1} {2} {3}', from)).toBeNull();
    sarvam = () => Response.json({ translated_text: 'दो गोली 3 बजे', source_language_code: 'en-IN' });
    expect(await translateMessage('Two pills at 2', ['hi'], [])).toEqual({}); // a number changed
  });
});

describe('the language of a person', () => {
  it('can be chosen, and only from the list', async () => {
    const patch = (language: unknown) => setLanguage(request(PRIMARY, '/api/auth/me', { method: 'PATCH', body: JSON.stringify({ language }) }));
    expect((await patch('mr')).status).toBe(200);
    expect(db.users[1].language).toBe('mr');
    expect((await patch('fr')).status).toBe(400);
    expect(db.users[1].language).toBe('mr');
  });
});

describe('spoken reminders', () => {
  const voice = async (uid: string) => (await (await homeRoute(request(uid, '/api/home'))).json()).circles[0].medicines[0];

  it('get a new id when they would sound different', async () => {
    const first = await voice(RECEIVER);
    expect(first).toMatchObject({ food: 'खाने के बाद' });
    expect(first.voice).toMatch(/^[0-9a-f]{16}$/);
    expect((await voice(RECEIVER)).voice).toBe(first.voice);
    expect((await voice(PRIMARY)).voice).toBeNull(); // their phone doesn't ring
    db.medications[0].dosage = '325 mg';
    expect((await voice(RECEIVER)).voice).not.toBe(first.voice);
  });

  it('say the saved medicine, only to its own circle', async () => {
    const get = (uid: string) => reminderRoute(request(uid, `/api/voice/reminder?medicine=${PILL}`));
    const res = await get(RECEIVER);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect(asked[0].body).toMatchObject({ language_code: 'hi-IN', text: 'Dolo 650 लेने का समय हो गया है। मात्रा: 650 mg। खाने के बाद।' });
    expect((await get(STRANGER)).status).toBeGreaterThanOrEqual(403);
    expect(asked).toHaveLength(1);
  });
});

it('hears a dose in Hindi, listening for the medicine names', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T03:00:00Z') });
  const form = new FormData();
  form.append('file', new File(['x'], 'said.m4a', { type: 'audio/mp4' }));
  form.append('circle', CIRCLE);
  const res = await (await intakeRoute(request(RECEIVER, '/api/voice/intake', { method: 'POST', body: form }))).json();
  vi.useRealTimers();
  expect(asked[0].body.get('keyterms')).toBe('["Dolo 650"]');
  expect(JSON.stringify(res)).toContain(PILL);
});

it('asks the language model only what the word list could not settle, and checks its answer', async () => {
  const process = (answer: object) => {
    sarvam = () => Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] });
    return processRoute(request(PRIMARY, '/api/voice/process', { method: 'POST', body: JSON.stringify({ text: 'gave papa the fever one', careRelationshipId: CIRCLE }) }));
  };
  expect(await (await process({ action: 'mark_taken', medicationName: 'dolo' })).json()).toMatchObject({ success: true, medicationId: PILL });
  expect(asked[0]).toMatchObject({ path: '/v2/chat/completions', body: { model: 'sarvam-105b' } });
  expect(await (await process({ action: 'mark_taken', medicationName: 'Insulin' })).json()).toMatchObject({ success: false });
  expect(await (await process({ action: 'unknown', medicationName: 'Dolo' })).json()).toMatchObject({ success: false });
});

describe('languages.sql', () => {
  it('can be run again, keeps data, and is the same as in schema.sql', async () => {
    const block = (f: string) => script(f).replace(/\r/g, '').split(/^-- [<>]{3} languages.*$/m)[1].trim();
    expect(block('schema.sql')).toBe(block('languages.sql'));
    expect(block('full-reset.sql')).toBe(block('languages.sql'));
    const pg = await project('schema.sql');
    await pg.exec(`alter table messages drop column translations; alter table users drop column language;
      insert into auth.users (id, email) values ('${RECEIVER}', 'r@x.com');`);
    await pg.exec(script('languages.sql'));
    await pg.exec(`update users set language = 'mr'`);
    await pg.exec(script('languages.sql'));
    expect(await one(pg, 'select language from users')).toBe('mr');
    await expect(pg.exec(`update users set language = 'fr'`)).rejects.toThrow();
  });
});
