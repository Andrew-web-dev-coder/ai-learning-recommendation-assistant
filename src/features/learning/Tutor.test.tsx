import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { Tutor } from './Tutor'

test('course tutor labels its conversation, composer and three scenarios', () => {
  const html = renderToStaticMarkup(<Tutor topics={[{ topic_id: '8', title: 'Linksniai' }]} />)
  for (const text of [
    'Linksniai',
    'role="log"',
    'Your question',
    'hint',
    'next',
    'mistake',
    'New conversation',
  ]) {
    expect(html).toContain(text)
  }
})
