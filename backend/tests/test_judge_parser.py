"""Unit tests for app/evaluation/judge/prompt.py and app/evaluation/judge/parser.py."""

import pytest

from app.evaluation.judge.parser import JudgeParseError, parse_judge_response
from app.evaluation.judge.prompt import DEFAULT_RUBRIC, build_judge_prompt


# ---------------------------------------------------------------------------
# parse_judge_response — happy paths
# ---------------------------------------------------------------------------


class TestParseJudgeResponseValid:
    def test_clean_json_returns_normalized_score_rationale_and_raw(self):
        raw = '{"score": 4, "rationale": "Accurate and concise."}'
        norm, rationale, raw_score = parse_judge_response(raw)
        assert norm == pytest.approx(0.75)
        assert rationale == "Accurate and concise."
        assert raw_score == 4

    def test_fenced_json_returns_same_result(self):
        raw = '```json\n{"score": 4, "rationale": "Accurate and concise."}\n```'
        norm, rationale, raw_score = parse_judge_response(raw)
        assert norm == pytest.approx(0.75)
        assert rationale == "Accurate and concise."
        assert raw_score == 4

    def test_preamble_plus_json_returns_same_result(self):
        raw = (
            "Here is my evaluation:\n"
            '{"score": 4, "rationale": "Accurate and concise."}'
        )
        norm, rationale, raw_score = parse_judge_response(raw)
        assert norm == pytest.approx(0.75)
        assert rationale == "Accurate and concise."
        assert raw_score == 4

    def test_score_boundaries_1_to_0_and_5_to_1(self):
        norm1, _, raw1 = parse_judge_response('{"score": 1, "rationale": "Wrong."}')
        assert norm1 == pytest.approx(0.0)
        assert raw1 == 1

        norm5, _, raw5 = parse_judge_response('{"score": 5, "rationale": "Perfect."}')
        assert norm5 == pytest.approx(1.0)
        assert raw5 == 5


# ---------------------------------------------------------------------------
# parse_judge_response — error paths
# ---------------------------------------------------------------------------


class TestParseJudgeResponseErrors:
    def test_score_zero_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response('{"score": 0, "rationale": "Too low."}')

    def test_score_six_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response('{"score": 6, "rationale": "Too high."}')

    def test_garbage_string_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response("not json at all — totally unstructured")

    def test_empty_string_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response("   ")

    def test_missing_rationale_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response('{"score": 3}')

    def test_blank_rationale_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response('{"score": 3, "rationale": "   "}')

    def test_boolean_score_raises_parse_error(self):
        with pytest.raises(JudgeParseError):
            parse_judge_response('{"score": true, "rationale": "Bool is not a score."}')


# ---------------------------------------------------------------------------
# build_judge_prompt
# ---------------------------------------------------------------------------


class TestBuildJudgePrompt:
    def test_formats_fields_and_uses_none_placeholder_when_expected_empty(self):
        rendered = build_judge_prompt(
            input="What is 2+2?",
            output="4",
            expected="",
            rubric=DEFAULT_RUBRIC,
        )
        assert DEFAULT_RUBRIC in rendered
        assert "What is 2+2?" in rendered
        assert "4" in rendered
        assert "(none)" in rendered
