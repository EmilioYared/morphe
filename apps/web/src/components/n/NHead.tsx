import type { ReactNode } from "react";

/**
 * The head of an area's page: its name, large, one plain line saying what it is for, and what can
 * be done from here on the right. The same on every area, so the page below it starts in the same
 * place everywhere.
 */
export function NHead({ title, line, children }: { title: string; line: ReactNode; children?: ReactNode }) {
  return (
    <header className="fn-head fn-head-area">
      <h1 className="fn-title">{title}</h1>
      <p className="fn-lede">{line}</p>
      {children && <div className="fn-head-acts">{children}</div>}
    </header>
  );
}
