import type { SavedTasks, TaskCacheStore } from './taskRepository';

const NOTES = 'notes';
const META = 'meta';

/** IndexedDB may report a failure without saying why. */
const failure = (error: DOMException | null) => error ?? new Error('IndexedDB failed');

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(failure(request.error));
  });

const finished = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(failure(transaction.error));
    transaction.onabort = () => reject(failure(transaction.error));
  });

/**
 * The tasks of each note kept on this device between sessions, in IndexedDB: not part of the vault, so sync never
 * copies them to other devices. What another version of the plugin kept is dropped, since it may read tasks
 * differently.
 */
export class IndexedDbTaskCache implements TaskCacheStore {
  private database: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly name: string,
    private readonly version: string,
  ) {}

  async load(): Promise<SavedTasks[]> {
    const database = await this.open();
    const transaction = database.transaction([NOTES, META], 'readwrite');
    const meta = transaction.objectStore(META);
    const notes = transaction.objectStore(NOTES);
    let saved: SavedTasks[] = [];
    if ((await done(meta.get('version'))) === this.version) {
      saved = (await done(notes.getAll())) as SavedTasks[];
    } else {
      notes.clear();
      meta.put(this.version, 'version');
    }
    await finished(transaction);
    return saved;
  }

  async save(changed: SavedTasks[], removed: string[]): Promise<void> {
    const database = await this.open();
    const transaction = database.transaction(NOTES, 'readwrite');
    const notes = transaction.objectStore(NOTES);
    for (const entry of changed) notes.put(entry);
    for (const path of removed) notes.delete(path);
    await finished(transaction);
  }

  close(): void {
    void this.database?.then((database) => database.close());
    this.database = null;
  }

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise((resolve, reject) => {
      const request = window.indexedDB.open(this.name, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(NOTES, { keyPath: 'path' });
        request.result.createObjectStore(META);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(failure(request.error));
    });
    return this.database;
  }
}
