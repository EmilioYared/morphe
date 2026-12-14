"use client";

/**
 * A message box over the desktop: a dialog window, centred, that holds the
 * focus until it is answered. Escape picks the last button, as Cancel would.
 */
import { useEffect, type ReactNode } from "react";

import { Dialog, Win } from "@/components/c/Win";

export function Modal({
  title,
  icon = "i",
  children,
  buttons = ["OK"],
  onButton,
  width = 420,
  id = "modal",
}: {
  title: string;
  icon?: "i" | "!" | "?";
  children: ReactNode;
  buttons?: string[];
  onButton: (label: string) => void;
  width?: number;
  id?: string;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onButton(buttons[buttons.length - 1]);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [buttons, onButton]);

  return (
    <div className="c-modal" role="dialog" aria-modal="true" aria-label={title}>
      <Win id={id} title={title} maximised={false} size={{ w: width, h: 200 }} dialog={() => onButton(buttons[buttons.length - 1])}>
        <Dialog
          icon={icon}
          buttons={buttons.map((b, i) => (
            <button
              key={`${b}-${i}`}
              type="button"
              className={`c-btn${i === 0 ? " c-default" : ""}`}
              autoFocus={i === 0}
              onClick={() => onButton(b)}
            >
              {b}
            </button>
          ))}
        >
          {children}
        </Dialog>
      </Win>
    </div>
  );
}

/** A desk accessory: a small window over the desktop with a body of its own. */
export function Accessory({
  title,
  onClose,
  width = 460,
  height = 360,
  menu,
  status,
  children,
}: {
  title: string;
  onClose: () => void;
  width?: number;
  height?: number;
  menu?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="c-modal c-modal-free" role="dialog" aria-label={title}>
      <Win
        id={`acc-${title}`}
        title={title}
        maximised={false}
        size={{ w: width, h: height }}
        dialog={onClose}
        className="cw-acc"
        menu={menu}
        status={status}
      >
        {children}
      </Win>
    </div>
  );
}
