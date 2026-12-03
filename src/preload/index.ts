import { contextBridge, ipcRenderer } from 'electron'
import { createStorietteApi, type PreloadBridge } from './api'

/**
 * preload 唯一出口（spec §6.2 / §6.4）。
 *
 * 只注入白名单 `window.storiette`；`ipcRenderer`、通道名与任意发送能力
 * 都留在本文档作用域，不进入渲染进程。
 */
const bridge: PreloadBridge = {
  invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  on: (channel, listener) => {
    ipcRenderer.on(channel, listener)
  },
  removeListener: (channel, listener) => {
    ipcRenderer.removeListener(channel, listener)
  },
}

contextBridge.exposeInMainWorld('storiette', createStorietteApi(bridge))
