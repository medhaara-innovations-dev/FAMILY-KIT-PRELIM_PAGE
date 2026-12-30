import { useRef, useState } from "react";
import { CalendarClock, ChevronRight, FileText } from "lucide-react";
import { formatEventDate } from "../eventDates.js";
import RecordListActions from "./RecordListActions.jsx";
import { printedDate } from "./typeWiseRecords.mjs";
import useDocumentThumbnail from "./useDocumentThumbnail.js";
import "./EducationDocuments.css";
import "./IdentityTypeDocuments.css";
import "./InsuranceSummary.css";
import "./TypeWiseMember.css";
import { useReopenDocument } from "./documentReturn.js";

/*
 * A family member in a type-wise section (Medical Records, Legal, Other Documents): the section's summary card with that
 * member's counts, then a card per type they have; a type opens its thumbnail list, and a thumbnail the full-screen viewer.
 */
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
// Newest first; documents whose date cannot be read go last, by name.
const newestFirst = (rows) => rows.map((row) => ({ ...row, when: printedDate(row.date) }))
  .sort((a, b) => b.when.localeCompare(a.when) || a.company.localeCompare(b.company));

/**
 * section: a TYPE_WISE_SECTIONS entry; rows: every row of the section (the family's); member, name: the selected profile;
 * accent: the section colour; onOpenKind(kind); blood: for Medical Records, { donations, certificates, last, canAdd } of this
 * member (donations include those added without a certificate), or null.
 */
export function TypeWiseMemberSummary({ section, rows, member, name, accent, onOpenKind, blood }) {
  const { kinds: KINDS, icons, accents } = section;
  const fullName = (kind) => KINDS.find(([id]) => id === kind)?.[1] || "Documents";
  const shortName = (kind) => KINDS.find(([id]) => id === kind)?.[2] || "Other";
  const mine = rows.filter(({ members }) => members.includes(member));
  const of = (kind) => mine.filter(({ type }) => type === kind);
  // A part of a medical bundle (medicalRecords.mjs) counts under its own type but not again in the total.
  const total = mine.filter(({ part }) => !part).length;
  // The same tiles as the family summary, counted for this member.
  const tiles = KINDS.map(([id]) => id).filter((kind) => section.always.includes(kind) || rows.some(({ type }) => type === kind));
  const opens = (kind) => of(kind).length > 0 || (kind === "blood" && blood?.canAdd);
  const cards = KINDS.map(([id]) => id).filter((kind) => of(kind).length || (kind === "blood" && (blood?.donations || blood?.canAdd)));

  function summary(kind) {
    if (kind === "blood" && blood) {
      return [blood.donations ? [plural(blood.certificates, "Certificate", "Certificates"),
        blood.last && `Last donated ${formatEventDate(blood.last)}`].filter(Boolean).join(" · ") : "No donations added yet"];
    }
    const list = newestFirst(of(kind));
    const latest = list.find(({ when, pending }) => when && !pending);
    const pending = list.filter(({ pending: waiting }) => waiting).length;
    return [latest ? `Latest: ${formatEventDate(latest.when)}${latest.place ? ` · ${latest.place}` : ""}` : list.find(({ pending: waiting }) => !waiting)?.company,
      pending ? `${plural(pending, "document", "documents")} waiting for review` : ""];
  }

  return <div className={`fk-ins-summary fk-bank-summary fk-summary--${section.id} fk-tw-member`} style={{ "--fk-section-accent": accent }}>
    <h2 className="fk-cat-grid-heading">Results for {name}<small className="fk-cat-doc-total">{plural(total, "Document", "Documents")}</small></h2>

    <section className="fk-ins-overview" aria-labelledby={`fk-${section.id}-member-overview`}>
      <header className="fk-ins-overview-head">
        <span><h3 id={`fk-${section.id}-member-overview`}>{section.title}</h3><small>{name}</small></span>
        <b>{plural(total, "Document", "Documents")}</b>
      </header>
      <div className="fk-ins-tiles">
        {tiles.map((kind) => {
          const count = of(kind).length;
          const content = <><small>{shortName(kind)}</small><strong>{plural(count, "Document", "Documents")}</strong></>;
          return opens(kind)
            ? <button key={kind} type="button" className="fk-ins-tile" onClick={() => onOpenKind(kind)}
              aria-label={`${shortName(kind)}: ${plural(count, "document", "documents")}`}>{content}</button>
            : <div key={kind} className="fk-ins-tile">{content}</div>;
        })}
      </div>
    </section>

    <section className="fk-education-records fk-ins-members" aria-labelledby={`fk-${section.id}-member-types`}>
      <div className="fk-bank-members-head">
        <h3 id={`fk-${section.id}-member-types`}>{section.typesTitle}</h3>
        <span>{plural(cards.length, "Type", "Types")}</span>
      </div>
      {cards.length === 0 && <p className="fk-tw-empty">{section.empty}</p>}
      {cards.map((kind) => {
        const Icon = icons[kind] || FileText;
        const count = kind === "blood" && blood ? plural(blood.donations, "Donation", "Donations")
          : plural(of(kind).length, "Document", "Documents");
        return <section key={kind} className="fk-cat-document-group fk-education-member fk-ins-member fk-tw-type"
          style={{ "--fk-tw-accent": accents[kind] }}>
          <button type="button" className="fk-cat-document-tile" onClick={() => onOpenKind(kind)}>
            <span className="fk-cat-document-tile-icon fk-education-member-avatar fk-tw-type-icon" aria-hidden="true"><Icon size={22} /></span>
            <span className="fk-education-member-info">
              <strong>{fullName(kind)}</strong>
              <span className="fk-ins-member-meta"><b>{count}</b></span>
            </span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <ul className="fk-bank-kind-line">{summary(kind).filter(Boolean).map((line) => <li key={line}>{line}</li>)}</ul>
        </section>;
      })}
    </section>
  </div>;
}

