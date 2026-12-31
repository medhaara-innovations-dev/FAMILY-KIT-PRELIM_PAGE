import { compactEducationTitle } from "./compactEducationTitle.mjs";
import { useEffect, useImperativeHandle, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { updateFamilyMember } from "../api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { updateFamilyKitProfile } from "../auth/authService.js";
import { ArrowLeftRight, BellRing, Check, CheckCircle2, ChevronDown, ChevronLeft, Contact, FileText, Mail, Phone, ScanLine, TriangleAlert, UserRound, UserRoundPlus, UserRoundSearch, UserRoundX } from "lucide-react";
import ProfileAvatar from "./ProfileAvatar.jsx";
import { DOCUMENT_SAVED } from "../api/documentsApi.js";
import { connectionsEnabled, dependentProfileAction } from "../api/familyConnectionsApi.js";
import { deleteScan, downloadScan, linkBloodDonationCertificate, saveScanReview, scannerRequest, stageProfileFiling, takeProfileFiling } from "../api/documentScannerApi.js";
import CustomDocumentFields from "./CustomDocumentFields.jsx";
import { saveEvent } from "../api/eventsApi.js";
import { getContactCategories, saveInsuranceAdvisor } from "../api/importantContactsApi.js";
import { hideMissingPanFather } from "./ScanDetails.jsx";
import { bundleContents, bundleParts, pagesText } from "./medicalRecords.mjs";
import { savedDocumentListRoute, isRecurringBill } from "./savedDocumentRoute.mjs";
import { moneyGroupOf } from "./MoneyGrid.jsx";
import { openDocumentOnArrival } from "./documentReturn.js";
import { insuredProfileLinks, profileNameCandidates, sameNameSpelling } from "./documentNameMatching.mjs";
import { displayExtractedField } from "./extractedFieldDisplay.mjs";
import { isIncomeOrEwsCertificate } from "./reviewDocumentFields.mjs";
import ScanProgress from "./ScanProgress.jsx";
import AadhaarReviewFields from "./AadhaarReviewFields.jsx";
import "./ScanReview.css";
import { canonicalCategory, documentCategoryLabel } from "./documentCategoryLabels.mjs";
import { downloadOriginals, originalEntry } from "./downloadOriginals.mjs";
import { replacementName } from "./educationItems.mjs";

const ADVISOR_CATEGORY = "Insurance";
const ADVISOR_ROLE = "Insurance Advisor";
const CUSTOM_CONTACT_ROLE = "Other / Custom Role";

// A YYYY-MM-DD reminder date as "13 Sep 2026".
function reminderDateLabel(value) {
  const [year, month, day] = String(value).split("-").map(Number);
  const name = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1];
  return name && day && year ? `${day} ${name} ${year}` : value;
}

// "Record belongs to" card: the profile the document is filed under, with its photo, relation and match state.
// With no match, the card shows the person named on the document, who is not yet in the family.
function ReviewProfileCard({ match, possible, missing, children }) {
  const relation = missing ? "Others" : match.profile.memberId === SELF_PROFILE_ID ? "Me" : match.profile.relationship;
  const Badge = missing ? UserRoundX : possible ? UserRoundSearch : CheckCircle2;
  return <div className="fk-review-profile-card" data-possible={possible || undefined} data-missing={missing || undefined}>
    <ProfileAvatar className="fk-review-profile-avatar" name={match.displayName} memberId={missing ? undefined : match.profile.memberId}>
      <UserRound aria-hidden="true" size="70%" fill="currentColor" strokeWidth={1} />
    </ProfileAvatar>
    <div className="fk-review-profile-identity"><strong>{match.displayName}</strong>
      {relation && <span className="fk-review-profile-relation">{relation}</span>}</div>
    <span className="fk-review-profile-badge"><Badge size={14} aria-hidden="true" />
      {missing ? "No match found" : possible ? "Possible match" : "Matched"}</span>
    <div className="fk-review-profile-actions">{children}</div>
  </div>;
}

const categories = ["Identity & Personal", "Education & Work", "Money", "Insurance",
  "Property", "Medical Records", "Legal", "Bills & Renewals", "Invoice & Warranties", "Other Documents"];

function suggestedCategory(type = "") {
  if (isIncomeOrEwsCertificate(type)) return "Identity & Personal";
  if (type === "RC Book") return "Vehicles";
  // The scanner files these under "Family"; they belong with their Identity & Personal type tiles.
  if (["Ration Card", "Birth Certificate"].includes(type)) return "Identity & Personal";
  if (/insurance|policy|insur/i.test(type)) return "Insurance";
  if (/aadhaar|aadhar|passport|birth certificate|pan card|licen[cs]e/i.test(type)) return "Identity & Personal";
  if (/education|certificate|mark sheet|transcript|diploma/i.test(type)) return "Education & Work";
  if (/bank|tax|payment|statement/i.test(type)) return "Money";
  if (/medical|prescription|hospital/i.test(type)) return "Medical Records";
  if (isRecurringBill({ category: "Invoice & Warranties", subcategory: type })) return "Bills & Renewals";
  if (/bill|invoice|warranty/i.test(type)) return "Invoice & Warranties";
  if (/property|deed/i.test(type)) return "Property";
  if (/legal|agreement/i.test(type)) return "Legal";
  return "Other Documents";
}

function reviewDefaults(extracted, education) {
  if (education && extracted) {
    const student = extracted.details?.find(({ fieldKey }) => fieldKey === "studentName")?.value?.trim();
    const qualification = extracted.details?.find(({ fieldKey }) => fieldKey === "qualification")?.value?.trim();
    const title = extracted.title?.trim() || extracted.documentType || "Document";
    const prefix = student ? `${student} – ` : "";
    const caption = extracted.documentType === "SSC Certificate"
      ? /^\s*(?:SSC(?: Certificate)?|Secondary School Certificate|10th(?: Class)?|Class 10)\s*$/i.test(qualification || "")
        ? qualification : extracted.documentType
      : title.startsWith(prefix) ? title.slice(prefix.length) : title;
    return { ...extracted, title: `${prefix}${caption}`.slice(0, 500) };
  }
  if (extracted?.aadhaar?.fullName && (!extracted.title?.trim() || extracted.title === extracted.documentType)) {
    return { ...extracted, title: `${extracted.aadhaar.fullName} – ${extracted.documentType}` };
  }
  if (extracted && Object.hasOwn(extracted, "title") && !extracted.title?.trim() && extracted.documentType) {
    return { ...extracted, title: extracted.documentType };
  }
  return extracted ?? null;
}

function missingFieldCount(data, documentType) {
  return Object.entries(data).reduce((count, [key, value]) => {
    if (key === "details") return count;
    if (["lastFourDigits", "label", "fieldKey", "title", "policyCaptions", "childNameSource"].includes(key) || hideMissingPanFather(documentType, value)) return count;
    if (value && typeof value === "object") return count + missingFieldCount(value, documentType);
    return count + (value == null || value === "" ? 1 : 0);
  }, 0);
}

