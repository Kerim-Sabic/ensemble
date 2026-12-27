// It comes with the updater (electron-updater) and brings no types.
declare module 'js-yaml' {
  export class Type { constructor(tag: string, o: { kind: 'scalar' | 'sequence' | 'mapping'; multi?: boolean }) }
  export const DEFAULT_SCHEMA: { extend(types: Type[]): unknown }
  export function loadAll(text: string, each: null, o?: { schema?: unknown }): unknown
}
