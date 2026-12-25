import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, EllipsisVertical, Eye, FileText, Plus, Search, UserRoundCheck } from "lucide-react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "./api/documentsApi.js";
import { listPolicyNominees, scannerAvailable, scannerRequest } from "./api/documentScannerApi.js";
import { getFamilyMembers } from "./api/familyMembersApi.js";
import { connectionsEnabled, listDependentProfiles, dependentProfileAction, sharedDocumentActionUrl } from "./api/familyConnectionsApi.js";
import { sharedNomineeGroups } from "./components/sharedNominees.mjs";
import { documentSection } from "./components/savedDocumentRoute.mjs";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import ProfileAvatar from "./components/ProfileAvatar.jsx";
import useConnectedFamilyMember from "./components/useConnectedFamilyMember.js";
import SavedDocumentPreview from "./components/SavedDocumentPreview.jsx";
import VehicleRecordActions from "./components/VehicleRecordActions.jsx";
import { getFamilyKitProfile } from "./auth/authService.js";
import { getValidAccessToken } from "./auth/sessionManager.js";
import emptyArt from "./assets/images/nominees-empty.png";
import "./CategoriesPage.css";
import { sameNameSpelling } from "./components/documentNameMatching.mjs";

const normalizeName = (name) => (name || "").normalize("NFKC").toLowerCase()
  .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

const honorifics = new Set(["mr", "mrs", "ms", "miss", "mx", "dr", "shri", "sri", "smt", "kumari"]);

function nomineeNameKey(name) {
  const parts = normalizeName(name).split(" ").filter(Boolean);
  while (honorifics.has(parts[0])) parts.shift();
  return parts.sort().join(" ");
}

function nameKeysMatch(left, right) {
  if (!left || !right) return false;
  if (sameNameSpelling(left, right)) return true;
  const first = left.split(" ");
  const second = right.split(" ");
  if (first.length !== second.length) return false;

  const initial = /^\p{L}$/u;
  const hasSharedFullWord = first.some((word) => !initial.test(word) && second.includes(word));
  if (!hasSharedFullWord) return false;

  const unmatched = first.filter((word) => {
    const index = second.indexOf(word);
    if (index === -1) return true;
    second.splice(index, 1);
    return false;
  });
  return unmatched.every((word, index) => {
    const other = second[index];
    return (initial.test(word) && other.startsWith(word)) || (initial.test(other) && word.startsWith(other));
  });
}

function buildNomineeCards(groups, profiles) {
  const cards = new Map();
  const profilesByName = new Map();
  for (const profile of profiles) {
    const aliases = Array.isArray(profile.confirmedAliases) ? profile.confirmedAliases : [];
    const keys = new Set([profile.name, profile.matchName, ...aliases].map(nomineeNameKey).filter(Boolean));
    for (const key of keys) {
      profilesByName.set(key, [...(profilesByName.get(key) || []), profile]);
    }
  }
  groups.forEach((group, index) => {
    const groupName = nomineeNameKey(group.name);
    const matches = new Set([...profilesByName].flatMap(([key, candidates]) =>
      nameKeysMatch(groupName, key) ? candidates : []));
    const profile = matches.size === 1 ? matches.values().next().value : null;
      const id = profile ? `${profile.isShared ? "shared" : "profile"}:${profile.memberId}` : `group:${index}`;
    const card = cards.get(id) || {
      name: group.name, displayName: profile?.name || group.name, profile,
      names: new Set(), records: new Map(),
    };
    card.names.add(groupName);
    for (const policy of group.policies) {
      if (!card.records.has(policy.documentId)) {
        card.records.set(policy.documentId, { ...policy, nomineeNames: new Set() });
      }
      card.records.get(policy.documentId).nomineeNames.add(groupName);
    }
    cards.set(id, card);
  });
  return [...cards.values()].map(({ records, ...card }) => {
    const policies = [...records.values()];
    const printedRelationships = new Map();
    for (const { relationship } of policies) {
      const label = relationship?.trim();
      if (label) printedRelationships.set(label.toLowerCase(), label);
    }
    const profileRelationship = card.profile?.relationship?.trim();
    const relationship = profileRelationship
      || (printedRelationships.size === 1 ? printedRelationships.values().next().value : null);
    return { ...card, policies, relationship, relationshipFromPolicy: Boolean(relationship && !profileRelationship) };
  });
}

