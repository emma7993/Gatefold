import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { PanResponder, Platform, StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

/** Where a row dragged `dy` px from index `from` lands, given each row's height. */
export function targetIndex(heights: number[], from: number, dy: number) {
  let to = from;
  let acc = 0;
  if (dy > 0) {
    for (let j = from + 1; j < heights.length; j++) {
      if (dy > acc + heights[j] / 2) {
        to = j;
        acc += heights[j];
      } else break;
    }
  } else if (dy < 0) {
    for (let j = from - 1; j >= 0; j--) {
      if (-dy > acc + heights[j] / 2) {
        to = j;
        acc += heights[j];
      } else break;
    }
  }
  return to;
}

export function moveItem<T>(list: T[], from: number, to: number) {
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}

type Props<T> = {
  items: T[];
  keyOf: (item: T) => string;
  renderItem: (item: T, index: number, handle: ReactNode, position: number) => ReactNode;
  onReorder: (next: T[]) => void;
  onDragChange?: (dragging: boolean) => void;
  gap?: number;
  handleLabel: string;
  upLabel: string;
  downLabel: string;
};

/**
 * Drag a row by its handle (≡) to reorder. Works with touch and mouse
 * (PanResponder); screen readers get "move up / move down" actions.
 */
export function ReorderList<T>({ items, keyOf, renderItem, onReorder, onDragChange, gap = 8, handleLabel, upLabel, downLabel }: Props<T>) {
  const heights = useRef<Record<string, number>>({});
  const [drag, setDrag] = useState<{ from: number; dy: number } | null>(null);
  const latest = useRef({ items, onReorder, onDragChange });
  latest.current = { items, onReorder, onDragChange };

  const hs = () => latest.current.items.map((it) => (heights.current[keyOf(it)] ?? 64) + gap);
  const to = drag ? targetIndex(hs(), drag.from, drag.dy) : -1;

  return (
    <View style={{ gap }}>
      {items.map((item, i) => {
        const key = keyOf(item);
        let shift = 0;
        if (drag && i !== drag.from) {
          const h = hs()[drag.from];
          if (drag.from < to && i > drag.from && i <= to) shift = -h;
          if (drag.from > to && i < drag.from && i >= to) shift = h;
        }
        const dragging = drag?.from === i;
        // Where this row will end up if dropped now (live rank numbers).
        const position = !drag ? i : dragging ? to : shift < 0 ? i - 1 : shift > 0 ? i + 1 : i;
        return (
          <View
            key={key}
            onLayout={(e) => (heights.current[key] = e.nativeEvent.layout.height)}
            style={[dragging ? styles.lifted : null, { transform: [{ translateY: dragging ? drag!.dy : shift }] }]}
          >
            {renderItem(
              item,
              i,
              <Handle
                index={i}
                label={handleLabel}
                upLabel={upLabel}
                downLabel={downLabel}
                onStart={() => {
                  setDrag({ from: i, dy: 0 });
                  latest.current.onDragChange?.(true);
                }}
                onMove={(dy) => setDrag((d) => (d ? { ...d, dy } : d))}
                onEnd={(dy) => {
                  const list = latest.current.items;
                  const dest = targetIndex(list.map((it) => (heights.current[keyOf(it)] ?? 64) + gap), i, dy);
                  setDrag(null);
                  latest.current.onDragChange?.(false);
                  if (dest !== i) latest.current.onReorder(moveItem(list, i, dest));
                }}
                onStep={(d) => {
                  const list = latest.current.items;
                  const dest = Math.max(0, Math.min(list.length - 1, i + d));
                  if (dest !== i) latest.current.onReorder(moveItem(list, i, dest));
                }}
              />,
              position,
            )}
          </View>
        );
      })}
    </View>
  );
}

function Handle({
  index,
  label,
  upLabel,
  downLabel,
  onStart,
  onMove,
  onEnd,
  onStep,
}: {
  index: number;
  label: string;
  upLabel: string;
  downLabel: string;
  onStart: () => void;
  onMove: (dy: number) => void;
  onEnd: (dy: number) => void;
  onStep: (d: -1 | 1) => void;
}) {
  const cb = useRef({ onStart, onMove, onEnd });
  cb.current = { onStart, onMove, onEnd };
  const ref = useRef<ComponentRef<typeof View>>(null);

  // Web: stop the page from scrolling while the finger drags the handle.
  useEffect(() => {
    if (Platform.OS === 'web' && ref.current) {
      const el = ref.current as unknown as HTMLElement;
      el.style.touchAction = 'none';
      el.style.cursor = 'grab';
    }
  }, []);

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => cb.current.onStart(),
        onPanResponderMove: (_e, g) => cb.current.onMove(g.dy),
        onPanResponderRelease: (_e, g) => cb.current.onEnd(g.dy),
        onPanResponderTerminate: (_e, g) => cb.current.onEnd(g.dy),
      }),
    [],
  );

  return (
    <View
      ref={ref}
      testID={`drag-${index}`}
      {...pan.panHandlers}
      style={styles.handle}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[
        { name: 'decrement', label: downLabel },
        { name: 'increment', label: upLabel },
      ]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? -1 : 1)}
    >
      <Ionicons name="reorder-three" size={24} color={colors.textMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  lifted: { zIndex: 10, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8, opacity: 0.95 },
});
