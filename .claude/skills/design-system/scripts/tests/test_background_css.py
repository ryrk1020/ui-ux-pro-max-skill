"""fetch-background.py --css must not move the photo slide or cover its text."""

import importlib.util
import re
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "fetch-background.py"

spec = importlib.util.spec_from_file_location("fetch_background", SCRIPT)
fetch_background = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fetch_background)


@pytest.fixture(params=["hero", "problem"], ids=["gradient overlay", "plain color overlay"])
def background(request):
    return fetch_background.get_background_image(request.param)


@pytest.fixture
def rules(background):
    css = fetch_background.generate_css_for_background(background)
    return {
        selector: dict(re.findall(r"^\s+([\w-]+): (.+);$", body, re.M))
        for selector, body in re.findall(r"^(\S[^\n]*) \{\n(.*?)^\}", css, re.M | re.S)
    }


def test_the_deck_decides_the_position_of_the_slide(rules):
    # The slide template stacks its slides with .slide { position: absolute }.
    # A position with the same specificity puts the photo slide into the normal
    # flow, and every later slide lands below the window. :where() has none.
    assert "position" not in rules[".slide-with-bg"]
    assert rules[":where(.slide-with-bg)"] == {"position": "relative"}


def test_the_overlay_lies_between_the_photo_and_any_content(rules, background):
    # The overlay is not a background layer: the template's photo example sets
    # background-image inline, which would drop it.
    assert rules[".slide-with-bg"]["background-image"] == f"url('{background['url']}')"
    overlay = rules[".slide-with-bg::before"]
    assert overlay["background"] == background["overlay"]
    # Below the content whatever its class is, but not below the slide itself.
    assert overlay["z-index"] == "-1"
    assert rules[".slide-with-bg"]["isolation"] == "isolate"
    assert set(rules) == {".slide-with-bg", ":where(.slide-with-bg)", ".slide-with-bg::before"}
