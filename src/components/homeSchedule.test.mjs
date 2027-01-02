import test from "node:test";
import assert from "node:assert/strict";
import { calendarItems, groupHomeItems, homeSchedule, splitHomeSchedule } from "./homeSchedule.mjs";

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
test("an unpaid bill stays on top for 30 days after its due date, until marked as paid", () => {
  const bill = (documentId, dueDate, extra) => ({documentId,title:documentId,category:"Bills & Renewals",extracted:{dueDate},...extra});
  const docs = [bill("late","23/12/2026"), bill("oldest","24/11/2026"), bill("too old","23/11/2026"),
    bill("paid","20/12/2026",{customFields:[{id:"familykit-bill-paid-date"}]}),
    bill("invoice","20/12/2026",{category:"Invoice & Warranties",subcategory:"Tax Invoice"}),
    {documentId:"passport",title:"Passport",category:"Identity & Personal",extracted:{expiryDate:"20/12/2026"}}];
  const items = homeSchedule([event(today), event("2026-12-23")],docs,today);
  assert.deepEqual(items.map(item=>item.title),["oldest","late","Event"]);
  assert.equal(splitHomeSchedule(items,today).attention.length,3);
  assert.deepEqual(groupHomeItems(items,today).map(({name,items})=>[name,items.length]),[["Overdue",2],["Today",1]]);
  assert.equal(calendarItems([],docs,today,"2026-12-24","2026-12-31").payments.length,0);
});
test("a missed premium is shown until marked as paid, along with the next one when it is near", () => {
  const policy = (extra,customFields) => ({documentId:"p",title:"LIC",category:"Insurance",customFields,extracted:{policy:{
    coverageType:"Life Insurance",startDate:"2020-12-20",expiryDate:"2045-12-20",paymentFrequency:"Annual",...extra}}});
  const dates = (doc) => homeSchedule([],[doc],today).map(item=>item.startDate);
  assert.deepEqual(dates(policy()),["2026-12-20"]);
  assert.equal(homeSchedule([],[policy()],today)[0].route,"/documents?section=Insurance&category=1");
  assert.deepEqual(dates(policy({},[{id:"familykit-premium-paid-due",value:"2026-12-20"}])),[]);
  assert.deepEqual(dates(policy({paymentFrequency:"Monthly"},[{id:"familykit-premium-paid-due",value:"2026-11-20"}])),["2026-12-20","2027-01-20"]);
});
test("groups by date in order", () => {
  const items = homeSchedule([today,"2026-12-25","2026-12-28","2026-12-28"].map(event),[],today);
  assert.deepEqual(groupHomeItems(items,today).map(({name,date,items})=>[name||date,items.length]),[["Today",1],["Tomorrow",1],["2026-12-28",2]]);
});
