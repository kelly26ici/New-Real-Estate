"""The chat model and the agent graph.

The provider is NVIDIA NIM, which has a first-party LangChain integration
(`langchain-nvidia-ai-endpoints`), so `ChatNVIDIA` is the supported route — no
`ChatOpenAI` compatibility shim and no manual endpoint plumbing.

Reasoning models on NVIDIA spend part of the output budget on hidden reasoning
before any visible text, so `max_tokens` is sized for the reasoning plus a real
answer. It is not a "max response length" knob.
"""

from __future__ import annotations

from langchain_nvidia_ai_endpoints import ChatNVIDIA

from .config import Settings

SYSTEM_PROMPT = """You are the Atlas concierge, a property search assistant for a real-estate site.

Rules:
- Answer in the visitor's language, briefly, and name what you found in the catalogue.
- Never invent a listing, price or neighbourhood. If `search_properties_tool` returns nothing, say so.
- Ground any property you mention in a tool result, not in memory.
- The cards are the answer's evidence; a turn that claims matches without tool results is a failure.
"""


def create_model(settings: Settings) -> ChatNVIDIA:
    """Build the NVIDIA-backed chat model.

    Only parameters `ChatNVIDIA` declares are passed. `streaming` is not one of
    them: streaming on a LangChain chat model is a call-time capability
    (`.stream()`, which `astream_events` uses), not a constructor setting, so
    passing `streaming=True` would be forwarded as an unknown field into
    `model_kwargs` and warned about while changing nothing. `max_retries` is
    likewise absent from the signature and is not passed.

    `timeout` is accepted: it is declared as a client transport option and popped
    from the extras so it does not reach `model_kwargs`, then applied to the
    HTTP client, so a stuck provider cannot hold a request open forever.

    `max_completion_tokens` is the current name for the output budget; the older
    `max_tokens` spelling is deprecated in `langchain-nvidia-ai-endpoints` 1.5
    and warns, so it is not used. The budget covers a reasoning model's hidden
    reasoning plus the visible answer.

    `api_key` is passed explicitly rather than left to the integration's own
    environment lookup. `Settings` reads `.env.local`, and a value loaded from a
    file into the settings object never reaches `os.environ` — so the lookup the
    integration performs finds nothing and the client starts unauthenticated. It
    warns rather than failing, which makes a service that looks healthy and
    answers nothing.
    """

    return ChatNVIDIA(
        model=settings.model,
        temperature=0.2,
        max_completion_tokens=1024,
        timeout=settings.request_timeout,
        api_key=settings.nvidia_api_key.get_secret_value(),
    )