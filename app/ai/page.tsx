import type { Metadata } from 'next';
import AiStudio from '@/components/ai/AiStudio';

export const metadata: Metadata = { title: 'AI 圖片工作室' };

export default function AiPage() {
  return <AiStudio />;
}
