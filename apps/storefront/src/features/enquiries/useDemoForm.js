import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ApiError } from '../../data/api/client.js';

/**
 * Shared behaviour of the demo forms (corporate enquiry, contact, seller interest): validate in the browser,
 * submit to a mock endpoint that validates again, map server field errors back onto the form, and expose
 * the result so the page can show a demo confirmation. Nothing is ever sent anywhere in Milestone 1.
 */
export function useDemoForm({ schema, defaults, submit }) {
  const [problem, setProblem] = useState(null);
  const form = useForm({ resolver: zodResolver(schema), defaultValues: defaults, mode: 'onTouched' });

  const mutation = useMutation({
    mutationFn: submit,
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        Object.entries(error.details?.fields ?? {}).forEach(([field, message]) => form.setError(field, { message }));
        setProblem('Some details need correcting. Please check the highlighted fields.');
      } else {
        setProblem('We could not submit this just now. Nothing was sent. Please try again.');
      }
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setProblem(null);
    mutation.mutate(values);
  });

  const startAgain = () => {
    mutation.reset();
    setProblem(null);
    form.reset(defaults);
  };

  return { form, onSubmit, mutation, result: mutation.data ?? null, problem, startAgain };
}
