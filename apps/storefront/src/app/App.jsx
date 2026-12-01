import { useMemo } from 'react';
import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import ToastProvider from '../components/ui/toast/ToastProvider.jsx';
import { createQueryClient } from './queryClient.js';
import { routes } from './routes.jsx';

export default function App() {
  const router = useMemo(() => createBrowserRouter(routes), []);
  const queryClient = useMemo(() => createQueryClient(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  );
}
