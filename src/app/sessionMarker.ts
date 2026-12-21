import { createContext } from 'react'

export const SessionMarker = createContext({
  marker: '',
  checking: false,
  logout: () => {},
  validate: async (): Promise<boolean> => false,
})
