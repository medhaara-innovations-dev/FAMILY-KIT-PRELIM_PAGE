import { useEffect, useState } from "react";
import { Bike, CalendarDays, ChevronLeft, ChevronRight, Clapperboard, Droplets, Flame, GraduationCap, HandHeart, HeartPulse, House,
  Milk, PartyPopper, Plane, Receipt, ShoppingBag, ShoppingCart, Smartphone, Sofa, Utensils, UserRound, UserRoundCog, Wifi, Zap } from "lucide-react";
import { getValidAccessToken } from "../auth/sessionManager.js";
import { getFamilyKitProfile } from "../auth/authService.js";
import { getBudget } from "../api/budgetApi.js";
import { familyRelationshipLabel } from "../familyMemberOptions.js";
import ProfileAvatar from "../components/ProfileAvatar.jsx";
import useConnectedFamilyMember from "../components/useConnectedFamilyMember.js";
import useFamilyPeople from "../components/useFamilyPeople.js";
import { istDate } from "../components/scheduleHelpers.mjs";
import { SELF_ID, isMonth, monthLabel, shiftMonth } from "./budgetHelpers.mjs";

const icons = { Mobile: Smartphone, "Bike / Vehicle": Bike, "Personal shopping": ShoppingBag, "Food & dining": Utensils, Health: HeartPulse,
  Education: GraduationCap, Travel: Plane, Entertainment: Clapperboard, Insurance: HandHeart, Grocery: ShoppingCart, Milk, Electricity: Zap,
  Water: Droplets, "Cooking gas": Flame, "Internet & TV": Wifi, "Rent & home": House, "House help": UserRoundCog, "Household items": Sofa,
  "Movies & outings": Clapperboard, "Festivals & functions": PartyPopper };
export function CategoryIcon({ name, size = 20 }) {
  const Icon = icons[name] || Receipt;
  return <Icon size={size} aria-hidden="true" />;
}

/** Me, the connected member and the family profiles, one entry per person. */
export function useBudgetPeople() {
  const members = useFamilyPeople();
  const connected = useConnectedFamilyMember();
  const [name, setName] = useState("");
  useEffect(() => {
    let active = true;
    getValidAccessToken().then(getFamilyKitProfile).then((profile) => { if (active) setName(profile.yourName || ""); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const linked = members.find(({ memberId }) => memberId === connected?.memberId);
  return [{ memberId: SELF_ID, name, relation: name ? "Me" : "" },
    ...(connected ? [{ memberId: connected.memberId, name: linked?.name || connected.name, photoUrl: connected.photoUrl || null, isConnected: true,
      relation: familyRelationshipLabel(linked || connected) || "Family member" }] : []),
    ...members.filter((member) => member !== linked)
      .map((member) => ({ memberId: member.memberId, name: member.name, relation: familyRelationshipLabel(member) || "Family member" }))];
}

export function PersonAvatar({ person }) {
  return <ProfileAvatar className="fk-budget-avatar" name={person.name} memberId={person.outside ? undefined : person.memberId}
    connectedPhotoUrl={person.photoUrl}><UserRound size="62%" aria-hidden="true" /></ProfileAvatar>;
}

export const thisMonth = () => istDate().slice(0, 7);
export const openMonth = (params) => {
  const month = params.get("month");
  return isMonth(month) && month <= thisMonth() ? month : thisMonth();
};

/** Budget data ending at `month`. Old data stays hidden while another month loads, so totals never belong to a different month. */
export function useBudget(month, months) {
  const [state, setState] = useState({});
  const [reload, setReload] = useState(0);
  const key = `${month}:${months}:${reload}`;
  useEffect(() => {
    const controller = new AbortController();
    getBudget(month, months, controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ key, data });
    }).catch((failure) => {
      if (!controller.signal.aborted) setState({ key, error: failure.message });
    });
    return () => controller.abort();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = state.key === key ? state : {};
  return { data: current.data, error: current.error, retry: () => setReload((count) => count + 1) };
}

export function LoadStatus({ data, error, retry }) {
  if (error) return <p role="alert" className="fk-budget-message">{error} <button type="button" onClick={retry}>Try again</button></p>;
  return data ? null : <p role="status" className="fk-budget-message">Loading your budget…</p>;
}

export function MonthPicker({ month, onChange }) {
  return <div className="fk-budget-month" role="group" aria-label="Month">
    <button type="button" aria-label="Previous month" onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft size={20} aria-hidden="true" /></button>
    <strong aria-live="polite"><CalendarDays size={17} aria-hidden="true" />{monthLabel(month)}</strong>
    <button type="button" aria-label="Next month" disabled={month >= thisMonth()} onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight size={20} aria-hidden="true" /></button>
  </div>;
}
