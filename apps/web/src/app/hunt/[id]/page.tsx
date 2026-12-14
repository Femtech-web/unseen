import type { Metadata } from 'next';
import { HuntScreen } from '../../screens';

// The record is opened in the visitor's browser: the server renders nothing about the hunt.
export const metadata: Metadata = {
  title: 'A finished hunt',
  description: 'Replay a finished Solo Hunt from its opened record on Ethereum Sepolia, and see it checked.',
  robots: { index: false },
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <HuntScreen idText={id} />;
}
