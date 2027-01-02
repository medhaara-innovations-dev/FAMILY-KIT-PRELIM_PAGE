// "Who is it for?" on events and schedules. The name is saved too, so connected family members can see it.
export default function PersonField({ form, members, onChange }) {
  const { memberId = "", memberName = "" } = form;
  return (
    <label>Who is it for?<select value={memberId} onChange={({ target: { value } }) => onChange({
      memberId: value, memberName: members.find((member) => member.memberId === value)?.name || (value ? memberName : ""),
    })}>
      <option value="">Me</option>
      {memberId && !members.some((member) => member.memberId === memberId) &&
        <option value={memberId}>{memberName || "Family member"}</option>}
      {members.map((member) => <option key={member.memberId} value={member.memberId}>{member.name}</option>)}
    </select></label>
  );
}
