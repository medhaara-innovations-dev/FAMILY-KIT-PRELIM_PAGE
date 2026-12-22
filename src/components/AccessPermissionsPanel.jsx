import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, Eye, Info, Share2, UserRound, UsersRound } from "lucide-react";
import { CONNECTED_PROFILE_ID, connectionsEnabled, dependentProfileAction, familyConnection } from "../api/familyConnectionsApi.js";
import { getFamilyMembers } from "../api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { getFamilyKitProfile } from "../auth/authService.js";
import { getValidAccessToken } from "../auth/sessionManager.js";
import { familyRelationshipLabel } from "../familyMemberOptions.js";
import { categories, documentCategoryAppearance, documentSection, documentSections } from "../CategoriesPage.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { getBirthDetails } from "./MobileProfileDetails.jsx";
import ConnectedProfileSharing from "./ConnectedProfileSharing.jsx";
import { isInvoiceOrReceipt, isWarranty } from "./HouseholdWarrantyCards.jsx";
import useDocuments from "./useDocuments.js";
import { accessChanged, accessLabel, actions, savedAccess, setAction, toggleFiles } from "./documentAccess.js";
import "./AccessPermissionsPanel.css";
import "./AccessPermissionsDetail.css";

const groups = [
  ["Personal", ["Documents", "Education", "Health & Reports"]],
  ["Financial", ["Bills & Renewals", "Finance", "Insurance"]],
  ["Assets & Legal", ["Legal", "Nominees", "Property", "Vehicles", "Warranties"]],
];
const labels = {
  "Health & Reports": "Health & Medical", "Education & Career": "Education & Work",
  "Bills & Warranties": "Invoices & Warranties", "Property & Home": "Property",
  "Health & Records": "Medical", "Legal & Family": "Legal", "Vehicle & Travel": "Vehicles & Trips",
};
const levels = [
  ["view", Eye, "View", "Can view details"],
  ["download", Download, "Download", "Can save details"],
  ["share", Share2, "Share", "Can share details"],
];
const permissions = (memberId, signal) => dependentProfileAction("permissions", { memberId }, signal);

function Member({ member }) {
  const age = getBirthDetails(member.dateOfBirth)?.age;
  return <>
    <ProfileAvatar className="fk-access-avatar" name={member.name} memberId={member.memberId}
      connectedPhotoUrl={member.photoUrl}>
      <UserRound aria-hidden="true" size="76%" fill="currentColor" strokeWidth={1} />
    </ProfileAvatar>
    <span className="fk-access-identity">
      <strong>{member.name}</strong>
      <small><span>{familyRelationshipLabel(member) || "Family member"}</span>
        {age != null && <>Age: {age}</>}</small>
    </span>
  </>;
}

function Switch({ label, value, disabled, onClick }) {
  return <button type="button" role="checkbox" aria-label={label} aria-checked={value}
    className="fk-access-switch" disabled={disabled} onClick={onClick}><span /></button>;
}

