export type Turn = { user: string; assistant: string };
export type Session = { id: string; owner: string; expires: number };
type Chat = Session & { ticket?: AbortController; learner: string; scope: string; turns: Turn[]; timer: NodeJS.Timeout };
const chats = new Map<string, Chat>();
const pending = new Map<string, Chat>();
const capacity = 1000;

function remove(chat: Chat) {
  if (pending.get(chat.id) === chat) pending.delete(chat.id);
  if (chats.get(chat.id) === chat) chats.delete(chat.id);
  clearTimeout(chat.timer);
  chat.ticket?.abort();
}

export function resetConversation(owner: string, learner: string, id: string) {
  const chat = pending.get(id) ?? chats.get(id);
  if (!chat) return true;
  if (chat.owner !== owner || chat.learner !== learner) return false;
  remove(chat);
  return true;
}

export function forget(owner: string, id?: string) {
  for (const store of [pending, chats]) {
    for (const chat of store.values()) {
      if (chat.owner === owner && (!id || chat.id === id)) remove(chat);
    }
  }
}

// Reserve before the first await. Only a successful turn consumes a history slot.
export function beginTurn({ id, owner, expires }: Session, learner: string, topic: string) {
  const now = Date.now();
  const scope = JSON.stringify([owner, learner, topic]);
  let chat = pending.get(id) ?? chats.get(id);
  if (chat && chat.expires <= now) {
    remove(chat);
    chat = undefined;
  }
  if (expires <= now || (chat && chat.scope !== scope)) return 'invalid_message' as const;
  if (pending.has(id)) return 'conversation_conflict' as const;
  if (pending.size >= capacity) return 'assistant_busy' as const;
  if (!chat) {
    const deadline = Math.min(expires, now + 600_000);
    const entry: Chat = {
      id, owner, learner, scope, expires: deadline, turns: [],
      timer: setTimeout(() => remove(entry), deadline - now).unref(),
    };
    chat = entry;
  }
  const current = chat;
  // Each acquisition has its own identity, even when reusing an existing transcript.
  const ticket = new AbortController();
  current.ticket = ticket;
  pending.set(id, current);
  const active = () => pending.get(id) === current && current.ticket === ticket && Date.now() < current.expires;
  return {
    active,
    signal: ticket.signal,
    turns: current.turns,
    release() {
      if (pending.get(id) !== current || current.ticket !== ticket) return;
      pending.delete(id);
      current.ticket = undefined;
      if (!chats.has(id) || current.expires <= Date.now()) remove(current);
    },
    append(user: string, assistant: string) {
      if (!active()) return false;
      if (!chats.has(id) && chats.size >= capacity) {
        for (const old of chats.values()) if (old.expires <= Date.now()) remove(old);
        if (chats.size >= capacity) {
          const oldest = [...chats.values()].find(old => !pending.has(old.id));
          if (!oldest) return false;
          remove(oldest);
        }
      }
      const clip = (value: string) => value.slice(0, 2000).replace(/[\uD800-\uDBFF]$/, '');
      const turns = [...current.turns, { user: clip(user), assistant: clip(assistant) }].slice(-5);
      while (turns.reduce((sum, t) => sum + t.user.length + t.assistant.length, 0) > 8000) turns.shift();
      current.turns = turns;
      chats.set(id, current);
      return true;
    },
  };
}
