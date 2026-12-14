"use client";

/**
 * The machine around the room.
 *
 * The room is the learning app, the stationery (`NShell`, `n.css`): it is the children. The machine
 * is the outer structure (drafts/rsi/PLAN.md): a steel frame whose risers are coloured by what they
 * carry (yellow code, green prompts and models, blue data and runs, red a change on the move), the
 * repository's explorer, its own tabs beside the room (the Lineage, its home, and the Sandbox, where a
 * change is measured), files opened in tabs, and a status bar of what is running.
 *
 * It is closed by default, and closed it is gone: the room fills the screen. The room's own button
 * at the foot of its rail, or the ` key, opens it; ` or Close folds it away. Open or closed, the room stays mounted, so a
 * lesson in progress is never lost. Whether it is open, and its tabs, are remembered in this browser.
 */
import { useFrontend } from "@/components/FrontendContext";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import dynamic from "next/dynamic";

import { AIM, INSPECT, OPEN_RUN, SHOW_CIRCUIT } from "@/components/machine/events";
import { Inspect } from "@/components/machine/Inspect";

// Everything inside the machine loads when it is first opened: the frame and Inspect are on every
// page, and the tabs (the architecture, the Sandbox, the story player, KaTeX...) are not.
const ChangePanel = dynamic(() => import("@/components/machine/ChangePanel").then((m) => m.ChangePanel), { ssr: false });
const AgentTab = dynamic(() => import("@/components/machine/AgentTab").then((m) => m.AgentTab), { ssr: false });
const Circuit = dynamic(() => import("@/components/machine/Circuit").then((m) => m.Circuit), { ssr: false });
const DiffView = dynamic(() => import("@/components/machine/DiffView").then((m) => m.DiffView), { ssr: false });
const Explorer = dynamic(() => import("@/components/machine/Explorer").then((m) => m.Explorer), { ssr: false });
const FlowsTab = dynamic(() => import("@/components/machine/FlowsTab").then((m) => m.FlowsTab), { ssr: false });
const HowTab = dynamic(() => import("@/components/machine/HowTab").then((m) => m.HowTab), { ssr: false });
const ModelsTab = dynamic(() => import("@/components/machine/ModelsTab").then((m) => m.ModelsTab), { ssr: false });
const PreviewTab = dynamic(() => import("@/components/machine/PreviewTab").then((m) => m.PreviewTab), { ssr: false });
const TasteTab = dynamic(() => import("@/components/machine/TasteTab").then((m) => m.TasteTab), { ssr: false });
const FileView = dynamic(() => import("@/components/machine/FileView").then((m) => m.FileView), { ssr: false });
const Lineage = dynamic(() => import("@/components/machine/Lineage").then((m) => m.Lineage), { ssr: false });
const SandboxTab = dynamic(() => import("@/components/machine/SandboxTab").then((m) => m.SandboxTab), { ssr: false });
const Status = dynamic(() => import("@/components/machine/Status").then((m) => m.Status), { ssr: false });

const KEY = "machine.state";
const ROOM = "room";
/** The machine's own tabs, always there beside the room: its home, and where changes are measured. */
const LINEAGE = "@lineage";
const SANDBOX = "@sandbox";
const CIRCUIT = "@circuit";
const CHANGE = "@change";
const AGENT = "@agent";
const HOW = "@how";
const MODELS_TAB = "@models";
const PREVIEW = "@preview";
const TASTE = "@taste";
const FLOWS_TAB = "@flows";
const PINNED: { id: string; label: string; pipe: string }[] = [
  { id: LINEAGE, label: "Lineage", pipe: "px" },
  { id: SANDBOX, label: "Sandbox", pipe: "pd" },
  { id: FLOWS_TAB, label: "Flows", pipe: "pd" },
  { id: TASTE, label: "Taste", pipe: "pd" },
  { id: CIRCUIT, label: "Circuit", pipe: "pc" },
  { id: CHANGE, label: "The change", pipe: "px" },
  { id: PREVIEW, label: "Preview", pipe: "px" },
  { id: AGENT, label: "The agent", pipe: "pp" },
  { id: MODELS_TAB, label: "Models", pipe: "pp" },
  { id: HOW, label: "How it works", pipe: "pd" },
];
const isPinned = (t: string) => PINNED.some((p) => p.id === t);

/** What each pipe colour means, said in words for whoever cannot see the colour. */
const PIPE_SAYS: Record<string, string> = { pc: "code", pp: "prompts and models", pd: "data and runs", px: "a change" };

/**
 * The machine's tabs in four groups, by what one goes there for, so the top row is four tabs and
 * not eleven; a group's own tabs sit in a short row under it. Open files are a fifth group.
 */
