import { useEffect, useState } from "react";
import { getFamilyMembers } from "../api/familyMembersApi.js";
import { SELF_PROFILE_ID } from "../api/profilePicturesApi.js";

// Family members an event or schedule can be for. If they cannot load, only "Me" is offered.
export default function useFamilyPeople() {
  const [members, setMembers] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    getFamilyMembers(controller.signal).then((records) => {
      if (!controller.signal.aborted) setMembers(records.filter(({ memberId, name }) => memberId && name && memberId !== SELF_PROFILE_ID));
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  return members;
}
