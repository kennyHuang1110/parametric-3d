import { notFound } from 'next/navigation';
import { getTemplate } from '@/templates';
import { thumbnailVersion } from '@/lib/server/store';
import Editor from '@/components/Editor';

// Presets and thumbnails are files that change at runtime.
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ preset?: string | string[] }>;
};

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  return { title: `${getTemplate(id)?.name ?? '模板'} · 參數化 3D 建模` };
}

export default async function TemplatePage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!getTemplate(id)) notFound();
  const { preset } = await searchParams;
  const hasThumbnail = (await thumbnailVersion(id)) !== null;
  return (
    <Editor
      templateId={id}
      initialPreset={typeof preset === 'string' ? preset : undefined}
      hasThumbnail={hasThumbnail}
    />
  );
}
