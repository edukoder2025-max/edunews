import { redirect } from 'next/navigation';

/** The retired prototype contained synthetic rankings, not published reporting. */
export default function RetiredRankingPage(): never {
  redirect('/');
}
