import { useEffect, useLayoutEffect, useRef, useState } from "react";
import DocumentUploadDialog from "./DocumentUploadDialog.jsx";
import { OPEN_DOCUMENT_UPLOAD } from "../api/documentsApi.js";
import { CreditCard, Plus, UsersRound } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { scannerRequest } from "../api/documentScannerApi.js";
import { CategoriesIcon, HomeIcon } from "./ReferenceIcons.jsx";
import useDownloadBar from "./useDownloadBar.js";
import "../FamilyMembersPage.css";

export default function FamilyBottomNav({ active = "family", hideNavigation = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const draftId = location.state?.resumeDocumentId;
  const createdMemberId = location.state?.createdMemberId;
  const [resumedScan, setResumedScan] = useState(null);
  const [resumeError, setResumeError] = useState("");
  const [resumeAttempt, setResumeAttempt] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [replacement, setReplacement] = useState(null);
  const [suggestedAsset, setSuggestedAsset] = useState(null);
  const [bloodDonation, setBloodDonation] = useState(null);
  const [bloodCertificate, setBloodCertificate] = useState(null);
  const [initialImages, setInitialImages] = useState(null);
  const navRef = useRef(null);
  // Thumbnail card screens (with the Download / Share bar) have no bottom navigation on phones and tablets; their header
  // has the Add (+) button. Desktop keeps its left panel.
  const downloadBar = useDownloadBar();
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 1200px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1200px)");
    const update = () => setDesktop(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const hidden = hideNavigation || (downloadBar && !desktop);
  // Screens that pin actions above the navigation read its real height (labels can wrap; safe areas vary).
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    const nav = navRef.current;
    if (!nav) { root.setProperty("--fk-bottom-nav-height", "0px"); return () => root.removeProperty("--fk-bottom-nav-height"); }
    const update = () => root.setProperty("--fk-bottom-nav-height", `${Math.ceil(nav.getBoundingClientRect().height)}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(nav);
    return () => { observer.disconnect(); root.removeProperty("--fk-bottom-nav-height"); };
  }, [hidden]);
  const openUpload = (event) => {
    setReplacement(event?.detail?.replacement || null);
    setSuggestedAsset(event?.detail?.suggestedAsset || null);
    setBloodDonation(event?.detail?.bloodDonation || null);
    setBloodCertificate(event?.detail?.bloodCertificate || null);
    setInitialImages(event?.detail?.files || null);
    setUploadOpen(true);
  };
  useEffect(() => {
    window.addEventListener(OPEN_DOCUMENT_UPLOAD, openUpload);
    return () => window.removeEventListener(OPEN_DOCUMENT_UPLOAD, openUpload);
  }, []);

  useEffect(() => {
    if (!draftId) return;
    const controller = new AbortController();
    setResumeError("");
    scannerRequest(`/${encodeURIComponent(draftId)}`, { signal: controller.signal }).then((draft) => {
      if (controller.signal.aborted) return;
      if (!draft.reviewPending) throw new Error("This document has already been filed. You can find it in Documents.");
      setResumedScan(draft);
    }).catch((failure) => {
      if (!controller.signal.aborted) setResumeError(failure.message);
    });
    return () => controller.abort();
  }, [draftId, resumeAttempt]);

  function closeUpload() {
    setUploadOpen(false);
    setReplacement(null);
    setBloodDonation(null);
    setBloodCertificate(null);
    setInitialImages(null);
    setResumedScan(null);
    if (draftId) {
      const { resumeDocumentId, createdMemberId, ...state } = location.state;
      navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, { replace: true, state });
    }
  }

  return (
    <>
    {!hidden && <nav ref={navRef} className="fk-family-bottom-nav" aria-label="Main navigation">
      <div className="fk-desktop-nav-header">
        <strong>FamilyKit</strong>
        <button type="button" onClick={openUpload} aria-label="Add document">
          <Plus size={20} aria-hidden="true" /> Add
        </button>
      </div>
      <button type="button" className={`fk-family-nav-item${active === "home" ? " active" : ""}`}
        onClick={() => navigate("/my-family")} aria-current={active === "home" ? "page" : undefined}>
        <span className="fk-family-nav-icon"><HomeIcon size={20} /></span><span>Home</span>
      </button>
      <button type="button" className={`fk-family-nav-item${active === "family" ? " active" : ""}`}
        onClick={() => navigate("/family")} aria-current={active === "family" ? "page" : undefined}>
        <span className="fk-family-nav-icon"><UsersRound size={20} strokeWidth={1.8} /></span><span>My Family</span>
      </button>
      <button type="button" className="fk-family-bottom-add"
        onClick={openUpload} aria-label="Add document">
        <Plus size={30} />
      </button>
      <button type="button" className={`fk-family-nav-item${active === "category" ? " active" : ""}`}
        onClick={() => navigate("/categories")} aria-current={active === "category" ? "page" : undefined}>
        <span className="fk-family-nav-icon"><CategoriesIcon size={20} /></span><span>Category</span>
      </button>
      <button type="button" className="fk-family-nav-item" disabled aria-label="Pay Bills unavailable">
        <span className="fk-family-nav-icon"><CreditCard size={20} strokeWidth={1.8} /></span><span>Pay Bills</span>
      </button>
    </nav>}
    {resumeError && draftId && <div role="alert">
      <p>{resumeError}</p>
      <button type="button" onClick={() => setResumeAttempt((attempt) => attempt + 1)}>Retry review</button>
      <button type="button" onClick={closeUpload}>Close</button>
    </div>}
    {resumedScan?.documentId === draftId && resumedScan
      ? <DocumentUploadDialog key={draftId} initialScan={resumedScan} initialMemberId={createdMemberId} onClose={closeUpload} />
      : uploadOpen && <DocumentUploadDialog onClose={closeUpload} replacement={replacement} suggestedAsset={suggestedAsset} bloodDonation={bloodDonation}
        bloodCertificate={bloodCertificate} initialImages={initialImages} />}
    </>
  );
}
