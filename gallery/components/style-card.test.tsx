import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { parseStylesCSV } from "../lib/parseStyles";
import { hasTextSelectionIn, isNestedControlClick } from "../lib/nestedControl";
import { InteractiveChecklist } from "./InteractiveChecklist";
import { StyleCardTitle } from "./StyleCardTitle";
import { StyleStatusBadge } from "./StyleStatusBadge";

// Stands in for a DOM element: closest() returns a marker node when the
// element itself, or one of the ancestors listed in `path`, matches one of the
// selector's parts (a tag name such as "button" or an attribute selector such
// as '[role="switch"]').
const controlNode = {};
function targetInside(...path: string[]) {
  return {
    closest: (selector: string) => {
      const parts = selector.split(",").map((part) => part.trim());
      return path.some((node) => parts.includes(node)) ? controlNode : null;
    },
  } as unknown as EventTarget;
}

// A card that contains only the nodes it is given.
function cardContaining(...nodes: unknown[]) {
  return { contains: (node: unknown) => nodes.includes(node) } as Pick<Node, "contains">;
}
const card = cardContaining(controlNode);

test("style card title is a keyboard-reachable button that opens the detail dialog", () => {
  const markup = renderToStaticMarkup(
    <StyleCardTitle name="Minimalism" onOpen={() => undefined} />,
  );
  const button = markup.match(/^<h3[^>]*>(<button[^>]*>)Minimalism<\/button><\/h3>$/);

  assert.ok(button, `title is not a button inside the heading: ${markup}`);
  assert.match(button[1], /\stype="button"/);
  assert.match(button[1], /\saria-haspopup="dialog"/);
});

test("style card title is plain text when nothing can be opened", () => {
  const markup = renderToStaticMarkup(<StyleCardTitle name="Minimalism" />);

  assert.match(markup, /^<h3[^>]*>Minimalism<\/h3>$/);
});

test("plain checklists give each semicolon-separated step its own checkbox", () => {
  // Fluent 2 and other platform styles use this format in data/styles.csv.
  const steps = [
    "Use official tokens and components",
    "preserve platform conventions",
    "test keyboard, contrast, zoom, motion preferences, and responsive behavior",
  ];
  const markup = renderToStaticMarkup(<InteractiveChecklist checklist={steps.join("; ")} />);

  assert.equal(markup.match(/type="checkbox"/g)?.length, 3);
  assert.match(markup, /0 of 3 completed/);
  for (const step of steps) assert.ok(markup.includes(`>${step}</span>`));
});

test("marked checklists preserve punctuation within each step", () => {
  const markup = renderToStaticMarkup(
    <InteractiveChecklist checklist="☐ Test keyboard, touch; include zoom, ☐ Verify contrast" />,
  );

  assert.equal(markup.match(/type="checkbox"/g)?.length, 2);
  assert.match(markup, />Test keyboard, touch; include zoom<\/span>/);
  assert.match(markup, />Verify contrast<\/span>/);
});

test("clicks on the card's own controls do not open the detail dialog", () => {
  assert.equal(isNestedControlClick(targetInside("button"), card), true);
  assert.equal(isNestedControlClick(targetInside("svg", "button"), card), true);
  assert.equal(isNestedControlClick(targetInside("input"), card), true);
  assert.equal(isNestedControlClick(targetInside("span", "label"), card), true);
  assert.equal(isNestedControlClick(targetInside("summary"), card), true);
  assert.equal(isNestedControlClick(targetInside('[role="switch"]'), card), true);

  assert.equal(isNestedControlClick(targetInside("div"), card), false);
  assert.equal(isNestedControlClick(targetInside("pre", "div"), card), false);
  assert.equal(isNestedControlClick(null, card), false);
  assert.equal(isNestedControlClick({} as EventTarget, card), false);
});

test("a control wrapped around the whole card does not block opening it", () => {
  assert.equal(isNestedControlClick(targetInside("div", "a"), cardContaining()), false);
});

test("a click that ends a text selection does not open the detail dialog", () => {
  const inside = {} as Node;
  const elsewhere = {} as Node;
  const card = cardContaining(inside);

  assert.equal(hasTextSelectionIn({ isCollapsed: false, anchorNode: inside }, card), true);
  assert.equal(hasTextSelectionIn({ isCollapsed: true, anchorNode: inside }, card), false);
  assert.equal(hasTextSelectionIn({ isCollapsed: false, anchorNode: elsewhere }, card), false);
  assert.equal(hasTextSelectionIn(null, card), false);
});

test("style status badge renders corresponding semantic colors for status types", () => {
  const activeMarkup = renderToStaticMarkup(<StyleStatusBadge status="active" />);
  assert.match(activeMarkup, /bg-green-100/);
  assert.match(activeMarkup, />active<\/span>/);

  const supplementalMarkup = renderToStaticMarkup(<StyleStatusBadge status="supplemental" />);
  assert.match(supplementalMarkup, /bg-blue-100/);
  assert.match(supplementalMarkup, />supplemental<\/span>/);

  const deprecatedMarkup = renderToStaticMarkup(<StyleStatusBadge status="deprecated" />);
  assert.match(deprecatedMarkup, /bg-red-100/);
  assert.match(deprecatedMarkup, />deprecated<\/span>/);

  const emptyMarkup = renderToStaticMarkup(<StyleStatusBadge status="" />);
  assert.equal(emptyMarkup, "");
});

test("theme toggle and previews follow the system until a theme is picked", async (t) => {
  // Stands in for useTheme() of next-themes, which reads the theme in the
  // browser only. Node does not know the "@/" alias either.
  let theme: { theme: string; resolvedTheme: string };
  const loader = Module as unknown as { _load: (id: string, ...rest: unknown[]) => unknown };
  const load = loader._load;
  t.mock.method(loader, "_load", (id: string, ...rest: unknown[]) =>
    id === "next-themes" ? { useTheme: () => theme } : load(id.replace(/^@\//, "../"), ...rest),
  );
  // Static rendering skips effects, so start with `mounted` set. This turns
  // every other initial false into true as well, the same way in each render.
  const useState = React.useState;
  t.mock.method(React, "useState", (initial: unknown) => useState(initial === false || initial));

  const { DarkModeToggle } = await import("./DarkModeToggle");
  const { StylePreview } = await import("./StylePreview");
  const { StyleDetailModal } = await import("./StyleDetailModal");
  const [style] = parseStylesCSV(readFileSync("data/styles.csv", "utf8"));

  for (const element of [
    <DarkModeToggle />,
    <StylePreview style={style} />,
    <StyleDetailModal style={style} onClose={() => undefined} />,
  ]) {
    const render = (picked: string, resolvedTheme: string) => {
      theme = { theme: picked, resolvedTheme };
      return renderToStaticMarkup(element);
    };
    const name = element.type.name;

    assert.notEqual(render("dark", "dark"), render("light", "light"), name);
    assert.equal(render("system", "light"), render("light", "light"), name);
    assert.equal(render("system", "dark"), render("dark", "dark"), name);
  }
});
