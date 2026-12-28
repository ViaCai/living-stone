// Living Stone 自有品牌与外链。上游品牌信息一律不在此处出现。
export const LS_BRAND = {
  name: "Living Stone",
  repo: "https://github.com/ViaCai/living-stone",
  upstream: "https://github.com/swayinfo/elton-reader",
  issues: "https://github.com/ViaCai/living-stone/issues",
  changelog: "https://github.com/ViaCai/living-stone/releases",
  guide: "https://github.com/ViaCai/living-stone#readme",
  license: "https://github.com/ViaCai/living-stone/blob/main/LICENSE",
  qqGroup: "1128049033",
};

// 上游界面文案里残留的旧产品名统一接管为 Living Stone。
// 只处理用户可见文案；内部标识（VIEW_TYPE / obsidian://elton-reader / 存储键）、
// 第三方服务 Elton AI 以及上游版权署名均保持不变。
export function lsBrandText(s) {
  if (typeof s !== "string") return s;
  return s.replace(/Elton Reader/g, LS_BRAND.name).replace(/Book Reader/g, LS_BRAND.name);
}
