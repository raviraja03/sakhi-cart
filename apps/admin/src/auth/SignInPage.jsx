import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import logo from '../styles/logo.webp';
import { Button, Field, Input } from '../components/ui/controls.jsx';
import { errorText } from '../lib/api.js';
import { useAuth } from './authStore.js';

const schema = z.object({ identifier: z.string().trim().min(3, 'Enter your work e-mail.'), password: z.string().min(1, 'Enter your password.') });

export default function SignInPage() {
  const status = useAuth((s) => s.status);
  const signIn = useAuth((s) => s.signIn);
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema) });
  if (status === 'authenticated') return <Navigate to={location.state?.from ?? '/'} replace />;
  return (
    <main className="grid min-h-dvh place-items-center bg-brown px-4">
      <form
        noValidate
        className="w-full max-w-sm rounded-lg bg-white p-6 shadow-overlay"
        onSubmit={handleSubmit(async ({ identifier, password }) => {
          setError(null);
          try {
            await signIn(identifier, password);
            navigate(location.state?.from ?? '/', { replace: true });
          } catch (e) {
            setError(e);
          }
        })}
      >
        <div className="mb-5 flex items-center gap-3"><img src={logo} alt="" className="size-10" /><div><h1 className="text-h1">Sakhi Cart Admin</h1><p className="text-small text-brown-muted">Staff sign-in</p></div></div>
        {error && <p role="alert" className="mb-4 rounded bg-pink-50 p-3 text-small text-pink-600">{errorText(error)}</p>}
        <div className="space-y-4">
          <Field label="E-mail" error={errors.identifier?.message}>{(f) => <Input type="email" autoComplete="username" {...register('identifier')} {...f} />}</Field>
          <Field label="Password" error={errors.password?.message}>{(f) => <Input type="password" autoComplete="current-password" {...register('password')} {...f} />}</Field>
          <Button type="submit" className="w-full" loading={isSubmitting}>Sign in</Button>
        </div>
        <p className="mt-4 text-caption text-brown-muted">Accounts are created by a super admin. Repeated failed attempts lock the account for a while.</p>
      </form>
    </main>
  );
}
