"""The shadcn/ui examples use Radix, so the setup has to choose Radix."""

import re
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[2]
COMPONENTS = (SKILL_DIR / "references" / "shadcn-components.md").read_text(encoding="utf-8")
EXAMPLES = "\n".join(re.findall(r"```tsx\n(.*?)```", COMPONENTS, re.DOTALL))
RADIX_ONLY_PROPS = ["asChild", 'type="single"', "collapsible"]


def test_examples_are_written_for_radix():
    for prop in RADIX_ONLY_PROPS:
        assert prop in EXAMPLES
    assert "render={<" not in EXAMPLES  # how Base UI composes


def test_init_commands_choose_radix():
    commands = [
        command
        for doc in sorted(SKILL_DIR.rglob("*.md"))
        for command in re.findall(r"^npx shadcn@\S+ init.*", doc.read_text(encoding="utf-8"), re.MULTILINE)
    ]

    assert commands
    assert [command for command in commands if "--base radix" not in command] == []


def test_component_page_says_what_to_change_for_base_ui():
    intro = COMPONENTS.split("\n## ", 1)[0]

    assert '"style": "base-' in intro
    assert "render={<Button />}" in intro
    for prop in RADIX_ONLY_PROPS:
        assert prop in intro
