import { afterEach, expect, test, vi } from 'vitest';
import { beginTurn, forget } from './conversations.ts';
import { createAssistant, type LlmProvider } from './assistant-service.ts';

const session = { id: 'a', owner: 'session', expires: Infinity };
const read = async () => ({ course: 'PYTHON' as const, topic: 'Types', attempts: [] });
function acquire(id = 'a') {
  const turn = beginTurn({ ...session, id }, 'learner', '1');
  if (typeof turn === 'string') throw Error(turn);
  return turn;
}
function append(user: string, assistant: string, id = 'a') {
  const turn = acquire(id);
  expect(turn.append(user, assistant)).toBe(true);
  turn.release();
}
function history() {
  const turn = acquire();
  turn.release();
  return turn.turns;
}
afterEach(() => {
  forget(session.owner);
  vi.useRealTimers();
});

test('history limits both roles, whole pairs and aggregate size', () => {
  for (let i = 0; i < 9; i++) append(String(i), 'clue');
  expect(history().map(turn => turn.user)).toEqual(['4','5','6','7','8']);
  for (let i = 0; i < 4; i++) append('u'.repeat(2000), 'a'.repeat(3000));
  expect(history()).toHaveLength(2);
  expect(history()[0].assistant).toHaveLength(2000);
  expect(beginTurn(session, 'another', '1')).toBe('invalid_message');
});

test('reset, logout and the exact expiry timer detach live turns', () => {
  vi.useFakeTimers();
  for (const clear of [() => forget('session','a'), () => forget('session'), () => vi.advanceTimersByTime(600000)]) {
    append('before', 'before');
    const pending = acquire();
    clear();
    expect(vi.getTimerCount()).toBe(0);
    expect(pending.append('late', 'late')).toBe(false);
    expect(history()).toEqual([]);
  }
});

function fixture() {
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const inputs: { message: string; history: { user: string }[] }[] = [];
  const provider: LlmProvider = { async generate(request) {
    const input = JSON.parse(request.message);
    inputs.push(input);
    if (input.message === 'A') {
      entered.resolve();
      await gate.promise;
    }
    if (input.message === 'timeout') return { kind: 'assistant_timeout' };
    if (input.message === 'fail') throw Error('mock');
    return { kind: 'ok', response: { text: 'Example', usage: null } };
  } };
  const ask = createAssistant(provider, read);
  const send = (message: string, scenario = 'hint') =>
    ask({ message, scenario, topic_id: '1' }, 'learner', session);
  return { send, inputs, entered, gate };
}

test('overlap rejects B and next before inference, manual B sees completed A', async () => {
  const { send, inputs, entered, gate } = fixture();
  const a = send('A');
  await entered.promise;
  expect((await send('B')).kind).toBe('conversation_conflict');
  expect((await send('question', 'next')).kind).toBe('conversation_conflict');
  expect(inputs).toHaveLength(1);
  gate.resolve();
  expect((await a).kind).toBe('ok');
  expect((await send('B', 'mistake')).kind).toBe('ok');
  expect(inputs[1].history.map(turn => turn.user)).toEqual(['A']);
  expect(history().map(turn => turn.user)).toEqual(['A', 'B']);
  expect((await send('question', 'next')).kind).toBe('ok');
  expect(inputs).toHaveLength(2);
});

test('invalidated provider completion cannot release a replacement lock or append', async () => {
  const { send, entered, gate } = fixture();
  const a = send('A');
  await entered.promise;
  forget('session', 'a');
  const replacement = acquire();
  gate.resolve();
  expect((await a).kind).toBe('conversation_conflict');
  expect((await send('B')).kind).toBe('conversation_conflict');
  replacement.release();
  expect(history()).toEqual([]);
});

test('provider errors and timeout release reservations without adding failed turns', async () => {
  const { send, inputs } = fixture();
  await send('first');
  expect((await send('timeout')).kind).toBe('assistant_timeout');
  expect((await send('fail')).kind).toBe('assistant_failed');
  expect((await send('after')).kind).toBe('ok');
  expect(inputs.at(-1)?.history.map(turn => turn.user)).toEqual(['first']);
});

test('reset during context lookup prevents generation', async () => {
  const gate = Promise.withResolvers<void>();
  const generate = vi.fn();
  const ask = createAssistant({ generate }, async () => { await gate.promise; return read(); });
  const a = ask({ topic_id: '1', message: 'A' }, 'learner', session);
  forget('session');
  gate.resolve();
  expect((await a).kind).toBe('conversation_conflict');
  expect(generate).not.toHaveBeenCalled();
});

test('invalid or disabled requests never displace a full history store', async () => {
  append('first', 'reply');
  for (let i = 1; i < 1000; i++) append('other', 'reply', String(i));
  const other = { ...session, id: 'other' };
  const ask = createAssistant({ generate: vi.fn() }, async () => null);
  const body = { message: 'test', topic_id: '1' };
  await ask({ ...body, message: '' }, 'learner', other);
  await ask(body, 'learner', other);
  await createAssistant('assistant_disabled', read)(body, 'learner', other);
  expect(history()[0].user).toBe('first');
  append('valid', 'reply', 'other');
  expect(history()).toEqual([]);
});
