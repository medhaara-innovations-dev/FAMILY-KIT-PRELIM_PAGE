"""Provider boundary for the scanner's existing structured extraction calls."""

import base64
import json
import os
import re
from dataclasses import dataclass, field
from functools import lru_cache

from botocore.exceptions import BotoCoreError, ClientError
from extraction_trace import record_usage


@dataclass(frozen=True)
class ExtractionRequest:
    content: bytes
    media_format: str
    instructions: str
    model: str
    max_output_tokens: int
    scope: str = "initial"
    required_keys: tuple = ()
    page_refs: tuple = ()
    max_input_bytes: int | None = None


@dataclass(frozen=True)
class ExtractionResult:
    model: str
    scope: str
    payload: dict = field(default_factory=dict)
    usage: dict = field(default_factory=dict)
    stop_reason: str | None = None
    error: str | None = None
    processed_pages: tuple = ()
    provider: str = "bedrock"

    @property
    def candidates(self):
        return self.payload.get("details")

    @property
    def classification(self):
        return self.payload.get("documentType")

    @property
    def people(self):
        return self.payload.get("people")

    def require_payload(self):
        if self.error:
            raise ExtractionError(self.error)
        return self.payload


class ExtractionError(ValueError):
    """Contains only a normalized failure category."""


def extract_document(client, request):
    provider = os.environ.get("SCANNER_EXTRACTION_PROVIDER", "bedrock")
    if provider == "bedrock":
        result = extract_bedrock(client, request)
    elif provider == "gemini":
        result = extract_gemini(request, timeout=client.meta.config.read_timeout)
    else:
        result = ExtractionResult(request.model, request.scope, provider="unknown", error="provider_failure")
    record_usage(result)
    return result


@lru_cache(maxsize=1)
def vertex_connection():
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2.service_account import Credentials

    config = json.loads(os.environ.get("GOOGLE_SERVICE_ACCOUNT_JSON", ""))
    token_uri = "https://oauth2.googleapis.com/token"
    if (not isinstance(config, dict) or config.get("type") != "service_account"
            or config.get("token_uri") != token_uri
            or config.get("universe_domain", "googleapis.com") != "googleapis.com"):
        raise ValueError("Invalid service account configuration")
    project = os.environ.get("GEMINI_PROJECT_ID") or config.get("project_id", "")
    location = os.environ.get("GEMINI_LOCATION", "")
    if not isinstance(project, str) or not re.fullmatch(r"[a-z0-9-]+", project) or not re.fullmatch(r"[a-z0-9-]+", location):
        raise ValueError("Invalid Vertex project or location")
    credentials = Credentials.from_service_account_info(
        config, scopes=["https://www.googleapis.com/auth/cloud-platform"])
    host = "aiplatform.googleapis.com" if location == "global" else f"{location}-aiplatform.googleapis.com"
    endpoint = f"https://{host}/v1/projects/{project}/locations/{location}/publishers/google/models"
    return AuthorizedSession(credentials, refresh_timeout=10, max_refresh_attempts=0), endpoint


