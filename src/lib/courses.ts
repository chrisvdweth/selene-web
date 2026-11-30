import sheet from "../data/sheet.json";
import nameFixes from "../data/sheet-name-fixes.json";
import planned from "../data/planned-courses.json";
import { topics } from "./topics";

/**
 * A course is a sheet "Topic". Most have notebooks and surface as notebook
 * pages; the rest are planned: they exist in the curriculum map but no
 * notebook has been written yet. Their outline in planned-courses.json is an
 * editorial impression of what the course would hold, not published content.
 */
export type PlannedCourse = {
  id: string;
  title: string;
  category: string;
  difficulty: string;
  hook: string;
  summary: string;
  outline: string[];
  /** Courses that sit directly inside this one, in the sheet's order. */
  parts: Array<{ id: string; title: string; href: string; planned: boolean }>;
  /** Courses this one sits inside. */
  within: Array<{ id: string; title: string; href: string }>;
};

type Sheet = {
  Topics: Array<{ ID: string; NAME: string }>;
  TopicNotebooks: Array<{ TOPIC: string; NOTEBOOK: string; POSITION: number }>;
  TopicDependencies: Array<{ SOURCE: string; TARGET: string; TYPE: string }>;
};
const data = sheet as Sheet;
const fix = (name: string) => Object.entries(nameFixes as Record<string, string>).reduce((out, [wrong, right]) => out.replaceAll(wrong, right), name.trim());
const names = new Map(data.Topics.map((t) => [t.ID, fix(t.NAME)]));
const withNotebooks = new Set(data.TopicNotebooks.map((link) => link.TOPIC));
const plans = planned as Record<string, { category: string; level: string; hook: string; summary: string; outline: string[] }>;

/** First notebook page of a course, so a link can land somewhere readable. */
function firstNotebookPage(courseId: string): string | null {
  const link = data.TopicNotebooks.filter((l) => l.TOPIC === courseId).sort((a, b) => a.POSITION - b.POSITION)[0];
  const page = link && topics.find((t) => t.notebook === `${link.NOTEBOOK}.ipynb`);
  return page ? `/topics/${page.id}` : null;
}
const hrefOf = (id: string) => (withNotebooks.has(id) ? firstNotebookPage(id) : null) ?? `/courses/${id}`;

export const plannedCourses: PlannedCourse[] = data.Topics.filter((t) => !withNotebooks.has(t.ID) && plans[t.ID]).map((t) => ({
  id: t.ID,
  title: names.get(t.ID)!,
  category: plans[t.ID].category,
  difficulty: plans[t.ID].level,
  hook: plans[t.ID].hook,
  summary: plans[t.ID].summary,
  outline: plans[t.ID].outline,
  parts: data.TopicDependencies.filter((d) => d.SOURCE === t.ID && d.TYPE === "SUBTOPIC" && names.has(d.TARGET)).map((d) => ({ id: d.TARGET, title: names.get(d.TARGET)!, href: hrefOf(d.TARGET), planned: !withNotebooks.has(d.TARGET) })),
  within: data.TopicDependencies.filter((d) => d.TARGET === t.ID && d.TYPE === "SUBTOPIC" && d.SOURCE !== "start" && names.has(d.SOURCE)).map((d) => ({ id: d.SOURCE, title: names.get(d.SOURCE)!, href: hrefOf(d.SOURCE) })),
}));

export const plannedById = Object.fromEntries(plannedCourses.map((c) => [c.id, c]));
