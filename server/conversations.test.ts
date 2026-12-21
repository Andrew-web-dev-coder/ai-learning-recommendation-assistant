import { expect, test, vi } from 'vitest';
import { conversation, forget } from './conversations.ts';

test('history limits both roles, whole pairs and aggregate size', () => {
  const get = () => conversation('a', 'session', 'learner', '1', Infinity)!;
  for (let i = 0; i < 9; i++) get().append(String(i), 'clue');
  expect(get().turns.map(turn => turn.user)).toEqual(['4','5','6','7','8']);
  for (let i = 0; i < 4; i++) get().append('u'.repeat(2000), 'a'.repeat(3000));
  expect(get().turns).toHaveLength(2);
  expect(get().turns[0].assistant).toHaveLength(2000);
  expect(conversation('a', 'session', 'another', '1', Infinity)).toBeNull();
  forget('session');
});

test('late completions cannot restore forgotten, logged out or expired history', () => {
  vi.useFakeTimers();
  try {
    const get = () => conversation('b', 'session', 'learner', '1', Infinity)!;
    for (const clear of [() => forget('session','b'), () => forget('session'), () => vi.advanceTimersByTime(600000)]) {
      const pending = get();
      pending.append('before', 'before');
      clear();
      pending.append('late', 'late');
      expect(get().turns).toEqual([]);
    }
  } finally {
    forget('session');
    vi.useRealTimers();
  }
});
