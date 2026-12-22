import { batch, questions } from './questions.mjs'

export function authorized(env) {
  return !env.CI && env.AND33_OWNER === 'approve-11-50688' && !!env.OPENAI_MODEL && !!env.OPENAI_API_KEY
}

// Reserve before dispatch, including parallel calls. No retry may reuse a question.
export function budget() {
  const remaining = new Set([...batch, 'D09'].map((id) => questions[id]))
  let stopped = false
  return {
    stop() {
      stopped = true
    },
    reserve(body) {
      const { input, instructions, store, max_output_tokens } = JSON.parse(body)
      const { message } = JSON.parse(input)
      if (
        stopped ||
        store !== false ||
        max_output_tokens !== 512 ||
        Buffer.byteLength(input) + Buffer.byteLength(instructions) > 3584 ||
        !remaining.delete(message)
      ) {
        stopped = true
        throw Error('Trial stopped')
      }
      return 11 - remaining.size
    },
  }
}
