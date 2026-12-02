import type { InvokeChannel, IpcInvokeMap, StorietteApi } from './ipc'
import { STORIETTE_API_METHODS } from './ipc'

/**
 * 编译期契约测试：由 `npm run typecheck` 执行。
 * 若 `StorietteApi`、`IpcInvokeMap` 与通道表发生漂移，这里会直接编译失败。
 */
type Assert<T extends true> = T
type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

type MissingApiMethods = Exclude<keyof StorietteApi, (typeof STORIETTE_API_METHODS)[number]>
type ExtraApiMethods = Exclude<(typeof STORIETTE_API_METHODS)[number], keyof StorietteApi>
type MissingInvokeEntries = Exclude<InvokeChannel, keyof IpcInvokeMap>
type ExtraInvokeEntries = Exclude<keyof IpcInvokeMap, InvokeChannel>

export type ApiMethodsAreExhaustive = Assert<Equals<MissingApiMethods, never>>
export type ApiMethodsHaveNoExtras = Assert<Equals<ExtraApiMethods, never>>
export type InvokeMapCoversAllChannels = Assert<Equals<MissingInvokeEntries, never>>
export type InvokeMapHasNoExtraChannels = Assert<Equals<ExtraInvokeEntries, never>>
