import { templates } from '@/templates';
import { listPresets, thumbnailVersion } from '@/lib/server/store';
import { CATEGORIES, catalogOf } from '@/lib/catalog';
import Library, { type LibraryCard } from '@/components/Library';

// Thumbnails and presets are files that change while the app runs.
export const dynamic = 'force-dynamic';

export default async function Home() {
  const cards: LibraryCard[] = await Promise.all(
    templates.map(async (t) => {
      const c = catalogOf(t.id);
      const keys = t.quick?.length ? t.quick : Object.keys(t.params).slice(0, 4);
      return {
        id: t.id,
        name: t.name,
        description: t.description,
        category: c.category,
        use: c.use,
        keywords: c.keywords,
        fields: keys.map((k) => t.params[k]?.label).filter((x): x is string => !!x).slice(0, 6),
        fieldCount: Object.keys(t.params).length,
        thumb: await thumbnailVersion(t.id),
        presets: (await listPresets(t.id)).map((p) => p.name),
      };
    }),
  );
  // Library order: by category (name tags and gifts first), then the registry order.
  const rank = (id: string) => CATEGORIES.findIndex((c) => c.id === id);
  cards.sort((a, b) => rank(a.category) - rank(b.category));
  return <Library cards={cards} />;
}
