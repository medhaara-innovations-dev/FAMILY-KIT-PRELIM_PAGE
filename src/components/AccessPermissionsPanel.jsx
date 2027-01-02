import { canonicalCategoryPermissions } from "./documentCategoryLabels.mjs";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, Eye, Info, Share2, UserRound, UsersRound, Pencil, Trash2, ShieldCheck, WalletCards } from "lucide-react";
import { CONNECTED_PROFILE_ID, connectionsEnabled, dependentProfileAction, familyConnection, listSharedDependents, prepareConnectedDocumentProfile } from "../api/familyConnectionsApi.js";
import { getFamilyMembers } from "../api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { getFamilyKitProfile } from "../auth/authService.js";
import { getValidAccessToken } from "../auth/sessionManager.js";
import { familyRelationshipLabel } from "../familyMemberOptions.js";
import { categories, documentCategoryAppearance, documentSections } from "../CategoriesPage.jsx";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { getBirthDetails } from "./MobileProfileDetails.jsx";
import ConnectedProfileSharing from "./ConnectedProfileSharing.jsx";
import useDocuments from "./useDocuments.js";
import { accessChanged, actions, categoryScope, savedAccess, setAction } from "./documentAccess.js";
import "./AccessPermissionsPanel.css";
import "./AccessPermissionsDetail.css";
import { RETURN_BACK } from "./documentReturn.js";

// Permissions saved before the split covered bills through the combined Invoice & Warranties folder.
const withBillsScope = (rules) => rules["Invoice & Warranties"] && !rules["Bills & Renewals"]
  ? { ...rules, "Bills & Renewals": rules["Invoice & Warranties"] } : rules;
const groups = [
  ["Personal", ["Documents", "Education", "Health & Reports"]],
  ["Financial", ["Bills & Renewals", "Money", "Insurance"]],
  ["Assets & Legal", ["Legal", "Nominees", "Property", "Vehicles", "Warranties"]],
];
const levels = [
  ["view", Eye, "View", "Can view details"],
  ["download", Download, "Download", "Can save details"],
  ["share", Share2, "Share", "Can share details"],
  ["edit", Pencil, "Edit", "Can rename files"],
  ["delete", Trash2, "Delete", "Can remove files"],
  ["full", ShieldCheck, "Full Access", "All permissions"],
];
const permissions = (memberId, signal) => dependentProfileAction("permissions", { memberId }, signal);
const categoryKeys = [...documentSections.map(([name]) => name), "Warranties", "Nominees"];
const filingId = owner => owner.memberId === CONNECTED_PROFILE_ID ? owner.linkedMemberId : owner.memberId;
const has = (object, key) => Object.hasOwn(object, key);

