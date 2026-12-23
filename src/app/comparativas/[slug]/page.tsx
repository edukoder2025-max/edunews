import { redirect } from 'next/navigation';

type Props = { params: Promise<{ slug: string }> };

/** Retired prototype detail route; not a published report. */
export default function RetiredComparisonPage(_props: Props): never {
  redirect('/');
}
