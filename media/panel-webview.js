// Webview script for Aurelion detail panels.
// Loaded as an external file so VS Code's CSP allows it via cspSource.
(function () {
  const vscode = acquireVsCodeApi();
  const statusEl = document.getElementById('status');
  const statusSpinnerEl = document.getElementById('status-spinner');
  const statusTextEl = document.getElementById('status-text');

  // The spinner is visible from the moment the JS module evaluates.
  // We force a show + timestamp reset here so that:
  //   - HTML default state ("visible") becomes the baseline regardless
  //     of any retained-context residue (`retainContextWhenHidden: true`
  //     keeps a panel's DOM around across reveals);
  //   - the MIN_VISIBLE_MS floor is measured from "JS started running"
  //     not from "module first loaded hours ago".
  const MIN_VISIBLE_MS = 600;
  let spinnerShownAt = 0;
  let pendingHideTimer = null;

  function showSpinner() {
    if (pendingHideTimer !== null) {
      clearTimeout(pendingHideTimer);
      pendingHideTimer = null;
    }
    if (statusSpinnerEl) { statusSpinnerEl.classList.remove('is-hidden'); }
    spinnerShownAt = Date.now();
  }

  function hideSpinnerNow() {
    if (statusSpinnerEl) { statusSpinnerEl.classList.add('is-hidden'); }
    pendingHideTimer = null;
  }

  function scheduleHideSpinner() {
    // Even if the spinner is already hidden we still walk the timing
    // path — the loading state may come from the HTML default before
    // any `loading` message arrived, in which case spinnerShownAt is
    // already accurate.
    const elapsed = Date.now() - spinnerShownAt;
    if (elapsed >= MIN_VISIBLE_MS) {
      hideSpinnerNow();
      return;
    }
    if (pendingHideTimer !== null) {
      clearTimeout(pendingHideTimer);
    }
    pendingHideTimer = setTimeout(hideSpinnerNow, MIN_VISIBLE_MS - elapsed);
  }

  // Initial: force the spinner visible the instant this script runs.
  // This makes the spinner appear even on warm-cache panels where the
  // backplane fetch finishes before the controller's 'loading' message
  // makes it across the postMessage boundary.
  showSpinner();

  // Single entry point for the status banner — text + spinner toggle.
  // `kind`: 'loading' shows the spinner; 'error' / 'idle' / 'empty' hide it
  // (subject to the MIN_VISIBLE_MS floor so the spinner is actually perceivable).
  function setStatus(text, kind) {
    if (statusTextEl) { statusTextEl.textContent = text; }
    if (kind === 'loading') { showSpinner(); }
    else                    { scheduleHideSpinner(); }
    if (!statusTextEl) { statusEl.textContent = text; }
  }

  // ── DAG state ────────────────────────────────────────────────────────────────
  let cy = null;
  let selectedNode = null;
  const dagContainerEl = document.getElementById('dag-container');
  const dagGraphEl = document.getElementById('dag-graph');
  const dagPopupEl = document.getElementById('dag-popup');
  const dagArgsTitleEl = document.getElementById('dag-args-title');
  const dagArgsLabelEl = document.getElementById('dag-args-label');
  const dagArgsEl = document.getElementById('dag-args');
  const dagResultLabelEl = document.getElementById('dag-result-label');
  const dagResultEl = document.getElementById('dag-result');
  const dagEmptyEl = document.getElementById('dag-empty');
  const dagTabsEl = document.getElementById('dag-tabs');
  const dagSourceEl = document.getElementById('dag-source');
  const dagRecenterEl = document.getElementById('dag-recenter');
  // Fit-to-view button: snaps the graph back to the dagre-laid bbox,
  // recovering from "zoomed into a single pixel" or "panned off-canvas".
  // No-op if cytoscape hasn't been created for this panel yet.
  if (dagRecenterEl) {
    dagRecenterEl.addEventListener('click', function () {
      if (cy) {
        cy.fit(undefined, 24);
      }
    });
  }
  // Tab buttons wire up once at module load. setView is the single
  // entry point that swaps which pane is visible — kept idempotent so
  // it can be called from message handlers freely.
  if (dagTabsEl) {
    dagTabsEl.addEventListener('click', function (e) {
      const btn = e.target.closest('.dag-tab');
      if (!btn) { return; }
      setDagView(btn.dataset.view);
    });
  }
  function setDagView(view) {
    if (view !== 'tree' && view !== 'text') { view = 'tree'; }
    if (dagGraphEl)  { dagGraphEl.style.display  = view === 'tree' ? '' : 'none'; }
    if (dagSourceEl) { dagSourceEl.style.display = view === 'text' ? 'block' : 'none'; }
    if (dagTabsEl) {
      const btns = dagTabsEl.querySelectorAll('.dag-tab');
      for (let i = 0; i < btns.length; i++) {
        if (btns[i].dataset.view === view) { btns[i].classList.add('is-active'); }
        else                               { btns[i].classList.remove('is-active'); }
      }
    }
  }

  // First-render animation flag — per panel (each webview IIFE is a separate instance)
  var hasRenderedOnce = false;

  function renderDag(dag) {
    // Destroy previous instance
    if (cy) { cy.stop(); cy.destroy(); cy = null; }

    dagContainerEl.style.display = 'flex';

    if (!dag || !dag.elements || dag.elements.length === 0) {
      dagGraphEl.style.display = 'none';
      if (dagArgsTitleEl)    { dagArgsTitleEl.style.display = 'none'; }
      if (dagArgsLabelEl)    { dagArgsLabelEl.style.display = 'none'; }
      dagArgsEl.style.display = 'none';
      if (dagResultLabelEl)  { dagResultLabelEl.style.display = 'none'; }
      if (dagResultEl)       { dagResultEl.style.display = 'none'; }
      dagEmptyEl.style.display = 'block';
      return;
    }

    dagGraphEl.style.display = '';
    if (dagArgsTitleEl)    { dagArgsTitleEl.style.display = 'none'; }
    if (dagArgsLabelEl)    { dagArgsLabelEl.style.display = 'none'; }
    dagArgsEl.style.display = 'none';
    if (dagResultLabelEl)  { dagResultLabelEl.style.display = 'none'; }
    if (dagResultEl)       { dagResultEl.style.display = 'none'; }
    dagEmptyEl.style.display = 'none';

    // Warn on dangling requires (also forwarded to OutputChannel via postMessage)
    (dag.warnings || []).forEach(function (w) {
      console.warn('[aurelion-dag]', w);
      vscode.postMessage({ type: 'dagWarning', message: w });
    });


    // Cytoscape canvas style strings do NOT resolve CSS var() — resolve all values
    // once from the body's computed style, with safe fallbacks for missing themes.
    var bodyStyle = getComputedStyle(document.body);
    function cssVar(name, fallback) {
      var v = bodyStyle.getPropertyValue(name).trim();
      return v || fallback;
    }
    var fontFamily = cssVar('--vscode-font-family', 'sans-serif');
    // Default node look — hand-picked, NOT theme-derived: VS Code
    // variables drift between themes and most dark themes tint the
    // `inactiveSelection` background blue, which is the "ugly blue"
    // complaint. Hardcoding a neutral graphite keeps the graph
    // consistent everywhere.
    //
    //   nodeBg     — deep graphite; reads as a flat operator panel
    //                (NOT the night-sky purple-blue of VS Code defaults)
    //   nodeBorder — barely-there hairline so the node has an edge
    //                without competing with the fill
    //   nodeText   — cool off-white, picked for contrast on graphite
    var nodeBg = '#23272d';
    var nodeBorder = 'rgba(190,190,190,0.22)';
    var nodeText = '#e6e6e6';
    var warnBorder = cssVar('--vscode-editorWarning-foreground', '#cca700');
    var errorBorder = cssVar('--vscode-errorForeground', '#f48771');
    var edgeColor = 'rgba(190,190,190,0.40)';
    var focusBorder = cssVar('--vscode-focusBorder', '#007fd4');
    // ── Tone palette ────────────────────────────────────────────────────────────
    // Same RGBA buckets the steps-table status badges use, so the DAG
    // and any tabular step view stay visually consistent. See the
    // `.status-online / .status-offline / .status-warning / .status-neutral`
    // CSS rules in panelHtml.ts.
    // Node-label `color` sits OVER the node fill, so we use lighter
    // shades of each hue than the steps-table badges do — the badge
    // text reads on the page bg, the node text reads on its own tinted
    // fill and needs more vertical contrast to stay legible.
    var toneSuccessBg     = 'rgba(35,134,54,0.22)';
    var toneSuccessBorder = 'rgba(63,185,80,0.55)';
    var toneSuccessText   = '#a9efc5';
    var toneDangerBg      = 'rgba(248,81,73,0.16)';
    var toneDangerBorder  = 'rgba(248,81,73,0.55)';
    var toneDangerText    = '#ffb5b5';
    var toneWarnBg        = 'rgba(204,121,0,0.20)';
    var toneWarnBorder    = 'rgba(204,121,0,0.55)';
    var toneWarnText      = '#ffd49d';
    var toneNeutralBg     = 'rgba(160,160,160,0.18)';
    var toneNeutralBorder = 'rgba(160,160,160,0.45)';
    var toneNeutralText   = '#e6e6e6';

    var shouldAnimate = !hasRenderedOnce;

    cy = cytoscape({
      container: dagGraphEl,
      elements: dag.elements,
      style: [
        {
          selector: 'node',
          style: {
            'shape': 'round-rectangle',
            'background-color': nodeBg,
            'border-color': nodeBorder,
            'border-width': 1.2,
            'color': nodeText,
            'label': 'data(label)',
            'text-wrap': 'wrap',
            'text-max-width': 200,
            'text-valign': 'center',
            'text-halign': 'center',
            'padding': '14px',
            'width': 'label',
            'height': 'label',
            'font-size': 12.5,
            'font-weight': 500,
            'line-height': 1.35,
            'font-family': fontFamily,
          },
        },
        {
          selector: 'node[kind="wait_for_event"]',
          style: { 'border-color': warnBorder },
        },
        {
          selector: 'node[kind="unknown"]',
          style: { 'border-color': errorBorder },
        },
        // ── Status selectors (override kind). NOTE: no spaces around `=` —
        // cytoscape's attribute selector parser rejects `[attr = "v"]` silently
        // and the rule never applies. Must be `[attr="v"]`.
        // Each status maps to the same tone bucket as the steps-table badge.
        {
          selector: 'node[status="pending"]',
          style: { 'background-color': toneWarnBg, 'border-color': toneWarnBorder, 'color': toneWarnText, 'opacity': 0.75 },
        },
        {
          selector: 'node[status="running"]',
          style: { 'background-color': toneWarnBg, 'border-color': toneWarnBorder, 'color': toneWarnText, 'border-width': 3 },
        },
        {
          selector: 'node[status="awaiting_event"]',
          style: { 'background-color': toneWarnBg, 'border-color': toneWarnBorder, 'color': toneWarnText, 'border-style': 'dashed' },
        },
        {
          selector: 'node[status="cancelling"]',
          style: { 'background-color': toneWarnBg, 'border-color': toneWarnBorder, 'color': toneWarnText },
        },
        {
          selector: 'node[status="completed"]',
          style: { 'background-color': toneSuccessBg, 'border-color': toneSuccessBorder, 'color': toneSuccessText },
        },
        {
          selector: 'node[status="failed"], node[status="failed_timeout"]',
          style: { 'background-color': toneDangerBg, 'border-color': toneDangerBorder, 'color': toneDangerText, 'border-width': 3 },
        },
        {
          selector: 'node[status="aborted"], node[status="cancelled"], node[status="superseded"], node[status="suppressed"], node[status="skipped"]',
          style: { 'background-color': toneNeutralBg, 'border-color': toneNeutralBorder, 'color': toneNeutralText, 'opacity': 0.85 },
        },
        // "Did not run" — definition-only step that was never executed
        // (e.g. downstream of an early cancel). Dashed outline + lower
        // opacity tell the operator: this isn't a step that ran-and-stopped,
        // it's a step the run never reached. Overrides the neutral fill.
        {
          selector: 'node[did_run="false"]',
          style: { 'border-style': 'dashed', 'opacity': 0.5 },
        },
        // ── Hover class ───────────────────────────────────────────────────────
        {
          selector: 'node.hover',
          style: { 'border-width': 2, 'border-color': focusBorder },
        },
        // ── Selected class ────────────────────────────────────────────────────
        // Persists after click until the user taps the background or
        // selects a different node. Overrides hover so clicking +
        // hovering reads cleanly.
        {
          selector: 'node.selected',
          style: { 'border-width': 2.5, 'border-color': focusBorder },
        },
        {
          selector: 'edge',
          style: {
            'curve-style': 'bezier',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 1.1,
            'width': 1.4,
            'line-color': edgeColor,
            'target-arrow-color': edgeColor,
            'opacity': 0.85,
          },
        },
      ],
      layout: {
        name: 'dagre',
        rankDir: 'TB',
        ranker: 'tight-tree',
        nodeSep: 48,
        rankSep: 72,
        fit: true,
        padding: 24,
        animate: shouldAnimate,
        animationDuration: shouldAnimate ? 200 : 0,
      },
    });

    // Flip first-render flag after layout starts
    hasRenderedOnce = true;

    // Force a fit pass after the first layout settles.
    cy.one('layoutstop', function () { cy.fit(undefined, 20); });

    // ── Hover cursor ──────────────────────────────────────────────────────────
    cy.on('mouseover', 'node', function () {
      dagGraphEl.style.cursor = 'pointer';
      cy.$(':selected').removeClass('hover');
    });
    cy.on('mouseover', 'node', function (evt) {
      evt.target.addClass('hover');
    });
    cy.on('mouseout', 'node', function (evt) {
      evt.target.removeClass('hover');
      dagGraphEl.style.cursor = '';
    });

    var argsByStep = dag.argsByStep || {};
    var isRunDag = dag.isRunDag || false;

    function hideDagArgs() {
      if (dagArgsTitleEl) {
        dagArgsTitleEl.textContent = '';
        dagArgsTitleEl.style.display = 'none';
      }
      if (dagArgsLabelEl)   { dagArgsLabelEl.style.display = 'none'; }
      dagArgsEl.style.display = 'none';
      dagArgsEl.textContent = '';
      if (dagResultLabelEl) { dagResultLabelEl.style.display = 'none'; }
      if (dagResultEl)      { dagResultEl.style.display = 'none'; dagResultEl.textContent = ''; }
      if (dagPopupEl)       { dagPopupEl.style.display = 'none'; }
      selectedNode = null;
      cy.$('node.selected').removeClass('selected');
    }

    // Anchor the popup next to the node's rendered bounding box.
    // Prefer the right side; flip to the left when it would clip;
    // clamp vertically so it stays inside the graph card.
    function positionPopup(node) {
      if (!dagPopupEl || !node || node.removed()) { return; }
      const bb = node.renderedBoundingBox();
      const cw = dagGraphEl.clientWidth;
      const ch = dagGraphEl.clientHeight;
      const pad = 12;
      // Force layout so offsetWidth/offsetHeight reflect the just-shown popup.
      dagPopupEl.style.left = '0px';
      dagPopupEl.style.top = '0px';
      const pw = dagPopupEl.offsetWidth || 280;
      const ph = dagPopupEl.offsetHeight || 160;
      let left = bb.x2 + pad;
      if (left + pw > cw - 8) {
        left = bb.x1 - pw - pad;
      }
      if (left < 8) { left = 8; }
      let top = bb.y1;
      if (top + ph > ch - 8) { top = Math.max(8, ch - ph - 8); }
      dagPopupEl.style.left = left + 'px';
      dagPopupEl.style.top = top + 'px';
    }

    // Keep popup glued to the node during pan / zoom / viewport resize.
    cy.on('pan zoom resize', function () {
      if (selectedNode && dagPopupEl && dagPopupEl.style.display === 'block') {
        positionPopup(selectedNode);
      }
    });

    cy.on('tap', 'node', function (evt) {
      var stepName = evt.target.data('name');
      var entry = argsByStep[stepName];
      var stepId = (entry && entry.step_id) || null;
      var didRun = evt.target.data('did_run');

      // Single-select highlight.
      cy.$('node.selected').removeClass('selected');
      evt.target.addClass('selected');
      selectedNode = evt.target;

      if (dagArgsTitleEl) {
        // Title block is structured HTML: a step name on top, optional
        // started/finished meta lines, and an optional warning row for
        // orphan steps. A divider sits between the title and args.
        var parts = ['<div class="dag-popup-step">' + escapeHtml(stepName) + '</div>'];
        if (isRunDag && didRun === 'true' && entry) {
          if (entry.started_at) {
            parts.push(
              '<div class="dag-popup-meta">' +
                '<span class="dag-popup-meta-label">Started</span>' +
                '<span class="dag-popup-meta-value">' + escapeHtml(formatTsForPopup(entry.started_at)) + '</span>' +
              '</div>'
            );
          }
          if (entry.finished_at) {
            parts.push(
              '<div class="dag-popup-meta">' +
                '<span class="dag-popup-meta-label">Finished</span>' +
                '<span class="dag-popup-meta-value">' + escapeHtml(formatTsForPopup(entry.finished_at)) + '</span>' +
              '</div>'
            );
          }
        }
        if (isRunDag && didRun === 'false') {
          parts.push('<div class="dag-popup-warn">did not run — planned args (unresolved)</div>');
        }
        parts.push('<div class="dag-popup-divider"></div>');
        dagArgsTitleEl.innerHTML = parts.join('');
        dagArgsTitleEl.style.display = 'block';
      }

      // For a run DAG node that has resolved args/result already in
      // entry (since pipelineRunDetailRenderer populates them from
      // run.steps[]), render directly — no second round-trip.
      // Definition-DAG nodes always render inline (entry carries
      // static or sentinel data).
      if (isRunDag && entry && (entry.args !== undefined || entry.result !== undefined)) {
        showJsonBlock(dagArgsEl, dagArgsLabelEl, entry.args, 'Args');
        showJsonBlock(dagResultEl, dagResultLabelEl, entry.result, 'Result');
        if (dagPopupEl) { dagPopupEl.style.display = 'block'; }
        positionPopup(selectedNode);
        return;
      }

      if (isRunDag && stepId !== null) {
        // Fallback path — run had a step_run but the payload didn't
        // carry args/result (older backplane / partial state).
        dagArgsEl.classList.remove('json-block');
        dagArgsEl.textContent = 'Loading...';
        dagArgsEl.style.display = 'block';
        if (dagArgsLabelEl)   { dagArgsLabelEl.style.display = 'block'; dagArgsLabelEl.textContent = 'Args'; }
        if (dagResultLabelEl) { dagResultLabelEl.style.display = 'none'; }
        if (dagResultEl)      { dagResultEl.style.display = 'none'; }
        if (dagPopupEl) { dagPopupEl.style.display = 'block'; }
        positionPopup(selectedNode);
        vscode.postMessage({ type: 'dagNodeClick', stepName: stepName, stepId: stepId });
      } else {
        // Definition-DAG path (no run) — show YAML planned args only;
        // there is no Result for a step that never executed.
        renderDagArgsValue(entry);
        dagArgsEl.style.display = 'block';
        if (dagArgsLabelEl)   { dagArgsLabelEl.style.display = 'block'; dagArgsLabelEl.textContent = didRun === 'false' ? 'Planned args' : 'Args'; }
        if (dagResultLabelEl) { dagResultLabelEl.style.display = 'none'; }
        if (dagResultEl)      { dagResultEl.style.display = 'none'; }
        if (dagPopupEl) { dagPopupEl.style.display = 'block'; }
        positionPopup(selectedNode);
        vscode.postMessage({ type: 'dagNodeClick', stepName: stepName, stepId: stepId });
      }
    });

    // Click on empty graph area dismisses the popup.
    cy.on('tap', function (evt) {
      if (evt.target === cy) {
        hideDagArgs();
      }
    });
  }
  const tableEl = document.getElementById('rows-table');
  const theadRow = document.querySelector('#thead tr');
  const tbodyEl = document.getElementById('rows');
  const extraSectionsEl = document.getElementById('extra-sections');
  const appTargetEl = document.getElementById('app-target');
  const preDagExtraEl = document.getElementById('pre-dag-extra');
  const filterBar = document.getElementById('filter-bar');
  const filterInputsEl = document.getElementById('filter-inputs');
  const tsFilter = document.getElementById('ts-filter');
  const tsFrom = document.getElementById('ts-from');
  const tsTo = document.getElementById('ts-to');
  const saveBtn = document.getElementById('save-btn');
  const saveStatus = document.getElementById('save-status');
  const tabBarEl = document.getElementById('tab-bar');
  const appHeaderEl = document.getElementById('app-header');
  const appHeaderNameEl = document.getElementById('app-header-name');
  const appHeaderCodeEl = document.getElementById('app-header-code');
  const appHeaderToggleSlot = document.getElementById('app-header-toggle-slot');
  const appHeaderUuidEl = document.getElementById('app-header-uuid');
  const copyUuidBtn = document.getElementById('copy-uuid-btn');
  const entityHeaderEl = document.getElementById('entity-header');
  const entityHeaderTitleEl = document.getElementById('entity-header-title');
  const entityHeaderFieldsEl = document.getElementById('entity-header-fields');
  const panelToolbarEl = document.getElementById('panel-toolbar');
  const clearFiltersBtnEl = document.getElementById('clear-filters-btn');
  const refreshBtnEl = document.getElementById('refresh-btn');
  const refreshBtnLabelEl = document.getElementById('refresh-btn-label');
  if (clearFiltersBtnEl) {
    clearFiltersBtnEl.addEventListener('click', function () {
      activeFilters.forEach(function (f) { if (typeof f.reset === 'function') { f.reset(); } });
      if (tsFrom) { tsFrom.value = ''; syncTsInputEmptiness(tsFrom); }
      if (tsTo)   { tsTo.value   = ''; syncTsInputEmptiness(tsTo); }
      applyFilters();
    });
  }
  let refreshStartedAt = 0;
  const REFRESH_MIN_SPIN_MS = 500;
  function setRefreshState(isRefreshing) {
    if (!refreshBtnEl) { return; }
    refreshBtnEl.classList.toggle('is-refreshing', isRefreshing);
    refreshBtnEl.disabled = isRefreshing;
    if (refreshBtnLabelEl) {
      refreshBtnLabelEl.textContent = isRefreshing ? 'Refreshing…' : 'Refresh';
    }
  }
  if (refreshBtnEl) {
    refreshBtnEl.addEventListener('click', function () {
      if (refreshBtnEl.disabled) { return; }
      refreshStartedAt = Date.now();
      setRefreshState(true);
      vscode.postMessage({ type: 'refresh' });
    });
  }
  function finishRefreshAfterMin() {
    if (!refreshBtnEl || !refreshBtnEl.classList.contains('is-refreshing')) { return; }
    const elapsed = Date.now() - refreshStartedAt;
    const remaining = Math.max(0, REFRESH_MIN_SPIN_MS - elapsed);
    setTimeout(function () { setRefreshState(false); }, remaining);
  }
  const appBodyEl = document.getElementById('app-body');
  const appBodyTagsSlot = document.getElementById('app-body-tags-slot');
  const appBodyCreatedEl = document.getElementById('app-body-created');
  const appBodyUpdatedEl = document.getElementById('app-body-updated');
  let activeAppId = undefined;
  let originalEditValues = {};

  // ── Edit support ────────────────────────────────────────────────────────────

  function readEditValue(el) {
    if (el && el.type === 'checkbox') {
      return el.checked ? 'true' : 'false';
    }
    return el ? el.value : '';
  }

  // editScope: every container that can host an .edit-input or a
  // .tags-editor. Picks up both the kv table and the application's
  // custom header / body layout.
  const editScopes = [tbodyEl, appHeaderEl, appBodyEl];

  function eachEditScope(callback) {
    editScopes.forEach(function (scope) {
      if (scope) { callback(scope); }
    });
  }

  function checkEditDirty() {
    let dirty = false;
    eachEditScope(function (scope) {
      scope.querySelectorAll('.edit-input').forEach(function (el) {
        if (originalEditValues[el.dataset.fieldId] !== readEditValue(el)) { dirty = true; }
      });
      scope.querySelectorAll('.tags-editor').forEach(function (ed) {
        const current = readChipsFromEditor(ed).join(',');
        if (originalEditValues[ed.dataset.fieldId] !== current) { dirty = true; }
      });
    });
    saveBtn.disabled = !dirty;
  }

  function onEditEvent(e) {
    if (e.target && e.target.classList && e.target.classList.contains('edit-input')) {
      checkEditDirty();
    }
  }
  eachEditScope(function (scope) {
    scope.addEventListener('input', onEditEvent);
    scope.addEventListener('change', onEditEvent);
    scope.addEventListener('chipschange', checkEditDirty);
  });

  // ── Unified filter state ─────────────────────────────────────────────────────
  // activeFilters: Array<{ columnIndex: number; inputEl: HTMLInputElement }>
  let activeFilters = [];
  let activeFilterByTs = false;

  function applyFilters() {
    const fromMs = tsFrom && tsFrom.value ? new Date(tsFrom.value + 'Z').getTime() : null;
    const toMs = tsTo && tsTo.value ? new Date(tsTo.value + 'Z').getTime() : null;

    Array.from(tbodyEl.querySelectorAll('tr')).forEach(function (tr) {
      let visible = true;

      activeFilters.forEach(function (f, i) {
        const raw = f.inputEl.value;
        const cellRaw = tr.dataset['filter' + i] || '';
        if (f.kind === 'toggleNonEmpty') {
          if (raw === 'mapped' && (!cellRaw || cellRaw === '—')) { visible = false; }
          if (raw === 'unmapped' && cellRaw && cellRaw !== '—')  { visible = false; }
          return;
        }
        if (!raw) { return; }
        const sensitive = f.ciRef ? f.ciRef() : false;
        const query = sensitive ? raw : raw.toLowerCase();
        const cellVal = sensitive ? cellRaw : cellRaw.toLowerCase();
        if (!cellVal.includes(query)) { visible = false; }
      });

      // Timestamp range
      if (activeFilterByTs && tr.dataset.ts) {
        const rowMs = new Date(tr.dataset.ts).getTime();
        if (fromMs !== null && rowMs < fromMs) { visible = false; }
        if (toMs !== null && rowMs > toMs) { visible = false; }
      }

      tr.style.display = visible ? '' : 'none';
    });
  }

  // Build filter inputs from filters descriptor array.
  // Snapshot current input values + matchCase by label so a Refresh
  // (or any re-render) doesn't wipe what the user has typed.
  function buildFilterInputs(filters) {
    const prev = {};
    activeFilters.forEach(function (f) {
      const lbl = (f.inputEl && f.inputEl.dataset && f.inputEl.dataset.filterLabel) || '';
      if (!lbl) { return; }
      prev[lbl] = { value: f.inputEl.value || '', matchCase: !!(f.ciRef && f.ciRef()) };
    });

    filterInputsEl.innerHTML = '';
    activeFilters = [];

    (filters || []).forEach(function (f, i) {
      const wrapper = document.createElement('div');
      const label = document.createElement('label');
      label.style.cssText = 'display:block; font-size:0.8em; opacity:0.6; margin-bottom:3px; text-transform:uppercase; letter-spacing:0.05em;';
      label.textContent = f.label;

      const row = document.createElement('div');
      row.style.cssText = 'display:flex; align-items:center; gap:6px;';

      // toggleNonEmpty: 3-state select (All / Mapped / Unmapped) — used
      // by columns where the value is either present or rendered as "—".
      if (f.kind === 'toggleNonEmpty') {
        const select = document.createElement('select');
        select.dataset.filterLabel = f.label;
        select.style.cssText = 'padding:4px 8px; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border,#555); border-radius:3px; font-size:inherit;';
        ['All', 'Mapped', 'Unmapped'].forEach(function (label, idx) {
          const opt = document.createElement('option');
          opt.value = idx === 0 ? '' : (idx === 1 ? 'mapped' : 'unmapped');
          opt.textContent = label;
          select.appendChild(opt);
        });
        const restored = prev[f.label];
        if (restored && restored.value) {
          select.value = restored.value;
        }
        select.addEventListener('change', applyFilters);
        row.appendChild(select);
        wrapper.appendChild(label);
        wrapper.appendChild(row);
        filterInputsEl.appendChild(wrapper);
        activeFilters.push({
          columnIndex: f.columnIndex,
          inputEl: select,
          kind: 'toggleNonEmpty',
          reset: function () { select.value = ''; },
        });
        return;
      }

      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Filter by ' + f.label.toLowerCase() + '…';
      input.style.cssText = 'width:220px; padding:4px 8px; background:var(--vscode-input-background); color:var(--vscode-input-foreground); border:1px solid var(--vscode-input-border,#555); border-radius:3px; font-size:inherit;';
      input.dataset.filterLabel = f.label;
      const restored = prev[f.label];
      if (restored && restored.value) {
        input.value = restored.value;
      }

      // Aa = match case toggle — off by default (case insensitive)
      let matchCase = !!(restored && restored.matchCase);
      const ciBtn = document.createElement('button');
      ciBtn.textContent = 'Aa';
      ciBtn.title = 'Match case';
      ciBtn.style.cssText = 'padding:3px 7px; font-size:0.8em; border-radius:3px; cursor:pointer; border:1px solid var(--vscode-input-border,#555); font-family:inherit; transition: opacity 0.1s;';
      function updateCiStyle() {
        ciBtn.style.background = matchCase
          ? 'var(--vscode-button-background)' : 'var(--vscode-input-background)';
        ciBtn.style.color = matchCase
          ? 'var(--vscode-button-foreground)' : 'var(--vscode-foreground)';
        ciBtn.style.opacity = matchCase ? '1' : '0.5';
      }
      updateCiStyle();
      ciBtn.addEventListener('click', function () {
        matchCase = !matchCase;
        updateCiStyle();
        applyFilters();
      });

      input.addEventListener('input', function () {
        // Strip whitespace for correlation-id-style filters (first filter only by convention)
        if (i === 0 && filters.length > 1) {
          const cleaned = input.value.replace(/[ \t\r\n]+/g, '');
          if (cleaned !== input.value) { input.value = cleaned; }
        }
        applyFilters();
      });

      row.appendChild(input);
      row.appendChild(ciBtn);
      wrapper.appendChild(label);
      wrapper.appendChild(row);
      filterInputsEl.appendChild(wrapper);
      activeFilters.push({
        columnIndex: f.columnIndex,
        inputEl: input,
        ciRef: function () { return matchCase; },
        reset: function () {
          input.value = '';
          if (matchCase) {
            matchCase = false;
            updateCiStyle();
          }
        },
      });
    });
  }

  function syncTsInputEmptiness(el) {
    if (!el) { return; }
    el.classList.toggle('is-empty', !el.value);
  }
  if (tsFrom) {
    tsFrom.addEventListener('input', function () { syncTsInputEmptiness(tsFrom); applyFilters(); });
    syncTsInputEmptiness(tsFrom);
  }
  if (tsTo) {
    tsTo.addEventListener('input', function () { syncTsInputEmptiness(tsTo); applyFilters(); });
    syncTsInputEmptiness(tsTo);
  }

  // ── Save (application edit) ──────────────────────────────────────────────────

  // ── Copy UUID ────────────────────────────────────────────────────────────────

  if (copyUuidBtn) {
    copyUuidBtn.addEventListener('click', function () {
      const text = appHeaderUuidEl ? (appHeaderUuidEl.textContent || '').trim() : '';
      if (!text) { return; }
      copyToClipboard(text).then(function () {
        copyUuidBtn.classList.add('copied');
        setTimeout(function () { copyUuidBtn.classList.remove('copied'); }, 1200);
      });
    });
  }

  function copyToClipboard(text) {
    // Modern path: the webview navigator.clipboard works in recent VS
    // Code builds. Fall back to a postMessage so the extension can
    // write through vscode.env.clipboard when the browser API refuses.
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(function () {
        vscode.postMessage({ type: 'copy-to-clipboard', text: text });
      });
    }
    vscode.postMessage({ type: 'copy-to-clipboard', text: text });
    return Promise.resolve();
  }

  saveBtn.addEventListener('click', function () {
    if (!activeAppId) { return; }
    const payload = {};
    eachEditScope(function (scope) {
      scope.querySelectorAll('.edit-input').forEach(function (el) {
        const fid = el.dataset.fieldId;
        if (fid === 'kv-name') { payload.name = el.value.trim(); }
        if (fid === 'kv-is_active') { payload.is_active = readEditValue(el) === 'true'; }
      });
      scope.querySelectorAll('.tags-editor').forEach(function (ed) {
        if (ed.dataset.fieldId === 'kv-required_tags') {
          payload.required_connector_tags = readChipsFromEditor(ed);
        }
      });
    });
    saveStatus.textContent = 'Saving…';
    vscode.postMessage({ type: 'patch', appId: activeAppId, payload: payload });
  });

  // ── Tag chips: read / display / editor ───────────────────────────────────────

  function readChipsFromEditor(editor) {
    return Array.from(editor.querySelectorAll('.chip')).map(function (chip) {
      return chip.dataset.tag || '';
    }).filter(Boolean);
  }

  function renderTagsDisplayHtml(tags) {
    if (!tags || tags.length === 0) {
      return '<span class="chips-empty">(none)</span>';
    }
    return '<span class="chips">' + tags.map(function (t) {
      return '<span class="chip">' + escapeHtml(t) + '</span>';
    }).join('') + '</span>';
  }

  function buildTagsEditor(rowId, initialTags) {
    const editor = document.createElement('div');
    editor.className = 'tags-editor';
    editor.dataset.fieldId = rowId;
    (initialTags || []).forEach(function (t) {
      editor.appendChild(buildChip(t, true, editor));
    });
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'tags-editor-input';
    input.placeholder = 'add tag — Enter to confirm';
    editor.appendChild(input);

    function addTag(value) {
      const v = value.trim();
      if (!v) { return false; }
      const existing = readChipsFromEditor(editor);
      if (existing.indexOf(v) !== -1) { return false; }
      editor.insertBefore(buildChip(v, true, editor), input);
      editor.dispatchEvent(new CustomEvent('chipschange', { bubbles: true }));
      return true;
    }

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        if (addTag(input.value)) {
          input.value = '';
        }
        return;
      }
      if (e.key === 'Backspace' && input.value === '') {
        const chips = editor.querySelectorAll('.chip');
        if (chips.length > 0) {
          chips[chips.length - 1].remove();
          editor.dispatchEvent(new CustomEvent('chipschange', { bubbles: true }));
        }
      }
    });
    input.addEventListener('blur', function () {
      if (input.value.trim() !== '') {
        if (addTag(input.value)) {
          input.value = '';
        }
      }
    });
    editor.addEventListener('click', function (e) {
      if (e.target === editor) { input.focus(); }
    });

    return editor;
  }

  function buildToggle(rowId, initialChecked) {
    const label = document.createElement('label');
    label.className = 'toggle';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'edit-input toggle-input';
    input.dataset.fieldId = rowId;
    input.checked = !!initialChecked;
    const track = document.createElement('span');
    track.className = 'toggle-track';
    const thumb = document.createElement('span');
    thumb.className = 'toggle-thumb';
    track.appendChild(thumb);
    const text = document.createElement('span');
    text.className = 'toggle-label';
    function syncText() {
      text.textContent = input.checked ? 'Active' : 'Inactive';
      text.classList.toggle('is-on', input.checked);
      text.classList.toggle('is-off', !input.checked);
    }
    syncText();
    input.addEventListener('change', syncText);
    label.appendChild(input);
    label.appendChild(track);
    label.appendChild(text);
    return label;
  }

  function buildChip(tag, removable, host) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.dataset.tag = tag;
    chip.appendChild(document.createTextNode(tag));
    if (removable) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'chip-x';
      x.setAttribute('aria-label', 'Remove ' + tag);
      x.textContent = '×';
      x.addEventListener('click', function (e) {
        e.stopPropagation();
        chip.remove();
        if (host) {
          host.dispatchEvent(new CustomEvent('chipschange', { bubbles: true }));
        }
      });
      chip.appendChild(x);
    }
    return chip;
  }

  // ── HTML helpers ─────────────────────────────────────────────────────────────

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ── YAML syntax highlighter ──────────────────────────────────────────────────
  //
  // Line-based, regex-driven. Handles the subset that actually shows up
  // in our pipeline cartridges:
  //   - comments (#-to-eol)
  //   - document separator (---)
  //   - list dashes
  //   - keys (key:, "key":, 'key':)
  //   - quoted strings (single + double)
  //   - numbers, booleans, null, ~
  //   - anchors / aliases (&foo, *foo)
  //   - `${...}` template refs (extra colour so operators spot unresolved templates)
  //
  // No multiline-string block-scalar handling (|, >) — they would
  // require a stateful tokenizer. They render as plain text, which is
  // fine for read-only inspection.
  function escapeForYaml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  function spanWrap(cls, text) {
    return '<span class="' + cls + '">' + escapeForYaml(text) + '</span>';
  }
  // Highlight a YAML *value* (everything after `key: `).
  function highlightYamlValue(raw) {
    // Comment-on-line — only if the # has whitespace or line-start
    // before it (avoid eating # inside URLs/templates).
    var commentMatch = /(^|\s)(#.*)$/.exec(raw);
    var value = raw, comment = '';
    if (commentMatch) {
      value = raw.slice(0, commentMatch.index + commentMatch[1].length);
      comment = commentMatch[2];
    }
    var v = value;
    var html = '';
    var trimmed = v.replace(/\s+$/, '');
    var trailingWs = v.slice(trimmed.length);
    var leading = '';
    var leadMatch = /^(\s+)/.exec(v);
    if (leadMatch) {
      leading = leadMatch[1];
      v = v.slice(leading.length);
      trimmed = trimmed.slice(leading.length);
    }
    if (trimmed === '') {
      html = escapeForYaml(value);
    } else if (/^['"]/.test(trimmed)) {
      // Quoted string — keep the whole quoted span as one token, then
      // overlay ${...} highlighting inside it.
      var quote = trimmed[0];
      var endIdx = trimmed.length - 1;
      // Walk to find the matching quote (respecting \" for double).
      var matched = -1;
      for (var i = 1; i <= endIdx; i++) {
        if (quote === '"' && trimmed[i] === '\\') { i++; continue; }
        if (trimmed[i] === quote) { matched = i; break; }
      }
      if (matched > 0) {
        var inner = trimmed.slice(0, matched + 1);
        var rest = trimmed.slice(matched + 1);
        html = leading + '<span class="yaml-string">' + highlightTemplates(inner) + '</span>' + escapeForYaml(rest) + trailingWs;
      } else {
        html = leading + spanWrap('yaml-string', trimmed) + trailingWs;
      }
    } else if (/^(true|false)\b/i.test(trimmed)) {
      var m = /^(true|false)/i.exec(trimmed);
      html = leading + spanWrap('yaml-bool', m[1]) + escapeForYaml(trimmed.slice(m[1].length)) + trailingWs;
    } else if (/^(null|~)\b/i.test(trimmed)) {
      var n = /^(null|~)/i.exec(trimmed);
      html = leading + spanWrap('yaml-null', n[1]) + escapeForYaml(trimmed.slice(n[1].length)) + trailingWs;
    } else if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(trimmed)) {
      html = leading + spanWrap('yaml-number', trimmed) + trailingWs;
    } else if (/^[&*][A-Za-z0-9_-]+/.test(trimmed)) {
      var a = /^[&*][A-Za-z0-9_-]+/.exec(trimmed);
      html = leading + spanWrap('yaml-anchor', a[0]) + escapeForYaml(trimmed.slice(a[0].length)) + trailingWs;
    } else {
      // Bare scalar: highlight ${...} segments, escape the rest.
      html = leading + highlightTemplates(trimmed) + trailingWs;
    }
    if (comment) { html += spanWrap('yaml-comment', comment); }
    return html;
  }
  // Highlight ${...} inside an arbitrary chunk, escape the rest.
  function highlightTemplates(s) {
    var re = /(\$\{[^}]+\})/g;
    var out = '';
    var last = 0;
    var m;
    while ((m = re.exec(s)) !== null) {
      out += escapeForYaml(s.slice(last, m.index));
      out += spanWrap('yaml-tpl', m[1]);
      last = m.index + m[1].length;
    }
    out += escapeForYaml(s.slice(last));
    return out;
  }
  function highlightYaml(src) {
    var lines = String(src).split('\n');
    var out = [];
    for (var li = 0; li < lines.length; li++) {
      var line = lines[li];
      // Whole-line comment.
      if (/^\s*#/.test(line)) {
        out.push(spanWrap('yaml-comment', line));
        continue;
      }
      // Document separator.
      if (/^---\s*$/.test(line)) {
        out.push(spanWrap('yaml-doc-sep', line));
        continue;
      }
      // Match optional indent, optional list-dash, then either `key:` or just a value.
      var m = /^(\s*)(- )?(.*)$/.exec(line);
      var indent = m[1] || '';
      var dash = m[2] || '';
      var rest = m[3] || '';
      var lineHtml = escapeForYaml(indent);
      if (dash) { lineHtml += spanWrap('yaml-list-dash', dash); }
      // Try `key:` pattern. key is unquoted scalar (no spaces / colons) OR a quoted string.
      var kvMatch = /^("(?:\\.|[^"\\])*"|'(?:[^'\\]|\\.)*'|[A-Za-z0-9_./-]+)\s*:(\s|$)/.exec(rest);
      if (kvMatch) {
        var key = kvMatch[1];
        var afterColon = rest.slice(kvMatch[0].length);
        var sep = kvMatch[0].slice(key.length); // includes ":" + whitespace
        lineHtml += spanWrap('yaml-key', key) + escapeForYaml(sep);
        if (afterColon.length > 0) {
          lineHtml += highlightYamlValue(afterColon);
        }
      } else if (rest.length > 0) {
        // Pure value line (e.g. inside a flow sequence or list item).
        lineHtml += highlightYamlValue(rest);
      }
      out.push(lineHtml);
    }
    return out.join('\n');
  }

  // Syntax-highlight a pre-stringified JSON value. Input is a plain string;
  // output is HTML-safe (all literals are HTML-escaped before wrapping in spans).
  function formatJsonColored(jsonStr) {
    if (jsonStr === null || jsonStr === undefined) { return ''; }
    var s = String(jsonStr)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    // Match: strings (incl. escapes), numbers, booleans, null, and brackets/colons.
    var re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\bnull\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}\[\],])/g;
    return s.replace(re, function (match, str, colon, bool, num, punct) {
      if (str) {
        var cls = colon ? 'json-key' : 'json-string';
        return '<span class="' + cls + '">' + str + '</span>' + (colon || '');
      }
      if (bool) { return '<span class="json-bool">' + bool + '</span>'; }
      if (num) { return '<span class="json-number">' + num + '</span>'; }
      if (punct) { return '<span class="json-punctuation">' + punct + '</span>'; }
      if (match === 'null') { return '<span class="json-null">null</span>'; }
      return match;
    });
  }

  // `2026-05-29T20:24:47.957123Z` → `UTC 2026-05-29 20:24:47.957`.
  // Used inside the DAG popup title — keeps millisecond precision so
  // attempts in the same second order visually.
  function formatTsForPopup(iso) {
    if (iso === null || iso === undefined || iso === '') { return ''; }
    var m = /(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d+))?/.exec(iso);
    if (m === null) { return iso; }
    var ms = m[3] !== undefined ? '.' + (m[3] + '000').slice(0, 3) : '';
    return 'UTC ' + m[1] + ' ' + m[2] + ms;
  }

  // Render a JSON-serializable value into a pre block + toggle its
  // label. Hides both when the value is empty/undefined/null, so the
  // popup stays tight when a step has args but no result yet (or vice
  // versa).
  function showJsonBlock(preEl, labelEl, value, labelText) {
    if (!preEl) { return; }
    var isEmpty = value === undefined || value === null
      || (typeof value === 'object' && Object.keys(value).length === 0);
    if (isEmpty) {
      preEl.style.display = 'none';
      preEl.textContent = '';
      preEl.classList.remove('json-block');
      if (labelEl) { labelEl.style.display = 'none'; }
      return;
    }
    var raw;
    try { raw = JSON.stringify(value, null, 2); }
    catch (_e) {
      preEl.classList.remove('json-block');
      preEl.textContent = '<unserializable>';
      preEl.style.display = 'block';
      if (labelEl) { labelEl.textContent = labelText; labelEl.style.display = 'block'; }
      return;
    }
    preEl.classList.add('json-block');
    preEl.innerHTML = formatJsonColored(raw);
    preEl.style.display = 'block';
    if (labelEl) { labelEl.textContent = labelText; labelEl.style.display = 'block'; }
  }

  // Render a value (any JSON-serializable) into the dag args panel with coloring.
  // Unwrapping rules — surface only the step's args, not the surrounding
  // metadata (status, attempt, started_at, ...):
  //   - sentinel from run-DAG orphan: { definition_args, status, ... }  → take definition_args
  //   - lazy-fetched step detail: { args, result, error, ... }          → take args
  //   - definition-DAG static args: a plain object/scalar               → show as-is
  function renderDagArgsValue(value) {
    var unwrapped = value;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if ('definition_args' in value) {
        unwrapped = value.definition_args;
      } else if ('args' in value && 'status' in value) {
        unwrapped = value.args;
      }
    }
    var raw;
    try {
      raw = JSON.stringify(unwrapped, null, 2);
    } catch (_e) {
      dagArgsEl.textContent = '<unserializable>';
      dagArgsEl.classList.remove('json-block');
      return;
    }
    if (raw === undefined || raw === 'null') {
      dagArgsEl.classList.remove('json-block');
      dagArgsEl.textContent = '(no args)';
      return;
    }
    dagArgsEl.classList.add('json-block');
    dagArgsEl.innerHTML = formatJsonColored(raw);
  }

  function encodeCell(cell) {
    switch (cell.kind) {
      case 'badge':
        return '<span class="badge">' + escapeHtml(cell.value) + '</span>';
      case 'level': {
        const lvl = cell.value.toLowerCase();
        return '<span class="level-' + lvl + '">' + escapeHtml(cell.value.toUpperCase()) + '</span>';
      }
      case 'ts':
        return '<span class="ts">' + escapeHtml(cell.value) + '</span>';
      case 'kv':
        return '<span class="kv-key">' + escapeHtml(cell.value) + '</span>'
          + (cell.extra ? ': ' + escapeHtml(cell.extra) : '');
      case 'status': {
        // Tone buckets — picked to match pipeline run / step statuses
        // emitted by the backplane orchestrator alongside the legacy
        // online/offline binary used by applications.
        const v = cell.value.toLowerCase();
        const positive = ['online', 'active', 'connected', 'ok', 'success', 'completed'];
        const warning  = ['running', 'awaiting_event', 'cancelling', 'pending'];
        const neutral  = ['cancelled', 'superseded', 'suppressed', 'skipped', 'idle'];
        const danger   = ['failed', 'failed_timeout', 'offline', 'disconnected', 'error'];
        let cls;
        if (positive.includes(v))      { cls = 'status-online'; }
        else if (neutral.includes(v))  { cls = 'status-neutral'; }
        else if (warning.includes(v))  { cls = 'status-warning'; }
        else if (danger.includes(v))   { cls = 'status-offline'; }
        else                           { cls = 'status-offline'; }
        return '<span class="status-badge ' + cls + '">' + escapeHtml(cell.value) + '</span>';
      }
      case 'json': {
        if (!cell.value) { return ''; }
        return '<pre class="json-block">' + formatJsonColored(cell.value) + '</pre>';
      }
      case 'tags': {
        const tags = Array.isArray(cell.values)
          ? cell.values
          : (cell.value ? String(cell.value).split(',').map(function (t) { return t.trim(); }).filter(Boolean) : []);
        return renderTagsDisplayHtml(tags);
      }
      default:
        return escapeHtml(cell.value);
    }
  }

  // ── Resizable columns ────────────────────────────────────────────────────────

  let colgroup = null;

  function buildColgroup(count) {
    if (colgroup) { colgroup.remove(); }
    colgroup = document.createElement('colgroup');
    for (let i = 0; i < count; i++) {
      colgroup.appendChild(document.createElement('col'));
    }
    tableEl.insertBefore(colgroup, tableEl.firstChild);
  }

  function attachResizeHandles(columns) {
    const ths = Array.from(theadRow.querySelectorAll('th'));
    ths.forEach(function (th, i) {
      const handle = document.createElement('div');
      handle.className = 'col-resize-handle';
      th.appendChild(handle);

      handle.addEventListener('mousedown', function (e) {
        e.preventDefault();
        handle.classList.add('dragging');
        const startX = e.clientX;
        const startWidth = th.offsetWidth;

        function onMove(e) {
          const col = colgroup && colgroup.querySelectorAll('col')[i];
          if (col) {
            col.style.width = Math.max(40, startWidth + e.clientX - startX) + 'px';
          }
        }
        function onUp() {
          handle.classList.remove('dragging');
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        }
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    });
  }

  // ── Row click ────────────────────────────────────────────────────────────────

  tbodyEl.addEventListener('click', function (e) {
    const tr = e.target.closest('tr');
    if (!tr || !tr.dataset.clickable || !tr.dataset.id) { return; }
    vscode.postMessage({ type: 'itemClick', id: tr.dataset.id });
  });

  // section.meta.routingKey is the routing key — title is display-only
  extraSectionsEl.addEventListener('click', function (e) {
    const tr = e.target.closest('tr');
    if (!tr || !tr.dataset.clickable || !tr.dataset.id || !tr.dataset.routingKey) { return; }
    vscode.postMessage({ type: 'stepClick', section: tr.dataset.routingKey, id: tr.dataset.id });
  });

  // ── Message handler ──────────────────────────────────────────────────────────

  // ── Connection block form (Application panel) ────────────────────────────
  // Open fields are edited in place; a secret is never shown: an empty
  // box keeps it, Clear marks it to be cleared. The text goes back as
  // typed — the extension parses it against the connector's fields.
  let targetForm = null;

  function renderAppTarget(form) {
    targetForm = null;
    if (!appTargetEl) { return; }
    appTargetEl.innerHTML = '';
    if (!form) { appTargetEl.style.display = 'none'; return; }
    appTargetEl.style.display = 'block';

    const head = document.createElement('div');
    head.className = 'target-head';
    const title = document.createElement('span');
    title.className = 'extra-section-title-text';
    title.textContent = form.kind ? 'Connection (' + form.kind + ')' : 'Connection';
    head.appendChild(title);
    const status = document.createElement('span');
    status.className = 'target-status';
    head.appendChild(status);
    if (form.canInstall) {
      const installBtn = document.createElement('button');
      installBtn.className = 'target-install';
      installBtn.textContent = 'Install agent…';
      installBtn.title = 'Install the agent on this machine, through its connector, with the connection saved.';
      installBtn.addEventListener('click', function () {
        vscode.postMessage({ type: 'install-agent', appId: form.appId });
      });
      head.appendChild(installBtn);
    }
    const saveBtn = document.createElement('button');
    saveBtn.className = 'target-save';
    saveBtn.textContent = 'Save connection';
    saveBtn.disabled = true;
    head.appendChild(saveBtn);
    appTargetEl.appendChild(head);

    if (form.problem) {
      const p = document.createElement('div');
      p.className = 'target-problem';
      p.textContent = form.problem;
      appTargetEl.appendChild(p);
      saveBtn.style.display = 'none';
      return;
    }
    if (!form.fields || form.fields.length === 0) {
      const p = document.createElement('div');
      p.className = 'target-problem';
      p.textContent = 'Its connector needs no connection fields.';
      appTargetEl.appendChild(p);
      saveBtn.style.display = 'none';
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'target-grid';
    const controls = {};
    form.fields.forEach(function (f) {
      const label = document.createElement('label');
      label.className = 'target-label';
      label.textContent = f.name + (f.required ? ' *' : '');
      if (f.secret) {
        const tag = document.createElement('span');
        tag.className = 'target-secret-tag';
        tag.textContent = 'secret';
        label.appendChild(tag);
      }
      grid.appendChild(label);

      const cell = document.createElement('div');
      cell.className = 'target-cell';
      const c = { field: f, clear: false };
      if (f.type === 'boolean' && !f.secret) {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = !!f.checked;
        box.addEventListener('change', markDirty);
        c.box = box;
        cell.appendChild(box);
      } else {
        const input = document.createElement('input');
        input.className = 'target-input';
        input.type = f.secret ? 'password' : 'text';
        input.value = f.text || '';
        input.autocomplete = 'off';
        input.spellcheck = false;
        if (f.secret) {
          input.placeholder = f.set ? 'set — leave empty to keep' : (f.required ? 'required' : 'not set');
        } else if (f.type === 'list') {
          input.placeholder = 'comma-separated';
        } else if (f.type === 'integer') {
          input.placeholder = 'number';
        }
        input.addEventListener('input', markDirty);
        c.input = input;
        cell.appendChild(input);
        if (f.secret && f.set && !f.required) {
          const clearBtn = document.createElement('button');
          clearBtn.className = 'target-clear';
          clearBtn.textContent = 'Clear';
          clearBtn.title = 'Clear this secret on save';
          clearBtn.addEventListener('click', function () {
            c.clear = !c.clear;
            clearBtn.classList.toggle('active', c.clear);
            input.placeholder = c.clear ? 'will be cleared' : 'set — leave empty to keep';
            markDirty();
          });
          cell.appendChild(clearBtn);
        }
      }
      const err = document.createElement('div');
      err.className = 'target-error';
      c.error = err;
      cell.appendChild(err);
      grid.appendChild(cell);
      controls[f.name] = c;
    });
    appTargetEl.appendChild(grid);

    function isDirty() {
      return Object.keys(controls).some(function (name) {
        const c = controls[name];
        if (c.box) { return c.box.checked !== !!c.field.checked; }
        if (c.field.secret) { return c.input.value !== '' || c.clear; }
        return c.input.value !== (c.field.text || '');
      });
    }
    function markDirty() {
      saveBtn.disabled = !isDirty();
      status.textContent = '';
    }
    saveBtn.addEventListener('click', function () {
      const inputs = {};
      Object.keys(controls).forEach(function (name) {
        const c = controls[name];
        c.error.textContent = '';
        if (c.box) { inputs[name] = { checked: c.box.checked }; }
        else { inputs[name] = { text: c.input.value, clear: c.clear }; }
      });
      saveBtn.disabled = true;
      status.textContent = 'Saving…';
      vscode.postMessage({ type: 'target-save', appId: form.appId, inputs: inputs });
    });
    targetForm = { controls: controls, status: status, saveBtn: saveBtn };
  }

  function showTargetErrors(errors, message) {
    if (!targetForm) { return; }
    Object.keys(targetForm.controls).forEach(function (name) {
      targetForm.controls[name].error.textContent = errors[name] || '';
    });
    targetForm.status.textContent = message || 'Fix the marked fields.';
    targetForm.saveBtn.disabled = false;
  }

  window.addEventListener('message', function (event) {
    const msg = event.data;

    if (msg.type === 'set-tabs') {
      if (!tabBarEl) { return; }
      tabBarEl.innerHTML = '';
      var tabs = msg.tabs || [];
      var activeTab = msg.activeTab;
      var counts = msg.counts || {};
      tabs.forEach(function (tab) {
        var btn = document.createElement('button');
        btn.className = 'tab' + (tab.key === activeTab ? ' active' : '');
        btn.dataset.tab = tab.key;
        var count = counts[tab.key];
        var countStr = (count !== undefined && count !== null) ? ' (' + count + ')' : '';
        var span = document.createElement('span');
        span.className = 'tab-count';
        span.textContent = countStr;
        btn.textContent = tab.label;
        btn.appendChild(span);
        btn.addEventListener('click', function () {
          vscode.postMessage({ type: 'switch-tab', tab: btn.dataset.tab });
        });
        tabBarEl.appendChild(btn);
      });
      tabBarEl.style.display = 'flex';
      return;
    }

    if (msg.type === 'clear-tabs') {
      if (!tabBarEl) { return; }
      tabBarEl.style.display = 'none';
      tabBarEl.innerHTML = '';
      return;
    }

    if (msg.type === 'loading') {
      setStatus('Loading…', 'loading');
      tableEl.style.display = 'none';
      return;
    }

    if (msg.type === 'target-errors') {
      showTargetErrors(msg.errors || {}, msg.message || '');
      return;
    }

    if (msg.type === 'error') {
      setStatus('Error: ' + msg.message, 'error');
      tableEl.style.display = 'none';
      return;
    }

    // ── Lazy DAG node detail (run-DAG click response) ──────────────────────────
    if (msg.type === 'dagNodeDetail') {
      if (dagArgsTitleEl) {
        dagArgsTitleEl.textContent = 'Args for: ' + (msg.stepName || '');
        dagArgsTitleEl.style.display = 'block';
      }
      if (msg.error) {
        dagArgsEl.classList.remove('json-block');
        dagArgsEl.textContent = 'Error: ' + msg.error;
        dagArgsEl.style.display = 'block';
        if (dagArgsLabelEl)   { dagArgsLabelEl.style.display = 'none'; }
        if (dagResultLabelEl) { dagResultLabelEl.style.display = 'none'; }
        if (dagResultEl)      { dagResultEl.style.display = 'none'; }
      } else {
        // msg.detail mirrors the inline RunStepSummary shape — split it
        // into the two blocks the same way the tap path does.
        var d = msg.detail || {};
        showJsonBlock(dagArgsEl, dagArgsLabelEl, d.args, 'Args');
        showJsonBlock(dagResultEl, dagResultLabelEl, d.result, 'Result');
      }
      if (dagPopupEl) { dagPopupEl.style.display = 'block'; }
      return;
    }

    if (msg.type === 'update') {
      const wasSaving = saveStatus && saveStatus.textContent === 'Saving…';

      // ── Header + colgroup ──
      theadRow.innerHTML = '';
      const columns = msg.columns || [];
      columns.forEach(function (col) {
        const th = document.createElement('th');
        th.textContent = col;
        theadRow.appendChild(th);
      });
      buildColgroup(columns.length);
      attachResizeHandles(columns);

      // ── Filters ──
      const filters = msg.filters || [];
      activeFilterByTs = !!msg.filterByTs;
      buildFilterInputs(filters);
      const hasFilter = filters.length > 0 || activeFilterByTs;
      filterBar.style.display = hasFilter ? 'block' : 'none';
      if (tsFilter) {
        tsFilter.style.display = activeFilterByTs ? 'block' : 'none';
      }

      // ── Rows ──
      setStatus('', 'idle');
      tbodyEl.innerHTML = '';
      (msg.rows || []).forEach(function (row) {
        const tr = document.createElement('tr');
        tr.dataset.id = row.id;
        if (row.meta && row.meta.clickable) {
          tr.dataset.clickable = '1';
        }
        // Attach filter data attributes for each active filter
        activeFilters.forEach(function (f, i) {
          if (row.cells[f.columnIndex]) {
            tr.dataset['filter' + i] = row.cells[f.columnIndex].value || '';
          }
        });
        if (activeFilterByTs && row.meta && row.meta.ts) {
          tr.dataset.ts = row.meta.ts;
        }
        (row.cells || []).forEach(function (cell) {
          const td = document.createElement('td');
          td.innerHTML = encodeCell(cell);
          tr.appendChild(td);
        });
        // Synthetic trailing <td> for action buttons — only appended when actions exist
        // so tbody rows always have exactly cells.length <td>, matching thead/colgroup (Section 11.1)
        if (row.actions && row.actions.length > 0) {
          const actionTd = document.createElement('td');
          actionTd.style.cssText = 'white-space:nowrap; padding:2px 4px;';
          const actionWrap = document.createElement('span');
          actionWrap.style.cssText = 'display:inline-flex; gap:4px;';
          row.actions.forEach(function (action) {
            const btn = document.createElement('button');
            btn.textContent = action.label;
            btn.dataset.verb = action.verb;
            btn.dataset.runId = row.id;
            btn.setAttribute('aria-label', action.label + ' run ' + row.id);
            btn.style.cssText = 'padding:2px 8px; font-size:0.8em; cursor:pointer; border-radius:3px; border:1px solid var(--vscode-input-border,#555); background:var(--vscode-input-background); color:var(--vscode-foreground); font-family:inherit;';
            btn.addEventListener('click', function (e) {
              e.stopPropagation();
              btn.disabled = true;
              vscode.postMessage({ type: 'pipelineAction', verb: action.verb, runId: row.id });
            });
            actionWrap.appendChild(btn);
          });
          actionTd.appendChild(actionWrap);
          tr.appendChild(actionTd);
        }
        tbodyEl.appendChild(tr);
      });

      tableEl.style.display = msg.rows && msg.rows.length > 0 ? '' : 'none';
      // "No items." only makes sense when the panel has nothing else
      // to show. App detail panels render a header + body + connectors
      // section instead of the kv table, so we keep status quiet there.
      if (panelToolbarEl) {
        panelToolbarEl.style.display = msg.showRefresh ? 'flex' : 'none';
      }
      finishRefreshAfterMin();
      const hasCustomContent = !!msg.appHeader || !!msg.appBody || !!msg.entityHeader || (msg.extraSections && msg.extraSections.length > 0);
      if (!hasCustomContent && (!msg.rows || msg.rows.length === 0)) {
        setStatus('No items.', 'empty');
      } else {
        setStatus('', 'idle');
      }
      applyFilters();

      // ── App header (lifted out of the kv table) ──
      originalEditValues = {};
      if (msg.appHeader) {
        appHeaderNameEl.value = msg.appHeader.name;
        appHeaderCodeEl.textContent = msg.appHeader.code;
        appHeaderUuidEl.textContent = msg.appHeader.appId || '';
        appHeaderToggleSlot.innerHTML = '';
        appHeaderToggleSlot.appendChild(buildToggle('kv-is_active', !!msg.appHeader.isActive));
        appHeaderEl.style.display = 'flex';
        originalEditValues['kv-name'] = msg.appHeader.name;
        originalEditValues['kv-is_active'] = msg.appHeader.isActive ? 'true' : 'false';
      } else if (appHeaderEl) {
        appHeaderEl.style.display = 'none';
        appHeaderNameEl.value = '';
        appHeaderCodeEl.textContent = '';
        appHeaderUuidEl.textContent = '';
        appHeaderToggleSlot.innerHTML = '';
      }

      // ── Entity header (read-only, e.g. Person / Workload detail) ──
      if (msg.entityHeader && entityHeaderEl) {
        entityHeaderTitleEl.textContent = msg.entityHeader.title || '';
        entityHeaderFieldsEl.innerHTML = '';
        (msg.entityHeader.fields || []).forEach(function (f) {
          const display = f.display || 'value';
          const hasSubline = f.subline && typeof f.subline.value === 'string' && f.subline.value.length > 0;

          const field = document.createElement('div');
          field.className = 'entity-header-field' + (hasSubline ? ' has-subline' : '');

          const label = document.createElement('div');
          label.className = 'entity-header-field-label';
          label.textContent = f.label || '';
          field.appendChild(label);

          if (display === 'badge') {
            const row = document.createElement('div');
            row.className = 'entity-header-field-value-row';
            const badge = document.createElement('span');
            badge.className = 'entity-header-field-badge';
            if (f.tone) { badge.dataset.tone = f.tone; }
            badge.textContent = f.value || '';
            row.appendChild(badge);
            field.appendChild(row);
            entityHeaderFieldsEl.appendChild(field);
            return;
          }

          if (display === 'toggle') {
            // Hide the field's static label — the toggle label shows the state.
            label.style.display = 'none';
            const row = document.createElement('div');
            row.className = 'entity-header-field-value-row';
            const labelEl = document.createElement('label');
            labelEl.className = 'toggle';
            if (f.onTone)  { labelEl.dataset.toneOn  = f.onTone; }
            if (f.offTone) { labelEl.dataset.toneOff = f.offTone; }
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.className = 'toggle-input';
            input.checked = f.value === 'true';
            const track = document.createElement('span');
            track.className = 'toggle-track';
            const thumb = document.createElement('span');
            thumb.className = 'toggle-thumb';
            track.appendChild(thumb);
            const text = document.createElement('span');
            text.className = 'toggle-label';
            const onLabel  = f.onLabel  || 'On';
            const offLabel = f.offLabel || 'Off';
            const onTone   = f.onTone   || null;
            const offTone  = f.offTone  || null;
            function syncText() {
              const isOn = input.checked;
              text.textContent = isOn ? onLabel : offLabel;
              text.classList.toggle('is-on', isOn);
              text.classList.toggle('is-off', !isOn);
              text.classList.remove('tone-danger', 'tone-muted');
              const tone = isOn ? onTone : offTone;
              if (tone) {
                text.classList.add('tone-' + tone);
              }
            }
            syncText();
            input.addEventListener('change', function () {
              syncText();
              if (f.actionId) {
                vscode.postMessage({
                  type: 'entity-action',
                  actionId: f.actionId,
                  value: input.checked ? 'true' : 'false',
                });
              }
            });
            labelEl.appendChild(input);
            labelEl.appendChild(track);
            labelEl.appendChild(text);
            row.appendChild(labelEl);
            field.appendChild(row);
            entityHeaderFieldsEl.appendChild(field);
            return;
          }

          const valueRow = document.createElement('div');
          valueRow.className = 'entity-header-field-value-row';

          const value = document.createElement('span');
          value.className = 'entity-header-field-value' + (hasSubline ? ' is-name' : '');
          value.textContent = f.value || '';
          valueRow.appendChild(value);

          if (!hasSubline && f.copy !== false) {
            const copyText = typeof f.copy === 'string' ? f.copy : (f.value || '');
            valueRow.appendChild(buildCopyButton(copyText, 'Copy ' + (f.label || 'value')));
          }
          field.appendChild(valueRow);

          if (hasSubline) {
            const sublineRow = document.createElement('div');
            sublineRow.className = 'entity-header-field-subline-row';
            const sublineEl = document.createElement('span');
            sublineEl.className = 'entity-header-field-subline';
            sublineEl.textContent = f.subline.value;
            sublineRow.appendChild(sublineEl);
            if (f.copy !== false) {
              sublineRow.appendChild(buildCopyButton(f.subline.value, 'Copy ' + (f.label || 'value') + ' ID'));
            }
            field.appendChild(sublineRow);
          }

          entityHeaderFieldsEl.appendChild(field);
        });
        entityHeaderEl.style.display = 'flex';
      } else if (entityHeaderEl) {
        entityHeaderEl.style.display = 'none';
        entityHeaderTitleEl.textContent = '';
        entityHeaderFieldsEl.innerHTML = '';
      }

      function buildCopyButton(text, ariaLabel) {
        const btn = document.createElement('button');
        btn.className = 'copy-btn';
        btn.type = 'button';
        btn.title = ariaLabel;
        btn.setAttribute('aria-label', ariaLabel);
        btn.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.3" /><path d="M3 11 L3 3 Q3 2 4 2 L11 2" /></svg>';
        btn.addEventListener('click', function () {
          const t = (text || '').trim();
          if (!t) { return; }
          copyToClipboard(t).then(function () {
            btn.classList.add('copied');
            setTimeout(function () { btn.classList.remove('copied'); }, 1200);
          });
        });
        return btn;
      }

      // ── App body (tags + dates) ──
      if (msg.appBody) {
        appBodyTagsSlot.innerHTML = '';
        const tagRowId = msg.appBody.tags.rowId;
        const seedTags = Array.isArray(msg.appBody.tags.values) ? msg.appBody.tags.values : [];
        appBodyTagsSlot.appendChild(buildTagsEditor(tagRowId, seedTags));
        appBodyCreatedEl.textContent = msg.appBody.dates.createdAt || '';
        appBodyUpdatedEl.textContent = msg.appBody.dates.updatedAt || '';
        appBodyEl.style.display = 'flex';
        originalEditValues[tagRowId] = seedTags.join(',');
      } else if (appBodyEl) {
        appBodyEl.style.display = 'none';
        appBodyTagsSlot.innerHTML = '';
        appBodyCreatedEl.textContent = '';
        appBodyUpdatedEl.textContent = '';
      }
      renderAppTarget(msg.appTarget);

      // ── Edit config (legacy kv-table inputs for non-application panels) ──
      activeAppId = msg.editConfig ? msg.editConfig.appId : (msg.appHeader ? msg.appHeader.appId : undefined);
      const hasEditableUi = !!msg.editConfig || !!msg.appHeader || !!msg.appBody;
      if (hasEditableUi) {
        saveStatus.textContent = wasSaving ? 'Saved' : '';
        if (wasSaving) { setTimeout(function () { saveStatus.textContent = ''; }, 2000); }
        saveBtn.disabled = true;
      }
      if (msg.editConfig) {
        (msg.editConfig.fields || []).forEach(function (f) {
          // Header / body inputs were already seeded above — skip the
          // ones whose rowId we've handled in the custom layout.
          if (originalEditValues[f.rowId] !== undefined) { return; }
          if (f.inputKind === 'tags') {
            const seedForDirty = Array.isArray(f.currentValues)
              ? f.currentValues
              : (f.currentValue ? String(f.currentValue).split(',').map(function (t) { return t.trim(); }).filter(Boolean) : []);
            originalEditValues[f.rowId] = seedForDirty.join(',');
          } else {
            originalEditValues[f.rowId] = f.currentValue;
          }
          const tr = tbodyEl.querySelector('tr[data-id="' + f.rowId + '"]');
          if (!tr) { return; }
          const tds = tr.querySelectorAll('td');
          const td = tds[1];
          if (!td) { return; }
          if (f.inputKind === 'text') {
            td.innerHTML = '<input class="edit-input" data-field-id="' + f.rowId + '" type="text" value="' + escapeHtml(f.currentValue) + '" />';
          } else if (f.inputKind === 'boolean') {
            td.innerHTML = '';
            td.appendChild(buildToggle(f.rowId, f.currentValue === 'true'));
          } else if (f.inputKind === 'tags') {
            const seedTags = Array.isArray(f.currentValues)
              ? f.currentValues
              : (f.currentValue ? String(f.currentValue).split(',').map(function (t) { return t.trim(); }).filter(Boolean) : []);
            td.innerHTML = '';
            td.appendChild(buildTagsEditor(f.rowId, seedTags));
          }
        });
      }

      // ── DAG ──
      if (msg.dag) {
        // Tag the descriptor to tell the tap handler which mode to use
        var dagWithFlag = Object.assign({}, msg.dag, { isRunDag: !!msg.dagIsRunDag });
        renderDag(dagWithFlag);
      } else if (dagContainerEl) {
        // No DAG for this panel kind — hide container
        if (cy) { cy.stop(); cy.destroy(); cy = null; }
        dagContainerEl.style.display = 'none';
      }

      // ── Source pane (Tree | Text tabs) ──
      // When the payload carries sourceCode (currently only the pipeline
      // definition panel does), populate the Text view and show the tab
      // bar. Otherwise hide both — Tree stays default.
      if (typeof msg.sourceCode === 'string' && msg.sourceCode.length > 0 && dagSourceEl) {
        if ((msg.sourceLanguage || '') === 'yaml') {
          dagSourceEl.innerHTML = highlightYaml(msg.sourceCode);
        } else {
          dagSourceEl.textContent = msg.sourceCode;
        }
        if (dagTabsEl) { dagTabsEl.style.display = 'flex'; }
        setDagView('tree');
      } else {
        if (dagTabsEl)   { dagTabsEl.style.display = 'none'; }
        if (dagSourceEl) { dagSourceEl.style.display = 'none'; dagSourceEl.innerHTML = ''; }
      }

      // ── Extra sections ──
      // Sections with meta.placement === 'aboveDag' render in the
      // pre-DAG slot (e.g. entrypoint args, shown over the graph).
      // Everything else falls below the DAG, in document order.
      extraSectionsEl.innerHTML = '';
      preDagExtraEl.innerHTML = '';
      (msg.extraSections || []).forEach(function (section) {
        const sectionMeta = section.meta || {};
        const isCollapsible = sectionMeta.collapsible === '1';
        // When collapsible we use <details>/<summary> so the user
        // can fold the section; otherwise a plain <div> with a title.
        const wrapper = document.createElement(isCollapsible ? 'details' : 'div');
        wrapper.className = isCollapsible ? 'extra-section extra-section-collapsible' : 'extra-section';
        if (isCollapsible && sectionMeta.collapsedByDefault !== '1') {
          wrapper.open = true;
        }
        const titleEl = document.createElement(isCollapsible ? 'summary' : 'div');
        titleEl.className = isCollapsible ? 'extra-section-summary' : 'extra-section-title';
        const titleText = document.createElement('span');
        titleText.className = 'extra-section-title-text';
        titleText.textContent = section.title || '';
        titleEl.appendChild(titleText);
        // Optional readonly chips next to the title (e.g. worker tags).
        if (sectionMeta.chipsJson) {
          let chips = [];
          try { chips = JSON.parse(sectionMeta.chipsJson); } catch (_e) { chips = []; }
          if (Array.isArray(chips) && chips.length > 0) {
            const chipsWrap = document.createElement('span');
            chipsWrap.className = 'extra-section-chips';
            chips.forEach(function (text) {
              const chip = document.createElement('span');
              chip.className = 'extra-section-chip';
              chip.textContent = String(text);
              chipsWrap.appendChild(chip);
            });
            titleEl.appendChild(chipsWrap);
          }
        }
        wrapper.appendChild(titleEl);
        const table = document.createElement('table');
        const sectionColumns = section.columns || [];
        // Only render thead when there's at least one non-empty column.
        // A section with title-only headering (e.g. Entrypoint args)
        // passes columns: [] to suppress the duplicate header row.
        if (sectionColumns.some(function (c) { return c && c.length > 0; })) {
          const thead = document.createElement('thead');
          const theadTr = document.createElement('tr');
          sectionColumns.forEach(function (col) {
            const th = document.createElement('th');
            th.textContent = col;
            theadTr.appendChild(th);
          });
          thead.appendChild(theadTr);
          table.appendChild(thead);
        }
        const tbody = document.createElement('tbody');
        const sectionClickable = section.meta && section.meta.clickable === '1';
        const sectionRoutingKey = (section.meta && section.meta.routingKey) || '';
        (section.rows || []).forEach(function (row) {
          const tr = document.createElement('tr');
          if (sectionClickable && row.id && row.id !== 'no-steps') {
            tr.dataset.id = row.id;
            tr.dataset.clickable = '1';
            tr.dataset.routingKey = sectionRoutingKey;
          }
          if (row.meta && row.meta.tone) {
            tr.dataset.tone = row.meta.tone;
          }
          (row.cells || []).forEach(function (cell) {
            const td = document.createElement('td');
            td.innerHTML = encodeCell(cell);
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrapper.appendChild(table);
        // Pagination strip — Prev / page label / Next, posts pageChange
        // with the section's routingKey + a {-1|+1} delta.
        if (section.meta && typeof section.meta.page === 'number') {
          const nav = document.createElement('div');
          nav.className = 'extra-section-pagination';
          const prevBtn = document.createElement('button');
          prevBtn.type = 'button';
          prevBtn.textContent = '‹ Newer';
          prevBtn.disabled = section.meta.page <= 0;
          prevBtn.addEventListener('click', function () {
            vscode.postMessage({ type: 'pageChange', section: sectionRoutingKey, delta: -1 });
          });
          const label = document.createElement('span');
          label.className = 'extra-section-pagination-label';
          label.textContent = 'Page ' + (section.meta.page + 1);
          const nextBtn = document.createElement('button');
          nextBtn.type = 'button';
          nextBtn.textContent = 'Older ›';
          nextBtn.disabled = !section.meta.hasMore;
          nextBtn.addEventListener('click', function () {
            vscode.postMessage({ type: 'pageChange', section: sectionRoutingKey, delta: 1 });
          });
          nav.appendChild(prevBtn);
          nav.appendChild(label);
          nav.appendChild(nextBtn);
          wrapper.appendChild(nav);
        }
        const target = (section.meta && section.meta.placement === 'aboveDag')
          ? preDagExtraEl
          : extraSectionsEl;
        target.appendChild(wrapper);
      });
    }
  });
}());
