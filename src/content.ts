/**
 * Element Highlighter Content Script
 *
 * Performant implementation using:
 * - RequestAnimationFrame for smooth animations
 * - Event delegation to minimize listeners
 * - Throttled mousemove events
 * - Single overlay element reused
 * - CSS containment for performance
 * - Ctrl + hover for detailed info
 * - All elements get colored borders when active
 */

interface ElementInfo {
  tagName: string;
  id: string;
  classNames: string[];
  dimensions: { width: number; height: number };
  position: { x: number; y: number };
  font: {
    family: string;
    size: string;
    weight: string;
    color: string;
  };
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

// Generate a hash from string for consistent random colors
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash);
}

// Get a random color for an element based on its properties
function getElementColor(element: Element): string {
  // Create a unique identifier based on element properties
  const identifier = [
    element.tagName,
    element.id,
    element.className,
    element.parentElement?.tagName || "",
    Array.from(element.parentElement?.children || []).indexOf(element),
  ].join("|");

  const hash = hashString(identifier);
  return COLOR_PALETTE[hash % COLOR_PALETTE.length];
}

class ElementHighlighter {
  private enabled = false;
  private ctrlPressed = false;
  private overlay: HTMLElement | null = null;
  private tooltip: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private currentElement: Element | null = null;
  private rafId: number | null = null;
  private lastMouseEvent: MouseEvent | null = null;
  private throttleDelay = 16; // ~60fps
  private lastUpdate = 0;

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

