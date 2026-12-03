import SelectControl from "./SelectControl";
import CompletionMark from "./CompletionMark";
import { useCallback, useEffect, useId, useMemo, useState, type MouseEvent } from "react";
import DependencyDiagram, { type Tier } from "./DependencyDiagram";
import { localTiers } from "./LocalDependencies";
import { ArrowIcon, SearchIcon } from "./Icon";
import {
  CATEGORIES,
  byId,
  categoryKey,
  curatedIds,
  readableIntro,
  topics,
  unlockedBy,
  requiredBy,
  type Topic,
} from "../lib/topics";
import { completedTopics, deviceId, setTopicCompleted } from "../lib/device-progress";

/**
 * The topic browser: an index on the left, one selected topic in the middle,
 * and that topic's local dependencies underneath it.
 *
 * Deliberately not a global atlas. 82 notebooks on one canvas is a picture of a
 * corpus; three tiers around the thing you are about to run is a picture of
 * your next step.
 */

export type Scope = "local" | "chain" | "unlocks" | "nearby";

/* `label` names the mode on the switcher, where it sits beside its siblings and
   has to stay short. `panel` titles the diagram itself, where it stands alone
   and has to read as a sentence fragment someone wrote: appending " dependencies"
   to the switcher label gave "Prerequisite chain dependencies". `caption` is the
   diagram's accessible name, which is read aloud and so has to be a whole
   phrase naming the subject. `title` and `lead` head the standalone graph page
   for the scope. */
export const SCOPES: {
  id: Scope;
  route: string;
  label: string;
  panel: string;
  caption: (title: string) => string;
  title: string;
  lead: string;
}[] = [
  {
    id: "local",
    route: "show",
    label: "Local",
    panel: "Local dependencies",
    caption: (title) => `Local dependencies of ${title}: what it requires, and what it unlocks`,
    title: "What this topic requires",
    lead: "Direct prerequisites above, everything it unlocks below. One step in each direction — enough to decide what to open next.",
  },
  {
    id: "chain",
    route: "mastery",
    label: "Prerequisite chain",
    panel: "The whole prerequisite chain",
    caption: (title) => `The whole prerequisite chain leading to ${title}, furthest back first`,
    title: "The whole run-up",
    lead: "Every notebook that has to come first, ordered by how far back it sits. Work down the tiers to reach the selected topic.",
  },
  {
    id: "unlocks",
    route: "unlocks",
    label: "Unlock chain",
    panel: "The whole unlock chain",
    caption: (title) => `The whole unlock chain leading on from ${title}, nearest first`,
    title: "Where this leads",
    lead: "Every notebook this topic opens up, ordered by how far on it sits. Work down the tiers to see what finishing this makes possible.",
  },
  {
    id: "nearby",
    route: "nearby",
    label: "Same category",
    panel: "Other notebooks in the same category",
    caption: (title) => `Notebooks in the same category as ${title}, not linked to it by a prerequisite`,
    title: "Other notebooks in the same category",
    lead: "Notebooks in this category that have no prerequisite relationship with the selected topic. Use these to explore related material outside a learner path.",
  },
];

/** A left click with no modifier — the only kind we take over from the browser.
 *  Middle-click, cmd-click and the like still open the link on their own. */
export function plainClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Same category as the subject and not wired to it in either direction. */
export function nearbyTo(subject: Topic): Topic[] {
  const linked = new Set([subject.id, ...subject.prerequisites, ...unlockedBy(subject.id).map((t) => t.id)]);
  return topics.filter((t) => t.category === subject.category && !linked.has(t.id));
}

/**
 * Longest-path depth of every topic reachable from `id`, walking either up the
 * prerequisites or down to what they unlock.
 */
function depthsFrom(id: string, next: (topicId: string) => Topic[]): Map<string, number> {
  const depths = new Map<string, number>();
  const walk = (current: string, depth: number) => {
    for (const neighbour of next(current)) {
      if ((depths.get(neighbour.id) ?? 0) < depth) depths.set(neighbour.id, depth);
      walk(neighbour.id, depth + 1);
    }
  };
  walk(id, 1);
  return depths;
}

/* Parenthesised, because the diagram renders every tier label as
   "LABEL · count". The bare form produced "REQUIRES · 2 STEPS BACK · 1",
   three dot-separated parts where only the last is a number. */
