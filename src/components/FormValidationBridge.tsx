"use client";

import { useEffect } from "react";

/**
 * Synchronizes native CSS `:user-invalid` validation state with `aria-invalid`
 * and `aria-describedby` (via `data-error`), announces errors through a single
 * polite live region, and provides a WeakMap interaction fallback where `:user-invalid`
 * is unavailable.
 */
export function FormValidationBridge() {
  useEffect(() => {
    const supportsUserInvalid =
      typeof CSS !== "undefined" && CSS.supports("selector(:user-invalid)");

    const announcer = document.createElement("div");
    announcer.setAttribute("aria-live", "polite");
    announcer.classList.add("visually-hidden");
    document.body.append(announcer);

    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    let announcedField: Element | null = null;

    const linkError = (el: HTMLElement, shown: boolean) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
      else el.removeAttribute("aria-describedby");
    };

    const spokenText = (node: Element) => {
      const copy = node.cloneNode(true) as Element;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
        n.replaceWith(`${n.getAttribute("aria-label")}: `);
      });
      return (copy.textContent || "").replace(/\s+/g, " ").trim();
    };

    const announceError = (el: HTMLElement) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const errorEl = document.getElementById(errorId);
      if (!errorEl) return;
      const inputEl = el as HTMLInputElement;
      const labelText = inputEl.labels?.[0]
        ? `${spokenText(inputEl.labels[0])}: `
        : "";
      if (announceTimer) clearTimeout(announceTimer);
      announcer.textContent = "";
      announcedField = el;
      announceTimer = setTimeout(() => {
        announcer.textContent = labelText + spokenText(errorEl);
      }, 500);
    };

    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    const dirtyState = new WeakMap<
      Element,
      { hasInteracted: boolean; hasBlurred: boolean }
    >();

    const isFieldInvalid = (el: HTMLElement): boolean => {
      if (supportsUserInvalid) {
        return el.matches(":user-invalid");
      }
      const state = dirtyState.get(el);
      if (!state?.hasInteracted || !state.hasBlurred) return false;
      const validatable = el as HTMLInputElement;
      return typeof validatable.validity !== "undefined" && !validatable.validity.valid;
    };

    const syncAria = (target: EventTarget | null, announce = false) => {
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, select, textarea")) return;

      const invalid = isFieldInvalid(target);
      if (!supportsUserInvalid) {
        const state = dirtyState.get(target);
        const committed = Boolean(state?.hasInteracted && state?.hasBlurred);
        target.classList.toggle("user-invalid-fallback", committed && invalid);
      }

      if (invalid) {
        if (announce && !announced.has(target)) {
          announceError(target);
          announced.add(target);
        }
        target.setAttribute("aria-invalid", "true");
        linkError(target, true);
        flagged.add(target);
      } else if (flagged.has(target) || target.getAttribute("aria-invalid") !== "true") {
        target.setAttribute("aria-invalid", "false");
        linkError(target, false);
        flagged.delete(target);
        announced.delete(target);
        if (announcedField === target) {
          if (announceTimer) clearTimeout(announceTimer);
          announcer.textContent = "";
        }
      }
    };

    // Initialize existing fields to aria-invalid="false"
    document
      .querySelectorAll<HTMLElement>("input, select, textarea")
      .forEach((el) => {
        if (!el.hasAttribute("aria-invalid")) {
          el.setAttribute("aria-invalid", "false");
        }
      });

    const onBlur = (e: FocusEvent) => {
      if (!supportsUserInvalid && e.target instanceof HTMLElement) {
        const s = dirtyState.get(e.target) ?? {
          hasInteracted: false,
          hasBlurred: false,
        };
        s.hasBlurred = true;
        dirtyState.set(e.target, s);
      }
      syncAria(e.target, true);
    };

    const onInput = (e: Event) => {
      if (!supportsUserInvalid && e.target instanceof HTMLElement) {
        const s = dirtyState.get(e.target) ?? {
          hasInteracted: false,
          hasBlurred: false,
        };
        s.hasInteracted = true;
        dirtyState.set(e.target, s);
      }
      if (e.target instanceof HTMLElement && e.target.hasAttribute("aria-invalid")) {
        syncAria(e.target);
      }
    };

    const onChange = (e: Event) => {
      if (!supportsUserInvalid && e.target instanceof HTMLElement) {
        const s = dirtyState.get(e.target) ?? {
          hasInteracted: false,
          hasBlurred: false,
        };
        s.hasInteracted = true;
        dirtyState.set(e.target, s);
      }
      syncAria(e.target, true);
    };

    const onInvalid = (e: Event) => {
      if (e.target instanceof HTMLElement) {
        announced.add(e.target);
        if (!supportsUserInvalid) {
          dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        }
        syncAria(e.target);
      }
    };

    const onReset = (e: Event) => {
      const form = e.target;
      if (form instanceof HTMLFormElement) {
        setTimeout(() => {
          Array.from(form.elements).forEach((el) => {
            dirtyState.delete(el);
            el.classList.remove("user-invalid-fallback");
            syncAria(el);
          });
        });
      }
    };

    document.addEventListener("blur", onBlur, true);
    document.addEventListener("input", onInput);
    document.addEventListener("change", onChange, true);
    document.addEventListener("invalid", onInvalid, true);
    document.addEventListener("reset", onReset, true);

    return () => {
      if (announceTimer) clearTimeout(announceTimer);
      document.removeEventListener("blur", onBlur, true);
      document.removeEventListener("input", onInput);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("invalid", onInvalid, true);
      document.removeEventListener("reset", onReset, true);
      announcer.remove();
    };
  }, []);

  return null;
}