type GroupId = "room" | "changes" | "measure" | "system" | "files";
const GROUPS: { id: Exclude<GroupId, "files">; label: string; pipe: string; say: string; tabs: string[] }[] = [
  { id: "room", label: "The room", pipe: "", say: "the app itself", tabs: [ROOM] },
  { id: "changes", label: "Changes", pipe: "px", say: "ask for a change, read it, try it, its history", tabs: [AGENT, CHANGE, PREVIEW, LINEAGE] },
  { id: "measure", label: "Measure", pipe: "pd", say: "measure workflows, compare blind, swap blocks and benchmark flows", tabs: [SANDBOX, TASTE, FLOWS_TAB] },
  { id: "system", label: "System", pipe: "pc", say: "the code's graph, which model runs what, how it all works", tabs: [CIRCUIT, MODELS_TAB, HOW] },
];
const groupOf = (t: string): GroupId => GROUPS.find((g) => g.tabs.includes(t))?.id ?? "files";

/** Arrow keys move along a row of tabs, Home and End to its ends, each tab activated as it is reached. */
function arrows(e: React.KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const j = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[j].focus();
  tabs[j].click();
}

/** Asks the machine to open a file, from anywhere: `window.dispatchEvent(new CustomEvent(OPEN_FILE, { detail: path }))`;
 * the detail may also be `{ path, line }` to open it at a line. */
export const OPEN_FILE = "machine:open-file";
/** Opens or closes the machine, from the room's own button: `window.dispatchEvent(new Event(TOGGLE))`. */
export const TOGGLE = "machine:toggle";
/** Said whenever the machine opens or closes, `detail` true when open: the room folds its rail while it is. */
export const STATE = "machine:state";

