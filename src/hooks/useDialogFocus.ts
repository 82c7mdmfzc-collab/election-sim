import { useEffect, useRef, type RefObject } from 'react';
import { useAndroidBack } from './useAndroidBack';

const openDialogs: HTMLElement[] = [];
const focusableSelector = 'button, [href], input, select, textarea, [tabindex]';

function focusableElements(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(focusableSelector))
    .filter((element) => element.tabIndex >= 0 && !element.matches(':disabled, [aria-disabled="true"]')
      && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden');
}

/** Keep keyboard input in the top dialog, then return focus to its trigger. */
export function useDialogFocus(panelRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useAndroidBack(onClose);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const trigger = (document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement) ? document.activeElement : null;
    openDialogs.push(panel);
    const isTop = () => openDialogs[openDialogs.length - 1] === panel;
    const focusFirst = () => (focusableElements(panel)[0] ?? panel).focus({ preventScroll: true });
    focusFirst();

    function onKey(event: KeyboardEvent) {
      if (!isTop()) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current();
      } else if (event.key === 'Tab') {
        const elements = focusableElements(panel!);
        const first = elements[0] ?? panel!;
        const last = elements[elements.length - 1] ?? panel!;
        if (!panel!.contains(document.activeElement) || document.activeElement === panel
          || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    }

    function onFocus(event: FocusEvent) {
      if (isTop() && !panel!.contains(event.target as Node)) focusFirst();
    }

    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus, true);
    return () => {
      const wasTop = isTop();
      openDialogs.splice(openDialogs.indexOf(panel), 1);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus, true);
      if (wasTop && trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [panelRef]);
}
