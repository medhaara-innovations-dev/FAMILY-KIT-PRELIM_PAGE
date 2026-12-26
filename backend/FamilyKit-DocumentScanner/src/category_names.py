"""Document folder names.

Code and new records use the names users see. Records saved before the folders were renamed, and older app versions,
still send the earlier names, so every category read from storage, a request or a model goes through
canonical_category(); the earlier names appear nowhere else.
"""

import re

EARLIER_NAMES = {
    "Bills & Warranties": "Invoice & Warranties",
    "Education & Career": "Education & Work",
    "Property & Home": "Property",
    "Health & Records": "Medical Records",
    "Legal & Family": "Legal",
    "Finance": "Money",
    "Finance & Tax": "Money",
    "Finance and Tax": "Money",
}


def canonical_category(value):
    return EARLIER_NAMES.get(value, value) if isinstance(value, str) else value


# Bills & Renewals holds recurring payments (electricity, water, gas, internet, mobile, recharges, DTH, subscriptions,
# society maintenance); Invoice & Warranties holds one-time purchases (invoices, warranties, AMCs, service records).
# Both were filed together before, so a document in Invoice & Warranties whose type names a bill is a bill.
# The same rule runs in the web app (savedDocumentRoute.mjs).
PURCHASE_TYPE = re.compile(r"\b(?:warrant(?:y|ies)|guarantee|amc|annual maintenance contract|tax invoice|purchase|"
                           r"service (?:receipt|record|report)|repair|job card)\b", re.I)
BILL_TYPE = re.compile(r"\b(?:bills?|electricity|power|water|gas|lpg|broadband|internet|wi[ -]?fi|fib(?:er|re)|mobile|"
                       r"postpaid|prepaid|recharge|top[ -]?up|dth|cable tv|subscriptions?|society maintenance|"
                       r"maintenance charges?|utility)\b", re.I)


def is_recurring_bill(category, document_type):
    category = canonical_category(category)
    if category == "Bills & Renewals":
        return True
    text = document_type if isinstance(document_type, str) else ""
    return category == "Invoice & Warranties" and not PURCHASE_TYPE.search(text) and bool(BILL_TYPE.search(text))


def filing_category(category, document_type):
    category = canonical_category(category)
    return "Bills & Renewals" if is_recurring_bill(category, document_type) else category