def extract_gemini(request, timeout):
    def result(**kwargs):
        return ExtractionResult(model=request.model, scope=request.scope, provider="gemini", **kwargs)

    mime = {"pdf": "application/pdf", "jpeg": "image/jpeg", "png": "image/png"}.get(request.media_format)
    if not mime or not request.content or (
        request.max_input_bytes is not None and len(request.content) > request.max_input_bytes
    ):
        return result(error="unreadable_input")
    if not re.fullmatch(r"gemini-[a-z0-9.-]+", request.model):
        return result(error="provider_failure")
    body = {
        "contents": [{"role": "user", "parts": [
            {"text": request.instructions},
            {"inlineData": {"mimeType": mime, "data": base64.b64encode(request.content).decode("ascii")}},
        ]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "maxOutputTokens": request.max_output_tokens,
            "temperature": 0,
        },
    }
    try:
        from google.auth.exceptions import GoogleAuthError
        from requests.exceptions import RequestException
    except ImportError:
        return result(error="provider_failure")
    try:
        session, endpoint = vertex_connection()
        response = session.post(f"{endpoint}/{request.model}:generateContent", json=body,
                                timeout=(3, timeout), max_allowed_time=timeout, allow_redirects=False)
        if response.status_code != 200:
            return result(error="provider_failure")
    except (GoogleAuthError, RequestException, KeyError, TypeError, ValueError):
        return result(error="provider_failure")
    metadata = {}
    try:
        data = response.json()
        usage = data.get("usageMetadata") or {}
        token_keys = {"inputTokens": "promptTokenCount", "outputTokens": "candidatesTokenCount",
                      "totalTokens": "totalTokenCount"}
        metadata = {"usage": {
            key: usage[source] for key, source in token_keys.items()
            if type(usage.get(source)) is int and usage[source] >= 0
        }}
        thoughts = usage.get("thoughtsTokenCount")
        if type(thoughts) is int and thoughts > 0 and "outputTokens" in metadata["usage"]:
            metadata["usage"]["outputTokens"] += thoughts
        if data.get("promptFeedback", {}).get("blockReason"):
            return result(error="safety_rejection", **metadata)
        candidate = (data.get("candidates") or [{}])[0]
        stop = candidate.get("finishReason")
        metadata["stop_reason"] = stop
        if stop in {"SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "MODEL_ARMOR"}:
            return result(error="safety_rejection", **metadata)
        if stop != "STOP":
            return result(error="truncated_response" if stop == "MAX_TOKENS" else "provider_failure", **metadata)
        raw = "".join(part.get("text", "") for part in candidate["content"]["parts"] if not part.get("thought"))
        payload = json.loads(raw)
    except (KeyError, AttributeError, TypeError, ValueError):
        return result(error="malformed_response", **metadata)
    if not isinstance(payload, dict) or any(not payload.get(key) for key in request.required_keys):
        return result(error="validation_failure", **metadata)
    return result(payload=payload, **metadata)


def extract_bedrock(client, request):
    def result(**kwargs):
        return ExtractionResult(model=request.model, scope=request.scope, **kwargs)

    if not request.content or (
        request.max_input_bytes is not None and len(request.content) > request.max_input_bytes
    ):
        return result(error="unreadable_input")
    media = {"format": request.media_format, "source": {"bytes": request.content}}
    if request.media_format == "pdf":
        media["name"] = "Uploaded document"
    modality = "document" if request.media_format == "pdf" else "image"
    try:
        response = client.converse(
            modelId=request.model,
            messages=[{"role": "user", "content": [{"text": request.instructions}, {modality: media}]}],
            inferenceConfig={"maxTokens": request.max_output_tokens, "temperature": 0},
        )
    except (BotoCoreError, ClientError):
        return result(error="provider_failure")
    stop = response.get("stopReason")
    usage = response.get("usage") or {}
    metadata = {
        "stop_reason": stop,
        "usage": {key: usage[key] for key in ("inputTokens", "outputTokens", "totalTokens")
                  if type(usage.get(key)) is int and usage[key] >= 0},
    }
    if stop != "end_turn":
        return result(error="truncated_response" if stop == "max_tokens" else "provider_failure", **metadata)
    try:
        raw = "".join(block.get("text", "") for block in response["output"]["message"]["content"]).strip()
        if raw.startswith("```") and raw.endswith("```"):
            raw = raw.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
        payload = json.loads(raw)
    except (KeyError, AttributeError, TypeError, ValueError):
        return result(error="malformed_response", **metadata)
    if not isinstance(payload, dict) or any(not payload.get(key) for key in request.required_keys):
        return result(error="validation_failure", **metadata)
    # Converse does not attest which original pages it read.
    return result(payload=payload, **metadata)
