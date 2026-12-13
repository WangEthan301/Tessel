import { docToJson } from '../core/tile/serialise';
import { designName } from '../core/tile/tile';
import type { TileDoc } from '../core/types';
import { createSelvedge, drawFabric } from '../render/cloth';
import { createLayerCache, makeLayer, type Context } from '../render/layers';
import { drawMockup, MOCKUPS } from '../render/mockups';
import { createPatternSource } from '../render/patternSource';
import { fileStem, printNotes, printSpec, zipFiles } from './files';
import { withPrintSize } from './png';
import { tileSvg } from './svg';

const PICTURE = 2000;

/** Everything someone needs to print a design or show it off, in one zip. */
export async function buildExport(doc: TileDoc): Promise<{ name: string; zip: Uint8Array<ArrayBuffer> }> {
  const source = createPatternSource();
  const spec = printSpec(doc);
  const files: Record<string, Uint8Array | string> = {
    'tile.png': withPrintSize(await encode(source.unit(doc, spec.cellPx), 'image/png'), spec.dpi),
    'tile.svg': tileSvg(doc),
    'design.tessel.json': JSON.stringify(docToJson(doc), null, 2),
    'how-to-print.txt': printNotes(doc, spec),
  };
  const picture = async (name: string, draw: (ctx: Context) => void) => {
    // Waiting for each one lets the screen keep up in between. The pictures are for showing, not for
    // printing, and as PNGs the weave alone would make the zip ten times the size.
    files[`pictures/${name}.jpg`] = await encode(makeLayer(PICTURE, PICTURE, draw), 'image/jpeg');
  };
  await picture('fabric', (ctx) => drawFabric(ctx, doc, designName(doc), source, createLayerCache(1), createSelvedge()));
  for (const mockup of MOCKUPS) await picture(mockup.id, (ctx) => drawMockup(ctx, mockup, doc, source, createLayerCache(2)));
  return { name: `${fileStem(doc)}.zip`, zip: zipFiles(files) as Uint8Array<ArrayBuffer> };
}

async function encode(canvas: OffscreenCanvas, type: 'image/png' | 'image/jpeg'): Promise<Uint8Array> {
  const blob = await canvas.convertToBlob({ type, quality: 0.94 });
  return new Uint8Array(await blob.arrayBuffer());
}
