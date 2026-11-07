import React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../queryClient.js';

export { queryClient };

// Dev-only: expose the client so E2E diagnostics can read live query state.
if (typeof window !== 'undefined' && (import.meta as any).env?.DEV) {
  (window as any).__queryClient = queryClient;
}

interface QueryProviderProps {
  children: React.ReactNode;
}

export const QueryProvider: React.FC<QueryProviderProps> = ({ children }) => {
  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  );
};
