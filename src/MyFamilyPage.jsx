import firstDocumentFolder from "./assets/images/first-document-folder.svg";
import useDocuments from "./components/useDocuments.js";
import { OPEN_DOCUMENT_UPLOAD } from "./api/documentsApi.js";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import {
  Bell,
  Cake,
  CalendarDays,
  Search,
  Mic,
  AudioLines,
  Plus,
  ChevronRight,
  BookMarked,
  Sparkles,
  UserRound,
} from "lucide-react";

import { getFamilyKitProfile } from "./auth/authService.js";
import { getStoredSessionSubject, getValidAccessToken } from "./auth/sessionManager.js";
import { connectionsEnabled, listSharedDependents } from "./api/familyConnectionsApi.js";
import { getFamilyMembers } from "./api/familyMembersApi.js";
import { listEventsAndSchedules } from "./api/eventsApi.js";
import { getDueEventReminders, getReadReminderIds, useReminderClock } from "./eventReminders.js";
import { formatEventDate, isSchedule } from "./eventDates.js";
import { scannerRequest } from "./api/documentScannerApi.js";
import { homeSchedule, splitHomeSchedule } from "./components/homeSchedule.mjs";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import useConnectedFamilyMember from "./components/useConnectedFamilyMember.js";
import ProfileAvatar from "./components/ProfileAvatar.jsx";
import FamilyCalendar from "./FamilyCalendar.jsx";
import AlertDetailsTip from "./components/AlertDetailsTip.jsx";

import { ImportantContactsIcon, NotesIcon } from "./components/ReferenceIcons.jsx";
import "./MyFamilyPage.css";

const localDate = new Intl.DateTimeFormat("sv-SE");

function UpcomingEventCard({ event, today, onOpen }) {
  const Icon = event.category === "Birthday" ? Cake
    : event.kind === "reminder" || event.reminderTime ? Bell : CalendarDays;
  const daysUntil = (Date.parse(event.startDate) - Date.parse(today)) / 86_400_000;
  const timing = daysUntil > 1 ? `${daysUntil} days`
    : daysUntil === 1 ? "Tomorrow" : daysUntil === 0 ? "Today" : "Ongoing";

  return (
    <button type="button" className="fk-dash-events-card fk-dash-upcoming-event" onClick={onOpen}>
      <span className="fk-dash-upcoming-icon"><Icon size={22} aria-hidden="true" /></span>
      <span className="fk-dash-upcoming-copy">
        <strong>{event.title}</strong>
        <span className="fk-dash-upcoming-meta">
          <span className="fk-dash-upcoming-avatar"><UserRound size={14} aria-hidden="true" /></span>
          <span>
            <b>{event.label || "You (Self)"}</b>
            <small><time dateTime={event.startDate}>{formatEventDate(event.startDate)}</time> · {timing}</small>
          </span>
        </span>
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
  );
}

// =====================================================
// SECTION HEADING
// =====================================================

function SectionTitle({ title, onViewAll }) {
  return (
    <div className="fk-dash-section-title">
      <h2>{title}</h2>

      <button
        type="button"
        disabled={!onViewAll}
        onClick={onViewAll}
      >
        View All
      </button>
    </div>
  );
}

// =====================================================
// QUICK ACTION
// =====================================================

function QuickAction({ icon: Icon, label, tone, onClick }) {
  return (
    <button
      type="button"
      className="fk-dash-action"
      onClick={onClick}
      disabled={!onClick}
    >
      <span className={`fk-dash-action-icon ${tone}`}>
        <Icon size={26} strokeWidth={1.8} />
      </span>

      <span>{label}</span>
    </button>
  );
}

// =====================================================
// BOTTOM NAVIGATION ITEM
// =====================================================

// =====================================================
// MY FAMILY PROFILE ITEM
// =====================================================

