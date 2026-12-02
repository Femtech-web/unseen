import type { Metadata } from 'next';
import { ChaseScreen } from '../../screens';

// A chase link's preview says only that a friend is hiding: the page never renders anything about the chase on a server.
export const metadata: Metadata = {
  title: 'Catch me if you can',
  description: "A friend is hiding somewhere in the city. You have 8 turns to catch them.",
  robots: { index: false },
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ChaseScreen idText={id} />;
}