  private generateBorderStyles(): string {
    // Just add a base rule - colors will be applied via JS
    return `
      .element-highlighter-active *:not(#element-highlighter-overlay):not(#element-highlighter-tooltip):not(script):not(style):not(link):not(meta):not(head):not(html) {
        outline-offset: -1px !important;
      }
    `;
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

  private createOverlay(): void {
    this.overlay = document.createElement("div");
    this.overlay.id = "element-highlighter-overlay";
    this.overlay.style.cssText = `
      position: fixed;
      pointer-events: none;
      z-index: 2147483646;
      border: 1px solid #667eea;
      background: rgba(102, 126, 234, 0.08);
      opacity: 0;
      transition: opacity 0.1s ease;
      contain: layout style paint;
      will-change: transform, opacity;
    `;
    document.documentElement.appendChild(this.overlay);
  }

  private createTooltip(): void {
    this.tooltip = document.createElement("div");
    this.tooltip.id = "element-highlighter-tooltip";
    this.tooltip.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      pointer-events: none;
      background: #0a0a0a;
      color: #e5e5e5;
      padding: 6px 8px;
      border: 1px solid #222;
      font-family: 'JetBrains Mono', 'SF Mono', 'Consolas', monospace;
      font-size: 10px;
      line-height: 1.4;
      max-width: 320px;
      opacity: 0;
      transition: opacity 0.1s ease;
      contain: layout style paint;
      will-change: transform, opacity;
    `;
    document.documentElement.appendChild(this.tooltip);
  }

  private bindEvents(): void {
    // Use passive listeners for better scroll performance
    document.addEventListener("mousemove", this.handleMouseMove.bind(this), {
      passive: true,
    });
    document.addEventListener("scroll", this.handleScroll.bind(this), {
      passive: true,
      capture: true,
    });

    // Track Ctrl key state
    document.addEventListener("keydown", this.handleKeyDown.bind(this));
    document.addEventListener("keyup", this.handleKeyUp.bind(this));
    window.addEventListener("blur", this.handleWindowBlur.bind(this));

    // Listen for state changes from background
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === "STATE_CHANGED") {
        this.setEnabled(message.enabled);
      }
    });
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (event.key === "Control" && !this.ctrlPressed) {
      this.ctrlPressed = true;
      // Show tooltip if we have a current element
      if (this.enabled && this.currentElement && this.lastMouseEvent) {
        this.showTooltip(this.currentElement, this.lastMouseEvent);
      }
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    if (event.key === "Control") {
      this.ctrlPressed = false;
      this.hideTooltip();
    }
  }

  private handleWindowBlur(): void {
    this.ctrlPressed = false;
    this.hideTooltip();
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
      // Add styles and apply random borders
      if (this.styleElement) {
        this.styleElement.textContent = this.generateBorderStyles();
      }
      document.documentElement.classList.add("element-highlighter-active");
      this.applyRandomBorders();
    } else {
      // Remove styles and borders
      if (this.styleElement) {
        this.styleElement.textContent = "";
      }
      document.documentElement.classList.remove("element-highlighter-active");
      this.removeRandomBorders();
      this.hideHighlight();
    }
  }

  private handleMouseMove(event: MouseEvent): void {
    if (!this.enabled) return;

    // Update ctrl state from the mouse event (more reliable)
    const wasCtrlPressed = this.ctrlPressed;
    this.ctrlPressed = event.ctrlKey;

    // If Ctrl was just released, hide tooltip
    if (wasCtrlPressed && !this.ctrlPressed) {
      this.hideTooltip();
    }

    // If Ctrl was just pressed and we have a current element, show tooltip
    if (!wasCtrlPressed && this.ctrlPressed && this.currentElement) {
      this.showTooltip(this.currentElement, event);
    }

    this.lastMouseEvent = event;

    // Throttle updates
    const now = performance.now();
    if (now - this.lastUpdate < this.throttleDelay) {
      if (!this.rafId) {
        this.rafId = requestAnimationFrame(() => this.processMouseMove());
      }
      return;
    }

    this.lastUpdate = now;
    this.processMouseEvent(event);
  }

  private processMouseMove(): void {
    this.rafId = null;
    if (this.lastMouseEvent && this.enabled) {
      this.lastUpdate = performance.now();
      this.processMouseEvent(this.lastMouseEvent);
    }
  }

  private processMouseEvent(event: MouseEvent): void {
    const target = document.elementFromPoint(event.clientX, event.clientY);

    if (!target || target === this.overlay || target === this.tooltip) {
      return;
    }

    // Update ctrlPressed from event
    this.ctrlPressed = event.ctrlKey;

    // Skip if it's the same element
    if (target === this.currentElement) {
      if (this.ctrlPressed) {
        this.updateTooltipPosition(event);
      }
      return;
    }

    this.currentElement = target;
    this.highlightElement(target, event);
  }

  private handleScroll(): void {
    if (!this.enabled || !this.currentElement) return;

    // Update overlay position on scroll
    requestAnimationFrame(() => {
      if (this.currentElement) {
        this.updateOverlayPosition(this.currentElement);
      }
    });
  }

  private highlightElement(element: Element, event: MouseEvent): void {
    if (!this.overlay) return;

    // Get random color for this element
    const color = getElementColor(element);

    // Update overlay color and position
    this.overlay.style.borderColor = color;
    this.overlay.style.background = `${color}22`;
    this.updateOverlayPosition(element);
    this.overlay.style.opacity = "1";

    // Only show tooltip if Ctrl is pressed (check from event)
    if (event.ctrlKey) {
      this.showTooltip(element, event);
    } else {
      this.hideTooltip();
    }
  }

  private showTooltip(element: Element, event: MouseEvent): void {
    if (!this.tooltip) return;

    const info = this.getElementInfo(element);
    this.tooltip.innerHTML = this.createTooltipContent(info);
    this.updateTooltipPosition(event);
    this.tooltip.style.opacity = "1";
  }

  private hideTooltip(): void {
    if (this.tooltip) {
      this.tooltip.style.opacity = "0";
    }
  }

  private updateOverlayPosition(element: Element): void {
    if (!this.overlay) return;

    const rect = element.getBoundingClientRect();
    this.overlay.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
    this.overlay.style.width = `${rect.width}px`;
    this.overlay.style.height = `${rect.height}px`;
  }

  private updateTooltipPosition(event: MouseEvent): void {
    if (!this.tooltip) return;

    const tooltipRect = this.tooltip.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let x = event.clientX + 15;
    let y = event.clientY + 15;

    // Adjust if tooltip goes off screen
    if (x + tooltipRect.width > viewportWidth - 10) {
      x = event.clientX - tooltipRect.width - 15;
    }
    if (y + tooltipRect.height > viewportHeight - 10) {
      y = event.clientY - tooltipRect.height - 15;
    }

    // Ensure tooltip stays in viewport
    x = Math.max(10, x);
    y = Math.max(10, y);

    this.tooltip.style.transform = `translate(${x}px, ${y}px)`;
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
      position: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
      },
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

    // Header with tag and dimensions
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
      rows.push(this.createRow("id", `#${info.id}`, "#f472b6"));
    }

    // Classes
    if (info.classNames.length > 0) {
      const classesHtml = info.classNames
        .map(
          (c) =>
            `<span style="background: #0f1f0f; border: 1px solid #1a3a1a; color: #4ade80; padding: 0 3px; margin: 1px; font-size: 9px;">.${c}</span>`
        )
        .join("");
      rows.push(`
        <div style="margin: 4px 0;">
          <span style="color: #555; font-size: 9px; text-transform: uppercase;">class</span>
          <div style="display: flex; flex-wrap: wrap; margin-top: 2px;">${classesHtml}</div>
        </div>
      `);
    }

    // Properties grid
    rows.push(`
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2px; margin-top: 4px; padding-top: 4px; border-top: 1px solid #1a1a1a;">
        ${this.createMiniCard("font", info.font.family, "#60a5fa")}
        ${this.createMiniCard("size", info.font.size, "#fbbf24")}
        ${this.createMiniCard("weight", info.font.weight, "#a78bfa")}
        ${this.createMiniCard("display", info.display, "#f472b6")}
      </div>
    `);

    // Footer with position
    rows.push(`
      <div style="margin-top: 4px; padding-top: 4px; border-top: 1px solid #1a1a1a; color: #444; font-size: 9px;">
        pos: ${info.position.x},${info.position.y} · z: ${
      info.zIndex === "auto" ? "auto" : info.zIndex
    }
      </div>
    `);

    return rows.join("");
  }

  private createRow(label: string, value: string, color: string): string {
    return `
      <div style="margin: 2px 0; display: flex; gap: 4px;">
        <span style="color: #555; font-size: 9px; text-transform: uppercase;">${label}</span>
        <span style="color: ${color}; font-size: 9px;">${value}</span>
      </div>
    `;
  }

  private createMiniCard(label: string, value: string, color: string): string {
    return `
      <div style="background: #0d0d0d; border: 1px solid #1a1a1a; padding: 3px 4px;">
        <div style="color: #444; font-size: 8px; text-transform: uppercase; letter-spacing: 0.3px;">${label}</div>
        <div style="color: ${color}; font-size: 9px; margin-top: 1px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${value}</div>
      </div>
    `;
  }

  private hideHighlight(): void {
    if (this.overlay) {
      this.overlay.style.opacity = "0";
    }
    if (this.tooltip) {
      this.tooltip.style.opacity = "0";
    }
    this.currentElement = null;
  }
}

// Initialize the highlighter
new ElementHighlighter();
