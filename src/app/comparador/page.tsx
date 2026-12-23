import { redirect } from 'next/navigation';

/** Retired legacy comparator route; the new public site contains no unverified scoring. */
export default function RetiredComparatorPage(): never {
  redirect('/');
}
