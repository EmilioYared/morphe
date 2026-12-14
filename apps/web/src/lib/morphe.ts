/**
 * What Morphe is for, on the page shown now. Morphe follows the reader on every page, one face for
 * the assistants: in a source's story or tutor he is the lesson assistant (questions about this
 * lesson, `assistant.py`), and everywhere else the Librarian. A page that has a lesson says so here
 * (`tellMorphe`), and says nothing more when it closes; Morphe listens. Other screens can give him
 * other work the same way.
 */

export const MORPHE_LESSON = "fb-morphe-lesson";

export interface Lesson {
  slug: string;
  unit: string;
  /** Which screen the lesson is on. */
  where: "story" | "tutor";
}

let current: Lesson | null = null;

/** The lesson on the page now, for a Morphe that appears after the page said it. */
export const currentLesson = () => current;

export function tellMorphe(lesson: Lesson | null) {
  current = lesson;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MORPHE_LESSON, { detail: lesson }));
}
