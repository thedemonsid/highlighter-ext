/**
 * Element Highlighter Content Script
 *
 * Optimized: Only tracks mouse movement when Ctrl is pressed
 * All elements get colored borders when extension is active
 */

import { debounce, type DebouncedFunc } from "lodash-es";

interface ElementInfo {
  tagName: string;
  id: string;
  classNames: string[];
  dimensions: { width: number; height: number };
  position: { x: number; y: number };
  font: { family: string; size: string; weight: string; color: string };
  padding: string;
  margin: string;
  display: string;
  zIndex: string;
}

// Vibrant color palette for random selection
const COLOR_PALETTE = [
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#eab308",
  "#84cc16",
  "#22c55e",
  "#10b981",
  "#14b8a6",
  "#06b6d4",
  "#0ea5e9",
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#a855f7",
  "#d946ef",
  "#ec4899",
  "#f472b6",
  "#fb7185",
  "#667eea",
  "#764ba2",
];

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash = hash & hash;
  }
  return Math.abs(hash);
}

function getElementColor(element: Element): string {
  const identifier = [
    element.tagName,
    element.id,
    element.className,
    element.parentElement?.tagName || "",
    Array.from(element.parentElement?.children || []).indexOf(element),
  ].join("|");
  return COLOR_PALETTE[hashString(identifier) % COLOR_PALETTE.length];
}

class ElementHighlighter {
  private enabled = false;
  private ctrlPressed = false;
  private tooltip: HTMLElement | null = null;
  private overlay: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private mouseMoveHandler: ((e: MouseEvent) => void) | null = null;
  private debouncedHandler: DebouncedFunc<(e: MouseEvent) => void> | null =
    null;

  constructor() {
    this.init();
  }

  private init(): void {
    this.createStyleElement();
    this.createOverlay();
    this.createTooltip();
    this.bindEvents();
    this.loadState();
  }

  private createStyleElement(): void {
    this.styleElement = document.createElement("style");
    this.styleElement.id = "element-highlighter-styles";
    document.head.appendChild(this.styleElement);
  }

  private createOverlay(): void {
    this.overlay = document.createElement("div");
    this.overlay.id = "element-highlighter-overlay";
    this.overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      pointer-events: none;
      z-index: 2147483646;
      border: 2px solid #667eea;
      background: rgba(102, 126, 234, 0.1);
      opacity: 0;
      transition: opacity 0.1s ease;
    `;
    document.documentElement.appendChild(this.overlay);
  }

  private createTooltip(): void {
    this.tooltip = document.createElement("div");
    this.tooltip.id = "element-highlighter-tooltip";
    this.tooltip.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      z-index: 2147483647;
      pointer-events: none;
      background: #0a0a0a;
      color: #e5e5e5;
      padding: 6px 8px;
      border: 1px solid #333;
      font-family: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;
      font-size: 10px;
      line-height: 1.4;
      max-width: 320px;
      opacity: 0;
      transition: opacity 0.1s ease;
    `;
    document.documentElement.appendChild(this.tooltip);
  }

