/*
 * Family members who can own a card in the Card Wallet.
 * The chosen owner's id is saved as a plain-text label next to the encrypted card so the
 * Money page can count cards and show owner photos while the vault is locked.
 */
import { useEffect, useState } from "react";
import { getFamilyMembers } from "../api/familyMembersApi.js";
import { connectionsEnabled, familyConnection, CONNECTED_PROFILE_ID } from "../api/familyConnectionsApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";
import { familyRelationshipLabel } from "../familyMemberOptions.js";
import { getFamilyKitProfile } from "../auth/authService.js";
import { getValidAccessToken } from "../auth/sessionManager.js";

const SELF = { id: SELF_PROFILE_ID, relation: "Self", name: "", label: "Me" };

/**
 * { owners: [{ id, relation, name, label }], loaded }. "Me" is always first and available immediately;
 * loaded turns true once the family list has been fetched (or failed).
 */
export function useFamilyOwners() {
  const [state, setState] = useState({ owners: [SELF], loaded: false });
  useEffect(() => {
    const controller = new AbortController();
    const connection = connectionsEnabled
      ? familyConnection(controller.signal).then(({ connection: value }) => value).catch(() => null)
      : Promise.resolve(null);
    const self = getValidAccessToken().then(getFamilyKitProfile).then(profile => profile?.yourName || "").catch(() => "");
    Promise.all([getFamilyMembers(controller.signal).catch(() => []), connection, self]).then(([members, connected, selfName]) => {
      if (controller.signal.aborted) return;
      const list = [{ ...SELF, name: selfName }];
      const add = (id, relationship, name, photoUrl) => {
        if (!id || list.some(owner => owner.id === id)) return;
        const relation = String(relationship || "Family Member").trim() || "Family Member";
        list.push({ id, relation, name: name || "", label: name ? `${relation} · ${name}` : relation, photoUrl });
      };
      if (connected) add(connected.linkedMemberId || CONNECTED_PROFILE_ID, familyRelationshipLabel(connected), connected.name,
        connected.photoUrl || null);
      for (const member of members) add(member.memberId, familyRelationshipLabel(member), member.name);
      setState({ owners: list, loaded: true });
    });
    return () => controller.abort();
  }, []);
  return state;
}

/** The owner id for a card: its saved owner, else the only family member matching its relation word. */
export function ownerOf(card, owners) {
  if (card?.memberId && owners.some(owner => owner.id === card.memberId)) return card.memberId;
  const relation = String(card?.relation || "Self").toLowerCase();
  if (relation === "self") return SELF_PROFILE_ID;
  const matches = owners.filter(owner => owner.relation.toLowerCase() === relation);
  return matches.length === 1 ? matches[0].id : null;
}
