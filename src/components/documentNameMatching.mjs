const foldName = (value) => typeof value === "string"
  ? value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}]+/gu) || []
  : [];

function spellingNear(a, b) {
  const left = Array.from(a);
  const right = Array.from(b);
  if (Math.min(left.length, right.length) < 4 || Math.abs(left.length - right.length) > 1) return false;
  if (left.length === right.length) {
    const differences = left.flatMap((letter, i) => letter === right[i] ? [] : [i]);
    return differences.length === 1 || (differences.length === 2 &&
      differences[1] === differences[0] + 1 && left[differences[0]] === right[differences[1]] &&
      left[differences[1]] === right[differences[0]]);
  }
  const [shorter, longer] = left.length < right.length ? [left, right] : [right, left];
  const mismatch = shorter.findIndex((letter, i) => letter !== longer[i]);
  return mismatch < 0 || shorter.slice(mismatch).every((letter, i) => letter === longer[mismatch + i + 1]);
}

const fullBirthDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.slice(0, 10))
  ? value.slice(0, 10) : "";

export function nameVariationCandidates(subject, profiles) {
  const documentName = foldName(subject?.name);
  if (!documentName.length) return [];
  const documentDate = fullBirthDate(subject.dateOfBirth);
  const candidates = [];
  for (const profile of profiles) {
    const displayName = profile.matchName ?? profile.name;
    const name = foldName(displayName);
    if (!name.length || name.join(" ") === documentName.join(" ")) continue;
    const profileDate = fullBirthDate(profile.dateOfBirth);
    if (documentDate && profileDate && documentDate !== profileDate) continue;
    const sameDate = Boolean(documentDate && documentDate === profileDate);
    const shared = documentName.filter((token) => token.length > 1 && name.includes(token)).length;
    const first = documentName[0] === name[0];
    const similar = documentName.some((token) => name.some((other) => spellingNear(token, other)));
    const initials = documentName.length === name.length && documentName.every((token, i) =>
      token === name[i] || (Math.min(token.length, name[i].length) === 1 && token[0] === name[i][0]));
    if (first || shared >= 2 || (shared && (initials || similar || sameDate)) || (sameDate && (similar || initials))) {
      candidates.push({ profile, displayName, score: Number(sameDate) * 4 + shared + Number(initials) });
    }
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, 3);
}
