import { useRef, useState } from "react";
import { Bell, Cake, CalendarDays, ChevronLeft, ChevronRight, UserRound } from "lucide-react";
import { formatEventDate, isSchedule } from "../eventDates.js";
import "./HomeItems.css";

const SHOWN = 3;
const itemKey = (item) => `${item.eventId}-${item.occurrenceDate || ""}`;

/** Opens an item of Need Attention or Coming Up: its document, schedule or event. */
export function openHomeItem(navigate, item, state) {
  if (item.route) navigate(item.route, { state });
  else navigate(isSchedule(item) ? "/schedules" : "/events", { state: {
    ...state,
    eventDate: item.startDate,
    reminderEventId: item.eventId,
    reminderOccurrence: item.occurrenceDate,
  } });
}

export function HomeItemCard({ item, today, onOpen }) {
  const Icon = item.category === "Birthday" ? Cake
    : item.kind === "reminder" || item.reminderTime ? Bell : CalendarDays;
  const daysUntil = (Date.parse(item.startDate) - Date.parse(today)) / 86_400_000;
  const timing = daysUntil > 1 ? `${daysUntil} days`
    : daysUntil === 1 ? "Tomorrow" : daysUntil === 0 ? "Today" : "Overdue";

  return (
    <button type="button" className="fk-dash-events-card fk-dash-upcoming-event" onClick={() => onOpen(item)}>
      <span className="fk-dash-upcoming-icon"><Icon size={22} aria-hidden="true" /></span>
      <span className="fk-dash-upcoming-copy">
        <strong>{item.title}</strong>
        <span className="fk-dash-upcoming-meta">
          <span className="fk-dash-upcoming-avatar"><UserRound size={14} aria-hidden="true" /></span>
          <span>
            <b>{item.label || "You (Self)"}</b>
            <small><time dateTime={item.startDate}>{formatEventDate(item.startDate)}</time> · {" "}
              <span className={daysUntil < 0 ? "fk-home-overdue" : undefined}>{timing}</span></small>
          </span>
        </span>
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  );
}

/** One item as a plain card; more as up to three cards to swipe, then a card that opens the full list. */
export function HomeItemSwiper({ items, today, label, onOpen, onViewAll }) {
  const listRef = useRef(null);
  const [current, setCurrent] = useState(0);
  if (items.length === 1) return <HomeItemCard item={items[0]} today={today} onOpen={onOpen} />;

  const more = items.length > SHOWN;
  const count = Math.min(items.length, SHOWN) + (more ? 1 : 0);
  const active = Math.min(current, count - 1);

  function onScroll() {
    const list = listRef.current;
    const step = list.children[1].offsetLeft - list.children[0].offsetLeft;
    setCurrent(Math.round(list.scrollLeft / step));
  }
  function show(index) {
    const list = listRef.current;
    const step = list.children[1].offsetLeft - list.children[0].offsetLeft;
    list.scrollTo({ left: index * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  return (
    <div className="fk-home-swiper" role="group" aria-label={label}>
      <ul ref={listRef} onScroll={onScroll}>
        {items.slice(0, SHOWN).map((item) => <li key={itemKey(item)}>
          <HomeItemCard item={item} today={today} onOpen={onOpen} />
        </li>)}
        {more && <li>
          <button type="button" className="fk-dash-events-card fk-home-view-all" onClick={onViewAll}>
            View all {items.length} <ChevronRight size={18} aria-hidden="true" />
          </button>
        </li>}
      </ul>
      <div className="fk-home-swiper-nav">
        <button type="button" aria-label="Previous" disabled={active === 0} onClick={() => show(active - 1)}>
          <ChevronLeft size={16} aria-hidden="true" /></button>
        <span aria-hidden="true">{Array.from({ length: count }, (_, index) =>
          <i key={index} data-active={index === active} />)}</span>
        <button type="button" aria-label="Next" disabled={active === count - 1} onClick={() => show(active + 1)}>
          <ChevronRight size={16} aria-hidden="true" /></button>
      </div>
    </div>
  );
}
