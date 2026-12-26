import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import DocumentScopeActions from "./components/DocumentScopeActions.jsx";
import { canonicalCategory, documentCategoryLabel } from "./components/documentCategoryLabels.mjs";
import { MoneyGrid, moneyGroups, moneyGroupOf } from "./components/MoneyGrid.jsx";
import { MoneyRecords, MoneySort } from "./components/MoneyRecords.jsx";
import BankAccounts from "./components/BankAccounts.jsx";

import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Download,
  EllipsisVertical,
  ScanLine,
  IdCard,
  Folder,
  Search,
  Plus,
  CalendarDays,
  History,
  KeyRound,
  ReceiptText,
  BookMarked,
  FileText,
  Trash2,
  GraduationCap,
  HeartPulse,
  HandHeart,
  Houses,
  Scale,
  UserRoundCheck,
  BadgeCheck,
  Plane,
  } from "lucide-react";

import { ImportantContactsIcon, MoneyIcon, NotesIcon, VehiclesIcon } from "./components/ReferenceIcons.jsx";
import useDocuments from "./components/useDocuments.js";
import { listPolicyNominees, scannerAvailable, scannerRequest } from "./api/documentScannerApi.js";
import { sharedNomineeGroups } from "./components/sharedNominees.mjs";
import IdentityDocumentList from "./components/IdentityDocumentList.jsx";
import IdentityDocumentIcon from "./components/IdentityDocumentIcon.jsx";
import SavedDocumentPreview, { FullDocumentViewer } from "./components/SavedDocumentPreview.jsx";
import EducationDocuments from "./components/EducationDocuments.jsx";
import WarrantyOriginals, { warrantyProductName } from "./components/WarrantyOriginals.jsx";
import HouseholdDeviceDetails from "./components/HouseholdDeviceDetails.jsx";
import { deleteScan, downloadScan } from "./api/documentScannerApi.js";
import ScannedDocumentCard from "./components/ScannedDocumentCard.jsx";
import InsurancePolicyCard from "./components/InsurancePolicyCard.jsx";
import { insuranceLineLabel, insurancePolicyType, orderInsuranceTypes, unknownPolicyType } from "./components/insurancePolicyTypes.mjs";
import { insuranceCardDisplay, insuranceCompanyDisplay } from "./components/insuranceCompanyDisplay.mjs";
import InsuranceSummary from "./components/InsuranceSummary.jsx";
import InsurancePolicyList from "./components/InsurancePolicyList.jsx";
import VehicleList from "./components/VehicleList.jsx";
import SavingSchemes from "./components/SavingSchemes.jsx";
import MoneyGroupSummary, { MONEY_GROUPS } from "./components/MoneyGroupSummary.jsx";
import { useVehicleDetails, vehicleRows } from "./components/vehicleRecords.mjs";
import InsuranceMemberPolicies from "./components/InsuranceMemberPolicies.jsx";
import { insuranceMemberIds } from "./components/insuranceMembers.mjs";
import BillRecordCard from "./components/BillRecordCard.jsx";
import BillDetails from "./components/BillDetails.jsx";
import BillPaymentHistory from "./components/BillPaymentHistory.jsx";
import VehicleRecordCard, { isVehicleRegistration } from "./components/VehicleRecordCard.jsx";
import VehicleRecordActions from "./components/VehicleRecordActions.jsx";
import HealthRecordCards, { groupMemberDocuments, MemberDocumentCards } from "./components/HealthRecordCards.jsx";
import PropertyRecordCard from "./components/PropertyRecordCard.jsx";
import PropertyList from "./components/PropertyList.jsx";
import { propertyRows } from "./components/propertyRecords.mjs";
import ProductList from "./components/ProductList.jsx";
import { productRows } from "./components/productRecords.mjs";
import VehicleOriginals, { isMotorPolicyCandidate, isPucDocument } from "./components/VehicleOriginals.jsx";
import { classifyVehicleTravelDocument, vehicleTravelFolder } from "./components/vehicleTravelDocuments.mjs";
import { documentSection, identitySection, identityType, identityTypes } from "./components/savedDocumentRoute.mjs";
import { reviewDocumentRows } from "./components/reviewDocumentFields.mjs";
export { documentSection } from "./components/savedDocumentRoute.mjs";
import VehicleTravelGroups from "./components/VehicleTravelGroups.jsx";
import { deleteDocument, downloadDocument, DOCUMENT_SAVED, OPEN_DOCUMENT_UPLOAD } from "./api/documentsApi.js";
import { CONNECTED_PROFILE_ID, connectionsEnabled, dependentProfileAction, listDependentProfiles } from "./api/familyConnectionsApi.js";
import SharedDocumentMutations from "./components/SharedDocumentMutations.jsx";
import useConnectedFamilyMember from "./components/useConnectedFamilyMember.js";
import ProfileAvatar from "./components/ProfileAvatar.jsx";

import { getFamilyMembers } from "./api/familyMembersApi.js";
import { listVaultItems } from "./api/vaultApi.js";
import { getDiaryEntries } from "./api/diaryApi.js";
import { listEvents } from "./api/eventsApi.js";
import { countEventEntries } from "./eventDates.js";
import { getFamilyImportantContacts } from "./api/importantContactsApi.js";
import { getNotes } from "./api/notesApi.js";
import { SELF_PROFILE_ID } from "./api/profilePicturesApi.js";
import { getFamilyKitProfile } from "./auth/authService.js";
import { getValidAccessToken } from "./auth/sessionManager.js";
import "./CategoriesPage.css";
import emptyDocumentsArt from "./assets/images/first-document-folder.svg";
import emptyWarrantiesArt from "./assets/images/warranties-empty.png";
import emptyVehiclesArt from "./assets/images/vehicles-empty.png";
import emptyHealthArt from "./assets/images/medical-records-empty.png";
import emptyPropertyArt from "./assets/images/property-empty.png";
import emptyBillsArt from "./assets/images/bills-renewals-empty.png";
import invoiceIcon from "./assets/images/4db75485-c10a-4574-b017-11775affeb6e.png";

// ==========================================
// CATEGORY DATA
// ==========================================

const healthDocumentName = (item) => item.title || item.subcategory || item.fileName;
const healthGroupName = (card) => card.title;
const healthOriginalUrl = async (item) => item.sharedSource
  ? (await dependentProfileAction("document", item.sharedSource)).url
  : item.scanStatus ? downloadScan(item.documentId) : downloadDocument(item.documentId);

export const categories = [
  {
    name: "Bills & Renewals",
    Icon: ReceiptText,
    background: "#FAF7F0",
    color: "#B89C10",
  },
  {
    name: "Diary",
    Icon: BookMarked,
    background: "#F1ECFB",
    color: "#6528C6",
    route: "/diary",
    loadRecords: () => getDiaryEntries(),
  },
  {
    name: "Documents",
    Icon: FileText,
    background: "#F0F6FB",
    color: "#2882C6",
    route: "/documents",
  },
  {
    name: "Education",
    Icon: GraduationCap,
    background: "#effbef",
    color: "#29c329",
  },
  {
    name: "Events",
    Icon: CalendarDays,
    background: "#FAF3F0",
    color: "#C66728",
    route: "/events",
    loadRecords: (signal) => listEvents(signal),
    countRecords: (events) => countEventEntries(events,
      new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date())),
  },
  {
    name: "Money",
    Icon: MoneyIcon,
    background: "#EFF0FB",
    color: "#283DC6",
  },
  {
    name: "Health & Reports",
    displayLabel: "Medical Records",
    Icon: HeartPulse,
    background: "#FAEFF6",
    color: "#C62882",
  },
  {
    name: "Important Contacts",
    Icon: ImportantContactsIcon,
    route: "/important-contacts",
    loadRecords: (signal) => getFamilyImportantContacts(signal),
    background: "#FAEFF0",
    color: "#C62828",
  },
  {
    name: "Insurance",
    Icon: HandHeart,
    background: "#EFF9FA",
    color: "#13A699",
  },
  {
    name: "Legal",
    Icon: Scale,
    background: "#F5F1ED",
    color: "#844B06",
  },
  {
    name: "Nominees",
    Icon: UserRoundCheck,
    background: "#FAEFFB",
    color: "#C628C1",
    route: "/nominees",
    loadRecords: listPolicyNominees,
  },
  {
    name: "Notes",
    Icon: NotesIcon,
    background: "#F5F9F0",
    color: "#78B219",
    route: "/notes",
    loadRecords: async () => (await getNotes()).notes || [],
  },
  {
    // End-to-end encrypted (Secure Vault Phase 2). Never shared, so no record count.
    name: "Passwords",
    Icon: KeyRound,
    background: "#EBE6F7",
    color: "#2D0B84",
    route: "/passwords",
    tileLabel: "End-to-end encrypted",
  },
  {
    name: "Property",
    Icon: Houses,
    background: "#F7EFFB",
    color: "#9E28C6",
  },
  {
    name: "Vehicles",
    Icon: VehiclesIcon,
    background: "#eaf0f5",
    color: "#526f8b",
  },
  {
    name: "Warranties",
    displayLabel: "Invoice & Warranties",
    Icon: BadgeCheck,
    background: "#F9EDF3",
    color: "#B31351",
  },
];

export const documentSections = [
  ["Identity & Personal", IdCard, "Documents"],
  ["Education & Work", GraduationCap, "Education"],
  ["Money", MoneyIcon, "Money"],
  ["Insurance", HandHeart, "Insurance"],
  ["Bills & Renewals", ReceiptText, "Bills & Renewals"],
  ["Invoice & Warranties", BadgeCheck, "Warranties"],
  ["Property", Houses, "Property"],
  ["Medical Records", HeartPulse, "Health & Reports"],
  ["Legal", Scale, "Legal"],
  ["Vehicle & Travel", VehiclesIcon, "Vehicles"],
  ["Other Documents", Folder, "Documents"],
];

export function reportCategoryOptions() {
  return {
    categories: categories.map(({ name, displayLabel }) => displayLabel || name),
    documentSections: documentSections.map(([name]) => name),
  };
}

export function documentCategoryAppearance(name) {
  const section = documentSections.find(([label]) => label === name);
  if (!section) return null;
  const [, Icon, theme] = section;
  const { color, background } = categories.find((category) => category.name === theme);
  return { Icon, color, background };
}

const identityOverviewTypes = identityTypes.filter((name) => name !== "Bank Passbook" && name !== "EWS Certificate");

// Product details keep the user's saved device links next to the extracted invoice or warranty.
const productDetailsOf = (response) => response.extracted && { ...response.extracted, householdLinks: response.household?.links };
const localDay = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");

function inDocumentSection(document, name) {
  return documentSection(document) === name || (name === identitySection && identityType(document) === "Bank Accounts");
}

const legalGroups = [
  ["estate", "Wills & Estate", "Wills · Succession Papers", /\b(?:wills?|testament|estate|succession|probate|legal heir)\b/i],
  ["attorney", "Powers of Attorney", "POA deeds · Authorizations", /\b(?:powers? of attorney|poa|authori[sz]ations?)\b/i],
  ["agreements", "Agreements & Affidavits", "Family settlements · Affidavits", /\b(?:agreements?|affidavits?|family settlements?)\b/i],
  ["notices", "Legal Notices & Orders", "Legal notices · Court orders", /\b(?:legal notices?|court orders?|summons|court judgments?)\b/i],
  ["guardianship", "Guardianship & Family Legal", "Guardianship · Consent papers", /\b(?:guardianship|consent|adoption|custody|birth certificate|ration card|marriage certificate|divorce)\b/i],
  ["other", "Other Legal Documents", "", null],
];

function legalGroupOf(item) {
  for (const value of [item.subcategory, item.documentType, item.title, item.fileName]) {
    if (!value) continue;
    const group = legalGroups.find(([, , , pattern]) => pattern?.test(value.replace(/[_-]+/g, " ")));
    if (group) return group[0];
  }
  return "other";
}

function categoryCountLabel(count) {
  if (count === 0) return "None";
  if (count === null) return "Unavailable";
  return count ?? "Loading…";
}

// ==========================================
// FAMILY FILTERS
// ==========================================

const DEFAULT_FAMILY_FILTERS = [
  { id: "all-family", label: "All Family" },
  { id: SELF_PROFILE_ID, label: "Me" },
];

function buildFamilyFilters(members) {
  const valid = (Array.isArray(members) ? members : []).filter(
    (member) => member?.memberId && member.memberId !== SELF_PROFILE_ID
  );
  const relationshipOf = (member) =>
    String(member.relationship || "Family Member").trim() || "Family Member";
  return [...DEFAULT_FAMILY_FILTERS, ...valid.map((member) => {
    const relationship = relationshipOf(member);
    return {
      id: member.memberId,
      name: member.name,
      connectedPhotoUrl: member.isConnected || member.shared ? member.photoUrl || null : undefined,
      label: relationship,
    };
  })];
}

// ==========================================
// CATEGORIES PAGE
// ==========================================