function chainTiers(
  depths: Map<string, number>,
  keep: (t: Topic) => boolean,
  kind: "required" | "unlocked",
  label: (level: number) => string
): Tier[] {
  const levels = Array.from(new Set([...depths.values()])).sort((a, b) => a - b);
  return levels.map((level) => ({
    label: label(level),
    items: [...depths.entries()]
      .filter(([, d]) => d === level)
      .map(([topicId]) => byId[topicId])
      .filter(keep),
    kind,
  }));
}

function tiersFor(scope: Scope, subject: Topic, keep: (t: Topic) => boolean): Tier[] {
  const subjectTier: Tier = { label: "Selected topic", items: [subject], kind: "subject" };

  if (scope === "chain") {
    const above = chainTiers(depthsFrom(subject.id, requiredBy), keep, "required", (level) =>
      level === 1 ? "Requires" : `Requires (${level} steps back)`
    );
    /* Furthest back first, so the read stays top to bottom. */
    return [...above.reverse(), subjectTier];
  }

  if (scope === "unlocks") {
    const below = chainTiers(depthsFrom(subject.id, unlockedBy), keep, "unlocked", (level) =>
      level === 1 ? "Unlocks" : `Unlocks (${level} steps on)`
    );
    return [subjectTier, ...below];
  }

  if (scope === "nearby") {
    return [subjectTier, { label: `Nearby in ${subject.category}`, items: nearbyTo(subject).filter(keep), kind: "nearby" }];
  }

  return localTiers(subject, keep);
}

