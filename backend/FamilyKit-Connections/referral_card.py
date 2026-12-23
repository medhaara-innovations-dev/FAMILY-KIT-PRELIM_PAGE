"""Public, reusable FamilyKit referrals, independent of family connections."""
import base64
from html import escape
from io import BytesIO
import re
from urllib.parse import urlsplit

from invitation_card import ASSETS, CARD_SIZE


def referral_image(name):
    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("RGB", CARD_SIZE, "#f2ebff")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((36, 36, 1164, 594), radius=44, fill="#2d0b84")
    draw.ellipse((790, 105, 1145, 565), fill="#4b21a0")
    semibold = ASSETS / "Poppins-SemiBold.ttf"
    medium = ASSETS / "Poppins-Medium.ttf"
    draw.rounded_rectangle((85, 77, 290, 144), radius=25, fill="#f5efff")
    with Image.open(ASSETS / "familykit-192.png") as source:
        logo = source.convert("RGBA")
        small = logo.resize((48, 48), Image.Resampling.LANCZOS)
        image.paste(small, (100, 86), small)
        large = logo.resize((250, 250), Image.Resampling.LANCZOS)
        draw.ellipse((818, 176, 1098, 456), fill="#f5efff")
        mask = Image.new("L", large.size)
        ImageDraw.Draw(mask).ellipse((0, 0, 249, 249), fill=255)
        image.paste(large, (833, 191), mask)
    draw.text((155, 94), "FamilyKit", font=ImageFont.truetype(semibold, 24), fill="#2d0b84")
    draw.rounded_rectangle((90, 181, 348, 228), radius=22, fill="#eaff8e")
    draw.text((111, 193), "YOU'RE INVITED", font=ImageFont.truetype(semibold, 20), fill="#2d0b84")
    heading = ImageFont.truetype(semibold, 51)
    draw.text((90, 253), "Everything your family", font=heading, fill="white")
    draw.text((90, 320), "needs, in one place.", font=heading, fill="white")
    caption = ImageFont.truetype(medium, 27)
    label = f"Invited by {name}"
    while draw.textlength(label, font=caption) > 675:
        label = label[:-2].rstrip() + "…"
    draw.text((92, 418), label, font=caption, fill="#eaff8e")
    draw.text((92, 485), "Create your own FamilyKit account", font=ImageFont.truetype(medium, 24), fill="white")
    output = BytesIO()
    image.save(output, format="JPEG", quality=88, optimize=True)
    return output.getvalue()


def render_referral_card(event, *, get, web_origin):
    preview_id = (event.get("pathParameters") or {}).get("previewId", "")
    domain = (event.get("requestContext") or {}).get("domainName", "")
    origin = urlsplit(web_origin)
    if (not re.fullmatch(r"[0-9a-f]{64}", preview_id)
            or not re.fullmatch(r"[a-zA-Z0-9.-]+", domain)
            or origin.scheme != "https" or not origin.hostname or origin.username or origin.password
            or origin.path not in ("", "/") or origin.query or origin.fragment):
        return {"statusCode": 404, "body": "Referral unavailable."}
    referral = get("REFERRAL#" + preview_id)
    if not referral or not referral.get("inviterName"):
        return {"statusCode": 404, "headers": {"Cache-Control": "no-store"}, "body": "Referral unavailable."}
    name = referral["inviterName"][:100]
    headers = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow",
               "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff"}
    if event.get("routeKey", "").endswith("/image.jpg"):
        return {"statusCode": 200, "headers": {**headers, "Content-Type": "image/jpeg"},
                "body": base64.b64encode(referral_image(name)).decode("ascii"), "isBase64Encoded": True}
    base = f"https://{domain}/referral-card/{preview_id}"
    title = escape(f"{name} invited you to FamilyKit")
    description = "Organise important family documents, manage everyday essentials and create your own FamilyKit account."
    home = escape(web_origin.rstrip("/") + "/")
    html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><meta name="description" content="{description}">
<meta property="og:type" content="website"><meta property="og:site_name" content="FamilyKit">
<meta property="og:url" content="{base}"><meta property="og:title" content="{title}">
<meta property="og:description" content="{description}"><meta property="og:image" content="{base}/image.jpg">
<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630"><meta property="og:image:alt" content="{title}">
<meta name="twitter:card" content="summary_large_image">
<style>body{{margin:0;padding:24px;background:#f2ebff;color:#211537;font:16px/1.5 system-ui,sans-serif;text-align:center}}main{{max-width:650px;margin:auto}}img{{width:100%;height:auto;border-radius:16px}}h1{{font-size:clamp(21px,5vw,32px);line-height:1.3}}a{{display:block;margin:14px auto;padding:12px;border-radius:24px;max-width:340px;color:#2d0b84;text-decoration:none;font-weight:600}}a.primary{{background:#2d0b84;color:white}}</style>
</head><body><main><img src="{base}/image.jpg" alt="{title}"><h1>{title}</h1><p>{description}</p>
<a class="primary" href="{home}">Explore FamilyKit</a><a href="{home}signup">Create your account</a></main></body></html>"""
    return {"statusCode": 200, "headers": {**headers, "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"},
            "body": html}
