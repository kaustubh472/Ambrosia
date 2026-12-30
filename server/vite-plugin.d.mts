import type { Plugin } from 'vite'
export declare function sharedRoomPlugin(): Plugin
export declare function printShareLinks(port?: number): string
export declare function handleRoomApi(pathname: string, body?: unknown): [number, unknown] | null