// page: show that page (a medical bundle's part) instead of the first.
function Thumb({ item, originalUrl, page = null }) {
  const box = useRef(null);
  const preview = useDocumentThumbnail(item, originalUrl, box, true, page);
  return <span ref={box} className="fk-edu-thumb">
    {preview?.urls?.[0] ? <img src={preview.urls[0]} alt="" /> : <FileText size={22} aria-hidden="true" />}
  </span>;
}

/**
 * One type of one member's documents as thumbnails, newest first, with Download / Share; a thumbnail opens the viewer.
 * rows: this member's rows of the type; name: the member; title: the type's full name; typeAccent: the type colour.
 */
export function TypeWiseMemberList({ rows, name, title, typeAccent, empty, onResume, viewerActions }) {
  const [viewing, setViewing] = useState(null);
  const list = newestFirst(rows);
  const ready = list.filter(({ pending }) => !pending).map((row) => ({ ...row, item: row.items[0], name: row.company }));
  const rowOf = (item) => ready.find((row) => row.item === item);
  // Back from View Profile reopens the document that was open.
  useReopenDocument(ready.map(({ item }) => item.documentId), setViewing);
  const dateLine = (row) => row?.when ? formatEventDate(row.when) : row?.date || "";
  return <section className="fk-tw-list" aria-label={`${title} of ${name}`} style={{ "--fk-tw-accent": typeAccent }}>
    <h2 className="fk-tw-heading">{title} ({list.length})</h2>
    {list.length === 0 ? <p className="fk-tw-empty">{empty}</p> : <div className="fk-edu-list">
      {list.map((row) => <article key={row.id} className="fk-edu-row fk-idt-row fk-tw-row">
        <button type="button" className="fk-idt-open" aria-label={`Open ${row.company}`}
          onClick={() => row.pending ? onResume(row.items[0]) : setViewing(row.items[0].documentId)} />
        <Thumb item={row.items[0]} originalUrl={viewerActions.originalUrl} page={row.page || null} />
        <span className="fk-edu-row-text fk-tw-row-text">
          <strong>{row.company}</strong>
          {row.pending ? <small className="fk-idt-extra">Review pending</small>
            : (row.bundle || row.part ? row.plan : row.place) && <small className="fk-tw-place">{row.bundle || row.part ? row.plan : row.place}</small>}
          {!row.pending && dateLine(row) && <small className="fk-idt-extra"><CalendarClock size={14} aria-hidden="true" />{dateLine(row)}</small>}
        </span>
      </article>)}
    </div>}
    <RecordListActions rows={ready} viewing={viewing} onCloseViewer={() => setViewing(null)}
      pickLabel={(row) => [row.place, dateLine(row)].filter(Boolean).join(" • ") || title}
      {...viewerActions} viewer={{
        titleOf: (item) => rowOf(item)?.company || title,
        subtitle: (item) => [name, dateLine(rowOf(item))].filter(Boolean).join(" • "),
        labelOf: (item) => dateLine(rowOf(item)) || rowOf(item)?.company || title,
        startPageOf: (item) => rowOf(item)?.page,
      }} />
  </section>;
}