  private bindEvents(): void {
    // Only listen for keydown/keyup to know when to start/stop tracking mouse
    document.addEventListener("keydown", this.handleKeyDown.bind(this));
    document.addEventListener("keyup", this.handleKeyUp.bind(this));
    window.addEventListener("blur", this.handleBlur.bind(this));

    // Listen for state changes from background
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === "STATE_CHANGED") {
        this.setEnabled(message.enabled);
      }
    });
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.enabled || this.ctrlPressed) return;
    if (event.key === "Control") {
      this.ctrlPressed = true;
      this.startMouseTracking();
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    if (event.key === "Control" && this.ctrlPressed) {
      this.ctrlPressed = false;
      this.stopMouseTracking();
      this.hideTooltip();
    }
  }

  private handleBlur(): void {
    if (this.ctrlPressed) {
      this.ctrlPressed = false;
      this.stopMouseTracking();
      this.hideTooltip();
    }
  }

  private startMouseTracking(): void {
    if (this.mouseMoveHandler) return;

    // The actual handler that does the work
    const processMouseMove = (event: MouseEvent) => {
      const target = document.elementFromPoint(event.clientX, event.clientY);
      if (!target || target === this.overlay || target === this.tooltip) return;

      this.showOverlay(target);
      this.showTooltip(target, event);
    };

    // Debounce to ~60fps (16ms) - prevents excessive calls
    this.debouncedHandler = debounce(processMouseMove, 16, {
      leading: true,
      trailing: true,
      maxWait: 32,
    });

    this.mouseMoveHandler = this.debouncedHandler;

    document.addEventListener("mousemove", this.mouseMoveHandler, {
      passive: true,
    });
  }

  private stopMouseTracking(): void {
    if (this.mouseMoveHandler) {
      document.removeEventListener("mousemove", this.mouseMoveHandler);

      // Cancel any pending debounced calls
      if (this.debouncedHandler) {
        this.debouncedHandler.cancel();
        this.debouncedHandler = null;
      }

      this.mouseMoveHandler = null;
    }
    if (this.overlay) {
      this.overlay.style.opacity = "0";
    }
  }

  private showOverlay(element: Element): void {
    if (!this.overlay) return;

    const rect = element.getBoundingClientRect();
    const color = getElementColor(element);

    this.overlay.style.borderColor = color;
    this.overlay.style.background = `${color}15`;
    this.overlay.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
    this.overlay.style.width = `${rect.width}px`;
    this.overlay.style.height = `${rect.height}px`;
    this.overlay.style.opacity = "1";
  }

  private showTooltip(element: Element, event: MouseEvent): void {
    if (!this.tooltip) return;

    const info = this.getElementInfo(element);
    this.tooltip.innerHTML = this.createTooltipContent(info);

    // Position tooltip near mouse
    const x = Math.min(event.clientX + 15, window.innerWidth - 330);
    const y = Math.min(event.clientY + 15, window.innerHeight - 200);

    this.tooltip.style.transform = `translate(${Math.max(10, x)}px, ${Math.max(
      10,
      y
    )}px)`;
    this.tooltip.style.opacity = "1";
  }

  private hideTooltip(): void {
    if (this.tooltip) {
      this.tooltip.style.opacity = "0";
    }
  }

  private loadState(): void {
    chrome.runtime.sendMessage({ type: "GET_STATE" }, (response) => {
      if (response) {
        this.setEnabled(response.enabled);
      }
    });
  }

  private setEnabled(enabled: boolean): void {
    this.enabled = enabled;

    if (enabled) {
      this.applyRandomBorders();
    } else {
      this.removeRandomBorders();
      this.stopMouseTracking();
      this.hideTooltip();
    }
  }

  private applyRandomBorders(): void {
    const elements = document.querySelectorAll(
      "*:not(#element-highlighter-overlay):not(#element-highlighter-tooltip):not(script):not(style):not(link):not(meta):not(head):not(html)"
    );
    elements.forEach((el) => {
      const htmlEl = el as HTMLElement;
      const color = getElementColor(el);
      htmlEl.style.setProperty("outline", `1px solid ${color}`, "important");
      htmlEl.setAttribute("data-highlighter-color", color);
    });
  }

  private removeRandomBorders(): void {
    const elements = document.querySelectorAll("[data-highlighter-color]");
    elements.forEach((el) => {
      const htmlEl = el as HTMLElement;
      htmlEl.style.removeProperty("outline");
      htmlEl.removeAttribute("data-highlighter-color");
    });
  }

  private getElementInfo(element: Element): ElementInfo {
    const rect = element.getBoundingClientRect();
    const styles = window.getComputedStyle(element);

    return {
      tagName: element.tagName.toLowerCase(),
      id: element.id || "",
      classNames: Array.from(element.classList),
      dimensions: {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      position: { x: Math.round(rect.left), y: Math.round(rect.top) },
      font: {
        family: styles.fontFamily.split(",")[0].trim().replace(/['"]/g, ""),
        size: styles.fontSize,
        weight: styles.fontWeight,
        color: styles.color,
      },
      padding: styles.padding,
      margin: styles.margin,
      display: styles.display,
      zIndex: styles.zIndex,
    };
  }

  private createTooltipContent(info: ElementInfo): string {
    const rows: string[] = [];

    // Header
    rows.push(`
      <div style="display: flex; align-items: center; gap: 6px; padding-bottom: 4px; margin-bottom: 4px; border-bottom: 1px solid #1a1a1a;">
        <span style="background: #667eea; color: #fff; padding: 1px 4px; font-size: 9px; font-weight: 600;">${info.tagName.toUpperCase()}</span>
        <span style="color: #555; font-size: 9px;">${info.dimensions.width}×${
      info.dimensions.height
    }</span>
      </div>
    `);

    // ID
    if (info.id) {
      rows.push(
        `<div style="margin: 2px 0; font-size: 9px;"><span style="color: #555;">id</span> <span style="color: #f472b6;">#${info.id}</span></div>`
      );
    }

    // Classes
    if (info.classNames.length > 0) {
      const classesHtml = info.classNames
        .slice(0, 5)
        .map(
          (c) =>
            `<span style="background: #0f1f0f; border: 1px solid #1a3a1a; color: #4ade80; padding: 0 3px; margin: 1px; font-size: 9px;">.${c}</span>`
        )
        .join("");
      const more =
        info.classNames.length > 5
          ? `<span style="color: #555; font-size: 9px;">+${
              info.classNames.length - 5
            }</span>`
          : "";
      rows.push(
        `<div style="margin: 4px 0;"><div style="display: flex; flex-wrap: wrap; gap: 2px;">${classesHtml}${more}</div></div>`
      );
    }

    // Properties
    rows.push(`
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2px; margin-top: 4px; padding-top: 4px; border-top: 1px solid #1a1a1a;">
        <div style="background: #0d0d0d; padding: 2px 4px;"><div style="color: #444; font-size: 8px;">FONT</div><div style="color: #60a5fa; font-size: 9px; overflow: hidden; text-overflow: ellipsis;">${info.font.family}</div></div>
        <div style="background: #0d0d0d; padding: 2px 4px;"><div style="color: #444; font-size: 8px;">SIZE</div><div style="color: #fbbf24; font-size: 9px;">${info.font.size}</div></div>
        <div style="background: #0d0d0d; padding: 2px 4px;"><div style="color: #444; font-size: 8px;">DISPLAY</div><div style="color: #f472b6; font-size: 9px;">${info.display}</div></div>
        <div style="background: #0d0d0d; padding: 2px 4px;"><div style="color: #444; font-size: 8px;">Z-INDEX</div><div style="color: #a78bfa; font-size: 9px;">${info.zIndex}</div></div>
      </div>
    `);

    return rows.join("");
  }
}

// Initialize
new ElementHighlighter();