function FamilyMemberItem({ member, onOpen }) {
  const profileId =
    member.memberId || SELF_PROFILE_ID;

  return (
    <div className="fk-dash-family-person">
      <span className="fk-dash-family-top-label">
        {member.relationship || "\u00A0"}
      </span>

      <button
        type="button"
        className="fk-dash-family-avatar"
        aria-label={`View ${member.name} profile`}
        onClick={onOpen}
        style={{
          cursor: "pointer",
          padding: 0,
          overflow: "hidden",
        }}
      >
        <ProfileAvatar
          memberId={profileId}
          connectedPhotoUrl={member.isConnected || member.isShared ? member.photoUrl || null : undefined}
          name={member.name}
          className="fk-dash-family-avatar-content"
        >
          {member.name?.charAt(0)?.toUpperCase() || "?"}
        </ProfileAvatar>
      </button>

      <span
        className="fk-dash-family-name"
        title={member.name}
      >
        {member.name}
      </span>
    </div>
  );
}

// =====================================================
// HOME DASHBOARD
// =====================================================

export default function MyFamilyPage() {
  const navigate = useNavigate();
  const { state } = useLocation();

  const hasSession = Boolean(
    sessionStorage.getItem("familykit_access_token") ||
    sessionStorage.getItem("familykit_refresh_token")
  );

  const { documents, error: documentError } = useDocuments(hasSession, true);
  const [dueDocs, setDueDocs] = useState([]);
  const [dueStatus, setDueStatus] = useState("");
  useEffect(() => {
    if (!hasSession || !documents) return;
    const controller = new AbortController();
    const { signal } = controller;
    const queue = documents.filter(doc => doc.scanStatus === "READY" && !doc.reviewPending);
    const loaded = [];
    let failed = false;
    setDueDocs([]);
    setDueStatus(queue.length ? "Checking document due dates…" : "");
    async function load() {
      while (!signal.aborted && queue.length) {
        const doc = queue.shift();
        try {
          const details = await scannerRequest("/" + encodeURIComponent(doc.documentId), { signal });
          loaded.push({ ...doc, ...details });
        } catch {
          failed = true;
        }
      }
    }
    Promise.all(Array.from({length: Math.min(4, queue.length)}, load)).then(() => {
      if (signal.aborted) return;
      setDueDocs(loaded);
      setDueStatus(failed ? "Some document due dates could not be checked." : "");
    });
    return () => controller.abort();
  }, [documents, hasSession]);
  const firstDocument = documents?.length === 0;
  const openUpload = () => window.dispatchEvent(new Event(OPEN_DOCUMENT_UPLOAD));

  const [yourName, setYourName] = useState(() =>
    hasSession && state?.subject && state.subject === getStoredSessionSubject() ? state.profileName || "" : ""
  );
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [upcomingStatus, setUpcomingStatus] = useState("Loading events…");
  const reminderClock = useReminderClock();
  const readReminders = getReadReminderIds();
  const unreadReminders = getDueEventReminders(calendarEvents, reminderClock)
    .filter(({ id }) => !readReminders.has(id)).length;
  const today = localDate.format(reminderClock);
  const { attention: attentionItems, comingUp: comingUpItems } = splitHomeSchedule(homeSchedule(calendarEvents, dueDocs, today), today);

  const openScheduled = (event) => event.route ? navigate(event.route) : navigate(isSchedule(event) ? "/schedules" : "/events", { state: {
    eventDate: event.startDate,
    reminderEventId: event.eventId,
    reminderOccurrence: event.occurrenceDate,
  } });

  const renderEventCard = (event) => (
    <UpcomingEventCard
      key={`${event.eventId}-${event.occurrenceDate || ""}`}
      event={event}
      today={today}
      onOpen={() => openScheduled(event)}
    />
  );

  useEffect(() => {
    if (!hasSession) return;
    const controller = new AbortController();
    const refresh = () => listEventsAndSchedules(controller.signal).then((events) => {
      if (controller.signal.aborted) return;
      setCalendarEvents(events);
      setUpcomingStatus("");
    }).catch(() => {
      if (!controller.signal.aborted) setUpcomingStatus("Unable to load events");
    });
    refresh();
    const onMessage = event => { if (event.data?.type === "familykit-push") refresh(); };
    const onResume = () => { if (!document.hidden) refresh(); };
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      controller.abort();
      window.removeEventListener("online", onResume);
      document.removeEventListener("visibilitychange", onResume);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [hasSession]);

  const connectedMember = useConnectedFamilyMember(hasSession);
  const [sharedMembers, setSharedMembers] = useState([]);
  useEffect(() => {
    if (!hasSession || !connectionsEnabled) return;
    const controller = new AbortController();
    async function refreshSharedProfiles() {
      try {
        const members = await listSharedDependents(controller.signal);
        if (!controller.signal.aborted) setSharedMembers(members);
      } catch {
        if (!controller.signal.aborted) setSharedMembers([]);
      }
    }
    refreshSharedProfiles();
    window.addEventListener("focus", refreshSharedProfiles);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refreshSharedProfiles);
    };
  }, [hasSession]);
  const [savedMembers, setSavedMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState("");

  // The account owner appears first;
  // additional members come from DynamoDB.
  const familyMembers = [
    {
      id: "me",
      memberId: SELF_PROFILE_ID,
      name: yourName || "Me",
      relationship: "Me",
    },
    ...(connectedMember ? [{ ...connectedMember, id: connectedMember.memberId }] : []),
    ...sharedMembers.map((member) => ({ ...member, id: `shared-${member.memberId}`, isShared: true })),
    ...savedMembers.filter((member) => member.memberId !== connectedMember?.linkedMemberId).map((member) => ({
      ...member,
      id: member.memberId,
    })),
  ];

  // =====================================================
  // AUTHENTICATION PROTECTION
  // =====================================================

  useEffect(() => {
    if (!hasSession) {
      navigate("/login", {
        replace: true,
      });
    }
  }, [hasSession, navigate]);

  // =====================================================
  // LOAD REGISTERED NAME FROM AWS
  // =====================================================

  useEffect(() => {
    if (!hasSession) return;

    let active = true;

    async function loadProfile() {
      try {
        const validToken = await getValidAccessToken();
        if (!active) return;
        const profile = await getFamilyKitProfile(validToken);

        if (!active) return;

        setYourName(profile.yourName || "");
        setProfileError("");
      } catch (error) {
        if (!active) return;

        console.error(
          "Unable to retrieve FamilyKit profile:",
          error
        );

        setProfileError(
          error.message ||
            "Unable to load your profile."
        );
      } finally {
        if (active) {
          setProfileLoading(false);
        }
      }
    }

    loadProfile();
    const resume = () => { if (!document.hidden) loadProfile(); };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);

    return () => {
      active = false;
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [hasSession]);

  // =====================================================
  // LOAD FAMILY MEMBERS FROM DYNAMODB
  // =====================================================

  useEffect(() => {
    if (!hasSession) return;

    let active = true;

    async function loadMembers() {
      try {
        const members = await getFamilyMembers();

        if (!active) return;

        setSavedMembers(members);
        setMembersError("");
      } catch (error) {
        if (!active) return;

        setMembersError(
          error.message ||
            "Unable to load family members."
        );
      } finally {
        if (active) {
          setMembersLoading(false);
        }
      }
    }

    loadMembers();
    const resume = () => { if (!document.hidden) loadMembers(); };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);

    return () => {
      active = false;
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [hasSession]);

  // Prevent protected content appearing before redirect.
  if (!hasSession) {
    return null;
  }

  return (
    <div className="fk-dash-page">
      <div className="fk-dash-container">

        <div className="fk-dash-sticky-top fk-glass-header">
        {/* =========================================
            PROFILE HEADER
           ========================================= */}

        <header className="fk-dash-header">
          <div className="fk-dash-user">
            <button
              type="button"
              className="fk-dash-avatar"
              onClick={() => navigate("/my-profile")}
              aria-label="Open My Profile"
              style={{
                overflow: "hidden",
                padding: 0,
                cursor: "pointer",
              }}
            >
              <ProfileAvatar
                memberId={SELF_PROFILE_ID}
                name={yourName || "Me"}
                className="fk-dash-family-avatar-content"
              />
            </button>

            <div className="fk-dash-user-details">
              <h1>
                {profileLoading && !yourName
                  ? "Loading..."
                  : yourName || "FamilyKit User"}
              </h1>

              <p>Welcome Back!</p>
            </div>
          </div>

          <div className="fk-dash-header-actions">
            <button
              type="button"
              className="fk-dash-round-button"
              aria-label="Open calendar"
              onClick={() => setCalendarOpen(true)}
            >
              <CalendarDays size={19} />
            </button>

            <button
              type="button"
              className="fk-dash-round-button fk-dash-bell-button"
              aria-label={unreadReminders ? `Notifications, ${unreadReminders} unread reminders` : "Notifications"}
              onClick={() => navigate("/notifications")}
            >
              <Bell size={19} />

              {unreadReminders > 0 && <span className="fk-dash-notification-dot" aria-hidden="true">
                {unreadReminders > 99 ? "99+" : unreadReminders}
              </span>}
            </button>
          </div>
        </header>

        {profileError && (
          <p
            className="fk-dash-profile-error"
            role="alert"
          >
            {profileError}
          </p>
        )}

        {/* =========================================
            SEARCH
           ========================================= */}

        <div className="fk-dash-search">
          <Search
            size={21}
            className="fk-dash-search-icon"
          />

          <input
            type="search"
            placeholder="Search Aadhaar Card"
            aria-label="Open document search"
            readOnly
            onFocus={() => navigate("/search")}
            onClick={() => navigate("/search")}
            style={{ cursor: "pointer" }}
          />

          <button
            type="button"
            className="fk-dash-mic"
            aria-label="Voice search"
            onClick={() => navigate("/search/voice")}
          >
            <Mic size={20} />
          </button>

          <button
            type="button"
            className="fk-dash-voice"
            aria-label="AI voice assistant"
            onClick={() => navigate("/search/voice")}
          >
            <AudioLines size={19} />
          </button>
        </div>

        </div>

        {firstDocument && (
          <section className="fk-dash-first-document">
            <div>
              <h2>Your family's important information starts here</h2>
              <p>FamilyKit will identify, extract and organize the details for you.</p>
              <button type="button" className="fk-dash-event-button" onClick={openUpload}>
                <Plus size={16} aria-hidden="true" /> Add Your First Document
              </button>
            </div>
            <img className="fk-dash-first-document-art" src={firstDocumentFolder} alt="" />
          </section>
        )}

        <AlertDetailsTip />

        {/* =========================================
            NEED ATTENTION
           ========================================= */}

        <section className="fk-dash-section fk-dash-attention-section">
          <SectionTitle title="Need Attention" />

          {attentionItems.length ? (
            <div className="fk-dash-upcoming-list">
              {attentionItems.map(renderEventCard)}
            </div>
          ) : (
            <div className="fk-dash-attention-card">
              <div className="fk-dash-attention-symbol">
                <Bell size={31} fill="currentColor" />
              </div>
              <h3>{upcomingStatus || "Nothing needs your attention today or tomorrow."}</h3>
            </div>
          )}
        </section>

        {/* =========================================
            UPCOMING EVENTS
           ========================================= */}

        <section className="fk-dash-section fk-dash-events-section">
          <SectionTitle title="Coming Up" onViewAll={() => navigate("/events")} />
          {(documentError || dueStatus) && <p role="status">{documentError ? "Document due dates unavailable." : dueStatus}</p>}

          {comingUpItems.length ? (
            <div className="fk-dash-upcoming-list">
              {comingUpItems.map(renderEventCard)}
            </div>
          ) : (
            <div className="fk-dash-events-card">
              <div className="fk-dash-events-message">
                <CalendarDays size={20} aria-hidden="true" />
                {upcomingStatus || (
                  <div>
                    <strong>{attentionItems.length ? "Nothing else" : "No upcoming items"} in the next 30 days.</strong>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* =========================================
            QUICK ACTIONS
           ========================================= */}

        <section className="fk-dash-section fk-dash-actions-section">
          <SectionTitle title="Quick Actions" />

          <div className="fk-dash-actions-grid">
            <QuickAction
              icon={ImportantContactsIcon}
              label="Important Contacts"
              tone="coral"
              onClick={() => navigate("/important-contacts")}
            />

            <QuickAction
              icon={BookMarked}
              label="Diary"
              tone="purple"
              onClick={() => navigate("/diary")}
            />

            {/* MY NOTES — ENABLED */}
            <QuickAction
              icon={NotesIcon}
              label="Notes"
              tone="green"
              onClick={() => navigate("/notes")}
            />

            <QuickAction
              icon={CalendarDays}
              label="Events"
              tone="orange"
              onClick={() => navigate("/events")}
            />
          </div>
        </section>

        {/* =========================================
            MY FAMILY — DYNAMIC SCROLLABLE LAYOUT
           ========================================= */}

        <section className="fk-dash-section fk-dash-family-section">
          <SectionTitle
            title="My Family"
            onViewAll={() => navigate("/family")}
          />

          {membersLoading && (
            <p role="status">
              Loading family members...
            </p>
          )}

          {membersError && (
            <p
              role="alert"
              className="fk-dash-profile-error"
            >
              {membersError}
            </p>
          )}

          <div className="fk-dash-family-card">
            <div className="fk-dash-family-scroll">

              {/* EXISTING FAMILY MEMBERS */}
              {familyMembers.slice(0, 4).map((member) => (
                <FamilyMemberItem
                  key={member.id}
                  member={member}
                  onOpen={() => member.id === "me"
                    ? navigate("/my-profile", { state: { readOnly: true } })
                    : navigate(member.isShared ? `/family/shared?memberId=${encodeURIComponent(member.memberId)}`
                      : `/family/profile?memberId=${encodeURIComponent(member.id)}`, { state: { fromHome: true } })}
                />
              ))}

              {/* ONLY ONE ADD BUTTON */}
              <div className="fk-dash-family-person">
                <span className="fk-dash-family-top-label">
                  Add Member
                </span>

                <button
                  type="button"
                  className="fk-dash-family-add"
                  aria-label="Add family member"
                  onClick={() =>
                    navigate("/family/add", { state: { returnToLauncher: true } })
                  }
                >
                  <Plus size={27} />
                </button>

                <span className="fk-dash-family-name">
                  Add
                </span>
              </div>

            </div>
          </div>
        </section>

        {/* =========================================
            SMART SUGGESTIONS
           ========================================= */}

        <section className="fk-dash-section fk-dash-last-section">
          <SectionTitle
            title="Smart Insights"
            onViewAll={() => navigate("/smart-suggestions")}
          />

          <div className="fk-dash-suggestion-card">
            <button type="button" className="fk-dash-suggestion-target" onClick={() => navigate("/smart-suggestions")}
              aria-label="Open Smart Insights" />
            <div className="fk-dash-suggestion-icon">
              <Sparkles
                size={23}
                fill="currentColor"
              />
            </div>

            <div className="fk-dash-suggestion-text">
              <h3>Your weekly family summary</h3>
              <p>Check for missing records, mismatched details and duplicates.</p>
            </div>

            <ChevronRight
              size={22}
              className="fk-dash-suggestion-arrow"
            />
          </div>
        </section>


      </div>

      {/* =========================================
          FIXED BOTTOM NAVIGATION
         ========================================= */}

      <FamilyBottomNav active="home" />

      {/* LIVE CALENDAR POPUP */}
      {calendarOpen && (
        <FamilyCalendar
          items={calendarEvents}
          documents={dueDocs}
          status={[upcomingStatus, dueStatus].filter(Boolean).join(" ")}
          onOpen={openScheduled}
          onOpenSchedules={(day) => navigate("/schedules", { state: { day } })}
          onAddEvent={(eventDate) => navigate("/events", { state: { createEvent: true, eventDate } })}
          onClose={() => setCalendarOpen(false)}
        />
      )}
    </div>
  );
}
