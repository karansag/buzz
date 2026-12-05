import httpx
import pytest

from agent_swarm import client


def test_a_cli_call_the_test_did_not_fake_never_reaches_a_hub():
    # Not a fake: the request is real, and must stop before the network.
    with pytest.raises(AssertionError, match="test reached a real network: GET http://127.0.0.1:8765/recipients"):
        httpx.get(client.base_url() + "/recipients")