function MemberAccess({ member, ownerId, documentsOpen, openDocuments, grant, files, unavailable, onSaved }) {
  const self = member.memberId === SELF_PROFILE_ID;
  const connected = member.memberId === CONNECTED_PROFILE_ID;
  const { documents, error } = useDocuments(connected && Boolean(grant), true);
  const saved = connected ? savedAccess(grant, files) : {};
  const [draft, setDraft] = useState(saved);
  const [defaults, setDefaults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [info, setInfo] = useState(false);
  const [profile, setProfile] = useState(false);
  const ids = files.map(file => file.id);
  const selected = Object.values(draft);
  const selectedLevels = selected.length
    ? actions.filter(action => selected.every(level => level.includes(action))) : defaults;
  const changed = accessChanged(saved, draft);
  const metadata = new Map((documents || []).filter(doc => !doc.sharedSource && !doc.reviewPending)
    .map(doc => [(doc.scanStatus ? "scan:" : "upload:") + doc.documentId, doc]));
  const bySection = new Map(documentSections.map(([name]) => [name, []]));
  for (const id of ids) {
    if (metadata.has(id)) bySection.get(documentSection(metadata.get(id))).push(id);
  }

  let reason = "";
  if (self) reason = "You already have full access to your records.";
  else if (!connectionsEnabled) reason = "Family connections are unavailable in this build.";
  else if (!connected) reason = "Connect this family member’s account to share your records.";
  else if (unavailable || error || !grant) reason = "Access settings are unavailable. Please reopen this page.";
  else if (grant.documentAccess === "future" && ["view", "edit"].includes(grant.profileAccess)) reason = "This profile shares all current and future documents. Use its profile access settings to change that permission.";
  else if (!documents) reason = "Loading documents…";
  else if (!ids.length) reason = "There are no documents to share yet.";
  else if (ids.some(id => !metadata.has(id))) reason = "Your documents changed. Reopen access settings to refresh.";
  const disabled = Boolean(reason) || busy;

  function changeFiles(scope) {
    setMessage("");
    setDefaults(selectedLevels);
    setDraft(toggleFiles(draft, scope, selectedLevels));
  }

  function changeLevel(action) {
    setMessage("");
    const enabled = !selectedLevels.includes(action);
    setDefaults(actions.filter(key => key === action ? enabled : selectedLevels.includes(key)));
    setDraft(setAction(draft, action, enabled));
  }

  async function save() {
    if (disabled || !changed) return;
    const documentIds = Object.keys(draft);
    if (documentIds.length > 200) return setMessage("Select up to 200 documents.");
    setBusy(true);
    setMessage("");
    try {
      await dependentProfileAction("grant", {
        memberId: ownerId, recipient: grant.id, relationship: grant.relationship,
        profileAccess: grant.profileAccess === "edit" ? "edit" : documentIds.length || (grant.profileAccess === "view" && ownerId !== SELF_PROFILE_ID) ? "view" : "none",
        documentAccess: documentIds.length ? "selected" : "none",
        documentIds, documentPermissions: draft, expectedRevision: grant.revision,
      });
      const updated = await permissions(ownerId);
      onSaved(updated);
      setMessage("Access changes saved.");
    } catch (failure) {
      setMessage(failure.message || "Could not confirm access. Reopen this page to check.");
    } finally {
      setBusy(false);
    }
  }

  function scopeSwitch(label, scope) {
    const count = scope.filter(id => draft[id]).length;
    const value = self || count > 0 && count === scope.length ? true : count > 0 ? "mixed" : false;
    return <Switch label={label} value={value} disabled={disabled || !scope.length}
      onClick={() => changeFiles(scope)} />;
  }

  function row(name) {
    const label = labels[name] || name;
    const { Icon, color, background } = documentsOpen ? documentCategoryAppearance(name)
      : categories.find(category => category.name === name);
    const isDocuments = name === "Documents";
    const section = documentsOpen ? name : documentSections.find(([, , theme]) => theme === name)?.[0];
    let scope = isDocuments ? ids : bySection.get(section) || [];
    if (!documentsOpen && (name === "Warranties" || name === "Bills & Renewals")) {
      scope = bySection.get("Bills & Warranties").filter(id => {
        const type = metadata.get(id).subcategory;
        return (isWarranty(type) || isInvoiceOrReceipt(type)) === (name === "Warranties");
      });
    }
    const content = <><span style={{ color, background }}><Icon size={19} aria-hidden="true" /></span>{label}</>;
    return <div key={name} className="fk-access-row">
      {isDocuments ? <button className="fk-access-label" onClick={openDocuments}>
        {content}<ChevronRight size={18} aria-hidden="true" /></button>
        : <span className="fk-access-label">{content}</span>}
      {scopeSwitch(label, scope)}
    </div>;
  }

  return <>
    <div className="fk-access-person"><Member member={member} /></div>
    <section className="fk-access-level">
      <h2>Permission Level <button aria-label="About permissions" aria-expanded={info}
        onClick={() => setInfo(!info)}><Info size={13} /></button></h2>
      <p>These permissions apply to selected documents.</p>
      {info && <div className="fk-access-info">
        View is included. Download and Share apply to all selected files. A dash means some files are selected.
        Only current documents can be shared. Empty categories and separate records such as nominees are unavailable.
        {connected && <button onClick={() => setProfile(!profile)}>Share profile details</button>}
        {profile && <ConnectedProfileSharing onClose={() => setProfile(false)} />}
      </div>}
      <div className="fk-access-choices">
        {levels.map(([key, Icon, label, hint]) => {
          const active = self || key === "view" || selectedLevels.includes(key);
          const partial = !active && selected.some(level => level.includes(key));
          return <button key={key} disabled={disabled || key === "view"}
            aria-pressed={partial ? "mixed" : active} onClick={() => changeLevel(key)}>
            <strong><Icon size={15} aria-hidden="true" />{label}</strong><small>{hint}</small>
          </button>;
        })}
      </div>
    </section>
    <section className="fk-access-scopes">
      <div className="fk-access-heading">
        <h2>{documentsOpen ? "Documents Access" : "Category Access"}</h2>
        <span>Select All {scopeSwitch("Select All", ids)}</span>
      </div>
      {documentsOpen ? documentSections.map(([name]) => row(name)) :
        groups.map(([name, items]) => <section key={name}><h3>{name}</h3>{items.map(row)}</section>)}
    </section>
    <div className="fk-access-tray">
      {(reason || message) && <p role="status">{reason || message}</p>}
      <button disabled={disabled || !changed} onClick={() => {
        setDraft(saved); setDefaults([]); setMessage("");
      }}>Discard Changes</button>
      <button disabled={disabled || !changed} onClick={save}>{busy ? "Saving…" : "Save Changes"}</button>
    </div>
  </>;
}

export function AccessPermissionsPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [family, setFamily] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const [profile, managed, { connection }] = await Promise.all([
        getValidAccessToken().then(getFamilyKitProfile), getFamilyMembers(signal),
        connectionsEnabled ? familyConnection(signal) : { connection: null },
      ]);
      if (signal.aborted) return;
      const self = { memberId: SELF_PROFILE_ID, name: profile.yourName || "Me",
        relationship: "Me", dateOfBirth: profile.dateOfBirth };
      let connected = null;
      if (connection) {
        const linked = managed.find(item => item.memberId === connection.linkedMemberId);
        connected = { ...linked, ...connection, memberId: CONNECTED_PROFILE_ID, photoUrl: connection.photoUrl || null };
      }
      const dependents = managed.filter(item => item.memberId !== connection?.linkedMemberId);
      setFamily({ name: profile.familyName?.trim() || "", self, dependents, connected });
    }
    load().catch(() => { if (!signal.aborted) setError("Unable to load family members. Please try again."); });
    return () => controller.abort();
  }, []);

  const members = family ? [family.self, ...family.dependents, ...(family.connected ? [family.connected] : [])] : [];
  const owner = members.find(item => item.memberId === state?.ownerId);
  const ownerId = owner?.memberId === CONNECTED_PROFILE_ID ? owner.linkedMemberId : owner?.memberId;
  const member = state?.recipientId === CONNECTED_PROFILE_ID && owner ? family?.connected : null;
  const access = data?.ownerId === ownerId ? data?.access : null;
  const grant = access?.recipients.find(item => item.id === CONNECTED_PROFILE_ID);
  const count = members.length;
  const documentsOpen = Boolean(state?.documents);
  const open = next => navigate("/access-permissions", { state: next });
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [state]);

  useEffect(() => {
    if (!owner || !family?.connected) return;
    const controller = new AbortController();
    setData(null);
    if (!ownerId) {
      setData({ ownerId, access: { supportsDocumentActions: true, documents: [], recipients: [{ id: CONNECTED_PROFILE_ID }] } });
      return () => controller.abort();
    }
    permissions(ownerId, controller.signal).then(result => {
      if (!controller.signal.aborted) setData({ ownerId, access: result });
    }).catch(() => {
      if (!controller.signal.aborted) setData({ ownerId, access: null });
    });
    return () => controller.abort();
  }, [owner?.memberId, ownerId, family?.connected]);

  function ownerGroup(title, items) {
    return <section className="fk-access-owner-group">
      <div className="fk-access-heading"><h2>{title}</h2><small>{items.length}</small></div>
      {items.length ? items.map(item => <button type="button" className="fk-access-person" key={item.memberId}
        onClick={() => open({ ownerId: item.memberId })}><Member member={item} /><ChevronRight size={18} aria-hidden="true" /></button>)
        : <p className="fk-access-empty-group">No {title.toLowerCase()} yet.</p>}
    </section>;
  }
  return <main className="fk-access-page">
    <div className={member ? "fk-access-panel fk-access-detail" : "fk-access-panel"}>
      <header>
        <button aria-label="Back" onClick={() => member || window.history.state?.idx
          ? navigate(-1) : navigate("/my-profile", { replace: true })}><ChevronLeft size={18} /></button>
        <h1>{member ? member.name + "’s Access" : "Access & permissions"}</h1>
        <p>{member ? `Select the categories of ${owner.memberId === SELF_PROFILE_ID ? "your" : owner.name + "’s"} documents you’d like to share with ${member.name}.`
          : owner ? "Who would you like to share these documents with?" : "Whose documents would you like to share?"}</p>
      </header>
      {error ? <p role="alert">{error}</p> : !family ? <p role="status">Loading family members…</p> :
        member ? data?.ownerId !== ownerId || !data ? <p role="status">Loading access settings…</p> :
          <MemberAccess key={`${ownerId}:${member.memberId}`} member={member} ownerId={ownerId} documentsOpen={documentsOpen}
          openDocuments={() => open({ ...state, documents: true })} grant={grant} files={access?.documents || []}
          unavailable={!access?.supportsDocumentActions} onSaved={result => setData({ ownerId, access: result })} /> : owner ?
        <div className="fk-access-list">
          <div className="fk-access-heading"><h2>Selected document profile</h2></div>
          <div className="fk-access-person"><Member member={owner} /></div>
          <div className="fk-access-heading"><h2>Connected Family Profiles</h2></div>
          {family.connected ? <button type="button" className="fk-access-person" onClick={() => open({ ownerId: owner.memberId, recipientId: CONNECTED_PROFILE_ID })}>
            <Member member={family.connected} />
            {grant && <span className="fk-access-status" data-status={accessLabel(grant, access.documents)}>{accessLabel(grant, access.documents)}</span>}
            <ChevronRight size={18} aria-hidden="true" />
          </button> : <><p>No family members connected yet.</p><button type="button" className="fk-access-person" onClick={() => navigate("/family?view=list", { state: { openFamilyInvitation: true } })}>Connect family member <ChevronRight size={18} /></button></>}
        </div> : <>
          <button className="fk-access-family" onClick={() => navigate("/family?view=list")}>
            <span className="fk-access-avatar"><UsersRound size={27} fill="currentColor" strokeWidth={1} /></span>
            <span className="fk-access-identity">
              <strong>{family.name ? family.name.replace(/\s+family$/i, "") + " Family" : "My Family"}</strong>
              <small>{count} {count === 1 ? "Member" : "Members"}</small>
            </span>
            <ChevronRight size={19} aria-hidden="true" />
          </button>
          <div className="fk-access-list">
            {ownerGroup("My Profile", [family.self])}
            {ownerGroup("Dependent Family Profiles", family.dependents)}
            {ownerGroup("Connected Family Profiles", family.connected ? [family.connected] : [])}
          </div>
        </>}
    </div>
  </main>;
}
