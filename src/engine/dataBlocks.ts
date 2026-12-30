import React, { createContext, useContext, useSyncExternalStore } from 'react';

export type DataBlockType = 'image' | 'material' | 'texture' | 'mesh' | 'nodeGroup' | 'geometryNodes' | 'terrain' | 'tree';
export interface DataBlock<T = Record<string, unknown>> {
  id: string;
  name: string;
  type: DataBlockType;
  data: T;
  createdAt: number;
  updatedAt: number;
}
export interface ImageDataBlock {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

const DB_NAME = 'forma3d-data-blocks';
const STORE_NAME = 'blocks';
const LEGACY_IMAGE_KEY = 'uv-editor-image-datablocks';
type Listener = () => void;
let blocks: DataBlock[] = [];
let loaded = false;
let dbPromise: Promise<IDBDatabase> | null = null;
let writeQueue: Promise<void> = Promise.resolve();
const listeners = new Set<Listener>();

let persistTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPersistSnapshot: DataBlock[] | null = null;
let pendingPersistResolvers: Array<() => void> = [];

function emit() { listeners.forEach((listener) => listener()); }
function flushPersist() {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const snapshot = pendingPersistSnapshot;
  const resolvers = pendingPersistResolvers;
  pendingPersistSnapshot = null;
  pendingPersistResolvers = [];
  if (!snapshot) {
    resolvers.forEach((resolve) => resolve());
    return writeQueue;
  }
  writeQueue = writeQueue.then(() => persistAll(snapshot)).catch((error) => {
    console.warn('Data-block save failed:', error);
  }).finally(() => {
    resolvers.forEach((resolve) => resolve());
  });
  return writeQueue;
}
function queuePersist(snapshot: DataBlock[], immediate = false) {
  pendingPersistSnapshot = snapshot;
  if (immediate) return flushPersist();
  return new Promise<void>((resolve) => {
    pendingPersistResolvers.push(resolve);
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      void flushPersist();
    }, 250);
  });
}
function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      dbPromise = null;
      reject(new Error('Data-block IndexedDB open timed out'));
    }, 3000);
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      dbPromise = null;
      reject(request.error);
    };
    request.onblocked = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      dbPromise = null;
      reject(new Error('Data-block IndexedDB open blocked'));
    };
  });
  return dbPromise;
}
async function persistAll(next: DataBlock[]) {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    next.forEach((block) => store.put(block));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function initialize() {
  try {
    const db = await openDatabase();
    const saved = await new Promise<DataBlock[]>((resolve, reject) => {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error);
    });
    const pending = blocks;
    blocks = [...saved, ...pending.filter((item) => !saved.some((stored) => stored.id === item.id))];
    const legacy = JSON.parse(localStorage.getItem(LEGACY_IMAGE_KEY) || '[]') as Partial<ImageDataBlock>[];
    let migrated = false;
    legacy.forEach((item) => {
      if (!item?.id || !item.dataUrl || blocks.some((block) => block.id === item.id)) return;
      const now = Date.now();
      blocks.push({ id: item.id, name: item.name || 'Image', type: 'image', data: { dataUrl: item.dataUrl, width: item.width || 1024, height: item.height || 1024 }, createdAt: now, updatedAt: now });
      migrated = true;
    });
    if (migrated) await persistAll(blocks);
  } catch (error) {
    console.warn('Data-block storage could not be initialized:', error);
  } finally {
    loaded = true;
    emit();
  }
}
void initialize();

export interface DataBlockActions {
  upsert: <T>(input: { id: string; name: string; type: DataBlockType; data: T }) => Promise<DataBlock<T>>;
  remove: (id: string) => Promise<void>;
  get: <T = Record<string, unknown>>(id: string) => DataBlock<T> | undefined;
}
const DataBlockContext = createContext<DataBlockActions | null>(null);

export function DataBlockProvider({ children }: { children: React.ReactNode }) {
  const actions = React.useMemo<DataBlockActions>(() => ({
    upsert: upsertDataBlock,
    remove: deleteDataBlock,
    get: getDataBlock,
  }), []);
  return React.createElement(DataBlockContext.Provider, { value: actions }, children);
}

export function useDataBlockActions() {
  const actions = useContext(DataBlockContext);
  if (!actions) throw new Error('DataBlock hooks must be used inside DataBlockProvider.');
  return actions;
}

export function useDataBlock<T = Record<string, unknown>>(id: string) {
  const all = useDataBlocks();
  const actions = useDataBlockActions();
  const block = all.find((item) => item.id === id) as DataBlock<T> | undefined;
  return {
    block,
    update: (patch: { name?: string; type?: DataBlockType; data?: T }) => {
      if (!block) return Promise.resolve(undefined);
      return actions.upsert({ id, name: patch.name ?? block.name, type: patch.type ?? block.type, data: patch.data ?? block.data });
    },
    remove: () => actions.remove(id),
  };
}

export function DataBlockView<T = Record<string, unknown>>({
  id,
  children,
}: {
  id: string;
  children: (value: { block: DataBlock<T> | undefined; update: (patch: { name?: string; type?: DataBlockType; data?: T }) => Promise<DataBlock<T> | undefined>; remove: () => Promise<void> }) => React.ReactNode;
}) {
  return React.createElement(React.Fragment, null, children(useDataBlock<T>(id)));
}

