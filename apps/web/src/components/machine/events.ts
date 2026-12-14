/**
 * The machine's window events, by name. Kept apart from the components that answer them, so the
 * machine's frame, mounted on every page, can listen without bundling its tabs: they load when the
 * machine is first opened.
 */

/** Aims the next change at files: `window.dispatchEvent(new CustomEvent(AIM, { detail: paths }))`. */
export const AIM = "machine:aim";
/** Shows a file's place in the circuit. */
export const SHOW_CIRCUIT = "machine:circuit";
/** Starts pointing at a part of the page to see what made it. */
export const INSPECT = "machine:inspect";
/** Opens a Sandbox run in the machine. */
export const OPEN_RUN = "machine:open-run";
