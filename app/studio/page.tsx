import type { Metadata } from 'next';
import StudioLoader from '@/components/studio/StudioLoader';

export const metadata: Metadata = { title: '自由設計' };

export default function StudioPage() {
  return <StudioLoader />;
}
