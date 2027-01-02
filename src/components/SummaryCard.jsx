import { useId, useState } from "react";
import { FileText, FolderOpen, UsersRound } from "lucide-react";
import "./SummaryCard.css";

const ROW = 4;

/** A person inside a scan frame (Medical Records → Scans), drawn like the lucide icons beside it. */
export function BodyScanIcon({ size = 18, ...props }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" {...props}>
    <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
    <circle cx="12" cy="7.2" r="1.6" /><path d="M7 11.5h10M10 11.5v6.3M14 11.5v6.3M10 15h4" />
  </svg>;
}

function Tile({ label, count, Icon = FileText, onClick, expanded, controls }) {
  const content = <>
    <span className="fk-sum-icon" aria-hidden="true"><Icon size={18} /></span>
    <strong>{count}</strong><small>{label}</small>
  </>;
  return onClick
    ? <button type="button" className="fk-sum-tile" aria-label={`${label}: ${count}`} aria-expanded={expanded} aria-controls={controls}
      onClick={onClick}>{content}</button>
    : <div className="fk-sum-tile">{content}</div>;
}

/**
 * The Summary Card of every Documents section except Identity & Personal.
 * name: what it summarises, for screen readers; accent: the section colour (left edge, icons);
 * members: how many people have records; total, totalLabel: how many records;
 * tiles: [{ id, label, count, Icon, onClick }], most important first. With more than four, the fourth is Others, which
 * (OthersIcon) shows the remaining ones when tapped, so none is lost.
 */
export default function SummaryCard({ name, accent, members, total, totalLabel = "Total", tiles, OthersIcon = FolderOpen }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const more = tiles.length > ROW ? tiles.slice(ROW - 1) : [];
  const first = more.length ? tiles.slice(0, ROW - 1) : tiles;
  return <section className="fk-sum" aria-label={name} style={accent ? { "--fk-section-accent": accent } : undefined}>
    <div className="fk-sum-ribbon">
      <svg viewBox="0 0 187 27" aria-hidden="true">
        <defs><linearGradient id={`${id}ribbon`} x2="0" y2="1"><stop className="fk-sum-ribbon-top" /><stop offset="1" className="fk-sum-ribbon-end" /></linearGradient></defs>
        <path className="fk-sum-ribbon-fold" d="M0 12.5 5 2.6Q6 .8 8 .8h171q2 0 3 1.8l5 9.9z" />
        <path className="fk-sum-ribbon-front" fill={`url(#${id}ribbon)`} d="M6.7.8h173.6l-9 19.6q-2.4 5.4-8.3 5.4H24q-5.9 0-8.3-5.4z" />
      </svg>
      <h3>Summary Card</h3>
    </div>
    <div className="fk-sum-body">
      <p className="fk-sum-totals">
        <span><UsersRound size={17} aria-hidden="true" /><b>{members}</b> {members === 1 ? "Member" : "Members"}</span>
        <span><FileText size={17} aria-hidden="true" /><b>{total}</b> {totalLabel}</span>
      </p>
      <span className="fk-sum-rule" aria-hidden="true" />
      <div className="fk-sum-tiles" style={{ "--fk-sum-columns": Math.min(ROW, tiles.length) }}>
        {first.map((tile) => <Tile key={tile.id} {...tile} label={tile.label === "Other" ? "Others" : tile.label} />)}
        {more.length > 0 && <Tile label="Others" count={more.reduce((sum, { count }) => sum + count, 0)} Icon={OthersIcon}
          expanded={open} controls={`${id}more`} onClick={() => setOpen(!open)} />}
      </div>
      {more.length > 0 && <div id={`${id}more`} className="fk-sum-tiles fk-sum-more" hidden={!open}
        style={{ "--fk-sum-columns": Math.min(ROW, more.length) }}>{more.map((tile) => <Tile key={tile.id} {...tile} />)}</div>}
    </div>
  </section>;
}
