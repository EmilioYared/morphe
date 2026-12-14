import { redirect } from "next/navigation";

/** Notes live in the Graph area now. */
export default function NotesPage() {
  redirect("/graph?view=notes");
}
