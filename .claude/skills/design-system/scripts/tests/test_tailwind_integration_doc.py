"""The Tailwind page must work when its blocks are copied into a Tailwind v4 project."""

import re
from pathlib import Path

PAGE = Path(__file__).resolve().parents[2] / "references" / "tailwind-integration.md"
BARE_HSL = r"[\d.]+ [\d.]+% [\d.]+%"


def _setup():
    return PAGE.read_text(encoding="utf-8").partition("## shadcn/ui Alignment")[0]


def _shadcn():
    return PAGE.read_text(encoding="utf-8").partition("## shadcn/ui Alignment")[2]


def _blocks(text, language):
    return re.findall(rf"^```{language}\n(.*?)^```", text, re.M | re.S)


def _rule(css, selector):
    return re.search(rf"^\s*{re.escape(selector)} \{{\n(.*?)^\s*\}}", css, re.M | re.S).group(1)


def test_css_setup_loads_tailwind_v4_and_the_config():
    """v4 ignores the @tailwind lines of v3 and does not find the config by itself."""
    css = _blocks(_setup(), "css")[0]

    assert '@import "tailwindcss";\n@config "../tailwind.config.ts";\n' in css
    assert "@tailwind" not in css


def test_tailwind_v3_entry_lines_are_kept_as_a_note():
    note = _setup().split("**Tailwind v3 only:**")[1]

    assert _blocks(note, "css")[0] == "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n"


def test_primitives_are_complete_colors():
    """v4 reads --color-blue-600 itself, so bare numbers make bg-blue-600 transparent."""
    values = re.findall(r"^\s*--color-[\w-]+: ([^;]+);", _blocks(_setup(), "css")[0], re.M)

    assert values
    assert [value for value in values if re.match(r"[\d.]+ ", value)] == []


def test_every_config_color_has_a_token_in_both_modes():
    css = _blocks(_setup(), "css")[0]
    names = set(re.findall(r"hsl\(var\(--([\w-]+)\)\)", _blocks(_setup(), "typescript")[0]))

    assert "primary" in names
    for selector in (":root", ".dark"):
        assert names <= set(re.findall(r"--([\w-]+):", _rule(css, selector))), selector


def test_tokens_of_the_config_stay_bare_numbers():
    """The config adds hsl(), in v3 and in v4."""
    css = _blocks(_setup(), "css")[0]

    assert "DEFAULT: 'hsl(var(--primary))'," in _blocks(_setup(), "typescript")[0]
    assert len(re.findall(rf"--primary: {BARE_HSL};", css)) == 2
    assert "hsl(" not in css


def test_dark_mode_is_accepted_by_the_v4_config_type():
    """The one-element ['class'] is a type error in v4."""
    assert "darkMode: ['class', '.dark']," in _blocks(_setup(), "typescript")[0]


def test_shadcn_section_edits_the_generated_theme_with_complete_colors():
    """init maps --color-primary to var(--primary) without hsl()."""
    assert "npx shadcn@latest init --base radix\n" in _blocks(_shadcn(), "bash")[0]

    css = "\n".join(_blocks(_shadcn(), "css"))
    assert "--primary: hsl(217 91% 60%);" in css
    assert re.findall(rf"--[\w-]+: {BARE_HSL}", css) == []
    assert "--color-destructive-foreground: var(--destructive-foreground);" in _rule(css, "@theme inline")


def test_shadcn_section_keeps_the_generated_destructive_color():
    """shadcn/ui uses --destructive as text, and the page's dark value is too dark for that."""
    css = "\n".join(_blocks(_shadcn(), "css"))

    assert "Keep the generated `--destructive` in both blocks" in _shadcn()
    assert "--destructive:" not in css
    # The generated dark value is a light red, so .btn-destructive needs dark text on it.
    assert "--destructive-foreground: hsl(0 0% 100%);" in _rule(css, ":root")
    assert "--destructive-foreground: hsl(222 47% 11%);" in _rule(css, ".dark")
