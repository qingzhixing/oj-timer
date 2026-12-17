/* OJ Timer — 页面胶囊的样式与模板（common.js 之后加载，挂到 OJ.ContentUI）。 */
(function () {
  "use strict";

  var CSS = `
    :host {
      all: initial;
      --edge: #413f54;
      --edge-soft: #413f54;
      --face: #cbccd4;
      --face-hi: #cbccd4;
      --face-hover: #b8bccd;
      --face-press: #9a9fb4;
      --slot: #9a9fb4;
      --hi: #f2f2f2;
      --lo: #878fa5;
      --side: #878fa5;
      --recess-shadow: #696d88;
      --accent: #8a5cc4;
      --accent-dk: #5e3a8e;
      --bevel-raised: inset 0 2px 0 #adb0c4, inset 0 -4px 0 #878fa5;
      --bevel-sunken: inset 0 4px 0 #696d88;
      --frame: 2px solid var(--edge-soft);
      --frame-strong: 2px solid var(--edge);
    }
    * { box-sizing: border-box; }
    /* 侧面直接用背景色带画在 padding-box 内：宽度严格等于内框，不会像绝对定位伪元素那样溢出。 */
    .pill {
      position: relative;
      /* 固定五格宽（32*5 + 3*4 + 16px 内衬与边框）：任何状态都保留五个按钮，状态切换时胶囊不跳宽。 */
      width: 188px; max-width: 300px; padding: 0 0 4px;
      background: var(--side); border: var(--frame-strong);
      color: var(--edge); user-select: none; -webkit-user-select: none;
      cursor: grab;
      font: 12px/1.3 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
    }
    .pillFace {
      display: flex; flex-direction: column; align-items: stretch; gap: 4px; padding: 4px;
      background: var(--face); border: 2px solid var(--hi);
    }
    .pill:active { cursor: grabbing; }
    .screen {
      /* 时间独占第一行，按钮排到第二行，避免胶囊横向过长；点击时间打开本题记录。 */
      display: grid; place-items: center; width: 100%; min-width: 96px; height: 32px;
      padding: 0 8px; background: var(--slot); border: 2px solid var(--hi);
      box-shadow: var(--bevel-sunken); cursor: pointer;
    }
    .screen:hover { outline: 2px solid var(--edge); outline-offset: 0; }
    /* 按下只保留外描边，不改内部阴影（时间区不做按压凹凸特效）。 */
    .screen:active { outline: 2px solid #413f54; outline-offset: 0; }
    .screen:focus-visible { outline: 2px solid #413f54; outline-offset: 0; }
    .time {
      display: block; color: #fcfcfc; text-shadow: 0 2px 0 #3e3e3f;
      font: 600 16px/1.05 "OPPO Sans", "MiSans", "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
      font-variant-numeric: tabular-nums; letter-spacing: .01em; white-space: nowrap;
    }
    .pill.paused .time { color: #5f6274; text-shadow: none; }
    .pill.ac .time { color: #f0e6ff; }
    .pill.ac { border-color: var(--accent); }
    .pill.ac .screen { border-color: var(--accent); }
    .actions { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; width: 100%; }
    .ic {
      --tone-face: var(--slot);
      --tone-bevel: #adb0c4;
      --tone-side: var(--side);
      --tone-edge: var(--edge);
      --tone-text: #fcfcfc;
      --tone-shadow: #4d4d67;
      --tone-hover: #a4a9bd;
      position: relative; isolation: isolate;
      width: 100%; height: 32px; padding: 6px 0 10px;
      border: 0; border-radius: 0; background: transparent; box-shadow: none;
      color: var(--tone-text); cursor: pointer; display: grid; place-items: center; outline: none;
    }
    .ic::before {
      content: ""; position: absolute; inset: 0;
      background: var(--tone-side); border: 2px solid var(--tone-edge);
      z-index: -2; pointer-events: none;
    }
    .ic::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: var(--tone-face); border: 2px solid var(--tone-bevel);
      z-index: -1; pointer-events: none;
    }
    .ic:hover::after { background: var(--tone-hover); border-color: #f2f2f2; }
    .ic:active { padding: 10px 0 6px; background: transparent; box-shadow: none; }
    .ic:active::before { top: 4px; }
    .ic:active::after { inset: 6px 2px 2px; }
    /* 当前状态不可用的按钮保持按下态：侧面收起、icon 变暗，仍占满五格之一。 */
    .ic:disabled {
      padding: 10px 0 6px; cursor: default; color: #c6c9d6;
      background: transparent; box-shadow: none;
    }
    .ic:disabled::before { top: 4px; background: var(--side); border-color: var(--edge); }
    .ic:disabled::after { inset: 6px 2px 2px; background: #8d92a8; border-color: #b9bccb; }
    .ic:disabled svg { opacity: .9; filter: drop-shadow(0 1px 0 #5a5c72); }
    /* 键盘焦点保持深色外框，不改变立体结构。 */
    .ic:focus-visible { outline: 2px solid #413f54; outline-offset: -2px; }
    .ic svg {
      position: relative; z-index: 1; display: block;
      width: 20px; height: 20px; filter: drop-shadow(0 2px 0 var(--tone-shadow));
    }
    .ic[hidden] { display: none; }
    /* 气泡提示与确认框也与胶囊外框等宽（188px）且右缘对齐；包含块是 padding box（184px），right:-2px 到外框。 */
    .toast {
      position: absolute; right: -2px; bottom: 100%; margin-bottom: 9px;
      width: 188px; padding: 9px 13px 13px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35; overflow-wrap: anywhere;
      opacity: 0; transform: translateY(6px);
      transition: opacity .12s ease, transform .12s ease;
      pointer-events: none;
    }
    .toast::before,
    .confirm::before {
      content: ""; position: absolute; inset: 0;
      background: #878fa5; border: 2px solid #413f54;
      z-index: -2; pointer-events: none;
    }
    .toast::after,
    .confirm::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: #cbccd4; border: 2px solid #f2f2f2;
      z-index: -1; pointer-events: none;
    }
    .toast.show { opacity: 1; transform: translateY(0); }
    .confirm {
      position: absolute; right: -2px; bottom: 100%; margin-bottom: 9px;
      width: 188px; padding: 9px 13px 13px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35; overflow-wrap: anywhere;
    }
    .confirm[hidden] { display: none; }
    .confirmOps { display: flex; justify-content: flex-end; gap: 4px; margin-top: 5px; }
    .cbtn {
      --tone-face: var(--slot);
      --tone-bevel: #adb0c4;
      --tone-side: var(--side);
      --tone-edge: var(--edge);
      --tone-text: #fcfcfc;
      --tone-shadow: transparent;
      --tone-hover: #a4a9bd;
      position: relative; isolation: isolate;
      height: 28px; padding: 5px 8px 7px;
      border: 0; border-radius: 0; background: transparent; box-shadow: none;
      color: var(--tone-text); cursor: pointer; outline: none;
      font: 600 11px/1 "Microsoft YaHei", "Segoe UI", system-ui, sans-serif;
      text-shadow: 0 2px 0 var(--tone-shadow);
    }
    .cbtn::before {
      content: ""; position: absolute; inset: 0;
      background: var(--tone-side); border: 2px solid var(--tone-edge);
      z-index: -2; pointer-events: none;
    }
    .cbtn::after {
      content: ""; position: absolute; inset: 2px 2px 4px;
      background: var(--tone-face); border: 2px solid var(--tone-bevel);
      z-index: -1; pointer-events: none;
    }
    .cbtn:hover::after { background: var(--tone-hover); border-color: #f2f2f2; }
    .cbtn:active { padding: 7px 8px 5px; }
    .cbtn:active::before { top: 2px; }
    .cbtn:active::after { inset: 4px 2px 2px; }
    .cbtn:focus-visible { outline: 2px solid #413f54; outline-offset: -2px; }
    /* 动作色调：只切换变量，禁用态由上面的 .ic:disabled 规则压回中性灰。 */
    .ic.danger, .cbtn.danger {
      --tone-face: #c45151; --tone-bevel: #e38181; --tone-side: #8f3636;
      --tone-edge: #452c33; --tone-text: #f2f2f2; --tone-shadow: #592020; --tone-hover: #c45151;
    }
    .ic.success, .cbtn.success {
      --tone-face: #2e8b43; --tone-bevel: #55ad6b; --tone-side: #1e6a31;
      --tone-edge: #1b3424; --tone-text: #f2f2f2; --tone-shadow: #173a22; --tone-hover: #2e8b43;
    }
    .ic.blue, .cbtn.blue {
      --tone-face: #3f7fb5; --tone-bevel: #65a0d0; --tone-side: #2b5a84;
      --tone-edge: #283a4e; --tone-text: #f2f2f2; --tone-shadow: #1b3550; --tone-hover: #3f7fb5;
    }
    .ic.amber, .cbtn.amber {
      --tone-face: #b06b18; --tone-bevel: #cd8f3a; --tone-side: #7f4c0f;
      --tone-edge: #3d2f1e; --tone-text: #f2f2f2; --tone-shadow: #4d2c08; --tone-hover: #b06b18;
    }
    .ic.cyan, .cbtn.cyan {
      --tone-face: #2a7f8e; --tone-bevel: #4ea1ad; --tone-side: #1e5a64;
      --tone-edge: #1c3a40; --tone-text: #f2f2f2; --tone-shadow: #12343a; --tone-hover: #2a7f8e;
    }
    .ic.purple, .cbtn.purple {
      --tone-face: var(--accent); --tone-bevel: #b185db; --tone-side: #5e3a8e;
      --tone-edge: #382b4a; --tone-text: #f2f2f2; --tone-shadow: #3d2259; --tone-hover: var(--accent);
    }
    .ic.yellow, .cbtn.yellow {
      --tone-face: #d1aa2e; --tone-bevel: #e8cb55; --tone-side: #8a6c12;
      --tone-edge: #3f3520; --tone-text: #f2f2f2; --tone-shadow: #4d3a0a; --tone-hover: #d1aa2e;
    }
    /* 同题记录面板：绝对定位，与胶囊外框等宽（188px）且右缘对齐，不参与 host 尺寸，拖动钳制仍按胶囊本身计算。 */
    .recordsPanel {
      position: absolute; right: -2px; bottom: calc(100% + 6px);
      width: 188px; max-height: 220px; overflow: auto;
      display: flex; flex-direction: column; gap: 4px; padding: 8px 10px 10px;
      background: transparent; border: 0; box-shadow: none; isolation: isolate;
      color: #3f4152; font-size: 11px; line-height: 1.35;
      cursor: default; user-select: text; -webkit-user-select: text;
    }
    .recordsPanel[hidden] { display: none; }
    .recordsPanel.up { top: calc(100% + 6px); bottom: auto; }
    .recordsPanel::before {
      content: ""; position: absolute; inset: 0;
      background: #878fa5; border: 2px solid #413f54;
      z-index: -2; pointer-events: none;
    }
    .recordsPanel::after {
      content: ""; position: absolute; inset: 2px 2px 6px;
      background: #cbccd4; border: 2px solid #f2f2f2;
      z-index: -1; pointer-events: none;
    }
    .recordsHead { display: flex; flex-direction: column; gap: 2px; padding-bottom: 4px; border-bottom: 2px solid #b3b4bf; }
    .recordsTitle {
      font-size: 11px; font-weight: 700; color: #2f3040;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .recordsMeta { font-size: 9px; color: #5b5e72; font-variant-numeric: tabular-nums; }
    .recordsBest { font-size: 10px; font-weight: 600; color: #1f7a38; }
    .recordsList { display: flex; flex-direction: column; gap: 2px; }
    .recordsRow { display: flex; align-items: baseline; gap: 5px; font-variant-numeric: tabular-nums; }
    .recordsWhen {
      flex: 1 1 auto; min-width: 0; font-size: 10px; color: #5b5e72;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .recordsDur { flex: none; font-size: 10px; font-weight: 600; color: #2f3040; }
    .recordsRow.pb .recordsDur { color: #1f7a38; font-weight: 700; }
    .recordsEmpty { font-size: 10px; color: #5b5e72; }
    @media (prefers-reduced-motion: reduce) {
      .toast { transition: none; }
    }
  `;

  var HTML = [
    '<div class="pill running" id="pill">',
    '  <div class="pillFace">',
    '  <span class="screen" id="screen" role="button" tabindex="0" title="查看本题记录" aria-label="本题记录" data-i18n-title="查看本题记录" data-i18n-aria-label="本题记录" aria-expanded="false" aria-controls="records">',
    '    <span class="time" id="time">--:--</span>',
    '  </span>',
    '  <span class="actions">',
    '    <button class="ic" id="btnToggle" type="button" title="暂停" data-i18n-title="暂停"></button>',
    '    <button class="ic" id="btnCheck" type="button" title="立即检测一次" data-i18n-title="立即检测一次"></button>',
    '    <button class="ic" id="btnMark" type="button" title="手动标记 AC" data-i18n-title="手动标记 AC"></button>',
    '    <button class="ic" id="btnReset" type="button" title="重置计时" data-i18n-title="重置计时"></button>',
    '    <button class="ic" id="btnClear" type="button" title="取消本次计时" data-i18n-title="取消本次计时"></button>',
    '  </span>',
    '  </div>',
    '  <div class="toast" id="toast"></div>',
    '  <div class="confirm" id="confirm" hidden>',
    '    <div id="confirmText"></div>',
    '    <div class="confirmOps">',
    '      <button class="cbtn" id="confirmYes" type="button" data-i18n="确认">确认</button>',
    '      <button class="cbtn" id="confirmNo" type="button" data-i18n="取消">取消</button>',
    '    </div>',
    '  </div>',
    '  <div class="recordsPanel" id="records" role="region" aria-label="本题记录" data-i18n-aria-label="本题记录" hidden>',
    '    <div class="recordsHead" id="recordsHead"></div>',
    '    <div class="recordsList" id="recordsList"></div>',
    '  </div>',
    '</div>'
  ].join("");

  OJ.ContentUI = {
    CSS: CSS,
    HTML: HTML
  };
})();
