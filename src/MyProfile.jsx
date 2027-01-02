import { stopPushOnLogout } from "./api/pushApi.js";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { RETURN_BACK, returnsBack } from "./components/documentReturn.js";
import { BadgeCheck, Bell, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Fingerprint, HeartHandshake, HeartPulse, KeyRound, Link2, LockKeyhole, Mail, MapPin, Pencil, Phone, Settings, Shield, Trash2 } from "lucide-react";
import { CameraIcon } from "./components/ReferenceIcons.jsx";
import { getFamilyKitProfile, loginWithFamilyKitPin, updateFamilyKitProfile } from "./auth/authService.js";
import { getValidAccessToken, clearFamilyKitSession, getVerifiedAccountContacts, getStoredSessionSubject, getAccessTokenSubject } from "./auth/sessionManager.js";
import { biometricErrorMessage, finishBiometricSetup, getBiometricDevice, isBiometricAvailable, removeBiometricSetup, startBiometricSetup } from "./auth/biometricLogin.js";
import {
  SELF_PROFILE_ID,
  uploadProfilePicture,
  deleteProfilePicture,
} from "./api/profilePicturesApi.js";
import IndianMobileField from "./components/IndianMobileField.jsx";
import ProfileAvatar from "./components/ProfileAvatar.jsx";
import FamilyBottomNav from "./components/FamilyBottomNav.jsx";
import { shareKycPath } from "./components/shareKyc.mjs";
import MobileProfileDetails, { MobileProfileActions } from "./components/MobileProfileDetails.jsx";
import ProfileConnectedDocuments from "./components/ProfileConnectedDocuments.jsx";
import ProfileFields, { ownerProfileFields } from "./components/ProfileFields.jsx";
import { getChangedSocialLinks, normalizeSocialProfileUrl, socialProfileFields, verifySavedSocialLinks } from "./socialProfileLinks.js";
import ProfilePhotoCropper from "./ProfilePhotoCropper.jsx";
import useBiometricLogin from "./auth/useBiometricLogin.js";
import UnlockPinBoxes, { emptyPin } from "./auth/UnlockPinBoxes.jsx";
import "./components/DocumentUploadDialog.css";
import "./MyProfile.css";

function SettingsRow({ icon: Icon, label, value, verified, onClick, toggle = false, checked = false }) {
  const content = <>
    <span className="fk-settings-row-icon"><Icon size={17} aria-hidden="true" /></span>
    <span className="fk-settings-row-copy"><strong>{label}</strong>{value && <small>{value}</small>}</span>
    {verified && <BadgeCheck className="fk-settings-verified" size={20} aria-label="Verified" />}
    {toggle ? <span className="fk-settings-toggle" data-on={checked || undefined} aria-hidden="true" /> : <ChevronRight size={17} aria-hidden="true" />}
  </>;
  return <button type="button" className="fk-settings-row" disabled={!onClick} onClick={onClick}
    role={toggle ? "switch" : undefined} aria-checked={toggle ? checked : undefined}>{content}</button>;
}

function ProfileDisclosure({ icon: Icon, title, children, initiallyOpen = false }) {
  return <details className="fk-settings-disclosure" name="fk-settings-edit-sections" open={initiallyOpen || undefined}>
    <summary><span className="fk-settings-row-icon"><Icon size={16} aria-hidden="true" /></span>{title}
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    <div className="fk-settings-disclosure-content">{children}</div>
  </details>;
}

function readProfileAddress(address = "") {
  const match = address.match(/^([\s\S]*?)\nState: ?([^\n]*)\nCity: ?([^\n]*)\nPIN code: ?([^\n]*)$/);
  return match
    ? { street: match[1], state: match[2], city: match[3], pinCode: match[4] }
    : { street: address, state: "", city: "", pinCode: "" };
}

function formatProfileAddress({ street, state, city, pinCode }) {
  if (!state && !city && !pinCode) return street.trim();
  return `${street.trim()}\nState: ${state.trim()}\nCity: ${city.trim()}\nPIN code: ${pinCode.trim()}`;
}

