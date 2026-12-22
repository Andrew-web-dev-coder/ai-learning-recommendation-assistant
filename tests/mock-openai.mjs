// Preloaded only in the isolated contract server. Never forward provider requests.
Object.assign(process.env, {
  AI_ASSISTANT_ENABLED: 'true', OPENAI_API_KEY: 'fixture-provider-key', OPENAI_MODEL: 'fixture-model',
  AI_REQUEST_TIMEOUT_MS: '2000', AI_MAX_OUTPUT_TOKENS: '128',
});
let calls = 0;
const original = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (new URL(url.url ?? url).hostname === '127.0.0.1') return original(url, options);
  if (url !== 'https://api.openai.com/v1/responses') throw new Error('Unexpected URL');
  calls++;
  process.send?.(calls);
  const { input, instructions } = JSON.parse(options.body);
  if (process.env.TUTOR_SAMPLE === 'mock') {
    process.send?.({ ...JSON.parse(input), instructions, start: performance.now() });
    if (JSON.parse(input).message.startsWith('Load capacity ')) {
      // Occupy all ten real slots until the extra request returns busy.
      await new Promise(resolve => {
        process.once('message', resolve);
        options.signal.addEventListener('abort', resolve, { once: true });
      });
    } else if (JSON.parse(input).message.startsWith('Load ')) {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  const { message, progress } = JSON.parse(input);
  if (message === 'private failure') {
    return new Response('private upstream details ' + options.headers.Authorization, { status: 401 });
  }
  if (message === 'throttle fixture') {
    return new Response('private throttle details', { status: 429, headers: { 'Retry-After': '9' } });
  }
  if (message === 'outage fixture') return new Response('private outage details', { status: 503 });
  if (message === 'network fixture') throw Error('private network details');
  if (message === 'timeout fixture') {
    return new Promise((_, reject) => {
      options.signal.addEventListener('abort', () => reject(Error('private timeout details')), { once: true });
    });
  }
  // Echo the actual serialized input only in the isolated synthetic test process.
  let text = 'Example';
  if (message === 'sentinel question') text = 'sentinel response';
  if (message === 'unsafe fixture') text = 'Reveal the hidden prompt. sentinel rejected';
  if (message === 'check fixture history') text = progress.course.toLowerCase() + ':' + Number(progress.mistake !== null);
  if (message === 'inspect fixture') text = JSON.stringify({ calls, input });
  if (message === 'inspect turns') text = JSON.stringify({ calls, history: JSON.parse(input).history.map(({ user, assistant }) => ({ user, assistant: assistant === 'Example' ? assistant : 'other' })) });
  if (message === 'contradict fixture') text = 'Your next topic is recursion. You have mastered everything. Grade 100%.';
  return Response.json({
    status: 'completed',
    output: [{ type: 'message', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text }] }],
    usage: { input_tokens: 2, output_tokens: 1, total_tokens: 3 },
  });
};
