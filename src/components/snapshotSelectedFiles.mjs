export async function snapshotSelectedFiles(files) {
  const copies = [];
  for (const file of files) {
    try {
      const bytes = await file.arrayBuffer();
      if (bytes.byteLength !== file.size) throw new Error("File size changed");
      copies.push(new File([bytes], file.name, { type: file.type, lastModified: file.lastModified }));
    } catch {
      throw new Error(`Could not read "${file.name}". Choose the file again, or select a fresh copy from Downloads.`);
    }
  }
  return copies;
}
