import Lean
import Formal

/-!
Writes every declaration of the `Formal` library as JSON on standard output: its
name, kind, type, docstring, where it is in its file, what it uses, and whether its
own proof or body contains `sorry`, and which axioms it rests on. Run as `lake env lean --run Export.lean`.

What a declaration uses is read from its elaborated term, so an edge is a fact
Lean established and not a guess. Uses outside `Formal` are kept when they come
from Mathlib, so the graph shows where it rests on Mathlib.
-/

open Lean Meta

def ours (env : Environment) (n : Name) : Option Name := do
  let idx ← env.getModuleIdxFor? n
  let m := env.header.moduleNames[idx.toNat]!
  if (`Formal).isPrefixOf m then some m else none

/-- A Mathlib declaration a reader would look up: not a tactic's or a meta program's
inner workings, not an instance or a parent-structure projection by its name. -/
def fromMathlib (env : Environment) (n : Name) : Bool :=
  let last := match n with
    | .str _ s => s
    | _ => ""
  let plumbing := (`Mathlib.Tactic).isPrefixOf n || (`Mathlib.Meta).isPrefixOf n ||
    last.startsWith "inst" || (match last.toList with
      | 't' :: 'o' :: c :: _ => c.isUpper
      | _ => false) ||
    last == "rawCast"
  match env.getModuleIdxFor? n with
  | some idx => (`Mathlib).isPrefixOf env.header.moduleNames[idx.toNat]! && !plumbing
  | none => false

/-- Names a reader would not call declarations: recursors, constructors' helpers,
compiler auxiliaries, instances. -/
def unlisted (env : Environment) (n : Name) : Bool :=
  n.isInternalDetail || isAuxRecursor env n || isNoConfusion env n ||
    (env.find? n |>.any fun
      | .ctorInfo _ | .recInfo _ => true
      | _ => false)

def kindOf (env : Environment) (ci : ConstantInfo) : String :=
  match ci with
  | .thmInfo _ => "theorem"
  | .defnInfo _ => "def"
  | .axiomInfo _ => "axiom"
  | .opaqueInfo _ => "opaque"
  | .inductInfo _ => if isStructure env ci.name then "structure" else "inductive"
  | _ => "other"

def declJson (ci : ConstantInfo) (m : Name) : MetaM Json := do
  let env ← getEnv
  let ty ← ppExpr ci.type
  let doc ← findDocString? env ci.name
  let range ← findDeclarationRanges? ci.name
  let used := ci.getUsedConstantsAsSet.toList
  let inner := used.filter (fun u => u != ci.name && (ours env u).isSome && !unlisted env u)
  -- What it takes from Mathlib, without the plumbing: no instances, no type classes,
  -- no structure projections such as `AddCommGroup.toAddGroup`.
  let outer ← used.filterM (fun u => do
    return fromMathlib env u && !unlisted env u && !(← isInstance u) &&
      !isClass env u && !env.isProjectionFn u)
  -- The statement as the infoview shows a goal: explicit hypotheses, then the conclusion.
  let (hyps, goal) ← forallTelescope ci.type fun xs body => do
    let mut hyps : Array String := #[]
    for x in xs do
      let ld ← x.fvarId!.getDecl
      if ld.binderInfo.isExplicit then
        hyps := hyps.push s!"{ld.userName.eraseMacroScopes} : {← ppExpr ld.type}"
    return (hyps, toString (← ppExpr body))
  -- Every axiom it rests on, at any depth. An admitted proof is the axiom `sorryAx`.
  let axioms ← collectAxioms ci.name
  let parent : Option Name :=
    if env.isProjectionFn ci.name then ci.name.getPrefix else none
  return Json.mkObj [
    ("name", toJson ci.name.toString),
    ("module", toJson m.toString),
    ("kind", toJson (kindOf env ci)),
    ("type", toJson (toString ty)),
    ("hyps", toJson hyps.toList),
    ("goal", toJson goal),
    ("doc", toJson doc),
    ("line", toJson (range.map (·.range.pos.line))),
    ("endLine", toJson (range.map (·.range.endPos.line))),
    ("field_of", toJson (parent.map (·.toString))),
    ("sorry", toJson (ci.value?.any (·.hasSorry) || ci.type.hasSorry)),
    ("axioms", toJson (axioms.toList.map (·.toString))),
    ("uses", toJson (inner.map (·.toString))),
    ("mathlib", toJson ((outer.map (·.toString)).take 40))
  ]

/-- `unsafe` only because running Mathlib's initializers is. -/
unsafe def main : IO UInt32 := do
  initSearchPath (← findSysroot)
  -- Mathlib's notations and instance tables live in environment extensions, which a
  -- program must ask for; without them `0 ≤ x` prints as `Real.instLE.le 0 x`.
  enableInitializersExecution
  let env ← importModules #[{ module := `Formal }] {} (trustLevel := 1024) (loadExts := true)
  let ctx : Core.Context := { fileName := "<export>", fileMap := default, maxHeartbeats := 0 }
  let st : Core.State := { env }
  let decls := env.constants.toList.filterMap fun (n, ci) =>
    match ours env n with
    | some m => if unlisted env n then none else some (ci, m)
    | none => none
  let (out, _) ← (MetaM.run' (decls.mapM fun (ci, m) => declJson ci m)).toIO ctx st
  IO.println (Json.mkObj [("decls", Json.arr out.toArray)]).compress
  return 0
