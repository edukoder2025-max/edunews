import { redirect } from 'next/navigation';

/** Retired prototype history is not a record of published editorial changes. */
export default function RetiredChangesPage(): never {
  redirect('/');
}
