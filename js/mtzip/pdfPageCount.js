/** Count pages in a PDF byte array (pdf-lib). */

export async function countPdfPages(bytes) {
  const PDFLib = window.PDFLib;
  if (!PDFLib?.PDFDocument || !bytes?.length) return null;
  try {
    const doc = await PDFLib.PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    return doc.getPageCount();
  } catch {
    return null;
  }
}
