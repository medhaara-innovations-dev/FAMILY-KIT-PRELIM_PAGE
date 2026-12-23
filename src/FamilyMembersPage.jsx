import FamilyInvitationForm from "./components/FamilyInvitationForm.jsx";
import { CONNECTED_PROFILE_ID, connectionsEnabled, familyConnection, linkConnectionProfile, listSharedDependents } from "./api/familyConnectionsApi.js";
import { sameNameSpelling } from "./components/documentNameMatching.mjs";
import { CircleCheck, List, Send, TreeDeciduous } from "lucide-react";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import {
  ChevronLeft,
  Plus,
  ChevronRight,
  Phone,
  RefreshCw,
  UserRoundPlus,
  Link2,
  X,
} from "lucide-react";
import { WhatsAppLogo } from "./components/ReferenceIcons.jsx";

import { getFamilyMembers } from "./api/familyMembersApi.js";
import { getFamilyKitProfile } from "./auth/authService.js";
import {
  getStoredAccessToken,
  getStoredRefreshToken,
  getValidAccessToken,
} from "./auth/sessionManager.js";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import ProfileAvatar from "./components/ProfileAvatar.jsx";
import FamilyTree from "./components/FamilyTree.jsx";
import useFamilyTreeStatus from "./components/useFamilyTreeStatus.js";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import { getWhatsAppUrl } from "./components/whatsAppUrl.js";
import { familyRelationshipLabel } from "./familyMemberOptions.js";

import "./FamilyMembersPage.css";