function hasExtractedValues(value) {
  if (!value || typeof value !== "object") return typeof value === "string" && Boolean(value.trim());
  return Object.entries(value).some(([key, entry]) =>
    !["title", "documentType", "label", "fieldKey", "policyCaptions", "aadhaarLabels", "childNameSource"].includes(key) && hasExtractedValues(entry));
}

function identityFields(extracted) {
  const values = new Map();
  for (const [label, value] of Object.entries({
    Name: extracted?.aadhaar?.fullName || extracted?.policy?.policyholder,
    "Date of birth": extracted?.aadhaar?.dateOfBirth,
    "Identifier ending": extracted?.aadhaar?.lastFourDigits,
  })) if (value) values.set(label, value);
  for (const { label, fieldKey, value } of extracted?.details ?? []) {
    if (!label || !value) continue;
    if (/number|reference|identifier/i.test(fieldKey || label)) values.set(label, `Ending in ${value.slice(-4)}`);
    else if (/name|birth|issuer|date|validity|expiry/i.test(fieldKey || label)) values.set(label, value);
  }
  return values;
}

function IdentityComparison({ previous, incoming }) {
  const before = identityFields(previous);
  const after = identityFields(incoming);
  return <dl>{[...new Set([...before.keys(), ...after.keys()])].map((label) => (
    <div key={label}>
      <dt>{label}{before.get(label) !== after.get(label) ? " (changed)" : ""}</dt>
      <dd>Saved: {before.get(label) || "Unavailable"}</dd>
      <dd>New: {after.get(label) || "Unavailable"}</dd>
    </div>
  ))}</dl>;
}

