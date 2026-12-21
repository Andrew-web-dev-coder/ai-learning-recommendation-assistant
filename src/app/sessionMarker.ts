import { createContext } from 'react'

export const SessionMarker = createContext({
  marker: '',
  checking: false,
  validate: async (): Promise<boolean> => false,
})
