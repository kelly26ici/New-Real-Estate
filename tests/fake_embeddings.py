"""Install the third-party modules the AI layer's pure code does not need.

`ai/` imports its providers at module level, so importing a module for a pure
function in it drags in packages that are not installed in this environment
(`langchain`, `langchain_nvidia_ai_endpoints`). The functions under test here —
a catalogue predicate, a text projection — do not call them, but the import
must still resolve.

This is not a fallback and it does not stand in for a provider's behaviour: the
stub installs no endpoint, returns no model, and never reaches a network call.
It makes the module importable so the pure logic can be tested. A test that
needs a real embedding or a real chat model is a different kind of test and is
not run here.

The stubs are installed before the test module imports `ai`, which is why this
is a module the tests import first rather than a fixture.
"""

from __future__ import annotations

import sys
from types import ModuleType

# `langchain_nvidia_ai_endpoints`: imported by `ai.rag.store` for the class that
# holds the embedding client. `listing_text` never touches that class.
if "langchain_nvidia_ai_endpoints" not in sys.modules:
    _nvidia = ModuleType("langchain_nvidia_ai_endpoints")

    class NVIDIAEmbeddings:  # noqa: D401 - named to match the real class
        """A placeholder. Constructing one for a real call is not supported."""

        def __init__(self, **_kwargs: object) -> None:
            raise RuntimeError(
                "the fake NVIDIAEmbeddings stub is installed: install "
                "langchain-nvidia-ai-endpoints before building a real index"
            )

    _nvidia.NVIDIAEmbeddings = NVIDIAEmbeddings  # type: ignore[attr-defined]
    sys.modules["langchain_nvidia_ai_endpoints"] = _nvidia

# `langchain` and `langchain.tools`: imported by `ai.tools.properties` for the
# `@tool` decorator that builds the model-facing wrapper. `matches`,
# `search_properties` and `load_catalogue` do not use it.
if "langchain" not in sys.modules:
    sys.modules["langchain"] = ModuleType("langchain")

if "langchain.tools" not in sys.modules:
    _tools = ModuleType("langchain.tools")

    def _tool(fn):  # noqa: ANN001, ANN202 - signature mirrors the decorator it stands in for
        """Return the function unchanged.

        The decorator's job is to publish a name and a docstring the model reads;
        it does not change what the function computes, so a test of the
        computation does not need it. Building a real tool is not supported
        here — the real decorator is what does that.
        """

        return fn

    _tools.tool = _tool  # type: ignore[attr-defined]
    sys.modules["langchain.tools"] = _tools