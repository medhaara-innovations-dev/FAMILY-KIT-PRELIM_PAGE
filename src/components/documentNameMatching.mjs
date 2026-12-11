import { normalizedBirthDate as birthDate } from "./extractedFieldDisplay.mjs";

const foldName = (value) => typeof value === "string"
  ? value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}]+/gu) || []
  : [];

const ordered = (tokens) => [...tokens].sort().join(" ");

export function sameNameSpelling(first, second) {
  const left = foldName(first);
  const right = foldName(second);
  return Boolean(left.length && right.length && (
    left.join("") === right.join("") ||
    ordered(left) === ordered(right) ||
    ordered(joinAdjacentInitials(left)) === ordered(joinAdjacentInitials(right))
  ));
}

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

function joinAdjacentInitials(tokens) {
  const components = [];
  let initials = "";
  for (const token of tokens) {
    if (Array.from(token).length === 1) {
      initials += token;
    } else {
      if (initials) components.push(initials);
      components.push(token);
      initials = "";
    }
  }
  if (initials) components.push(initials);
  return components;
}

function comparison(documentName, profileName, sameDate) {
  if (documentName.join(" ") === profileName.join(" ")) return 4;
  if (ordered(documentName) === ordered(profileName)) return 3;
  if (documentName.join("") === profileName.join("")) return 3;
  const sharedFullComponent = documentName.some((token) =>
    Array.from(token).length > 1 && profileName.includes(token));
  if (sharedFullComponent &&
      ordered(joinAdjacentInitials(documentName)) === ordered(joinAdjacentInitials(profileName))) return 3;

  // A full shared component plus aligned initials is a suggestion, never proof.
  if (sharedFullComponent && documentName.length === profileName.length &&
      documentName.every((token, index) => {
        const other = profileName[index];
        return token === other || (Array.from(token).length === 1 && other.startsWith(token)) ||
          (Array.from(other).length === 1 && token.startsWith(other));
      })) return 2;

  const [shorterName, longerName] = documentName.length <= profileName.length
    ? [documentName, profileName] : [profileName, documentName];
  const unused = [...longerName];
  const partial = shorterName.length < longerName.length && sharedFullComponent && shorterName.every((token) => {
    const index = unused.indexOf(token);
    if (index < 0) return false;
    unused.splice(index, 1);
    return true;
  });
  if (partial && shorterName.filter((token) => Array.from(token).length > 1).length > 1) return 0.5;

  // Require a matching full birth date for spelling changes or expansions.
  const sharedWordSuggestion = sharedFullComponent ? 0.25 : 0;
  if (!sameDate) return sharedWordSuggestion;
  const remaining = [...profileName];
  const unmatched = documentName.filter((token) => {
    const index = remaining.indexOf(token);
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
  if (unmatched.length !== 1 || remaining.length !== 1) return sharedWordSuggestion;
  const [left] = unmatched;
  const [right] = remaining;
  if (spellingNear(left, right)) return 1;
  if (sharedFullComponent && Array.from(left).length > 1 && Array.from(right).length > 1) return 0.5;
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  return sharedFullComponent && longer.startsWith(shorter) &&
    (Array.from(shorter).length === 1 || Array.from(shorter).length >= 3) ? 1 : sharedWordSuggestion;
}

export function profileNameCandidates(subject, profiles) {
  const documentName = foldName(subject?.name);
  if (!documentName.some((token) => Array.from(token).length > 1)) return [];
  const documentDate = birthDate(subject.dateOfBirth);
  const candidates = new Map();

  for (const profile of profiles) {
    if (!profile.memberId) continue;
    const displayName = profile.matchName ?? profile.name;
    const profileDate = birthDate(profile.dateOfBirth);
    const birthDateConflict = Boolean(documentDate && profileDate &&
        (documentDate.slice(0, 4) !== profileDate.slice(0, 4) ||
         (documentDate.length === 10 && profileDate.length === 10 && documentDate !== profileDate)));
    const sameDate = documentDate.length === 10 && documentDate === profileDate;
    const aliases = Array.isArray(profile.confirmedAliases) ? profile.confirmedAliases : [];
    const quality = Math.max(...[displayName, ...aliases].map((value) => {
      const tokens = foldName(value);
      return tokens.length ? comparison(documentName, tokens, sameDate) : 0;
    }));
    if (!quality) continue;
    const score = birthDateConflict ? quality / 100 : quality + Number(sameDate) * 4;
    if ((candidates.get(profile.memberId)?.score ?? 0) < score) {
      candidates.set(profile.memberId, {
        profile, displayName, score, birthDateConflict, keepExistingOnConfirm: birthDateConflict || quality < 3,
        uncorroboratedSharedWord: quality === 0.25 && !sameDate,
      });
    }
  }
  const matches = [...candidates.values()];
  const hasStrongerMatch = matches.some((match) => !match.birthDateConflict && !match.uncorroboratedSharedWord);
  return matches
    .filter((match) => !hasStrongerMatch || !match.uncorroboratedSharedWord)
    .sort((a, b) => b.score - a.score);
}

export function insuredProfileLinks(names, people, profiles) {
  const links = new Set();
  for (const name of names) {
    if (typeof name !== "string" || !name.trim()) continue;
    const recordedDates = new Set(people
      .filter((person) => person.role === "Insured member" && sameNameSpelling(name, person.name))
      .map((person) => birthDate(person.dateOfBirth)).filter(Boolean));
    if (recordedDates.size > 1) continue;
    const [dateOfBirth] = recordedDates;
    const strong = profileNameCandidates({ name, dateOfBirth }, profiles)
      .filter((match) => !match.birthDateConflict && sameNameSpelling(name, match.displayName));
    if (strong.length === 1) links.add(strong[0].profile.memberId);
  }
  return [...links];
}
