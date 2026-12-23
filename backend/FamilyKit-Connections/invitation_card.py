"""Serve social metadata and a branded image without receiving the acceptance token."""
import base64
from html import escape
from io import BytesIO
from pathlib import Path
import re
import secrets
from urllib.parse import urlsplit

from botocore.exceptions import ClientError

ASSETS = Path(__file__).with_name("preview-assets")
CARD_SIZE = (1200, 630)
MAX_PHOTO_BYTES = 5 * 1024 * 1024


def photo_for(user, members, s3, bucket):
    member = members.get_item(Key={"userId": user, "memberId": "PROFILE#SELF"},
                              ProjectionExpression="profilePictureKey", ConsistentRead=True).get("Item") or {}
    key = member.get("profilePictureKey")
    if not isinstance(key, str) or not key.startswith(f"profile-pictures/{user}/PROFILE#SELF/"):
        return None
    response = s3.get_object(Bucket=bucket, Key=key)
    with response["Body"] as body:
        if response["ContentLength"] > MAX_PHOTO_BYTES:
            return None
        return body.read(MAX_PHOTO_BYTES)


def card_image(name, photo):
    from PIL import Image, ImageDraw, ImageFont, ImageOps

    image = Image.new("RGB", CARD_SIZE, "#f2ebff")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((36, 36, 1164, 594), radius=44, fill="#2d0b84")
    draw.ellipse((730, 100, 1260, 630), fill="#381496")
    draw.rounded_rectangle((85, 84, 258, 153), radius=26, fill="#f5efff")
    with Image.open(ASSETS / "familykit-192.png") as logo:
        logo = logo.convert("RGBA").resize((48, 48), Image.Resampling.LANCZOS)
        image.paste(logo, (100, 94), logo)
    semi_bold = ASSETS / "Poppins-SemiBold.ttf"
    medium = ASSETS / "Poppins-Medium.ttf"
    draw.text((154, 107), "FamilyKit", font=ImageFont.truetype(semi_bold, 21), fill="#2d0b84")
    draw.rounded_rectangle((90, 197, 332, 245), radius=23, fill="#eaff8e")
    draw.text((110, 209), "FAMILY INVITATION", font=ImageFont.truetype(semi_bold, 19), fill="#2d0b84")
    heading = ImageFont.truetype(semi_bold, 60)
    draw.text((89, 278), "Connect with", font=heading, fill="white")
    draw.text((89, 350), "your family.", font=heading, fill="white")
    caption = ImageFont.truetype(medium, 29)
    label = f"Invited by {name}" if name else "A private invitation to FamilyKit"
    while draw.textlength(label, font=caption) > 610:
        label = label[:-2].rstrip() + "\u2026"
    draw.text((92, 470), label, font=caption, fill="#eaff8e")

    draw.ellipse((801, 173, 1097, 469), fill="#eaff8e")
    avatar = None
    if photo:
        try:
            with Image.open(BytesIO(photo), formats=["JPEG", "PNG", "WEBP"]) as original:
                if original.width * original.height <= 16_000_000:
                    avatar = ImageOps.fit(ImageOps.exif_transpose(original).convert("RGB"), (276, 276))
        except (OSError, ValueError, Image.DecompressionBombError):
            pass
    if avatar:
        mask = Image.new("L", avatar.size)
        ImageDraw.Draw(mask).ellipse((0, 0, 275, 275), fill=255)
        image.paste(avatar, (811, 183), mask)
    else:
        draw.ellipse((811, 183, 1087, 459), fill="#f5efff")
        initial = (name or "F")[0].upper()
        draw.text((949, 328), initial, font=ImageFont.truetype(semi_bold, 110), fill="#2d0b84", anchor="mm")
    output = BytesIO()
    image.save(output, format="JPEG", quality=88, optimize=True)
    return output.getvalue()


def render_invitation_card(event, *, get, active_invite, now, web_origin, members, s3, photo_bucket):
    preview_id = (event.get("pathParameters") or {}).get("previewId", "")
    request = event.get("requestContext") or {}
    domain = request.get("domainName", "")
    origin = urlsplit(web_origin)
    if (not re.fullmatch(r"[0-9a-f]{64}", preview_id)
            or not re.fullmatch(r"[a-zA-Z0-9.-]+", domain)
            or origin.scheme != "https" or not origin.hostname
            or origin.username or origin.password or origin.path not in ("", "/") or origin.query or origin.fragment):
        return {"statusCode": 404, "body": "Invitation preview unavailable."}

    invitation = get("INVITE#" + preview_id)
    active = active_invite(invitation, now)
    name = invitation.get("inviterName", "")[:100] if active and invitation.get("previewPersonalized") else ""
    headers = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer",
               "X-Content-Type-Options": "nosniff"}

    if event.get("routeKey", "").endswith("/image.jpg"):
        photo = None
        if name:
            try:
                photo = photo_for(invitation["inviter"], members, s3, photo_bucket)
            except ClientError:
                pass
        return {"statusCode": 200, "headers": {**headers, "Content-Type": "image/jpeg"},
                "body": base64.b64encode(card_image(name, photo)).decode("ascii"), "isBase64Encoded": True}

    title = f"{name} invited you to FamilyKit" if name else "Your FamilyKit invitation"
    description = "Open FamilyKit to review your invitation and connect with your family."
    base = f"https://{domain}/invite-card/{preview_id}"
    destination = f"{web_origin.rstrip('/')}/?invite=1"
    nonce = secrets.token_urlsafe(18)
    safe_title, safe_description, safe_destination = map(escape, (title, description, destination))
    html = f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{safe_title}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="FamilyKit">
<meta property="og:url" content="{base}">
<meta property="og:title" content="{safe_title}">
<meta property="og:description" content="{safe_description}">
<meta property="og:image" content="{base}/image.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="FamilyKit invitation card">
<meta name="twitter:card" content="summary_large_image">
</head><body><main><h1>{safe_title}</h1><p>{safe_description}</p>
<a id="continue" href="{safe_destination}">Open FamilyKit</a></main>
<script nonce="{nonce}">
const token = new URLSearchParams(location.hash.slice(1)).get("token");
if (/^[A-Za-z0-9_-]{{43}}$/.test(token || "")) {{
  const target = document.getElementById("continue");
  target.href += "#token=" + token;
  location.replace(target.href);
}}
</script></body></html>"""
    return {"statusCode": 200, "headers": {**headers, "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": f"default-src 'none'; script-src 'nonce-{nonce}'; base-uri 'none'; frame-ancestors 'none'"},
            "body": html}
