/**
 * The parts of a keyboard event that an input method editor (IME) changes.
 * React's synthetic event keeps the reliable flags on `nativeEvent`, while a
 * plain DOM event carries them directly.
 */
export interface ImeKeyEvent {
  isComposing?: boolean;
  key?: string;
  keyCode?: number;
  nativeEvent?: {isComposing?: boolean; keyCode?: number};
}

/**
 * True while a CJK (or other IME) composition is active. The "Process" key and
 * key code 229 are how browsers report a key that the IME is consuming, so they
 * count even when `isComposing` has already flipped back to false.
 */
export function isImeCompositionKey(event: ImeKeyEvent): boolean {
  return Boolean(
    event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.key === "Process" ||
      event.keyCode === 229 ||
      event.nativeEvent?.keyCode === 229,
  );
}

/**
 * Enter confirms an IME candidate before it reaches the page. Callers use this
 * to leave the key to the IME instead of submitting a search or navigating, and
 * deliberately do not cancel the event so candidate selection keeps working.
 */
export function shouldIgnoreEnter(event: ImeKeyEvent): boolean {
  return (event.key === "Enter" || event.key === "Process") &&
    isImeCompositionKey(event);
}
