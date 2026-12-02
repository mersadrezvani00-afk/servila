import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { LoaderCircle, X } from "lucide-react";

export function Button({ children, tone = "primary", busy = false, className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: "primary" | "secondary" | "danger" | "quiet"; busy?: boolean }) {
  return <button type="button" {...props} disabled={props.disabled || busy} className={`button button-${tone} ${className}`}>{busy ? <LoaderCircle aria-hidden="true" className="spin" size={18} /> : null}{children}</button>;
}
export function Alert({ children, kind = "error" }: { children: ReactNode; kind?: "error" | "info" | "success" }) {
  return <div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}
export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return <div className="empty-state">{icon}<h3>{title}</h3>{children ? <p>{children}</p> : null}</div>;
}
export function Modal({ title, children, onClose, locked = false, wide = false }: {
  title: string; children: ReactNode; onClose(): void; locked?: boolean; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { ref.current?.showModal(); const previous = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = previous; }; }, []);
  return <dialog ref={ref} aria-labelledby={id} className={`modal ${wide ? "modal-wide" : ""}`}
    onCancel={event => { event.preventDefault(); if (!locked) onClose(); }}>
    <header className="modal-header"><h2 id={id}>{title}</h2><button type="button" className="icon-button" aria-label="بستن" disabled={locked} onClick={onClose}><X aria-hidden="true" size={22} /></button></header>
    <div className="modal-content">{children}</div>
  </dialog>;
}
export function PageHeading({ eyebrow, title, children, action }: { eyebrow?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return <header className="page-heading"><div>{eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}<h1>{title}</h1>{children ? <p className="page-description">{children}</p> : null}</div>{action}</header>;
}
