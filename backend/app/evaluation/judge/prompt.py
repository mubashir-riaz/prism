"""Prompt templates and default rubric for the LLM-as-judge evaluator."""

DEFAULT_RUBRIC = (
    "Rate how well the model output answers the input. "
    "5 = fully correct and well-formed. "
    "3 = partially correct or missing key information. "
    "1 = incorrect, off-topic, or unusable."
)

JUDGE_PROMPT_TEMPLATE = """You are an evaluation judge. Score the model output on a 1-5 scale.

Rubric:
{rubric}

Input:
{input}

Model output:
{output}

Reference answer (for context only, may be empty):
{expected}

Respond with ONLY valid JSON of the form:
{{"score": <integer 1-5>, "rationale": "<one-sentence explanation>"}}
"""


def build_judge_prompt(
    *,
    input: str,
    output: str,
    expected: str,
    rubric: str = DEFAULT_RUBRIC,
) -> str:
    """Format the pointwise 1–5 judge prompt with an optional reference answer."""
    return JUDGE_PROMPT_TEMPLATE.format(
        rubric=rubric,
        input=input,
        output=output,
        expected=expected or "(none)",
    )
