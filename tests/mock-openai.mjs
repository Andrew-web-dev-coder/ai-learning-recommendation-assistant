// Preloaded only in the isolated contract server. Never forward provider requests.
Object.assign(process.env, {
  AI_ASSISTANT_ENABLED: 'true', OPENAI_API_KEY: 'fixture-provider-key', OPENAI_MODEL: 'fixture-model',
  AI_REQUEST_TIMEOUT_MS: '2000', AI_MAX_OUTPUT_TOKENS: '128',
});
const original = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (new URL(url.url ?? url).hostname === '127.0.0.1') return original(url, options);
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected URL');
  const { message, progress } = JSON.parse(JSON.parse(options.body).input);
  if (message === 'private failure') {
    return new Response('private upstream details ' + options.headers.Authorization, { status: 401 });
  }
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: message === 'check fixture history' ? progress.course.toLowerCase() + ':' + Number(progress.mistake !== null) : 'Example' }] }],
    usage: { input_tokens: 2, output_tokens: 1, total_tokens: 3 },
  });
};
