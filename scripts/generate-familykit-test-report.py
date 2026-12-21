"""Generate the QA report from the live smoke and scanner test result artifacts."""
import ast
import json
import os
from collections import Counter
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, LongTable, TableStyle, PageBreak

root = Path(__file__).resolve().parents[1]
temp = Path(os.environ["TEMP"])
live = json.loads((temp / "familykit-founding-results.json").read_text(encoding="utf-8"))
scanner = json.loads((temp / "familykit-scanner-results.json").read_text(encoding="utf-8"))
output = root / "output/pdf/FamilyKit-Mumbai-QA-By-Feature.pdf"
output.parent.mkdir(parents=True, exist_ok=True)

purple = colors.HexColor('#32117d')
styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name='ReportTitle', fontName='Helvetica-Bold', fontSize=29, leading=34, textColor=purple, spaceAfter=12))
styles.add(ParagraphStyle(name='Section', fontName='Helvetica-Bold', fontSize=16, leading=20, textColor=purple, spaceAfter=8))
styles.add(ParagraphStyle(name='BodySmall', fontName='Helvetica', fontSize=10, leading=14, spaceAfter=7))
styles.add(ParagraphStyle(name='Cell', fontName='Helvetica', fontSize=8, leading=10.5, alignment=TA_LEFT, splitLongWords=True))
styles.add(ParagraphStyle(name='HeadCell', fontName='Helvetica-Bold', fontSize=8, leading=10, textColor=colors.white))

def clean(value):
    return str(value).encode('ascii', 'replace').decode('ascii')

def p(value, style='BodySmall'):
    return Paragraph(escape(clean(value)).replace('\n', '<br/>'), styles[style])

def row(name, expected, actual, status):
    return dict(name=name, expected=expected, actual=actual, status=status)

def table(rows):
    data = [[p(v, 'HeadCell') for v in ('ID / test case', 'Expected output', 'Observed / generated output', 'Result')]]
    for n, item in enumerate(rows, 1):
        data.append([p(f'{n:03d}  {item["name"]}', 'Cell'), p(item['expected'], 'Cell'), p(item['actual'], 'Cell'), p(item['status'], 'Cell')])
    t = LongTable(data, colWidths=[85*mm, 78*mm, 81*mm, 23*mm], repeatRows=1, hAlign='LEFT')
    rules = [('BACKGROUND', (0,0), (-1,0), purple), ('VALIGN', (0,0), (-1,-1), 'TOP'),
             ('ROWBACKGROUNDS', (0,1), (-1,-1), [colors.white, colors.HexColor('#f3eff9')]),
             ('LEFTPADDING', (0,0), (-1,-1), 6), ('RIGHTPADDING', (0,0), (-1,-1), 6),
             ('TOPPADDING', (0,0), (-1,-1), 5), ('BOTTOMPADDING', (0,0), (-1,-1), 5)]
    for index, item in enumerate(rows, 1):
        color = {'PASS':'#d9efdf','FAIL':'#f9d8d8','ERROR':'#f9d8d8','PENDING':'#fff0cb','PRIOR':'#e0e8f9'}.get(item['status'], '#eeeeee')
        rules.append(('BACKGROUND', (-1,index), (-1,index), colors.HexColor(color)))
    t.setStyle(TableStyle(rules))
    return t

