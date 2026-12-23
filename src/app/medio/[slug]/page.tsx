import { redirect } from 'next/navigation';

type Props = { params: Promise<{ slug: string }> };

/** Retired prototype source profile; this public rebuild does not rank media. */
export default function RetiredMediaPage(_props: Props): never {
  redirect('/');
}
