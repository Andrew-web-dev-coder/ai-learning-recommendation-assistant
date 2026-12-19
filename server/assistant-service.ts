export interface AssistantRequest {
  message: string;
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

export function createAssistant(provider: LlmProvider | 'assistant_disabled' | 'assistant_unconfigured') {
  return async (body: unknown) => {
    if (!body || typeof body !== 'object' || Object.keys(body).length !== 1 ||
        !('message' in body) || typeof body.message !== 'string' ||
        body.message.length > 2000 || !body.message.trim()) {
      return { kind: 'invalid_message' } as const;
    }
    if (typeof provider === 'string') return { kind: provider };
    try {
      return await provider.generate({ message: body.message.trim() });
    } catch {
      return { kind: 'assistant_failed' } as const;
    }
  };
}
