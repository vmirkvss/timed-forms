import { createContext, useContext } from 'react';

export interface Me {
  id: string;
  email: string;
}

export const MeContext = createContext<Me>({ id: '', email: '' });

export function useMe(): Me {
  return useContext(MeContext);
}
