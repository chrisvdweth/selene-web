import { useEffect, useMemo, useRef, useState } from "react";
import SelectControl from "./SelectControl";
import CompletionMark from "./CompletionMark";
import { ArrowIcon } from "./Icon";
import paths from "../data/learning-paths.json";
import { byId } from "../lib/topics";
import { completedTopics, deviceId } from "../lib/device-progress";
import { firstUnfinished, pathLessons, pathTopicUrl } from "../lib/learning-paths";

const SELECTION_KEY = "selene-home-path";

type LearningPathsProps = { switcher?: boolean };

export default function LearningPaths({ switcher = false }: LearningPathsProps) {
  const [completed, setCompleted] = useState<Set<string>>(new Set());

  const [activePath, setActivePath] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const chosenWithControl = useRef(false);

  const choosePath = (id: string) => {
    const path = paths.find((item) => item.id === id);
    if (!path || id === activePath) return;
    chosenWithControl.current = true;
    setActivePath(id);
    setAnnouncement(`${path.title} selected. Stages, lessons, and progress updated.`);
    try { sessionStorage.setItem(SELECTION_KEY, id); }
    catch { /* Path selection still works without session storage. */ }
  };

  useEffect(() => {
    if (switcher) {
      const linkedPath = paths.find((path) => window.location.hash === `#${path.id}`);
      if (linkedPath) {
        setActivePath(linkedPath.id);
      } else {
        try {
          const saved = sessionStorage.getItem(SELECTION_KEY);
          if (paths.some((path) => path.id === saved)) setActivePath(saved!);
        } catch {
          // Leave paths unselected when session storage is unavailable.
        }
      }
    }
    setReady(true);
    deviceId();
    const sync = () => setCompleted(completedTopics());
    sync();
    window.addEventListener("selene-progress-change", sync);
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.removeEventListener("selene-progress-change", sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [switcher]);

  useEffect(() => {
    if (!switcher) return;
    const syncHash = () => {
      const path = paths.find((item) => window.location.hash === `#${item.id}`);
      if (path) setActivePath(path.id);
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [switcher]);

  useEffect(() => {
    if (chosenWithControl.current) {
      chosenWithControl.current = false;
      return;
    }
    if (!switcher || !ready || !activePath || window.location.hash !== `#${activePath}`) return;
    // Reposition after hydration reveals the requested path and settles its layout.
    const frame = requestAnimationFrame(() => document.getElementById(activePath)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [switcher, ready, activePath]);

  const progress = useMemo(
    () => new Map(paths.map((path) => {
      const lessons = pathLessons(path);
      return [path.id, { lessons, completed: lessons.filter((id) => completed.has(id)).length }];
    })),
    [completed]
  );

  return (
    <div className={switcher && ready ? "path-switcher" : "path-list"}>
      {switcher && ready && <aside className="path-sidebar" aria-label="Choose a learning path">
        <label className="path-mobile-selector">
          <span>Choose a learning path</span>
          <span className="select">
            <SelectControl searchable searchPlaceholder="Search learning paths" label="Choose a learning path" value={activePath ?? ""}
              onChange={(event) => choosePath(event.target.value)} aria-controls={activePath ?? "path-empty"}
              placeholder="Select a learning path" options={paths.map((path) => ({ value: path.id, label: path.title, searchText: path.description }))} />
          </span>
        </label>
        <span className="sr-only" role="status">{announcement}</span>
        <div className="path-sidebar-heading"><h2>Learning paths</h2><span className="data">{paths.length}</span></div>
        <div className="path-index">
          {paths.map((path) => {
            const state = progress.get(path.id)!;
            return <button type="button" key={path.id}
              aria-pressed={activePath === path.id}
              aria-controls={path.id}
              onClick={() => choosePath(path.id)}>
              <strong>{path.title}</strong>
              <span className="data">{state.completed} / {state.lessons.length} complete</span>
            </button>;
          })}
        </div>
      </aside>}
      {switcher && ready && !activePath && <section className="learning-path path-empty" id="path-empty" aria-labelledby="path-empty-heading">
        <h2 id="path-empty-heading">Choose a learning path</h2>
        <p>Choose a path to see its stages, lessons, and your progress.</p>
      </section>}
      {paths.map((path) => {
        const state = progress.get(path.id)!;
        const resumeId = firstUnfinished(path, completed);
        const destination = resumeId ?? state.lessons[0];
        return <section className="learning-path" id={path.id} key={path.id} hidden={switcher && ready && activePath !== path.id}
          aria-labelledby={`${path.id}-title`}>
          <header>
            <div>
              <h2 id={`${path.id}-title`}>{path.title}</h2>
              <p>{path.description}</p>
            </div>
            <div className="path-progress-actions">
              <p className="data" aria-label={`${state.completed} of ${state.lessons.length} notebooks complete`}>
                {state.completed} / {state.lessons.length} complete
              </p>
              {ready && destination && <a className={resumeId ? "button-primary button-hero" : "button-ghost"} href={pathTopicUrl(destination, path.id)}>
                {resumeId ? (state.completed === 0 ? "Start learning" : "Continue learning") : "Review learning path"}
                {resumeId && <ArrowIcon />}
              </a>}
            </div>
          </header>
          <ol>
            {path.stages.map((stage, index) => {
              const stageComplete = stage.lessons.every((id) => completed.has(id));
              return <li key={stage.title}>
                <div>
                  <span className="data">Stage {index + 1}</span>
                  <h3>{stage.title}<CompletionMark completed={stageComplete} /></h3>
                  <p>{stage.description}</p>
                </div>
                <ul>
                  {stage.lessons.map((id) => byId[id] && <li key={id}>
                    <a href={pathTopicUrl(id, path.id)}>
                      <span className="lesson-title">{byId[id].title}<CompletionMark completed={completed.has(id)} /></span>
                      <span className="data">{byId[id].difficulty}</span>
                    </a>
                  </li>)}
                </ul>
              </li>;
            })}
          </ol>
        </section>;
      })}
    </div>
  );
}
