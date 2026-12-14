import Lean
import Mathlib

/-!
Writes an index of Mathlib for retrieval before drafting: one JSON line a declaration, with
its name, kind, module, signature as Lean prints it, and the first line of its docstring.
Name and signature are what ranked best when TheoremGraph indexed Mathlib this way
(research/papers/12, p. 9); the docstring's first line stands in for its one-line slogan.

Run once per Mathlib version as `lake env lean --run MathlibIndex.lean <out.jsonl>`.
Instances, compiler helpers and tactic plumbing are left out; a signature that takes too long
to print is cut short rather than waited for.
-/

open Lean Meta

def plumbing (n : Name) : Bool :=
  let last := match n with
    | .str _ s => s
    | _ => ""
  (`Mathlib.Tactic).isPrefixOf n || (`Mathlib.Meta).isPrefixOf n || (`Mathlib.Util).isPrefixOf n ||
    last.startsWith "inst" || last.startsWith "_" || last == "rawCast"

def kindOf (env : Environment) (ci : ConstantInfo) : Option String :=
  match ci with
  | .thmInfo _ => some "theorem"
  | .defnInfo _ => some "def"
  | .inductInfo _ => some (if isStructure env ci.name then "structure" else "inductive")
  | _ => none

def strip (l : String) : String :=
  String.ofList ((l.toList.dropWhile Char.isWhitespace).reverse.dropWhile Char.isWhitespace).reverse

def firstLine (s : String) : String :=
  (((s.splitOn "\n").map strip).find? (· ≠ "")).getD ""

unsafe def main (args : List String) : IO UInt32 := do
  let some out := args.head? | IO.eprintln "usage: MathlibIndex <out.jsonl>"; return 1
  initSearchPath (← findSysroot)
  enableInitializersExecution
  let env ← importModules #[{ module := `Mathlib }] {} (trustLevel := 1024) (loadExts := true)
  let ctx : Core.Context := { fileName := "<index>", fileMap := default, maxHeartbeats := 50000 }
  let st : Core.State := { env }
  let h ← IO.FS.Handle.mk out .write
  let mut kept := 0
  for (n, ci) in env.constants.toList do
    let some idx := env.getModuleIdxFor? n | continue
    let mod := env.header.moduleNames[idx.toNat]!
    unless (`Mathlib).isPrefixOf mod do continue
    if n.isInternalDetail || plumbing n || isAuxRecursor env n || isNoConfusion env n then continue
    let some kind := kindOf env ci | continue
    let line? ← try (MetaM.run' do
        if ← isInstance n then return none
        let ty ← try (pure (toString (← withCurrHeartbeats (ppExpr ci.type)))) catch _ => pure ""
        let doc ← findDocString? env n
        return some (Json.mkObj [
          ("name", toJson n.toString), ("kind", toJson kind), ("module", toJson mod.toString),
          ("type", toJson (if ty.length > 400 then (ty.take 400).toString else ty)),
          ("doc", toJson (firstLine (doc.getD "")))]).compress).toIO' ctx st
      catch _ => pure none
    if let some line := line? then
      h.putStrLn line
      kept := kept + 1
  IO.eprintln s!"indexed {kept} declarations"
  return 0
