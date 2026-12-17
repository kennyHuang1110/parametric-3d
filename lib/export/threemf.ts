import { strToU8, zipSync } from 'fflate';
import type { MeshPart } from '../geometry-types';

/**
 * 3MF with one material color per part. Parts that share `object` become one
 * multi-part object (a <components> object), so slicers keep them aligned and
 * let you assign a filament to each part; other parts are separate objects.
 */
export function to3mf(parts: MeshPart[]): Blob {
  const xml: string[] = [];
  xml.push(
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="zh-TW" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    '<metadata name="Application">parametric-3d</metadata>',
    '<resources>',
    '<basematerials id="1">',
  );
  for (const p of parts) {
    xml.push(`<base name="${esc(p.name)}" displaycolor="${hexColor(p.color)}"/>`);
  }
  xml.push('</basematerials>');

  // One mesh object per part. ids: 1 = materials, then 2..N+1.
  let nextId = 2;
  const meshIds: number[] = [];
  parts.forEach((p, i) => {
    const id = nextId++;
    meshIds.push(id);
    xml.push(`<object id="${id}" type="model" name="${esc(p.name)}" pid="1" pindex="${i}"><mesh><vertices>`);
    const P = p.positions;
    for (let v = 0; v < P.length; v += 3) {
      xml.push(`<vertex x="${num(P[v])}" y="${num(P[v + 1])}" z="${num(P[v + 2])}"/>`);
    }
    xml.push('</vertices><triangles>');
    const I = p.indices;
    for (let t = 0; t < I.length; t += 3) {
      xml.push(`<triangle v1="${I[t]}" v2="${I[t + 1]}" v3="${I[t + 2]}"/>`);
    }
    xml.push('</triangles></mesh></object>');
  });

  // Group parts into printable objects.
  const groups = new Map<string, number[]>();
  parts.forEach((p, i) => {
    if (!groups.has(p.object)) groups.set(p.object, []);
    groups.get(p.object)!.push(i);
  });

  const buildItems: number[] = [];
  for (const [name, idxs] of groups) {
    if (idxs.length === 1) {
      buildItems.push(meshIds[idxs[0]]);
      continue;
    }
    const id = nextId++;
    xml.push(`<object id="${id}" type="model" name="${esc(parts[idxs[0]].objectName ?? name)}"><components>`);
    for (const i of idxs) xml.push(`<component objectid="${meshIds[i]}"/>`);
    xml.push('</components></object>');
    buildItems.push(id);
  }

  xml.push('</resources>', '<build>');
  for (const id of buildItems) xml.push(`<item objectid="${id}"/>`);
  xml.push('</build>', '</model>');

  const zipped = zipSync(
    {
      '[Content_Types].xml': strToU8(CONTENT_TYPES),
      '_rels/.rels': strToU8(RELS),
      '3D/3dmodel.model': strToU8(xml.join('\n')),
    },
    { level: 6 },
  );
  return new Blob([zipped as Uint8Array<ArrayBuffer>], { type: 'model/3mf' });
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

function num(n: number) {
  // 4 decimals (0.1 µm) is far below printer resolution; trims file size.
  return String(Math.round(n * 1e4) / 1e4);
}

function hexColor(c: string) {
  return /^#[0-9a-f]{6}$/i.test(c) ? `${c.toUpperCase()}FF` : '#9AA4B2FF';
}

function esc(s: string) {
  return s.replace(/[<>&"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}