export default function CategoriesPage() {
  const navigate = useNavigate();
  const { pathname, search: locationSearch, state } = useLocation();
  const documentsOpen = pathname === "/documents";
  const [params, setParams] = useSearchParams();
  // Before Bills & Renewals had its own folder, the main Bills & Renewals category opened the combined folder.
  const requestedSection = canonicalCategory(params.get("section"));
  const section = documentSections.find(([name]) => name === (requestedSection === "Invoice & Warranties" &&
    params.get("category") === "1" ? "Bills & Renewals" : requestedSection));
  const mainCategory = documentsOpen && params.get("category") === "1"
    ? categories.find(({ name, route }) => !route && name === section?.[2]) : null;
  const vehicleTravelOpen = documentsOpen && !mainCategory && section?.[0] === vehicleTravelFolder;
  const vehicleTravelTiles = [["vehicle", "Vehicle", VehiclesIcon], ["travel", "Travel & Trips", Plane]];
  const vehicleTravelTile = vehicleTravelOpen ? vehicleTravelTiles.find(([id]) => id === params.get("vehicleTravel")) : null;
  const vehicleTravelGroupId = vehicleTravelTile ? params.get("vehicleTravelGroup") : null;
  const vehicleTravelOriginalId = vehicleTravelGroupId ? params.get("vehicleTravelOriginal") : null;
  // Vehicle tile: family summary → member's vehicles / one vehicle type → documents (same pattern as Insurance).
  const vehicleDocumentsOpen = vehicleTravelTile?.[0] === "vehicle" && !vehicleTravelGroupId;
  const educationJourney = section?.[0] === "Education & Work" && params.get("journey") === "1";
  const educationRecordsOpen = documentsOpen && section?.[0] === "Education & Work" && !educationJourney;
  const healthMain = mainCategory?.name === "Health & Reports";
  const medicalDocumentsOpen = documentsOpen && !healthMain && section?.[0] === "Medical Records";
  const otherDocumentsOpen = documentsOpen && section?.[0] === "Other Documents";
  const memberDocumentsOpen = medicalDocumentsOpen || otherDocumentsOpen;
  const propertyMain = mainCategory?.name === "Property";
  const propertyDocumentsOpen = documentsOpen && !propertyMain && section?.[0] === "Property";
  const legalDocumentsOpen = documentsOpen && !mainCategory && section?.[0] === "Legal";
  const legalGroup = legalDocumentsOpen ? legalGroups.find(([id]) => id === params.get("legalGroup")) : null;
  const [legalActionsOpen, setLegalActionsOpen] = useState(false);
  const billsMain = mainCategory?.name === "Bills & Renewals";
  const billTypes = [
    ["All", null], ["Power", /\b(?:power|electricity|electric|energy)\b/i],
    ["Internet", /\b(?:internet|broadband|wi[ -]?fi|fiber|fibre)\b/i],
    ["Recharge", /\b(?:recharge|top[ -]?up|prepaid)\b/i],
    ["Subscriptions", /\bsubscriptions?\b/i],
  ];
  const billType = billTypes.find(([name]) => name === params.get("billType")) || billTypes[0];
  const insuranceSection = section?.[0] === "Insurance";
  const insuranceMain = insuranceSection && mainCategory?.name === "Insurance";
  const insuranceDocumentsOpen = insuranceSection && !insuranceMain;
  const insuranceOriginalId = insuranceSection ? params.get("policy") : null;
  const originalsMemberParam = otherDocumentsOpen ? "otherMember" : "healthMember";
  const originalsMemberId = healthMain || memberDocumentsOpen ? params.get(originalsMemberParam) : null;
  const memberOriginalsOpen = originalsMemberId !== null;
  const showEducationSelfName = educationRecordsOpen || educationJourney;
  const loadSelfProfile = showEducationSelfName || healthMain || memberDocumentsOpen || propertyMain || propertyDocumentsOpen || (documentsOpen && section?.[0] === "Invoice & Warranties") || Boolean(vehicleTravelTile) || section?.[0] === identitySection || insuranceDocumentsOpen || section?.[0] === "Money";
  const [selfProfile, setSelfProfile] = useState(null);
  useEffect(() => {
    if (!loadSelfProfile) return;
    let active = true;
    async function loadName() {
      try {
        const profile = await getFamilyKitProfile(await getValidAccessToken());
        if (active) setSelfProfile(profile);
      } catch {
        if (active) setSelfProfile(null);
      }
    }
    loadName();
    return () => { active = false; };
  }, [loadSelfProfile]);
  const educationMemberId = educationJourney ? params.get("member") : null;
  const identityOpen = section?.[0] === identitySection;
  const financeOpen = section?.[0] === "Money";
  // Money opens the same Money screen from Documents and from the main Categories page; category=1 is kept so
  // Back still returns to Categories.
  const moneyParams = (extra) => ({ section: "Money", ...(mainCategory ? { category: "1" } : {}), ...extra });
  const moneyGroup = financeOpen && moneyGroups.find(([name]) => name === (params.get("group") || params.get("type")))?.[0];
  const moneyFilter = params.get("moneyFilter") || (moneyGroup === "Cards" ? "Credit Card" : "All");
  const selectMoneyFilter = value => setParams(moneyParams({ group: moneyGroup, moneyFilter: value }), { replace: true });
  const householdJourney = documentsOpen && section?.[0] === "Invoice & Warranties" &&
    (params.get("household") === "1" || params.has("device"));
  const householdOpen = scannerAvailable && householdJourney;
  const householdAssetId = householdOpen ? params.get("device") : null;
  const requestedType = identityOpen ? params.get("type") : null;
  const selectedType = identityTypes.includes(requestedType) ? requestedType : null;
  const recordId = documentsOpen ? params.get("record") : null;
  const billPaymentOpen = Boolean(billsMain && recordId && params.get("payment") === "1");
  const billHistoryOpen = billsMain && !recordId && params.get("billHistory") === "1";
  const previewPhase = params.get("paymentPreview");
  const billPaymentPreview = import.meta.env.DEV && billPaymentOpen && ["processing", "confirmed"].includes(previewPhase)
    ? previewPhase : null;
  const showRecordDetails = params.get("view") === "1";
  const { documents, error: documentsError } = useDocuments(true, true, documentsOpen);
  // Education and Insurance use their own summary screens; the generic attention list does not open there.
  // Documents → Invoice & Warranties is product-wise; the main Invoice & Warranties category keeps its device screen.
  const invoiceDocumentsOpen = documentsOpen && !mainCategory && section?.[0] === "Invoice & Warranties" && !householdJourney;
  const attentionHidden = ["Education & Work", "Insurance", "Property"].includes(section?.[0]) || invoiceDocumentsOpen;
  const showingAttention = documentsOpen && params.get("attention") === "1" && !attentionHidden;
  const [attention, setAttention] = useState([]);
  const [attentionError, setAttentionError] = useState("");
  useEffect(() => {
    if (!documentsOpen || !scannerAvailable) return;
    let controller;
    let timer;
    function refresh() {
      window.clearTimeout(timer);
      controller?.abort();
      const request = new AbortController();
      controller = request;
      scannerRequest("?attention=1", { signal: request.signal }).then((result) => {
        if (request.signal.aborted) return;
        setAttention(result.attention || []);
        setAttentionError("");
        if (result.pending) timer = window.setTimeout(refresh, 3000);
      }).catch(() => {
        if (!request.signal.aborted) setAttentionError("Document alerts are unavailable.");
      });
    }
    refresh();
    window.addEventListener(DOCUMENT_SAVED, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      controller?.abort();
      window.removeEventListener(DOCUMENT_SAVED, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [documentsOpen]);
  const [downloadError, setDownloadError] = useState("");
  const [previewActionsId, setPreviewActionsId] = useState(null);
  const [vehicleActionItem, setVehicleActionItem] = useState(null);
  const [insuranceActionRecords, setInsuranceActionRecords] = useState(null);
  const [memberActionRecords, setMemberActionRecords] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [documentScope, setDocumentScope] = useState(null);

  const [requestedFamily, setSelectedFamily] =
    useState(state?.selectedFamily || "all-family");
  const [managedMembers, setManagedMembers] = useState([]);
  const [sharedMembers, setSharedMembers] = useState([]);
  const [sharedDocumentResults, setSharedDocuments] = useState([]);
  const [familyRetry, setFamilyRetry] = useState(0);
  useEffect(() => {
    const refresh = () => setFamilyRetry(value => value + 1);
    window.addEventListener(DOCUMENT_SAVED, refresh);
    return () => window.removeEventListener(DOCUMENT_SAVED, refresh);
  }, []);
  const connectedMember = useConnectedFamilyMember(true, familyRetry);
  const connectedOwnerId = connectedMember?.memberId;
  const sharedDocuments = sharedDocumentResults.map((item) => ({
    ...item,
    memberId: item.sharedSource.memberId === SELF_PROFILE_ID && connectedOwnerId ? connectedOwnerId : item.memberId,
    sharedByName: connectedMember?.name,
  })).filter(item => !(item.duplicateOf || []).some(id => (documents || []).some(owned =>
    owned.documentId === id && owned.memberId === item.memberId && !owned.reviewPending)));
  const educationOpen = section?.[0] === "Education & Work";
  const educationProfileIds = educationOpen
    ? new Set([...(documents || []), ...sharedDocuments]
      .filter((item) => !item.reviewPending && documentSection(item) === "Education & Work")
      .map(({ memberId }) => memberId))
    : null;
  const selectedFamily = educationProfileIds && !educationProfileIds.has(requestedFamily)
    ? "all-family" : requestedFamily;
  const [sharedError, setSharedError] = useState("");
  const [sharedDocumentsError, setSharedDocumentsError] = useState("");
  const [familyError, setFamilyError] = useState("");
  const familyFilters = buildFamilyFilters([
    ...(connectedMember ? [connectedMember] : []),
    ...managedMembers.filter(({ memberId }) => memberId !== connectedMember?.linkedMemberId),
    ...sharedMembers.filter(({ memberId, isRecipientProfile }) => !isRecipientProfile && (memberId !== SELF_PROFILE_ID || !connectedOwnerId))
      .map((member) => ({ ...member, memberId: `shared:${member.memberId}`, shared: true })),
  ]);
  const [categoryRecords, setCategoryRecords] = useState({});

  useEffect(() => {
    if (!connectionsEnabled) return;
    const controller = new AbortController();
    setSharedError("");
    listDependentProfiles(controller.signal).then(({ members }) => {
      if (controller.signal.aborted) return;
      setSharedMembers(members);
      setSelectedFamily((previous) => {
        if (!previous.startsWith("shared:")) return previous;
        const match = members.find(({ memberId }) => previous === `shared:${memberId}`);
        return match?.isRecipientProfile ? SELF_PROFILE_ID : match ? previous : "all-family";
      });
    }).catch(() => { if (!controller.signal.aborted) setSharedError("Unable to load shared family profiles."); });
    return () => controller.abort();
  }, [familyRetry]);

  // Insurance lists a policy under every member it insures, so it needs every shared profile's documents
  // whichever member is selected (a floater shared from a spouse's account also covers me and our children).
  const sharedScope = insuranceDocumentsOpen || vehicleDocumentsOpen ? "all-family" : selectedFamily;
  useEffect(() => {
    const controller = new AbortController();
    const applicable = sharedMembers.filter(({ memberId, isRecipientProfile }) =>
      sharedScope === "all-family" || sharedScope === `shared:${memberId}` ||
      (isRecipientProfile && sharedScope === SELF_PROFILE_ID) ||
      (memberId === SELF_PROFILE_ID && sharedScope === connectedOwnerId));
    setSharedDocuments([]);
    setSharedDocumentsError("");
    if (!applicable.length) return;
    Promise.allSettled(applicable.map(async ({ memberId, isRecipientProfile }) => {
      const { documents: permitted } = await dependentProfileAction("open", { memberId }, controller.signal);
      return permitted.map(({ id, fileName, permissions, category, subcategory, duplicateOf }) => ({
        documentId: `shared:${memberId}:${id}`, fileName, memberId: isRecipientProfile ? SELF_PROFILE_ID : `shared:${memberId}`, category, subcategory,
        sharedSource: { memberId, documentId: id }, permissions, duplicateOf,
      }));
    })).then(async (results) => {
      if (controller.signal.aborted) return;
      const records = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
      let incomplete = results.some((result) => result.status === "rejected");
      let next = 0;
      async function loadDetails() {
        while (next < records.length && !controller.signal.aborted) {
          const index = next++;
          const item = records[index];
          if (!item.sharedSource.documentId.startsWith("scan:")) continue;
          try {
            const { details } = await dependentProfileAction("document", { ...item.sharedSource, action: "details" }, controller.signal);
            records[index] = { ...item, title: details.title || details.extracted?.title || item.title,
              documentType: details.extracted?.documentType,
              mime: details.mime, createdAt: details.createdAt, sharedDetails: details };
          } catch {
            incomplete = true;
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(4, records.length) }, loadDetails));
      if (controller.signal.aborted) return;
      setSharedDocuments(records);
      if (incomplete) setSharedDocumentsError("Some shared document details could not be loaded.");
    });
    return () => controller.abort();
  }, [sharedMembers, sharedScope, connectedOwnerId]);

  useEffect(() => {
    if (documentsOpen) return;
    const controller = new AbortController();

    categories.forEach(({ route, loadRecords }) => {
      if (!loadRecords) return;
      loadRecords(controller.signal).then((records) => {
        if (!controller.signal.aborted) {
          setCategoryRecords((previous) => ({ ...previous, [route]: records }));
        }
      }).catch(() => {
        if (!controller.signal.aborted) {
          setCategoryRecords((previous) => ({ ...previous, [route]: null }));
        }
      });
    });

    return () => controller.abort();
  }, [documentsOpen]);

  useEffect(() => {
    let cancelled = false;
    setFamilyError("");
    getFamilyMembers().then((members) => {
      if (cancelled) return;
      const filters = buildFamilyFilters(members);
      setManagedMembers(members);
      setSelectedFamily((previous) =>
        previous === CONNECTED_PROFILE_ID || previous.startsWith("shared:") || filters.some((filter) => filter.id === previous) ? previous : "all-family"
      );
    }).catch(() => {
      if (!cancelled) setFamilyError("Unable to load family members.");
    });
    return () => { cancelled = true; };
  }, [familyRetry]);

  const [searchOpen, setSearchOpen] =
    useState(false);

  const [searchText, setSearchText] =
    useState("");

  const [showAddMessage, setShowAddMessage] =
    useState(false);

  // ==========================================
  // SEARCH FILTER
  // ==========================================

  const filteredCategories = categories.filter(
    (category) =>
      (category.displayLabel ?? category.name)
        .toLowerCase()
        .includes(searchText.toLowerCase())
  );

  // ==========================================
  // CATEGORY NAVIGATION
  // ==========================================

  const selectedDocuments = documents && [...documents, ...sharedDocuments].filter(
    // Insurance policies (own and shared) are listed under the members they insure, which needs their extracted
    // details: they are matched to the selected member when the policies are grouped below.
    // Properties likewise are listed under the owners named on their deeds and receipts.
    (item) => (insuranceDocumentsOpen && inDocumentSection(item, "Insurance")) || vehicleDocumentsOpen ||
      (propertyDocumentsOpen && inDocumentSection(item, "Property")) ||
      (invoiceDocumentsOpen && inDocumentSection(item, "Invoice & Warranties")) ? true : (
    ({ memberId, linkedMemberIds, category, sharedSource }) => selectedFamily === "all-family" ||
      ((selectedFamily !== CONNECTED_PROFILE_ID || sharedSource) && (memberId === selectedFamily ||
        ((documentsOpen || category === "Insurance") && Array.isArray(linkedMemberIds) && linkedMemberIds.includes(selectedFamily))))
    )(item)
  );
  const insuranceDocuments = insuranceDocumentsOpen
    ? [...(documents || []), ...sharedDocuments].filter((item) => inDocumentSection(item, "Insurance")) : [];
  const insuranceDetailsKey = JSON.stringify(insuranceDocuments.filter((item) =>
    item.scanStatus === "READY" && !item.sharedSource && !item.reviewPending)
    .map(({ documentId, revision, updatedAt }) => [documentId, revision, updatedAt]));
  const [insuranceTypes, setInsuranceTypes] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const queue = JSON.parse(insuranceDetailsKey);
    const types = new Map();
    let next = 0;
    async function readTypes() {
      while (next < queue.length && !controller.signal.aborted) {
        const [documentId] = queue[next++];
        try {
          const { extracted } = await scannerRequest(`/${encodeURIComponent(documentId)}`, { signal: controller.signal });
          types.set(documentId, extracted);
        } catch {
          // The document remains accessible with an unspecified type.
        }
      }
    }
    Promise.all(Array.from({ length: Math.min(queue.length, 4) }, readTypes)).then(() => {
      if (!controller.signal.aborted) setInsuranceTypes({ key: insuranceDetailsKey, types });
    });
    return () => controller.abort();
  }, [insuranceDetailsKey]);

  const storedTypes = insuranceTypes?.key === insuranceDetailsKey ? insuranceTypes.types : null;
  const typeOfPolicy = (item) => insurancePolicyType(item, item.sharedDetails?.extracted || storedTypes?.get(item.documentId));
  const policyTypeOptions = [...new Set(insuranceDocuments.map(typeOfPolicy))].sort((a, b) => a.localeCompare(b));
  const requestedPolicyType = params.get("policyType");
  const selectedPolicyType = policyTypeOptions.includes(requestedPolicyType) ? requestedPolicyType : "";
  const warrantyOriginalsId = householdOpen && !householdAssetId ? params.get("originals") : null;
  const emptyWarranties = householdJourney && !warrantyOriginalsId && !householdAssetId && !recordId && !showingAttention &&
    !documentsError && Boolean(selectedDocuments) && !selectedDocuments.some((item) =>
      inDocumentSection(item, "Invoice & Warranties"));
  const warrantyList = householdOpen && !householdAssetId && !recordId && !showingAttention;
  const scopedAttention = [...new Map(attention.filter(({ memberId, linkedMemberIds }) =>
    selectedFamily === "all-family" || (selectedFamily !== CONNECTED_PROFILE_ID &&
      (memberId === selectedFamily || linkedMemberIds?.includes(selectedFamily))))
    .map((item) => [item.documentId, item])).values()];
  const visibleAttention = section
    ? scopedAttention.filter((item) => documentSection(item) === section[0]) : scopedAttention;

  const documentCount = documentsError ? null : selectedDocuments?.length;
  const otherFamilySelected = !["all-family", SELF_PROFILE_ID].includes(selectedFamily);
  const isPersonalCategory = (category) => ["/diary", "/notes", "/passwords"].includes(category.route);

  function countForCategory(category) {
    if (category.route === "/documents") return documentCount;
    const categorySection = category.name === "Warranties" ? "Invoice & Warranties"
      : documentSections.find(([, , theme]) => theme === category.name)?.[0];
    if (categorySection) {
      if (documentsError) return null;
      return selectedDocuments && new Set(selectedDocuments
        .filter((item) => inDocumentSection(item, categorySection))
        .map((item) => item.sharedSource?.documentId ?? item.documentId)).size;
    }
    const records = categoryRecords[category.route];
    if (!records) return records;
    if (category.route === "/nominees") return new Set([...records, ...sharedNomineeGroups(sharedDocuments)]
      .map(({ name }) => name.normalize("NFKC").trim().toLowerCase())).size;
    if (category.route === "/important-contacts") return records.length;
    const matchingRecords = category.route === "/events" && otherFamilySelected ? records.filter(({ familyEvent }) => familyEvent === true)
      : selectedFamily === "all-family" ? records : records.filter(
      ({ memberId }) => (memberId || SELF_PROFILE_ID) === selectedFamily
    );
    return category.countRecords ? category.countRecords(matchingRecords) : matchingRecords.length;
  }
  const query = searchText.trim().toLowerCase();
  const matches = selectedDocuments?.filter(({ fileName, title }) =>
    billHistoryOpen || [fileName, title].some((value) => value?.toLowerCase().includes(query)));
  const identityOverview = identityOpen && !selectedType;
  const vehicleTravelRecords = vehicleTravelOpen ? matches?.flatMap((document) => {
    const classification = classifyVehicleTravelDocument(document, documentSection(document));
    return classification ? [{ document, ...classification }] : [];
  }) : null;
  const visibleVehicleTravelRecords = vehicleTravelRecords?.filter(({ group }) =>
    !vehicleTravelTile || group === vehicleTravelTile[0]);
  // Motor policies filed under Insurance belong with their vehicle too; their saved details confirm the policy type.
  const motorPolicyCandidates = vehicleDocumentsOpen ? (matches || []).filter((item) => inDocumentSection(item, "Insurance") &&
    !vehicleTravelRecords?.some(({ document }) => document.documentId === item.documentId) &&
    [unknownPolicyType, "Vehicle Insurance"].includes(insurancePolicyType(item, item.sharedDetails?.extracted))) : [];
  // Vehicles are listed under the owner / licence holder named on them, so every family vehicle document is loaded.
  const vehicleDetails = useVehicleDetails(vehicleDocumentsOpen
    ? [...(visibleVehicleTravelRecords || []), ...motorPolicyCandidates.map((document) => ({ document, type: "Vehicle Insurance" }))] : null);
  const propertyDetails = useVehicleDetails(propertyDocumentsOpen
    ? (matches || []).filter((item) => inDocumentSection(item, "Property")).map((document) => ({ document })) : null);
  const productDetails = useVehicleDetails(invoiceDocumentsOpen
    ? (matches || []).filter((item) => inDocumentSection(item, "Invoice & Warranties")).map((document) => ({ document })) : null,
  productDetailsOf);
  const vehicleTravelOriginal = vehicleTravelOriginalId && visibleVehicleTravelRecords?.find(
    ({ document }) => document.documentId === vehicleTravelOriginalId)?.document;
  const sectionDocuments = vehicleTravelOpen ? visibleVehicleTravelRecords?.map(({ document }) => document)
    : matches?.filter((document) => inDocumentSection(document, section?.[0]) &&
    (!selectedPolicyType || insuranceOriginalId || typeOfPolicy(document) === selectedPolicyType) &&
    (!legalGroup || legalGroupOf(document) === legalGroup[0]) &&
    (!moneyGroup || moneyGroupOf(document) === moneyGroup) &&
    (!selectedType || identityType(document) === selectedType) &&
    (!billsMain || recordId || !billType[1] || billType[1].test([document.subcategory, document.title, document.fileName]
      .filter(Boolean).join(" ").replace(/_/g, " "))));
  const legalRelated = legalGroup ? matches?.filter((item) =>
    inDocumentSection(item, section[0]) && legalGroupOf(item) !== legalGroup[0]) : null;
  const legalRecord = legalGroup && recordId ? sectionDocuments?.find(({ documentId }) => documentId === recordId) : null;
  const legalActionRecords = legalGroup && sectionDocuments?.filter((item) =>
    (!recordId || item.documentId === recordId) && !item.sharedSource && !item.reviewPending);

  function openLegalGroup(id) {
    setLegalActionsOpen(false);
    setSearchOpen(false);
    setSearchText("");
    setParams(id ? { section: section[0], legalGroup: id } : { section: section[0] });
  }

  function renderLegalGroups(records, label) {
    return <div className="fk-cat-legal-groups" aria-label={label}>
      {legalGroups.map(([id, title, subtitle]) => {
        const count = new Set(records.filter((item) => legalGroupOf(item) === id)
          .map((item) => item.sharedSource?.documentId ?? item.documentId)).size;
        return count > 0 && <button key={id} className="fk-cat-document-tile" type="button" onClick={() => openLegalGroup(id)}>
          <span className="fk-cat-document-tile-icon"><Scale size={20} aria-hidden="true" /></span>
          <span className="fk-cat-legal-caption"><strong>{title}</strong>
            {subtitle && <span>{subtitle}</span>}
            <small>{count} {count === 1 ? "original file" : "original files"}</small>
          </span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>;
      })}
    </div>;
  }
  const vehiclesMain = mainCategory?.name === "Vehicles";
  const vehicleId = vehiclesMain ? params.get("vehicle") : null;
  const emptyVehicles = vehiclesMain && !vehicleId && !query && !recordId && !showingAttention &&
    !documentsError && sectionDocuments?.length === 0;
  const emptyHealth = healthMain && !memberOriginalsOpen && !query && !recordId && !showingAttention &&
    !documentsError && sectionDocuments?.length === 0;
  const emptyProperty = propertyMain && !query && !recordId && !showingAttention &&
    !documentsError && sectionDocuments?.length === 0;
  const emptyBills = billsMain && !billHistoryOpen && !recordId && !showingAttention && !documentsError && sectionDocuments?.length === 0;
  const memberOriginalGroups = memberOriginalsOpen ? [...groupMemberDocuments(sectionDocuments || [])].map(([id, originals]) => ({
    card: { id: id || "", title: id === SELF_PROFILE_ID ? selfProfile?.yourName || state?.healthTitle || "Me"
      : familyFilters.find((profile) => profile.id === id)?.name || (id === originalsMemberId ? state?.healthTitle : null) || "Family member",
    device: { memberId: id } }, documents: originals,
  })) : [];
  const memberOriginalGroup = memberOriginalGroups.find(({ card }) => card.id === originalsMemberId);
  const folderOriginalsOpen = memberDocumentsOpen && memberOriginalsOpen;
  const folderRecordOpen = folderOriginalsOpen && Boolean(recordId);
  const folderRecord = folderRecordOpen && memberOriginalGroup?.documents.find(({ documentId }) => documentId === recordId);
  const relatedMemberDocuments = folderOriginalsOpen
    ? memberOriginalGroups.filter((group) => group !== memberOriginalGroup).flatMap(({ documents: originals }) => originals) : [];
  const insuranceDocumentGroups = new Map();
  // Every profile in the family strip, including profiles shared from another account (e.g. a mother-in-law).
  const familySources = new Map([...managedMembers.map((member) => [member.memberId, member]),
    ...sharedMembers.map((member) => [`shared:${member.memberId}`, member]),
    ...(connectedMember ? [[connectedMember.memberId, connectedMember]] : [])]);
  const insuranceMatchProfiles = [{ memberId: SELF_PROFILE_ID, name: "Me", matchName: selfProfile?.yourName, dateOfBirth: selfProfile?.dateOfBirth },
    ...familyFilters.filter(({ id, name }) => id !== "all-family" && id !== SELF_PROFILE_ID && name)
      .map(({ id, name }) => ({ memberId: id, name, dateOfBirth: familySources.get(id)?.dateOfBirth }))];
  if (insuranceDocumentsOpen) {
    for (const item of sectionDocuments || []) {
      if (item.reviewPending) continue;
      const details = storedTypes?.get(item.documentId);
      const policy = details?.policy || item.policy || {};
      const insurer = policy.insurer?.trim();
      const plan = policy.planName?.trim();
      const number = String(policy.policyNumber || "").trim();
      const type = typeOfPolicy(item);
      const key = insurer && /\d/.test(number) && /^[\w /.-]+$/.test(number) && !/x{2,}/i.test(number)
        ? JSON.stringify([insurer.toLowerCase(), number.toUpperCase().replace(/\s/g, "")]) : item.documentId;
      const group = insuranceDocumentGroups.get(key) || {
        card: { id: item.documentId, title: insurer || plan || (type === unknownPolicyType ? "Insurance Document" : `${type} Policy`),
          device: { memberId: item.memberId } },
        plan: insurer ? plan : "", type, number,
        insured: (Array.isArray(details?.coveredMembers) ? details.coveredMembers.find(Boolean) : null) || policy.policyholder,
        documents: [], members: [], caption: "",
      };
      const extracted = item.sharedDetails?.extracted || details;
      group.members = [...new Set([...group.members, ...insuranceMemberIds(item, extracted, type, insuranceMatchProfiles)])];
      group.caption ||= typeof extracted?.title === "string" ? extracted.title.trim() : "";
      group.documents.push(item);
      insuranceDocumentGroups.set(key, group);
    }
  }
  const insuranceCards = [...insuranceDocumentGroups.values()];
  // A summary tile opens every policy of that line across the family (only lines that have policies).
  const insuranceLineTypes = orderInsuranceTypes(new Set(insuranceCards.map(({ type }) => type)));
  const requestedInsuranceLine = params.get("insuranceLine");
  const insuranceLineType = requestedInsuranceLine && (insuranceLineTypes.includes(requestedInsuranceLine)
    ? requestedInsuranceLine : insuranceLineTypes[0]);
  const insuranceLineOpen = insuranceDocumentsOpen && selectedFamily === "all-family" && Boolean(insuranceLineType) &&
    !insuranceOriginalId && !recordId && !showingAttention;
  // All Family opens the family summary; picking a member keeps the policy cards.
  const insuranceSummaryOpen = insuranceDocumentsOpen && selectedFamily === "all-family" && !insuranceLineOpen && !insuranceOriginalId && !recordId && !showingAttention;
  const insuranceMemberOpen = insuranceDocumentsOpen && selectedFamily !== "all-family" && !insuranceOriginalId && !recordId && !showingAttention;
  // One row per policy for the member and policy-line screens.
  const insurancePolicyRow = ({ card, type, plan, caption, number, members, documents: originals }) => {
      const item = originals[0];
      const policy = item.sharedDetails?.extracted?.policy || storedTypes?.get(item.documentId)?.policy || item.policy || {};
      const company = insuranceCompanyDisplay(policy.insurer) || card.title;
      // Every row names the policy: the plan, else the printed title, else the policy type.
      const title = caption && !/^(?:[\p{L} ]+ )?insurance policy$/iu.test(caption) &&
        ![company, policy.insurer].some((value) => value && value.toLowerCase() === caption.toLowerCase()) ? caption : "";
      const typeName = type === unknownPolicyType ? "Insurance Policy"
        : `${type === "Vehicle Insurance" ? "Motor Insurance" : type} Policy`;
      return { id: card.id, type, documents: originals, company, members,
        plan: plan || policy.planName?.trim() || title || typeName, number: number || String(policy.policyNumber || "").trim() };
  };
  // A member's policies: the ones that insure them.
  const insuranceMemberPolicies = insuranceMemberOpen
    ? insuranceCards.filter(({ members }) => members.includes(selectedFamily)).map(insurancePolicyRow) : [];
  const insuranceLinePolicies = insuranceLineOpen ? insuranceCards.map(insurancePolicyRow) : [];
  const insuranceLineCount = insuranceLinePolicies.filter(({ type }) => type === insuranceLineType).length;
  const motorPolicies = vehicleDetails ? motorPolicyCandidates.filter((item) =>
    insurancePolicyType(item, item.sharedDetails?.extracted || vehicleDetails.get(item.documentId)) === "Vehicle Insurance")
    .map((document) => ({ document, type: "Vehicle Insurance" })) : [];
  const vehicleList = vehicleDocumentsOpen && vehicleDetails
    ? vehicleRows([...(visibleVehicleTravelRecords || []), ...motorPolicies], vehicleDetails, insuranceMatchProfiles) : [];
  const vehicleScreen = vehicleDocumentsOpen && !recordId && !showingAttention;
  // Vehicle-wise: the family's (or the selected member's) vehicles; a vehicle opens its own document list.
  const vehicleShown = selectedFamily === "all-family" ? vehicleList : vehicleList.filter(({ members }) => members.includes(selectedFamily));
  const vehicleItemId = vehicleScreen ? params.get("vehicleItem") : null;
  const vehicleItem = vehicleItemId ? vehicleList.find(({ id }) => id === vehicleItemId) : null;
  const vehicleCount = vehicleShown.filter(({ type }) => type !== "Driving Licence").length;
  const stripProfiles = familyFilters.filter(({ id }) => id !== "all-family")
    .map((profile) => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName || "" } : profile);
  // Property-wise: the family's (or the selected member's) properties; a property opens its details and documents.
  const propertyScreen = propertyDocumentsOpen && !recordId && !showingAttention;
  const propertyList = propertyScreen && propertyDetails
    ? propertyRows((sectionDocuments || []).filter((item) => !item.reviewPending), propertyDetails, insuranceMatchProfiles) : [];
  const propertyShown = selectedFamily === "all-family" ? propertyList
    : propertyList.filter(({ members }) => members.includes(selectedFamily));
  const propertyItemId = propertyScreen ? params.get("propertyItem") : null;
  const propertyItem = propertyItemId ? propertyList.find(({ id }) => id === propertyItemId) : null;
  // Product-wise: one card per product (its invoice, warranties and service receipts together), with warranty status.
  const productScreen = invoiceDocumentsOpen && !recordId && !showingAttention;
  const productList = productScreen && productDetails
    ? productRows(sectionDocuments || [], productDetails, insuranceMatchProfiles, localDay()) : [];
  const productShown = selectedFamily === "all-family" ? productList
    : productList.filter(({ members }) => members.includes(selectedFamily));
  const productItemId = productScreen ? params.get("productItem") : null;
  const productItem = productItemId ? productList.find(({ id }) => id === productItemId) : null;
  const insurancePolicies = insuranceSummaryOpen ? insuranceCards.map((group) => {
    const { card, type, documents: originals } = group;
    const item = originals[0];
    const details = item.sharedDetails?.extracted || storedTypes?.get(item.documentId);
    const policy = details?.policy || item.policy || {};
    const members = group.members;
    const covered = Array.isArray(details?.coveredMembers) ? details.coveredMembers.filter(Boolean) : [];
    return { id: card.id, type, members, insurer: insuranceCompanyDisplay(policy.insurer) || policy.insurer?.trim() || "",
      floater: type === "Health Insurance" && (members.length > 1 || covered.length > 1 || /floater/i.test(policy.planName || "")) };
  }) : [];
  const insuranceGroups = insuranceDocumentsOpen ? insuranceCards : insuranceOriginalId ? (sectionDocuments || []).map((item) => ({
    card: { id: item.documentId, title: healthDocumentName(item), device: { memberId: item.memberId } }, documents: [item],
  })) : [];
  const insuranceGroup = insuranceGroups.find(({ documents: originals }) =>
    originals.some(({ documentId }) => documentId === insuranceOriginalId));
  const healthCardCount = healthMain && sectionDocuments ? new Set(sectionDocuments.map(({ memberId }) => memberId)).size : 0;
  const emptyCategoryTitle = emptyBills ? "fk-bills-empty-title" : emptyProperty ? "fk-property-empty-title" : emptyHealth ? "fk-health-empty-title" : emptyVehicles ? "fk-vehicles-empty-title"
    : emptyWarranties ? "fk-warranties-empty-title" : undefined;
  const identityRecords = selectedDocuments?.filter((document) => inDocumentSection(document, identitySection)) || [];
  const typeProfileIds = selectedType ? new Set([...(documents || []), ...sharedDocuments]
    .filter((document) => inDocumentSection(document, section?.[0]) && identityType(document) === selectedType)
    .map(({ memberId }) => memberId)) : null;
  const recordProfileIds = educationProfileIds || typeProfileIds;
  const visibleFamilyFilters = recordProfileIds
    ? familyFilters.filter(({ id }) => id === "all-family" || recordProfileIds.has(id))
    : familyFilters;
  const insuranceSummaryProfiles = insuranceSummaryOpen ? visibleFamilyFilters.filter(({ id }) => id !== "all-family")
    .map((profile) => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName || "" } : profile) : [];
  const insuranceMemberCount = insuranceSummaryProfiles.filter(({ id }) => insurancePolicies.some(({ members }) => members.includes(id))).length;
  const record = documents && [...documents, ...sharedDocuments].find((document) => document.documentId === recordId &&
    !document.reviewPending && (vehicleTravelOpen ? classifyVehicleTravelDocument(document, documentSection(document))
      : !section || inDocumentSection(document, section[0])) &&
    (!selectedType || (inDocumentSection(document, section?.[0]) && identityType(document) === selectedType)));
  const selectedLabel = familyFilters.find(({ id }) => id === selectedFamily)?.label || "All Family";
  const educationMember = educationMemberId && visibleFamilyFilters.find(({ id }) => id === educationMemberId);
  const openUpload = () => window.dispatchEvent(new Event(OPEN_DOCUMENT_UPLOAD));

  function selectEducationMember(id) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set("member", id);
      else next.delete("member");
      return next;
    });
  }

  const canManageDocument = (item) => connectionsEnabled && !item.sharedSource &&
    (item.memberId === SELF_PROFILE_ID || managedMembers.some(({ memberId }) => memberId === item.memberId));
  const documentAccessAction = (item) => canManageDocument(item) ? () => openDocumentProfile(item, true) : undefined;

  function openDocumentProfile(item, manageDocumentAccess = false) {
    if (manageDocumentAccess) {
      if (canManageDocument(item)) setDocumentScope({ title: "Manage Access", memberId: item.memberId, records: [item] });
      return;
    }
    if (item.memberId === SELF_PROFILE_ID) {
      navigate("/my-profile", { state: { readOnly: true } });
    } else if (item.sharedSource) {
      navigate(`/family/shared?memberId=${encodeURIComponent(item.sharedSource.memberId)}`);
    } else {
      const id = item.memberId === connectedMember?.linkedMemberId ? CONNECTED_PROFILE_ID : item.memberId;
      navigate(`/family/profile?memberId=${encodeURIComponent(id)}`);
    }
  }

  function openSection(name, id, type = null) {
    const next = {};
    if (name) next.section = name;
    if (moneyGroup && id && name === "Money") {
      next.group = moneyGroup;
      next.moneyFilter = moneyFilter;
    }
    if (mainCategory && name === section?.[0]) next.category = "1";
    if (billsMain && name === section?.[0] && billType[0] !== "All") next.billType = billType[0];
    if (householdJourney && name === "Invoice & Warranties") next.household = "1";
    if (legalGroup && id && name === section?.[0]) next.legalGroup = legalGroup[0];
    if (vehicleTravelTile && name === vehicleTravelFolder) next.vehicleTravel = vehicleTravelTile[0];
    if (insuranceDocumentsOpen && name === "Insurance" && selectedPolicyType) next.policyType = selectedPolicyType;
    if (id) next.record = id;
    if (type) next.type = type;
    setDownloadError("");
    setParams(next);
  }

  function toggleRecordDetails() {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (showRecordDetails) next.delete("view");
      else next.set("view", "1");
      return next;
    }, { replace: true });
  }

  function openProductItem(row) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (row) next.set("productItem", row.id);
      else next.delete("productItem");
      return next;
    }, { replace: !row, state });
  }

  function openPropertyItem(row) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (row) next.set("propertyItem", row.id);
      else next.delete("propertyItem");
      return next;
    }, { replace: !row, state });
  }

  function openWarrantyOriginals(card) {
    setSearchOpen(false);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (card) next.set("originals", card.id);
      else next.delete("originals");
      return next;
    }, { state: { ...state, warrantyTitle: card ? warrantyProductName(card) : undefined } });
  }

  function openVehicleOriginals(card) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("record");
      if (card) next.set("vehicle", card.id);
      else next.delete("vehicle");
      return next;
    }, { state: { ...state, vehicleTitle: card?.title } });
  }

  function goBack() {
    setDownloadError("");
    if (bankPage) {
      setSearchOpen(false);
      setSearchText("");
    }
    if (!documentsOpen) navigate("/my-family");
    else if (billHistoryOpen) {
      setSearchOpen(false);
      setSearchText("");
      setParams((current) => {
        const next = new URLSearchParams(current);
        next.delete("billHistory");
        return next;
      }, { replace: true, state });
    }
    else if (billPaymentOpen) setParams((current) => {
      const next = new URLSearchParams(current);
      if (billPaymentPreview) next.delete("paymentPreview");
      else next.delete("payment");
      return next;
    }, { replace: true, state });
    else if (insuranceLineOpen) openInsuranceLine(null);
    else if (vehicleItemId) openVehicleItem(null);
    else if (propertyItemId) openPropertyItem(null);
    else if (productItemId) openProductItem(null);
    else if (educationMemberId) selectEducationMember(null);
    else if (warrantyOriginalsId) openWarrantyOriginals(null);
    else if (insuranceOriginalId) openInsuranceOriginals(null);
    else if (memberOriginalsOpen) openMemberOriginals(folderRecordOpen ? originalsMemberId : null, memberOriginalGroup?.card.title);
    else if (legalGroup) openLegalGroup(recordId ? legalGroup[0] : null);
    else if (vehicleTravelGroupId) openVehicleTravelGroup(vehicleTravelOriginalId
      ? { id: vehicleTravelGroupId, title: state?.vehicleTravelTitle } : null);
    else if (vehicleTravelTile && !recordId && !showingAttention) setParams({ section: vehicleTravelFolder });
    else if (vehicleId) openVehicleOriginals(recordId && { id: vehicleId, title: state?.vehicleTitle });
    else if (householdAssetId) openSection(section?.[0]);
    else if (bankPage && recordId) setParams(moneyParams({ group: "Bank Accounts" }));
    else if (moneyGroup && recordId) selectMoneyFilter(moneyFilter);
    else if (showingAttention || recordId) openSection(section?.[0], null, selectedType);
    else if (selectedType || moneyGroup) openSection(section?.[0]);
    else if (educationJourney || householdJourney || mainCategory) navigate("/categories", { state: { selectedFamily: "all-family" } });
    else if (section) openSection();
    else navigate("/categories", { state: { selectedFamily: "all-family" } });
  }

  function openVehicleTravelGroup(card, original) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (card) next.set("vehicleTravelGroup", card.id);
      else next.delete("vehicleTravelGroup");
      if (card && original) next.set("vehicleTravelOriginal", original.documentId);
      else next.delete("vehicleTravelOriginal");
      return next;
    }, { state: { ...state, vehicleTravelTitle: card?.title, vehicleTravelOriginalTitle: original?.originalTitle } });
  }

  function openVehicleItem(row) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (row) next.set("vehicleItem", row.id);
      else next.delete("vehicleItem");
      return next;
    }, { replace: !row, state });
  }

  function openInsuranceLine(type, replace = false) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (type) next.set("insuranceLine", type);
      else next.delete("insuranceLine");
      return next;
    }, { replace, state });
  }

  function openInsuranceOriginals(id) {
    setSearchOpen(false);
    setSearchText("");
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("record");
      if (id) next.set("policy", id);
      else next.delete("policy");
      return next;
    });
  }

  function openMemberOriginals(id, title, originalId) {
    setSearchOpen(false);
    setSearchText("");
    setMemberActionRecords(null);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id === null) next.delete(originalsMemberParam);
      else next.set(originalsMemberParam, id || "");
      if (memberDocumentsOpen) {
        if (originalId) next.set("record", originalId);
        else next.delete("record");
      }
      return next;
    }, { state: { ...state, healthTitle: title } });
  }

  function profileLabel(memberId) {
    const profile = familyFilters.find(({ id }) => id === memberId);
    return profile?.label || "Profile unavailable";
  }

  async function openSharedDocument(source) {
    setDownloadError("");
    try {
      const { url } = await dependentProfileAction("document", source);
      window.location.assign(url);
    } catch (error) {
      setDownloadError(error.message);
    }
  }

  async function openDocument(documentId) {
    setDownloadError("");
    try {
      window.location.assign(await downloadDocument(documentId));
    } catch (error) {
      setDownloadError(error.message);
    }
  }

  async function removeDocument({ documentId, fileName }) {
    if (deletingId || !window.confirm(`Permanently delete "${fileName}" from FamilyKit?`)) return;
    setDeletingId(documentId);
    setDownloadError("");
    try {
      await deleteDocument(documentId);
      if (bankPage) goBack();
      else openSection(section?.[0]);
    } catch (error) {
      setDownloadError(error.message);
    } finally {
      setDeletingId(null);
    }
  }

  const handleCategoryClick = (category) => {
    if (otherFamilySelected && isPersonalCategory(category)) return;
    if (category.name === "Education") {
      setSearchOpen(false);
      setSearchText("");
      navigate({ pathname: "/documents", search: new URLSearchParams({ section: "Education & Work", journey: "1" }).toString() },
        { state: { selectedFamily } });
      return;
    }
    if (category.name === "Warranties") {
      setSearchOpen(false);
      setSearchText("");
      navigate({ pathname: "/documents", search: new URLSearchParams({ section: "Invoice & Warranties", household: "1" }).toString() },
        { state: { selectedFamily } });
      return;
    }
    if (category.route === "/documents") {
      setSearchOpen(false);
      setSearchText("");
      navigate("/documents", { state: { selectedFamily } });
      return;
    }
    if (category.route) {
      const state = ["/important-contacts", "/diary", "/notes", "/events", "/nominees"].includes(category.route)
        ? { fromCategories: true, selectedFamily, familyEventsOnly: otherFamilySelected && category.route === "/events" } : undefined;
      navigate(category.route, { state });
      return;
    }
    const destination = documentSections.find(([, , theme]) => theme === category.name);
    if (destination) {
      setSearchOpen(false);
      setSearchText("");
      navigate({ pathname: "/documents", search: new URLSearchParams({ section: destination[0], category: "1" }).toString() },
        { state: { selectedFamily } });
    }
  };

  const identityTypeMenu = identityOpen && Boolean(selectedType) && !showingAttention;
  const moneyDetail = financeOpen && record && moneyGroupOf(record);
  const bankPage = !showingAttention && (moneyDetail || moneyGroup) === "Bank Accounts";
  const bankMember = bankPage && record?.memberId;
  const bankRecords = bankPage && selectedDocuments?.filter(item =>
    documentSection(item) === "Money" && moneyGroupOf(item) === "Bank Accounts" &&
    (!record || item.documentId === record.documentId ||
      (!item.sharedSource && !record.sharedSource && !item.reviewPending && item.memberId === record.memberId &&
        record.bankSummary?.groupId && item.bankSummary?.groupId === record.bankSummary.groupId)));
  const moneyOverview = financeOpen && !selectedType && !moneyGroup && !recordId && !showingAttention;
  // Card Wallet cards carry plain-text owner labels, so they can be counted while the vault is locked.
  const [walletCards, setWalletCards] = useState(null);
  useEffect(() => {
    if (!moneyOverview) return;
    let active = true;
    listVaultItems()
      .then(items => { if (active) setWalletCards(items.filter(item => item.kind === "card").map(({ memberId }) => ({ memberId }))); })
      .catch(error => { if (active) setWalletCards(error.status === 404 ? [] : null); });
    return () => { active = false; };
  }, [moneyOverview]);
  const visibleWalletCards = walletCards && (selectedFamily === "all-family"
    ? walletCards : walletCards.filter(({ memberId }) => memberId === selectedFamily));
  const subcategoryMenu = identityTypeMenu || (documentsOpen && section && !financeOpen && !mainCategory && !recordId && !showingAttention &&
    !selectedType && !educationJourney && !householdAssetId && !warrantyOriginalsId && !insuranceOriginalId &&
    !memberOriginalsOpen && !vehicleTravelGroupId && !legalGroup);
  const categoryScopeMenu = documentsOpen && section && !financeOpen && (mainCategory || educationJourney) && !recordId && !showingAttention &&
    !billHistoryOpen && !householdAssetId && !warrantyOriginalsId && !insuranceOriginalId && !memberOriginalsOpen &&
    !vehicleTravelGroupId && !legalGroup && !vehicleId;

  function openSubcategoryActions() {
    const records = (documents || []).filter((item) => {
      if (item.reviewPending) return false;
      if (identityTypeMenu) return inDocumentSection(item, section[0]) && identityType(item) === selectedType;
      if (!vehicleTravelOpen) return inDocumentSection(item, section[0]);
      const classification = classifyVehicleTravelDocument(item, documentSection(item));
      return classification && (!vehicleTravelTile || classification.group === vehicleTravelTile[0]);
    });
    setDocumentScope({ title: (identityTypeMenu ? selectedType : vehicleTravelTile?.[1]) || section[0], records });
  }

  // Viewer actions shared by the record screens (document profile, access, removal).
  // Documents → Money → Investments, Gold & Assets, Loans, Income Tax, Other Finance: Bank Accounts-style summary screens.
  const moneyGroupSummaryOpen = Boolean(moneyGroup && MONEY_GROUPS[moneyGroup] && !mainCategory && !query && sectionDocuments?.length);
  const recordViewerActions = {
    originalUrl: healthOriginalUrl, onProfile: openDocumentProfile, canManage: canManageDocument,
    onManage: (item) => canManageDocument(item) && openDocumentProfile(item, true),
    onManageRecords: (items) => setDocumentScope({ title: "Manage Access", memberId: items[0].memberId, records: items }),
    onDelete: async (item) => {
      if (item.sharedSource) return;
      if (item.scanStatus) {
        await deleteScan(item.documentId);
        window.dispatchEvent(new Event(DOCUMENT_SAVED));
      } else await deleteDocument(item.documentId);
    },
  };

  return (
    <main className={`fk-cat-page${documentsOpen ? " fk-cat-page--documents" : ""}${emptyWarranties ? " fk-cat-page--warranties-empty" : ""}${emptyVehicles || vehicleId ? " fk-cat-page--vehicle-records" : ""}${emptyVehicles ? " fk-cat-page--vehicles-empty" : ""}${healthMain ? " fk-cat-page--health" : ""}${emptyHealth ? " fk-cat-page--health-empty" : ""}${propertyMain ? " fk-cat-page--property" : ""}${emptyProperty ? " fk-cat-page--property-empty" : ""}${billsMain ? " fk-cat-page--bills" : ""}${emptyBills ? " fk-cat-page--bills-empty" : ""}`}>
      <div className={bankPage ? "fk-cat-container bank-page" : "fk-cat-container"}>
        <div className="fk-cat-top fk-glass-header">

          {/* ==========================================
              HEADER
              ========================================== */}

          <header className="fk-cat-header">
            <button
              type="button"
              className="fk-cat-back"
              onClick={goBack}
              aria-label={documentsOpen ? "Back" : "Back to dashboard"}
            >
              <ChevronLeft size={19} />
            </button>

            <h1>{moneyDetail || moneyGroup ? ((moneyDetail || moneyGroup) === "Income Tax" ? "Tax" : moneyDetail || moneyGroup) : vehicleTravelTile ? (vehicleScreen ? <><small className="fk-cat-parent">{section[0]}</small>
                {vehicleItemId ? vehicleItem?.company || "Vehicle" : "Vehicles"}</> : vehicleTravelOriginalId ? state?.vehicleTravelOriginalTitle ||
              (vehicleTravelOriginal ? healthDocumentName(vehicleTravelOriginal) : "Document")
              : vehicleTravelGroupId ? state?.vehicleTravelTitle || "Uploaded Originals"
              : record ? healthDocumentName(record) : vehicleTravelTile[1])
              : folderOriginalsOpen ? (folderRecordOpen ? (folderRecord ? healthDocumentName(folderRecord) : "Document")
              : otherDocumentsOpen ? `${memberOriginalGroup?.card.title || state?.healthTitle || "Other"} Documents` : "Home Documents")
              : legalGroup ? (legalRecord ? healthDocumentName(legalRecord) : legalGroup[1]) : propertyItemId ? <><small className="fk-cat-parent">{section[0]}</small>{propertyItem?.title || "Property"}</>
              : productItemId ? <><small className="fk-cat-parent">{section[0]}</small>{productItem?.title || "Product"}</>
              : billHistoryOpen ? "Payment History" : billPaymentPreview === "confirmed" ? "Payment Successful" : billPaymentOpen ? "Payment Method" : billsMain && recordId ? (/\b(?:electricity|power)\b/i.test([record?.subcategory, record?.title, record?.fileName].join(" ")) ? "Electricity Bill" : record?.subcategory || "Bill Details")
              : insuranceLineOpen ? <>{insuranceLineLabel(insuranceLineType)}<small className="fk-ins-line-sub">
                All Family • {insuranceLineCount} {insuranceLineCount === 1 ? "Policy" : "Policies"}</small></>
              : insuranceOriginalId ? insuranceGroup?.card.title || "Insurance Records" : vehicleId && !recordId ? state?.vehicleTitle || "Vehicle Records" : warrantyOriginalsId ? state?.warrantyTitle || "Warranty Originals" : emptyWarranties || warrantyList ? "Invoice & Warranties" : documentsOpen ? (householdAssetId ? "Device Details" : educationMember?.name || educationMember?.label || selectedType || record?.fileName ||
              (memberOriginalsOpen ? memberOriginalGroup?.card.title || state?.healthTitle || "Medical Records" : medicalDocumentsOpen ? "Medical Records" : healthMain ? "Health" : mainCategory?.displayLabel ?? mainCategory?.name ??
                (educationJourney ? "Education" : householdJourney ? documentCategoryLabel(section[0]) : moneyGroup || section?.[0]))) || "Documents" : "Categories"}</h1>

            <div className="fk-cat-header-actions">
              {categoryScopeMenu && <button type="button" className="fk-cat-search-btn" aria-label="Category document actions"
                aria-haspopup="dialog" onClick={openSubcategoryActions}><EllipsisVertical size={20} aria-hidden="true" /></button>}
              {!identityTypeMenu && !(subcategoryMenu && educationRecordsOpen) && !insuranceDocumentsOpen && !vehicleDocumentsOpen && !vehicleTravelGroupId && !legalGroup && !propertyDocumentsOpen && !invoiceDocumentsOpen && !insuranceOriginalId && !memberOriginalsOpen && !vehicleId && !warrantyOriginalsId && (!recordId || bankPage) && !householdAssetId && <button
                type="button"
                className="fk-cat-search-btn"
                onClick={() => {
                  setSearchOpen((previous) => !previous);
                  setSearchText("");
                }}
                aria-label={documentsOpen ? "Search documents" : "Search categories"}
              >
                <Search size={17} />
              </button>}

              {moneyDetail ? <button type="button" className="fk-cat-add-btn" aria-label="Add document" onClick={openUpload}><Plus size={20}/></button>
                : moneyGroup && !["Cards","Bank Accounts","Saving Schemes"].includes(moneyGroup) && !moneyGroupSummaryOpen ? <MoneySort group={moneyGroup} value={moneyFilter} select={selectMoneyFilter}/>
                : subcategoryMenu ? <button type="button" className="fk-cat-search-btn" aria-label="Subcategory actions"
                aria-haspopup="dialog" onClick={openSubcategoryActions}><EllipsisVertical size={20} aria-hidden="true" /></button>
                : vehicleTravelOriginalId ? <button type="button" className="fk-cat-search-btn" aria-label="More document actions"
                disabled={!vehicleTravelOriginal || Boolean(vehicleTravelOriginal.sharedSource || vehicleTravelOriginal.reviewPending)}
                aria-haspopup="dialog" onClick={() => setVehicleActionItem(vehicleTravelOriginal)}><EllipsisVertical size={20} aria-hidden="true" /></button>
                : legalGroup ? <button type="button" className="fk-cat-search-btn" aria-label="More legal document actions"
                disabled={!legalActionRecords?.length} aria-haspopup="dialog"
                onClick={() => setLegalActionsOpen(true)}><EllipsisVertical size={20} aria-hidden="true" /></button>
                : billHistoryOpen ? null : billsMain && !recordId ? <button type="button" className="fk-cat-search-btn" aria-label="Payment history"
                onClick={() => {
                  setSearchOpen(false);
                  setSearchText("");
                  setParams((current) => {
                    const next = new URLSearchParams(current);
                    next.set("billHistory", "1");
                    return next;
                  }, { state });
                }}><History size={17} aria-hidden="true" /></button>
                : insuranceOriginalId ? <button type="button" className="fk-cat-search-btn" aria-label="More insurance record actions" aria-haspopup="dialog"
                disabled={!insuranceGroup} onClick={() => {
                  const item = insuranceGroup.documents[0];
                  if (item.sharedSource) openDocumentProfile(item);
                  else setVehicleActionItem(item);
                }}><EllipsisVertical size={20} aria-hidden="true" /></button>
                : memberOriginalsOpen ? <button type="button" className="fk-cat-search-btn" aria-label="More document actions" aria-haspopup="dialog"
                disabled={folderRecordOpen ? !folderRecord || Boolean(folderRecord.sharedSource || folderRecord.reviewPending) : !memberOriginalGroup}
                onClick={() => setMemberActionRecords(folderRecordOpen ? [folderRecord] : memberOriginalGroup.documents)}>
                <EllipsisVertical size={20} aria-hidden="true" /></button>
                : vehicleId && !recordId ? <button type="button" className="fk-cat-search-btn"
                aria-label="More actions for registration certificate" aria-haspopup="dialog"
                disabled={!sectionDocuments?.some((item) => item.documentId === vehicleId && !item.sharedSource)}
                onClick={() => setVehicleActionItem(sectionDocuments.find((item) => item.documentId === vehicleId && !item.sharedSource))}>
                <EllipsisVertical size={20} aria-hidden="true" /></button>
                : !(billsMain && recordId) && !warrantyOriginalsId && !householdAssetId && (record?.scanStatus && !identityOpen ? <button type="button" className="fk-cat-search-btn"
                aria-label="More document actions" aria-haspopup="dialog"
                onClick={() => vehiclesMain && !record.sharedSource ? setVehicleActionItem(record) : setPreviewActionsId(record.documentId)}>
                <EllipsisVertical size={20} aria-hidden="true" /></button> : <button
                type="button"
                className="fk-cat-add-btn"
                onClick={() => documentsOpen
                  ? openUpload() : setShowAddMessage(true)}
                aria-label={documentsOpen ? "Add document" : "Add category"}
              >
                <Plus size={20} />
              </button>)}
            </div>
          </header>

          {/* ==========================================
              SEARCH
              ========================================== */}

          {!identityTypeMenu && (!recordId || bankPage) && !householdAssetId && searchOpen && (
            <div className="fk-cat-search-panel">
              <Search size={17} />

              <input
                type="search"
                placeholder={documentsOpen ? "Search documents..." : "Search categories..."}
                value={searchText}
                onChange={(event) =>
                  setSearchText(event.target.value)
                }
                autoFocus
              />
            </div>
          )}

          {/* ==========================================
              FAMILY FILTERS
              ========================================== */}

          {vehicleTravelOriginalId || folderRecordOpen || (legalGroup && recordId) || insuranceLineOpen ? null : billsMain ? !recordId && <section className="fk-cat-filter-section" aria-label="Bill subcategories">
            <p className="fk-cat-filter-label">Sub Categories</p>
            <div className="fk-cat-filter-scroll">
              {billTypes.map(([name]) => <button key={name} type="button"
                className={`fk-cat-filter${billType[0] === name ? " fk-cat-filter-active" : ""}`}
                aria-pressed={billType[0] === name} onClick={() => setParams((current) => {
                  const next = new URLSearchParams(current);
                  if (name === "All") next.delete("billType");
                  else next.set("billType", name);
                  return next;
                }, { replace: true, state })}>{name}</button>)}
            </div>
          </section> : <section className="fk-cat-filter-section">
            <p className="fk-cat-filter-label">
              View Records of
            </p>

            <div className="fk-cat-filter-scroll">
              {visibleFamilyFilters.filter(({ id }) => !(educationMember || bankMember) || id !== "all-family").map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  className={`fk-cat-filter ${
                    (bankMember || educationMemberId || selectedFamily) === filter.id
                      ? "fk-cat-filter-active"
                      : ""
                  }`}
                  onClick={() => {
                    if (educationMember) { selectEducationMember(filter.id); return; }
                    if (bankMember === filter.id) return;
                    if (moneyDetail) setParams(moneyParams({ group: moneyDetail }));
                    if (filter.id !== selectedFamily && identityOpen && recordId) openSection(identitySection, null, selectedType);
                    if (warrantyOriginalsId && filter.id !== selectedFamily) openWarrantyOriginals(null);
                    if (insuranceOriginalId && filter.id !== selectedFamily) openInsuranceOriginals(null);
                    if (vehicleId && filter.id !== selectedFamily) openVehicleOriginals(null);
                    if (vehicleItemId && filter.id !== selectedFamily) openVehicleItem(null);
                    if (vehicleTravelGroupId && filter.id !== selectedFamily) openVehicleTravelGroup(null);
                    if (memberOriginalsOpen && filter.id !== selectedFamily) {
                      if (folderOriginalsOpen) {
                        if (filter.id !== "all-family") openMemberOriginals(filter.id, filter.name || filter.label);
                      } else openMemberOriginals(null);
                    }
                    if (propertyItemId && filter.id !== selectedFamily) openPropertyItem(null);
                    if (productItemId && filter.id !== selectedFamily) openProductItem(null);
                    setSelectedFamily(filter.id);
                  }}
                  aria-pressed={
                    (bankMember || educationMemberId || selectedFamily) === filter.id
                  }
                >
                  {/*
                    All Family: Never display circle.

                    All other filters:
                    Always display circle,
                    even when selected.
                  */}

                  {filter.id !== "all-family" && (
                    <span className="fk-cat-radio" aria-hidden="true">
                      <ProfileAvatar memberId={filter.id} connectedPhotoUrl={filter.connectedPhotoUrl}
                        name={filter.connectedPhotoUrl !== undefined ? filter.name : undefined} className="fk-cat-filter-avatar">
                        {filter.connectedPhotoUrl === undefined ? <span /> : null}
                      </ProfileAvatar>
                    </span>
                  )}

                  <span>{bankPage && filter.id === SELF_PROFILE_ID ? "Self(Me)" : filter.label}</span>
                </button>
              ))}
            </div>
            {sharedError && <p className="fk-cat-filter-label" role="alert">{sharedError}</p>}
            {familyError && (
              <p className="fk-cat-filter-label" role="alert">
                {familyError}{" "}
                <button type="button" onClick={() => setFamilyRetry((n) => n + 1)}>Retry</button>
              </p>
            )}
          </section>}

          {insuranceDocumentsOpen && !insuranceSummaryOpen && !insuranceMemberOpen && !insuranceOriginalId && !recordId && !showingAttention && insuranceDocuments.length > 0 && (
            <label className="fk-insurance-type-filter">
              <span>Policy Type</span>
              <select value={selectedPolicyType} onChange={(event) => {
                const type = event.target.value;
                setParams((current) => {
                  const next = new URLSearchParams(current);
                  if (type) next.set("policyType", type);
                  else next.delete("policyType");
                  return next;
                }, { replace: true, state });
              }}>
                <option value="">All Types</option>
                {policyTypeOptions.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
          )}

          {!vehicleTravelGroupId && !legalGroup && !propertyItemId && !productItemId && !billHistoryOpen && !insuranceOriginalId && !memberOriginalsOpen && !vehicleId && !educationMember && !insuranceMemberOpen && !insuranceLineOpen && !vehicleItemId && !emptyCategoryTitle && !warrantyList && <h2 id="all-categories-heading" className="fk-cat-grid-heading">
            {bankPage || moneyGroup ? null : documentsOpen ? (!recordId && <>{`Results for${legalDocumentsOpen || memberDocumentsOpen || (vehicleTravelOpen && !vehicleDocumentsOpen) ? ":" : ""} ${selectedLabel}`}
              {matches && insuranceSummaryOpen ? <small className="fk-cat-doc-total">{insuranceMemberCount} {insuranceMemberCount === 1 ? "Member" : "Members"}</small>
                : matches && vehicleScreen && vehicleDetails ? <small className="fk-cat-doc-total">{vehicleCount} {vehicleCount === 1 ? "Vehicle" : "Vehicles"}</small>
                : matches && propertyScreen && propertyDetails && sectionDocuments.length > 0 ? <small className="fk-cat-doc-total">{propertyShown.length} {propertyShown.length === 1 ? "Property" : "Properties"}</small>
                : matches && productScreen && productDetails && sectionDocuments.length > 0 ? <small className="fk-cat-doc-total">{productShown.length} {productShown.length === 1 ? "Product" : "Products"}</small>
                : matches && <small className="fk-cat-doc-total">{healthMain ? healthCardCount : (section ? sectionDocuments : matches).length} {billsMain
                ? sectionDocuments.length === 1 ? "Bill" : "Bills" : healthMain
                ? healthCardCount === 1 ? "Card" : "Cards" : vehiclesMain || propertyMain
                ? sectionDocuments.length === 1 ? "Card" : "Cards"
                : (section ? sectionDocuments : matches).length === 1 ? "document" : "documents"}</small>}
            </>) : "All Categories"}
          </h2>}
        </div>

        {/* ==========================================
            CATEGORY GRID
            ========================================== */}

        <section className="fk-cat-content" tabIndex={documentsOpen ? 0 : undefined}
          aria-labelledby={emptyCategoryTitle || (vehicleTravelGroupId || legalGroup || propertyItemId || productItemId || billHistoryOpen || insuranceOriginalId || recordId || memberOriginalsOpen || vehicleId || warrantyList ? undefined : "all-categories-heading")}
          aria-label={legalGroup ? "Legal originals" : insuranceOriginalId ? "Insurance originals" : recordId ? "Document details" : memberOriginalsOpen ? "Medical originals" : vehicleId ? "Vehicle originals" : warrantyList ? "Warranty results" : undefined}>
          {billHistoryOpen ? (documentsError ? <p role="alert">{documentsError}</p>
            : sectionDocuments ? <BillPaymentHistory records={sectionDocuments} search={searchText} />
              : <p role="status">Loading bills…</p>) : emptyBills ? (
            <div className="fk-warranties-empty fk-bills-empty">
              <img src={emptyBillsArt} alt="" />
              <h2 id={emptyCategoryTitle}>No Results</h2>
              <button type="button" onClick={openUpload}>
                <span><Plus size={14} aria-hidden="true" /></span> Add Bill
              </button>
            </div>
          ) : emptyProperty ? (
            <div className="fk-warranties-empty fk-property-empty">
              <img src={emptyPropertyArt} alt="" />
              <h2 id={emptyCategoryTitle}>No properties yet</h2>
              <p>Add your properties to keep ownership, documents and key details in one place.</p>
              <button type="button" onClick={openUpload}>
                <span><Plus size={14} aria-hidden="true" /></span> Add Property Record
              </button>
            </div>
          ) : emptyHealth ? (
            <div className="fk-warranties-empty fk-health-empty">
              <img src={emptyHealthArt} alt="" />
              <h2 id={emptyCategoryTitle}>No health records yet</h2>
              <p>Add health records to keep reports, prescriptions and important details in one place.</p>
              <button type="button" onClick={openUpload}>
                <span><Plus size={14} aria-hidden="true" /></span> Add Health Record
              </button>
            </div>
          ) : emptyCategoryTitle ? (
            <div className={`fk-warranties-empty${emptyVehicles ? " fk-vehicles-empty" : ""}`}>
              <img src={emptyVehicles ? emptyVehiclesArt : emptyWarrantiesArt} alt="" />
              <h2 id={emptyCategoryTitle}>{emptyVehicles ? "No vehicles added yet" : "No Warranties Yet"}</h2>
              <p>{emptyVehicles ? "Add your vehicles and keep details like registration, insurance, service and renewals in one place."
                : "Add product warranties to track coverage and renewal dates easily."}</p>
              <button type="button" onClick={openUpload}>
                <span><Plus size={14} aria-hidden="true" /></span> {emptyVehicles ? "Add Document" : "Add Documents"}
              </button>
            </div>
          ) : documentsOpen ? (
            <div className="fk-cat-document-groups">
              {!folderOriginalsOpen && !attentionHidden && !vehicleId && !recordId && !showingAttention && visibleAttention.length > 0 &&
                <button type="button" className="fk-cat-document-tile fk-doc-attention-banner" onClick={() => {
                  setParams((current) => {
                    const next = new URLSearchParams(current);
                    next.set("attention", "1");
                    return next;
                  });
                }}>
                  <Bell size={20} aria-hidden="true" />
                  <span>{visibleAttention.length} {visibleAttention.length === 1 ? "document needs" : "documents need"} your attention</span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>}
              {!recordId && attentionError && <p role="status">{attentionError}</p>}
              {documentsError ? <p role="alert">{documentsError}</p>
                : !matches ? <p role="status">Loading documents...</p>
                : showingAttention ? (
                  <section className="fk-cat-document-groups" aria-label="Documents needing attention">
                    {visibleAttention.length === 0 && <p role="status">No documents need attention.</p>}
                    {visibleAttention.map((item) => <div key={item.documentId} className="fk-cat-document-group">
                      {item.reviewPending && <strong>{item.fileName}</strong>}
                      <p>{item.memberId ? profileLabel(item.memberId) : "Unassigned"} / {documentSection(item)}</p>
                      <ul>{item.reasons.map(({ code, label, date }) => <li key={code}>
                        {label}{date && ` (${date})`}
                      </li>)}</ul>
                      {item.reviewPending ? <Link to={{ pathname: "/documents", search: locationSearch }}
                        state={{ resumeDocumentId: item.documentId }}>Resume review</Link>
                        : <ScannedDocumentCard item={item} profileName={profileLabel(item.memberId)} />}
                    </div>)}
                  </section>
                ) : insuranceOriginalId ? (insuranceGroup ? <WarrantyOriginals key={insuranceOriginalId}
                  group={insuranceGroup} others={insuranceGroups.filter((group) => group !== insuranceGroup)}
                  onOpenGroup={({ id }) => openInsuranceOriginals(id)} profileLabel={profileLabel}
                  documentName={healthDocumentName} groupName={healthGroupName} getOriginalUrl={healthOriginalUrl}
                  onManage={documentAccessAction}
                  GroupIcon={HandHeart} variant="fk-insurance-originals" otherGroupLabel="Insurance Records" longPress />
                  : <p role="status">This insurance record is unavailable.</p>) : folderRecordOpen ? (folderRecord ?
                  <FullDocumentViewer key={folderRecord.documentId} item={folderRecord} title={healthDocumentName(folderRecord)}
                    originalUrl={healthOriginalUrl} onClose={goBack} />
                  : <p role="status">This document is unavailable for the selected profile.</p>
                ) : memberOriginalsOpen ? (memberOriginalGroup ? <WarrantyOriginals key={`${originalsMemberParam}:${originalsMemberId}`}
                  group={memberOriginalGroup} others={folderOriginalsOpen ? [] : memberOriginalGroups.filter((group) => group !== memberOriginalGroup)}
                  onOpenGroup={({ id, title }) => openMemberOriginals(id, title)} profileLabel={profileLabel}
                  documentName={healthDocumentName} groupName={healthGroupName} getOriginalUrl={healthOriginalUrl}
                  onManage={documentAccessAction}
                  GroupIcon={HeartPulse} variant={otherDocumentsOpen ? "fk-member-originals fk-other-originals"
                    : folderOriginalsOpen ? "fk-health-originals fk-member-originals" : "fk-health-originals"}
                  otherGroupLabel="Medical Records" otherDocumentLimit={2}
                  resultsLabel={medicalDocumentsOpen ? `${memberOriginalGroup.card.title} Documents` : undefined}
                  longPress={folderOriginalsOpen}
                  onOpenOriginal={folderOriginalsOpen ? (item) => openMemberOriginals(originalsMemberId, memberOriginalGroup.card.title, item.documentId) : undefined}
                  relatedContent={relatedMemberDocuments.length > 0 && <>
                    <div className="fk-warranty-results"><h2>{otherDocumentsOpen ? "Others" : "Family Documents"}</h2>
                      <span>{relatedMemberDocuments.length} {relatedMemberDocuments.length === 1 ? "document" : "documents"}</span>
                    </div>
                    <MemberDocumentCards records={relatedMemberDocuments} profiles={familyFilters} other={otherDocumentsOpen}
                      selfName={selfProfile?.yourName} onOpen={openMemberOriginals} />
                  </>} />
                  : <p role="status">{otherDocumentsOpen ? "No documents for this profile." : "No health records for this profile."}</p>) : vehicleId && !recordId ? (
                  <VehicleOriginals vehicleId={vehicleId} profileLabel={profileLabel} onOpenGroup={openVehicleOriginals}
                    records={selectedDocuments.filter((item) => (item.scanStatus === "READY" || item.sharedDetails?.scanStatus === "READY") &&
                      (inDocumentSection(item, section[0]) || isPucDocument(item) ||
                        (inDocumentSection(item, "Insurance") && isMotorPolicyCandidate(item))))} />
                ) : legalGroup && recordId ? (legalRecord ?
                  <FullDocumentViewer key={legalRecord.documentId} item={legalRecord} title={healthDocumentName(legalRecord)}
                    originalUrl={healthOriginalUrl} onClose={goBack} />
                  : <p role="status">This document is unavailable for the selected profile.</p>
                ) : bankPage && (!recordId || record) ? <BankAccounts key={recordId || "list"}
                  records={bankRecords} record={record} query={query} label={selectedLabel}
                  summary={selectedFamily === "all-family"} onSelectMember={setSelectedFamily}
                  member={selectedFamily === "all-family" ? null : selectedFamily} viewerActions={recordViewerActions}
                  profiles={familyFilters.map(profile => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName } : profile)}
                  open={item => {
                    setSearchOpen(false);
                    setSearchText("");
                    if (item.reviewPending) navigate({ pathname: "/documents", search: locationSearch }, { state: { resumeDocumentId: item.documentId } });
                    else openSection("Money", item.documentId);
                  }}
                  onProfile={openDocumentProfile} manage={documentAccessAction} upload={openUpload}
                  remove={removeDocument} onDeleted={goBack}/>
                : recordId ? (record ? <MoneyRecords group={moneyDetail} record={record} profiles={familyFilters}
                  actions={() => setPreviewActionsId(record.documentId)}>{(
                  billsMain ? <BillDetails key={record.documentId} item={record} profileLabel={profileLabel(record.memberId)}
                    onPaymentDone={() => {
                      setSearchOpen(false);
                      setSearchText("");
                      setParams((current) => {
                        const next = new URLSearchParams(current);
                        for (const key of ["record", "payment", "paymentPreview"]) next.delete(key);
                        next.set("billHistory", "1");
                        return next;
                      }, { replace: true, state });
                    }}
                    paymentPreview={billPaymentPreview} onPaymentPreview={(phase) => setParams((current) => {
                      const next = new URLSearchParams(current);
                      if (phase) next.set("paymentPreview", phase);
                      else next.delete("paymentPreview");
                      return next;
                    }, { replace: true, state })}
                    paymentOpen={billPaymentOpen} onPay={() => setParams((current) => {
                      const next = new URLSearchParams(current);
                      next.set("payment", "1");
                      return next;
                    }, { state })}
                    onOpenOriginal={() => record.sharedSource ? openSharedDocument(record.sharedSource) : openDocument(record.documentId)}
                    onDeleted={() => openSection(section[0])} />
                  : identityOpen ? <IdentityDocumentList key={record.documentId} records={[record]} profiles={familyFilters.map(profile => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName } : profile)}
                    documentType={selectedType || identityType(record) || record.fileName} cardPreview
                    canManage={canManageDocument} onProfile={openDocumentProfile}
                    onRemoved={() => openSection(identitySection, null, selectedType)} />
                  : record.scanStatus ? <SavedDocumentPreview key={record.documentId} item={record}
                    moneyCard={moneyDetail === "Cards"} education={educationRecordsOpen}
                    onEducationDelete={educationRecordsOpen && !record.sharedSource ? async (item) => {
                      await deleteScan(item.documentId);
                      window.dispatchEvent(new Event(DOCUMENT_SAVED));
                    } : undefined}
                    title={healthMain || propertyMain ? record.title || record.subcategory || record.fileName
                      : vehicleTravelOpen ? healthDocumentName(record)
                        : vehiclesMain ? record.subcategory || "Vehicle registration" : selectedType || record.title || record.subcategory || record.fileName}
                    profileLabel={profileLabel(record.memberId)}
                    actionsOpen={previewActionsId === record.documentId} onActionsClose={() => setPreviewActionsId(null)}
                    onProfile={() => openDocumentProfile(record)} onReplace={vehiclesMain ? () => {
                      const { documentId, memberId, fileName } = record;
                      window.dispatchEvent(new CustomEvent(OPEN_DOCUMENT_UPLOAD, { detail: { replacement: { documentId, memberId, fileName } } }));
                    } : openUpload}
                    onManage={canManageDocument(record) ? () => openDocumentProfile(record, true) : undefined}
                    onDeleted={() => openSection(section?.[0], null, selectedType)} />
                  : record.sharedSource ? <section className="fk-cat-document-group fk-cat-document-detail">
                    <FileText size={32} aria-hidden="true" />
                    <h3>{record.title || record.fileName}</h3>
                    <p>{profileLabel(record.memberId)} · Shared with you</p>
                    {record.sharedDetails?.extracted && <dl className="fk-vehicle-card-facts">
                      {reviewDocumentRows(record.sharedDetails.extracted).map(({ path, label }) => <div key={path.join(".")}>
                        <div><dt>{label}</dt><dd>{path.reduce((value, key) => value?.[key], record.sharedDetails.extracted)}</dd></div>
                      </div>)}
                    </dl>}
                    <div className="fk-cat-document-actions">
                      <button type="button" onClick={() => openSharedDocument(record.sharedSource)}>View shared document</button>
                    </div>
                    <SharedDocumentMutations item={record} onChanged={action => { if (action === "delete") openSection(section?.[0], null, selectedType); }} />
                  </section> : <section className="fk-cat-document-group fk-cat-document-detail">
                    <FileText size={32} aria-hidden="true" />
                    <h3>{record.fileName}</h3>
                    <p>{profileLabel(record.memberId)}</p>
                    <div className="fk-cat-document-actions fk-cat-document-actions--with-view">
                      <button type="button" aria-expanded={showRecordDetails} aria-controls="fk-document-record-details"
                        onClick={toggleRecordDetails}>
                        <FileText size={18} aria-hidden="true" /> {showRecordDetails ? "Hide" : "View"}
                      </button>
                      <button type="button" onClick={() => openDocument(record.documentId)}>
                        <Download size={18} aria-hidden="true" /> Download
                      </button>
                      {canManageDocument(record) && <button type="button" onClick={documentAccessAction(record)}>Manage access</button>}
                      <button type="button" disabled={Boolean(deletingId)} onClick={() => removeDocument(record)}>
                        <Trash2 size={18} aria-hidden="true" /> Delete
                      </button>
                    </div>
                    <div id="fk-document-record-details" className="fk-cat-record-details" hidden={!showRecordDetails}>
                      <h4>Document details</h4>
                      <dl>
                        <div><dt>File name</dt><dd>{record.fileName}</dd></div>
                        <div><dt>Family profile</dt><dd>{profileLabel(record.memberId)}</dd></div>
                        {record.contentType && <div><dt>File type</dt><dd>{record.contentType}</dd></div>}
                        {Number.isFinite(record.sizeBytes) && <div><dt>File size</dt><dd>{new Intl.NumberFormat().format(record.sizeBytes)} bytes</dd></div>}
                        {record.createdAt && Number.isFinite(Date.parse(record.createdAt)) &&
                          <div><dt>Uploaded</dt><dd>{new Date(record.createdAt).toLocaleDateString()}</dd></div>}
                      </dl>
                      <p>This upload has no saved scan results.</p>
                      {scannerAvailable && <button type="button" onClick={openUpload}>Open document scanner</button>}
                    </div>
                  </section>
                )}</MoneyRecords> : <p role="status">This document is unavailable for the selected profile.</p>)
                : moneyGroup === "Saving Schemes" && !mainCategory && !query && sectionDocuments?.length ? <SavingSchemes
                  records={sectionDocuments} member={selectedFamily === "all-family" ? null : selectedFamily} onSelectMember={setSelectedFamily}
                  profiles={familyFilters.map(profile => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName } : profile)}
                  onOpenRecord={(item) => openSection("Money", item.documentId)} viewerActions={recordViewerActions}
                  onResume={(item) => item.reviewPending ? navigate({ pathname: "/documents", search: locationSearch }, { state: { resumeDocumentId: item.documentId } })
                    : openSection("Money", item.documentId)} />
                : moneyGroupSummaryOpen ? <MoneyGroupSummary key={moneyGroup} group={moneyGroup}
                  records={sectionDocuments} member={selectedFamily === "all-family" ? null : selectedFamily} onSelectMember={setSelectedFamily}
                  profiles={familyFilters.map(profile => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName } : profile)}
                  onOpenRecord={(item) => openSection("Money", item.documentId)} viewerActions={recordViewerActions}
                  onResume={(item) => item.reviewPending ? navigate({ pathname: "/documents", search: locationSearch }, { state: { resumeDocumentId: item.documentId } })
                    : openSection("Money", item.documentId)} />
                : moneyGroup ? <MoneyRecords group={moneyGroup} records={sectionDocuments} profiles={familyFilters}
                  filter={moneyFilter} select={selectMoneyFilter} label={selectedLabel}
                  open={item => item.reviewPending ? navigate({pathname:"/documents", search:locationSearch}, {state:{resumeDocumentId:item.documentId}})
                    : openSection("Money",item.documentId)}/>
                : moneyOverview ? <MoneyGrid records={sectionDocuments} cards={visibleWalletCards} profiles={familyFilters} query={query}
                  onOpen={group => {
                    setSearchText("");
                    // Payment cards live in the end-to-end encrypted Card Wallet.
                    // From Documents the wallet opens in the Bank Accounts-style layout; the main Money category keeps its list.
                    if (group === "Cards") navigate("/cards", mainCategory ? undefined : { state: { cardLayout: "summary" } });
                    else setParams(moneyParams({ group }));
                  }} />
                : identityOverview ? (
                  <div className="fk-cat-document-groups fk-cat-identity-grid" aria-label="Identity and Personal document types">
                    {identityOverviewTypes.filter((name) => !query || name.toLowerCase().includes(query) ||
                      matches.some((item) => inDocumentSection(item, identitySection) && identityType(item) === name)).map((name) => {
                      const records = identityRecords.filter((item) => identityType(item) === name);
                      const count = new Set(records.map(({ documentId }) => documentId)).size;
                      const holders = [...new Set(records.map(({ memberId }) => memberId))]
                        .map((id) => familyFilters.find((profile) => profile.id === id)).filter(Boolean)
                        .map((profile) => ({ ...profile, name: profile.id === SELF_PROFILE_ID ? selfProfile?.yourName || profile.label : profile.name || profile.label }));
                      const individual = selectedFamily !== "all-family";
                      return <button className="fk-cat-document-tile fk-cat-identity-tile" key={name} type="button"
                        onClick={() => {
                          setSearchText("");
                          openSection(identitySection, individual && records.length === 1 ? records[0].documentId : null, name);
                        }}>
                        <span className="fk-cat-document-tile-icon" data-aadhaar={name === "Aadhaar Card" || undefined}>
                          <IdentityDocumentIcon type={name} />
                        </span>
                        <span className="fk-cat-identity-caption">
                          <strong>{name}</strong>
                          <small>{count} {count === 1 ? "document" : "documents"}</small>
                        </span>
                        {holders.length > 0 && <span className="fk-cat-identity-owners">
                          <span className="fk-cat-identity-avatars">
                            {holders.map((holder) => <span key={holder.id} title={holder.name}>
                              <ProfileAvatar memberId={holder.id} connectedPhotoUrl={holder.connectedPhotoUrl}
                                name={holder.name} refreshKey={familyRetry} className="fk-cat-identity-owner-avatar" />
                            </span>)}
                          </span>
                        </span>}
                      </button>;
                    })}
                  </div>
                ) : productScreen && sectionDocuments.length > 0 ? (!productDetails ? <p role="status">Loading documents…</p>
                  : <ProductList rows={productItemId ? productList : productShown} profiles={stripProfiles}
                    accent={categories.find(({ name }) => name === "Warranties")?.color}
                    member={selectedFamily === "all-family" ? null : selectedFamily} itemId={productItemId} onOpen={openProductItem}
                    {...recordViewerActions} />
                ) : propertyScreen && sectionDocuments.length > 0 ? (!propertyDetails ? <p role="status">Loading documents…</p>
                  : <PropertyList rows={propertyItemId ? propertyList : propertyShown} profiles={stripProfiles}
                    accent={categories.find(({ name }) => name === "Property")?.color}
                    member={selectedFamily === "all-family" ? null : selectedFamily} itemId={propertyItemId} onOpen={openPropertyItem}
                    {...recordViewerActions} />
                ) : section?.[0] === "Education & Work" ? (
                  <EducationDocuments key={educationMemberId || selectedFamily}
                    journey={educationJourney}
                    selectedMember={educationMemberId} onSelectMember={selectEducationMember}
                    onAllFamily={() => { selectEducationMember(null); setSelectedFamily("all-family"); }}
                    onManage={(item) => canManageDocument(item) && openDocumentProfile(item, true)}
                    onManageRecords={(items) => setDocumentScope({ title: "Manage Access", memberId: items[0].memberId, records: items })}
                    canManage={canManageDocument}
                    profiles={visibleFamilyFilters.filter(({ id }) => id !== "all-family" &&
                      (educationMember || selectedFamily === "all-family" || id === selectedFamily))
                      .map((profile) => showEducationSelfName && profile.id === SELF_PROFILE_ID
                        ? { ...profile, name: selfProfile?.yourName || "" } : profile)}
                    records={educationMember
                      ? [...(documents || []), ...sharedDocuments].filter((item) => !item.reviewPending &&
                          inDocumentSection(item, section[0]) && [item.fileName, item.title].some((value) => value?.toLowerCase().includes(query)))
                      : sectionDocuments} onProfile={openDocumentProfile}
                    familyProfiles={visibleFamilyFilters.filter(({ id }) => id !== "all-family")
                      .map((profile) => showEducationSelfName && profile.id === SELF_PROFILE_ID
                        ? { ...profile, name: selfProfile?.yourName || "" } : profile)}
                    familyRecords={[...(documents || []), ...sharedDocuments].filter((item) => !item.reviewPending &&
                      inDocumentSection(item, section[0]) && [item.fileName, item.title].some((value) => value?.toLowerCase().includes(query)))}
                    originalUrl={async (item) => item.sharedSource
                      ? (await dependentProfileAction("document", item.sharedSource)).url
                      : item.scanStatus ? downloadScan(item.documentId) : downloadDocument(item.documentId)}
                    onDelete={async (item) => {
                      if (item.sharedSource) return;
                      if (item.scanStatus) {
                        await deleteScan(item.documentId);
                        window.dispatchEvent(new Event(DOCUMENT_SAVED));
                      } else await deleteDocument(item.documentId);
                    }} />
                ) : householdOpen ? (
                  <HouseholdDeviceDetails key={householdAssetId || selectedFamily} assetId={householdAssetId}
                    onManage={(item) => {
                      const record = (documents || []).find(({ documentId, scanStatus }) => scanStatus && documentId === item.documentId);
                      return record ? documentAccessAction(record) : undefined;
                    }}
                    memberId={selectedFamily} selectedLabel={selectedLabel} query={query}
                    warrantyOriginalsId={warrantyOriginalsId} onViewWarranty={openWarrantyOriginals} profileLabel={profileLabel}
                    onSelect={(id) => setParams({ section: section[0], household: "1", device: id })}
                    onDeleted={() => openSection(section[0])}
                    records={(selectedDocuments || []).filter((item) => !item.householdLinked && inDocumentSection(item, section[0]))}
                    renderRecord={(item) => item.scanStatus
                      ? <ScannedDocumentCard key={item.documentId} item={item} profileName={profileLabel(item.memberId)} />
                      : <button key={item.documentId} type="button" className="fk-cat-document-tile"
                          onClick={() => openSection(section[0], item.documentId)}>
                          <span>{item.title || item.fileName}</span><ChevronRight size={17} aria-hidden="true" />
                        </button>} />
                ) : vehicleTravelOpen && !vehicleTravelTile ? (
                  <div className="fk-cat-vehicle-travel-tiles" aria-label="Vehicle and travel folders">
                    {vehicleTravelTiles.map(([id, title, Icon]) => {
                      const records = vehicleTravelRecords.filter(({ group }) => group === id);
                      const documentCount = new Set(records.map(({ document }) => document.sharedSource?.documentId ?? document.documentId)).size;
                      const typeCount = new Set(records.map(({ type }) => type).filter(Boolean)).size;
                      return <button key={id} type="button" onClick={() => setParams({ section: vehicleTravelFolder, vehicleTravel: id })}
                        aria-label={`${title}, ${documentCount} ${documentCount === 1 ? "document" : "documents"}, ${typeCount} ${typeCount === 1 ? "type" : "types"}`}>
                        <span className="fk-cat-vehicle-travel-icon"><Icon size={20} aria-hidden="true" /><small>{documentCount}</small></span>
                        <strong>{title}</strong>
                        <span>{typeCount} {typeCount === 1 ? "Type" : "Types"}</span>
                      </button>;
                    })}
                  </div>
                ) : section && !sectionDocuments.length ? (
                  <div className="fk-cat-doc-empty">
                    <img src={emptyDocumentsArt} alt="" />
                    <p role="status">{selectedType && !query ? "No documents added yet." : "No Results"}</p>
                    <button type="button" className="fk-cat-doc-scan" onClick={openUpload}>
                      <ScanLine size={16} aria-hidden="true" /> Scan Documents
                    </button>
                  </div>
                ) : vehicleScreen ? (!vehicleDetails ? <p role="status">Loading documents…</p>
                  : <VehicleList rows={vehicleItemId ? vehicleList : vehicleShown} profiles={stripProfiles}
                    accent={categories.find(({ name }) => name === "Vehicles")?.color}
                    member={selectedFamily === "all-family" ? null : selectedFamily} itemId={vehicleItemId} onOpen={openVehicleItem}
                    {...recordViewerActions} />
                ) : vehicleTravelTile ? (
                  <VehicleTravelGroups records={visibleVehicleTravelRecords} mode={vehicleTravelTile[0]} activeId={vehicleTravelGroupId}
                    onManage={documentAccessAction}
                    originalId={vehicleTravelOriginalId}
                    profiles={familyFilters} selfName={selfProfile?.yourName} onOpen={openVehicleTravelGroup} originalUrl={healthOriginalUrl} />
                ) : legalGroup ? (
                  <WarrantyOriginals key={`${legalGroup[0]}:${selectedFamily}`} variant="fk-legal-originals"
                    group={{ card: { title: legalGroup[1] }, documents: sectionDocuments }} others={[]}
                    documentName={healthDocumentName} groupName={healthGroupName} getOriginalUrl={healthOriginalUrl} longPress
                    onManage={documentAccessAction}
                    onOpenOriginal={(item) => openSection(section[0], item.documentId)}
                    relatedContent={legalRelated?.length > 0 && <>
                      <div className="fk-warranty-results"><h2>Family Documents</h2>
                        <span>{legalRelated.length} {legalRelated.length === 1 ? "document" : "documents"}</span>
                      </div>
                      {renderLegalGroups(legalRelated, "Family documents")}
                    </>} />
                ) : legalDocumentsOpen ? (
                  renderLegalGroups(sectionDocuments, "Legal document groups")
                ) : selectedType ? (
                  <IdentityDocumentList key={`${selectedType}:${selectedFamily}`} records={sectionDocuments}
                    profiles={familyFilters.map(profile => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName } : profile)} documentType={selectedType} cardPreview={identityOpen}
                    onPreview={(item) => openSection(section[0], item.documentId, selectedType)}
                    onReplace={openUpload} canManage={canManageDocument} onProfile={openDocumentProfile} />
                ) : memberDocumentsOpen ? (
                  <MemberDocumentCards records={sectionDocuments} profiles={familyFilters} other={otherDocumentsOpen}
                    selfName={selfProfile?.yourName} onOpen={openMemberOriginals} />
                ) : insuranceLineOpen ? (
                  <InsurancePolicyList key={insuranceLineType} type={insuranceLineType} types={insuranceLineTypes} policies={insuranceLinePolicies}
                    profiles={familyFilters.filter(({ id }) => id !== "all-family")
                      .map((profile) => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName || "" } : profile)}
                    onType={(type) => openInsuranceLine(type, true)}
                    accent={categories.find(({ name }) => name === "Insurance")?.color} originalUrl={healthOriginalUrl}
                    onProfile={openDocumentProfile} canManage={canManageDocument}
                    onManage={(item) => canManageDocument(item) && openDocumentProfile(item, true)}
                    onManageRecords={(items) => setDocumentScope({ title: "Manage Access", memberId: items[0].memberId, records: items })}
                    onDelete={async (item) => {
                      if (item.sharedSource) return;
                      if (item.scanStatus) {
                        await deleteScan(item.documentId);
                        window.dispatchEvent(new Event(DOCUMENT_SAVED));
                      } else await deleteDocument(item.documentId);
                    }} />
                ) : insuranceSummaryOpen ? (<>
                  <InsuranceSummary policies={insurancePolicies} profiles={insuranceSummaryProfiles} onSelectMember={setSelectedFamily}
                    onSelectType={(type) => openInsuranceLine(type)}
                    accent={categories.find(({ name }) => name === "Insurance")?.color} />
                  {sectionDocuments.filter((item) => item.reviewPending).map((item) =>
                    <ScannedDocumentCard key={item.documentId} item={item} profileName={profileLabel(item.memberId)} />)}
                </>) : insuranceMemberOpen ? (<>
                  <InsuranceMemberPolicies key={selectedFamily} policies={insuranceMemberPolicies} originalUrl={healthOriginalUrl}
                    name={selectedFamily === SELF_PROFILE_ID ? selfProfile?.yourName || "Me"
                      : familyFilters.find(({ id }) => id === selectedFamily)?.name || selectedLabel}
                    onProfile={openDocumentProfile} canManage={canManageDocument}
                    onManage={(item) => canManageDocument(item) && openDocumentProfile(item, true)}
                    onManageRecords={(items) => setDocumentScope({ title: "Manage Access", memberId: items[0].memberId, records: items })}
                    onDelete={async (item) => {
                      if (item.sharedSource) return;
                      if (item.scanStatus) {
                        await deleteScan(item.documentId);
                        window.dispatchEvent(new Event(DOCUMENT_SAVED));
                      } else await deleteDocument(item.documentId);
                    }} />
                  {sectionDocuments.filter((item) => item.reviewPending && item.memberId === selectedFamily).map((item) =>
                    <ScannedDocumentCard key={item.documentId} item={item} profileName={profileLabel(item.memberId)} />)}
                </>) : insuranceDocumentsOpen ? (
                  <div className="fk-insurance-library">
                    {insuranceCards.map(({ card, type, documents: originals }) => {
                      const item = originals[0];
                      const policy = item.sharedDetails?.extracted?.policy || storedTypes?.get(item.documentId)?.policy || item.policy;
                      const profileName = card.device.memberId === SELF_PROFILE_ID ? selfProfile?.yourName
                        : familyFilters.find(({ id }) => id === card.device.memberId)?.name;
                      const display = insuranceCardDisplay({ policy, type, profileName });
                      return <article key={card.id} className="fk-insurance-library-card">
                        <header>
                          <span className="fk-insurance-library-icon"><HandHeart size={20} aria-hidden="true" /></span>
                          <div className="fk-insurance-library-heading">
                            <small>{display.category}</small>
                            <h3>{display.company}</h3>
                          </div>
                        </header>
                        <dl className="fk-insurance-library-details">
                          <div className="fk-insurance-library-plan"><dt>Plan Name</dt><dd>{display.plan}</dd></div>
                          <div><dt>Policy Number</dt><dd>{display.number}</dd></div>
                          <div><dt>Policy Holder</dt><dd>{display.holder}</dd></div>
                        </dl>
                        <footer>
                          <button type="button" onClick={() => openInsuranceOriginals(card.id)}>View Records <ChevronRight size={16} aria-hidden="true" /></button>
                          {originals.some((item) => !item.sharedSource) && <button type="button" aria-label="More document actions"
                            aria-haspopup="dialog" onClick={() => setInsuranceActionRecords(originals.filter((item) => !item.sharedSource))}>
                            <EllipsisVertical size={20} aria-hidden="true" /></button>}
                        </footer>
                      </article>;
                    })}
                    {sectionDocuments.filter((item) => item.reviewPending).map((item) =>
                      <ScannedDocumentCard key={item.documentId} item={item} profileName={profileLabel(item.memberId)} />)}
                  </div>
                ) : healthMain ? <HealthRecordCards records={sectionDocuments}
                  profiles={familyFilters.map((profile) => profile.id === SELF_PROFILE_ID
                    ? { ...profile, ...selfProfile, name: selfProfile?.yourName }
                    : { ...managedMembers.find(({ memberId }) => memberId === profile.id), ...profile })}
                  onOpen={openMemberOriginals} onActions={setMemberActionRecords} />
                : section ? <>{sectionDocuments.map((document) => {
                  if (billsMain && (!document.scanStatus || document.scanStatus === "READY") && !document.reviewPending) {
                    return <BillRecordCard key={document.documentId} item={document} profileName={profileLabel(document.memberId)}
                      onView={() => openSection(section[0], document.documentId)} />;
                  }
                  if (propertyMain) return <PropertyRecordCard key={document.documentId} item={document}
                    profiles={familyFilters.map((profile) => profile.id === SELF_PROFILE_ID ? { ...profile, name: selfProfile?.yourName } : profile)}
                    onView={() => openSection(section[0], document.documentId)} onActions={() => setVehicleActionItem(document)} />;
                  if (insuranceMain && !document.reviewPending && ((!document.sharedSource && document.scanStatus === "READY") || document.sharedDetails?.extracted?.policy)) {
                    return <InsurancePolicyCard key={document.documentId} item={document}
                      profileName={familyFilters.find(({ id }) => id === document.memberId)?.name}
                      onViewRecords={() => openInsuranceOriginals(document.documentId)}
                      onViewDetails={() => openSection(section[0], document.documentId, selectedType)} />;
                  }
                  if (vehiclesMain && (document.scanStatus === "READY" || document.sharedDetails?.scanStatus === "READY") && isVehicleRegistration(document)) {
                    return <VehicleRecordCard key={document.documentId} item={document}
                      profile={familyFilters.find(({ id }) => id === document.memberId)}
                      onView={(title) => openVehicleOriginals({ id: document.documentId, title })}
                      onActions={() => setVehicleActionItem(document)} />;
                  }
                  if (document.scanStatus && !identityOpen) {
                    return <ScannedDocumentCard key={document.documentId} item={document}
                      onManage={documentAccessAction(document)}
                      onViewRecords={vehicleTravelOpen ? () => openSection(section[0], document.documentId)
                        : insuranceSection && !document.reviewPending ? () => openInsuranceOriginals(document.documentId) : undefined}
                      profileName={profileLabel(document.memberId)} inlineDetails={Boolean(mainCategory)} />;
                  }
                  const Icon = section[1];
                  return <button className="fk-cat-document-tile" type="button" key={document.documentId}
                    onClick={() => insuranceSection ? openInsuranceOriginals(document.documentId) : openSection(section[0], document.documentId, selectedType)}>
                    <span className="fk-cat-document-tile-icon"><Icon size={20} aria-hidden="true" /></span>
                    <span><strong>{document.fileName}</strong><small>{profileLabel(document.memberId)}</small></span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>;
                })}</> : <div className="fk-cat-doc-icon-grid">
                  {/* Bills are opened from the main Bills & Renewals category, so Documents shows no Bills & Renewals folder. */}
                  {documentSections.filter(([name]) => name !== "Bills & Renewals").map(([name, Icon, theme]) => {
                    const isInvoiceFolder = name === "Invoice & Warranties";
                    const total = new Set(selectedDocuments
                      .filter((document) => name === vehicleTravelFolder
                        ? classifyVehicleTravelDocument(document, documentSection(document)) : inDocumentSection(document, name))
                      .map((document) => document.sharedSource?.documentId ?? document.documentId)).size;
                      const notificationCount = scopedAttention.filter((item) => documentSection(item) === name).length;
                    const colors = categories.find((category) => category.name === theme);
                    return <button className="fk-cat-doc-icon-tile" type="button" key={name} onClick={() => openSection(name)}
                      style={{ "--fk-doc-tint": colors.background, "--fk-doc-color": colors.color,
                        "--fk-folder-alert": categories.find((category) => category.name === "Important Contacts")?.color }}>
                        {notificationCount > 0 && <span className="fk-cat-doc-icon-badge"
                          aria-label={`${notificationCount} ${notificationCount === 1 ? "document needs" : "documents need"} attention`}>
                          {notificationCount}
                        </span>}
                      <span className="fk-cat-doc-folder-front">
                        <span className="fk-cat-doc-icon-circle">
                          {isInvoiceFolder ? <img src={invoiceIcon} alt="" /> : <Icon size={26} aria-hidden="true" />}
                        </span>
                        <strong>{documentCategoryLabel(name)}</strong>
                        <small>{total} {total === 1 ? "document" : "documents"}</small>
                      </span>
                    </button>;
                  })}
                </div>}
              {sharedDocumentsError && <p role="alert">{sharedDocumentsError}</p>}
              {downloadError && <p role="alert">{downloadError}</p>}
            </div>
          ) : <>
          <div className="fk-cat-grid">
            {filteredCategories.map((category) => {
              const Icon = category.Icon;

              return (
                <button
                  key={category.name}
                  type="button"
                  className="fk-cat-card"
                  disabled={otherFamilySelected && isPersonalCategory(category)}
                  onClick={() =>
                    handleCategoryClick(category)
                  }
                >
                  <span
                    className="fk-cat-icon-box"
                    style={{
                      background: category.background,
                      color: category.color,
                    }}
                  >
                    <Icon size={26} strokeWidth={1.8} aria-hidden="true" />
                  </span>

                  <span className="fk-cat-card-name">
                    {category.displayLabel ?? category.name}
                  </span>

                  <span className="fk-cat-card-count">
                    {otherFamilySelected && isPersonalCategory(category) ? "Personal" : category.tileLabel || categoryCountLabel(countForCategory(category))}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredCategories.length === 0 && (
            <p className="fk-cat-no-results">
              No matching categories found.
            </p>
          )}
          </>}
        </section>
      </div>

      {/* ==========================================
          BOTTOM NAVIGATION
          ========================================== */}

      <FamilyBottomNav active="category" hideNavigation={Boolean(bankPage || vehicleTravelGroupId || folderOriginalsOpen || legalGroup || (billsMain && recordId))} />
      {documentScope && <DocumentScopeActions scope={documentScope} profiles={familyFilters}
        canManage={canManageDocument} onClose={() => setDocumentScope(null)} />}
      {legalActionsOpen && legalActionRecords?.length > 0 && <VehicleRecordActions
        item={legalActionRecords.length === 1 ? legalActionRecords[0] : undefined}
        records={legalActionRecords.length > 1 ? legalActionRecords : undefined} documentLabel="Legal document"
        onManage={(item) => canManageDocument(item) ? () => openDocumentProfile(item, true) : undefined}
        onClose={() => setLegalActionsOpen(false)} onRemoved={() => openLegalGroup(legalGroup[0])} />}
      {memberActionRecords && <VehicleRecordActions item={folderRecordOpen ? folderRecord : undefined}
        records={folderRecordOpen ? undefined : memberActionRecords.filter((item) => (otherDocumentsOpen || item.scanStatus === "READY") &&
          !item.reviewPending && !item.sharedSource)}
        documentLabel={otherDocumentsOpen ? "Document" : folderRecordOpen ? "Medical document" : "Health record"}
        onProfile={memberOriginalsOpen && !folderRecordOpen ? () => openDocumentProfile(memberActionRecords[0]) : undefined}
        onManage={(item) => canManageDocument(item) ? () => openDocumentProfile(item, true) : undefined}
        onClose={() => setMemberActionRecords(null)} onRemoved={() => {
          if (folderRecordOpen) openMemberOriginals(originalsMemberId, memberOriginalGroup?.card.title);
          else setMemberActionRecords(null);
        }} />}
      {insuranceActionRecords && <VehicleRecordActions
        item={insuranceActionRecords.length === 1 ? insuranceActionRecords[0] : undefined}
        records={insuranceActionRecords.length > 1 ? insuranceActionRecords : undefined}
        documentLabel="Insurance document"
        onManage={(item) => canManageDocument(item) ? () => openDocumentProfile(item, true) : undefined}
        onClose={() => setInsuranceActionRecords(null)} onRemoved={() => setInsuranceActionRecords(null)} />}
      {vehicleActionItem && <VehicleRecordActions key={vehicleActionItem.documentId} item={vehicleActionItem}
        documentLabel={vehicleTravelOriginalId ? "Document" : propertyMain ? "Property record" : undefined}
        onProfile={insuranceOriginalId ? () => openDocumentProfile(vehicleActionItem) : undefined}
        onManage={documentAccessAction}
        onClose={() => setVehicleActionItem(null)} onRemoved={(id) => {
          if (id === vehicleTravelOriginalId) openVehicleTravelGroup(id === vehicleTravelGroupId ? null
            : { id: vehicleTravelGroupId, title: state?.vehicleTravelTitle });
          else if (id === insuranceOriginalId) openInsuranceOriginals(null);
          else if (id === vehicleId || id === recordId) openSection(section?.[0]);
        }} />}

      {/* ==========================================
          ADD PLACEHOLDER MODAL
          ========================================== */}

      {showAddMessage && (
        <div
          className="fk-cat-modal-overlay"
          onClick={() =>
            setShowAddMessage(false)
          }
        >
          <div
            className="fk-cat-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) =>
              event.stopPropagation()
            }
          >
            <h2>Add New Item</h2>

            <p>
              Category creation will be connected
              in the next development step.
            </p>

            <button
              type="button"
              onClick={() =>
                setShowAddMessage(false)
              }
            >
              OK
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
