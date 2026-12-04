import type { Template } from '@/lib/template';
import storageBox from './storage-box';
import gridfinityBin from './gridfinity-bin';
import gridfinityBaseplate from './gridfinity-baseplate';
import penHolder from './pen-holder';
import nameTag from './name-tag';
import lithophane from './lithophane';
import imageOutline from './image-outline';
import wallHook from './wall-hook';
import cableClip from './cable-clip';
import hideFigure from './hide-figure';

/** Register new templates here. Order = order in the library. */
export const templates: Template[] = [storageBox, gridfinityBin, gridfinityBaseplate, penHolder, nameTag, wallHook, cableClip, hideFigure, lithophane, imageOutline] as unknown as Template[];

export function getTemplate(id: string): Template | undefined {
  return templates.find((t) => t.id === id);
}