export function Machine({ children }: { children: ReactNode }) {
  const brand = useFrontend() === "philos" ? "PHILOS" : "MORPHE";
  const [open, setOpen] = useState(false);
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string>(ROOM);
  /** The tab last shown in each group, so a group reopens where it was left. */
  const [lastIn, setLastIn] = useState<Partial<Record<GroupId, string>>>({});
  const [ready, setReady] = useState(false);
  /** The line to show in each open file, when it was opened at one. */
  const [lines, setLines] = useState<Record<string, number>>({});
  /** The Sandbox run to show, when one was opened from the Lineage. */
  const [run, setRun] = useState<string | null>(null);
  /** The file the circuit is centred on. */
  const [centre, setCentre] = useState<string | null>(null);
  /** The files the next change is aimed at. */
  const [aim, setAim] = useState<string[]>([]);
  /** Which diff The change tab shows: the change's, or one candidate's. */
  const [diffOf, setDiffOf] = useState<"a" | "b" | null>(null);
  /** Files with unsaved edits, as their editors say (`machine:dirty`). */
  const [unsaved, setUnsaved] = useState<Set<string>>(new Set());
  useEffect(() => {
    const said = (e: Event) => {
      const d = (e as CustomEvent<{ path: string; dirty: boolean }>).detail;
      if (!d || typeof d.path !== "string") return;
      setUnsaved((u) => {
        if (u.has(d.path) === d.dirty) return u;
        const n = new Set(u);
        if (d.dirty) n.add(d.path);
        else n.delete(d.path);
        return n;
      });
    };
    window.addEventListener("machine:dirty", said);
    return () => window.removeEventListener("machine:dirty", said);
  }, []);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { open?: boolean; tabs?: string[]; active?: string; lastIn?: Partial<Record<GroupId, string>> };
      setOpen(!!s.open);
      setLastIn(s.lastIn && typeof s.lastIn === "object" ? s.lastIn : {});
      setTabs(Array.isArray(s.tabs) ? s.tabs : []);
      setActive(s.active && (s.active === ROOM || isPinned(s.active) || s.tabs?.includes(s.active)) ? s.active : ROOM);
    } catch {
      /* Closed, with no tabs. */
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ open, tabs, active, lastIn }));
    } catch {
      /* For this visit. */
    }
  }, [open, tabs, active, lastIn, ready]);

  // Whatever opens a tab (a click, an event from the room), its group remembers it.
  useEffect(() => {
    const g = groupOf(active);
    setLastIn((l) => (l[g] === active ? l : { ...l, [g]: active }));
  }, [active]);
  const openGroup = (g: GroupId) => {
    if (g === "room") return setActive(ROOM);
    const list = g === "files" ? tabs : GROUPS.find((x) => x.id === g)!.tabs;
    const last = lastIn[g];
    setActive(last && list.includes(last) ? last : list[0] ?? ROOM);
  };

  const openFile = useCallback((path: string, line?: number) => {
    setOpen(true);
    setLines((l) => ({ ...l, [path]: line ?? 0 }));
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
  }, []);
  const closeTab = (path: string) => {
    setTabs((t) => t.filter((x) => x !== path));
    if (active === path) setActive(ROOM);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-5]$/.test(e.key)) {
        const g = (["room", "changes", "measure", "system", "files"] as GroupId[])[Number(e.key) - 1];
        const btn = document.querySelector<HTMLButtonElement>(`[data-group="${g}"]`);
        if (btn) {
          e.preventDefault();
          btn.click();
          btn.focus();
        }
        return;
      }
      if (e.key !== "`" || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      e.preventDefault();
      setOpen((o) => !o);
    };
    const ask = (e: Event) => {
      const d = (e as CustomEvent<string | { path: string; line?: number }>).detail;
      if (typeof d === "string") openFile(d);
      else if (d && typeof d.path === "string") openFile(d.path, d.line);
    };
    const flip = () => setOpen((o) => !o);
    const runAsked = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id !== "string") return;
      setRun(id);
      setOpen(true);
      setActive(SANDBOX);
    };
    const circuitAsked = (e: Event) => {
      const p = (e as CustomEvent<string>).detail;
      if (typeof p !== "string") return;
      setCentre(p);
      setOpen(true);
      setActive(CIRCUIT);
    };
    const aimAsked = (e: Event) => {
      const ps = (e as CustomEvent<string[]>).detail;
      if (!Array.isArray(ps)) return;
      setAim((a) => [...new Set([...a, ...ps])].slice(0, 12));
      setOpen(true);
    };
    window.addEventListener(AIM, aimAsked);
    // The change panel's "Preview it" and the Sandbox's "Compare blind" open their tabs.
    const previewAsked = () => {
      setOpen(true);
      setActive(PREVIEW);
    };
    const tasteAsked = () => {
      setOpen(true);
      setActive(TASTE);
    };
    window.addEventListener("machine:preview", previewAsked);
    window.addEventListener("machine:taste", tasteAsked);
    window.addEventListener(OPEN_RUN, runAsked);
    window.addEventListener(SHOW_CIRCUIT, circuitAsked);
    window.addEventListener("keydown", key);
    window.addEventListener(OPEN_FILE, ask);
    window.addEventListener(TOGGLE, flip);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener(OPEN_FILE, ask);
      window.removeEventListener(TOGGLE, flip);
      window.removeEventListener(OPEN_RUN, runAsked);
      window.removeEventListener(AIM, aimAsked);
      window.removeEventListener("machine:preview", previewAsked);
      window.removeEventListener("machine:taste", tasteAsked);
      window.removeEventListener(SHOW_CIRCUIT, circuitAsked);
    };
  }, [openFile]);

  useEffect(() => {
    if (ready) window.dispatchEvent(new CustomEvent(STATE, { detail: open }));
  }, [open, ready]);

  const showing = open ? active : ROOM;

  return (
    <>
      <div className={open ? "mc open" : "mc"}>
        <header className="mc-panel mc-top">
          <b>{brand}</b>
          <span className="sub">the machine behind the room</span>
          <span className="grow" />
          <span className="mc-legend" aria-label="What each pipe carries">
            <span><i className="pc" />code</span>
            <span><i className="pp" />prompts, models</span>
            <span><i className="pd" />data, runs</span>
            <span><i className="px" />a change</span>
          </span>
          <button type="button" className="mc-btn" onClick={() => window.dispatchEvent(new Event(INSPECT))} title="Point at any part of the page to see what made it (Alt+I)">
            Inspect<span className="key">Alt I</span>
          </button>
          <button type="button" className="mc-btn" onClick={() => setOpen(false)}>
            Close<span className="key">`</span>
          </button>
        </header>

        <div className="mc-panel mc-pipes" aria-hidden="true">
          <span className="pc" />
          <span className="pp" />
          <span className="pd" />
          <span className="px" />
        </div>

        <aside className="mc-panel mc-side">{open && <Explorer active={showing === ROOM || isPinned(showing) ? null : showing} onOpen={openFile} />}</aside>

        <section className="mc-centre">
          {open && (
            <>
              <div className="mc-tabs mc-groups" role="tablist" aria-label="Parts of the machine (Alt+1 to Alt+5)" onKeyDown={arrows}>
                {GROUPS.map((g, k) => (
                  <span key={g.id} className={`mc-tab ${g.id === "room" ? "room" : "pinned"}${groupOf(showing) === g.id ? " on" : ""}`}>
                    <button type="button" role="tab" data-group={g.id} aria-selected={groupOf(showing) === g.id} tabIndex={groupOf(showing) === g.id ? 0 : -1}
                            className="name" onClick={() => openGroup(g.id)} title={`${g.label}: ${g.say} (Alt+${k + 1})`}>
                      <i className={g.pipe} aria-hidden="true" /> {g.label}
                      {g.pipe && <span className="mc-sr"> ({PIPE_SAYS[g.pipe]})</span>}
                    </button>
                  </span>
                ))}
                {tabs.length > 0 && (
                  <span className={`mc-tab pinned files${groupOf(showing) === "files" ? " on" : ""}`}>
                    <button type="button" role="tab" data-group="files" aria-selected={groupOf(showing) === "files"} tabIndex={groupOf(showing) === "files" ? 0 : -1}
                            className="name" onClick={() => openGroup("files")} title="The files you opened (Alt+5)">
                      <i className="pc" aria-hidden="true" /> Files ({tabs.length}){unsaved.size > 0 && <i className="mc-tab-dirty" aria-label="unsaved edits" />}
                    </button>
                  </span>
                )}
              </div>
              {groupOf(showing) !== "room" && (
                <div className="mc-subtabs" role="tablist" aria-label={groupOf(showing) === "files" ? "Open files" : `${GROUPS.find((g) => g.id === groupOf(showing))?.label} tabs`} onKeyDown={arrows}>
                  {groupOf(showing) === "files"
                    ? tabs.map((t) => (
                        <span key={t} className={`mc-sub${showing === t ? " on" : ""}`}>
                          <button type="button" role="tab" aria-selected={showing === t} tabIndex={showing === t ? 0 : -1} className="name" onClick={() => setActive(t)} title={unsaved.has(t) ? `${t} (unsaved edits)` : t}>
                            {t.split("/").pop()}
                            {unsaved.has(t) && <i className="mc-tab-dirty" aria-label="unsaved edits" />}
                          </button>
                          <button type="button" className="x" onClick={() => closeTab(t)} aria-label={`Close ${t}`}>
                            ✕
                          </button>
                        </span>
                      ))
                    : GROUPS.find((g) => g.id === groupOf(showing))!.tabs.map((id) => {
                        const p = PINNED.find((x) => x.id === id)!;
                        return (
                          <span key={id} className={`mc-sub${showing === id ? " on" : ""}`}>
                            <button type="button" role="tab" aria-selected={showing === id} tabIndex={showing === id ? 0 : -1} className="name" onClick={() => setActive(id)}>
                              <i className={p.pipe} aria-hidden="true" /> {p.label}
                              <span className="mc-sr"> ({PIPE_SAYS[p.pipe]})</span>
                            </button>
                          </span>
                        );
                      })}
                </div>
              )}
            </>
          )}
          <div className="mc-room" hidden={showing !== ROOM}>
            {children}
          </div>
          {showing === LINEAGE && (
            <div className="mc-file">
              <Lineage />
            </div>
          )}
          {showing === PREVIEW && (
            <div className="mc-file">
              <PreviewTab />
            </div>
          )}
          {showing === FLOWS_TAB && (
            <div className="mc-file">
              <FlowsTab />
            </div>
          )}
          {showing === TASTE && (
            <div className="mc-file">
              <TasteTab />
            </div>
          )}
          {showing === HOW && (
            <div className="mc-file mc-howwrap">
              <HowTab />
            </div>
          )}
          {showing === MODELS_TAB && (
            <div className="mc-file">
              <ModelsTab onOpen={(p) => openFile(p)} />
            </div>
          )}
          {showing === AGENT && (
            <div className="mc-file">
              <AgentTab onOpen={(p) => openFile(p)} />
            </div>
          )}
          {showing === CHANGE && (
            <div className="mc-file">
              <DiffView key={diffOf ?? "change"} cand={diffOf} />
            </div>
          )}
          {showing === CIRCUIT && (
            <div className="mc-file">
              <Circuit focus={centre ?? tabs[tabs.length - 1] ?? null} onFocus={setCentre} onOpen={(p) => openFile(p)} />
            </div>
          )}
          {/* The Sandbox stays mounted once opened, so a run in progress keeps its place. */}
          {(showing === SANDBOX || run !== null) && (
            <div className="mc-file mc-sbx" hidden={showing !== SANDBOX}>
              <SandboxTab run={run} />
            </div>
          )}
          {showing !== ROOM && !isPinned(showing) && <FileView path={showing} line={lines[showing] || undefined} />}
        </section>

        <aside className="mc-panel mc-right">{open && <ChangePanel
            aim={aim}
            setAim={setAim}
            showDiff={(cand?: "a" | "b") => {
              setDiffOf(cand ?? null);
              setActive(CHANGE);
            }}
          />}</aside>

        <footer className="mc-panel mc-status-wrap" style={{ gridColumn: "2 / -1" }}>
          {open && <Status />}
        </footer>
      </div>

      <Inspect onOpen={openFile} />
    </>
  );
}
