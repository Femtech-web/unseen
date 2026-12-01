import type { Metadata } from 'next';
import { GetawayScreen } from '../screens';

export const metadata: Metadata = { title: 'Getaway', robots: { index: false } };

export default function Page() {
  return <GetawayScreen />;
}
