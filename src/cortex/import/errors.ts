export class ImportError extends Error {
  constructor(
    public code: 'SRC_MISSING' | 'DEST_INSIDE_SRC' | 'SRC_INSIDE_DEST' | 'SAME_FOLDER' | 'DEST_NOT_EMPTY' | 'ALREADY_IMPORTED' | 'SOURCE_MISMATCH' | 'NOT_A_LIBRARY',
    message: string,
  ) {
    super(message)
    this.name = 'ImportError'
  }
}
