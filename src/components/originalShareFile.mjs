const shareTypes = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export function originalShareFile(blob, item, fallbackName) {
  const name = item.fileName || fallbackName;
  const extension = name.split(".").pop()?.toLowerCase();
  const type = shareTypes[extension] || item.mime || item.contentType || blob.type;
  return new File([blob], name, { type });
}
