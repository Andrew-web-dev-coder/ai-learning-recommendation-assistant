import { beginTurn, type Session } from './conversations.ts';
import { tutorRequest } from './assistant-prompt.ts';

export interface AssistantRequest {
  message: string;
  instructions: string;
}

export interface AssistantResponse {
  text: string;
  usage: { input_tokens: number; output_tokens: number; total_tokens: number } | null;
}

export type AssistantOutcome = { kind: 'ok'; response: AssistantResponse } | {
  kind: 'assistant_timeout' | 'assistant_busy' | 'assistant_auth_failed' |
    'assistant_failed' | 'assistant_incomplete' | 'assistant_invalid_response';
};

export interface LlmProvider {
  generate(request: AssistantRequest): Promise<AssistantOutcome>;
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
  read?: ContextReader) {
  return async (body: unknown, learnerId?: string, session?: Session) => {
    const invalid = { kind: 'invalid_message' } as const;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => !['message', 'scenario', 'topic_id'].includes(key))) return invalid;
    const { message, scenario = 'hint', topic_id: id } = body as Record<string, unknown>;
    if (typeof message !== 'string' || message.length > 2000 || !message.trim() ||
        (scenario !== 'hint' && scenario !== 'next' && scenario !== 'mistake') ||
        (scenario !== 'hint' && id === undefined) ||
        (id !== undefined && (typeof id !== 'string' || !/^[1-9]\d{0,18}$/.test(id) ||
          BigInt(id) > 9223372036854775807n || !learnerId || !read))) return invalid;
    if (typeof provider === 'string') return { kind: provider };
    if (session && (!id || !learnerId)) return invalid;
    const chat = session && learnerId && typeof id === 'string' ? beginTurn(session, learnerId, id) : undefined;
    if (typeof chat === 'string') return { kind: chat } as const;
    const conflict = { kind: 'conversation_conflict' } as const;
    try {
      const progress = id && learnerId && read ? await read(learnerId, id) : null;
      if (id && !progress) return invalid;
      if (chat && !chat.active()) return conflict;
      const latest = progress?.attempts[0];
      const recommendation = latest?.correct === false ? latest.review : null;
      if (scenario === 'next') {
        const text = explainNext(latest, recommendation);
        if (chat && !chat.append(message.trim(), text)) return conflict;
        return { kind: 'ok', response: {
          text, usage: null, recommendation,
        } } as const;
      }
      const result = await provider.generate(tutorRequest(scenario, message.trim(), progress, chat?.turns));
      if (result.kind !== 'ok') return result;
      const text = conflictsWithTutoring(result.response)
        ? 'Try explaining your reasoning one step at a time. Which step is unclear?'
        : result.response.text;
      if (chat && !chat.append(message.trim(), text)) return conflict;
      const response = { text, usage: result.response.usage };
      return { kind: 'ok', response: progress ? { ...response, recommendation } : response } as const;
    } catch {
      return { kind: 'assistant_failed' } as const;
    } finally {
      chat?.release();
    }
  };
}
