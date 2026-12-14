"use client";

/**
 * The models the system runs on (part of its harness, so the machine's, not the room's): the tutor's
 * default from `packages/tutor/config/Models.md`, which changes as a change does (open it, or aim a
 * change at it), and the Librarian's model, chosen here. Every other stage picks its model in its
 * own menu, per run.
 */
import { useEffect, useState } from "react";

import { AIM } from "@/components/machine/events";
import { useDream } from "@/components/c/Dream";
import { MODEL_LABELS, MODELS, isLocal, type ModelName } from "@/lib/models";

const MODELS_MD = "packages/tutor/config/Models.md";

export function ModelsTab({ onOpen }: { onOpen: (path: string) => void }) {
  const { settings, set } = useDream();
  const [tutor, setTutor] = useState<{ default: string; tutor: string; embedding: string } | null>(null);
  useEffect(() => {
    void fetch(`/api/machine/file?path=${encodeURIComponent(MODELS_MD)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((f: { text?: string | null }) => {
        const t = f.text ?? "";
        const def = /^default:\s*(\S+)/m.exec(t)?.[1] ?? "?";
        const tut = /^tutor:\s*\n\s+model:\s*(\S+)/m.exec(t)?.[1] ?? def;
        const emb = /^embedding:\s*\n\s+model:\s*(\S+)/m.exec(t)?.[1] ?? "qwen3-embedding:0.6b";
        setTutor({ default: def, tutor: tut, embedding: emb });
      })
      .catch(() => setTutor(null));
  }, []);

  return (
    <div className="mc-models">
      <p className="mc-models-lede">
        <b>Models.</b> Which model each part of the system runs on. Every stage also picks its model in its own menu, per run;
        these are the defaults and the standing choices.
      </p>

      <section>
        <h3>The tutor</h3>
        <p>
          A sitting runs on <b>{tutor?.tutor ?? "…"}</b> unless its page&apos;s menu says otherwise (the system&apos;s default:{" "}
          <b>{tutor?.default ?? "…"}</b>). It is written in <code>{MODELS_MD}</code>: a change to it is made the way every change is.
        </p>
        <div className="mc-models-acts">
          <button type="button" className="mc-btn" onClick={() => onOpen(MODELS_MD)}>
            Open Models.md
          </button>
          <button type="button" className="mc-btn" onClick={() => window.dispatchEvent(new CustomEvent(AIM, { detail: [MODELS_MD] }))}>
            Aim a change at it
          </button>
        </div>
      </section>

      <section>
        <h3>The knowledge graph&apos;s search</h3>
        <p>
          Questions find what was taught by meaning through <b>{tutor?.embedding ?? "…"}</b>, an embedding model on Ollama on this
          machine. To change it, pull another (<code>ollama pull &lt;name&gt;</code>) and write its name under <code>embedding</code> in{" "}
          <code>{MODELS_MD}</code>; the next <code>graph.py build</code> makes every node&apos;s vector again with it.
        </p>
        <div className="mc-models-acts">
          <button type="button" className="mc-btn" onClick={() => onOpen(MODELS_MD)}>
            Open Models.md
          </button>
        </div>
      </section>

      <section>
        <h3>The Librarian</h3>
        <p>Morphe, in the corner of the sources, answers questions about your shelf and how the system works.</p>
        <label className="mc-models-field">
          <span>Answers with</span>
          <select value={settings.librarianModel} onChange={(e) => set({ librarianModel: e.target.value as ModelName })}>
            {MODELS.map((m) => (
              <option key={m} value={m}>
                {MODEL_LABELS[m]}
              </option>
            ))}
          </select>
        </label>
        <p className="mc-models-note">
          {isLocal(settings.librarianModel) ? "The model on this machine: free, slower, and you can watch it write." : "A Claude model: a little for every reply."}
        </p>
        <label className="mc-models-check">
          <input type="checkbox" checked={settings.tongues} onChange={(e) => set({ tongues: e.target.checked })} />
          <span>Replies arrive in other scripts and settle into yours</span>
        </label>
      </section>

      <section>
        <h3>Everything else</h3>
        <p>
          Each stage chooses in its own menu when you run it: Partition, Ideas and segments, Story, the Sandbox, Discover. The
          agent that changes the system chooses in its own panel (Sonnet or Opus).
        </p>
      </section>
    </div>
  );
}
