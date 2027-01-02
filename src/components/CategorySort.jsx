import { useEffect, useRef, useState } from "react";
import { ArrowDownAZ, Check, ChevronDown, ChevronUp, GripVertical, ListFilter, ListOrdered, X } from "lucide-react";
import { inSavedOrder, moveItem } from "./categoryOrder.mjs";
import "./CategorySort.css";

const labelOf = (category) => category.displayLabel ?? category.name;

/** The list in which a person puts the categories in their own order: drag a handle, or use the arrows. */
function ArrangeCategories({ categories, order, onSave, onClose }) {
  const [items, setItems] = useState(() => inSavedOrder(categories, order));
  const [drag, setDrag] = useState(null); // { from, to, offset } while a row is being dragged
  const [said, setSaid] = useState("");
  const dialog = useRef(null);
  const list = useRef(null);
  const pointer = useRef(null);
  const focusAfter = useRef(null);

  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => () => cancelAnimationFrame(pointer.current?.frame), []);
  // Moving a row in the page drops its focus; give it back so an arrow can be pressed again.
  useEffect(() => { focusAfter.current?.focus(); focusAfter.current = null; }, [items]);

  function move(from, to) {
    if (to < 0 || to >= items.length || from === to) return;
    setItems(moveItem(items, from, to));
    setSaid(`${labelOf(items[from])} moved to ${to + 1} of ${items.length}`);
  }

  function startDrag(event, from) {
    if (pointer.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    const box = list.current;
    box.setPointerCapture(event.pointerId);
    const height = box.scrollHeight / items.length;
    const start = event.clientY + box.scrollTop;
    const state = { id: event.pointerId, y: event.clientY, to: from, frame: 0 };
    pointer.current = state;
    // Runs on every frame so the list also scrolls while the finger rests near its top or bottom.
    const follow = () => {
      const { top, bottom } = box.getBoundingClientRect();
      if (state.y < top + 40) box.scrollTop -= 7;
      else if (state.y > bottom - 40) box.scrollTop += 7;
      const offset = Math.min(Math.max(state.y + box.scrollTop - start, -from * height), (items.length - 1 - from) * height);
      state.to = from + Math.round(offset / height);
      setDrag({ from, to: state.to, offset });
      state.frame = requestAnimationFrame(follow);
    };
    follow();
  }

  function endDrag(event, keep) {
    const state = pointer.current;
    if (!state || state.id !== event.pointerId) return;
    cancelAnimationFrame(state.frame);
    pointer.current = null;
    setDrag(null);
    if (keep && drag) move(drag.from, state.to);
  }

  function shift(index) {
    if (!drag) return undefined;
    if (index === drag.from) return { transform: `translateY(${drag.offset}px)` };
    if (index > drag.from && index <= drag.to) return { transform: "translateY(-100%)" };
    if (index < drag.from && index >= drag.to) return { transform: "translateY(100%)" };
    return undefined;
  }

  const alphabetical = items.every((category, index) => category === categories[index]);
  return <dialog ref={dialog} className="fk-cat-arrange" aria-labelledby="fk-cat-arrange-title" onClose={onClose}>
    <header>
      <h2 id="fk-cat-arrange-title">Arrange categories</h2>
      <button type="button" className="fk-cat-sort-icon" aria-label="Close without saving" onClick={() => dialog.current.close()}><X size={18} aria-hidden="true" /></button>
    </header>
    <p>Drag a row by its handle, or use the arrows.</p>
    <ol ref={list} className={drag ? "is-dragging" : undefined}
      onPointerMove={(event) => { if (pointer.current?.id === event.pointerId) pointer.current.y = event.clientY; }}
      onPointerUp={(event) => endDrag(event, true)} onPointerCancel={(event) => endDrag(event, false)}>
      {items.map((category, index) => {
        const { Icon } = category;
        const label = labelOf(category);
        const arrow = (to, text, Arrow) => <button type="button" className="fk-cat-sort-icon" aria-label={`Move ${label} ${text}`}
          aria-disabled={to < 0 || to >= items.length}
          onClick={(event) => { focusAfter.current = event.currentTarget; move(index, to); }}><Arrow size={18} aria-hidden="true" /></button>;
        return <li key={category.name} className={drag?.from === index ? "is-held" : undefined} style={shift(index)}>
          <span className="fk-cat-arrange-icon" style={{ background: category.background, color: category.color }}><Icon size={18} strokeWidth={1.8} aria-hidden="true" /></span>
          <span className="fk-cat-arrange-name">{label}</span>
          {arrow(index - 1, "up", ChevronUp)}
          {arrow(index + 1, "down", ChevronDown)}
          <span className="fk-cat-arrange-handle" aria-hidden="true" onPointerDown={(event) => startDrag(event, index)}><GripVertical size={20} /></span>
        </li>;
      })}
    </ol>
    <p className="fk-cat-arrange-said" role="status">{said}</p>
    <footer>
      <button type="button" className="fk-cat-arrange-reset" disabled={alphabetical}
        onClick={() => { setItems(categories); setSaid("Categories are back in A to Z order"); list.current.scrollTop = 0; }}>Reset to A to Z</button>
      <button type="button" className="fk-cat-arrange-done" onClick={() => {
        onSave(alphabetical ? { mode: "az", order: null } : { mode: "mine", order: items.map(({ name }) => name) });
        dialog.current.close();
      }}>Done</button>
    </footer>
  </dialog>;
}

/**
 * Sort button beside All Categories. categories: every category, A to Z; sort: { mode, order };
 * onChange(sort) saves it and returns false when this phone could not store it.
 */
export default function CategorySort({ categories, sort, onChange }) {
  const [arranging, setArranging] = useState(false);
  const [message, setMessage] = useState("");
  const menu = useRef(null);
  const save = (next) => setMessage(onChange(next) ? "" : "Your order could not be saved on this phone, so it will go back to A to Z next time.");

  function choose(mode) {
    menu.current.close();
    // My order needs an order first, so the first time it opens the list.
    if (mode === "mine" && !sort.order) setArranging(true);
    else save({ ...sort, mode });
  }

  return <>
    <button type="button" className="fk-cat-search-btn fk-cat-sort" aria-haspopup="dialog" aria-label={`Sort categories, now ${sort.mode === "mine" ? "My order" : "A to Z"}`}
      onClick={() => menu.current.showModal()}><ListFilter size={17} aria-hidden="true" /></button>
    {message && <span className="fk-cat-sort-message" role="alert">{message}</span>}
    <dialog ref={menu} className="fk-cat-sort-menu" aria-labelledby="fk-cat-sort-title"
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div>
        <header>
          <h2 id="fk-cat-sort-title">Sort categories</h2>
          <button type="button" className="fk-cat-sort-icon" aria-label="Close" onClick={() => menu.current.close()}><X size={18} aria-hidden="true" /></button>
        </header>
        {[["az", "A to Z", ArrowDownAZ], ["mine", "My order", ListOrdered]].map(([mode, label, Icon]) =>
          <button key={mode} type="button" className="fk-cat-sort-choice" aria-pressed={sort.mode === mode} onClick={() => choose(mode)}>
            <Icon size={18} aria-hidden="true" /><span>{label}</span>{sort.mode === mode && <Check size={18} aria-hidden="true" />}
          </button>)}
        {sort.order && <button type="button" className="fk-cat-sort-edit" onClick={() => { menu.current.close(); setArranging(true); }}>Change my order</button>}
      </div>
    </dialog>
    {arranging && <ArrangeCategories categories={categories} order={sort.order} onSave={save} onClose={() => setArranging(false)} />}
  </>;
}
