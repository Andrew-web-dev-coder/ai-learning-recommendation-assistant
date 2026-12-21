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

export interface Progress {
  course: 'PYTHON' | 'LITHUANIAN';
  topic: string;
  attempts: { correct: boolean; exercise: string; review: string | null }[];
}
export type ContextReader = (learnerId: string, topicId: string) => Promise<Progress | null>;

export function createAssistant(provider: LlmProvider | 'assistant_disabled' | 'assistant_unconfigured',
  read?: ContextReader) {
  return async (body: unknown, learnerId?: string) => {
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
    try {
      const progress = id && learnerId && read ? await read(learnerId, id) : null;
      if (id && !progress) return invalid;
      return await provider.generate(tutorRequest(scenario, message.trim(), progress));
    } catch {
      return { kind: 'assistant_failed' } as const;
    }
  };
}