function NomineeAvatar({ profile, name }) {
  return <ProfileAvatar className="fk-nominee-avatar" memberId={profile?.memberId}
    connectedPhotoUrl={profile?.isConnected || profile?.isShared ? profile.photoUrl || null : undefined}
    name={name}>{name?.trim().charAt(0).toUpperCase()}</ProfileAvatar>;
}

function NomineeRelationship({ relationship, relationshipFromPolicy }) {
  return relationship && <span className="fk-nominee-relation"
    title={relationshipFromPolicy ? "Relationship printed on the policy" : "Relationship in My Family"}>
    {relationship}
  </span>;
}

function NomineeDocument({ record, profileLabel, onDeleted }) {
  const [item, setItem] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    if (record.sharedItem) return;
    scannerRequest(`/${encodeURIComponent(record.documentId)}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setItem(result); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not open this record."); });
    return () => controller.abort();
  }, [record.documentId, record.sharedItem]);
  if (record.sharedItem) return <SavedDocumentPreview item={record.sharedItem} title={record.title}
    profileLabel={profileLabel} originalUrl={item => sharedDocumentActionUrl(item.sharedSource, "view")} />;
  if (error) return <p role="alert">{error}</p>;
  if (!item) return <p role="status">Loading document…</p>;
  return <SavedDocumentPreview item={item} title={record.title} profileLabel={profileLabel} onDeleted={onDeleted} />;
}

function nomineeSharePercentage(value) {
  const text = String(value ?? "").normalize("NFKC").trim();
  if (!text) return null;
  const match = /^(\d{1,3}(?:[.,]\d+)?|\.\d+)\s*(?:(?:%|percent|per cent)(?:\s+of\s+(?:the\s+)?(?:claim|benefit|proceeds))?)?$/i.exec(text);
  const number = match ? Number(match[1].replace(",", ".")) : NaN;
  return number >= 0 && number <= 100 ? `${number}%` : null;
}

const indianWholeAmount = new Intl.NumberFormat("en-IN");
const rupeeMarker = /₹|\b(?:rs\.?|inr|rupees?)\b/i;

function displayNomineeSumInsured(value, caption) {
  if (!rupeeMarker.test(caption || "")) return value;
  const amount = String(value).replace(/₹|\b(?:rs|inr|rupees?)\b\.?/gi, "").trim()
    .replace(/\s*\/-$/, "").trim();
  if (!/^\d[\d,]*(?:\.0+)?$/.test(amount)) return value;
  const whole = Number(amount.replaceAll(",", ""));
  return Number.isSafeInteger(whole) ? `${indianWholeAmount.format(whole)}/-` : value;
}

function NomineeRecord({ record, summaryRelationship, onView, onActions }) {
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    if (record.sharedItem) return;
    scannerRequest(`/${encodeURIComponent(record.documentId)}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setDetail(result); })
      .catch(() => {});
    return () => controller.abort();
  }, [record.documentId, record.sharedItem]);

  const effectiveDetail = record.sharedItem?.sharedDetails || detail;
  const policy = effectiveDetail?.extracted?.policy;
  const sumInsuredCaption = effectiveDetail?.extracted?.policyCaptions?.sumInsured;
  const people = effectiveDetail?.extracted?.nominees;
  const matching = Array.isArray(people) ? people.filter(({ name }) => record.nomineeNames.has(nomineeNameKey(name))) : [];
  const shares = [...new Set(matching.map(({ share }) => nomineeSharePercentage(share)).filter(Boolean))];
  const share = nomineeSharePercentage(record.share) || (shares.length === 1 ? shares[0] : null);
  const shareCaptions = [...new Set(matching.filter((person) => nomineeSharePercentage(person.share) === share)
    .map(({ shareCaption }) => shareCaption).filter(Boolean))];
  const item = { ...detail, documentId: record.documentId, fileName: detail?.fileName || record.title, scanStatus: "READY" };
  const shareCaption = record.shareCaption || (shareCaptions.length === 1 ? shareCaptions[0] : null);
  const relationship = record.relationship?.trim();
  const showRelationship = relationship && relationship.toLowerCase() !== summaryRelationship?.trim().toLowerCase();
  return <article className="fk-nominee-card fk-nominee-record">
    <div className="fk-nominee-record-head">
      <span className="fk-nominee-record-icon"><FileText size={18} aria-hidden="true" /></span>
      <div>
        <h3>{record.title}</h3>
        <span className="fk-nominee-relation">{policy?.coverageType || "Insurance Policy"}</span>
      </div>
    </div>
    {(showRelationship || policy?.policyNumber) && <div className="fk-nominee-record-facts">
      {policy?.policyNumber && <div><small>{effectiveDetail.extracted.policyCaptions?.policyNumber || "Policy No."}</small>
        <span>{policy.policyNumber}</span></div>}
      {showRelationship && <div><small>Relationship on policy</small><span>{relationship}</span></div>}
    </div>}
    {(share || policy?.sumInsured) && <div className="fk-nominee-record-facts fk-nominee-record-amounts">
      {share && <div>{shareCaption && <small>{shareCaption}</small>}<strong>{share}</strong></div>}
      {policy?.sumInsured && <div>{sumInsuredCaption && <small>{sumInsuredCaption}</small>}
        <strong>{displayNomineeSumInsured(policy.sumInsured, sumInsuredCaption)}</strong></div>}
    </div>}
    <div className="fk-nominee-record-actions">
      <button type="button" onClick={() => onView(record.documentId)}>View Record <Eye size={15} aria-hidden="true" /></button>
      {!record.sharedItem && <button type="button" aria-label={`More actions for ${record.title}`} aria-haspopup="dialog"
        onClick={() => onActions(item)}><EllipsisVertical size={19} /></button>}
    </div>
  </article>;
}

