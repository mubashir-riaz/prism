"""Robust JSON extraction and score normalisation for judge LLM responses."""

from __future__ import annotations

import json
import re
from typing import Any


class JudgeParseError(Exception):
    """Raised when a judge response cannot be parsed into a valid score and rationale."""


_FENCED_JSON_RE = re.compile(
    r"```(?:json)?\s*\n?(.*?)\n?\s*```",
    re.DOTALL | re.IGNORECASE,
)
_BRACE_OBJECT_RE = re.compile(r"\{.*\}", re.DOTALL)


def _extract_json_dict(raw: str) -> dict[str, Any]:
    """Attempt to extract a JSON object from raw, fenced, or preamble-wrapped text."""
    text = raw.strip()
    if not text:
        raise JudgeParseError("Judge response is empty.")

    candidates: list[str] = [text]

    fence_match = _FENCED_JSON_RE.search(text)
    if fence_match is not None:
        candidates.append(fence_match.group(1).strip())

    brace_match = _BRACE_OBJECT_RE.search(text)
    if brace_match is not None:
        candidates.append(brace_match.group(0).strip())

    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            return parsed

    # Fallback: decode the first valid JSON object starting at the first '{'.
    first_brace = text.find("{")
    if first_brace != -1:
        try:
            parsed, _ = json.JSONDecoder().raw_decode(text, first_brace)
        except json.JSONDecodeError as exc:
            raise JudgeParseError(f"Invalid JSON in judge response: {exc}") from exc
        if isinstance(parsed, dict):
            return parsed

    raise JudgeParseError("No valid JSON object found in judge response.")


def parse_judge_response(raw: str) -> tuple[float, str, int]:
    """Parse raw LLM judge output into ``(normalized_score_0_to_1, rationale, raw_score_1_to_5)``.

    Handles:
    1. Raw JSON: ``{"score": 4, "rationale": "..."}``
    2. Fenced JSON: ```` ```json\\n{...}\\n``` ````
    3. JSON preceded by conversational preamble text

    Raises ``JudgeParseError`` if JSON extraction fails, ``score`` is not an
    integer in ``[1, 5]``, or ``rationale`` is missing/empty.
    """
    if not isinstance(raw, str):
        raise JudgeParseError(f"Expected string judge response, got {type(raw).__name__}.")

    data = _extract_json_dict(raw)

    if "score" not in data:
        raise JudgeParseError("Missing 'score' field in judge response.")

    raw_score = data["score"]
    if isinstance(raw_score, bool):
        raise JudgeParseError("Invalid boolean value for 'score' in judge response.")
    if isinstance(raw_score, float):
        if not raw_score.is_integer():
            raise JudgeParseError(f"Score must be an integer 1–5, got {raw_score!r}.")
        score_int = int(raw_score)
    elif isinstance(raw_score, int):
        score_int = raw_score
    else:
        raise JudgeParseError(f"Score must be an integer 1–5, got {raw_score!r}.")

    if not (1 <= score_int <= 5):
        raise JudgeParseError(f"Score {score_int} out of allowed range [1, 5].")

    rationale = data.get("rationale")
    if not isinstance(rationale, str) or not rationale.strip():
        raise JudgeParseError("Missing or empty 'rationale' field in judge response.")

    normalized = (score_int - 1) / 4.0
    return normalized, rationale.strip(), score_int
