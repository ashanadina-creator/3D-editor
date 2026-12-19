import { useSyncExternalStore } from 'react';

export type DataBlockType = 'image' | 'material' | 'texture' | 'mesh' | 'nodeGroup';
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

function emit() { listeners.forEach((listener) => listener()); }
function queuePersist(snapshot: DataBlock[]) {
  writeQueue = writeQueue.then(() => persistAll(snapshot)).catch((error) => {
    console.warn('Data-block save failed:', error);
  });
  return writeQueue;
}
function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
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
  const images = all.filter((block) => block.type === 'image').map((block) => ({
    id: block.id, name: block.name,
    dataUrl: String((block.data as { dataUrl?: string }).dataUrl || ''),
    width: Number((block.data as { width?: number }).width || 1024),
    height: Number((block.data as { height?: number }).height || 1024),
  }));
  const setImages = (update: ImageDataBlock[] | ((current: ImageDataBlock[]) => ImageDataBlock[])) => {
    const current = blocks.filter((block) => block.type === 'image').map((block) => ({
      id: block.id, name: block.name,
      dataUrl: String((block.data as { dataUrl?: string }).dataUrl || ''),
      width: Number((block.data as { width?: number }).width || 1024),
      height: Number((block.data as { height?: number }).height || 1024),
    }));
    const nextImages = typeof update === 'function' ? update(current) : update;
    const now = Date.now();
    const retained = blocks.filter((block) => block.type !== 'image');
    const next = nextImages.map((item) => {
      const previous = blocks.find((block) => block.id === item.id);
      return { id: item.id, name: item.name, type: 'image' as const, data: { dataUrl: item.dataUrl, width: item.width, height: item.height }, createdAt: previous?.createdAt ?? now, updatedAt: now };
    });
    blocks = [...retained, ...next];
    emit();
    void queuePersist(blocks);
  };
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
