import { describe, it, expect } from "vitest";
import { plannedCourses } from "../src/lib/courses";
import { topics } from "../src/lib/topics";

describe("planned courses", () => {
  it("lists sheet topics that have no notebook", () => {
    const ids = plannedCourses.map((c) => c.id);
    expect(ids).toContain("machine_learning");
    expect(ids).toContain("nn_optimizers");
    expect(ids).not.toContain("start");
  });
  it("never lists a course that already has a notebook page", () => {
    const titles = new Set(topics.map((t) => t.title));
    plannedCourses.forEach((c) => expect(titles.has(c.title) && c.parts.length === 0).toBe(false));
  });
  it("gives every planned course an outline and a way into it", () =>
    plannedCourses.forEach((c) => { expect(c.outline.length).toBeGreaterThan(2); expect(c.hook).toBeTruthy(); }));
  it("links parts to notebook pages or planned pages", () =>
    plannedCourses.flatMap((c) => c.parts).forEach((p) => expect(p.href).toMatch(/^\/(topics|courses)\//)));
});
