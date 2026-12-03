// 装配冒烟 · DB 失败探针入口。
//
// 用 Electron 真机加载构建产物，但把 `dialog.showErrorBox` 换成空实现，
// 避免自动化探针弹出真实模态框；随后由 openDatabaseOrExit 调用 app.exit(1)。
// 父进程（run.mjs）断言退出码与「库路径未被重建」。
require('electron').dialog.showErrorBox = () => {}
require('../../out/main/index.js')
