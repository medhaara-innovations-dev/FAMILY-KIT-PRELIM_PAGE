"""Provider boundary for the scanner's existing structured extraction calls."""

import json
from dataclasses import dataclass, field

from botocore.exceptions import BotoCoreError, ClientError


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
