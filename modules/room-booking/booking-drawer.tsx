"use client";

import {
  useEffect,
  useContext,
  createContext,
  useState,
  useId,
  useRef,
  cloneElement,
  isValidElement,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import styles from "./room-booking.module.css";

export function handleTabKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
  );
  const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? tabs.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) %
          tabs.length;
  tabs[next]?.focus();
  tabs[next]?.click();
}

export const BookingSaveContext = createContext({ busy: false, error: "", retry: undefined as (() => void) | undefined });
export function BookingDrawer({
  title,
  subtitle,
  children,
  close,
  wide = false,
  initialDirty = false,
  savedVersion,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
  initialDirty?: boolean;
  savedVersion?: number;
}) {
  const { busy, error, retry } = useContext(BookingSaveContext);
  const [dirty, setDirty] = useState(initialDirty);
  const [discard, setDiscard] = useState(false);
  useEffect(() => {
    setDirty(initialDirty);
    setDiscard(false);
  }, [savedVersion, initialDirty]);
  const dialog = useRef<HTMLDialogElement>(null);
  function requestClose() {
    if (busy || retry) return;
    if (dirty) setDiscard(true);
    else close();
  }
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    node?.showModal();
    return () => {
      node?.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className={`${styles.drawer} ${wide ? styles.wideDrawer : ""}`}
      onClick={event => { if (event.target === event.currentTarget) { const rect=event.currentTarget.getBoundingClientRect(); if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)requestClose(); } }}
      onChangeCapture={() => setDirty(true)}
      onClickCapture={event => {
        const button=event.target instanceof Element?event.target.closest("button"):null;
        if (busy || (retry && button?.textContent !== "Retry saved submission")) { event.preventDefault(); event.stopPropagation(); return; }
        if (dirty && button && ["Cancel","Go back"].includes(button.textContent?.trim()??"")) { event.preventDefault(); event.stopPropagation(); requestClose(); }
      }}
      onSubmitCapture={event => { if (busy || retry) { event.preventDefault(); event.stopPropagation(); } }}
      aria-busy={busy}
      onCancel={(event) => {
        event.preventDefault();
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div className={styles.drawerHeader}>
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Close panel"
          onClick={requestClose}
        >
          <X size={20} />
        </button>
      </div>
      {error && <div className={styles.warning} role="alert">{error}{retry && <button type="button" className={styles.secondary} disabled={busy} onClick={retry}>Retry saved submission</button>}</div>}
      {discard && <div className={styles.discardWarning} role="alert">Discard unsaved changes?<div className={styles.actions}><button type="button" className={styles.secondary} onClick={() => setDiscard(false)}>Keep editing</button><button type="button" className={styles.danger} onClick={close}>Discard changes</button></div></div>}
      {busy && <p role="status" className={styles.notice}>Saving…</p>}
      {children}
    </dialog>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <label className={styles.field}>
      <span id={id}>{label}</span>
      {isValidElement<{ "aria-labelledby"?: string; "aria-label"?: string }>(
        children,
      )
        ? cloneElement(children, {
            "aria-labelledby": children.props["aria-label"] ? undefined : id,
          })
        : children}
    </label>
  );
}

export function Stepper({
  value,
  change,
  min = 1,
  max = 20,
  label,
}: {
  value: number;
  change: (value: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <button
        type="button"
        aria-label={"Decrease " + label}
        disabled={value <= min}
        onClick={() => change(value - 1)}
      >
        −
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={"Increase " + label}
        disabled={value >= max}
        onClick={() => change(value + 1)}
      >
        +
      </button>
    </div>
  );
}



