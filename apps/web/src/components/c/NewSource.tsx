"use client";

/**
 * Add a source: choose its kind in a toggle group, read in one sentence what will happen to it and
 * which tabs its page will have, then give it. The form for each kind is the intake that kind has
 * always used; only the frame around it is new (drafts/rsi/AUDIT.md, section 9).
 */
import { useState } from "react";

import { Icon } from "@/components/c/Icon";
import { useFrontend } from "@/components/FrontendContext";
import { HybridIntake } from "@/components/HybridIntake";
import { Intake } from "@/components/Intake";
import { SiteIntake } from "@/components/SiteIntake";
import { UrlIntake } from "@/components/UrlIntake";
import type { SourceKind } from "@/lib/sources";

export interface KindChoice {
  kind: SourceKind;
  title: string;
  from: string;
  to: string;
  line: string;
  stages: number;
}

/** What the intake page was opened with, from a link (the roadmap's): the kind, the link, a title, and
 *  the roadmap resource it is, so the source it becomes is recorded as that resource. */
export interface Prefill {
  kind?: SourceKind;
  url?: string;
  title?: string;
  roadmap?: string;
}

/** The pipeline tabs a source's page shows, story included (`readStages` and `sideChannels` in
 *  lib/stages.ts, in the order `app/books/[slug]/page.tsx` draws them). */
const PDF_TABS = ["Convert", "Clean", "Partition", "Segments", "Story", "Tutor", "Diagram", "Correspondences"];

/** Philos draws a source as four stages, each with its steps (`components/philos/views/BookRoom.tsx`). */
function philosStages(tabs: string[]): string[] {
  if (tabs[0] === "Graph") return ["Convert: its graph", "Prepare: plan, ideas", "Tutor", "Notes"];
  if (tabs[0] === "Partition") return ["Convert: nothing to do", "Prepare: cut", "Tutor", "Notes"];
  return ["Convert", "Prepare: clean, cut", "Tutor", "Notes"];
}

/** Plain words for each kind: its button, what to give, and what becomes of it. */
const COPY: Partial<Record<SourceKind, { label: string; give: string; line: string; tabs: string[] }>> = {
  book: {
    label: "A book",
    give: "The book's PDF",
    line: "Its pages are turned into text, cut into units by its contents page, and taught by a tutor.",
    tabs: PDF_TABS,
  },
  paper: {
    label: "A paper",
    give: "The paper's PDF",
    line: "Its pages are turned into text and cut into its sections. Its references are kept beside it, not taught.",
    tabs: [...PDF_TABS.slice(0, 7), "References", "Correspondences"],
  },
  course: {
    label: "Hybrid",
    give: "Markdown files, PDFs and folders, in your order",
    line: "Anything in any order: Markdown files (with the pictures they show), PDFs, and folders of both. Each file becomes a chapter, in the order you set. Markdown is read at once; PDFs are converted on Kaggle in one job. Then it is taught like a book.",
    tabs: PDF_TABS,
  },
  playlist: {
    label: "A playlist",
    give: "The playlist's address",
    line: "A YouTube playlist or one video. What is said is turned into text, cut into lectures, and taught like a book.",
    tabs: PDF_TABS,
  },
  codebase: {
    label: "A repository",
    give: "Where the repository is",
    line: "Code is already text, so nothing is converted. A map of what uses what decides the units, and the tutor teaches them in order.",
    tabs: ["Graph", "Plan", "Segments", "Story", "Tutor", "Diagram", "Correspondences"],
  },
  custom: {
    label: "A document",
    give: "A Markdown or text file, or a folder of them",
    line: "Text taken as it is: notes, a paper written in Markdown, a guide written as a folder of chapters with its figures, or MORPHE's own manual. Its headings are its chapters; nothing is converted, and it is taught like a book.",
    tabs: ["Partition", "Tutor", "Diagram", "Correspondences"],
  },
  site: {
    label: "A website",
    give: "The site's address",
    line: "Its pages are fetched one at a time, then cut into units and taught like a book.",
    tabs: PDF_TABS,
  },
};

/** The same choice of form as frontend A's add-source panel makes. */
function Form({ kind, prefill }: { kind: SourceKind; prefill?: Prefill }) {
  const same = prefill?.kind === kind ? prefill : undefined;
  if (kind === "playlist" || kind === "codebase")
    return <UrlIntake kind={kind} origin={same?.url} title={same?.title} roadmap={prefill?.roadmap} />;
  if (kind === "site") return <SiteIntake url={same?.url} roadmap={prefill?.roadmap} />;
  // Several PDFs in an order you give, each a chapter, each converted on Kaggle (course.py).
  if (kind === "course") return <HybridIntake />;
  return <Intake only="book" roadmap={prefill?.roadmap} />;
}

export function NewSource({ kinds: given, prefill }: { kinds: KindChoice[]; prefill?: Prefill }) {
  const philos = useFrontend() === "philos";
  // A paper, several PDFs and a document are all one kind now: hybrid (Markdown, PDFs and folders in
  // the order given, `hybridsource.py`), kept under the course's name inside. A link asking for either opens it.
  const kinds: SourceKind[] = given.map((k) => k.kind).filter((k) => k !== "paper" && k !== "custom");
  const asked = prefill?.kind === "paper" || prefill?.kind === "custom" ? "course" : prefill?.kind;
  const [kind, setKind] = useState<SourceKind>(asked && kinds.includes(asked) ? asked : (kinds[0] ?? "book"));
  const copy = COPY[kind];
  const title = (k: SourceKind) => COPY[k]?.label ?? given.find((g) => g.kind === k)?.title ?? k;
  return (
    <div className="nsrc">
      <section className="nsrc-card">
        <h2 className="nsrc-h" id="nsrc-kind">What are you adding?</h2>
        <div className="nsrc-kinds" role="group" aria-labelledby="nsrc-kind">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              className="nsrc-kind"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
            >
              <Icon name={k === "paper" ? "notepad" : k} size={20} />
              {title(k)}
            </button>
          ))}
        </div>
        {copy && (
          <>
            <p className="nsrc-line">{copy.line}</p>
            <p className="nsrc-tabs">
              {philos ? <span>It goes through four stages:</span> : <span>Its page will have {copy.tabs.length} tabs:</span>}
              {(philos ? philosStages(copy.tabs) : copy.tabs).map((t, i) => (
                <span key={t} className="nsrc-tab">
                  {philos ? <b>{101 + i}</b> : i + 1} {t}
                </span>
              ))}
            </p>
          </>
        )}
      </section>
      <section className="nsrc-card">
        <h2 className="nsrc-h">{copy?.give ?? title(kind)}</h2>
        <Form key={kind} kind={kind} prefill={prefill} />
      </section>
    </div>
  );
}
