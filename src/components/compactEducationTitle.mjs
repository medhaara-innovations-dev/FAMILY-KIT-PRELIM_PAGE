const degreeDiscipline = { technology: "Tech", engineering: "E", science: "Sc", commerce: "Com", arts: "A", education: "Ed" };

export function compactEducationTitle(title) {
  return title?.replace(/\b(bachelor|master)\s+of\s+(technology|engineering|science|commerce|arts|education)\b/gi,
    (_, level, discipline) => `${level[0].toUpperCase()}.${degreeDiscipline[discipline.toLowerCase()]}`)
    .replace(/\bsecondary\s+school\s+certificate\b/gi, (caption) =>
      caption.split(/\s+/).map((word) => word[0].toUpperCase()).join(""))
    .replace(/\b([bm])\.\s+(tech|sc|com|ed|e|a)\b/gi, (_, level, discipline) =>
      `${level.toUpperCase()}.${discipline[0].toUpperCase()}${discipline.slice(1).toLowerCase()}`);
}
