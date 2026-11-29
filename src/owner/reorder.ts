import { useState, type DragEvent } from 'react';

export function move<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/**
 * Native drag-and-drop reordering. Items become draggable only while the
 * pointer is down on their handle, so text inside items stays selectable.
 */
export function useReorder(onMove: (from: number, to: number) => void) {
  const [armed, setArmed] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const reset = () => {
    setArmed(null);
    setDragging(null);
    setOver(null);
  };

  const item = (i: number) => ({
    draggable: armed === i,
    onDragStart: (e: DragEvent) => {
      setDragging(i);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));
    },
    onDragOver: (e: DragEvent) => {
      if (dragging === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (over !== i) setOver(i);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dragging !== null && dragging !== i) onMove(dragging, i);
      reset();
    },
    onDragEnd: reset,
    'data-dragging': dragging === i ? 'true' : undefined,
    'data-over': over === i && dragging !== null && dragging !== i ? (dragging < i ? 'after' : 'before') : undefined,
  });

  const handle = (i: number) => ({
    onPointerDown: () => setArmed(i),
    onPointerUp: () => {
      if (dragging === null) setArmed(null);
    },
  });

  return { item, handle };
}