frontend = [
    row('Landing - mobile founding offer', 'Login, founding CTA, live capacity values visible', '390 px: CTA, Login and 98 families / 195 member spots rendered with observed API response fixture', 'PASS'),
    row('Landing - desktop founding offer', 'Same offer at desktop width', '1440 px: CTA, Login and 98 / 195 rendered', 'PASS'),
    row('Landing - closed registration', 'Founding button disabled when newFamiliesOpen is false', 'Closed fixture disabled the button', 'PASS'),
    row('Session refresh', 'Foreground, deduplication, transient failure, reconnect, expiry and cleanup handled', 'node scripts/test-session-refresh.mjs passed all named scenarios', 'PASS'),
    row('Production build', 'Vite produces distributable assets with no build errors', 'Build completed successfully; chunk size warning remains', 'PASS'),
    row('Responsive page routes', 'All registered screens render without blank page or horizontal overflow at six viewports', 'Prior local audit: 39 route cases x 6 viewport sizes, zero reported problems; mocked API data', 'PRIOR'),
    row('Notification settings layout', 'Three switches; no subtitle overlap or horizontal overflow', 'Prior local browser audit: 320, 370, 390, 446, 768, 1440 px; zero overlap', 'PRIOR'),
    row('Live Amplify deep links', 'All page URLs return the SPA shell directly', 'Prior live audit: 26/36 returned app shell; 10 returned HTTP 404. Hosting rewrite still requires verification.', 'PENDING'),
]
push = [
    ('Reminder timing', 'IST due times, end-of-month repeats, bell agreement'),
    ('Occurrence updates', 'Completed, cancelled, moved and shared occurrences respected'),
    ('Activity changes', 'Silent initial snapshot, topic filtering and deleted scans ignored'),
    ('Subscription validation', 'Only supported endpoints, keys, and preferences accepted'),
    ('Preference groups', 'Reminder, release and suggestion delivery respects selected groups'),
    ('JWT and encrypted delivery', 'Ownership, encryption, deduplication and expired endpoints enforced'),
    ('Scheduled retry', 'Retry delivers due event once for opted-in device'),
    ('Service worker safety', 'Untrusted title, body and external URL ignored'),
]
frontend.extend(row('Push - '+name, expected, 'Automated node assertion passed', 'PASS') for name, expected in push)

# Extract representative assertions from the existing named scanner cases.
assertions = {}
for file in (root / 'backend/FamilyKit-DocumentScanner/tests').glob('test_*.py'):
    source = file.read_text(encoding='utf-8-sig')
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.FunctionDef) and node.name.startswith('test_'):
            examples = []
            for call in ast.walk(node):
                if isinstance(call, ast.Call) and isinstance(call.func, ast.Attribute) and call.func.attr.startswith('assert'):
                    examples.append(ast.unparse(call))
            if examples:
                assertions[(file.stem, node.name)] = ' | '.join(examples[:2])[:260]
for item in scanner:
    parts = item['name'].split('.')
    assertion = assertions.get((parts[0], parts[-1]))
    if assertion:
        item['expected'] = assertion.replace('self.', '')
    item['name'] = parts[0].removeprefix('test_') + ' / ' + parts[-1].removeprefix('test_').replace('_', ' ')

pending = [
    ('Authentication - email OTP', 'Register new mailbox, verify correct code, reject expired/replayed code; resend succeeds'),
    ('Authentication - PIN login', 'Correct PIN opens home, wrong PIN fails, registered name appears; lock after inactivity'),
    ('Forgot PIN / reset', 'Verified email reset code changes PIN; old PIN rejected; expired code rejected'),
    ('Google sign-in', 'OAuth callback returns to correct account; rejected consent handled'),
    ('Founding cap', 'At 100 reservations reject new family atomically; invitation rules still work'),
    ('Founding count refresh', 'After a genuine new verified member or connection, display updates after cache expiry'),
    ('Family member photos / social links', 'Upload, preview, replace, delete photo; links open intended external profile'),
    ('Family invitation / connected accounts', 'Create invite, reject self-use and replay, accept with eligible peer, disconnect'),
    ('Document manage access', 'Grant view/download/share separately; recipient sees only permitted files; revocation enforced'),
    ('Profile access permissions', 'Save category and document-specific grants, reload, and verify recipient actions'),
    ('Original file storage', 'Upload PDF/JPEG/PNG, signed URL returns exact bytes, unauthorized user rejected'),
    ('Real Gemini extraction', 'Representative document from each category produces accurate reviewed fields, failure is recoverable'),
    ('Scanner review navigation', 'View record opens exact saved record based on category and identity'),
    ('Education, health, finance, legal, property, insurance, vehicle, bills', 'Each category lists only matching records, opens correct originals and extracted fields'),
    ('Nominees', 'Save nominee from supported policy, display correct member and permissions'),
    ('Bills and renewals', 'Due date and history shown; payment flow validated against actual enabled payment provider'),
    ('Diary / Notes editing', 'Save, update, delete, cancel, reload draft and reject cross-account access'),
    ('Events recurring / family share', 'Occurrence edit and completion, time zone correctness, private notes remain private'),
    ('Important contacts', 'All categories, input validation, duplicates, access isolation, shared contacts'),
    ('Push real phone', 'User enables permissions, receives reminder in background, tap opens intended destination'),
    ('Push app updates', 'Publish new release marker, opted-in devices receive one update notification'),
    ('Push smart suggestions', 'New review-needed document triggers only opted-in devices'),
    ('Search / voice search', 'Search returns relevant records, empty/no-result handling, deny microphone safely'),
    ('Refer family / history', 'Share referral, correct state/history displayed'),
    ('Help and support / report problem', 'Open guidance and submit supported issue flow'),
    ('PWA install / lock / offline', 'Installed launch, PIN lock and resume, offline screen and recovery'),
    ('Responsive populated states', 'Long names, real files, dialogs, keyboard, landscape, zoom and screen reader remain usable'),
]
pending = [row(name, expected, 'Not executed end-to-end in this run; requires appropriate fixture/device or test account.', 'PENDING') for name, expected in pending]

