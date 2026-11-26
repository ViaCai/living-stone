// esbuild 打包时用它顶替 obsidian，便于在 Node 里跑逻辑
class TFile {}
class App {}
module.exports = { App, TFile, Plugin: class {}, ItemView: class {}, WorkspaceLeaf: class {} };
