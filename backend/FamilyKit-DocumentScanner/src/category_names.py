"""Document folder names.

Code and new records use the names users see. Records saved before the folders were renamed, and older app versions,
still send the earlier names, so every category read from storage, a request or a model goes through
canonical_category(); the earlier names appear nowhere else.
"""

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