export function Member({ member }) {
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

export function Switch({ label, value, disabled, onClick }) {
  return <button type="button" role="checkbox" aria-label={label} aria-checked={value}
    className="fk-access-switch" disabled={disabled} onClick={onClick}><span /></button>;
}

function ConnectedAccountSelection({ owners, documents, connected, onContinue, onConnect }) {
  const [selected, setSelected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return <>
    <section className="fk-connected-selection-summary">
      <p>Sharing records of</p>
      {owners.length > 1 && <h2>{owners.length} selected family members</h2>}
      {owners.map(owner => <div key={owner.memberId} className="fk-access-owner-summary">
        <h2>{owner.name}</h2>
        <span>{owner.memberId === SELF_PROFILE_ID ? "Self · Self Account" : `${familyRelationshipLabel(owner) || "Family member"} · ${owner.memberId === CONNECTED_PROFILE_ID ? "Connected Independent Account" : "My Dependent Profile"}`}</span>
        {documents && <p>{documents.filter(doc => !doc.sharedSource && !doc.reviewPending && doc.memberId === filingId(owner)).length} documents</p>}
      </div>)}
    </section>
    <section className="fk-connected-selection-list">
      <h2>Connected Family Accounts</h2>
      <p>Only independently managed connected accounts are shown.</p>
      {connected ? <label className="fk-access-person fk-connected-selection-card" data-selected={selected}>
        <ProfileAvatar className="fk-access-avatar" name={connected.name} memberId={connected.memberId} connectedPhotoUrl={connected.photoUrl}>
          <UserRound aria-hidden="true" size="76%" fill="currentColor" strokeWidth={1} />
        </ProfileAvatar>
        <span className="fk-access-identity"><strong>{connected.name}</strong>
          <small>{familyRelationshipLabel(connected) || "Family member"} · Connected Independent Account</small>
          <span className="fk-connected-selection-badge">Connected</span>
        </span>
        <input type="checkbox" checked={selected} aria-label={`Select ${connected.name}`} onChange={event => setSelected(event.target.checked)} />
      </label> : <div className="fk-connected-selection-empty">
        <p>No family members connected yet.</p>
        <button type="button" onClick={onConnect}>Connect family member <ChevronRight size={18} aria-hidden="true" /></button>
      </div>}
    </section>
    <div className="fk-access-selection-footer fk-connected-selection-footer">
      <span>{connected && selected ? 1 : 0} {connected && selected ? "account" : "accounts"} selected</span>
      <button type="button" disabled={!connected || !selected || busy} onClick={async () => {
        setBusy(true); setError("");
        try { await onContinue(); } catch (failure) { setError(failure.message || "Unable to prepare access settings."); }
        finally { setBusy(false); }
      }}>{busy ? "Preparing…" : "Continue"} <ChevronRight size={17} aria-hidden="true" /></button>
      {error && <p role="alert">{error}</p>}
    </div>
  </>;
}

function accessDraft(entry) {
  const grant = entry.access.recipients.find(item => item.id === CONNECTED_PROFILE_ID);
  const rules = grant.documentAccess === "future" ? Object.fromEntries(categoryKeys.map(key => [key, []])) : withBillsScope(canonicalCategoryPermissions(grant.categoryPermissions) || {});
  const available = new Set(entry.access.documents.map(file => file.id));
  return { rules, files: grant.documentAccess === "future" ? Object.fromEntries(Object.entries(grant.documentPermissions || {}).filter(([id]) => available.has(id))) : savedAccess(grant, entry.access.documents),
    excluded: (grant.excludedDocumentIds || []).filter(id => entry.access.documents.some(file => file.id === id)) };
}

function draftChanged(before, after) {
  return accessChanged(before.files, after.files) || accessChanged(before.rules, after.rules) ||
    before.excluded.length !== after.excluded.length || before.excluded.some(id => !after.excluded.includes(id));
}

function MemberAccess({ member, entries, documentsOpen, openDocuments, onSaved }) {
  const connected = member.memberId === CONNECTED_PROFILE_ID;
  const saved = Object.fromEntries(entries.map(entry => [entry.ownerId, accessDraft(entry)]));
  const [draft, setDraft] = useState(saved);
  const [defaults, setDefaults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [info, setInfo] = useState(false);
  const [profile, setProfile] = useState(false);
  const selected = Object.values(draft).flatMap(item => [...Object.values(item.rules), ...Object.values(item.files)]);
  const selectedLevels = selected.length
    ? actions.filter(action => selected.every(level => level.includes(action))) : defaults;
  const changed = entries.some(({ ownerId }) => draftChanged(saved[ownerId], draft[ownerId]));

  let reason = "";
  if (!connectionsEnabled || !connected || entries.some(entry => !entry.access.supportsDocumentActions)) reason = "Access settings are unavailable. Please reopen this page.";
  const disabled = Boolean(reason) || busy;

  function changeFiles(scope) {
    setMessage("");
    setDefaults(selectedLevels);
    const remove = entries.every(({ ownerId, access }) => scope.every(key => has(draft[ownerId].rules, key)) &&
      !access.documents.some(file => scope.includes(categoryScope(file)) && draft[ownerId].excluded.includes(file.id)));
    setDraft(Object.fromEntries(entries.map(({ ownerId, access }) => {
      const current = draft[ownerId];
      const rules = { ...current.rules };
      const files = { ...current.files };
      for (const key of scope) {
        if (remove) delete rules[key];
        else if (!has(rules, key)) rules[key] = selectedLevels;
      }
      for (const file of access.documents) if (scope.includes(categoryScope(file))) delete files[file.id];
      const excluded = current.excluded.filter(id => !access.documents.some(file => file.id === id && scope.includes(categoryScope(file))));
      return [ownerId, { rules, files, excluded }];
    })));
  }

  function changeLevel(action) {
    setMessage("");
    const enabled = action === "full" ? !actions.every(key => selectedLevels.includes(key)) : !selectedLevels.includes(action);
    const next = action === "full" ? (enabled ? actions : []) : actions.filter(key => key === action ? enabled : selectedLevels.includes(key));
    setDefaults(next);
    const update = values => action === "full" ? Object.fromEntries(Object.keys(values).map(key => [key, next])) : setAction(values, action, enabled);
    setDraft(Object.fromEntries(Object.entries(draft).map(([id, value]) => [id, { ...value, rules: update(value.rules), files: update(value.files) }])));
  }

  async function save() {
    if (disabled || !changed) return;
    if (Object.values(draft).some(value => Object.keys(value.files).length > 200)) return setMessage("Select up to 200 individual documents per profile.");
    setBusy(true);
    setMessage("");
    try {
      const updates = [];
      for (const entry of entries) {
        const { ownerId, access } = entry;
        const grant = access.recipients.find(item => item.id === CONNECTED_PROFILE_ID);
        const value = draft[ownerId];
        const documentIds = Object.keys(value.files);
        const categoryCount = Object.keys(value.rules).length;
        if (!draftChanged(saved[ownerId], value)) continue;
        updates.push({
          memberId: ownerId, recipient: grant.id, relationship: grant.relationship,
          profileAccess: grant.profileAccess === "edit" ? "edit" : categoryCount || documentIds.length || (grant.profileAccess === "view" && ownerId !== SELF_PROFILE_ID) ? "view" : "none",
          documentAccess: categoryCount ? "categories" : documentIds.length ? "selected" : "none",
          documentIds, documentPermissions: value.files, categoryPermissions: value.rules,
          excludedDocumentIds: categoryCount ? value.excluded : [], expectedRevision: grant.revision,
        });
      }
      await dependentProfileAction("grant", updates.length === 1 ? updates[0] : { grants: updates });
      const refreshed = await Promise.all(updates.map(async update => [update.memberId, await permissions(update.memberId)]));
      for (const [id, result] of refreshed) onSaved(id, result);
      setMessage("Access changes saved.");
    } catch (failure) {
      setMessage(failure.message || "Could not confirm access. Reopen this page to check.");
    } finally {
      setBusy(false);
    }
  }

  function scopeSwitch(label, scope) {
    const all = entries.every(({ ownerId, access }) => scope.every(key => has(draft[ownerId].rules, key)) &&
      !access.documents.some(file => scope.includes(categoryScope(file)) && draft[ownerId].excluded.includes(file.id)));
    const some = entries.some(({ ownerId, access }) => scope.some(key => has(draft[ownerId].rules, key)) ||
      access.documents.some(file => scope.includes(categoryScope(file)) && has(draft[ownerId].files, file.id)));
    return <Switch label={label} value={all ? true : some ? "mixed" : false} disabled={disabled || !scope.length}
      onClick={() => changeFiles(scope)} />;
  }

  function row(name) {
    const appearance = documentsOpen ? documentCategoryAppearance(name)
      : categories.find(category => category.name === name);
    const label = documentsOpen ? name : appearance?.displayLabel || name;
    // A renamed or removed category must not blank the whole page.
    if (!appearance?.Icon) return null;
    const { Icon, color, background } = appearance;
    const isDocuments = name === "Documents";
    const section = documentsOpen ? name : documentSections.find(([, , theme]) => theme === name)?.[0];
    let scope = isDocuments ? categoryKeys.filter(key => key !== "Nominees") : [section || name];
    if (section === "Invoice & Warranties") scope = [section, "Warranties"];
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
    {entries.length > 1 && <section className="fk-connected-selection-summary"><p>Sharing records of {entries.length} family members</p>
      {entries.map(entry => <p key={entry.ownerId}>{entry.owner.name} · {entry.access.documents.length} documents</p>)}</section>}
    <section className="fk-access-level">
      <h2>Permission Level <button aria-label="About permissions" aria-expanded={info}
        onClick={() => setInfo(!info)}><Info size={13} /></button></h2>
      <p>{actions.every(action => selectedLevels.includes(action)) ? "Full access" : selectedLevels.length || selected.some(level => level.length) ? "Custom permissions" : "View only"} · Applies to selected documents.</p>
      {info && <div className="fk-access-info">
        View is included. Selected categories include current and future documents. Edit allows renaming a file. Delete allows permanent removal with confirmation. A dash means partial access. Nominee records are managed separately.
        {connected && <button onClick={() => setProfile(!profile)}>Share profile details</button>}
        {profile && <ConnectedProfileSharing onClose={() => setProfile(false)} />}
      </div>}
      <div className="fk-access-choices">
        {levels.map(([key, Icon, label, hint]) => {
          const active = key === "view" || (key === "full" ? actions.every(action => selectedLevels.includes(action)) : selectedLevels.includes(key));
          const partial = !active && key !== "full" && selected.some(level => level.includes(key));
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
        <span>Select All {scopeSwitch("Select All", documentsOpen ? categoryKeys.filter(key => key !== "Nominees") : categoryKeys)}</span>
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
  const [selectedProfiles, setSelectedProfiles] = useState([]);
  const { documents: ownedDocuments, error: documentsError } = useDocuments(true, true);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const [profile, managed, { connection }, shared] = await Promise.all([
        getValidAccessToken().then(getFamilyKitProfile), getFamilyMembers(signal),
        connectionsEnabled ? familyConnection(signal) : { connection: null },
        connectionsEnabled ? listSharedDependents(signal) : [],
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
      setFamily({ name: profile.familyName?.trim() || "", self, dependents, connected, shared });
    }
    load().catch(() => { if (!signal.aborted) setError("Unable to load family members. Please try again."); });
    return () => controller.abort();
  }, []);

  const members = family ? [family.self, ...family.dependents, ...(family.connected ? [family.connected] : [])] : [];
  const ownerIds = state?.ownerIds || (state?.ownerId ? [state.ownerId] : []);
  const owners = ownerIds.map(id => members.find(item => item.memberId === id)).filter(Boolean);
  const owner = owners[0];
  const ownerKey = owners.map(filingId).join(",");
  const member = state?.recipientId === CONNECTED_PROFILE_ID && owner ? family?.connected : null;
  const rows = family ? [
    { ...family.self, accountType: "Own account" },
    ...family.dependents.map(item => ({ ...item, accountType: "Dependent Profile", accountDescription: "Managed by you" })),
    ...(family.connected ? [{ ...family.connected, accountType: "Connected account", accountDescription: "Independently managed" }] : []),
    ...family.shared.map(item => ({ ...item, memberId: `shared:${item.memberId}`, accountType: "Shared dependent", accountDescription: `Access managed by ${family.connected?.name || "a connected family member"}`, shared: true })),
  ] : [];
  const count = rows.length;
  const selectable = new Set(rows.filter(item => {
    const filingId = item.memberId === CONNECTED_PROFILE_ID ? item.linkedMemberId : item.memberId;
    return !item.shared && (Boolean(filingId) || item.memberId === CONNECTED_PROFILE_ID);
  }).map(item => item.memberId));
  const selected = selectedProfiles.filter(id => selectable.has(id));
  const documentsOpen = Boolean(state?.documents);
  const open = next => navigate("/access-permissions", { state: next });
  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [state]);

  useEffect(() => {
    if (!ownerKey || !family?.connected || owners.some(item => !filingId(item))) return;
    const controller = new AbortController();
    setData(null);
    Promise.all(owners.map(async owner => ({ owner, ownerId: filingId(owner), access: await permissions(filingId(owner), controller.signal) }))).then(entries => {
      if (!controller.signal.aborted) setData({ ownerKey, entries });
    }).catch(() => {
      if (!controller.signal.aborted) setData({ ownerKey, error: true });
    });
    return () => controller.abort();
  }, [ownerKey, family?.connected]);

  return <main className="fk-access-page">
    <div className={member ? "fk-access-panel fk-access-detail" : owner ? "fk-access-panel fk-connected-selection" : "fk-access-panel fk-access-first"}>
      <header className="fk-glass-header fk-glass-sticky fk-glass-sticky--lift">
        <button aria-label="Back" onClick={() => member || window.history.state?.idx
          ? navigate(-1) : navigate("/my-profile", { replace: true })}><ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" /></button>
        <h1>{member ? member.name + "’s Access" : owner ? "Select Connected Account" : "Access & Permissions"}</h1>
        <p>{member ? `Select the categories of ${owners.length > 1 ? "the selected family members’" : owner.memberId === SELF_PROFILE_ID ? "your" : owner.name + "’s"} documents you’d like to share with ${member.name}.`
          : owner ? "Choose a connected family account to share the selected family records with." : "Manage who can view, download and share your and your family records."}</p>
      </header>
      {error ? <p role="alert">{error}</p> : !family ? <p role="status">Loading family members…</p> :
        member ? data?.ownerKey !== ownerKey || !data ? <p role="status">Loading access settings…</p> : data.error ? <p role="alert">Unable to load access settings. Reopen this page.</p> :
          <MemberAccess key={`${ownerKey}:${member.memberId}`} member={member} entries={data.entries} documentsOpen={documentsOpen}
          openDocuments={() => open({ ...state, documents: true })}
          onSaved={(id, result) => setData(current => ({ ...current, entries: current.entries.map(entry => entry.ownerId === id ? { ...entry, access: result } : entry) }))} /> : owner ?
        <ConnectedAccountSelection key={ownerKey} owners={owners} documents={ownedDocuments} connected={family.connected}
          onContinue={async () => {
            if (owners.some(item => item.memberId === CONNECTED_PROFILE_ID && !filingId(item))) {
              const { memberId } = await prepareConnectedDocumentProfile();
              setFamily(current => ({ ...current, connected: { ...current.connected, linkedMemberId: memberId },
                dependents: current.dependents.filter(item => item.memberId !== memberId) }));
            }
            open({ ownerIds, recipientId: CONNECTED_PROFILE_ID });
          }}
          onConnect={() => navigate("/family?view=list", { state: { openFamilyInvitation: true, [RETURN_BACK]: true } })} /> : <>
          <button className="fk-access-family" onClick={() => navigate("/family?view=list", { state: { [RETURN_BACK]: true } })}>
            <span className="fk-access-avatar"><UsersRound size={27} fill="currentColor" strokeWidth={1} /></span>
            <span className="fk-access-identity">
              <strong>{family.name ? family.name.replace(/\s+family$/i, "") + " Family" : "My Family"}</strong>
              <small>Existing family profiles in your account</small>
            </span>
            <span className="fk-access-profile-count">{count} {count === 1 ? "Profile" : "Profiles"}</span>
          </button>
          <button className="fk-access-family" onClick={() => navigate("/access-permissions/budget")}>
            <span className="fk-access-avatar"><WalletCards size={22} /></span>
            <span className="fk-access-identity">
              <strong>Budget</strong>
              <small>Who can view your expenses</small>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <section className="fk-access-list fk-access-profile-selection">
            <h2>Existing Family Members in Your Account</h2>
            <p>Select the family members whose records you want to share.</p>
            {documentsError && <p role="status">Document counts are temporarily unavailable.</p>}
            {!ownedDocuments && !documentsError && <p role="status">Checking available documents…</p>}
            {rows.map(item => <label className="fk-access-person fk-access-select-profile" key={item.memberId} data-selected={selected.includes(item.memberId)} data-disabled={!selectable.has(item.memberId)}>
              <input type="checkbox" checked={selected.includes(item.memberId)} disabled={!selectable.has(item.memberId)}
                aria-label={`Select ${item.name}`} onChange={event => setSelectedProfiles(current => event.target.checked
                  ? [...new Set([...current, item.memberId])] : current.filter(id => id !== item.memberId))} />
              <ProfileAvatar className="fk-access-avatar" name={item.name} memberId={item.memberId} connectedPhotoUrl={item.photoUrl}>
                <UserRound aria-hidden="true" size="76%" fill="currentColor" strokeWidth={1} />
              </ProfileAvatar>
              <span className="fk-access-identity"><strong>{item.name}</strong>
                <small className="fk-access-profile-meta"><span>{item.memberId === SELF_PROFILE_ID ? "Self" : familyRelationshipLabel(item) || "Family member"}</span> {item.accountType}</small>
                {item.accountDescription && <small className="fk-access-profile-description">{item.accountDescription}</small>}
                {!selectable.has(item.memberId) && !item.shared && <small className="fk-access-profile-description">Profile unavailable</small>}
              </span>
            </label>)}
          </section>
          <div className="fk-access-selection-footer">
            <span>{selected.length} {selected.length === 1 ? "profile" : "profiles"} selected</span>
            <button type="button" disabled={!selected.length} onClick={() => open({ ownerIds: selected })}>Continue <ChevronRight size={17} aria-hidden="true" /></button>
          </div>
        </>}
    </div>
  </main>;
}
