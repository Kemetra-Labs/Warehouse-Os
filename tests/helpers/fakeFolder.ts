/** A folder of the File System Access API, held in memory: the parts the backup uses. */
export class FakeFolder {
  readonly kind = 'directory'
  readonly files = new Map<string, Blob>()
  readonly folders = new Map<string, FakeFolder>()
  permission: PermissionState = 'granted'
  /** What the person answers when asked. */
  answer: PermissionState = 'granted'
  /** Set to make the next writes fail, as a full or unplugged drive does. */
  broken: DOMException | null = null
  /** A name the drive refuses, alone. */
  refuses: string | null = null

  constructor(readonly name: string) {}

  queryPermission(): Promise<PermissionState> {
    return Promise.resolve(this.permission)
  }

  requestPermission(): Promise<PermissionState> {
    this.permission = this.answer
    return Promise.resolve(this.permission)
  }

  isSameEntry(other: unknown): Promise<boolean> {
    return Promise.resolve(other === this)
  }

  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FakeFolder> {
    const found = this.folders.get(name)
    if (found) return Promise.resolve(found)
    if (!options?.create) return Promise.reject(new DOMException('none', 'NotFoundError'))
    const made = new FakeFolder(name)
    this.folders.set(name, made)
    return Promise.resolve(made)
  }

  getFileHandle(name: string, options?: { create?: boolean }): Promise<unknown> {
    if (this.broken) return Promise.reject(this.broken)
    if (this.refuses !== null && name.includes(this.refuses)) {
      return Promise.reject(new TypeError('Name is not allowed.'))
    }
    if (!this.files.has(name)) {
      if (!options?.create) return Promise.reject(new DOMException('none', 'NotFoundError'))
      // As the browser does: the empty file is there before anything is written.
      this.files.set(name, new Blob([]))
    }
    return Promise.resolve(this.handle(name))
  }

  private handle(name: string) {
    return {
      kind: 'file',
      name,
      getFile: () => Promise.resolve(this.files.get(name)!),
      createWritable: () => {
        const parts: BlobPart[] = []
        return Promise.resolve({
          write: (data: BlobPart) => Promise.resolve(void parts.push(data)),
          close: () => Promise.resolve(void this.files.set(name, new Blob(parts))),
          abort: () => Promise.resolve(),
        })
      },
    }
  }

  async *entries(): AsyncGenerator<[string, unknown]> {
    await Promise.resolve()
    for (const [name, folder] of this.folders) yield [name, folder]
    for (const name of [...this.files.keys()]) yield [name, this.handle(name)]
  }

  /** As the real handle, for the code under test. */
  get asHandle(): FileSystemDirectoryHandle {
    return this as unknown as FileSystemDirectoryHandle
  }
}