export default function NomineesPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const [actionItem, setActionItem] = useState(null);
  const [nominees, setNominees] = useState(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [sharedError, setSharedError] = useState("");
  const [members, setMembers] = useState([]);
  const [sharedMembers, setSharedMembers] = useState([]);
  const connectedMember = useConnectedFamilyMember();
  const [selfName, setSelfName] = useState("");
  const [family, setFamily] = useState("all-family");
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const openUpload = () => window.dispatchEvent(new Event(OPEN_DOCUMENT_UPLOAD));

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getFamilyMembers(controller.signal).then((records) => { if (active) setMembers(records); }).catch(() => {});
    if (connectionsEnabled) {
      setSharedError("");
      listDependentProfiles(controller.signal).then(({ members: records }) => {
        if (active) setSharedMembers(records);
      }).catch(() => { if (active) { setSharedMembers([]); setSharedError("Unable to load shared family profiles."); } });
    }
    getValidAccessToken().then(getFamilyKitProfile).then((profile) => {
      if (active) setSelfName(profile.yourName || "");
    }).catch(() => {});
    return () => { active = false; controller.abort(); };
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setNominees(null);
    const scoped = family !== "all-family" && scannerAvailable;
    Promise.all([
      listPolicyNominees(controller.signal),
      scoped ? scannerRequest("", { signal: controller.signal }) : null,
      Promise.allSettled(sharedMembers.map(async member => {
        const memberId = member.memberId;
        const profileId = member.isRecipientProfile ? SELF_PROFILE_ID : memberId === SELF_PROFILE_ID && connectedMember
          ? connectedMember.memberId : `shared:${memberId}`;
        if (family !== "all-family" && family !== profileId) return [];
        const { documents } = await dependentProfileAction("open", { memberId }, controller.signal);
        const items = documents.filter(doc => doc.id.startsWith("scan:") && documentSection(doc) === "Insurance");
        const records = [];
        for (const doc of items) {
          const sharedSource = { memberId, documentId: doc.id };
          const { details } = await dependentProfileAction("document", { ...sharedSource, action: "details" }, controller.signal);
          records.push({ ...doc, documentId: `shared:${memberId}:${doc.id}`, sharedSource,
            mime: details.mime, sharedDetails: details });
        }
        return records;
      })),
    ]).then(([records, scans, shared]) => {
      if (controller.signal.aborted) return;
      const sharedGroups = sharedNomineeGroups(shared.flatMap(result => result.status === "fulfilled" ? result.value : []));
      if (shared.some(result => result.status === "rejected")) setSharedError("Some shared insurance records could not be loaded.");
      if (!scans) {
        setNominees([...records, ...sharedGroups]);
        return;
      }
      const ids = new Set(scans.documents.filter(({ memberId }) => (memberId || SELF_PROFILE_ID) === family)
        .map(({ documentId }) => documentId));
      setNominees([...records.map((group) => ({
        ...group, policies: group.policies.filter(({ documentId }) => ids.has(documentId)),
      })).filter(({ policies }) => policies.length), ...sharedGroups]);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    const reload = () => setRefresh((current) => current + 1);
    window.addEventListener(DOCUMENT_SAVED, reload);
    return () => {
      controller.abort();
      window.removeEventListener(DOCUMENT_SAVED, reload);
    };
  }, [family, refresh, sharedMembers, connectedMember]);

  const query = search.trim().toLowerCase();
  const profiles = [{ memberId: SELF_PROFILE_ID, name: selfName, relationship: "Me" },
    ...(connectedMember ? [connectedMember] : []),
    ...sharedMembers.filter(member => member.memberId !== SELF_PROFILE_ID && !member.isRecipientProfile).map((member) => ({ ...member, isShared: true })),
    ...members.filter(({ memberId }) => memberId && memberId !== SELF_PROFILE_ID
      && memberId !== connectedMember?.linkedMemberId)];
  const cards = nominees && buildNomineeCards(nominees, profiles);
  const visible = cards?.filter(({ displayName, name, relationship, policies }) => !query ||
    [displayName, name, relationship].some((value) => value?.toLowerCase().includes(query))
    || policies.some(({ title, insurer }) => [title, insurer].some((value) => value?.toLowerCase().includes(query))));
  const empty = !error && nominees?.length === 0;
  const filters = [{ memberId: "all-family", label: "All Family" }, { memberId: SELF_PROFILE_ID, label: "Self(Me)" },
    ...members.filter(({ memberId }) => memberId && memberId !== SELF_PROFILE_ID)
      .map(({ memberId, name, relationship }) => ({
        memberId,
        label: relationship || name,
        photoUrl: connectedMember?.linkedMemberId === memberId ? connectedMember.photoUrl || null : undefined,
      })),
    ...(connectedMember && !members.some(member => member.memberId === connectedMember.memberId)
      ? [{ memberId: connectedMember.memberId, label: connectedMember.relationship || connectedMember.name, photoUrl: connectedMember.photoUrl }] : []),
    ...sharedMembers.filter(member => member.memberId !== SELF_PROFILE_ID && !member.isRecipientProfile)
      .map(member => ({ memberId: `shared:${member.memberId}`, label: member.relationship || member.name, photoUrl: member.photoUrl }))];
  const populated = Boolean(nominees?.length);
  const selectedLabel = filters.find(({ memberId }) => memberId === family)?.label || "All Family";
  const nomineeId = params.get("nominee");
  const nomineeName = nomineeNameKey(params.get("name") || state?.nomineeName);
  const selected = cards?.find(({ names, policies }) => (!nomineeName || names.has(nomineeName))
    && policies.some(({ documentId }) => documentId === nomineeId));
  const record = selected?.policies.find(({ documentId }) => documentId === params.get("record"));
  const openNominee = ({ name, policies }) => {
    setSearchOpen(false);
    setSearch("");
    setParams({ nominee: policies[0].documentId, name: nomineeNameKey(name) }, { state });
  };
  const openRecord = (id) => setParams({ nominee: nomineeId, ...(nomineeName && { name: nomineeName }), ...(id && { record: id }) }, { state });

  return <main className={`fk-cat-page fk-cat-page--documents fk-cat-page--nominees${empty ? " fk-cat-page--nominees-empty" : ""}${populated ? " fk-cat-page--nominees-filled" : ""}`}>
    <div className="fk-cat-container">
      <div className="fk-cat-top fk-glass-header">
        <header className="fk-cat-header">
          <button type="button" className="fk-cat-back" aria-label={record ? "Back to nominee profile" : nomineeId ? "Back to nominees" : "Back to Categories"}
            onClick={() => {
              if (record) openRecord(null);
              else if (nomineeId) { setParams({}); setSearch(""); setSearchOpen(false); }
              else navigate("/categories", { state: { selectedFamily: state?.selectedFamily } });
            }}>
            <ChevronLeft size={19} />
          </button>
          <h1>{record ? "Document" : nomineeId ? "Nominee Profile" : populated ? "Nominee" : "Nominees"}</h1>
          <div className="fk-cat-header-actions">
            {!record && <button type="button" className="fk-cat-search-btn" aria-label={selected ? "Search nominee records" : "Search nominees"} aria-expanded={searchOpen}
              onClick={() => { setSearchOpen(!searchOpen); setSearch(""); }}><Search size={17} /></button>}
            {!populated && !nomineeId && <button type="button" className="fk-cat-add-btn" aria-label="Add document" onClick={openUpload}><Plus size={20} /></button>}
          </div>
        </header>
        {searchOpen && !record && <div className="fk-cat-search-panel"><Search size={17} aria-hidden="true" />
          <input type="search" aria-label={selected ? "Search nominee records" : "Search nominees"} placeholder={selected ? "Search records..." : "Search nominees..."} value={search}
            onChange={(event) => setSearch(event.target.value)} autoFocus />
        </div>}
        {!nomineeId && <section className="fk-cat-filter-section" aria-label="View records of">
          <p className="fk-cat-filter-label">View Records of</p>
          <div className="fk-cat-filter-scroll">
            {filters.map(({ memberId, label, photoUrl }) => <button key={memberId} type="button"
              className={`fk-cat-filter${family === memberId ? " fk-cat-filter-active" : ""}`}
              aria-pressed={family === memberId} onClick={() => setFamily(memberId)}>
              {memberId !== "all-family" && <span className="fk-cat-radio" aria-hidden="true">
                <ProfileAvatar memberId={memberId} connectedPhotoUrl={photoUrl} className="fk-cat-filter-avatar">
                  {photoUrl === undefined ? <span /> : null}
                </ProfileAvatar>
              </span>}
              <span>{label}</span>
            </button>)}
          </div>
        </section>}
      </div>
      <section className="fk-cat-content" aria-label="Policy nominees">
        {sharedError && <p role="alert">{sharedError} <button type="button" onClick={() => setRefresh(current => current + 1)}>Retry</button></p>}
        {record ? <NomineeDocument key={record.documentId} record={record}
          profileLabel={selected.displayName} onDeleted={() => openRecord(null)} />
          : selected ? <div className="fk-nominee-profile">
            <article className="fk-nominee-card">
              <div className="fk-nominee-summary">
                <NomineeAvatar profile={selected.profile} name={selected.displayName} />
                <span className="fk-nominee-info">
                  <strong>{selected.displayName}</strong>
                  <NomineeRelationship relationship={selected.relationship} relationshipFromPolicy={selected.relationshipFromPolicy} />
                </span>
                {selected.profile && <button type="button" className="fk-nominee-chevron" aria-label="Open family profile"
                  onClick={() => navigate(selected.profile.memberId === SELF_PROFILE_ID ? "/my-profile"
                    : `/family/${selected.profile.isShared ? "shared" : "profile"}?memberId=${encodeURIComponent(selected.profile.memberId)}`,
                  { state: { readOnly: true } })}>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>}
              </div>
              <div className="fk-nominee-total">
                <FileText size={20} aria-hidden="true" />
                <span>Total Records<strong>{selected.policies.length}</strong></span>
                <dl className="fk-nominee-category-counts">
                  <div><dt>Insurance</dt><dd>{selected.policies.length}</dd></div>
                </dl>
              </div>
            </article>
            <h2>Nominee Details</h2>
            <div className="fk-nominee-records">
              {selected.policies.filter(({ title, insurer }) => !query || [title, insurer].some((value) => value?.toLowerCase().includes(query)))
                .map((policy) => <NomineeRecord key={policy.documentId} record={policy} summaryRelationship={selected.relationship}
                  onView={openRecord} onActions={setActionItem} />)}
            </div>
          </div> : nomineeId && nominees && !error ? <p role="status">This nominee profile is unavailable.</p>
          : empty ? <div className="fk-warranties-empty fk-nominees-empty">
          <img src={emptyArt} alt="" />
          <h2>No Bank records added yet</h2>
          <p>Add your nominees to keep your important details secure.</p>
          <button type="button" onClick={openUpload}>
            <span><Plus size={14} aria-hidden="true" /></span> Add Document
          </button>
        </div> : <div className="fk-cat-document-groups">
          {error ? <div className="fk-cat-document-group" role="alert"><p>{error}</p>
            <button type="button" onClick={() => setRefresh((current) => current + 1)}>Retry</button>
          </div> : nominees === null ? <p role="status">Loading nominees…</p>
            : visible.length === 0 ? <p>No matching nominees.</p>
              : <>
                <div className="fk-nominee-results">
                  <span>Results for {selectedLabel}</span>
                  <span>{visible.length} {visible.length === 1 ? "Card" : "Cards"}</span>
                </div>
                {visible.map(({ name, displayName, profile, policies, relationship, relationshipFromPolicy }, index) => <article key={`${name}:${index}`} className="fk-nominee-card">
                  <button type="button" className="fk-nominee-summary" onClick={() => openNominee({ name, policies })}>
                    <NomineeAvatar profile={profile} name={displayName} />
                    <span className="fk-nominee-info">
                      <strong>{displayName}</strong>
                      <NomineeRelationship relationship={relationship} relationshipFromPolicy={relationshipFromPolicy} />
                      <span className="fk-nominee-count"><UserRoundCheck size={12} aria-hidden="true" />
                        Nominated in {policies.length} {policies.length === 1 ? "Record" : "Records"}
                      </span>
                    </span>
                    <span className="fk-nominee-chevron"><ChevronRight size={17} aria-hidden="true" /></span>
                  </button>
                </article>)}
              </>}
        </div>}
      </section>
    </div>
    {actionItem && <VehicleRecordActions item={actionItem} documentLabel="Nominee record" onClose={() => setActionItem(null)}
      onRemoved={(id) => {
        const remaining = selected?.policies.filter(({ documentId }) => documentId !== id);
        if (id === nomineeId) {
          if (remaining?.length) openNominee({ name: selected.name, policies: remaining });
          else setParams({});
        }
      }}
      onManage={(item) => item.memberId && item.memberId !== SELF_PROFILE_ID
        ? () => navigate(`/family/profile?memberId=${encodeURIComponent(item.memberId)}`, { state: { manageDocumentAccess: true } })
        : undefined} />}
    <FamilyBottomNav active="category" hideNavigation={populated || Boolean(nomineeId)} />
  </main>;
}
