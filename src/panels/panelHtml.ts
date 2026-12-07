/**
 * Pure function — returns the static HTML skeleton for all detail panels.
 * Fetch logic lives in the extension host; only DOM manipulation is in the inline script.
 */

export interface RenderPanelHtmlArgs {
  nonce: string
  cspSource: string
  scriptUri: string
  cytoscapeUri: string
  dagreUri: string
  cytoscapeDagreUri: string
}

export function renderPanelHtml(args: RenderPanelHtmlArgs): string {
  const { cspSource, scriptUri, cytoscapeUri, dagreUri, cytoscapeDagreUri } = args
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src ${cspSource} 'unsafe-inline'; script-src ${cspSource};" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Aurelion Detail</title>
  <style>
    body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 8px 16px; }
    #status { padding: 8px 0; opacity: 0.7; display: flex; align-items: center; gap: 8px; }
    /* Inline spinner shown next to the loading text. Single ring, no
       multi-segment trickery — matches the busy-state badges in the
       sidebar. */
    .panel-spinner { width: 12px; height: 12px; border: 2px solid var(--vscode-foreground); border-top-color: transparent; border-radius: 50%; animation: panel-spin 0.8s linear infinite; opacity: 0.7; }
    .panel-spinner.is-hidden { display: none; }
    @keyframes panel-spin { to { transform: rotate(360deg); } }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border); font-weight: 600; }
    td { padding: 4px 8px; border-bottom: 1px solid var(--vscode-panel-border, #444); vertical-align: top; }
    .badge { display: inline-block; padding: 1px 6px; border-radius: 3px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); font-size: 0.85em; }
    .level-debug { opacity: 0.6; }
    .level-info { color: var(--vscode-terminal-ansiBlue); }
    .level-warning { color: var(--vscode-editorWarning-foreground); }
    .level-error { color: var(--vscode-errorForeground); }
    .level-critical { color: var(--vscode-errorForeground); font-weight: bold; }
    .ts { font-size: 0.85em; opacity: 0.7; white-space: nowrap; }
    .kv-key { opacity: 0.7; }
    .edit-input { padding: 3px 6px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, #555); border-radius: 3px; font-size: inherit; font-family: inherit; width: 100%; box-sizing: border-box; }
    .edit-input:focus { outline: 1px solid var(--vscode-focusBorder); }
    #save-btn { padding: 4px 14px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 3px; font-size: inherit; cursor: pointer; font-family: inherit; }
    #save-btn:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
    #save-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    #save-status { font-size: 0.85em; opacity: 0.7; min-width: 48px; text-align: right; }
    .extra-section { margin-top: 24px; }
    .extra-section-title { font-size: 0.8em; opacity: 0.6; text-transform: uppercase; letter-spacing: 0.05em; padding-bottom: 6px; border-bottom: 1px solid var(--vscode-panel-border, #444); margin-bottom: 4px; }
    /* Collapsible section — wrapped in <details>/<summary>. Native
       caret hidden; rotating ▸ supplied via ::before; clickable area
       spans the whole summary row. */
    .extra-section-collapsible { margin-top: 16px; }
    .extra-section-collapsible > summary { list-style: none; cursor: pointer; padding: 6px 0; display: flex; align-items: center; gap: 10px; border-bottom: 1px solid var(--vscode-panel-border, #444); user-select: none; }
    .extra-section-collapsible > summary::-webkit-details-marker { display: none; }
    .extra-section-collapsible > summary::before { content: '▸'; display: inline-block; opacity: 0.55; font-size: 0.85em; transition: transform 120ms ease; width: 0.9em; text-align: center; }
    .extra-section-collapsible[open] > summary::before { transform: rotate(90deg); }
    .extra-section-collapsible > summary:hover { background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.04)); }
    .extra-section-summary .extra-section-title-text { font-weight: 600; font-size: 0.9em; opacity: 0.85; }
    #app-target { display: none; margin: 18px 0 8px; }
    .target-head { display: flex; align-items: center; gap: 10px; padding-bottom: 6px; border-bottom: 1px solid var(--vscode-panel-border, #444); margin-bottom: 10px; }
    .target-head .extra-section-title-text { flex: 1; font-size: 0.8em; opacity: 0.6; text-transform: uppercase; letter-spacing: 0.05em; font-weight: normal; }
    .target-status { font-size: 0.85em; opacity: 0.8; }
    .target-save { padding: 3px 12px; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; border-radius: 3px; font-size: 0.9em; cursor: pointer; font-family: inherit; }
    .target-save:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
    .target-save:disabled { opacity: 0.4; cursor: not-allowed; }
    .target-install { padding: 3px 12px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 3px; font-size: 0.9em; cursor: pointer; font-family: inherit; }
    .target-install:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .target-grid { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 16px; align-items: start; }
    .target-label { padding-top: 4px; display: inline-flex; gap: 6px; align-items: center; }
    .target-secret-tag { font-size: 0.75em; opacity: 0.6; border: 1px solid var(--vscode-panel-border, #555); border-radius: 3px; padding: 0 4px; }
    .target-cell { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .target-input { flex: 1; min-width: 200px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); border-radius: 2px; padding: 3px 6px; font-family: inherit; font-size: inherit; }
    .target-clear { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; border-radius: 3px; padding: 3px 10px; cursor: pointer; font-family: inherit; font-size: 0.85em; }
    .target-clear.active { background: var(--vscode-inputValidation-warningBackground, #6b4f00); }
    .target-error { flex-basis: 100%; color: var(--vscode-errorForeground); font-size: 0.85em; }
    .target-error:empty { display: none; }
    .target-problem { opacity: 0.75; }
    .extra-section-chips { display: inline-flex; gap: 4px; flex-wrap: wrap; }
    .extra-section-chip { display: inline-block; padding: 1px 7px; font-size: 0.72em; font-weight: 500; line-height: 1.4; border-radius: 9px; background: var(--vscode-badge-background, rgba(120,140,160,0.18)); color: var(--vscode-badge-foreground, var(--vscode-foreground)); opacity: 0.85; letter-spacing: 0.01em; }
    .extra-section-pagination { display: flex; align-items: center; gap: 12px; padding: 10px 0 4px; }
    .extra-section-pagination button { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-input-border, #555); border-radius: 3px; padding: 3px 10px; font-family: inherit; font-size: 0.85em; cursor: pointer; opacity: 0.8; }
    .extra-section-pagination button:hover:not([disabled]) { opacity: 1; background: var(--vscode-toolbar-hoverBackground, rgba(255,255,255,0.06)); }
    .extra-section-pagination button[disabled] { opacity: 0.35; cursor: default; }
    .extra-section-pagination-label { font-size: 0.85em; opacity: 0.65; }
    .status-badge { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 0.8em; font-weight: 600; letter-spacing: 0.03em; }
    .status-online { background: rgba(35, 134, 54, 0.25); color: #3fb950; border: 1px solid rgba(63, 185, 80, 0.4); }
    .status-offline { background: rgba(248, 81, 73, 0.15); color: #f85149; border: 1px solid rgba(248, 81, 73, 0.3); opacity: 0.85; }
    .status-warning { background: rgba(204, 121, 0, 0.20); color: #ffb84d; border: 1px solid rgba(204, 121, 0, 0.4); }
    .status-neutral { background: rgba(160, 160, 160, 0.18); color: #c8c8c8; border: 1px solid rgba(160, 160, 160, 0.35); opacity: 0.9; }
    tbody tr[data-clickable], .extra-section tr[data-clickable] { cursor: pointer; }
    tbody tr[data-clickable]:hover, .extra-section tr[data-clickable]:hover { background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.05)); }
    th { position: relative; user-select: none; }
    .col-resize-handle { position: absolute; right: 0; top: 0; bottom: 0; width: 5px; cursor: col-resize; z-index: 1; }
    .col-resize-handle:hover, .col-resize-handle.dragging { background: var(--vscode-focusBorder, #007fd4); opacity: 0.6; }
    #dag-container { display: flex; flex-direction: column; gap: 10px; margin-top: 24px; }
    /* Tree | Text view switcher above the canvas. Same alignment and
       tone as Mantine segmented controls but flat — no rounded pill. */
    .dag-tabs { display: flex; gap: 2px; padding: 3px; background: rgba(190,190,190,0.06); border: 1px solid rgba(190,190,190,0.12); border-radius: 6px; align-self: flex-start; }
    .dag-tab { background: transparent; color: var(--vscode-foreground); border: 1px solid transparent; border-radius: 4px; padding: 4px 14px; font-family: inherit; font-size: 0.85em; cursor: pointer; opacity: 0.65; }
    .dag-tab:hover:not(.is-active) { opacity: 0.9; }
    .dag-tab.is-active { background: rgba(190,190,190,0.10); border-color: rgba(190,190,190,0.18); opacity: 1; }
    #dag-graph { width: 100%; height: 460px; min-height: 460px; border: 1px solid rgba(190,190,190,0.10); border-radius: 8px; position: relative; overflow: hidden; background: #16181c; }
    /* Fit-to-view button — small floating control in the top-right of
       the canvas. Sits above cytoscape (z-index 5) but below the args
       popup (z-index 10). Recovers an "I zoomed the graph into a dot"
       by snapping back to the dagre-laid bbox. */
    #dag-recenter { position: absolute; top: 10px; right: 10px; z-index: 5; width: 28px; height: 28px; padding: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(35,39,45,0.85); color: #d8d8d8; border: 1px solid rgba(190,190,190,0.18); border-radius: 6px; cursor: pointer; opacity: 0.75; transition: opacity 0.12s, background 0.12s; }
    #dag-recenter:hover { opacity: 1; background: rgba(50,55,62,0.95); }
    #dag-recenter:active { background: rgba(70,75,82,0.95); }
    #dag-recenter svg { width: 14px; height: 14px; }
    /* Source pane — same card-like frame as the DAG canvas so the
       Tree↔Text switch lands the eye in the same place. */
    .dag-source { width: 100%; min-height: 460px; max-height: 700px; margin: 0; padding: 14px 18px; border: 1px solid rgba(190,190,190,0.10); border-radius: 8px; background: #16181c; font-family: var(--vscode-editor-font-family, monospace); font-size: 0.92em; line-height: 1.55; white-space: pre; tab-size: 2; overflow: auto; color: #e6e6e6; }
    /* YAML token palette — tuned for graphite background. Mute one
       step from VS Code's defaults so the file reads as data, not as
       editor source. */
    .yaml-comment  { color: #6b7280; font-style: italic; }
    .yaml-key      { color: #79b8ff; }
    .yaml-string   { color: #ffb5b5; }
    .yaml-number   { color: #f5c177; }
    .yaml-bool     { color: #c594c5; font-weight: 500; }
    .yaml-null     { color: #c594c5; font-style: italic; }
    .yaml-anchor   { color: #a9efc5; }
    .yaml-tpl      { color: #ffd49d; }
    .yaml-list-dash{ color: #9da3ac; }
    .yaml-doc-sep  { color: #6b7280; }
    /* Floating popup overlaid on the DAG canvas — anchored next to the
       tapped node, follows pan/zoom. The container is the boundary;
       overflow:hidden on #dag-graph keeps it inside the graph card. */
    #dag-popup { position: absolute; top: 8px; left: 8px; display: none; max-width: 360px; max-height: 280px; overflow: auto; background: var(--vscode-editorHoverWidget-background, rgba(30,30,30,0.97)); border: 1px solid var(--vscode-panel-border, #444); border-radius: 6px; padding: 8px 10px 10px; box-shadow: 0 4px 18px rgba(0,0,0,0.55); z-index: 10; pointer-events: auto; }
    #dag-args-title { display: none; padding: 0 0 6px; line-height: 1.4; }
    .dag-popup-step { font-size: 0.92em; font-weight: 600; opacity: 0.92; padding-bottom: 2px; }
    .dag-popup-meta { display: flex; align-items: baseline; gap: 10px; font-family: var(--vscode-editor-font-family); font-size: 0.78em; padding-top: 2px; }
    .dag-popup-meta-label { text-transform: uppercase; letter-spacing: 0.06em; font-size: 0.85em; opacity: 0.55; min-width: 54px; font-family: var(--vscode-font-family); }
    .dag-popup-meta-value { opacity: 0.85; }
    .dag-popup-warn { font-size: 0.78em; color: var(--vscode-editorWarning-foreground, #cca700); padding-top: 4px; opacity: 0.9; }
    .dag-popup-divider { height: 1px; background: var(--vscode-panel-border, rgba(255,255,255,0.10)); margin: 8px -10px 4px; }
    #dag-args, #dag-result { width: 100%; max-height: 200px; overflow: auto; margin: 0; padding: 8px 10px; background: var(--vscode-textCodeBlock-background); border: 1px solid var(--vscode-panel-border); border-radius: 4px; font-family: var(--vscode-editor-font-family); font-size: 0.88em; white-space: pre; display: none; }
    .dag-popup-section-label { font-size: 0.7em; opacity: 0.55; text-transform: uppercase; letter-spacing: 0.06em; padding: 6px 0 4px; display: none; }
    #dag-empty { display: none; padding: 8px 0; opacity: 0.7; }
    .json-block { margin: 0; font-family: var(--vscode-editor-font-family, monospace); font-size: 0.9em; white-space: pre; line-height: 1.45; }
    /* Embedded JSON inside an extra-section table cell (e.g. Entrypoint
       args block above the DAG) gets a thin frame + breathing padding
       so it reads as a distinct payload, not a wall of monospace. */
    .extra-section td .json-block { display: block; padding: 10px 12px; border: 1px solid var(--vscode-panel-border, rgba(255,255,255,0.10)); border-radius: 4px; background: var(--vscode-textCodeBlock-background, rgba(255,255,255,0.025)); }
    .extra-section td:has(.json-block) { padding: 0; }
    .json-key { color: var(--vscode-symbolIcon-propertyForeground, var(--vscode-terminal-ansiBrightBlue, #9cdcfe)); }
    .json-string { color: var(--vscode-debugTokenExpression-string, var(--vscode-terminal-ansiBrightGreen, #ce9178)); }
    .json-number { color: var(--vscode-debugTokenExpression-number, var(--vscode-terminal-ansiBlue, #b5cea8)); }
    .json-bool { color: var(--vscode-debugTokenExpression-boolean, var(--vscode-terminal-ansiBrightMagenta, #569cd6)); font-weight: 600; }
    .json-null { color: var(--vscode-debugTokenExpression-value, var(--vscode-disabledForeground, #888)); font-style: italic; }
    .json-punctuation { color: var(--vscode-foreground); opacity: 0.65; }
    #dag-args.json-block, #dag-result.json-block { padding: 10px 12px; }
    .tab { padding: 6px 14px 6px; background: transparent; color: var(--vscode-foreground); border: none; border-bottom: 2px solid transparent; cursor: pointer; opacity: 0.7; font-size: inherit; font-family: inherit; }
    .tab.active { opacity: 1; border-bottom: 2px solid var(--vscode-focusBorder, #007fd4); padding-bottom: 4px; }
    .tab:hover:not(.active) { opacity: 1; background: var(--vscode-list-hoverBackground); }
    .tab-count { font-size: 0.85em; opacity: 0.6; margin-left: 3px; }
    .op-create { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); }
    .op-revoke { color: var(--vscode-gitDecoration-deletedResourceForeground, #f85149); }
    .op-update { color: var(--vscode-gitDecoration-modifiedResourceForeground, #d29922); }
    .op-reactivate { color: var(--vscode-terminal-ansiBrightBlue, #58a6ff); }
    .op-noop { color: var(--vscode-foreground); opacity: 0.5; }
    .exec-proposed { opacity: 0.7; }
    .exec-executing { color: var(--vscode-terminal-ansiBrightBlue, #58a6ff); }
    .exec-done { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); }
    .exec-failed { color: var(--vscode-errorForeground, #f85149); }
    .badge-effect-allow { background: rgba(63,185,80,0.2); padding: 1px 6px; border-radius: 3px; font-size: 0.85em; }
    .badge-effect-deny { background: rgba(248,81,73,0.2); padding: 1px 6px; border-radius: 3px; font-size: 0.85em; }
    .uuid-short { font-family: var(--vscode-editor-font-family, monospace); font-size: 0.9em; opacity: 0.7; }
    .chips { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; }
    .chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; background: rgba(88, 166, 255, 0.18); color: var(--vscode-terminal-ansiBrightBlue, #58a6ff); border: 1px solid rgba(88, 166, 255, 0.4); border-radius: 10px; font-size: 0.85em; line-height: 1.5; }
    .chip-x { background: none; border: none; color: inherit; cursor: pointer; padding: 0 0 0 2px; font-size: 1em; line-height: 1; opacity: 0.7; }
    .chip-x:hover { opacity: 1; }
    .chips-empty { opacity: 0.5; font-style: italic; }
    .tags-editor { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; width: 100%; padding: 3px 6px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, #555); border-radius: 3px; box-sizing: border-box; cursor: text; }
    .tags-editor:focus-within { outline: 1px solid var(--vscode-focusBorder); }
    .tags-editor-input { flex: 1; min-width: 80px; background: transparent; border: none; outline: none; color: var(--vscode-input-foreground); font-size: inherit; font-family: inherit; padding: 1px 0; }
    .toggle { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; user-select: none; }
    .toggle-input { position: absolute; opacity: 0; pointer-events: none; }
    .toggle-track { position: relative; box-sizing: border-box; width: 32px; height: 18px; background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, #555); border-radius: 10px; transition: background 0.15s, border-color 0.15s; flex-shrink: 0; }
    .toggle-thumb { position: absolute; top: 1px; left: 1px; width: 14px; height: 14px; background: var(--vscode-foreground); opacity: 0.7; border-radius: 50%; transition: transform 0.15s, background 0.15s; }
    .toggle-input:checked + .toggle-track { background: rgba(63, 185, 80, 0.35); border-color: rgba(63, 185, 80, 0.6); }
    .toggle-input:checked + .toggle-track .toggle-thumb { transform: translateX(14px); background: #3fb950; opacity: 1; }
    .toggle[data-tone-on="danger"] .toggle-input:checked + .toggle-track { background: rgba(248, 81, 73, 0.32); border-color: rgba(248, 81, 73, 0.55); }
    .toggle[data-tone-on="danger"] .toggle-input:checked + .toggle-track .toggle-thumb { background: #f85149; }
    .toggle-input:focus-visible + .toggle-track { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }
    .toggle-label { font-size: inherit; }
    .toggle-label.is-on { color: #3fb950; }
    .toggle-label.is-off { opacity: 0.7; }
    .toggle-label.tone-danger { color: #f85149; opacity: 1; font-weight: 600; }
    .toggle-label.tone-muted { color: var(--vscode-foreground); opacity: 0.55; }
    .app-header { display: none; align-items: center; justify-content: space-between; gap: 16px; padding: 4px 0 14px; margin-bottom: 14px; border-bottom: 1px solid var(--vscode-panel-border, #444); }
    .app-header-text { display: flex; align-items: baseline; gap: 12px; flex: 1; min-width: 0; }
    .app-header-name { flex: 0 1 auto; min-width: 80px; max-width: 480px; font-size: 1.3em; font-weight: 600; background: transparent; border: 1px solid transparent; padding: 2px 6px; border-radius: 3px; color: var(--vscode-foreground); font-family: inherit; }
    .app-header-name:hover { border-color: var(--vscode-input-border, #555); cursor: text; }
    .app-header-name:focus { background: var(--vscode-input-background); border-color: var(--vscode-focusBorder); outline: none; cursor: text; }
    .app-header-code { font-family: var(--vscode-editor-font-family, monospace); font-size: 0.9em; opacity: 0.55; }
    .app-header-uuid { font-family: var(--vscode-editor-font-family, monospace); font-size: 0.78em; opacity: 0.45; user-select: all; }
    .copy-btn { background: transparent; border: none; color: var(--vscode-foreground); opacity: 0.55; cursor: pointer; padding: 3px 5px; border-radius: 3px; display: inline-flex; align-items: center; line-height: 0; font-family: inherit; }
    .copy-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground, rgba(255,255,255,0.07)); }
    .copy-btn svg { display: block; width: 14px; height: 14px; }
    .copy-btn.copied { color: #3fb950; opacity: 1; }
    .app-header-actions { display: flex; align-items: center; gap: 14px; flex-shrink: 0; }
    .app-body { display: none; gap: 32px; padding: 0 0 22px; margin-bottom: 6px; align-items: flex-start; }
    .app-body-tags { flex: 1; min-width: 240px; max-width: 480px; }
    .app-body-section-label { font-size: 0.72em; text-transform: uppercase; letter-spacing: 0.07em; opacity: 0.55; margin-bottom: 8px; line-height: 1.4; }
    .app-body-tags .tags-editor { min-height: 96px; align-items: flex-start; align-content: flex-start; padding: 8px 10px; }
    /* Pad the dates column so CREATED lines up with the top of the */
    /* tags rectangle, not with the TAGS section label above it.    */
    .app-body-dates { display: flex; flex-direction: column; gap: 14px; min-width: 180px; padding-top: 22px; }
    .app-body-date { display: flex; flex-direction: column; gap: 3px; }
    .app-body-date-value { font-family: var(--vscode-editor-font-family, monospace); font-size: 0.92em; opacity: 0.88; }
    .entity-header { display: none; flex-direction: column; gap: 14px; padding: 6px 0 18px; margin-bottom: 14px; border-bottom: 1px solid var(--vscode-panel-border, #444); }
    .entity-header-title { font-size: 1.45em; font-weight: 600; line-height: 1.2; color: var(--vscode-foreground); }
    .entity-header-fields { display: flex; flex-wrap: wrap; gap: 22px 32px; }
    .entity-header-field { display: flex; flex-direction: column; gap: 4px; min-width: 180px; }
    .entity-header-field-label { font-size: 0.72em; text-transform: uppercase; letter-spacing: 0.07em; opacity: 0.55; }
    .entity-header-field-value-row { display: flex; align-items: center; gap: 6px; }
    .entity-header-field-value { font-family: var(--vscode-editor-font-family, monospace); font-size: 0.92em; opacity: 0.92; user-select: all; }
    .entity-header-field-value.is-name { font-family: inherit; font-size: 1em; opacity: 1; font-weight: 500; }
    .entity-header-field-subline-row { display: flex; align-items: center; gap: 6px; margin-top: 2px; }
    .entity-header-field-subline { font-family: var(--vscode-editor-font-family, monospace); font-size: 0.78em; opacity: 0.55; user-select: all; }
    .entity-header-field-badge { display: inline-block; padding: 3px 10px; border-radius: 4px; font-weight: 600; font-size: 0.85em; letter-spacing: 0.02em; text-transform: capitalize; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
    .entity-header-field-badge[data-tone="employment"] { background: rgba(74,141,240,0.30); color: #9bbef5; }
    .entity-header-field-badge[data-tone="workload"]   { background: rgba(209,134,22,0.35); color: #ffb84d; }
    .entity-header-field-badge[data-tone="customer"]   { background: rgba(63,185,80,0.30); color: #7ee2b6; }
    /* Pipeline run status tones — keyed by RunStatus values from
       aurelion-backplane/internal/core/orchestrator/model.go. */
    .entity-header-field-badge[data-tone="pending"]        { background: rgba(160,160,160,0.25); color: #c8c8c8; }
    .entity-header-field-badge[data-tone="running"]        { background: rgba(74,141,240,0.30); color: #9bbef5; }
    .entity-header-field-badge[data-tone="awaiting_event"] { background: rgba(204,121,0,0.30);  color: #ffb84d; }
    .entity-header-field-badge[data-tone="cancelling"]     { background: rgba(204,121,0,0.30);  color: #ffb84d; }
    .entity-header-field-badge[data-tone="completed"]      { background: rgba(63,185,80,0.30);  color: #7ee2b6; }
    .entity-header-field-badge[data-tone="failed"]         { background: rgba(248,81,73,0.30);  color: #ff8b8e; }
    .entity-header-field-badge[data-tone="failed_timeout"] { background: rgba(248,81,73,0.30);  color: #ff8b8e; }
    .entity-header-field-badge[data-tone="cancelled"]      { background: rgba(120,120,120,0.30); color: #b5b5b5; }
    /* Trigger source tones — http/mq/schedule/retry. */
    .entity-header-field-badge[data-tone="http"]     { background: rgba(74,141,240,0.30); color: #9bbef5; }
    .entity-header-field-badge[data-tone="mq"]       { background: rgba(196,113,237,0.30); color: #d9a6ff; }
    .entity-header-field-badge[data-tone="schedule"] { background: rgba(63,185,80,0.30); color: #7ee2b6; }
    .entity-header-field-badge[data-tone="retry"]    { background: rgba(204,121,0,0.30); color: #ffb84d; }
    .ts-input { opacity: 1; transition: opacity 0.12s ease-out; }
    .ts-input.is-empty { opacity: 0.45; }
    .ts-input.is-empty:focus, .ts-input.is-empty:hover { opacity: 0.85; }
    .panel-toolbar { display: none; justify-content: flex-end; gap: 8px; padding: 0 0 8px; }
    tr[data-tone="closed"] .badge { background: var(--vscode-charts-orange, #d18616); color: #1e1e1e; }
    .refresh-btn { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-input-border, #555); border-radius: 3px; padding: 3px 10px; font-family: inherit; font-size: 0.85em; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; opacity: 0.78; transition: background 0.12s, opacity 0.12s; }
    .refresh-btn:hover { opacity: 1; background: var(--vscode-toolbar-hoverBackground, rgba(255,255,255,0.06)); }
    .refresh-btn:active { background: var(--vscode-button-background, rgba(255,255,255,0.12)); }
    .refresh-btn svg { width: 12px; height: 12px; }
    .refresh-btn.is-refreshing { background: var(--vscode-button-background, rgba(80,140,240,0.18)); color: var(--vscode-button-foreground, var(--vscode-foreground)); border-color: var(--vscode-button-background, var(--vscode-input-border, #555)); opacity: 1; cursor: progress; }
    .refresh-btn.is-refreshing svg { animation: spin 0.7s linear infinite; }
    .refresh-btn[disabled] { cursor: progress; }
    @keyframes spin { 100% { transform: rotate(360deg); } }
  </style>
</head>
<body>
  <!-- Spinner is visible by default so the loading state is on screen
       the instant the webview HTML loads, BEFORE the controller's
       'loading' message arrives. setStatus() in panel-webview.js hides
       it on 'update' / 'error' / 'idle' / 'empty'. -->
  <div id="status"><span id="status-spinner" class="panel-spinner"></span><span id="status-text">Loading…</span></div>
  <div id="app-header" class="app-header">
    <div class="app-header-text">
      <input id="app-header-name" class="edit-input app-header-name" type="text" data-field-id="kv-name" autocomplete="off" />
      <span id="app-header-code" class="app-header-code"></span>
      <span id="app-header-uuid" class="app-header-uuid" title="Application UUID"></span>
      <button id="copy-uuid-btn" class="copy-btn" type="button" title="Copy UUID" aria-label="Copy UUID">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
          <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.3" />
          <path d="M3 11 L3 3 Q3 2 4 2 L11 2" />
        </svg>
      </button>
    </div>
    <div id="app-header-actions" class="app-header-actions">
      <div id="app-header-toggle-slot"></div>
      <span id="save-status"></span>
      <button id="save-btn" disabled>Save changes</button>
    </div>
  </div>
  <div id="entity-header" class="entity-header">
    <div id="entity-header-title" class="entity-header-title"></div>
    <div id="entity-header-fields" class="entity-header-fields"></div>
  </div>
  <div id="app-body" class="app-body">
    <div class="app-body-tags">
      <div class="app-body-section-label">Required connector tags</div>
      <div id="app-body-tags-slot"></div>
    </div>
    <div class="app-body-dates">
      <div class="app-body-date">
        <div class="app-body-section-label">Created</div>
        <div id="app-body-created" class="app-body-date-value"></div>
      </div>
      <div class="app-body-date">
        <div class="app-body-section-label">Updated</div>
        <div id="app-body-updated" class="app-body-date-value"></div>
      </div>
    </div>
  </div>
  <div id="panel-toolbar" class="panel-toolbar">
    <button id="clear-filters-btn" class="refresh-btn" type="button" title="Clear all filters" aria-label="Clear filters">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2 3 L14 3 L10 8.5 L10 13 L6 13 L6 8.5 Z" />
        <line x1="3.5" y1="13" x2="12.5" y2="3" stroke-width="1.4" />
      </svg>
      <span>Clear filters</span>
    </button>
    <button id="refresh-btn" class="refresh-btn" type="button" title="Refresh" aria-label="Refresh">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M13.5 7.5 a5.5 5.5 0 1 1 -1.4 -3.6" />
        <path d="M13.5 1.5 L13.5 4.5 L10.5 4.5" />
      </svg>
      <span id="refresh-btn-label">Refresh</span>
    </button>
  </div>
  <div id="tab-bar" style="display:none; padding:0 0 12px; gap:0; border-bottom:1px solid var(--vscode-panel-border,#444); flex-wrap:wrap;"></div>
  <div id="filter-bar" style="display:none; padding: 0 0 10px;">
    <div id="filter-inputs" style="display:flex; gap:16px; flex-wrap:wrap;"></div>
    <div id="ts-filter" style="display:none;">
      <hr style="border:none; border-top:1px solid var(--vscode-panel-border,#444); margin: 4px 0 8px;" />
      <label style="display:block; font-size:0.8em; opacity:0.6; margin-bottom:6px; text-transform:uppercase; letter-spacing:0.05em;">Time Period (UTC)</label>
      <div style="display:flex; gap:16px; flex-wrap:wrap; align-items:center;">
        <div>
          <span style="font-size:0.85em; opacity:0.7; margin-right:4px;">From</span>
          <input id="ts-from" class="ts-input is-empty" type="datetime-local"
            style="padding:3px 6px; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border,#555); border-radius:3px; font-size:inherit; color-scheme:dark;" />
        </div>
        <div>
          <span style="font-size:0.85em; opacity:0.7; margin-right:4px;">To</span>
          <input id="ts-to" class="ts-input is-empty" type="datetime-local"
            style="padding:3px 6px; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border,#555); border-radius:3px; font-size:inherit; color-scheme:dark;" />
        </div>
      </div>
    </div>
  </div>
  <table id="rows-table" style="display:none">
    <thead id="thead"><tr></tr></thead>
    <tbody id="rows"></tbody>
  </table>
  <div id="pre-dag-extra"></div>
  <div id="dag-container" style="display:none">
    <!-- View switcher: Tree (cytoscape DAG) | Text (raw YAML source).
         The tab-bar is shown only when the payload carries sourceCode;
         otherwise we render just the DAG, no chrome. -->
    <div id="dag-tabs" class="dag-tabs" style="display:none">
      <button type="button" class="dag-tab is-active" data-view="tree">Tree</button>
      <button type="button" class="dag-tab" data-view="text">Text</button>
    </div>
    <div id="dag-graph">
      <button id="dag-recenter" type="button" title="Fit to view (centre + zoom)" aria-label="Fit to view">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2 5 V2 H5" />
          <path d="M11 2 H14 V5" />
          <path d="M14 11 V14 H11" />
          <path d="M5 14 H2 V11" />
          <circle cx="8" cy="8" r="2" />
        </svg>
      </button>
      <div id="dag-popup">
        <div id="dag-args-title"></div>
        <div id="dag-args-label" class="dag-popup-section-label">Args</div>
        <pre id="dag-args"></pre>
        <div id="dag-result-label" class="dag-popup-section-label">Result</div>
        <pre id="dag-result"></pre>
      </div>
    </div>
    <pre id="dag-source" class="dag-source" style="display:none"></pre>
    <div id="dag-empty">No steps</div>
  </div>
  <div id="app-target"></div>
  <div id="extra-sections"></div>
  <script src="${cytoscapeUri}"></script>
  <script src="${dagreUri}"></script>
  <script src="${cytoscapeDagreUri}"></script>
  <script src="${scriptUri}"></script>
</body>
</html>`
}