export default function Workbench({
  initialId,
  scope: initialScope = "local",
  withHead = false,
  rememberSelection = false,
}: {
  initialId?: string;
  /** Keep the homepage choice when navigating between site sections in this tab. */
  rememberSelection?: boolean;
  scope?: Scope;
  /** Render the page heading for the active scope, on the standalone graph pages. */
  withHead?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [scope, setScope] = useState<Scope>(initialScope);
  const [selectedId, setSelectedId] = useState(
    initialId && byId[initialId] ? initialId : undefined
  );
  const [completed, setCompleted] = useState<Set<string>>(new Set());
  const [topicAnnouncement, setTopicAnnouncement] = useState("");
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const connectionsId = useId();

  const selected = selectedId ? byId[selectedId] : undefined;

  useEffect(() => {
    if (!rememberSelection) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem("selene-home-selection") ?? "null");
      if (saved && typeof saved.id === "string" && Object.hasOwn(byId, saved.id)) {
        setSelectedId(saved.id);
        setScope(SCOPES.some((item) => item.id === saved.scope) ? saved.scope : "local");
      }
    } catch {
      // Storage may be unavailable or stale; the index remains usable.
    }
  }, [rememberSelection]);

  useEffect(() => {
    deviceId();
    const sync = () => setCompleted(completedTopics());
    sync();
    window.addEventListener("selene-progress-change", sync);
    return () => window.removeEventListener("selene-progress-change", sync);
  }, []);

  /* Changing the subject or the scope is a change of state, not of page: the
     topic browser stays in place and the scroll position stays put. On the standalone
     graph pages the address is kept in step so the view can be shared and the
     back button still works. */
  const show = useCallback((id: string, next: Scope, push = true) => {
    setSelectedId(id);
    setScope(next);
    if (rememberSelection) {
      try { sessionStorage.setItem("selene-home-selection", JSON.stringify({ id, scope: next })); }
      catch { /* Selection still works when storage is unavailable. */ }
    }
    if (!push || typeof window === "undefined" || !window.location.pathname.startsWith("/graph/")) return;
    const route = SCOPES.find((s) => s.id === next)?.route ?? "show";
    window.history.pushState({ id, scope: next }, "", `/graph/${route}/${id}`);
  }, [rememberSelection]);

  const select = useCallback((topic: Topic) => show(topic.id, scope), [show, scope]);

  useEffect(() => {
    const onPop = () => {
      const [, , route, id] = window.location.pathname.split("/");
      const found = SCOPES.find((s) => s.route === route);
      if (found && byId[id]) show(id, found.id, false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [show]);
  const needle = query.trim().toLowerCase();

  const matches = useCallback(
    (topic: Topic) =>
      (category === "All" || topic.category === category) &&
      (!needle || `${topic.title} ${topic.subtopic} ${topic.intro}`.toLowerCase().includes(needle)),
    [category, needle]
  );

  const shown = useMemo(() => topics.filter(matches), [matches]);
  // Mobile search lives inside its picker; desktop keeps its independent index search.
  const mobileTopics = useMemo(() => topics
    .filter((topic) => category === "All" || topic.category === category)
    .sort((a, b) => a.category.localeCompare(b.category)), [category]);

  const grouped = useMemo(() => {
    const groups = new Map<string, Topic[]>();
    for (const topic of shown) {
      if (!groups.has(topic.category)) groups.set(topic.category, []);
      groups.get(topic.category)!.push(topic);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [shown]);

  /* The filter is for finding a notebook in the index. The diagram always
     shows the whole neighbourhood of the selected topic — a wire hidden
     by a search box would be a missing prerequisite, not a narrower view. */
  const tiers = useMemo(() => selected ? tiersFor(scope, selected, () => true) : [], [scope, selected]);

  const neighbours = tiers.reduce((n, tier) => n + (tier.kind === "subject" ? 0 : tier.items.length), 0);
  const prerequisiteCount = selected ? requiredBy(selected.id).length : 0;
  const followingCount = selected ? unlockedBy(selected.id).length : 0;
  const onPath = prerequisiteCount + followingCount > 0;
  const connectionPreview = [
    prerequisiteCount ? `${prerequisiteCount} prerequisite${prerequisiteCount === 1 ? "" : "s"}` : "",
    followingCount ? `${followingCount} follow-on topic${followingCount === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ") || "Browse related topics";
  const curated = selected ? curatedIds.has(selected.id) : false;
  const activeScope = SCOPES.find((s) => s.id === scope) ?? SCOPES[0];

  useEffect(() => {
    if (withHead && selected) document.title = `${activeScope.title} · ${selected.title}`;
  }, [withHead, activeScope, selected]);

  return (
    <>
    {withHead && (
      <section className="page-head">
        <h1>{activeScope.title}</h1>
        <p className="lead">{activeScope.lead}</p>
      </section>
    )}
    <section className="topic-browser" aria-label="Topic browser">
      <div className="topic-browser-bar">
        <label className="field topic-desktop-search">
          <SearchIcon />
          <span className="sr-only">Filter notebooks by name or subject</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Filter ${topics.length} notebooks`}
            aria-describedby="topic-count"
          />
        </label>
        <div className="seg" role="group" aria-label="Limit to a category">
          {["All", ...CATEGORIES].map((item) => (
            <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>
              {item}
            </button>
          ))}
        </div>
      </div>

      <div className="topic-browser-body">
        <nav className="topic-browser-index" aria-label="Notebook index">
          <p className="rule-label topic-index-heading">
            Index
            <span className="data" id="topic-count">
              {shown.length} / {topics.length}
            </span>
          </p>
          <label className="topic-mobile-selector">
            <span className="topic-mobile-selector-label">
              <span>Choose a topic</span>
              <span className="data" aria-hidden="true">{mobileTopics.length} available</span>
            </span>
            <span className="select">
              <SelectControl searchable searchPlaceholder="Search topics" label="Choose a topic" value={selected?.id ?? ""} aria-describedby="topic-count"
                placeholder="Select a topic"
                onChange={(event) => {
                  const topic = byId[event.target.value];
                  if (!topic) return;
                  show(topic.id, scope);
                  setTopicAnnouncement(`${topic.title} selected. Topic details updated below.`);
                }}
                options={[
                  ...(selected && !mobileTopics.some((topic) => topic.id === selected.id)
                    ? [{ value: selected.id, label: selected.title, group: "Current selection (outside filters)", searchText: `${selected.subtopic} ${selected.intro}` }] : []),
                  ...mobileTopics.map((topic) => ({ value: topic.id, label: topic.title, group: topic.category, searchText: `${topic.subtopic} ${topic.intro}` })),
                ]} />
            </span>
          </label>
          <span className="sr-only" role="status">{topicAnnouncement}</span>
          {shown.length ? (
            <div className="index-scroll">
              {grouped.map(([group, items]) => (
                <div key={group}>
                  <p className="index-group">
                    {group} · {items.length}
                  </p>
                  <ul className="index-list">
                    {items.map((topic) => (
                      <li key={topic.id}>
                        <button
                          type="button"
                          aria-pressed={topic.id === selected?.id}
                          onClick={() => show(topic.id, scope)}
                        >
                          <b>{topic.title}<CompletionMark completed={completed.has(topic.id)} /></b>
                          <span className="data">{topic.difficulty}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty topic-index-empty">
              <h3>Nothing matches “{query.trim()}”</h3>
              <p>
                {category === "All"
                  ? "Try a shorter word — the filter reads titles, subjects and notebook openings."
                  : `No ${category} notebook matches. Clear the category to search all ${topics.length}.`}
              </p>
              <ul>
                {topics.slice(0, 3).map((topic) => (
                  <li key={topic.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setCategory("All");
                        show(topic.id, scope);
                      }}
                    >
                      {topic.title}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </nav>

        <div className="topic-browser-main">
          {selected ? <>
          <article className="selected-topic">
            <h2>{selected.title}</h2>
            <div className="selected-topic-meta">
              <span className={`cat cat-${categoryKey(selected.category)}`}>{selected.category}</span>
              <span className="data">{selected.difficulty}</span>
            </div>
            <p className="selected-topic-summary">
              {readableIntro(selected.intro)}
              {!curated && (
                <span
                  className="data excerpt-tag"
                  tabIndex={0}
                  role="note"
                  aria-label="Opening lines quoted from the notebook itself. A written summary for this notebook is still outstanding."
                  data-tip="Opening lines quoted from the notebook itself. A written summary for this notebook is still outstanding."
                >
                  excerpt
                </span>
              )}
            </p>
            <div className="actions">
              <a className="button-primary button-hero" href={`/topics/${selected.id}`}>
                View topic overview
                <ArrowIcon />
              </a>
              <button className="button-ghost button-completion" type="button" aria-pressed={completed.has(selected.id)} onClick={() => {
                setTopicCompleted(selected.id, !completed.has(selected.id));
                setCompleted(completedTopics());
              }}>
                {completed.has(selected.id) ? "Mark as not completed" : "Mark as completed"}
              </button>
            </div>
          </article>

          <section className="diagram-region" aria-label="Topic connections">
            <button className="connections-toggle" type="button" aria-expanded={connectionsOpen}
              aria-controls={connectionsId} onClick={() => setConnectionsOpen((open) => !open)}>
              <span><span className="connections-toggle-title">Explore connections</span><span className="connections-preview">{connectionPreview}</span></span>
              <ArrowIcon />
            </button>
            <div className="connections-content" id={connectionsId} data-expanded={connectionsOpen}>
            <p className={`rule-label connection-heading${onPath ? " has-map-link" : ""}`} id="diagram-heading">
              <span className="connection-panel-title">Connections</span>
              {onPath && (
                <span className="rule-links">
                  <a className="link-control" href={`/graph?focus=${selected.id}`}>
                    <ArrowIcon />
                    Show on the map
                  </a>
                </span>
              )}
            </p>
            <label className="connection-view">
              <span>Connection view</span>
              <span className="select">
                <SelectControl label="Connection view" value={scope}
                  onChange={(event) => show(selected.id, event.target.value as Scope)}
                  options={SCOPES.map((item) => ({ value: item.id, label: item.label }))} />
              </span>
            </label>
            <div className="scope">
              {SCOPES.map((item) => (
                <a
                  key={item.id}
                  href={`/graph/${item.route}/${selected.id}`}
                  aria-current={item.id === scope ? "page" : undefined}
                  onClick={(event) => {
                    if (plainClick(event)) {
                      event.preventDefault();
                      show(selected.id, item.id);
                    }
                  }}
                >
                  {item.label}
                </a>
              ))}
            </div>
            {/* One diagram instance for every scope. Swapping components on a
                tab change unmounted it, the region collapsed for a frame while
                the new one measured itself, and the page scroll was clamped
                back up with it. */}
            <DependencyDiagram
              tiers={tiers}
              idPrefix="topic-browser"
              caption={activeScope.caption(selected.title)}
              grouped
              showLinks={scope === "chain" || scope === "unlocks"}
              onSelect={select}
            />

            {neighbours === 0 && scope === "nearby" && (
              <div className="diagram-note">
                <h3>Nothing else in {selected.category} yet</h3>
              </div>
            )}
            </div>
          </section>
          </> : <div className="empty">
            <h2>Select a topic to explore</h2>
            <p>Choose a topic to see its overview, prerequisites, and completion status.</p>
          </div>}
        </div>
      </div>
    </section>
    </>
  );
}
