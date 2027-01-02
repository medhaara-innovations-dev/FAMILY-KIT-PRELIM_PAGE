import FamilyInvitationPage from "./FamilyInvitationPage.jsx";
import NotificationSettings from "./NotificationSettings.jsx";
import InstalledPinGate from "./auth/InstalledPinGate.jsx";
import InstalledAppLaunch, { isInstalledFamilyKit } from "./InstalledAppLaunch.jsx";

import { lazy, StrictMode, Suspense, useEffect } from "react";
import { restorePushOnLogin } from "./api/pushApi.js";
import { clearFamilyKitSession, getStoredSessionSubject, startSessionRefresh } from "./auth/sessionManager.js";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import App from "./App.jsx";
import SignupPage from "./auth/SignupPage.jsx";
import LoginPage from "./auth/LoginPage.jsx";
import ForgotPinPage from "./auth/ForgotPinPage.jsx";
import ResetPinPage from "./auth/ResetPinPage.jsx";
import InactivityLock from "./auth/InactivityLock.jsx";
import MyFamilyPage from "./MyFamilyPage.jsx";
import FamilyMembersPage from "./FamilyMembersPage.jsx";
import AddFamilyMemberPage from "./AddFamilyMemberPage.jsx";
import SharedDependentProfile from "./SharedDependentProfile.jsx";
import FamilyMemberProfile from "./FamilyMemberProfile.jsx";
import MyProfile from "./MyProfile.jsx";
import HelpSupportPage from "./HelpSupportPage.jsx";
import CategoriesPage from "./CategoriesPage.jsx";
import NomineesPage from "./NomineesPage.jsx";
import DocumentScannerPage from "./DocumentScannerPage.jsx";
import EventsCalendarPage from "./EventsCalendarPage.jsx";
import SchedulesPage from "./SchedulesPage.jsx";
import HomeItemsPage from "./HomeItemsPage.jsx";
import DiaryPage from "./DiaryPage.jsx";
import DiaryEditorPage from "./DiaryEditorPage.jsx";
import NotesPage from "./NotesPage.jsx";
import NotesViewPage from "./NotesViewPage.jsx";
import NotesEditorPage from "./NotesEditorPage.jsx";
import SearchPage from "./SearchPage.jsx";
import VoiceSearchPage from "./VoiceSearchPage.jsx";
import SmartSuggestionsPage from "./SmartSuggestionsPage.jsx";
import NotificationsPage from "./NotificationsPage.jsx";
import { AccessPermissionsPage } from "./components/AccessPermissionsPanel.jsx";
import AppUpdatePrompt from "./components/AppUpdatePrompt.jsx";
import ReferFamilyPage, { ReferFamilyHistoryPage } from "./ReferFamilyPage.jsx";

// Important Contacts integration
import ImportantContactsPage from "./ImportantContactsPage.jsx";

import "./App.css";
import "./AppScreenBackground.css";
import "./components/GlassHeader.css";
import "./responsive.css";

const launchUrl = new URL(window.location.href);
if (launchUrl.searchParams.has("_fk_update")) {
  // An accepted update loads the canonical HTML, then restores the original in-app route.
  if (launchUrl.pathname === "/" || launchUrl.pathname === "/index.html") {
    try {
      const saved = sessionStorage.getItem("familykit_update_return_path");
      sessionStorage.removeItem("familykit_update_return_path");
      const target = saved && new URL(saved, window.location.origin);
      if (target && target.origin === window.location.origin && target.pathname !== "/index.html") {
        window.history.replaceState(window.history.state, "", target);
      } else {
        launchUrl.searchParams.delete("_fk_update");
        if (launchUrl.pathname === "/index.html") launchUrl.pathname = "/";
        window.history.replaceState(window.history.state, "", launchUrl);
      }
    } catch { window.history.replaceState(window.history.state, "", "/"); }
  } else {
    launchUrl.searchParams.delete("_fk_update");
    window.history.replaceState(window.history.state, "", launchUrl);
  }
}

import PinPassDialog from "./components/PinPassDialog.jsx";
const CardWalletPage = lazy(() => import("./vault/CardWalletPage.jsx"));
const PasswordsPage = lazy(() => import("./vault/PasswordsPage.jsx"));
const ShareKycPage = lazy(() => import("./ShareKycPage.jsx"));
const BudgetPage = lazy(() => import("./budget/BudgetPage.jsx"));
const AddExpensePage = lazy(() => import("./budget/AddExpensePage.jsx"));
const BudgetExpensesPage = lazy(() => import("./budget/BudgetExpensesPage.jsx"));
const BudgetAccessPage = lazy(() => import("./budget/BudgetAccessPage.jsx"));
const EmergencyAccessPage = lazy(() => import("./vault/EmergencyAccessPage.jsx"));
const LegalPage = lazy(() => import("./legal/LegalPage.jsx"));
const LandingNavPreview = import.meta.env.DEV ? lazy(() => import("./LandingNavPreview.jsx")) : null;

function PushSession() {
  useLocation();
  const user = getStoredSessionSubject();
  useEffect(() => {
    if (!user) return;
    const restore = () => restorePushOnLogin()?.catch(() => {});
    restore();
    window.addEventListener("online", restore);
    return () => window.removeEventListener("online", restore);
  }, [user]);
  return null;
}

