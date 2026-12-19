/**
 * useKeyboardAvoid.ts
 *
 * Detecta cuando el teclado virtual aparece en móvil y hace scroll
 * para que el input enfocado quede visible por encima del teclado.
 *
 * Funciona usando la VisualViewport API (soportada en iOS 13+ y Android 5+).
 */
import { useEffect, useRef, useCallback } from 'react';

/**
 * Retorna una función `onFocus` que, al ser llamada, hace scroll
 * para que el elemento enfocado quede visible cuando el teclado aparece.
 *
 * Uso:
 *   const { onFocusScroll } = useKeyboardAvoid();
 *   <input onFocus={onFocusScroll} />
 */
export function useKeyboardAvoid() {
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onFocusScroll = useCallback((e: React.FocusEvent<HTMLElement>) => {
    const target = e.currentTarget;

    // Pequeño delay para que el teclado tenga tiempo de abrirse
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      target.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }, 300);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  return { onFocusScroll };
}

/**
 * Aplica una clase global `keyboard-open` al body cuando se detecta que el teclado virtual
 * está abierto, para ocultar barras inferiores y maximizar el espacio de búsqueda.
 */
export function initGlobalKeyboardAvoid() {
  if (typeof window === 'undefined') return;

  // Solo activar en dispositivos táctiles
  const isTouchDevice =
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches;

  if (!isTouchDevice) return;

  if (window.visualViewport) {
    let initialHeight = window.visualViewport.height;

    const clearKeyboardVars = () => {
      if (document.body.classList.contains('keyboard-open')) {
        document.body.classList.remove('keyboard-open');
      }
      document.documentElement.style.removeProperty('--visual-viewport-height');
      document.documentElement.style.removeProperty('--visual-viewport-offset-top');
    };

    const onResize = () => {
      if (!window.visualViewport) return;
      const currentHeight = window.visualViewport.height;
      const offsetTop = Math.max(0, Math.round(window.visualViewport.offsetTop || 0));
      const activeTag = document.activeElement?.tagName?.toLowerCase();
      const isInputFocused = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';

      // Cuando ningún input tiene el foco, la altura actual es la altura real sin teclado
      if (!isInputFocused) {
        initialHeight = Math.max(currentHeight, window.innerHeight * 0.85);
      }

      const baselineHeight = Math.max(initialHeight, window.innerHeight);
      const threshold = window.innerWidth > window.innerHeight ? 80 : 120;
      const isKeyboardOpen = isInputFocused && (baselineHeight - currentHeight > threshold);

      if (isKeyboardOpen) {
        if (!document.body.classList.contains('keyboard-open')) {
          document.body.classList.add('keyboard-open');
        }
        document.documentElement.style.setProperty('--visual-viewport-height', `${Math.round(currentHeight)}px`);
        document.documentElement.style.setProperty('--visual-viewport-offset-top', `${offsetTop}px`);
      } else {
        clearKeyboardVars();
      }
    };

    const onOrientationChange = () => {
      setTimeout(() => {
        if (window.visualViewport) {
          initialHeight = window.visualViewport.height;
        }
        onResize();
      }, 150);
    };

    window.visualViewport.addEventListener('resize', onResize);
    window.visualViewport.addEventListener('scroll', onResize);
    window.addEventListener('orientationchange', onOrientationChange);
    window.addEventListener('resize', onResize);

    const handleFocusIn = () => {
      setTimeout(onResize, 120);
      setTimeout(onResize, 320);
    };

    const handleFocusOut = () => {
      setTimeout(() => {
        const activeTag = document.activeElement?.tagName?.toLowerCase();
        const isInput = activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select';
        if (!isInput) {
          clearKeyboardVars();
          if (window.scrollY > 0 && document.body.hasAttribute('data-scroll-locked')) {
            window.scrollTo(0, 0);
          }
        }
      }, 120);
    };

    document.addEventListener('focusin', handleFocusIn, { passive: true });
    document.addEventListener('focusout', handleFocusOut, { passive: true });

    return () => {
      window.visualViewport?.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('scroll', onResize);
      window.removeEventListener('orientationchange', onOrientationChange);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
      clearKeyboardVars();
    };
  }
}
