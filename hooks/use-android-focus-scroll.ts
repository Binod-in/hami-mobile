import { useEffect, useRef, type RefObject } from "react";
import { Keyboard, Platform, ScrollView, useWindowDimensions, type EmitterSubscription, type NativeScrollEvent, type NativeSyntheticEvent, type View } from "react-native";

/**
 * Android focus-scroll for edge-to-edge screens.
 *
 * With edge-to-edge enabled, `adjustResize` no longer shrinks the window,
 * so a focused input inside a ScrollView can sit under the soft keyboard
 * (KeyboardAvoidingView alone only shrinks its own box — it never scrolls
 * to the focused field). This hook measures the focused field and the
 * ScrollView in window coordinates once the keyboard is fully shown and
 * scrolls exactly the covered overlap into view, with one follow-up pass
 * in case layout settles late. iOS keeps its native behavior.
 *
 * Usage: attach `scrollProps` to the ScrollView, wrap each field in a View
 * with its own ref, and call `ensureVisible(ref)` from the field's onFocus.
 */
export function useAndroidFocusScroll() {
  const scrollRef = useRef<ScrollView>(null);
  const offsetY = useRef(0);
  const pendingField = useRef<View | null>(null);
  const keyboardHeight = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const { height: windowHeight } = useWindowDimensions();

  const clearTimers = () => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  };

  const scrollOverlapIntoView = (attempt: number) => {
    const field = pendingField.current;
    const scroll = scrollRef.current;
    if (!field || !scroll) return;
    const measurer = scroll as unknown as {
      measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void;
    };
    field.measureInWindow((fieldX, fieldY, fieldW, fieldH) => {
      measurer.measureInWindow((scrollX, scrollY, scrollW, scrollH) => {
        void fieldX; void fieldW; void scrollX; void scrollW;
        // The KAV-shrunk box can undershoot the true keyboard top, so take
        // the larger of both overlaps — erring toward more scroll, which
        // always keeps the field visible.
        const overlapScrollView = fieldY + fieldH - (scrollY + scrollH) + 16;
        const overlapKeyboard = keyboardHeight.current > 0
          ? fieldY + fieldH - (windowHeight - keyboardHeight.current) + 16
          : 0;
        const overlap = Math.max(overlapScrollView, overlapKeyboard);
        if (overlap > 0) {
          scroll.scrollTo({ y: offsetY.current + overlap, animated: true });
          if (attempt < 4) {
            timers.current.push(setTimeout(() => scrollOverlapIntoView(attempt + 1), 380));
          }
        }
      });
    });
  };

  useEffect(() => {
    if (Platform.OS !== "android") return;
    let shownSub: EmitterSubscription | null = null;
    let hideSub: EmitterSubscription | null = null;
    // Scroll once the keyboard AND the KAV shrink have fully landed; the
    // follow-up passes converge if an early pass measured mid-animation.
    shownSub = Keyboard.addListener("keyboardDidShow", (event) => {
      keyboardHeight.current = event.endCoordinates.height;
      clearTimers();
      requestAnimationFrame(() => {
        requestAnimationFrame(() => scrollOverlapIntoView(0));
      });
    });
    hideSub = Keyboard.addListener("keyboardDidHide", () => {
      keyboardHeight.current = 0;
      offsetY.current = 0;
      pendingField.current = null;
      clearTimers();
    });
    return () => {
      shownSub?.remove();
      hideSub?.remove();
      clearTimers();
    };
  }, []);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offsetY.current = event.nativeEvent.contentOffset.y;
  };

  const ensureVisible = (fieldRef: RefObject<View | null>) => {
    if (Platform.OS !== "android") return;
    pendingField.current = fieldRef.current;
    // The keyboard may already be open (focus moved between fields while it
    // stayed up), in which case keyboardDidShow won't refire: scroll now too.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => scrollOverlapIntoView(0));
    });
  };

  return { scrollRef, onScroll, ensureVisible };
}
