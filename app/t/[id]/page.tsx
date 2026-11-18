import { notFound } from 'next/navigation';
import { getTemplate, templates } from '@/templates';
import Editor from '@/components/Editor';

export function generateStaticParams() {
  return templates.map((t) => ({ id: t.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return { title: `${getTemplate(id)?.name ?? '模板'} · 參數化 3D 建模` };
}

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!getTemplate(id)) notFound();
  return <Editor templateId={id} />;
}
