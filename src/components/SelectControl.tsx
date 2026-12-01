import { useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEventHandler, type SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { CheckIcon } from "./Icon";

export type SelectOption = { value: string; label: string; group?: string; disabled?: boolean };
type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "children" | "value" | "defaultValue" | "onChange"> & {
  label: string;
  options: SelectOption[];
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  onChange?: ChangeEventHandler<HTMLSelectElement>;
};

/** A native form control before hydration, a themed keyboard-accessible picker afterwards. */
export default function SelectControl({ label, options, value, defaultValue, placeholder, onChange, ...nativeProps }: Props) {
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [internalValue, setInternalValue] = useState(defaultValue ?? (placeholder ? "" : options[0]?.value ?? ""));
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 280 });
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const typing = useRef({ text: "", time: 0 });
  const id = useId();
  const current = value ?? internalValue;
  const selected = options.find((option) => option.value === current);
  const enabled = options.map((option, index) => option.disabled ? -1 : index).filter((index) => index >= 0);
  const caption = selected?.label ?? placeholder ?? "Select an option";
  useEffect(() => setReady(true), []);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false);
    };
    const focusOutside = (event: FocusEvent) => {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !popup.current?.contains(event.target)) setOpen(false);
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
      const box = trigger.current?.getBoundingClientRect();
      if (!box || !box.width || !box.height) { setOpen(false); return; }
      const viewport = window.visualViewport;
      const viewTop = viewport?.offsetTop ?? 0;
      const viewLeft = viewport?.offsetLeft ?? 0;
      const viewHeight = viewport?.height ?? innerHeight;
      const viewWidth = viewport?.width ?? innerWidth;
      const below = viewTop + viewHeight - box.bottom - 12;
      const above = box.top - viewTop - 12;
      const upwards = below < 200 && above > below;
      const maxHeight = Math.max(44, Math.min(320, upwards ? above : below));
      const height = Math.min(popup.current?.scrollHeight ?? maxHeight, maxHeight);
      const width = Math.min(Math.max(box.width, 192), viewWidth - 24);
      setPosition({ top: upwards ? box.top - height - 6 : box.bottom + 6, left: Math.max(viewLeft + 12, Math.min(box.left, viewLeft + viewWidth - width - 12)), width, maxHeight });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [open, options]);

  useLayoutEffect(() => {
    if (open) document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);

  const expand = (last = false) => {
    const index = options.findIndex((option) => option.value === current && !option.disabled);
    setActive(index >= 0 ? index : last ? enabled.at(-1) ?? 0 : enabled[0] ?? 0);
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled || !native.current) return;
    // Preserve native change events for both React consumers and library filters.
    native.current.value = option.value;
    native.current.dispatchEvent(new Event("change", { bubbles: true }));
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };

  return <span className="custom-select">
    <select {...nativeProps} ref={native} aria-label={label} value={current} hidden={ready}
      onChange={(event) => { setInternalValue(event.target.value); onChange?.(event); }}>
      {placeholder && <option value="" disabled>{placeholder}</option>}
      {options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
    </select>
    <button ref={trigger} type="button" className="custom-select-trigger" hidden={!ready} disabled={nativeProps.disabled}
      role="combobox" aria-label={`${label}: ${caption}`} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? `${id}-list` : undefined} aria-activedescendant={open ? `${id}-option-${active}` : undefined}
      aria-describedby={nativeProps["aria-describedby"]}
      onClick={() => open ? setOpen(false) : expand()}
      onKeyDown={(event) => {
        if (event.key === "Tab") { setOpen(false); return; }
        if (event.key === "Escape") { setOpen(false); event.preventDefault(); return; }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          if (open) choose(active); else expand();
          return;
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          if (!open) { expand(event.key === "ArrowUp" || event.key === "End"); return; }
          const at = enabled.indexOf(active);
          const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1) : enabled[(at + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length];
          if (next !== undefined) setActive(next);
          return;
        }
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          const now = Date.now();
          const text = (now - typing.current.time < 700 ? typing.current.text : "") + event.key.toLocaleLowerCase();
          typing.current = { text, time: now };
          const index = enabled.find((index) => options[index].label.toLocaleLowerCase().startsWith(text));
          if (index !== undefined) { setActive(index); setOpen(true); }
        }
      }}>
      <span className="custom-select-caption">{caption}</span>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {ready && open && createPortal(<div ref={popup} id={`${id}-list`} role="listbox" aria-label={label}
      className="custom-select-popup" style={position} onPointerDown={(event) => event.preventDefault()}>
      {options.map((option, index) => <div key={option.value}>
        {option.group && option.group !== options[index - 1]?.group && <div className="custom-select-group" role="presentation">{option.group}</div>}
        <div id={`${id}-option-${index}`} role="option" aria-selected={current === option.value} aria-disabled={option.disabled || undefined}
          aria-label={option.group ? `${option.label}, ${option.group}` : undefined}
          className={`custom-select-option${active === index ? " is-active" : ""}`}
          onPointerMove={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}>
          <span>{option.label}</span>{current === option.value && <CheckIcon />}
        </div>
      </div>)}
    </div>, document.body)}
  </span>;
}
