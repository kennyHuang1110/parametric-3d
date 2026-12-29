/**
 * Hands a picture from the AI page to a template's page, once, through this
 * tab's sessionStorage. The template page takes it on load.
 */
const KEY = 'p3d:handoff';

/** `use`: for the art relief, what to make it into (lib/relief/uses.ts). */
export function giveImage(templateId: string, image: string, use?: string) {
  sessionStorage.setItem(KEY, JSON.stringify({ templateId, image, use }));
}

export function takeImage(templateId: string): { image: string; use?: string } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { templateId?: unknown; image?: unknown; use?: unknown };
    if (v.templateId !== templateId) return null;
    sessionStorage.removeItem(KEY);
    return typeof v.image === 'string' ? { image: v.image, use: typeof v.use === 'string' ? v.use : undefined } : null;
  } catch {
    return null;
  }
}
