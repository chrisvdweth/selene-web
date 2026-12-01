import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SelectControl from "../src/components/SelectControl";

const options = [{ value: "first", label: "First path" }, { value: "second", label: "Second path" }];

describe("select progressive enhancement", () => {
  it("keeps a labelled native control available before JavaScript loads", () => {
    const html = renderToStaticMarkup(createElement(SelectControl, { label: "Learning path", options, value: "second" }));
    expect(html).toMatch(/<select[^>]*aria-label="Learning path"/);
    expect(html).toMatch(/<option[^>]*value="second"[^>]*selected=""/);
    expect(html).toMatch(/<button[^>]*hidden=""/);
    expect(html).not.toContain('role="listbox"');
  });

  it("preserves native filter and pagination hooks", () => {
    const html = renderToStaticMarkup(createElement(SelectControl, {
      label: "Category", options: [{ value: "", label: "All categories" }, ...options],
      id: "category", name: "category", defaultValue: "", "aria-describedby": "count",
    }));
    expect(html).toMatch(/<select[^>]*id="category"[^>]*name="category"/);
    expect(html).toContain('aria-describedby="count"');
    expect(html).toMatch(/<option[^>]*value=""[^>]*selected=""/);
  });

  it("uses a disabled placeholder without selecting a path automatically", () => {
    const html = renderToStaticMarkup(createElement(SelectControl, { label: "Learning path", options, placeholder: "Choose a path" }));
    expect(html).toMatch(/<option value="" disabled="" selected="">Choose a path<\/option>/);
  });
});
