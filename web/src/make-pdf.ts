import pdfmake from 'pdfmake/build/pdfmake.min.js';
import fonts from 'pdfmake/build/vfs_fonts.js';
import type { Document } from '../../server/src/documents/overview.ts';
import { toPdf } from './pdf.ts';

/** Makes the file here in the browser, so the document isn't sent anywhere. */
export function makePdf(doc: Document): Promise<Blob> {
  pdfmake.addVirtualFileSystem(fonts);
  return pdfmake.createPdf(toPdf(doc)).getBlob();
}
