export type Turn = { user: string; assistant: string };
type Chat = { scope: string; owner: string; expires: number; turns: Turn[] };
const chats = new Map<string, Chat>();
const lifetime = 10 * 60_000;

setInterval(() => {
  for (const [key, chat] of chats) if (chat.expires <= Date.now()) chats.delete(key);
}, 60_000).unref();

export function forget(owner: string, id?: string) {
  for (const [key, chat] of chats) {
    if (chat.owner === owner && (!id || key === id)) chats.delete(key);
  }
}

export function conversation(id: string, owner: string, learner: string, topic: string, expires: number) {
  const previous = chats.get(id);
  const scope = JSON.stringify([owner, learner, topic]);
  if (previous && previous.expires > Date.now() && previous.scope !== scope) return null;
  const chat = previous && previous.expires > Date.now() ? previous :
    { owner, scope, expires: Math.min(expires, Date.now() + lifetime), turns: [] };
  if (chats.size >= 1000 && !previous) chats.delete(chats.keys().next().value!);
  chats.set(id, chat);
  return {
    turns: chat.turns,
    append(user: string, assistant: string) {
      // Reset, eviction and logout detach this object even during generation.
      const clip = (value: string) => value.slice(0, 2000).replace(/[\uD800-\uDBFF]$/, '');
      const turns = [...chat.turns, { user: clip(user), assistant: clip(assistant) }].slice(-5);
      while (turns.reduce((sum, t) => sum + t.user.length + t.assistant.length, 0) > 8000) turns.shift();
      chat.turns = turns;
    },
  };
}
