import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption { value: string; label: string; disabled?: boolean }

const tones = {
  dark: { panel: 'border-slate-700 bg-[#181b24] text-slate-200 text-xs', active: 'bg-slate-700/60 text-white', check: 'text-teal-400' },
  light: { panel: 'border-stone-300 bg-white text-stone-900 text-sm', active: 'bg-stone-100', check: 'text-teal-800' },
};
const ROW = 36, MAX_PANEL = 288, EDGE = 8;

export function Select({ value, defaultValue, onChange, options, name, disabled, className = '', tone = 'dark', title, 'aria-label': ariaLabel }: {
  value?: string; defaultValue?: string; onChange?: (value: string) => void; options: SelectOption[]; name?: string;
  disabled?: boolean; className?: string; tone?: keyof typeof tones; title?: string; 'aria-label'?: string;
}) {
  const [own, setOwn] = useState(defaultValue ?? options[0]?.value ?? '');
  const current = value ?? own;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === current);
  const t = tones[tone];
  const latest = useRef({ options, current });
  useEffect(() => { latest.current = { options, current }; });

  useEffect(() => {
    const panel = list.current, button = trigger.current;
    if (!panel || !button) return;
    const place = (measured: boolean) => {
      const rect = button.getBoundingClientRect();
      const height = measured ? panel.scrollHeight : Math.min(MAX_PANEL, latest.current.options.length * ROW + 8);
      const below = innerHeight - rect.bottom - EDGE, above = rect.top - EDGE;
      const up = below < Math.min(height, MAX_PANEL) && above > below;
      const width = measured ? panel.offsetWidth : rect.width;
      panel.style.minWidth = `${rect.width}px`;
      panel.style.maxHeight = `${Math.max(ROW * 2, Math.min(MAX_PANEL, up ? above : below))}px`;
      panel.style.left = `${Math.max(EDGE, Math.min(rect.left, innerWidth - width - EDGE))}px`;
      panel.style.top = up ? '' : `${rect.bottom + 4}px`;
      panel.style.bottom = up ? `${innerHeight - rect.top + 4}px` : '';
    };
    const beforeToggle = (event: Event) => { if ((event as ToggleEvent).newState === 'open') place(false); };
    const toggle = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === 'open';
      setOpen(isOpen);
      if (!isOpen) return;
      const { options: items, current: value } = latest.current;
      const index = items.findIndex((option) => option.value === value && !option.disabled);
      setActive(index >= 0 ? index : items.findIndex((option) => !option.disabled));
      place(true);
      panel.focus({ preventScroll: true });
    };
    panel.addEventListener('beforetoggle', beforeToggle);
    panel.addEventListener('toggle', toggle);
    return () => { panel.removeEventListener('beforetoggle', beforeToggle); panel.removeEventListener('toggle', toggle); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const hide = () => list.current?.hidePopover();
    const onScroll = (event: Event) => { if (!(event.target instanceof Node && list.current?.contains(event.target))) hide(); };
    addEventListener('scroll', onScroll, true);
    addEventListener('resize', hide);
    return () => { removeEventListener('scroll', onScroll, true); removeEventListener('resize', hide); };
  }, [open]);

  useEffect(() => {
    const panel = list.current, item = document.getElementById(`${listId}-${active}`);
    if (!open || !panel || !item) return;
    if (item.offsetTop < panel.scrollTop) panel.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > panel.scrollTop + panel.clientHeight) panel.scrollTop = item.offsetTop + item.offsetHeight - panel.clientHeight;
  }, [open, active, listId]);

  const close = () => { list.current?.hidePopover(); trigger.current?.focus(); };
  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (value === undefined) setOwn(option.value);
    if (option.value !== current) onChange?.(option.value);
    close();
  };
  const step = (from: number, direction: 1 | -1) => {
    for (let i = from + direction; i >= 0 && i < options.length; i += direction) if (!options[i].disabled) return i;
    return from;
  };
  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => setActive((index) => step(index, 1)), ArrowUp: () => setActive((index) => step(index, -1)),
      Home: () => setActive(step(-1, 1)), End: () => setActive(step(options.length, -1)),
      Enter: () => choose(active), ' ': () => choose(active), Escape: close,
    };
    if (keys[event.key]) { event.preventDefault(); event.stopPropagation(); keys[event.key](); return; }
    if (event.key === 'Tab') { list.current?.hidePopover(); return; }
    if (event.key.length === 1) {
      const key = event.key.toLowerCase();
      const order = options.map((_, i) => (active + 1 + i) % options.length);
      const match = order.find((i) => !options[i].disabled && options[i].label.toLowerCase().startsWith(key));
      if (match !== undefined) setActive(match);
    }
  };
  const onTriggerKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); list.current?.showPopover(); }
  };

  return <>
    <button ref={trigger} type="button" popoverTarget={listId} disabled={disabled} title={title} aria-label={ariaLabel}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onKeyDown={onTriggerKey}
      className={`flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-not-allowed ${className}`}>
      <span className="truncate">{selected?.label ?? ''}</span>
      <ChevronDown size={14} aria-hidden className={`shrink-0 opacity-70 transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
    </button>
    {name && <input type="hidden" name={name} value={current} />}
    <ul ref={list} id={listId} popover="auto" role="listbox" tabIndex={-1} aria-label={ariaLabel}
      aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined} onKeyDown={onListKey}
      className={`fixed inset-auto m-0 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-lg border px-0 py-1 shadow-2xl outline-none ${t.panel}`}>
      {options.map((option, index) => <li key={option.value} id={`${listId}-${index}`} role="option" aria-selected={option.value === current}
        aria-disabled={option.disabled || undefined} onPointerEnter={() => { if (!option.disabled) setActive(index); }} onClick={() => choose(index)}
        className={`flex min-h-9 max-sm:min-h-11 items-center gap-2 px-3 ${option.disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'} ${index === active ? t.active : ''}`}>
        <Check size={14} aria-hidden className={`shrink-0 ${option.value === current ? t.check : 'invisible'}`} />
        <span className="whitespace-nowrap">{option.label}</span>
      </li>)}
    </ul>
  </>;
}
