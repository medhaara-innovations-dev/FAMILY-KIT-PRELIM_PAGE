import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { getStoredSessionSubject } from "./auth/sessionManager.js";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import { HomeItemCard, openHomeItem } from "./components/HomeItems.jsx";
import { groupHomeItems } from "./components/homeSchedule.mjs";
import useHomeSchedule from "./components/useHomeSchedule.js";
import { RETURN_BACK, goBack } from "./components/documentReturn.js";
import { formatEventDate } from "./eventDates.js";
import "./MyFamilyPage.css";
import "./EventsCalendarPage.css";

// View All of Home's Need Attention and Coming Up. The open tab is in the address, so Back returns to it.
export default function HomeItemsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const hasSession = Boolean(getStoredSessionSubject());
  const { attention, comingUp, today, eventStatus, documentError, dueStatus } = useHomeSchedule(hasSession);
  const later = params.get("tab") === "coming-up";
  const items = later ? comingUp : attention;
  const status = [eventStatus, documentError ? "Document due dates unavailable." : dueStatus].filter(Boolean);

  useEffect(() => {
    if (!hasSession) navigate("/login", { replace: true });
  }, [hasSession, navigate]);
  if (!hasSession) return null;

  const tab = (name, value, count) => <button type="button" className={later === (value === "coming-up") ? "selected" : ""}
    aria-pressed={later === (value === "coming-up")} onClick={() => setParams({ tab: value }, { replace: true })}>
    {name}{count > 0 && ` (${count})`}</button>;

  return <div className="fk-events-page fk-home-items-page">
    <main className="fk-events-content">
      <div className="fk-events-heading fk-glass-header fk-glass-sticky fk-glass-sticky--lift">
        <button type="button" aria-label="Back to Home" onClick={() => goBack(navigate)}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </button>
        <h1>Due Dates & Events</h1>
      </div>
      <div className="fk-events-filters" role="group" aria-label="Show items">
        {tab("Need Attention", "attention", attention.length)}
        {tab("Coming Up", "coming-up", comingUp.length)}
      </div>
      {status.map((text) => <p role="status" key={text}>{text}</p>)}
      {groupHomeItems(items, today).map(({ name, date, items: group }) => <section className="fk-events-upcoming" key={name || date}>
        <h2>{name || formatEventDate(date)}</h2>
        <ul className="fk-home-items-list">{group.map((item) => <li key={`${item.eventId}-${item.occurrenceDate || ""}`}>
          <HomeItemCard item={item} today={today} onOpen={() => openHomeItem(navigate, item, { [RETURN_BACK]: true })} />
        </li>)}</ul>
      </section>)}
      {!items.length && !eventStatus && <p className="fk-events-empty">{later
        ? "Nothing else in the next 30 days." : "Nothing needs your attention today or tomorrow."}</p>}
    </main>
    <FamilyBottomNav active="home" />
  </div>;
}
