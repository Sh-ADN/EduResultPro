// Tracks active local input debounces and in-flight IndexedDB writes so PWA reloads never interrupt saving.
let activeLocalSaveCount = 0;
const activeDebounceKeys = new Set<string>();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function setPendingDebounce(key: string, active: boolean): void {
  const hadKey = activeDebounceKeys.has(key);
  if (active && !hadKey) {
    activeDebounceKeys.add(key);
    notifyListeners();
  } else if (!active && hadKey) {
    activeDebounceKeys.delete(key);
    notifyListeners();
  }
}

export function beginLocalSave(): () => void {
  activeLocalSaveCount += 1;
  notifyListeners();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    activeLocalSaveCount = Math.max(0, activeLocalSaveCount - 1);
    notifyListeners();
  };
}

export function hasPendingLocalSaves(): boolean {
  return activeLocalSaveCount > 0 || activeDebounceKeys.size > 0;
}

export function subscribePendingLocalSaves(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