summary = Counter(item['status'] for item in live + scanner + frontend + pending)
feature_order = [
    'Landing and founding enrollment', 'Authentication and session security', 'Profile and family members',
    'Family invitations and connections', 'Document access and permissions', 'Original document storage and review',
    'Scanner recognition, validation and extraction', 'Identity and personal documents', 'Education and career',
    'Finance and bank records', 'Insurance and nominees', 'Vehicle and travel', 'Household invoices and warranties',
    'Health, legal and property categories', 'Bills and renewals', 'Diary', 'Notes', 'Events and calendar',
    'Important contacts', 'Push notifications', 'Search and voice search', 'Refer family', 'Help and support',
    'PWA and responsive frontend',
]
groups = {name: [] for name in feature_order}

def add(feature, item, source):
    groups[feature].append({**item, 'name': f'{source} | {item["name"]}'})

personal_feature = {'/diary': 'Diary', '/notes': 'Notes', '/events': 'Events and calendar', '/contacts': 'Important contacts'}
last_personal = None
for item in live:
    name = item['name']
    if 'founding' in name.lower() or 'reservation' in name.lower(): feature = 'Landing and founding enrollment'
    elif 'auth:' in name: feature = 'Profile and family members' if '/profile' in name else 'Authentication and session security'
    elif 'family-connection' in name: feature = 'Family invitations and connections'
    elif name.startswith('family'): feature = 'Profile and family members'
    elif name.startswith('documents'): feature = 'Original document storage and review' if '/documents' in name else 'Scanner recognition, validation and extraction'
    elif 'notifications/push' in name: feature = 'Push notifications'
    else:
        matched = next((value for path, value in personal_feature.items() if path in name), None)
        if matched: last_personal = matched
        feature = matched or last_personal
        if feature is None: raise ValueError(f'Unclassified live result: {name}')
        if 'record route' in name: item = {**item, 'name': name.replace('record route', feature.lower() + ' record')}
    add(feature, item, 'LIVE')

for item in scanner:
    name = item['name'].lower()
    if any(word in name for word in ('nominee', 'policy', 'insurance')): feature = 'Insurance and nominees'
    elif any(word in name for word in ('education', 'marks', 'degree', 'qualification')): feature = 'Education and career'
    elif any(word in name for word in ('bank details', 'bank_details', 'cheque', 'passbook')): feature = 'Finance and bank records'
    elif any(word in name for word in ('household', 'warranty', 'invoice', 'service receipt', 'device')): feature = 'Household invoices and warranties'
    elif any(word in name for word in ('rc_book', 'rc book', 'vehicle', 'registration date', 'purchase date', 'driving_licence', 'driving licence')): feature = 'Vehicle and travel'
    elif any(word in name for word in ('aadhaar', 'pan_details', 'pan card', 'passport', 'ration', 'voter', 'birth certificate', 'caste certificate', 'income', 'ews')): feature = 'Identity and personal documents'
    elif any(word in name for word in ('medical', 'health', 'legal', 'property')): feature = 'Health, legal and property categories'
    elif any(word in name for word in ('duplicate', 'version', 'replacement', 'save reopen', 'upload retry', 'custom fields', 'original', 'reopen through')): feature = 'Original document storage and review'
    else: feature = 'Scanner recognition, validation and extraction'
    add(feature, item, 'SCANNER')

for item in frontend:
    name = item['name']
    if name.startswith('Landing'): feature = 'Landing and founding enrollment'
    elif name.startswith('Session'): feature = 'Authentication and session security'
    elif name.startswith(('Push', 'Notification')): feature = 'Push notifications'
    else: feature = 'PWA and responsive frontend'
    add(feature, item, 'BROWSER / AUTOMATED')