function SessionRefresh() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (["/", "/login", "/signup", "/forgot-pin", "/reset-pin"].includes(pathname) || pathname.startsWith("/legal/")) return;
    return startSessionRefresh(() => {
      clearFamilyKitSession();
      navigate("/login", { replace: true });
    });
  }, [pathname, navigate]);
  return null;
}

function LandingRoute() {
  const [params] = useSearchParams();
  const { state } = useLocation();
  if (params.get("invite") === "1") return <FamilyInvitationPage />;
  if (LandingNavPreview && params.get("preview") === "landing-nav") {
    return <Suspense fallback={null}><LandingNavPreview /></Suspense>;
  }
  if (isInstalledFamilyKit()) return <InstalledAppLaunch fromSignOut={state?.fromSignOut} />;
  return <App />;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <AppUpdatePrompt />
      <InstalledPinGate>
      <SessionRefresh />
      <PushSession />
      <Routes>
        <Route path="/" element={<LandingRoute />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/legal/:policyId" element={<Suspense fallback={null}><LegalPage /></Suspense>} />
        <Route path="/forgot-pin" element={<ForgotPinPage />} />
        <Route path="/reset-pin" element={<ResetPinPage />} />
        <Route path="/my-family" element={<MyFamilyPage />} />
        <Route path="/invite" element={<FamilyInvitationPage />} />
        <Route path="/family" element={<FamilyMembersPage />} />
        <Route path="/family/add" element={<AddFamilyMemberPage />} />
        <Route path="/family/profile" element={<FamilyMemberProfile />} />
        <Route path="/family/share-kyc" element={<Suspense fallback={null}><ShareKycPage /></Suspense>} />
        <Route path="/family/shared" element={<SharedDependentProfile />} />
        <Route path="/family/shared/:memberId" element={<SharedDependentProfile />} />
        <Route path="/family/:memberId" element={<FamilyMemberProfile />} />
        <Route path="/my-profile" element={<MyProfile />} />
        <Route path="/access-permissions" element={<AccessPermissionsPage />} />
        <Route path="/access-permissions/budget" element={<Suspense fallback={null}><BudgetAccessPage /></Suspense>} />
        <Route path="/budget" element={<Suspense fallback={null}><BudgetPage /></Suspense>} />
        <Route path="/budget/add" element={<Suspense fallback={null}><AddExpensePage /></Suspense>} />
        <Route path="/budget/expenses" element={<Suspense fallback={null}><BudgetExpensesPage /></Suspense>} />
        <Route path="/cards" element={<Suspense fallback={null}><CardWalletPage /></Suspense>} />
        <Route path="/passwords" element={<Suspense fallback={null}><PasswordsPage /></Suspense>} />
        <Route path="/emergency-access" element={<Suspense fallback={null}><EmergencyAccessPage /></Suspense>} />
        <Route path="/refer-family" element={<ReferFamilyPage />} />
        <Route path="/refer-family/history" element={<ReferFamilyHistoryPage />} />
        <Route path="/help-support" element={<HelpSupportPage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/nominees" element={<NomineesPage />} />
        <Route path="/documents" element={<CategoriesPage />} />
        <Route path="/documents/scanner" element={<DocumentScannerPage />} />
        <Route path="/events" element={<EventsCalendarPage />} />
        <Route path="/schedules" element={<SchedulesPage />} />
        <Route path="/due-soon" element={<HomeItemsPage />} />
        <Route path="/diary" element={<DiaryPage />} />
        <Route path="/diary/new" element={<DiaryEditorPage />} />
        <Route path="/diary/entry" element={<DiaryEditorPage />} />
        <Route path="/diary/entry/edit" element={<DiaryEditorPage />} />
        <Route path="/diary/:entryId" element={<DiaryEditorPage />} />
        <Route path="/diary/:entryId/edit" element={<DiaryEditorPage />} />
        <Route path="/notes" element={<NotesPage />} />
        <Route path="/notes/new" element={<NotesEditorPage />} />
        <Route path="/notes/details" element={<Navigate to="/notes" replace />} />
        <Route path="/notes/record" element={<NotesViewPage />} />
        <Route path="/notes/record/edit" element={<NotesEditorPage />} />
        <Route path="/notes/:noteId/edit" element={<NotesEditorPage />} />
        <Route path="/notes/:noteId" element={<NotesViewPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/search/voice" element={<VoiceSearchPage />} />
        <Route path="/smart-suggestions" element={<SmartSuggestionsPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/notification-settings" element={<NotificationSettings />} />

        {/* Important Contacts */}
        <Route
          path="/important-contacts"
          element={<ImportantContactsPage />}
        />
        <Route path="*" element={<main className="fk-route-unavailable"><h1>Page unavailable</h1>
          <p>This page may have moved. Return to FamilyKit to continue.</p>
          <Link to={getStoredSessionSubject() ? "/my-family" : "/"}>Return to FamilyKit</Link></main>} />
      </Routes>
      <InactivityLock />
      <PinPassDialog />
      </InstalledPinGate>
    </BrowserRouter>
  </StrictMode>
);