export function DataBlockImage({
  id,
  children,
}: {
  id: string;
  children: (value: { block: ImageDataBlock | undefined; update: (patch: Partial<Omit<ImageDataBlock, 'id'>>) => Promise<unknown>; remove: () => Promise<void> }) => React.ReactNode;
}) {
  const value = useDataBlock<{ dataUrl: string; width: number; height: number }>(id);
  const block = value.block?.type === 'image' ? {
    id: value.block.id,
    name: value.block.name,
    dataUrl: value.block.data.dataUrl,
    width: value.block.data.width,
    height: value.block.data.height,
  } : undefined;
  return React.createElement(React.Fragment, null, children({
    block,
    update: (patch) => value.update({
      name: patch.name ?? block?.name ?? 'Image',
      data: {
        dataUrl: patch.dataUrl ?? block?.dataUrl ?? '',
        width: patch.width ?? block?.width ?? 1024,
        height: patch.height ?? block?.height ?? 1024,
      },
    }),
    remove: value.remove,
  }));
}

export function subscribeDataBlocks(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function getDataBlocksSnapshot() { return blocks; }
export async function replaceDataBlocks(next: DataBlock[]) { blocks = Array.isArray(next) ? next : []; emit(); await queuePersist(blocks); }
export function isDataBlockStoreReady() { return loaded; }
export function useDataBlocks() {
  return useSyncExternalStore(subscribeDataBlocks, getDataBlocksSnapshot, getDataBlocksSnapshot);
}
export function useImageDataBlocks(): [ImageDataBlock[], (update: ImageDataBlock[] | ((current: ImageDataBlock[]) => ImageDataBlock[])) => void] {
  const all = useDataBlocks();
  const images = React.useMemo(() => all.filter((block) => block.type === 'image').map((block) => ({
    id: block.id, name: block.name,
    dataUrl: String((block.data as { dataUrl?: string }).dataUrl || ''),
    width: Number((block.data as { width?: number }).width || 1024),
    height: Number((block.data as { height?: number }).height || 1024),
  })), [all]);
  const setImages = React.useCallback((update: ImageDataBlock[] | ((current: ImageDataBlock[]) => ImageDataBlock[])) => {
    const current = blocks.filter((block) => block.type === 'image').map((block) => ({
      id: block.id, name: block.name,
      dataUrl: String((block.data as { dataUrl?: string }).dataUrl || ''),
      width: Number((block.data as { width?: number }).width || 1024),
      height: Number((block.data as { height?: number }).height || 1024),
    }));
    const nextImages = typeof update === 'function' ? update(current) : update;
    if (nextImages === current) return;
    if (nextImages.length === current.length && nextImages.every((item, i) =>
      item.id === current[i].id &&
      item.name === current[i].name &&
      item.dataUrl === current[i].dataUrl &&
      item.width === current[i].width &&
      item.height === current[i].height
    )) return;
    const now = Date.now();
    const retained = blocks.filter((block) => block.type !== 'image');
    const next = nextImages.map((item) => {
      const previous = blocks.find((block) => block.id === item.id);
      return { id: item.id, name: item.name, type: 'image' as const, data: { dataUrl: item.dataUrl, width: item.width, height: item.height }, createdAt: previous?.createdAt ?? now, updatedAt: now };
    });
    blocks = [...retained, ...next];
    emit();
    void queuePersist(blocks);
  }, []);
  return [images, setImages];
}
export function getDataBlock<T = Record<string, unknown>>(id: string): DataBlock<T> | undefined {
  return blocks.find((block) => block.id === id) as DataBlock<T> | undefined;
}
export async function upsertDataBlock<T>(input: { id: string; name: string; type: DataBlockType; data: T }) {
  const now = Date.now();
  const previous = blocks.find((block) => block.id === input.id);
  const next = { ...input, createdAt: previous?.createdAt ?? now, updatedAt: now } as DataBlock<T>;
  blocks = [...blocks.filter((block) => block.id !== input.id), next as DataBlock];
  emit();
  await queuePersist(blocks);
  return next;
}
export async function deleteDataBlock(id: string) {
  blocks = blocks.filter((block) => block.id !== id);
  emit();
  await queuePersist(blocks);
}
export async function clearAndDeleteDataBlockDatabase(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const resolvers = pendingPersistResolvers;
  pendingPersistSnapshot = null;
  pendingPersistResolvers = [];
  resolvers.forEach((resolve) => resolve());

  blocks = [];
  emit();

  try {
    await writeQueue;
  } catch {
    // Ignore errors from previously queued writes before deleting the DB
  }

  const activeDbPromise = dbPromise;
  dbPromise = null;
  if (activeDbPromise) {
    try {
      const db = await activeDbPromise;
      db.close();
    } catch {
      // Ignore failed handle close
    }
  }

  try {
    localStorage.removeItem(LEGACY_IMAGE_KEY);
  } catch {
    // Ignore storage access errors
  }

  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 1500);
    try {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = finish;
    } catch {
      finish();
    }
  });
}