export default function ScanReview({ scan, profiles, profilesReady, onDone, onRestart, onNextOriginal, initialMemberId, closeRequestRef, replacementTarget, suggestedAsset, bloodDonation, bloodCertificate, onDonationLinked, profileError, onRetryProfiles }) {
  const [customFields, setCustomFields] = useState([]);
  const navigate = useNavigate();
  const [phase, setPhase] = useState("scan");
  const [returnedToScan, setReturnedToScan] = useState(false);
  const [detail, setDetail] = useState(null);
  const [fields, setFields] = useState(null);
  const [manualEducationResult, setManualEducationResult] = useState("");
  const [editingAadhaar, setEditingAadhaar] = useState(false);
  const [choosingAadhaarProfile, setChoosingAadhaarProfile] = useState(false);
  const [additionalCorrections, setAdditionalCorrections] = useState({});
  const [selectedMember, setMemberId] = useState(initialMemberId ?? "");
  const [resolution, setResolution] = useState(null);
  const [rejected, setRejected] = useState([]);
  const filing = detail?.filingSuggestion;
  const people = filing?.people ?? [];
  const discovery = detail?.dynamicDiscovery === true;
  const birth = !discovery && fields?.documentType === "Birth Certificate";
  const bank = !discovery && fields?.documentType === "Bank Details";
  const caste = !discovery && fields?.documentType === "Caste Certificate";
  const restrictedCertificate = !discovery && (caste || isIncomeOrEwsCertificate(fields?.documentType));
  const childName = birth ? fields.details?.find(({ fieldKey }) => fieldKey === "childName")?.value : "";
  const childBirthDate = birth ? fields.details?.find(({ fieldKey }) => fieldKey === "dateOfBirth")?.value : "";
  const enteredChildName = birth && fields.childNameSource === "user_entered";
  const child = useMemo(() => childName?.trim() ? { name: childName.trim(), dateOfBirth: childBirthDate } : null,
    [childName, childBirthDate]);
  const primaryPeople = birth ? (child ? [child] : [])
    : people.filter(({ filingRole }) => filingRole === "primary" || filingRole === "joint");
  if (!birth && !primaryPeople.length && filing?.subject?.name) primaryPeople.push(filing.subject);
  const exactMatches = profilesReady && primaryPeople.length === 1 && !choosingAadhaarProfile && !selectedMember
    ? profileNameCandidates(primaryPeople[0], profiles).filter(({ birthDateConflict, displayName }) =>
      !birthDateConflict && sameNameSpelling(primaryPeople[0].name, displayName)) : [];
  const matchedProfile = exactMatches.length === 1 ? exactMatches[0] : null;
  const memberId = profiles.some((profile) => profile.memberId === selectedMember)
    ? selectedMember : matchedProfile?.profile.memberId || "";
  const primarySuggestions = memberId ? [] : primaryPeople.map((person) => ({
    person, matches: profileNameCandidates(person, profiles).filter(({ profile }) =>
      !rejected.some((entry) => entry.person === person && entry.id === profile.memberId)),
  }));
  const [category, setCategory] = useState("Other Documents");
  const [subcategory, setSubcategory] = useState("");
  const [selectedLinks, setLinks] = useState(null);
  const [deviceChoice, setDeviceChoice] = useState(null);
  const [keepSeparateWarranty, setKeepSeparateWarranty] = useState(false);
  const serviceReceipt = fields?.documentType === "Service Receipt";
  const singleProduct = detail?.household && Array.isArray(fields?.products) && fields.products.length === 1;
  const linkableDocument = Boolean(memberId && (serviceReceipt || singleProduct));
  const productDevices = linkableDocument
    ? (detail?.household?.devices ?? []).filter((device) => device.memberId === memberId)
    : [];
  const requestedDevice = deviceChoice?.memberId === memberId ? deviceChoice.id : suggestedAsset?.assetId;
  const selectedDevice = productDevices.find((device) => device.assetId === requestedDevice);
  const productChoice = selectedDevice?.assetId || (singleProduct && requestedDevice === "new" ? "new" : "");
  const needsWarrantyConfirmation = Boolean(selectedDevice?.warranties?.length && fields?.products?.[0]?.warranties?.length);
  const policy = Boolean(fields?.policy);
  const insuredNames = policy ? fields.coveredMembers ?? [] : [];
  const suggestedLinks = policy && profilesReady ? insuredProfileLinks(insuredNames, people, profiles) : [];
  const links = (selectedLinks ?? suggestedLinks)
    .filter((id) => id !== memberId && profiles.some((profile) => profile.memberId === id));
  const [reminder, setReminder] = useState("");
  const [saved, setSaved] = useState(null);
  const [advisorSave, setAdvisorSave] = useState(null);
  const [contactCategories, setContactCategories] = useState([]);
  const [advisorCategory, setAdvisorCategory] = useState(ADVISOR_CATEGORY);
  const [advisorRole, setAdvisorRole] = useState(ADVISOR_ROLE);
  const [reminderSaved, setReminderSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState(null);
  const [sharedDuplicate, setSharedDuplicate] = useState(null);
  const [sharedCopyApproved, setSharedCopyApproved] = useState(false);
  const [replacementId, setReplacementId] = useState("");
  const [comparison, setComparison] = useState(null);
  const [verificationRequired, setVerificationRequired] = useState(false);
  const [identityVerified, setIdentityVerified] = useState(false);
  const replacement = duplicate?.candidates.find(({ documentId }) => documentId === replacementId);
  const owner = profiles.find(({ memberId: id }) => id === replacement?.memberId);
  const ownerName = owner?.matchName || owner?.name;
  const conflict = Boolean(replacement && memberId && replacement.memberId !== memberId);

  function showDuplicate(warning) {
    if (!replacementTarget && warning.kind === "verification") {
      setDuplicate(null);
      setComparison(null);
      setVerificationRequired(true);
      setPhase("details");
      return;
    }
    if (replacementTarget) {
      const candidates = warning.candidates.filter(({ documentId }) => documentId === replacementTarget.documentId);
      warning = { ...warning, candidates, kind: candidates.length ? warning.kind : "replacement-unavailable" };
    }
    setDuplicate(warning);
    setComparison(null);
    setReplacementId(warning.candidates.length === 1 ? warning.candidates[0].documentId : "");
    setPhase("duplicate");
  }

  async function discardAndNavigate(destination) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveScanReview(scan.documentId, { duplicateAction: "cancel" });
      if (!result.cancelled) setError("This upload has already been filed. No saved document was removed.");
      else if (result.cleanupPending) setError("Try cancelling again to finish removing this upload.");
      else {
        onDone();
        navigate(destination, { replace: true });
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function discardDuplicate() {
    return discardAndNavigate("/my-family");
  }

  async function checkSharedAadhaar(documentType) {
    if (sharedCopyApproved || replacementTarget || !connectionsEnabled || !/^aadhaa?r(?: card)?$/i.test(documentType || "")) return false;
    try {
      const { duplicate: existing } = await dependentProfileAction("document", {
        action: "checkAadhaarDuplicate", draftId: scan.documentId,
      });
      if (!existing) return false;
      setSharedDuplicate(existing);
      setPhase("sharedDuplicate");
      return true;
    } catch {
      return false;
    }
  }

  useImperativeHandle(closeRequestRef, () => () => {
    if (busy) return;
    if (saved) onDone();
    else discardDuplicate();
  });

  async function continueDuplicate() {
    if (!replacement) return;
    setBusy(true);
    setError("");
    try {
      setComparison(await scannerRequest(`/${encodeURIComponent(replacement.documentId)}`));
      setPhase("details");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  const selectedProfile = profiles.find((profile) => profile.memberId === memberId);
  const profileName = selectedProfile?.matchName || selectedProfile?.name || "the selected profile";

  async function loadDetails() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const record = await scannerRequest(`/${encodeURIComponent(scan.documentId)}`);
      setDetail(record);
      setFields(reviewDefaults(record.extracted, record.education));
      setAdditionalCorrections({});
      const category = canonicalCategory(record.filingSuggestion?.category);
      setCategory(categories.includes(category) ? category : suggestedCategory(record.extracted?.documentType));
      setSubcategory((record.filingSuggestion?.subcategory || record.extracted?.documentType || "").slice(0, 100));
      // Blood Donations → Add Certificate / Upload Certificate: file it where the donation history lists it.
      if (bloodDonation || bloodCertificate) {
        setCategory("Medical Records");
        if (!/blood\s*donat|donor/i.test(record.filingSuggestion?.subcategory || record.extracted?.documentType || "")) {
          setSubcategory("Blood Donation Certificate");
        }
      }
      const resumed = initialMemberId ? takeProfileFiling(scan.documentId) : null;
      setCustomFields(resumed?.customFields ?? record.customFields ?? []);
      if (resumed) {
        setFields(resumed.extracted);
        setCategory(canonicalCategory(resumed.category));
        setSubcategory(resumed.subcategory);
        setLinks(resumed.linkedMemberIds.filter((id) => id !== initialMemberId));
        setIdentityVerified(Boolean(resumed.identityVerified));
        if (resumed.saveError) setError(resumed.saveError);
      }
      if (resumed?.duplicate) {
        showDuplicate(resumed.duplicate);
        return;
      }
      try {
        const result = await saveScanReview(scan.documentId, { duplicateAction: "check" });
        if (replacementTarget || result.duplicate) showDuplicate(result.duplicate || { candidates: [] });
        else if (!await checkSharedAadhaar(record.extracted?.documentType)) setPhase("details");
      } catch (failure) {
        if (!failure.duplicate) throw failure;
        showDuplicate(failure.duplicate);
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function chooseAnotherUpload() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await deleteScan(scan.documentId);
      if (result.cleanupPending) throw new Error("FamilyKit couldn’t finish clearing the upload. Try again.");
      onRestart();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (phase !== "details") return;
    document.getElementById("fk-scan-review-heading")?.focus();
  }, [phase]);

  async function original() {
    try {
      await downloadOriginals([originalEntry(scan, replacementName(scan), (doc) => downloadScan(doc.documentId))]);
    } catch (failure) {
      setError(failure.message);
    }
  }

  function selectMember(id) {
    setMemberId(id);
    setChoosingAadhaarProfile(true);
    setResolution(null);
    setLinks((current) => current?.filter((value) => value !== id) ?? null);

  }

  async function renameProfile() {
    const { person, profile, displayName } = resolution;
    setBusy(true);
    setError("");
    try {
      const result = profile.memberId === SELF_PROFILE_ID
        ? await updateFamilyKitProfile({ yourName: person.name, expectedDocumentProfileName: displayName })
        : await updateFamilyMember(profile.memberId, { name: person.name, expectedDocumentProfileName: displayName });
      if (result) selectMember(profile.memberId);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const correctionPayload = Object.keys(additionalCorrections).length ? { additionalCorrections } : {};
  const manualResultPayload = detail?.education && manualEducationResult.trim()
    ? { manualEducationResult: manualEducationResult.trim() } : {};

  function createProfile(person) {
    stageProfileFiling(scan.documentId, {
      category, subcategory, linkedMemberIds: links, extracted: reviewDefaults(fields), identityVerified, ...correctionPayload,
      ...manualResultPayload,
      ...(customFields.length && { customFields }),
    });
    navigate("/family/add", { state: { documentDraft: {
      id: scan.documentId, name: person.name, dateOfBirth: person.dateOfBirth,
    } } });
  }

  async function save(action) {
    if (busy || !memberId || (needsWarrantyConfirmation && !keepSeparateWarranty)) return;
    const decision = typeof action === "string" ? action : undefined;
    if (replacementTarget && (decision !== "replace" || replacement?.documentId !== replacementTarget.documentId)) return;
    setPhase("saving");
    setBusy(true);
    setError("");
    try {
      if (decision !== "replace" && await checkSharedAadhaar(detail?.extracted?.documentType)) return;
      const record = await saveScanReview(scan.documentId, {
        memberId, category, subcategory, linkedMemberIds: links, extracted: reviewDefaults(fields),
        identityVerified, ...correctionPayload,
        ...manualResultPayload,
        ...(productChoice && { householdDevices: [productChoice], keepSeparateWarranty }),
        ...(customFields.length && { customFields }),
        ...(decision && { duplicateAction: decision }),
        ...(decision === "replace" && replacement && {
          replacementId: replacement.documentId, replacementRevision: replacement.revision,
        }),
        ...(decision === "keepBoth" && {
          reviewedDuplicates: Object.fromEntries(duplicate.candidates.map(({ documentId, revision }) => [documentId, revision])),
        }),
      });
      setDuplicate(null);
      if (record.cancelled) {
        if (record.cleanupPending) {
          setError("The existing document is unchanged. Try cancelling again to finish cleaning up this upload.");
          setPhase("duplicate");
          setDuplicate(duplicate);
        } else onDone();
        return;
      }
      setSaved(record);
      if (record.cleanupPending) setError("Document replaced. Cleanup of the previous file is pending.");
      if (bloodDonation) {
        if (memberId !== bloodDonation.memberId) {
          setError("Document saved under another family member, so it was not added to the blood donation.");
        } else {
          try {
            await linkBloodDonationCertificate(bloodDonation, record.documentId || scan.documentId);
            onDonationLinked?.();
          } catch {
            setError("Document saved. It could not be added to the blood donation. Open the donation and try again.");
          }
        }
      }
      window.dispatchEvent(new Event(DOCUMENT_SAVED));
      if (reminder) {
        try {
          await saveEvent({ title: rawTitle, startDate: reminder, endDate: reminder,
            allDay: true, recurrence: "none", kind: "reminder", category: category === "Insurance" ? "Insurance" : "Documents",
            reminderTime: "09:00", familyEvent: false });
          setReminderSaved(true);
        } catch {
          setError("Document saved. The reminder could not be created.");
        }
      }
      setPhase("saved");
    } catch (failure) {
      if (failure.duplicate) {
        showDuplicate(failure.duplicate);
      } else {
        setError(failure.message);
        setPhase(duplicate ? "duplicate" : "details");
      }
    } finally {
      setBusy(false);
    }
  }

  const missing = fields ? missingFieldCount(fields, fields.documentType) : 0;
  const extraFields = detail?.additionalFields ?? [];
  const hasDetails = hasExtractedValues(fields) || extraFields.length > 0;
  const rcNeedsVerification = fields?.documentType === "RC Book" && detail?.extractionOutcome === "partial";
  const unverifiedPolicyPages = detail?.validation?.unverifiedPageRanges || [];
  const policyConflicts = detail?.validation?.policyConflicts || [];
  // One patient's hospital papers uploaded together (medicalRecords.mjs): what is on which pages.
  const parts = bundleParts(detail);
  // The part the details were read from: the discharge summary, else the part with most pages (as the scanner reads it).
  const pagesOf = (part) => part.ranges.reduce((total, [from, to]) => total + to - from + 1, 0);
  const bundle = parts && { ...parts, lead: parts.parts.find(({ type }) => type === "discharge")
    || parts.parts.reduce((best, part) => pagesOf(part) > pagesOf(best) ? part : best) };
  const needsAttention = !hasDetails || missing > 0 || rcNeedsVerification || unverifiedPolicyPages.length > 0 || policyConflicts.length > 0;
  const edited = JSON.stringify(fields) !== JSON.stringify(reviewDefaults(detail?.extracted));
  const rawTitle = fields?.title?.trim() || fields?.documentType || detail?.fileName || scan.fileName;
  const title = detail?.education && fields?.title ? compactEducationTitle(rawTitle) : rawTitle;
  const relatedPeople = people.filter(({ filingRole, role }) =>
    filingRole === "related" && (!policy || role === "Insured member"));
  const knownPeople = new Set([...primaryPeople, ...relatedPeople].map(({ name }) => name.trim().toLowerCase()));
  const legacyNames = policy ? insuredNames : [...(detail?.extracted?.coveredMembers ?? []),
    ...(detail?.extracted?.nominees ?? []).map(({ name }) => name)];
  for (const name of legacyNames) {
    if (typeof name !== "string" || !name.trim()) continue;
    const key = name.trim().toLowerCase();
    if (knownPeople.has(key)) continue;
    relatedPeople.push({ name });
    knownPeople.add(key);
  }
  const connectionProfiles = profiles.filter(({ memberId: id }) => id !== memberId);
  const connectionSuggestions = phase === "connections" ? [...primaryPeople, ...relatedPeople].map((person) => ({
    person, matches: profileNameCandidates(person, profiles).filter(({ profile }) => profile.memberId !== memberId),
  })) : [];
  const advisor = policy && fields.advisorContact?.name && fields.advisorContact?.mobile ? fields.advisorContact : null;

  const offerAdvisor = phase === "saved" && Boolean(advisor);
  useEffect(() => {
    if (!offerAdvisor) return undefined;
    let active = true;
    getContactCategories().then((items) => { if (active && Array.isArray(items)) setContactCategories(items); }).catch(() => {});
    return () => { active = false; };
  }, [offerAdvisor]);
  // Category and role lists come from Important Contacts; the advisor defaults stay available if they fail to load.
  const advisorCategories = [...new Set([ADVISOR_CATEGORY, ...contactCategories.map(({ name }) => name)])];
  const advisorRoles = [...new Set([...(advisorCategory === ADVISOR_CATEGORY ? [ADVISOR_ROLE] : []),
    ...(contactCategories.find(({ name }) => name === advisorCategory)?.roles || [])])].filter((role) => role !== CUSTOM_CONTACT_ROLE);

  async function addAdvisor() {
    if (!advisor || !advisorRole || advisorSave?.busy || advisorSave?.complete) return;
    setAdvisorSave({ busy: true });
    try {
      const result = await saveInsuranceAdvisor({ ...advisor, category: advisorCategory, role: advisorRole });
      setAdvisorSave({ complete: true, message: result.alreadySaved
        ? "This mobile number is already in Important Contacts." : "Advisor added to Important Contacts." });
    } catch (failure) {
      setAdvisorSave({ error: failure.message });
    }
  }

  const aadhaarReview = phase === "details" && Boolean(fields?.aadhaar) && /aadhaa?r/i.test(fields.documentType || "");
  const missingAadhaarName = Boolean(fields?.aadhaar && Object.hasOwn(fields.aadhaar, "fullName") && !fields.aadhaar.fullName?.trim());
  const panReview = phase === "details" && fields?.documentType === "PAN Card";
  const reviewingDocument = phase === "details";
  const suggestedProfile = reviewingDocument && !choosingAadhaarProfile && primarySuggestions.length === 1 &&
    primarySuggestions[0].matches.length === 1 && !primarySuggestions[0].matches[0].birthDateConflict &&
    (aadhaarReview || sameNameSpelling(primarySuggestions[0].person.name, primarySuggestions[0].matches[0].displayName))
    ? primarySuggestions[0] : null;
  const unmatchedPeople = profilesReady && !resolution ? primarySuggestions.filter(({ matches }) => !matches.length) : [];
  // Close but not exact name matches (e.g. "V V S Abhiram" and "Abhiram"), shown as the same profile cards.
  const possibleMatches = !suggestedProfile && !choosingAadhaarProfile && !resolution
    ? primarySuggestions.filter(({ matches }) => matches.length) : [];

  const educationLayout = Boolean(detail?.education) || category === "Education & Work" ||
    /\beducation certificate\b/i.test(fields?.documentType || "");
  return <div className={reviewingDocument
    ? `fk-scan-review fk-extracted-review fk-aadhaar-review${aadhaarReview ? " fk-aadhaar-reference-review" : ""}${educationLayout && !aadhaarReview ? " fk-education-review" : ""}`
    : `fk-scan-review${phase === "saved" ? " fk-scan-saved" : ""}`}>
    {phase === "scan" ? <ScanProgress scan={detail ? { ...scan, ...detail } : scan} onDone={loadDetails} onChooseAnotherUpload={chooseAnotherUpload}
      restartBusy={busy} autoReview={!returnedToScan} doneLabel="Review details" /> : <>
      {!reviewingDocument && phase !== "saved" && <ol className="fk-scan-progress-steps" aria-label="Document steps">
        <li><span>1</span>Capture</li><li aria-current={["details", "connections"].includes(phase) ? "step" : undefined}>
          <span>2</span>Review</li><li aria-current={["ready", "saving"].includes(phase) ? "step" : undefined}><span>3</span>Save</li>
      </ol>}
      {phase === "details" && <>
        <header className="fk-review-screen-header">
          <button type="button" className="fk-aadhaar-review-back" aria-label="Back to scan status" disabled={busy}
            onClick={() => { setEditingAadhaar(false); setChoosingAadhaarProfile(false); setReturnedToScan(true); setPhase("scan"); }}>
            <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
          </button>
          <h2 className="fk-aadhaar-review-title">Review Document</h2>
        </header>
        <div className="fk-review-screen-scroll">
          {replacementTarget && <p>Replacing {replacementTarget.name || replacementTarget.fileName}</p>}
          <div className="fk-review-document-content">
          <div className="fk-review-original fk-aadhaar-review-identification">
            <span className="fk-review-file-icon"><FileText size={20} aria-hidden="true" /></span>
            <span className="fk-review-summary-copy"><strong>{fields?.documentType === "SSC Certificate" && detail?.education
              ? compactEducationTitle(fields.title?.split(" – ").at(-1) || fields.documentType) : fields?.documentType || "Document"}</strong><small>Original document available</small></span>
            {fields?.documentType && !/unknown|unclassified/i.test(fields.documentType)
              ? <span className="fk-aadhaar-review-badge fk-review-identified"><CheckCircle2 size={14} aria-hidden="true" /> Identified</span>
              : <span className="fk-aadhaar-review-badge"><Check size={14} aria-hidden="true" /> Check document type</span>}
          </div>
          <AadhaarReviewFields fields={fields || { documentType: detail?.extracted?.documentType || "Document", title }}
            originalFields={detail?.extracted} onApply={fields ? (editedFields) => {
              if (!birth) return setFields(editedFields);
              const name = editedFields.details.find(({ fieldKey }) => fieldKey === "childName")?.value?.trim() || "";
              const originalName = detail?.extracted?.details?.find(({ fieldKey }) => fieldKey === "childName")?.value || "";
              setFields({ ...editedFields, title: name ? `${name} – Birth Certificate` : "Birth Certificate",
                childNameSource: !name ? null : name === originalName ? detail.extracted.childNameSource : "user_entered" });
              if (name !== childName) {
                setMemberId("");
                setResolution(null);
              }
            } : undefined} documentId={scan.documentId}
            pan={panReview} aadhaar={aadhaarReview} education={detail?.education} canReveal={detail?.canRevealAadhaar} canRevealBankAccount={detail?.canRevealBankAccount}
            canRevealPan={detail?.canRevealPan}
            canRevealVoterId={detail?.canRevealVoterId}
            canRevealCasteCertificate={detail?.canRevealCasteCertificate}
            canRevealRationCard={detail?.canRevealRationCard}
            manualEducationResult={manualEducationResult}
            onManualEducationResult={detail?.education ? setManualEducationResult : undefined}
            editing={editingAadhaar} setEditing={setEditingAadhaar}
            educationLayout={educationLayout && !aadhaarReview}
            extraFields={aadhaarReview || panReview || (!discovery && (restrictedCertificate || birth || ["Passport", "Voter ID", "RC Book", "Ration Card", "Bank Details"].includes(fields?.documentType))) ? [] : extraFields.filter((field) =>
              field.originalValue || field.correctedValue || additionalCorrections[field.id])}
            additionalCorrections={additionalCorrections} onApplyAdditional={setAdditionalCorrections}
            notice={<>
              {(!aadhaarReview || needsAttention) && <div className="fk-review-notice" data-tone={needsAttention ? "attention" : "ready"} role="status">
                {needsAttention ? <TriangleAlert size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
                <div><strong>{needsAttention ? "Needs attention" : edited ? "Details updated" : "Ready to review"}</strong>
                  <p>{missingAadhaarName ? "Enter the cardholder’s name from the original Aadhaar card before saving."
                    : !hasDetails ? "No details were extracted. Check the original before filing."
                    : rcNeedsVerification ? "Check the vehicle identifiers against the original before saving."
                    : missing ? "Check the original for missing details." : "Check the details against the original before saving."}</p>
                </div>
              </div>}
              {detail?.candidateDiagnostics?.truncatedCount > 0 && <p role="status">Some extracted fields exceeded the document review limits.</p>}
              {detail?.candidateDiagnostics?.safetyRejectedCount > 0 && <p role="status">Some extracted fields were withheld for safety.</p>}
              {unverifiedPolicyPages.length > 0 && <p role="status">These pages still need review: {unverifiedPolicyPages.map(([first, last]) =>
                first === last ? first : `${first}–${last}`).join(", ")}. Open the original to check them before saving.</p>}
              {bundle && <p role="status">These {bundle.pageCount} pages are saved as one record for this patient: {bundleContents(detail).map((part) =>
                `${part.name} (${pagesText(part.ranges).toLowerCase()})`).join(", ")}. The details below are from the {bundle.lead.name.toLowerCase()} pages.</p>}
              {policyConflicts.length > 0 && <p role="status">Some policy values differ across pages. Check the original before saving.
                {policyConflicts.some(({ page }) => page) && ` Conflicts were found on pages ${[...new Set(policyConflicts.map(({ page }) => page).filter(Boolean))].join(", ")}.`}</p>}
            </>} />
          </div>
        {(!aadhaarReview || editingAadhaar) && <CustomDocumentFields fields={customFields}
          onChange={detail?.customFields ? setCustomFields : undefined} disabled={busy} />}
        <fieldset className="fk-review-filing"><legend>Record belongs to</legend>
        {(matchedProfile || suggestedProfile || unmatchedPeople.length > 0 || possibleMatches.length > 0) && primaryPeople[0]?.name && <p className="fk-review-document-name">
          {enteredChildName ? "Entered name" : "Name on document"}: <strong>{(suggestedProfile?.person || primaryPeople[0]).name}</strong></p>}
        {matchedProfile && <ReviewProfileCard match={matchedProfile}>
          <button type="button" className="fk-review-secondary" disabled={busy}
            onClick={() => setChoosingAadhaarProfile(true)}><ArrowLeftRight size={16} aria-hidden="true" /> Choose another</button>
        </ReviewProfileCard>}
        {suggestedProfile && <ReviewProfileCard match={suggestedProfile.matches[0]} possible>
          <button type="button" className="fk-review-secondary" disabled={busy}
            onClick={() => setChoosingAadhaarProfile(true)}><ArrowLeftRight size={16} aria-hidden="true" /> Choose another</button>
          <button type="button" className="fk-document-primary" disabled={busy}
            onClick={() => selectMember(suggestedProfile.matches[0].profile.memberId)}><CheckCircle2 size={16} aria-hidden="true" /> Confirm Match</button>
        </ReviewProfileCard>}
        {possibleMatches.map(({ person, matches }, index) => <div className="fk-review-possible-matches" key={index}>
          {primaryPeople.length > 1 && <p className="fk-review-document-name">{enteredChildName ? "Entered name" : "Name on document"}: <strong>{person.name}</strong></p>}
          {matches.map((match) => {
            const { profile, displayName, keepExistingOnConfirm, birthDateConflict } = match;
            return <ReviewProfileCard key={profile.memberId} match={match} possible>
              {matches.length === 1 && <button type="button" className="fk-review-secondary" disabled={busy}
                onClick={() => setChoosingAadhaarProfile(true)}><ArrowLeftRight size={16} aria-hidden="true" /> Choose another</button>}
              {/* Same action as before: a differently spelled name still goes through the name check. */}
              <button type="button" className="fk-document-primary" disabled={busy}
                onClick={() => {
                  if (sameNameSpelling(person.name, displayName) && !birthDateConflict) selectMember(profile.memberId);
                  else setResolution({ person, profile, displayName, keepExistingOnConfirm: profile.isConnected || restrictedCertificate || birth || bank || keepExistingOnConfirm, birthDateConflict, step: "compare" });
                }}><CheckCircle2 size={16} aria-hidden="true" /> Confirm Match</button>
            </ReviewProfileCard>;
          })}
          {matches.length > 1 && <button type="button" className="fk-review-secondary fk-review-choose-another" disabled={busy}
            onClick={() => setChoosingAadhaarProfile(true)}><ArrowLeftRight size={16} aria-hidden="true" /> Choose another</button>}
        </div>)}
        {resolution && <fieldset disabled={busy}>
          <legend>Name difference detected</legend>
          <p><strong>{enteredChildName ? "Child name entered by you" : "Name on uploaded document"}</strong></p>
          <p>{resolution.person.name} ({detail?.extracted?.documentType || "Document"})</p>
          <p><strong>Existing FamilyKit profile</strong></p>
          <p>{resolution.displayName}{resolution.profile.relationship ? ` (${resolution.profile.relationship})` : ""}</p>
          {resolution.profile.dateOfBirth && <p>Profile date of birth: {displayExtractedField(resolution.profile.dateOfBirth, "dateOfBirth")}</p>}
          {resolution.birthDateConflict && <p role="alert">The extracted birth date ({displayExtractedField(resolution.person.dateOfBirth, "dateOfBirth")}) differs from the profile. Check the original before confirming.</p>}
          {resolution.step === "compare" ? <>
            <p>Are both names referring to the same person?</p>
            <button type="button" className="fk-review-secondary" onClick={() => {
              if (resolution.keepExistingOnConfirm) selectMember(resolution.profile.memberId);
              else setResolution({ ...resolution, step: "name" });
            }}>Yes, same person</button>
            <button type="button" className="fk-review-secondary" onClick={() => {
              const { person, profile } = resolution;
              setRejected((previous) => [...previous, { person, id: profile.memberId }]);
              setResolution(null);
            }}>No, different person</button>
            <button type="button" className="fk-review-secondary" disabled={busy} onClick={discardDuplicate}>Discard and go Home</button>
          </> : <>
            <p>Which name should FamilyKit use for this profile?</p>
            <button type="button" className="fk-review-secondary" onClick={() => selectMember(resolution.profile.memberId)}>Keep existing profile name</button>
            {resolution.step === "rename" ? <button type="button" className="fk-review-secondary" onClick={renameProfile}>Confirm profile name update</button>
              : <button type="button" className="fk-review-secondary" onClick={() => setResolution({ ...resolution, step: "rename" })}>Use document name</button>}
            <button type="button" className="fk-review-secondary" onClick={() => setResolution({ ...resolution, step: "compare" })}>Back</button>
          </>}
        </fieldset>}
        {unmatchedPeople.map(({ person }, index) => (
          <ReviewProfileCard key={index} match={{ displayName: person.name }} missing>
            {!detail?.household && !restrictedCertificate && !birth && !bank && <button type="button" className="fk-document-primary" disabled={busy}
              onClick={() => createProfile(person)}><UserRoundPlus size={16} aria-hidden="true" /> Add Member to Family</button>}
          </ReviewProfileCard>
        ))}
        {!matchedProfile && !suggestedProfile && !possibleMatches.length && <label>{unmatchedPeople.length ? "Choose existing members" : "Family profile"}<select disabled={busy || !profilesReady} value={memberId} onChange={(event) => selectMember(event.target.value)}>
          <option value="">{unmatchedPeople.length ? "Person name" : "Choose a family profile"}</option>
          {profiles.map(({ memberId: id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>}
        {!profilesReady && !profileError && <p role="status">Loading family profiles…</p>}
        {profileError && <p role="alert">{profileError}</p>}
        {profileError && onRetryProfiles && <button type="button" className="fk-review-secondary" disabled={busy} onClick={onRetryProfiles}>Refresh family profiles</button>}
        <div className="fk-aadhaar-review-columns">
        <label>Category<select disabled={Boolean(detail?.education) || isIncomeOrEwsCertificate(fields?.documentType)} value={category} onChange={(event) => setCategory(event.target.value)}>
          {(fields?.documentType === "RC Book" ? [...categories, "Vehicles"]
            : categories)
            .map((value) => <option key={value} value={value}>{documentCategoryLabel(value)}</option>)}
        </select></label>
        <label>Subcategory{aadhaarReview ? <select value={subcategory === fields.documentType ? fields.documentType : ""}
          onChange={(event) => setSubcategory(event.target.value)}>
          <option value={fields.documentType}>{fields.documentType}</option>
          <option value="">Other…</option>
        </select> : <input readOnly={Boolean(detail?.education) || isIncomeOrEwsCertificate(fields?.documentType)}
          value={subcategory} maxLength={100} onChange={(event) => setSubcategory(event.target.value)} />}</label>
        {aadhaarReview && subcategory !== fields.documentType && <label className="fk-aadhaar-custom-subcategory">
          Custom subcategory<input value={subcategory} maxLength={100} onChange={(event) => setSubcategory(event.target.value)} />
        </label>}
        </div>

        </fieldset>
        {linkableDocument && (productDevices.length > 0 || singleProduct) && <fieldset className="fk-review-filing">
          <legend>{serviceReceipt ? "Link service receipt to a product" : "Product association"}</legend>
          <label>Product<select value={productChoice} onChange={(event) => {
            setDeviceChoice({ memberId, id: event.target.value });
            setKeepSeparateWarranty(false);
          }}>
            <option value="">Match automatically by serial number</option>
            {singleProduct && <option value="new">Create a product record</option>}
            {productDevices.map((device) => <option key={device.assetId} value={device.assetId}>
              {[device.productName, device.modelNumber, device.serialNumber].filter(Boolean).join(" / ") || "Saved device"}
            </option>)}
          </select></label>
          <small>Choose the product if the document has no serial number. Documents without a match stay separate.</small>
          {needsWarrantyConfirmation && <label className="fk-scan-review-check">
            <input type="checkbox" checked={keepSeparateWarranty}
              onChange={(event) => setKeepSeparateWarranty(event.target.checked)} />
            Keep this warranty alongside existing coverage.
          </label>}
        </fieldset>}
        {comparison && replacement && <fieldset className="fk-review-filing">
          <legend>Document ownership and replacement</legend>
          <p>Existing document owner: {ownerName || "Profile unavailable"}</p>
          <p>Currently selected family member: {memberId ? profileName : "No profile selected"}</p>
          <p>Saved document: {(comparison.education && compactEducationTitle(comparison.extracted?.title)) || comparison.extracted?.title || comparison.fileName}</p>
          <p>New document: {title}</p>
          <IdentityComparison previous={comparison.extracted} incoming={fields} />
          {conflict && <p role="alert">Ownership conflict. This document belongs to another family member. Replacing it cannot transfer ownership.</p>}
          {owner && memberId !== replacement.memberId && <button type="button" className="fk-review-secondary"
            onClick={() => selectMember(replacement.memberId)}>Confirm existing document owner</button>}
          <button type="button" className="fk-review-secondary" disabled={busy} onClick={discardDuplicate}>Cancel replacement</button>
          {duplicate.kind === "possible" && <button type="button" className="fk-review-secondary" disabled={!memberId || busy}
            onClick={() => save("keepBoth")}>Confirm this is a separate document</button>}
          <button type="button" className="fk-document-primary" disabled={busy || !memberId || conflict ||
            duplicate.candidates.filter(({ match }) => match === "exact" || match === "identity").length > 1}
            onClick={() => save("replace")}>Replace existing document</button>
        </fieldset>}
        <div className="fk-review-filing-actions">
          {policy && links.length > 0 && <p>Linked insured profiles: {profiles
            .filter((profile) => links.includes(profile.memberId)).map(({ name }) => name).join(", ")}</p>}
          {verificationRequired && <label className="fk-scan-review-check">
            <input type="checkbox" checked={identityVerified} onChange={(event) => setIdentityVerified(event.target.checked)} />
            I checked the original and confirmed this is a separate document.
          </label>}
          {!memberId && !suggestedProfile && !unmatchedPeople.length && !possibleMatches.length && <p>Choose the family profile this document belongs to.</p>}
          {!aadhaarReview && <button className="fk-review-secondary" type="button" disabled={!memberId}
            onClick={() => setPhase("connections")}>Review connections</button>}
          {!aadhaarReview && <small>Make sure all the details are right.</small>}
          {error && <p role="alert">{error}</p>}
        </div>
        </div>
        <footer className="fk-review-footer">
          <div className="fk-review-footer-actions">
            <button className="fk-review-secondary" type="button" onClick={original}>
              <FileText size={20} aria-hidden="true" /> View Original</button>
            {!comparison && <button type="button" className="fk-document-primary" disabled={!memberId || editingAadhaar || missingAadhaarName || (verificationRequired && !identityVerified) || (needsWarrantyConfirmation && !keepSeparateWarranty)} onClick={save}>
              {aadhaarReview && <Check size={20} aria-hidden="true" />}
              {aadhaarReview ? "Save Document" : edited ? "Save changes" : "Save document"}
            </button>}
          </div>
        </footer>
      </>}
      {phase === "connections" && <>
        <h3>Review Connections</h3>
        <fieldset><legend>People linked</legend>
          {connectionProfiles.map(({ memberId: id, name }) => <label key={id} className="fk-scan-review-check">
            <input type="checkbox" checked={links.includes(id)} onChange={(event) => {
              const checked = event.target.checked;
              setLinks((current) => checked ? [...(current ?? links), id] : (current ?? links).filter((value) => value !== id));
            }} /> {name}
          </label>)}
          {connectionSuggestions.map(({ person, matches }, index) => <p key={index}>
            {person.name}{person.role ? ` (${person.role})` : ""}{matches.length > 0 &&
              `: Possible profiles: ${matches.map(({ displayName, birthDateConflict }) =>
                birthDateConflict ? `${displayName} (check birth date)` : displayName).join(", ")}`}
          </p>)}
          <p>Links organize the record. Document access is managed separately.</p>
        </fieldset>
        {fields?.advisorContact?.name && <p>Advisor: {fields.advisorContact.name} {fields.advisorContact.mobile || ""}</p>}
        <button type="button" onClick={() => setPhase("details")}>Back</button>
        <button type="button" className="fk-document-primary" onClick={() => setPhase("ready")}>Continue</button>
      </>}
      {phase === "ready" && <>
        <h3>Ready to Save</h3><p>{title} will be filed under {profileName} in {documentCategoryLabel(category)}.</p>
        <label>Reminder date (optional)<input type="date" value={reminder} onChange={(event) => setReminder(event.target.value)} /></label>
        <button type="button" onClick={() => setPhase("connections")}>Back</button>
        {!comparison && <button type="button" className="fk-document-primary" disabled={missingAadhaarName || (verificationRequired && !identityVerified) || (needsWarrantyConfirmation && !keepSeparateWarranty)} onClick={save}>Save document</button>}
      </>}
      {phase === "saving" && <p role="status">Saving your document, reviewed details and connections...</p>}
      {phase === "sharedDuplicate" && sharedDuplicate && <>
        <div className="fk-review-notice" data-tone="attention" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            <h3>This Aadhaar card is already available</h3>
            <p>{sharedDuplicate.sharedByName || "A connected family member"} shared this document with you.</p>
          </div>
        </div>
        <p>Open the shared card to avoid saving a duplicate. Save your own copy if you need access after sharing ends.</p>
        <div className="fk-review-footer-actions">
          <button type="button" className="fk-document-primary" disabled={busy} onClick={() => {
            const query = new URLSearchParams({ "profile-document": sharedDuplicate.documentId });
            void discardAndNavigate(`/family/shared?memberId=${encodeURIComponent(sharedDuplicate.memberId)}&${query}`);
          }}>View shared document</button>
          <button type="button" className="fk-review-secondary" disabled={busy} onClick={() => {
            setSharedCopyApproved(true);
            setSharedDuplicate(null);
            setPhase("details");
          }}>Save my own copy</button>
        </div>
      </>}
      {phase === "duplicate" && duplicate && <>
        <div className="fk-review-notice" data-tone="attention" role="alert">
          <TriangleAlert size={18} aria-hidden="true" />
          <div>
            <h3>{duplicate.kind === "replacement-unavailable" ? "Replacement could not be verified"
              : duplicate.kind === "verified"
              ? `${replacement?.documentType || "Document"} already exists` : "Possible duplicate document"}</h3>
            <p>{duplicate.kind === "replacement-unavailable"
              ? "FamilyKit could not match this upload to the selected certificate. Cancel to keep the original."
              : ownerName ? `A matching document is already attached to ${ownerName}. Would you like to continue?`
                : "Review the matching saved document before continuing."}</p>
          </div>
        </div>
        {duplicate.candidates.length > 0 && <label>Saved document<select value={replacementId} onChange={(event) => setReplacementId(event.target.value)}>
          <option value="">Choose a saved document</option>
          {duplicate.candidates.map((candidate) => <option key={candidate.documentId} value={candidate.documentId}>
            {candidate.fileName || candidate.documentType || "Document"} ({candidate.match === "exact" ? "Identical file" : "Matching details"})
          </option>)}
        </select></label>}
        <div className="fk-review-footer-actions">
          <button type="button" className="fk-review-secondary" disabled={busy} onClick={discardDuplicate}>Cancel</button>
          {duplicate.kind !== "replacement-unavailable" &&
            <button type="button" className="fk-document-primary" disabled={!replacementId || busy} onClick={continueDuplicate}>Continue</button>}
        </div>
      </>}
      {phase === "saved" && <>
        <span className="fk-saved-tick" aria-hidden="true"><Check size={40} strokeWidth={3} /></span>
        <h3>Document Saved!</h3>
        <p className="fk-saved-lead">The document, details and connections have been saved in FamilyKit.</p>
        <div className="fk-saved-record">
          <span className="fk-saved-record-icon" aria-hidden="true"><FileText size={22} /></span>
          <div><strong>{title}</strong>
            <small>{documentCategoryLabel(category)} · {profileName}</small></div>
          <span className="fk-saved-badge"><CheckCircle2 size={13} aria-hidden="true" /> Saved</span>
        </div>
        {reminderSaved && <div className="fk-saved-reminder" role="status">
          <BellRing size={20} aria-hidden="true" />
          <div><strong>Reminder Created</strong><small>Reminder is created on {reminderDateLabel(reminder)} in calendar</small></div>
        </div>}
        {advisor && <section className="fk-saved-contact" aria-label="Important Contact">
          <header><span className="fk-saved-contact-icon" aria-hidden="true"><Contact size={18} /></span>
            <div><strong>Important Contact</strong><small>Make sure to add this contact in Important Contacts</small></div></header>
          <div className="fk-saved-contact-card">
            <div className="fk-saved-contact-person">
              <span className="fk-saved-contact-avatar" aria-hidden="true"><UserRound size="70%" fill="currentColor" strokeWidth={1} /></span>
              <div><strong>{advisor.name}</strong>
                <span><Phone size={14} aria-hidden="true" /> {advisor.mobile}</span>
                {advisor.email && <span><Mail size={14} aria-hidden="true" /> {advisor.email}</span>}</div>
            </div>
            {advisorSave?.complete ? <p role="status" className="fk-saved-contact-done"><CheckCircle2 size={16} aria-hidden="true" /> {advisorSave.message}</p> : <>
              <div className="fk-saved-contact-fields">
                <label>Category<span><select value={advisorCategory} disabled={advisorSave?.busy} onChange={(event) => {
                  setAdvisorCategory(event.target.value);
                  setAdvisorRole(event.target.value === ADVISOR_CATEGORY ? ADVISOR_ROLE : "");
                }}>{advisorCategories.map((name) => <option key={name} value={name}>{name}</option>)}</select>
                  <ChevronDown size={16} aria-hidden="true" /></span></label>
                <label>Role<span><select value={advisorRole} disabled={advisorSave?.busy} onChange={(event) => setAdvisorRole(event.target.value)}>
                  {!advisorRole && <option value="">Select role</option>}
                  {advisorRoles.map((role) => <option key={role} value={role}>{role}</option>)}</select>
                  <ChevronDown size={16} aria-hidden="true" /></span></label>
              </div>
              <button type="button" className="fk-document-primary" disabled={advisorSave?.busy || !advisorRole} onClick={addAdvisor}>
                <Contact size={16} aria-hidden="true" /> {advisorSave?.busy ? "Adding contact…" : "Add Important Contacts"}
              </button>
            </>}
            {advisorSave?.error && <p role="alert">{advisorSave.error}</p>}
          </div>
        </section>}
        <button type="button" className="fk-document-primary fk-saved-review-action fk-saved-view"
          onClick={() => {
            // The section's own screen for the document's family member, with the document's viewer opened on it where
            // that screen lists it (Identity types, Insurance, Money).
            const filed = { category, subcategory, ...saved };
            const destination = savedDocumentListRoute(filed, moneyGroupOf(filed));
            onDone();
            navigate(destination, { state: { selectedFamily: saved.memberId || memberId || "all-family",
              ...openDocumentOnArrival(destination, saved.documentId) } });
          }}>
          <FileText size={18} aria-hidden="true" /> View Record
        </button>
        <button type="button" className="fk-review-secondary fk-saved-review-action" onClick={onRestart}>
          <ScanLine size={18} aria-hidden="true" /> Scan other Document
        </button>
        {onNextOriginal && <button type="button" className="fk-document-primary fk-saved-review-done" onClick={onNextOriginal}>
          Review next document
        </button>}
      </>}
    </>}
    {busy && phase === "scan" && <p role="status">Loading extracted details...</p>}
    {error && !reviewingDocument && <p role="alert">{error}</p>}
  </div>;
}
