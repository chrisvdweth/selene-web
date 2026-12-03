import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SelectControl, { filterSelectOptions } from "../src/components/SelectControl";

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

describe("searchable select options", () => {
  const topics = [
    { value: "adam", label: "Adam", group: "Optimization", searchText: "Adaptive moment estimation" },
    { value: "backprop", label: "Backpropagation by Example", group: "Deep Learning", searchText: "Gradients through a neural network" },
    { value: "sgd", label: "Stochastic Gradient Descent", group: "Optimization" },
  ];

  it("matches labels, categories and supporting search text regardless of case", () => {
    expect(filterSelectOptions(topics, "BACKPROP")).toEqual([topics[1]]);
    expect(filterSelectOptions(topics, "optimization")).toEqual([topics[0], topics[2]]);
    expect(filterSelectOptions(topics, "moment")).toEqual([topics[0]]);
  });

  it("requires every word while allowing surrounding and repeated whitespace", () => {
    expect(filterSelectOptions(topics, "  neural   learning  ")).toEqual([topics[1]]);
    expect(filterSelectOptions(topics, "neural optimization")).toEqual([]);
  });

  it("restores every option in its original order when search is cleared", () => {
    expect(filterSelectOptions(topics, "   ")).toEqual(topics);
    expect(filterSelectOptions(topics, "adam")[0]).toBe(topics[0]);
    expect(topics).toHaveLength(3);
  });

  it("filters ten learning paths without changing their selection values", () => {
    const paths = Array.from({ length: 10 }, (_, i) => ({ value: `path-${i + 1}`, label: `Learning path ${i + 1}` }));
    expect(filterSelectOptions(paths, "path 10")).toEqual([paths[9]]);
    expect(filterSelectOptions(paths, "missing")).toEqual([]);
    expect(filterSelectOptions(paths, "")).toHaveLength(10);
  });

  it("preserves a labelled native fallback and selected value for searchable pickers", () => {
    const html = renderToStaticMarkup(createElement(SelectControl, { searchable: true, label: "Learning path", options, value: "second" }));
    expect(html).toMatch(/<select[^>]*aria-label="Learning path"/);
    expect(html).toMatch(/<option[^>]*value="second"[^>]*selected=""/);
    expect(html).toMatch(/<input[^>]*role="combobox"[^>]*aria-label="Learning path"[^>]*value="Second path"/);
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).not.toContain('<button');
  });
});
