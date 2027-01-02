import test from "node:test";
import assert from "node:assert/strict";
import { homeSchedule, splitHomeSchedule } from "./homeSchedule.mjs";

const today = "2026-12-24";
const event = date => ({ title:"Event", startDate:date, endDate:date, recurrence:"none" });
test("includes today through day 30 across years without a three-item limit", () => {
  const events = ["2026-12-23",today,"2026-12-25","2027-01-23","2027-01-24"].map(event);
  events.push({...event("2026-11-29"),recurrence:"monthly"}, {...event(today),completed:true});
  assert.deepEqual(homeSchedule(events,[],today).map(item=>item.startDate),
    [today,"2026-12-25","2026-12-29","2027-01-23"]);
});
test("an item is in Need Attention or Coming Up, never both", () => {
  const items = homeSchedule([today,"2026-12-25","2026-12-26","2027-01-23"].map(event),[],today);
  const { attention, comingUp } = splitHomeSchedule(items,today);
  assert.deepEqual(attention.map(item=>item.startDate),[today,"2026-12-25"]);
  assert.deepEqual(comingUp.map(item=>item.startDate),["2026-12-26","2027-01-23"]);
});
test("combines premiums and unpaid bills, suppresses duplicate calendar reminders", () => {
  const bill = {documentId:"b", title:"Electricity", category:"Invoice & Warranties", extracted:{dueDate:"23/01/2027"}};
  const docs = [bill, {...bill,customFields:[{id:"familykit-bill-paid-date"}]},
    {...bill,extracted:{dueDate:"24/01/2027"}}, {documentId:"p",title:"Insurance",category:"Insurance",
    extracted:{policy:{nextPremiumDueDate:"2027-01-01", expiryDate:"2028-01-01"}}}];
  const items = homeSchedule([],docs,today);
  assert.deepEqual(items.map(item=>item.title),["Insurance","Electricity"]);
  assert.match(items[1].route,/record=b/);
  const reminder = {...event("2027-01-23"),title:"Electricity",kind:"reminder"};
  assert.equal(homeSchedule([reminder],docs,today).length,2);
});
