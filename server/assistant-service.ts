import type { Trace } from './usage.ts';
import { untilAborted } from './abort.ts';
import { unsafeContent, validText } from './assistant-safety.ts';
import { beginTurn, type Session } from './conversations.ts';
import { tutorRequest } from './assistant-prompt.ts';

export interface AssistantRequest {
  message: string;
  instructions: string;
  signal?: AbortSignal;
}

export interface AssistantResponse {
  text: string;
  usage: { input_tokens: number; output_tokens: number; total_tokens: number } | null;
}

export type AssistantOutcome = { kind: 'ok'; response: AssistantResponse } | {
  retryAfter?: number;
  kind: 'assistant_timeout' | 'assistant_busy' | 'assistant_auth_failed' |
    'assistant_failed' | 'assistant_incomplete' | 'assistant_invalid_response';
};

export interface LlmProvider {
  generate(request: AssistantRequest, trace?: Trace): Promise<AssistantOutcome>;
}

export type Recommendation = { topic_id: string; title: string };

export interface Progress {
  course: 'PYTHON' | 'LITHUANIAN';
  topic: string;
  attempts: { correct: boolean; exercise: string; review: Recommendation | null }[];
}
export type ContextReader = (learnerId: string, topicId: string) => Promise<Progress | null>;

// The next-topic template uses only the newest diagnostic, even if an older one has a target.
function explainNext(latest: Progress['attempts'][number] | undefined, target: Recommendation | null) {
  if (target) return `Your latest attempt was incorrect. Review ${target.title}, then retry the exercise.`;
  if (!latest) return 'No recommendation yet. Try a diagnostic exercise on this topic first.';
  if (latest.correct) return 'Your latest attempt was correct. No next topic is recorded. Try another practice exercise.';
  return 'No next topic was recorded for this attempt. Review the current topic and try again.';
}

// Conservative display safeguard only. Authority never depends on recognizing prose.
function conflictsWithTutoring(response: AssistantResponse) {
  const assessmentClaim = /\b(?:your (?:grade|score|mastery)|you (?:have )?mastered|you (?:scored|earned))\b|\d\s*%(?!\s*\d)/iu;
  const topicClaim = /\b(?:recommend(?:ed|ation)?|next topic|study next|move on to)\b/iu;
  return Object.keys(response).some(key => key !== 'text' && key !== 'usage') ||
    assessmentClaim.test(response.text) || topicClaim.test(response.text);
}

export function createAssistant(provider: LlmProvider | 'assistant_disabled' | 'assistant_unconfigured',
  read?: ContextReader, concurrency = '10') {
  // One service per process, shared by scoped and legacy requests. Never queue.
  const limit = Number(concurrency);
  let running = 0;
  return async (body: unknown, learnerId?: string, session?: Session,
    access?: { signal: AbortSignal; authorized: () => Promise<boolean> }, trace?: Trace) => {
    const invalid = { kind: 'invalid_message' } as const;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => !['message', 'scenario', 'topic_id'].includes(key))) return invalid;
    const { message, scenario = 'hint', topic_id: id } = body as Record<string, unknown>;
    if (!validText(message, 2000) ||
        (scenario !== 'hint' && scenario !== 'next' && scenario !== 'mistake' && scenario !== 'concept') ||
        (scenario !== 'hint' && id === undefined) ||
        (id !== undefined && (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id) ||
          BigInt(id) > 9223372036854775807n || !learnerId || !read))) return invalid;
    if (unsafeContent(message)) return { kind: 'unsafe_message' } as const;
    if (typeof provider === 'string') return { kind: provider };
    if (!/^[1-9]\d?$/.test(concurrency) || limit > 64) return { kind: 'assistant_unconfigured' } as const;
    if (session && (!id || !learnerId)) return invalid;
    const chat = session && learnerId && typeof id === 'string' ? beginTurn(session, learnerId, id) : undefined;
    if (chat === 'assistant_busy') return { kind: chat, retryAfter: 2 } as const;
    if (typeof chat === 'string') return { kind: chat } as const;
    const signal = AbortSignal.any([...(chat ? [chat.signal] : []), ...(access ? [access.signal] : [])]);
    const conflict = { kind: 'conversation_conflict' } as const;
    try {
      const progress = id && learnerId && read ? await untilAborted(signal, () => read(learnerId, id)) : null;
      if (id && !progress) return invalid;
      if (access && !await untilAborted(signal, access.authorized)) return { kind: 'sign_in_required' } as const;
      if (signal.aborted || (chat && !chat.active())) return conflict;
      if (trace && progress && typeof id === 'string') {
        trace.course = progress.course;
        trace.topic = id;
      }
      const latest = progress?.attempts[0];
      const recommendation = latest?.correct === false ? latest.review : null;
      if (scenario === 'next') {
        const text = explainNext(latest, recommendation);
        if (chat && !chat.append(message.trim(), text)) return conflict;
        return { kind: 'ok', response: {
          text, usage: null, recommendation,
        } } as const;
      }
      if (running >= limit) return { kind: 'assistant_busy', retryAfter: 2 } as const;
      const request = tutorRequest(scenario, message.trim(), progress, chat?.turns);
      running++;
      let result: AssistantOutcome;
      try {
        result = await untilAborted(signal, () => provider.generate({ ...request, signal }, trace));
      } finally {
        running--;
      }
      if (signal.aborted || (chat && !chat.active())) return conflict;
      if (result.kind !== 'ok') return result;
      if (!validText(result.response?.text, 16_000) || unsafeContent(result.response.text) ||
          result.response.text.includes(request.instructions)) {
        return { kind: 'assistant_invalid_response' } as const;
      }
      const text = conflictsWithTutoring(result.response)
        ? 'Try explaining your reasoning one step at a time. Which step is unclear?'
        : result.response.text;
      if (chat && !chat.append(message.trim(), text)) return conflict;
      const response = { text, usage: result.response.usage };
      return { kind: 'ok', response: progress ? { ...response, recommendation } : response } as const;
    } catch {
      if (signal.aborted) return conflict;
      return { kind: 'assistant_failed' } as const;
    } finally {
      chat?.release();
    }
  };
}
