import obsidianmd from "eslint-plugin-obsidianmd";

// 与 Obsidian 官方审核使用同一套规则，提交前先本地自检
export default [
  {
    ignores: ["main.js", "node_modules/**", "tools/**", "esbuild.config.mjs", "eslint.config.mjs"],
  },
  ...obsidianmd.configs.recommended,
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
];
