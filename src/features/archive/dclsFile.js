// Fichiers .dcls : le JSON de compactWorkbook.js, compressé en gzip.
import { packWorkbook, unpackWorkbook } from "./compactWorkbook.js";
import { workbookDerivation } from "./workbookDerivation.js";
import { readWorkbookArchive, writeWorkbookArchive } from "./workbookArchive.js";

export const DCLS_MIME_TYPE = "application/x-doccells";
export const isDclsName = (name) => /\.dcls$/i.test(name || "");

// Au plus ce qu'un classeur peut raisonnablement occuper une fois décompressé.
const MAX_BYTES = 256 * 1024 * 1024;

const isGzip = (bytes) => bytes[0] === 0x1f && bytes[1] === 0x8b;

// Reconnu à son contenu, quel que soit son nom (adresse, chaîne Base64…) :
// un .xlsx est une archive zip.
export const isDclsFile = async (blob) =>
  isGzip(new Uint8Array(await blob.slice(0, 2).arrayBuffer()));

const gunzip = async (blob) => {
  const reader = blob.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("Invalid .dcls file: too large");
    }
    chunks.push(value);
  }
  return new Blob(chunks).text();
};

export const readDclsFile = async (blob) => {
  const text = await gunzip(blob).catch((error) => {
    throw error instanceof TypeError ? new Error("Invalid .dcls file") : error;
  });
  return readWorkbookArchive(unpackWorkbook(JSON.parse(text), workbookDerivation));
};

export const writeDclsFile = async (sheets) => {
  const packed = packWorkbook(writeWorkbookArchive(sheets), workbookDerivation);
  const stream = new Blob([JSON.stringify(packed)])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Blob([await new Response(stream).blob()], { type: DCLS_MIME_TYPE });
};