pending_features = [
    'Authentication and session security', 'Authentication and session security', 'Authentication and session security',
    'Authentication and session security', 'Landing and founding enrollment', 'Landing and founding enrollment',
    'Profile and family members', 'Family invitations and connections', 'Document access and permissions',
    'Document access and permissions', 'Original document storage and review', 'Scanner recognition, validation and extraction',
    'Original document storage and review', 'Health, legal and property categories', 'Insurance and nominees',
    'Bills and renewals', 'Notes', 'Events and calendar', 'Important contacts', 'Push notifications', 'Push notifications',
    'Push notifications', 'Search and voice search', 'Refer family', 'Help and support', 'PWA and responsive frontend',
    'PWA and responsive frontend',
]
assert len(pending_features) == len(pending)
for feature, item in zip(pending_features, pending): add(feature, item, 'PLANNED')
assert sum(len(items) for items in groups.values()) == len(live + scanner + frontend + pending)
assert Counter(item['status'] for items in groups.values() for item in items) == summary

story = [p('FamilyKit', 'ReportTitle'), p('Mumbai QA test report', 'Section'),
         p('21 December 2026 | mumbai_branch | AWS ap-south-1 | Account 675396683164'),
         p('Scope: founding-family rollout, live authenticated API smoke tests, scanner unit/HTTP regressions, notification and frontend verification, and outstanding end-to-end scenarios.'),
         p('Founding deployment: live GET /founding returned mode=founding, remainingFamilies=100, displayRemainingFamilies=98, remainingMemberSpots=195, newFamiliesOpen=true before the synthetic signup. The temporary reservation was released after testing. Dynamic display counts follow the reference calculation and therefore differ from the reservation counter.'),
         p('Results summary', 'Section'), table([row('Executed / recorded cases', 'Pass, failure and error results are recorded separately', ', '.join(f'{key}: {value}' for key,value in sorted(summary.items())), 'PASS'),
         row('Scanner regression suite', '197 test cases pass', '183 passed; 4 assertion failures; 10 errors. Several errors are missing symbols in isolated test fixtures. Four failures require investigation.', 'FAIL'),
         row('Live API smoke suite', 'Synthetic signup and module operations succeed', f'{len(live)} recorded checks; ' + ', '.join(f'{k}: {v}' for k,v in Counter(x['status'] for x in live).items()), 'PASS' if all(x['status']=='PASS' for x in live) else 'FAIL')]),
         Spacer(1, 8), p('Coverage boundary: this is a module and feature regression report, with individual scanner cases and live API checks. Pending cases require further execution. The results do not establish exhaustive coverage of all internal functions.'),
         PageBreak(), p('Feature summary', 'Section'), p('Each section below groups live results, fixture tests and outstanding scenarios for that product feature. Counts are unchanged from the original report.'),
         table([row(feature, f'{len(items)} recorded cases', ', '.join(f'{status}: {count}' for status, count in sorted(Counter(item['status'] for item in items).items())),
                    'FAIL' if any(item['status'] in ('FAIL', 'ERROR') for item in items) else 'PENDING' if any(item['status']=='PENDING' for item in items) else 'PASS') for feature, items in groups.items() if items]),
         p('Source labels: LIVE = actual Mumbai API; SCANNER = local scanner unit or HTTP fixture; BROWSER / AUTOMATED = browser or automated regression; PLANNED = unexecuted scenario. Scanner expected outputs are representative assertions and live tests use synthetic accounts.')]
for index, (feature, items) in enumerate(((feature, items) for feature, items in groups.items() if items), 1):
    counts = Counter(item['status'] for item in items)
    story.extend([PageBreak(), p(f'{index}. {feature}', 'Section'), p(f'{len(items)} cases | ' + ' | '.join(f'{status}: {count}' for status, count in sorted(counts.items()))), table(items)])

def footer(canvas, doc):
    canvas.setStrokeColor(colors.HexColor('#d8cdea'))
    canvas.line(15*mm, 12*mm, landscape(A4)[0]-15*mm, 12*mm)
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(purple)
    canvas.drawString(15*mm, 8*mm, 'FamilyKit | Mumbai QA | 21 Dec 2026')
    canvas.drawRightString(landscape(A4)[0]-15*mm, 8*mm, f'Page {doc.page}')

SimpleDocTemplate(str(output), pagesize=landscape(A4), leftMargin=15*mm, rightMargin=15*mm, topMargin=15*mm, bottomMargin=19*mm,
    title='FamilyKit Mumbai QA Test Report', author='FamilyKit QA').build(story, onFirstPage=footer, onLaterPages=footer)
print(output)