function displayProfileAddress(address = "") {
  const clean = (value) => value.split(/[\r\n]+|,/).map(part => part.trim()).filter(Boolean).join(", ");
  const parts = address.split(/\b(State|City|PIN\s*code)\s*:\s*/i);
  const street = parts[0];
  const fields = {};
  for (let index = 1; index < parts.length; index += 2) {
    fields[parts[index].toLowerCase().replace(/\s/g, "")] = parts[index + 1];
  }
  return [street, fields.city, fields.state, fields.pincode]
    .filter(Boolean).map(clean).filter(Boolean).join(", ");
}

export default function MyProfile() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const fromFamily = state?.fromFamily === true;
  const fromDocument = returnsBack(state); // View Profile from a document: Back returns to it
  const readOnly = fromFamily || state?.readOnly === true;
  const fileInputRef = useRef(null);
  const photoActions = useRef(null);
  const [profile, setProfile] = useState({});
  const [documentCount, setDocumentCount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [photoToCrop, setPhotoToCrop] = useState(null);
  const [profileForm, setProfileForm] = useState(null);
  const [editSocialLinks, setEditSocialLinks] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [hasCustomPhoto, setHasCustomPhoto] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirmingPin, setConfirmingPin] = useState(false);
  const [pinDigits, setPinDigits] = useState(emptyPin);
  // A new key remounts the PIN boxes, which focuses the first one (on opening and after a wrong PIN).
  const [pinAttempt, setPinAttempt] = useState(0);
  const pin = pinDigits.join("");
  const [checkingPin, setCheckingPin] = useState(false);
  const pinDialog = useRef(null);
  // What the PIN confirms: editing the profile, or switching fingerprint login on / off.
  const [pinPurpose, setPinPurpose] = useState("profile");
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricOn, setBiometricOn] = useState(() => {
    const device = getBiometricDevice();
    return Boolean(device && device.subject === getStoredSessionSubject());
  });
  // Passkey options from Cognito once the PIN was confirmed; the next tap opens the fingerprint prompt.
  const [biometricSetup, setBiometricSetup] = useState(null);
  // Fingerprint first when it is on for this account on this device (not when switching it on).
  const [fingerprintEmail, setFingerprintEmail] = useState("");
  const [pinInstead, setPinInstead] = useState(false);
  const biometric = useBiometricLogin(fingerprintEmail, { prefetch: false });
  const fingerprintView = confirmingPin && !biometricSetup && pinPurpose !== "biometric-on" && Boolean(fingerprintEmail)
    && !pinInstead && (!biometric.checked || biometric.available);
  const name = profile.yourName || "Me";
  const contacts = getVerifiedAccountContacts();

  useEffect(() => {
    let active = true;
    const hasSession = Boolean(
      sessionStorage.getItem("familykit_access_token") ||
      sessionStorage.getItem("familykit_refresh_token")
    );
    if (!hasSession) {
      navigate("/login", { replace: true });
      return () => { active = false; };
    }
    async function load() {
      try {
        const token = await getValidAccessToken();
        if (!active) return;
        const profile = await getFamilyKitProfile(token);
        if (active) setProfile(profile);
      } catch (err) {
        if (active) setError(err.message || "Unable to load profile.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [navigate]);

  function handleUpload(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy || !profileForm || readOnly) return;
    setError("");
    setSuccess("");
    if (!["image/jpeg", "image/png", "image/svg+xml"].includes(file.type)) {
      setError("Only JPG, PNG and SVG images are allowed.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Photo must not exceed 5 MB.");
      return;
    }
    setPhotoToCrop(file);
  }

  async function handleCropConfirm(croppedFile) {
    if (busy || !profileForm || readOnly) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await uploadProfilePicture(SELF_PROFILE_ID, croppedFile);
      setRefreshKey((key) => key + 1);
      setSuccess("Profile photo updated successfully.");
      setPhotoToCrop(null);
    } catch (err) {
      setError(err.message || "Unable to upload photo. Please try confirming again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (busy || !profileForm || readOnly || !window.confirm("Remove your profile photo?")) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await deleteProfilePicture(SELF_PROFILE_ID);
      setRefreshKey((key) => key + 1);
      setSuccess("Profile photo removed successfully.");
    } catch (err) {
      setError(err.message || "Unable to remove photo.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    if (busy || !window.confirm("Are you sure you want to log out?")) return;
    setBusy(true);
    await stopPushOnLogout().catch(() => {});
    clearFamilyKitSession();
    navigate("/", { replace: true, state: { fromSignOut: true } });
  }

  function openProfileEditor(socialOnly = false) {
    if (readOnly || !contacts.email) return;
    setEditSocialLinks(socialOnly === true);
    setProfileError("");
    setSuccess("");
    openPinDialog("profile");
  }

  function openPinDialog(purpose) {
    const device = getBiometricDevice();
    setFingerprintEmail(purpose !== "biometric-on" && device && device.subject === getStoredSessionSubject() ? device.email : "");
    setPinInstead(false);
    setPinDigits(emptyPin());
    setPinPurpose(purpose);
    setConfirmingPin(true);
    pinDialog.current?.showModal();
    setPinAttempt((value) => value + 1);
  }

  // Fetch the Cognito challenge when the dialog opens, so the tap opens the fingerprint prompt at once.
  const { available: fingerprintAvailable, prepare: prepareFingerprint } = biometric;
  useEffect(() => {
    if (confirmingPin && fingerprintAvailable) prepareFingerprint();
  }, [confirmingPin, fingerprintAvailable, prepareFingerprint]);

  useEffect(() => {
    let active = true;
    isBiometricAvailable().then((ok) => { if (active) setBiometricAvailable(ok); });
    return () => { active = false; };
  }, []);

  function toggleBiometric() {
    if (readOnly || !contacts.email) return;
    setProfileError("");
    setSuccess("");
    setBiometricSetup(null);
    openPinDialog(biometricOn ? "biometric-off" : "biometric-on");
  }

  async function completeBiometricSetup() {
    if (!biometricSetup || checkingPin) return;
    setCheckingPin(true);
    setProfileError("");
    try {
      await finishBiometricSetup({ ...biometricSetup, email: contacts.email, subject: getStoredSessionSubject() });
      setBiometricOn(true);
      setBiometricSetup(null);
      setConfirmingPin(false);
      pinDialog.current?.close();
      setSuccess("Fingerprint login is on for this device.");
    } catch (failure) {
      setProfileError(failure?.name === "NotAllowedError" || failure?.name === "AbortError"
        ? "Fingerprint wasn’t confirmed. Tap Set up fingerprint to try again."
        : "Couldn’t set up fingerprint login. Please try again.");
    } finally {
      setCheckingPin(false);
    }
  }

  function closePinDialog() {
    if (checkingPin) return;
    setPinDigits(emptyPin());
    setBiometricSetup(null);
    setConfirmingPin(false);
    setProfileError("");
    pinDialog.current?.close();
  }

  function showPinEntry() {
    setPinInstead(true);
    setProfileError("");
    setPinAttempt((value) => value + 1);
  }

  function showFingerprint() {
    setPinInstead(false);
    setPinDigits(emptyPin());
    setProfileError("");
  }

  function forgotPin() {
    if (checkingPin) return;
    closePinDialog();
    navigate("/forgot-pin", { state: { fromProfileSettings: true, [RETURN_BACK]: true } });
  }

  async function verifyProfilePin(event) {
    event.preventDefault();
    if (/^\d{4}$/.test(pin)) await confirmIdentity("pin");
  }

  // method "pin": a fresh FamilyKit sign-in with the PIN; "fingerprint": a fresh sign-in with this
  // device's passkey. Either proof must belong to the signed-in account before anything continues.
  async function confirmIdentity(method) {
    if (readOnly || checkingPin || !confirmingPin || !contacts.email) return;
    const subject = getStoredSessionSubject();
    setCheckingPin(true);
    setProfileError("");
    try {
      await getValidAccessToken();
      if (!subject || subject !== getStoredSessionSubject()) throw new Error("Authentication session changed.");
      const proof = method === "fingerprint" ? await biometric.login() : await loginWithFamilyKitPin(contacts.email, pin);
      if (subject !== getStoredSessionSubject() || getAccessTokenSubject(proof.accessToken) !== subject) {
        throw new Error("Authentication session changed.");
      }
      if (pinPurpose === "biometric-on") {
        try {
          setBiometricSetup({ accessToken: proof.accessToken, options: await startBiometricSetup(proof.accessToken) });
        } catch (failure) {
          setProfileError(biometricErrorMessage(failure));
        }
        return;
      }
      if (pinPurpose === "biometric-off") {
        try {
          await removeBiometricSetup(proof.accessToken);
          setBiometricOn(false);
          setConfirmingPin(false);
          pinDialog.current?.close();
          setSuccess("Fingerprint login is off for this device.");
        } catch {
          setProfileError("Couldn’t switch off fingerprint login. Please try again.");
        }
        return;
      }
      const { yourName, ...details } = profile;
      const storedMobile = details.mobile || "";
      const mobileDigits = /^(?:[+]91)?[0-9]{10}$/.test(storedMobile) ? storedMobile.slice(-10) : "";
      setProfileForm({ ...details, mobileDigits, name: yourName || "", ...readProfileAddress(details.address) });
      setConfirmingPin(false);
      pinDialog.current?.close();
    } catch (failure) {
      if (method !== "fingerprint") setProfileError("Couldn’t confirm your PIN. Check it and try again.");
      else if (failure?.message === "Authentication session changed.") setProfileError("Sign in again to confirm it’s you.");
      else setProfileError(biometricErrorMessage(failure));
    } finally {
      setCheckingPin(false);
      setPinDigits(emptyPin());
      setPinAttempt((value) => value + 1);
    }
  }

  function updateProfileField(field, value) {
    setProfileForm((previous) => ({ ...previous, [field]: value }));
    setProfileError("");
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!profileForm || readOnly || savingProfile || busy) return;
    const yourName = profileForm.name.trim();
    const details = Object.fromEntries(ownerProfileFields.filter((field) => !["name", "mobile", "email"].includes(field))
      .map((field) => [field, profileForm[field] || ""]));
    details.address = formatProfileAddress(profileForm);
    if (!contacts.mobile && profileForm.mobileDigits && !/^[0-9]{10}$/.test(profileForm.mobileDigits)) {
      setProfileError("Enter a 10-digit mobile number.");
      return;
    }
    if (!contacts.mobile && profileForm.mobileDigits) details.mobile = `+91${profileForm.mobileDigits}`;
    if (!yourName || !details.familyName?.trim()) {
      setProfileError("Full name and family name are required.");
      return;
    }
    setProfileError("");
    setSavingProfile(true);
    try {
      const links = getChangedSocialLinks(profileForm, profile);
      const updated = await updateFamilyKitProfile({ ...details, yourName, ...links });
      verifySavedSocialLinks(updated, links);
      setProfile(updated);
      setProfileForm(null);
      setSuccess("Profile updated.");
    } catch (err) {
      setProfileError(err.message || "Unable to save profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  return (
    <div className={`fk-my-profile-page${readOnly ? "" : " fk-profile-settings-page"}`}>
      <header className="fk-my-profile-header fk-glass-header">
        <button type="button" aria-label={profileForm && !readOnly ? "Back to Profile & Settings" : fromDocument ? "Back"
          : fromFamily ? "Back to My Family" : "Back to dashboard"}
          disabled={savingProfile || busy} onClick={() => {
            if (profileForm && !readOnly) setProfileForm(null);
            else if (fromDocument) navigate(-1);
            else if (fromFamily) navigate(state?.familyView === "list" ? "/family?view=list" : "/family");
            else navigate("/my-family");
          }}>
          <ChevronLeft size={24} strokeWidth={2.25} className="fk-back-icon" aria-hidden="true" />
        </button>
        <h1>{readOnly ? "My Profile" : profileForm ? "Edit Profile" : "Profile & Settings"}</h1>
        <span />
      </header>
      <main className="fk-my-profile-main">
        {readOnly ? <section className="fk-my-profile-card fk-mobile-profile-card">
          <div className="fk-my-profile-avatar-slot">
            <ProfileAvatar
              memberId={SELF_PROFILE_ID}
              name={name}
              refreshKey={refreshKey}
              className="fk-my-profile-avatar"
            />
          </div>
          <div className="fk-mobile-profile-identity">
            <h2>{loading ? "Loading..." : name}</h2>
            <div className="fk-profile-relation-row">
              <p>
                Self
              </p>
            </div>
          </div>
          {!loading && <MobileProfileDetails member={profile} />}
          {!loading && <MobileProfileActions mobile={profile.mobile || contacts.mobile} profile={profile} canShare={false} kycPath={shareKycPath(SELF_PROFILE_ID)} documentTotal={documentCount?.total} />}
        </section> : !profileForm && (
          <>
            <section className="fk-settings-card">
              <div className="fk-settings-identity">
                <ProfileAvatar memberId={SELF_PROFILE_ID} name={name} refreshKey={refreshKey} className="fk-settings-avatar" />
                <div>
                  <h2>{loading ? "Loading…" : name}</h2>
                  <p>Personal FamilyKit account</p>
                  <button type="button" className="fk-settings-edit"
                    disabled={loading || Boolean(error) || !contacts.email} onClick={openProfileEditor}>
                    <Pencil size={17} aria-hidden="true" />
                    Edit Profile
                  </button>
                </div>
              </div>
              {!loading && <div className="fk-settings-details">
                <SettingsRow icon={Mail} label="Email" value={contacts.email || "Verified email unavailable"} verified={Boolean(contacts.email)} />
                <SettingsRow icon={Phone} label="Mobile Number" value={contacts.mobile || (profile.mobile ? `${profile.mobile} (unverified)` : "Add mobile number")}
                  verified={Boolean(contacts.mobile)} onClick={!contacts.mobile && !error && contacts.email ? openProfileEditor : undefined} />
                <SettingsRow icon={MapPin} label="Current Address" value={displayProfileAddress(profile.address) || "Not added"}
                  onClick={!error && contacts.email ? openProfileEditor : undefined} />
                <SettingsRow icon={Link2} label="Social Links" value={`${socialProfileFields.filter(([field]) => normalizeSocialProfileUrl(field, profile[field])).length} of ${socialProfileFields.length} linked`}
                  onClick={!error && contacts.email ? () => openProfileEditor(true) : undefined} />
              </div>}
              {!loading && !contacts.email && <p>Sign in again with your verified email to edit your profile.</p>}
            </section>
            <section className="fk-settings-card fk-settings-actions" aria-label="Account actions">
              <SettingsRow icon={KeyRound} label="Reset PIN" onClick={() => navigate("/reset-pin")} />
              <SettingsRow icon={Fingerprint} label="Biometric Password" toggle checked={biometricOn}
                value={biometricAvailable ? undefined : "Not available on this device"}
                onClick={biometricAvailable && contacts.email ? toggleBiometric : undefined} />
            </section>
            <section className="fk-settings-card" aria-label="Referral">
              <SettingsRow icon={HeartHandshake} label="Refer a Family" onClick={() => navigate("/refer-family")} />
            </section>
            <section className="fk-settings-card" aria-label="Settings">
              <SettingsRow icon={Shield} label="Account & Security" />
              <SettingsRow icon={LockKeyhole} label="Access & Permissions"
                onClick={() => navigate("/access-permissions")} />
              <SettingsRow icon={Bell} label="Manage Notifications" onClick={() => navigate("/notification-settings")} />
              <SettingsRow icon={Settings} label="App Preferences" />
              <SettingsRow icon={CircleHelp} label="Help & Support" onClick={() => navigate("/help-support")} />
            </section>
            <button type="button" className="fk-settings-signout" onClick={handleLogout} disabled={busy}>Sign Out</button>
          </>
        )}
        {error && <p className="fk-my-profile-error" role="alert">{error}</p>}
        {success && <p className="fk-my-profile-success" role="status">{success}</p>}
        {!readOnly && profileForm && (
          <form className="fk-profile-card fk-self-profile-edit" id="fk-self-profile-edit" onSubmit={saveProfile}>
            <div className="fk-settings-editor-card">
            <div className="fk-settings-editor-photo">
              <div className="fk-settings-avatar-wrap">
                <ProfileAvatar memberId={SELF_PROFILE_ID} name={name} refreshKey={refreshKey}
                  className="fk-settings-avatar" onPhotoChange={setHasCustomPhoto} />
                <button type="button" className="fk-settings-editor-camera"
                  onClick={() => hasCustomPhoto ? photoActions.current?.showModal() : fileInputRef.current?.click()}
                  disabled={busy || savingProfile} aria-haspopup={hasCustomPhoto ? "dialog" : undefined}
                  aria-label={hasCustomPhoto ? "Profile photo options" : "Add profile photo"}>
                  <CameraIcon size={16} />
                </button>
              </div>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/svg+xml,.svg" onChange={handleUpload} hidden />
            </div>
            <fieldset className="fk-self-profile-fields" disabled={savingProfile || busy}>
              <ProfileFields fields={profile.familyName ? ["name"] : ["name", "familyName"]} requiredFields={["name", "familyName"]}
                values={profileForm} onChange={updateProfileField} />
              <label className="fk-profile-field"><span>Mobile number</span>
                {contacts.mobile ? <input type="tel" value={contacts.mobile} readOnly /> :
                  <IndianMobileField id="profile-mobile-number" value={profileForm.mobileDigits}
                    onChange={(mobileDigits) => setProfileForm((current) => ({ ...current, mobileDigits }))}
                    disabled={savingProfile} />}
              </label>
              <label className="fk-profile-field"><span>Email</span>
                <input type="email" value={contacts.email || ""} placeholder="Verified email unavailable" readOnly />
              </label>
              <ProfileDisclosure icon={MapPin} title="Address">
                <div className="fk-settings-address-fields">
                  <label className="fk-profile-field"><span>Current address</span>
                    <textarea rows={2} value={profileForm.street} onChange={(event) => updateProfileField("street", event.target.value)} />
                  </label>
                  <label className="fk-profile-field"><span>State</span>
                    <input value={profileForm.state} onChange={(event) => updateProfileField("state", event.target.value)} />
                  </label>
                  <div className="fk-settings-field-pair">
                    <label className="fk-profile-field"><span>City</span>
                      <input value={profileForm.city} onChange={(event) => updateProfileField("city", event.target.value)} />
                    </label>
                    <label className="fk-profile-field"><span>PIN code</span>
                      <input value={profileForm.pinCode} inputMode="numeric" onChange={(event) => updateProfileField("pinCode", event.target.value)} />
                    </label>
                  </div>
                </div>
              </ProfileDisclosure>
              <ProfileDisclosure icon={HeartPulse} title="Additional Details">
                <ProfileFields fields={["bloodGroup", "dateOfBirth", "height", "weight"]} requiredFields={[]}
                  values={profileForm} onChange={updateProfileField} />
              </ProfileDisclosure>
              <ProfileDisclosure icon={Link2} title="Social Links" initiallyOpen={editSocialLinks}>
                {socialProfileFields.map(([field, label]) => (
                  <label key={field} className="fk-profile-field"><span>{label}</span>
                    <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="Paste profile link" value={profileForm[field] || ""} onChange={(event) => updateProfileField(field, event.target.value)} />
                  </label>
                ))}
                <label className="fk-profile-field"><span>WhatsApp</span>
                  <input type="tel" value={contacts.mobile || ""} placeholder="Uses your verified mobile number" readOnly />
                </label>
              </ProfileDisclosure>
            </fieldset>
            </div>
            {profileError && <p className="fk-my-profile-error" role="alert">{profileError}</p>}
            <div className="fk-profile-actions">
              <button type="button" className="fk-profile-cancel" disabled={savingProfile || busy}
                onClick={() => setProfileForm(null)}>Discard</button>
              <button type="submit" className="fk-profile-save" disabled={savingProfile || busy}>
                {savingProfile ? "Saving..." : "Save"}
              </button>
            </div>
          </form>
        )}
        {readOnly && <ProfileConnectedDocuments profileLayout onDocumentTotal={setDocumentCount} />}
      </main>
      {!readOnly && profileForm && hasCustomPhoto && (
        <dialog ref={photoActions} className="fk-family-actions-dialog" aria-labelledby="fk-profile-photo-title">
          <h2 id="fk-profile-photo-title">Profile Photo</h2>
          <button type="button" className="fk-family-action-choice" onClick={() => {
            photoActions.current?.close();
            fileInputRef.current?.click();
          }}>
            <CameraIcon size={17} /> Replace photo
          </button>
          <button type="button" className="fk-family-action-choice" onClick={() => {
            photoActions.current?.close();
            void handleRemove();
          }}>
            <Trash2 size={17} aria-hidden="true" /> Remove photo
          </button>
          <button type="button" className="fk-family-action-choice" onClick={() => photoActions.current?.close()}>
            Cancel
          </button>
        </dialog>
      )}
      {!readOnly && <dialog ref={pinDialog} className="fk-family-actions-dialog fk-settings-pin-dialog" aria-labelledby="fk-settings-pin-title"
        onCancel={(event) => { event.preventDefault(); closePinDialog(); }}>
        <h2 id="fk-settings-pin-title">{biometricSetup ? "Set up fingerprint" : fingerprintView ? "Confirm it’s you" : "Confirm your PIN"}</h2>
        {biometricSetup ? <div className="fk-settings-pin">
          <p>Tap the button, then touch your fingerprint sensor or look at your phone to finish.</p>
          {profileError && <p role="alert">{profileError}</p>}
          <div className="fk-profile-actions">
            <button type="button" className="fk-profile-cancel" disabled={checkingPin} onClick={closePinDialog}>Cancel</button>
            <button type="button" className="fk-profile-save" disabled={checkingPin} onClick={completeBiometricSetup}>
              {checkingPin ? "Setting up…" : "Set up fingerprint"}
            </button>
          </div>
        </div> : fingerprintView ? <div className="fk-settings-pin fk-pin-pass-choice">
          <button type="button" className="fk-pin-pass-fingerprint" onClick={() => confirmIdentity("fingerprint")}
            disabled={checkingPin || !biometric.available}>
            <Fingerprint size={40} strokeWidth={1.6} aria-hidden="true" />
            <span>{checkingPin ? "Checking…" : "Use fingerprint"}</span>
          </button>
          {profileError && <p role="alert">{profileError}</p>}
          <div className="fk-pin-pass-or" aria-hidden="true"><span>OR</span></div>
          <button type="button" className="fk-pin-pass-use-pin" disabled={checkingPin} onClick={showPinEntry}>Use PIN instead</button>
          <button type="button" className="fk-pin-pass-forgot" disabled={checkingPin} onClick={forgotPin}>Forgot PIN?</button>
          <div className="fk-profile-actions fk-settings-pin-cancel">
            <button type="button" className="fk-profile-cancel" disabled={checkingPin} onClick={closePinDialog}>Cancel</button>
          </div>
        </div> :
        <form className="fk-settings-pin" onSubmit={verifyProfilePin}>
          <p id="fk-settings-pin-label">4-digit FamilyKit PIN</p>
          <div className="fk-pin-pass-boxes">
            <UnlockPinBoxes key={pinAttempt} id="fk-settings-pin-label" digits={pinDigits} disabled={checkingPin} label="FamilyKit PIN"
              onChange={(next) => { setPinDigits(next); setProfileError(""); }} />
          </div>
          {profileError && <p role="alert">{profileError}</p>}
          <div className="fk-profile-actions">
            <button type="button" className="fk-profile-cancel" disabled={checkingPin} onClick={closePinDialog}>Cancel</button>
            <button type="submit" className="fk-profile-save" disabled={checkingPin || pin.length !== 4}>{checkingPin ? "Checking…" : "Confirm"}</button>
          </div>
          {fingerprintEmail && biometric.available && pinPurpose !== "biometric-on" ? <div className="fk-pin-pass-links">
            <button type="button" className="fk-pin-pass-forgot" disabled={checkingPin} onClick={showFingerprint}>
              <Fingerprint size={16} aria-hidden="true" /> Use fingerprint
            </button>
            <button type="button" className="fk-pin-pass-forgot" disabled={checkingPin} onClick={forgotPin}>Forgot PIN?</button>
          </div> : <button type="button" className="fk-pin-pass-forgot" disabled={checkingPin} onClick={forgotPin}>Forgot PIN?</button>}
        </form>}
      </dialog>}
      {readOnly && <FamilyBottomNav active={fromFamily ? "family" : "home"} />}
      {photoToCrop && (
        <ProfilePhotoCropper
          file={photoToCrop}
          onConfirm={handleCropConfirm}
          onCancel={() => { if (!busy) setPhotoToCrop(null); }}
        />
      )}
    </div>
  );
}
