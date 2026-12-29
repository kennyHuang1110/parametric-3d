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
import figureGiftBox from './figure-gift-box';
import mazeBox from './maze-box';
import cubePuzzle from './cube-puzzle';
import deskCalendar from './desk-calendar';
import phoneStand from './phone-stand';
import deskNameplate from './desk-nameplate';
import meshPrep from './mesh-prep';
import plateCoaster from './plate-coaster';
import leafKeyring from './leaf-keyring';
import climbingHold from './climbing-hold';
import teamJersey from './team-jersey';
import sportsMedal from './sports-medal';
import qrPlate from './qr-plate';
import nfcTag from './nfc-tag';
import electronicsEnclosure from './electronics-enclosure';
import desiccantBox from './desiccant-box';
import spoolDesiccant from './spool-desiccant';
import flameBuddy from './flame-buddy';
import artRelief from './art-relief';

/** Register new templates here. Order = order in the library. */
export const templates: Template[] = [storageBox, gridfinityBin, gridfinityBaseplate, penHolder, nameTag, plateCoaster, leafKeyring, climbingHold, teamJersey, sportsMedal, qrPlate, nfcTag, electronicsEnclosure, desiccantBox, spoolDesiccant, wallHook, cableClip, deskCalendar, phoneStand, deskNameplate, hideFigure, flameBuddy, figureGiftBox, mazeBox, cubePuzzle, lithophane, artRelief, imageOutline, meshPrep] as unknown as Template[];

export function getTemplate(id: string): Template | undefined {
  return templates.find((t) => t.id === id);
}
