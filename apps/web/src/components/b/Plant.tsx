/**
 * A source as a plant (`plant` in `lib/generative.ts`): a branch for each chapter, a twig for each
 * unit, lit where the unit was sat with, a leaf where something from it was kept. Drawn small, at
 * the head of the source's row in the programme guide; the title says what it counts.
 */
import { plant, type PlantUnit } from "@/lib/generative";

export function Plant({ growth, size = 40 }: { growth: PlantUnit[][]; size?: number }) {
  const units = growth.flat();
  if (!units.length) return <span className="fb-plant fb-plant-none" style={{ width: size, height: size }} aria-hidden="true" />;
  const p = plant(growth);
  const [x0, y0, x1, y1] = p.box;
  const pad = 2;
  const sat = units.filter((u) => u.sat).length;
  const kept = units.filter((u) => u.kept).length;
  const label = `${units.length} unit${units.length === 1 ? "" : "s"} in ${growth.length} chapter${growth.length === 1 ? "" : "s"}; ${sat} sat with, ${kept} with something kept`;
  return (
    <svg
      className="fb-plant"
      width={size}
      height={size}
      viewBox={`${x0 - pad} ${y0 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`}
      preserveAspectRatio="xMidYMax meet"
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      {p.strokes.map((s, i) => (
        <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} className={`d${s.depth}${s.lit ? " lit" : ""}`} />
      ))}
      {p.leaves.map((l, i) => (
        <circle key={i} cx={l.x} cy={l.y} r={1.6} className="leaf" />
      ))}
    </svg>
  );
}
