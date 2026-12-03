import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEventHandler, type KeyboardEvent, type SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { CheckIcon } from "./Icon";

export type SelectOption = { value: string; label: string; group?: string; disabled?: boolean; searchText?: string };
type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children" | "value" | "defaultValue" | "onChange"> & {
  label: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  onChange?: ChangeEventHandler<HTMLSelectElement>;
};

export function filterSelectOptions(options: SelectOption[], query: string): SelectOption[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return options.filter((option) => {
    const text = `${option.label} ${option.group ?? ""} ${option.searchText ?? ""}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

/** A native form control before hydration, a themed keyboard-accessible picker afterwards. */
export default function SelectControl({ label, options, value, defaultValue, placeholder, searchable = false, searchPlaceholder = "Search options", onChange, ...nativeProps }: Props) {
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [internalValue, setInternalValue] = useState(defaultValue ?? (placeholder ? "" : options[0]?.value ?? ""));
  const [active, setActive] = useState(-1);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 280 });
  const native = useRef<HTMLSelectElement>(null);
  const control = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const typing = useRef({ text: "", time: 0 });
  const id = useId();
  const current = value ?? internalValue;
  const selected = options.find((option) => option.value === current);
  const visibleOptions = searchable ? filterSelectOptions(options, search) : options;
  const visible = new Set(visibleOptions);
  const enabled = options.map((option, index) => option.disabled || !visible.has(option) ? -1 : index).filter((index) => index >= 0);
  const caption = selected?.label ?? placeholder ?? "Select an option";
  const activeId = open && enabled.includes(active) ? `${id}-option-${active}` : undefined;
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !control.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false);
    };
    const focusOutside = (event: FocusEvent) => {
      if (event.target instanceof Node && !control.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", focusOutside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", focusOutside);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const box = control.current?.getBoundingClientRect();
      if (!box || !box.width || !box.height) { setOpen(false); return; }
      const viewport = window.visualViewport;
      const viewTop = viewport?.offsetTop ?? 0;
      const viewLeft = viewport?.offsetLeft ?? 0;
      const viewHeight = viewport?.height ?? innerHeight;
      const viewWidth = viewport?.width ?? innerWidth;
      const below = Math.max(0, viewTop + viewHeight - Math.max(box.bottom, viewTop) - 12);
      const above = Math.max(0, Math.min(box.top, viewTop + viewHeight) - viewTop - 12);
      const upwards = below < 200 && above > below;
      const maxHeight = Math.max(44, Math.min(searchable ? 400 : 320, upwards ? above : below));
      const desiredHeight = (popup.current?.querySelector<HTMLElement>(".custom-select-options")?.scrollHeight ?? 0) + 14;
      const height = Math.min(desiredHeight, maxHeight);
      const width = Math.min(Math.max(box.width, 192), viewWidth - 24);
      const top = upwards ? Math.min(box.top, viewTop + viewHeight - 6) - height - 6 : Math.max(box.bottom, viewTop + 6) + 6;
      setPosition({ top: Math.max(viewTop + 6, top), left: Math.max(viewLeft + 12, Math.min(box.left, viewLeft + viewWidth - width - 12)), width, maxHeight });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open, options, search, searchable]);

  useLayoutEffect(() => {
    // A committed value can be replaced immediately by typing or pasting.
    if (!open && searchable && document.activeElement === searchInput.current) searchInput.current?.select();
  }, [open, searchable, current]);

  useLayoutEffect(() => {
    if (!open) return;
    if (!enabled.includes(active)) { setActive(enabled[0] ?? -1); return; }
    // Scroll only the results, keeping the search field and page still.
    const option = document.getElementById(`${id}-option-${active}`);
    const list = option?.closest<HTMLElement>(".custom-select-options");
    if (!option || !list) return;
    const row = option.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    if (row.top < box.top) list.scrollTop -= box.top - row.top;
    else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
  }, [open, active, id, enabled.join(",")]);

  const expand = (last = false) => {
    const index = options.findIndex((option) => option.value === current && !option.disabled);
    setSearch("");
    typing.current = { text: "", time: 0 };
    setActive(index >= 0 ? index : last ? options.findLastIndex((option) => !option.disabled) : options.findIndex((option) => !option.disabled));
    setOpen(true);
  };
  const focusControl = () => (searchable ? searchInput.current : trigger.current)?.focus({ preventScroll: true });
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled || !visible.has(option) || !native.current) return;
    native.current.value = option.value;
    native.current.dispatchEvent(new Event("change", { bubbles: true }));
    setOpen(false);
    focusControl();
  };
  const handleKey = (event: KeyboardEvent<HTMLElement>, editing = false) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    if (event.key === "Escape") {
      setOpen(false);
      focusControl();
      event.preventDefault();
      return;
    }
    if (event.key === "Enter" || (!editing && event.key === " ")) {
      event.preventDefault();
      if (open) choose(active); else expand();
      return;
    }
    if (["ArrowDown", "ArrowUp", ...(!editing ? ["Home", "End"] : [])].includes(event.key)) {
      event.preventDefault();
      if (!open) { expand(event.key === "ArrowUp" || event.key === "End"); return; }
      if (!enabled.length) return;
      const at = enabled.indexOf(active);
      const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1) : enabled[(at + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length];
      if (next !== undefined) setActive(next);
      return;
    }
    if (!editing && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = Date.now();
      const text = (now - typing.current.time < 700 ? typing.current.text : "") + event.key.toLocaleLowerCase();
      typing.current = { text, time: now };
      const index = enabled.find((index) => options[index].label.toLocaleLowerCase().startsWith(text));
      if (index !== undefined) { setActive(index); setOpen(true); }
    }
  };

  return <span ref={control} className="custom-select">
    <select {...nativeProps} ref={native} aria-label={label} value={current} hidden={ready}
      onChange={(event) => { setInternalValue(event.target.value); onChange?.(event); }}>
      {placeholder && <option value="" disabled>{placeholder}</option>}
      {options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select>
    {searchable ? <span className="custom-select-editable" hidden={!ready}>
      <input ref={searchInput} type="text" role="combobox" className="custom-select-trigger"
        aria-label={label} disabled={nativeProps.disabled} autoComplete="off" spellCheck={false}
        placeholder={open ? searchPlaceholder : placeholder ?? "Select an option"}
        value={open ? search : selected?.label ?? ""}
        onFocus={() => { if (!open) expand(); }} onClick={() => { if (!open) expand(); }}
        onChange={(event) => { setSearch(event.target.value); setActive(-1); setOpen(true); }}
        aria-expanded={open} aria-controls={open ? `${id}-list` : undefined} aria-autocomplete="list"
        aria-activedescendant={activeId} aria-describedby={nativeProps["aria-describedby"]}
        onKeyDown={(event) => handleKey(event, true)} />
      <svg className="custom-select-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
      {open && <span className="sr-only" role="status">{visibleOptions.length ? "Matching options available." : "No matching options."}</span>}
    </span> : <button ref={trigger} type="button" className="custom-select-trigger" hidden={!ready} disabled={nativeProps.disabled}
      role="combobox" aria-label={`${label}: ${caption}`} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? `${id}-list` : undefined} aria-activedescendant={activeId}
      aria-describedby={nativeProps["aria-describedby"]}
      onClick={() => open ? setOpen(false) : expand()} onKeyDown={(event) => handleKey(event)}>
      <span className="custom-select-caption">{caption}</span>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>}
    {ready && open && createPortal(<div ref={popup} className="custom-select-popup" style={position}>
      <div id={`${id}-list`} role="listbox" aria-label={label} className="custom-select-options" onPointerDown={(event) => event.preventDefault()}>
        {visibleOptions.length ? visibleOptions.map((option, visibleIndex) => {
          const index = options.indexOf(option);
          return <div key={option.value}>
            {option.group && option.group !== visibleOptions[visibleIndex - 1]?.group && <div className="custom-select-group" role="presentation">{option.group}</div>}
            <div id={`${id}-option-${index}`} role="option" aria-selected={current === option.value} aria-disabled={option.disabled || undefined}
              aria-label={option.group ? `${option.label}, ${option.group}` : undefined}
              className={`custom-select-option${active === index ? " is-active" : ""}`}
              onPointerMove={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}>
              <span>{option.label}</span>{current === option.value && <CheckIcon />}
            </div>
          </div>;
        }) : <p className="custom-select-empty">No matches. Try another search.</p>}
      </div>
    </div>, document.body)}
  </span>;
}
