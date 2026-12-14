"use client";

/**
 * Setup, as three tickets in order: the local model (Qwen3.5, a size chosen and pulled through
 * Ollama), Kaggle (a sign-in in the browser, for conversion on its GPUs), and Claude Code
 * (optional; without it Claude's steps run on the local model). Each says plainly what it found
 * and what one press will do. The page polls only while something is running.
 */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import type { Pull, SetupStatus } from "@/lib/setup";

interface Size {
  tag: string;
  params: string;
  gb: number;
  fits: string;
  note: string;
  recommended?: boolean;
}

function gb(n: number) {
  return n >= 10 ? `${Math.round(n)} GB` : `${n.toFixed(1)} GB`;
}

function pct(p: Pull) {
  return p.total ? Math.min(100, Math.round((p.completed / p.total) * 100)) : 0;
}

export function Setup({ sizes }: { sizes: Size[] }) {
  const router = useRouter();
  const [s, setS] = useState<SetupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/setup", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setS((await r.json()) as SetupStatus);
  }, []);

  const act = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as SetupStatus & { error?: string };
      if (!r.ok) setError(d.error ?? `Setup answered ${r.status}.`);
      else setS(d);
      return r.ok;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // A pull or a sign-in in progress is followed; otherwise nothing is asked.
  const live = Boolean(s && (s.pulls.some((p) => !p.done) || s.kaggle.login?.running));
  useEffect(() => {
    if (!live) return;
    const t = setInterval(load, 1200);
    return () => clearInterval(t);
  }, [live, load]);

  // A pull that just finished becomes the model in use when none was chosen yet.
  const [chosenOnce, setChosenOnce] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!s) return;
    for (const p of s.pulls) {
      if (p.done && !p.error && !chosenOnce.has(p.tag) && !s.model.ready) {
        setChosenOnce((c) => new Set(c).add(p.tag));
        void act({ do: "choose", tag: p.tag });
      }
    }
  }, [s, chosenOnce, act]);

  if (!s) return <p className="su-wait">Looking at this machine…</p>;

  // Ollama's plain tag is its 4-bit build, so `qwen3.5:4b` and `qwen3.5:4b-q4_K_M` are one model.
  const pulled = (tag: string) => s.ollama.installed.find((m) => m.tag === tag || m.tag === `${tag}-q4_K_M`)?.tag;
  const modelOk = s.model.ready;
  const kaggleOk = s.kaggle.ok;
  const others = s.ollama.installed.filter((m) => !sizes.some((z) => pulled(z.tag) === m.tag) && !m.tag.includes("embedding"));
  const finish = async () => {
    if (await act({ do: "done" })) router.push("/");
  };

  return (
    <div className="su">
      {!s.python.ok && (
        <section className="su-ticket su-warn" aria-labelledby="su-py">
          <h2 id="su-py">The pipeline&apos;s Python is not installed</h2>
          <p>
            Every stage runs in <code>services/ingest/.venv</code>. Run the setup script from the repository&apos;s folder, then press
            Check again.
          </p>
          <pre>{"Windows:   ./setup.ps1\nmacOS/Linux: ./setup.sh"}</pre>
          <button type="button" className="fn-btn" onClick={() => void load()}>
            Check again
          </button>
        </section>
      )}

      {/* 1. The local model */}
      <section className={modelOk ? "su-ticket su-done" : "su-ticket"} aria-labelledby="su-1">
        <header className="su-head">
          <span className="su-n" aria-hidden="true">1</span>
          <div>
            <h2 id="su-1">A model on this machine</h2>
            <p>Every stage runs on Qwen3.5 through Ollama, free and offline. Bigger is better and slower; pick what your machine holds.</p>
          </div>
          <span className="su-stamp">{modelOk ? "Ready" : "To do"}</span>
        </header>

        {!s.ollama.running ? (
          <div className="su-block">
            <p>
              <strong>Ollama is not running</strong> at <code>{s.ollama.host}</code>. Install it from{" "}
              <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
                ollama.com/download
              </a>{" "}
              and start it; it runs in the background from then on.
            </p>
            <button type="button" className="fn-btn" onClick={() => void load()}>
              Check again
            </button>
          </div>
        ) : (
          <>
            <p className="su-meta">
              Ollama {s.ollama.version} · in use: <code>{s.model.chosen}</code>
              {!modelOk && " (not pulled yet)"}
            </p>
            <ul className="su-sizes" aria-label="Qwen3.5 sizes">
              {sizes.map((z) => {
                const pull = s.pulls.find((p) => p.tag === z.tag);
                const pulling = pull && !pull.done;
                const local = pulled(z.tag);
                const inUse = Boolean(local) && s.model.chosen === local;
                return (
                  <li key={z.tag} className={inUse ? "su-size su-inuse" : "su-size"}>
                    <div className="su-params">{z.params}</div>
                    <div className="su-about">
                      <p className="su-fits">
                        {gb(z.gb)} download · {z.fits}
                        {z.recommended && <span className="su-rec">recommended</span>}
                      </p>
                      <p className="su-note">{z.note}</p>
                      {pulling && (
                        <div className="su-bar" role="progressbar" aria-valuenow={pct(pull)} aria-valuemin={0} aria-valuemax={100} aria-label={`Pulling ${z.tag}`}>
                          <span style={{ width: `${pct(pull)}%` }} />
                          <em>
                            {pull.total ? `${pct(pull)}% of ${gb(pull.total / 1e9)}` : pull.status}
                          </em>
                        </div>
                      )}
                      {pull?.error && <p className="su-err">The pull failed: {pull.error}</p>}
                    </div>
                    <div className="su-act">
                      {inUse ? (
                        <span className="su-stamp su-stamp-small">In use</span>
                      ) : local ? (
                        <button type="button" className="fn-btn" disabled={busy} onClick={() => void act({ do: "choose", tag: local })}>
                          Use this
                        </button>
                      ) : (
                        <button type="button" className={z.recommended ? "fn-btn fn-btn-main" : "fn-btn"} disabled={busy || Boolean(pulling)} onClick={() => void act({ do: "pull", tag: z.tag })}>
                          {pulling ? "Pulling…" : "Download"}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            {others.length > 0 && (
              <p className="su-meta">
                Also on this machine:{" "}
                {others.map((m, i) => (
                  <span key={m.tag}>
                    {i > 0 && ", "}
                    {s.model.chosen === m.tag ? (
                      <strong>{m.tag} (in use)</strong>
                    ) : (
                      <button type="button" className="su-link" disabled={busy} onClick={() => void act({ do: "choose", tag: m.tag })}>
                        use {m.tag}
                      </button>
                    )}
                  </span>
                ))}
              </p>
            )}
          </>
        )}
      </section>

      {/* 2. Kaggle */}
      <section className={kaggleOk ? "su-ticket su-done" : "su-ticket"} aria-labelledby="su-2">
        <header className="su-head">
          <span className="su-n" aria-hidden="true">2</span>
          <div>
            <h2 id="su-2">Kaggle, to convert PDFs and recordings</h2>
            <p>
              Conversion runs on Kaggle&apos;s free GPUs (about 30 hours a week). You sign in on Kaggle&apos;s own page; there is no key to
              copy.
            </p>
          </div>
          <span className="su-stamp">{kaggleOk ? "Connected" : "To do"}</span>
        </header>
        {kaggleOk ? (
          <p className="su-meta">
            Signed in as <strong>{s.kaggle.user}</strong>
            {s.kaggle.gpu && <> · GPU: {s.kaggle.gpu}</>}
          </p>
        ) : s.kaggle.login?.running ? (
          <div className="su-block">
            {s.kaggle.login.url ? (
              <>
                <p>
                  <strong>Sign in on Kaggle&apos;s page and allow access.</strong> It may have opened in your browser already; if not,
                  open it here. This page notices by itself when you are done.
                </p>
                <a className="fn-btn fn-btn-main" href={s.kaggle.login.url} target="_blank" rel="noreferrer">
                  Open Kaggle&apos;s sign-in
                </a>
              </>
            ) : (
              <p>Asking Kaggle for a sign-in page…</p>
            )}
          </div>
        ) : (
          <div className="su-block">
            <ol className="su-steps">
              <li>
                Have a Kaggle account (
                <a href="https://www.kaggle.com/account/login?phase=startRegisterTab" target="_blank" rel="noreferrer">
                  free
                </a>
                ) with your phone verified in{" "}
                <a href="https://www.kaggle.com/settings" target="_blank" rel="noreferrer">
                  Settings
                </a>
                : Kaggle lends a GPU only to verified accounts.
              </li>
              <li>Press Sign in to Kaggle and approve on the page that opens.</li>
            </ol>
            {s.kaggle.login && !s.kaggle.login.ok && s.kaggle.login.output && (
              <details className="su-err">
                <summary>The last sign-in did not finish</summary>
                <pre>{s.kaggle.login.output.trim().slice(-1200)}</pre>
              </details>
            )}
            <button type="button" className="fn-btn fn-btn-main" disabled={busy || !s.python.ok} onClick={() => void act({ do: "kaggle" })}>
              Sign in to Kaggle
            </button>
          </div>
        )}
      </section>

      {/* 3. Claude Code, optional */}
      <section className={s.claude.ok ? "su-ticket su-done" : "su-ticket su-optional"} aria-labelledby="su-3">
        <header className="su-head">
          <span className="su-n" aria-hidden="true">3</span>
          <div>
            <h2 id="su-3">Claude Code, if you have it</h2>
            <p>
              Optional. Some stages are written for Claude (the classroom, animated stories, the judges in the Sandbox). With{" "}
              <a href="https://claude.com/claude-code" target="_blank" rel="noreferrer">
                Claude Code
              </a>{" "}
              signed in they use your subscription; no API key either way.
            </p>
          </div>
          <span className="su-stamp">{s.claude.ok ? "Found" : "Optional"}</span>
        </header>
        <label className="su-check">
          <input type="checkbox" checked={s.claude.fallback} disabled={busy} onChange={(e) => void act({ do: "fallback", on: e.target.checked })} />
          <span>
            When Claude Code is not here, run those stages on the local model instead.{" "}
            <em>{s.claude.ok ? "Claude Code is here, so this does not apply now." : "Slower and plainer, but nothing stops."}</em>
          </span>
        </label>
      </section>

      {error && (
        <p className="su-err" role="alert">
          {error}
        </p>
      )}

      <footer className="su-foot">
        <button type="button" className="fn-btn fn-btn-main" disabled={busy || !modelOk} onClick={() => void finish()}>
          {kaggleOk ? "Done: go to Sources" : "Go to Sources"}
        </button>
        {!modelOk && <span>Download a model first; every stage needs one.</span>}
        {modelOk && !kaggleOk && <span>Without Kaggle you can still add text, Markdown, sites and repositories; PDFs and recordings wait for it.</span>}
      </footer>
    </div>
  );
}
