export function sharedNomineeGroups(documents) {
  const groups = new Map();
  for (const item of documents) {
    const detail = item.sharedDetails;
    const extracted = detail?.extracted;
    if (detail?.scanStatus !== "READY" || !Array.isArray(extracted?.nominees)) continue;
    for (const nominee of extracted.nominees) {
      const name = typeof nominee?.name === "string" ? nominee.name.trim() : "";
      if (!name) continue;
      const key = `${name.normalize("NFKC").toLowerCase()}|${nominee.dateOfBirth || ""}`;
      const group = groups.get(key) || { name, policies: [] };
      if (!group.policies.some(policy => policy.documentId === item.documentId)) {
        group.policies.push({
          documentId: item.documentId,
          title: extracted.policy?.planName || extracted.title || item.fileName,
          insurer: extracted.policy?.insurer,
          relationship: nominee.relationship,
          share: nominee.share,
          shareCaption: nominee.shareCaption,
          sharedItem: item,
        });
      }
      groups.set(key, group);
    }
  }
  return [...groups.values()];
}
