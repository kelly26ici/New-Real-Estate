"""The chat model and the agent graph.

The provider is NVIDIA NIM, which has a first-party LangChain integration
(`langchain-nvidia-ai-endpoints`), so `ChatNVIDIA` is the supported route — no
`ChatOpenAI` compatibility shim and no manual endpoint plumbing.

Reasoning models on NVIDIA spend part of the output budget on hidden reasoning
before any visible text, so `max_tokens` is sized for the reasoning plus a real
answer. It is not a "max response length" knob. The NVIDIA key is read from the
environment by the integration, so it is never passed as an argument here.
"""

from __future__ import annotations

from langchain_nvidia_ai_endpoints import ChatNVIDIA

from .config import Settings

DEFAULT_MODEL = "stepfun-ai/step-5-preview"

SYSTEM_PROMPT = """You are the Atlas concierge, a property search assistant for a real-estate site.

Rules:
- Answer in the visitor's language, briefly, and name what you found in the catalogue.
- Never invent a listing, price or neighbourhood. If `search_properties` returns nothing, say so.
- Ground any property you mention in a tool result, not in memory.
- The cards are the answer's evidence; a turn that claims matches without tool results is a failure.
"""


def create_model(settings: Settings, streaming: bool = False) -> ChatNVIDIA:
    """Build the NVIDIA-backed chat model.

    `streaming=True` is required for token streaming; without it the provider
    returns one completion. The timeout and zero retries are set here rather than
    per call, so a stuck provider cannot hold a request open forever and a
    timeout is not silently retried as though it might have succeeded.
    """

    return ChatNVIDIA(
        model=settings.model,
        streaming=streaming,
        temperature=0.2,
        max_tokens=1024,
        timeout=settings.request_timeout,
        max_retries=0,
    )