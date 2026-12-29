/**
 * Hands a picture from the AI page to a template's page, once, through this
 * tab's sessionStorage. The template page takes it on load.
 */
const KEY = 'p3d:handoff';

export function giveImage(templateId: string, image: string) {
  sessionStorage.setItem(KEY, JSON.stringify({ templateId, image }));
}

export function takeImage(templateId: string): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { templateId?: unknown; image?: unknown };
    if (v.templateId !== templateId) return null;
    sessionStorage.removeItem(KEY);
    return typeof v.image === 'string' ? v.image : null;
  } catch {
    return null;
  }
}
