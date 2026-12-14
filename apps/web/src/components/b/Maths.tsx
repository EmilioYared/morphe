import katex from "katex";

/** Prose that may carry `**emphasis**` and `` `code` ``, kept as emphasis and code; nothing else is read as markup. */
export function Said({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) =>
        /^\*\*[^*]+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : /^`[^`]+`$/.test(p) ? <code key={i}>{p.slice(1, -1)}</code> : <span key={i}>{p}</span>,
      )}
    </>
  );
}

/** Text with `$…$` and `$$…$$` set by KaTeX, and the prose between them read as `Said` reads it. */
export function Maths({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\$\$[^$]+\$\$|\$[^$]+\$)/g).map((p, i) => {
        const display = /^\$\$[^$]+\$\$$/.test(p);
        if (display || /^\$[^$]+\$$/.test(p)) {
          const tex = display ? p.slice(2, -2) : p.slice(1, -1);
          return (
            <span
              key={i}
              className={display ? "fb-tex-display" : undefined}
              dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false, displayMode: display }) }}
            />
          );
        }
        return (
          <span key={i}>
            <Said text={p} />
          </span>
        );
      })}
    </>
  );
}