export default function FamilyMembersPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const familyView = searchParams.get("view") === "list" ? "list" : "tree";

  const [primaryUser, setPrimaryUser] = useState(null);
  const treeStatus = useFamilyTreeStatus(primaryUser ? SELF_PROFILE_ID : null);
  const [familyName, setFamilyName] = useState("");
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const actionsDialog = useRef(null);
  const [linkReady, setLinkReady] = useState(false);
  const [showInviteInfo, setShowInviteInfo] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [dependentError, setDependentError] = useState("");
  const [dependentProfiles, setDependentProfiles] = useState([]);
  const [connectionState, setConnectionState] = useState(null);
  useEffect(() => {
    if (!state?.openFamilyInvitation) return;
    setShowInviteInfo(true);
    if (actionsDialog.current && !actionsDialog.current.open) actionsDialog.current.showModal();
    navigate("/family", { replace: true, state: null });
  }, [state, navigate]);
  const refreshConnection = useCallback(() => {
    if (!connectionsEnabled) return;
    familyConnection().then(setConnectionState).catch(() => setConnectionState(null));
    listSharedDependents().then((members) => {
      setDependentProfiles(members);
      setDependentError("");
    }).catch(() => setDependentError("Unable to load shared family profiles. Try refreshing."));
  }, []);
  useEffect(() => {
    if (!connectionsEnabled) return;
    refreshConnection();
    const timer = window.setInterval(refreshConnection, 30000);
    window.addEventListener("focus", refreshConnection);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshConnection);
    };
  }, [refreshConnection]);

  // =====================================================
  // LOAD REGISTERED USER + FAMILY MEMBERS
  // =====================================================

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      if (!getStoredAccessToken() && !getStoredRefreshToken()) {
        navigate("/login", { replace: true });
        return;
      }

      const accessToken = await getValidAccessToken();

      const [profileResult, familyResult] =
        await Promise.allSettled([
          getFamilyKitProfile(accessToken),
          getFamilyMembers(),
        ]);

      // PRIMARY USER: NAME ENTERED DURING SIGNUP

      if (profileResult.status === "fulfilled") {
        const profile = profileResult.value;

        const registeredFamilyName =
          typeof profile?.familyName === "string"
            ? profile.familyName.trim()
            : "";

        setFamilyName(registeredFamilyName);

        const registeredName =
          typeof profile?.yourName === "string"
            ? profile.yourName.trim()
            : "";

        if (registeredName) {
          setPrimaryUser({
            memberId: SELF_PROFILE_ID,
            name: registeredName,
            relationship: "Me",
          });
        } else {
          setPrimaryUser(null);
          setError(
            "Your registered name could not be retrieved."
          );
        }
      } else {
        setPrimaryUser(null);
        setFamilyName("");
        setError(
          "Unable to load your registered profile."
        );
      }

      // ADDITIONAL MEMBERS: DYNAMODB

      if (familyResult.status === "fulfilled") {
        const familyData = familyResult.value;

        setMembers(
          Array.isArray(familyData) ? familyData : []
        );
      } else {
        setMembers([]);

        setError((previous) =>
          [
            previous,
            "Unable to load additional family members.",
          ]
            .filter(Boolean)
            .join(" ")
        );
      }
    } catch (err) {
      setError(
        err.message || "Unable to load family members."
      );
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  // =====================================================
  // NAVIGATION
  // =====================================================

  const openAddMember = () => {
    navigate("/family/add", { state: { returnToLauncher: true } });
  };

  function openFamilyActions() {
    // An existing invitation belongs on the invitation form directly. The
    // two-choice launcher remains for creating a new dependent profile or a
    // fresh invitation.
    setShowInviteInfo(Boolean(connectionState?.invitation?.shared));
    actionsDialog.current?.showModal();
  }

  function setFamilyView(view) {
    const next = new URLSearchParams(searchParams);
    if (view === "list") next.set("view", "list");
    else next.delete("view");
    setSearchParams(next, { replace: true, state });
  }

  const openMember = (memberId) => navigate(`/family/profile?memberId=${encodeURIComponent(memberId)}`, { state: { familyView } });
  const openOwnProfile = () => navigate("/my-profile", { state: { fromFamily: true, familyView } });
  const openSharedMember = (memberId) => navigate(`/family/shared?memberId=${encodeURIComponent(memberId)}`, { state: { familyView } });

  // =====================================================
  // PHONE
  // =====================================================

  const openPhone = (event, mobile) => {
    event.stopPropagation();

    if (!mobile) return;

    window.location.href = `tel:${mobile}`;
  };

  // =====================================================
  // WHATSAPP
  // =====================================================

  const openWhatsApp = (event, mobile) => {
    event.stopPropagation();

    if (!mobile) return;

    const whatsappUrl = getWhatsAppUrl(mobile);
    if (!whatsappUrl) return;

    window.open(
      whatsappUrl,
      "_blank",
      "noopener,noreferrer"
    );
  };

  // =====================================================
  // TOTAL MEMBERS
  // =====================================================

  const visibleManagedMembers = members.filter(
    (member) => member.memberId !== connectionState?.connection?.linkedMemberId
  );
  const connectedMember = connectionState?.connection;
  const linkCandidates = connectedMember && !connectedMember.linkedMemberId
    ? members.filter(member => sameNameSpelling(member.name, connectedMember.name))
    : [];

  function renderContactActions({ mobile, name }) {
    if (!mobile) return null;
    return <div className="fk-family-contact-actions">
      <button type="button" onClick={(event) => openPhone(event, mobile)} aria-label={`Call ${name}`}>
        <Phone size={18} aria-hidden="true" />
      </button>
      <button type="button" className="fk-family-whatsapp" onClick={(event) => openWhatsApp(event, mobile)}
        aria-label={`WhatsApp ${name}`}><WhatsAppLogo size={18} aria-hidden="true" /></button>
    </div>;
  }

  const totalMembers =
    visibleManagedMembers.length + dependentProfiles.length + (primaryUser ? 1 : 0) + (connectionState?.connection ? 1 : 0);

  // =====================================================
  // UI
  // =====================================================

  return (
    <div className="fk-family-page">
      {/* HEADER — existing navigation and refresh behavior preserved */}
      <header className="fk-family-header fk-glass-header">
        <div className="fk-family-header-left">
          <button type="button" className="fk-family-icon-button fk-family-back"
            onClick={() => navigate("/my-family")} aria-label="Back to dashboard">
            <ChevronLeft size={22} />
          </button>
          <h1>My Family</h1>
        </div>
        <div className="fk-family-header-right">
          <button type="button" className="fk-family-icon-button fk-family-refresh"
            onClick={() => { loadMembers(); refreshConnection(); }} aria-label="Refresh family members">
            <RefreshCw size={19} />
          </button>
          <button type="button" className="fk-family-icon-button fk-family-header-add"
            onClick={openFamilyActions} aria-label="Add or invite a family member" aria-haspopup="dialog">
            <UserRoundPlus size={21} />
          </button>
        </div>
      </header>

      <dialog onClose={() => { setShowInviteInfo(false); setLinkReady(false); }} ref={actionsDialog} className={`fk-family-actions-dialog fk-family-add-dialog${showInviteInfo ? " fk-family-invite-dialog" : ""}${linkReady ? " fk-link-ready" : ""}`} aria-labelledby="fk-family-actions-title">
        <header>
          {showInviteInfo && <Link2 size={32} aria-hidden="true" />}
          <h2 id="fk-family-actions-title">{linkReady ? "Invitation Link" : showInviteInfo ? "Invite Family Member" : "Add to My Family"}</h2>
          <p>{linkReady ? "Share this link to invite someone to your family." : showInviteInfo ? "Connect existing account to your family" : "Select your preference"}</p>
          <button type="button" onClick={() => actionsDialog.current?.close()} aria-label="Close"><X size={20} /></button>
        </header>
        {!showInviteInfo && <><button type="button" className="fk-family-action-choice" onClick={() => {
          actionsDialog.current?.close();
          openAddMember();
        }}>
          <UserRoundPlus size={36} strokeWidth={1.8} aria-hidden="true" />
          <span><strong>Add Family Member</strong><small>Create a profile you manage.</small></span>
        </button>
        <button type="button" className="fk-family-action-choice" onClick={() => setShowInviteInfo((shown) => !shown)}
          aria-expanded={showInviteInfo} aria-controls="fk-family-invite-info">
          <Link2 size={36} strokeWidth={1.8} aria-hidden="true" />
          <span><strong>Invite Family Member</strong><small>Connect existing account to your family.</small></span>
        </button></>}
        {showInviteInfo && (connectionsEnabled
          ? <FamilyInvitationForm onLinkReady={() => setLinkReady(true)} onCancelled={() => actionsDialog.current?.close()} canInvite={connectionState?.canInvite} existingInvitation={connectionState?.invitation} onChange={refreshConnection} />
          : <p id="fk-family-invite-info">Invitations are currently unavailable.</p>)}
      </dialog>

      {/* MAIN */}

      <main className="fk-family-main">
        {/* SUMMARY */}

        <section className="fk-family-summary">

          <h2>
            {familyName
              ? `${familyName} Family`
              : "My Family"}
          </h2>

          <p>
            {loading
              ? "Loading family members..."
              : `${totalMembers} family ${
                  totalMembers === 1
                    ? "member"
                    : "members"
                }`}
          </p>
        </section>

        <div className="fk-family-view-switch" role="group" aria-label="Family view">
          <button type="button" aria-pressed={familyView === "tree"} onClick={() => setFamilyView("tree")}>
            <TreeDeciduous size={17} aria-hidden="true" /> Tree
          </button>
          <button type="button" aria-pressed={familyView === "list"} onClick={() => setFamilyView("list")}>
            <List size={17} aria-hidden="true" /> List
          </button>
        </div>

        {state?.memberAdded && (
          <p className="fk-family-state" role="status">
            {state.photoUploadFailed
              ? "Family member added. The photo couldn’t be uploaded. You can add it from their profile."
              : "Family member added successfully."}
          </p>
        )}

        {/* LOADING */}

        {loading ? (
          <div
            className="fk-family-state"
            role="status"
          >
            Loading your family...
          </div>
        ) : (
          <>
            {/* ERROR */}

            {error && (
              <div
                className="fk-family-state"
                role="alert"
              >
                <p>{error}</p>

                <button
                  type="button"
                  onClick={loadMembers}
                >
                  Try Again
                </button>
              </div>
            )}

            {/* FAMILY TREE */}

            {familyView === "tree" && primaryUser && <FamilyTree status={treeStatus} owner={{ id: SELF_PROFILE_ID, memberId: SELF_PROFILE_ID,
              attentionMemberId: SELF_PROFILE_ID, name: primaryUser.name, relationship: "Me", onOpen: openOwnProfile }}
              members={[
                ...(connectedMember ? [{ id: CONNECTED_PROFILE_ID, name: connectedMember.name,
                  attentionMemberId: connectedMember.linkedMemberId, relationship: familyRelationshipLabel(connectedMember),
                  onOpen: () => openMember(connectedMember.linkedMemberId || CONNECTED_PROFILE_ID),
                  connectedPhotoUrl: connectedMember.photoUrl || null }] : []),
                ...dependentProfiles.map((dependent) => ({
                  id: `shared-${dependent.memberId}`, name: dependent.name,
                  onOpen: () => openSharedMember(dependent.memberId),
                  relationship: familyRelationshipLabel(dependent), connectedPhotoUrl: dependent.photoUrl || null,
                })),
                ...visibleManagedMembers.map((member) => ({
                  id: member.memberId, memberId: member.memberId, name: member.name,
                  onOpen: () => openMember(member.memberId),
                  attentionMemberId: member.memberId, relationship: familyRelationshipLabel(member),
                })),
              ]} />}

            {/* FAMILY MEMBERS */}

            {familyView === "list" && <section className="fk-family-list-section">
              <div className="fk-family-list-heading">
                <h3>Family members</h3>
                <button type="button" onClick={() =>
                  document.getElementById("fk-family-member-list")?.scrollIntoView({ behavior: "smooth", block: "start" })
                } className="fk-family-view-all">View all</button>
              </div>

              {dependentError && <p role="alert">{dependentError}</p>}
              <div className="fk-family-list" id="fk-family-member-list">
                {/* PRIMARY REGISTERED USER */}

                {primaryUser && (
                  <article className="fk-family-member-card" key="primary-user">
                    <button type="button" className="fk-family-member-details"
                      onClick={openOwnProfile} aria-label="Open my profile">
                      <ProfileAvatar memberId={SELF_PROFILE_ID} name={primaryUser.name}
                        className="fk-family-avatar">
                        {primaryUser.name.charAt(0).toUpperCase()}
                      </ProfileAvatar>
                      <span className="fk-family-member-info">
                        <strong>{primaryUser.name}</strong>
                        <small>Me</small>
                      </span>
                      <ChevronRight className="fk-family-chevron" size={20} />
                    </button>
                  </article>
                )}

                {connectedMember && (
                  <article className="fk-family-member-card">
                    <button type="button" className="fk-family-member-details"
                      onClick={() => openMember(connectionState.connection.linkedMemberId || CONNECTED_PROFILE_ID)} aria-label={`Open ${connectionState.connection.name} profile`}>
                      <ProfileAvatar connectedPhotoUrl={connectionState.connection.photoUrl || null}
                        name={connectionState.connection.name} className="fk-family-avatar" />
                      <span className="fk-family-member-info">
                        <strong>{connectionState.connection.name}</strong>
                        <small>{connectionState.connection.relationship}</small>
                        <small className="fk-family-status fk-family-status--connected">
                          <CircleCheck size={14} aria-hidden="true" /> Securely connected
                        </small>
                      </span>
                    </button>
                    <div className="fk-family-member-trailing">
                      {renderContactActions(connectedMember)}
                      <button type="button" className="fk-family-chevron-button"
                        onClick={() => openMember(connectedMember.linkedMemberId || CONNECTED_PROFILE_ID)}
                        aria-label={`Open ${connectedMember.name} profile`}>
                        <ChevronRight size={20} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                )}
                {connectionState?.invitation?.shared && (
                  <article className="fk-family-member-card">
                    <div className="fk-family-member-details">
                      <span className="fk-family-avatar"><Send size={18} aria-hidden="true" /></span>
                      <span className="fk-family-member-info">
                        <strong>{connectionState.invitation.relationship}</strong>
                        <small className="fk-family-status fk-family-status--pending">
                          <Send size={14} aria-hidden="true" /> Invitation sent
                        </small>
                      </span>
                    </div>
                  </article>
                )}

                {dependentProfiles.map((dependent) => (
                  <article className="fk-family-member-card" key={`shared-${dependent.memberId}`}>
                    <button type="button" className="fk-family-member-details"
                      onClick={() => openSharedMember(dependent.memberId)}
                      aria-label={`Open shared profile for ${dependent.name}`}>
                      <ProfileAvatar connectedPhotoUrl={dependent.photoUrl || null}
                        name={dependent.name} className="fk-family-avatar" />
                      <span className="fk-family-member-info">
                        <strong>{dependent.name}</strong>
                        <small>{dependent.relationship}</small>
                      </span>
                    </button>
                    <div className="fk-family-member-trailing">
                      {renderContactActions(dependent)}
                      <button type="button" className="fk-family-chevron-button"
                        onClick={() => openSharedMember(dependent.memberId)}
                        aria-label={`Open ${dependent.name} profile`}>
                        <ChevronRight size={20} aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                ))}

                {/* ADDITIONAL FAMILY MEMBERS */}

                {visibleManagedMembers.map((member) => (
                  <article className="fk-family-member-card" key={member.memberId}>
                    <button type="button" className="fk-family-member-details"
                      onClick={() => openMember(member.memberId)}>
                      <ProfileAvatar memberId={member.memberId} name={member.name || ""}
                        className="fk-family-avatar">
                        {member.name?.charAt(0)?.toUpperCase() || "?"}
                      </ProfileAvatar>
                      <span className="fk-family-member-info">
                        <strong>{member.name}</strong>
                        <small>{familyRelationshipLabel(member) || "Family Member"}</small>
                      </span>
                    </button>
                    <div className="fk-family-member-trailing">
                      {renderContactActions(member)}
                      <button type="button" className="fk-family-chevron-button"
                        onClick={() => openMember(member.memberId)} aria-label={`Open ${member.name} profile`}>
                        <ChevronRight size={20} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {linkCandidates.length > 0 && (
                <form className="fk-family-invitation-controls" onSubmit={async (event) => {
                  event.preventDefault();
                  const memberId = new FormData(event.currentTarget).get("memberId");
                  if (!memberId || linkBusy || !window.confirm("Link this profile to the connected account?")) return;
                  setLinkBusy(true);
                  setLinkError("");
                  try {
                    await linkConnectionProfile(memberId);
                    refreshConnection();
                  } catch (failure) {
                    setLinkError(failure.message);
                  } finally {
                    setLinkBusy(false);
                  }
                }}>
                  <label>Link existing profile to {connectionState.connection.name}
                    <select name="memberId" defaultValue="" required>
                      <option value="">Choose a profile</option>
                      {linkCandidates.map((member) => <option key={member.memberId} value={member.memberId}>
                        {member.name} ({familyRelationshipLabel(member)})
                      </option>)}
                    </select>
                  </label>
                  <button type="submit" disabled={linkBusy}>Link existing profile</button>
                  {linkError && <p role="alert">{linkError}</p>}
                </form>
              )}

              {/* NO ADDITIONAL MEMBERS */}

              {members.length === 0 && dependentProfiles.length === 0 && !connectionState?.connection && !connectionState?.invitation?.shared && (
                <section className="fk-family-empty">
                  <h3>
                    Bring your family together
                  </h3>

                  <p>
                    Add your family members and keep
                    their important information
                    organized in one place.
                  </p>

                  <button
                    type="button"
                    className="fk-family-primary-button"
                    onClick={openAddMember}
                  >
                    <Plus size={20} />
                    Add Family Member
                  </button>
                </section>
              )}
            </section>}
          </>
        )}
      </main>

      <FamilyBottomNav />
    </div>
  );
}
