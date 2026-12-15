/* App shell — palette, toolbar, inspector, status bar, file I/O. */
(function () {
  'use strict';

  var SYM = window.PID_SYMBOLS;
  var editor = new window.PID_EDITOR(document.getElementById('canvas'), {
    onChange: updateStatus,
    onSelect: renderInspector,
    onStatus: setStatus
  });
  var themeNames = ['cassette', 'cyberpunk', 'amber', 'green', 'retro', 'vhs1986'];
  var storedTheme = null;
  try { storedTheme = localStorage.getItem('pid-theme'); } catch (ignore) { /* storage is optional */ }
  editor.setTheme(themeNames.indexOf(storedTheme) >= 0 ? storedTheme : 'cassette');
  $('theme-select').value = editor.themeName;

  /* ---------- palette ---------- */
  var palette = document.getElementById('palette');
  var search = document.getElementById('search');
  var stdFilter = document.getElementById('std-filter');
  var componentFilter = document.getElementById('component-filter');

  function componentType(symbol) {
    var category = (symbol.category || '').toLowerCase();
    var text = [symbol.id, symbol.name, symbol.category, symbol.keywords, symbol.desc].join(' ').toLowerCase();
    if (category.indexOf('instrument') >= 0 || /measur|meter|gauge|transmitter|indicator|sensor|analy[sz]er|detector|thermometer|manometer|pressure tap|flow meter|level switch/.test(text)) return 'measuring';
    if (/pump|pomp|centrifugal|positive displacement/.test(text)) return 'pumps';
    if (/valve|damper|gate valve|check valve|butterfly/.test(text)) return 'valves';
    if (/heat exchanger|exchanger|cooler|heater|condenser|reboiler|boiler/.test(text)) return 'heat-exchangers';
    if (/compressor|blower|fan|turbine/.test(text)) return 'compressors';
    if (/vessel|tank|separator|drum|column|reactor|silo|reservoir|basin|hopper/.test(text)) return 'vessels';
    if (/piping|pipe|fitting|elbow|tee|reducer|flange|blind|orifice plate|line break/.test(text) || category.indexOf('piping') >= 0) return 'piping';
    return 'other';
  }

  function buildComponentFilter() {
    var current = componentFilter.value || 'All';
    var options = [
      ['All', 'All components'], ['pumps', 'Pumps'], ['measuring', 'Measuring devices / instruments'],
      ['valves', 'Valves'], ['heat-exchangers', 'Heat exchangers'], ['vessels', 'Vessels / tanks'],
      ['compressors', 'Compressors / fans'], ['piping', 'Piping / fittings'], ['other', 'Other components']
    ];
    componentFilter.innerHTML = options.map(function (option) {
      return '<option value="' + option[0] + '">' + option[1] + '</option>';
    }).join('');
    componentFilter.value = options.some(function (option) { return option[0] === current; }) ? current : 'All';
  }
  componentFilter.addEventListener('change', function () { buildPalette(); });

  function buildStdFilter() {
    var cur = stdFilter.value || 'All';
    var opts = ['All'].concat(SYM.standards());
    stdFilter.innerHTML = opts.map(function (s) {
      return '<option value="' + s + '"' + (s === cur ? ' selected' : '') + '>' + (s === 'All' ? 'All standards' : s) + '</option>';
    }).join('');
  }
  stdFilter.addEventListener('change', function () { buildPalette(); });

  function buildPalette() {
    palette.innerHTML = '';
    var q = (search.value || '').toLowerCase();
    var themeStyles = window.getComputedStyle(document.body);
    var themeInk = themeStyles.getPropertyValue('--diagram-ink').trim() || themeStyles.getPropertyValue('--ink').trim() || '#38362f';
    var themePaper = themeStyles.getPropertyValue('--canvas-paper').trim() || '#f7f3e7';
    var themeSolid = themeStyles.getPropertyValue('--symbol-solid').trim() || themeInk;
    var themeSolidSecondary = themeStyles.getPropertyValue('--symbol-solid-secondary').trim() || themeSolid;
    var grid = document.createElement('div');
    grid.className = 'palette-grid';
    SYM.SYMBOLS.forEach(function (s) {
      if (stdFilter.value !== 'All' && s.standard !== stdFilter.value) return;
      if (componentFilter.value !== 'All' && componentType(s) !== componentFilter.value) return;
      if (q && (s.name + ' ' + s.id + ' ' + (s.reg || '') + ' ' + (s.isoGroup || '') + ' ' + s.category + ' ' + s.standard).toLowerCase().indexOf(q) < 0) return;
      var item = document.createElement('div');
      item.className = 'palette-item';
      item.draggable = true;
      item.title = s.name + ' — ' + s.desc + '\nDrag onto the sheet, or click to place.';
      var paletteGradientId = 'pid-palette-solid-' + s.id.replace(/[^A-Za-z0-9_-]/g, '-');
      var themedSymbol = window.PID_EDITOR.colorizeMarkup(s.svg, themeInk, themePaper, 'url(#' + paletteGradientId + ')');
      item.innerHTML =
        '<svg viewBox="0 0 ' + s.w + ' ' + s.h + '" width="52" height="52" aria-hidden="true">' +
          '<defs><linearGradient id="' + paletteGradientId + '" x1="0%" y1="0%" x2="0%" y2="100%">' +
            '<stop offset="0%" stop-color="' + themeSolidSecondary + '"/><stop offset="100%" stop-color="' + themeSolid + '"/>' +
          '</linearGradient></defs>' + themedSymbol + '</svg>' +
        '<span>' + s.name + '</span>';
      item.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('application/x-pid-symbol', s.id);
        e.dataTransfer.setData('text/plain', s.id);
        e.dataTransfer.effectAllowed = 'copy';
      });
      item.addEventListener('click', function () {
        editor._textPlacement = false; editor._dimensionPlacement = null; editor._dnPlacement = false;
        editor._placement = editor._placement === s.id ? null : s.id;
        document.querySelectorAll('.palette-item').forEach(function (n) { n.classList.remove('placing'); });
        if (editor._placement) {
          item.classList.add('placing');
          setStatus('Placing "' + s.name + '" — click the sheet to drop it (Shift-click for multiple, Esc to cancel).');
        } else setStatus('Placement cancelled.');
      });
      grid.appendChild(item);
    });
    if (!grid.children.length) grid.innerHTML = '<p class="empty">No symbols match.</p>';
    palette.appendChild(grid);
  }
  search.addEventListener('input', buildPalette);
  buildStdFilter();
  buildComponentFilter();
  buildPalette();

  var settingsWrap = document.querySelector('.settings-control');
  var settingsMenu = $('settings-menu');
  function closeSettingsMenu() {
    settingsMenu.hidden = true;
    $('btn-settings').setAttribute('aria-expanded', 'false');
  }
  $('btn-settings').addEventListener('click', function () {
    settingsMenu.hidden = !settingsMenu.hidden;
    $('btn-settings').setAttribute('aria-expanded', String(!settingsMenu.hidden));
  });
  document.addEventListener('pointerdown', function (e) {
    if (!settingsWrap.contains(e.target)) closeSettingsMenu();
  });
  $('theme-select').addEventListener('change', function (e) {
    if (editor.setTheme(e.target.value)) {
      try { localStorage.setItem('pid-theme', editor.themeName); } catch (ignore) { /* storage is optional */ }
      buildPalette();
      renderInspector();
      setStatus('Theme changed to ' + e.target.options[e.target.selectedIndex].text + '.');
    }
  });

  /* ---------- toolbar ---------- */
  function $(id) { return document.getElementById(id); }
  function download(name, content, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type || 'application/octet-stream' }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  function deleteSelection() { editor.removeSelection(); }

  $('btn-undo').onclick = function () { editor.undo(); };
  $('btn-redo').onclick = function () { editor.redo(); };
  $('btn-rotate').onclick = function () { editor.rotateSelected(); };
  $('btn-duplicate').onclick = function () { editor.duplicate(editor.selectedId); };
  $('btn-delete').onclick = deleteSelection;
  $('btn-text').onclick = function () {
    editor._placement = null; editor._dimensionPlacement = null; editor._dimensionHoverConnId = null; editor._dnPlacement = false;
    editor.render(); editor._textPlacement = !editor._textPlacement;
    setStatus(editor._textPlacement ? 'Click the sheet to place text, then edit it in the inspector.' : 'Text placement cancelled.');
  };
  $('btn-dimension').onclick = function () {
    editor._placement = null; editor._textPlacement = false; editor._dnPlacement = false;
    editor._dimensionPlacement = editor._dimensionPlacement ? null : { stage: 0 };
    editor._dimensionHoverConnId = null; editor.render();
    setStatus(editor._dimensionPlacement ? 'Dimension tool: click the first point.' : 'Dimension tool cancelled.');
  };
  $('btn-dn-tag').onclick = function () {
    editor._placement = null; editor._textPlacement = false; editor._dimensionPlacement = null; editor._dimensionHoverConnId = null;
    editor.render(); editor._dnPlacement = !editor._dnPlacement;
    setStatus(editor._dnPlacement ? 'DN size tool: click a pipe connection to assign its nominal size.' : 'DN size tool cancelled.');
  };
  $('btn-zoom-in').onclick = function () { editor.zoomBy(1.25); };
  $('btn-zoom-out').onclick = function () { editor.zoomBy(0.8); };
  $('btn-fit').onclick = function () { editor.fit(); };
  $('scale-select').addEventListener('change', function (e) {
    if (editor.setSheetScale(+e.target.value)) setStatus('On-screen drawing scale changed to 1:' + editor.sheetScale + '; dimension values and geometry are unchanged.');
  });
  $('btn-clear').onclick = function () { if (confirm('Clear the whole sheet?')) editor.clearAll(); };
  $('btn-export-svg').onclick = function () { closeSettingsMenu(); download('pid-drawing.svg', editor.exportSVG(), 'image/svg+xml'); };
  $('btn-export-png').onclick = function () {
    closeSettingsMenu();
    var svgText = editor.exportSVG();
    var img = new Image();
    img.onload = function () {
      var c = document.createElement('canvas');
      c.width = 1600; c.height = 1067;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function (b) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(b); a.download = 'pid-drawing.png'; a.click();
      });
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  };
  $('btn-export-pdf').onclick = function () {
    closeSettingsMenu();
    setStatus('In the print dialog, choose “Save as PDF” to export the sheet.');
    window.print();
  };
  $('btn-save').onclick = function () { closeSettingsMenu(); download('pid-drawing.json', JSON.stringify(editor.toJSON(), null, 2), 'application/json'); };
  $('btn-load').onclick = function () { closeSettingsMenu(); $('file-load').click(); };
  $('file-load').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    f.text().then(function (txt) {
      try { editor.loadJSON(JSON.parse(txt)); setStatus('Loaded "' + f.name + '".'); }
      catch (err) { alert('Could not parse that file: ' + err.message); }
    });
    e.target.value = '';
  });
  $('chk-snap').addEventListener('change', function (e) { editor.snap = e.target.checked; });
  $('chk-ports').addEventListener('change', function (e) { editor.setPortMarkers(e.target.checked); });
  $('chk-grid').addEventListener('change', function (e) { editor.showGrid = e.target.checked; editor.render(); });
  $('chk-arrow').addEventListener('change', function (e) {
    editor.setFlowArrows(e.target.checked);
  });
  $('arrow-size').addEventListener('input', function (e) { editor.setFlowArrowSize(e.target.value); });

  /* ---------- inspector ---------- */
  function systemSelectMarkup(id, current, emptyLabel) {
    var systems = window.PID_EDITOR.SYSTEMS;
    return '<label>System<select id="' + id + '"><option value=""' + (!current ? ' selected' : '') + '>' + (emptyLabel || 'Unassigned') + '</option>' +
      systems.map(function (system) { return '<option value="' + system.id + '" style="color:' + system.color + '"' + (current === system.id ? ' selected' : '') + '>' + system.name + '</option>'; }).join('') +
      '</select></label>';
  }
  function renderInspector() {
    var box = $('inspector');
    var hasSelection = !!(editor.selectedId || editor.selectedConnId || editor.selectedTextId || editor.selectedDimensionId ||
      editor.selectedIds.length || editor.selectedTextIds.length);
    document.body.classList.toggle('has-selection', hasSelection);
    if (!hasSelection) { box.innerHTML = ''; return; }
    var el = editor.getElement(editor.selectedId);
    if (editor.selectedConnId) {
      var selectedConn = editor.connections.filter(function (c) { return c.id === editor.selectedConnId; })[0];
      if (!selectedConn) { box.innerHTML = '<h3>Pipe Connection</h3><p class="hint">This connection is no longer available.</p>'; return; }
      box.innerHTML = '<h3>Arrow Connection</h3><p class="hint">Drag a route segment to move it only up/down or left/right; bends stay orthogonal and endpoints stay attached. Arrowheads are shown when Flow arrows is enabled.</p>' +
        '<label>Name / tag <input id="insp-conn-label" value="' + escapeHtml(selectedConn.label || '') + '" placeholder="e.g. Feed water"></label>' +
        '<label>Nominal pipe size <input id="insp-conn-dn" value="' + escapeHtml(selectedConn.sizeDN || '') + '" placeholder="DN50" aria-label="Nominal pipe size in DN"></label>' +
        '<label>Arrow placement <select id="insp-conn-arrow">' +
          [['end', 'Arrow at end'], ['start', 'Arrow at start'], ['both', 'Arrows at both ends'], ['middle', 'Arrow in the middle'], ['none', 'No arrow']].map(function (option) {
            return '<option value="' + option[0] + '"' + ((selectedConn.arrowMode || 'end') === option[0] ? ' selected' : '') + '>' + option[1] + '</option>';
          }).join('') + '</select></label>' +
        '<label>Route angle <select id="insp-conn-angle">' + [[0, '0° · Horizontal'], [25, '25°'], [30, '30°'], [45, '45°'], [60, '60°'], [75, '75°'], [90, '90° · Vertical']].map(function (option) {
          return '<option value="' + option[0] + '"' + ((selectedConn.angle == null ? 90 : selectedConn.angle) === option[0] ? ' selected' : '') + '>' + option[1] + '</option>';
        }).join('') + '</select></label>' +
        systemSelectMarkup('insp-conn-system', selectedConn.system, 'Auto / inherit') +
        '<label class="checkbox-label"><input id="insp-conn-reverse" type="checkbox"' + (selectedConn.reversed ? ' checked' : '') + '> Reverse arrow direction</label>' +
        '<p class="hint">Reverse changes the marker direction when Flow arrows are on.</p>' +
        '<button id="insp-del-conn" class="danger">Delete connection</button>';
      $('insp-conn-label').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { label: e.target.value.trim() }); });
      $('insp-conn-dn').addEventListener('change', function (e) {
        if (!editor.updateConnection(selectedConn.id, { sizeDN: e.target.value })) {
          alert('Enter a positive whole-number DN size, such as DN50.'); renderInspector();
        }
      });
      $('insp-conn-arrow').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { arrowMode: e.target.value }); });
      $('insp-conn-angle').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { angle: +e.target.value }); });
      $('insp-conn-system').addEventListener('change', function (e) { editor.setConnectionSystem(selectedConn.id, e.target.value); });
      $('insp-conn-reverse').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { reversed: e.target.checked }); });
      $('insp-del-conn').onclick = function () { editor.removeConnection(selectedConn.id); };
      return;
    }
    if (editor.selectedDimensionId) {
      var dimension = editor.getDimension(editor.selectedDimensionId);
      if (!dimension) { box.innerHTML = '<h3>Dimension</h3><p class="hint">This dimension is no longer available.</p>'; return; }
      var scaleHint = Number.isFinite(+editor.scaleMmPerUnit) && +editor.scaleMmPerUnit > 0
        ? 'Drawing scale: 1 canvas unit = ' + editor.scaleMmPerUnit + ' mm. ' + (dimension.valueOverride === false ? 'This value follows the scale.' : 'This value is a manual override.')
        : 'No drawing scale is set. The first dimension calibrates it.';
      box.innerHTML = '<h3>Dimension</h3><p class="hint">' + scaleHint + ' Double-click the canvas value to edit it; anchored endpoints follow their objects.</p>' +
        '<label>Value (mm) <input id="insp-dimension-mm" type="number" min="0.01" step="any" value="' + editor._dimensionValueMm(dimension) + '"></label>' +
        '<button id="insp-delete-dimension" class="danger">Delete dimension</button>';
      $('insp-dimension-mm').addEventListener('change', function (e) {
        if (!editor.updateDimension(dimension.id, { valueMm: e.target.value })) {
          alert('Enter a positive dimension in millimetres.'); renderInspector();
        }
      });
      $('insp-delete-dimension').onclick = function () { editor.removeDimension(dimension.id); };
      return;
    }
    var selectedCount = editor.selectedIds.length + editor.selectedTextIds.length;
    if (selectedCount > 1) {
      var firstSystem = editor.selectedIds.length ? (editor.getElement(editor.selectedIds[0]).system || '') : '';
      var sameSystem = editor.selectedIds.every(function (uid) { return (editor.getElement(uid).system || '') === firstSystem; });
      box.innerHTML = '<h3>' + selectedCount + ' selected</h3><p class="hint">Drag any selected symbol to move the group together.</p>' +
        (editor.selectedIds.length ? systemSelectMarkup('insp-multi-system', sameSystem ? firstSystem : '') : '') +
        '<button id="insp-delete-selected" class="danger">Delete selected</button>';
      if (editor.selectedIds.length) $('insp-multi-system').addEventListener('change', function (e) { editor.setElementsSystem(editor.selectedIds, e.target.value); });
      $('insp-delete-selected').onclick = deleteSelection;
      return;
    }
    if (editor.selectedTextId) {
      var textItem = editor.getText(editor.selectedTextId);
      if (!textItem) return;
      box.innerHTML = '<h3>Text</h3><label>Text content<textarea id="insp-text-content" rows="4">' + escapeHtml(textItem.text) + '</textarea></label>' +
        '<label>Font size <input id="insp-text-size" type="number" min="8" max="96" value="' + textItem.fontSize + '"></label>' +
        '<label>Text color <input id="insp-text-color" type="color" value="' + (textItem.color || '#38362f') + '"></label>' +
        '<button id="insp-delete-text" class="danger">Delete text</button>';
      $('insp-text-content').addEventListener('change', function (e) { editor.updateText(textItem.id, { text: e.target.value }); });
      $('insp-text-size').addEventListener('change', function (e) { editor.updateText(textItem.id, { fontSize: +e.target.value }); });
      $('insp-text-color').addEventListener('change', function (e) { editor.updateText(textItem.id, { color: e.target.value }); });
      $('insp-delete-text').onclick = function () { editor.removeText(textItem.id); };
      return;
    }
    if (!el) {
      box.innerHTML = '<h3>Inspector</h3><p class="hint">Select a symbol or text to edit it. Left-drag blank paper or right-drag anywhere to box-select; middle-drag to pan.</p>';
      return;
    }
    var sym = SYM.byId(el.symbolId);
    var ports = editor.portsFor(el);
    var selectedPort = editor.selectedPort && editor.selectedPort.el === el.uid ? ports.filter(function (p) { return p.id === editor.selectedPort.port; })[0] : null;
    var portRows = ports.map(function (p) {
      var used = editor.connections.some(function (c) { return (c.fromEl === el.uid && c.fromPort === p.id) || (c.toEl === el.uid && c.toPort === p.id); });
      return '<button type="button" class="port-row' + (selectedPort === p ? ' active' : '') + '" data-inspect-port="' + escapeHtml(p.id) + '">' +
        '<span>' + escapeHtml(p.id) + '</span><small>' + p.dir + ' · ' + Math.round(p.x) + ',' + Math.round(p.y) + (used ? ' · connected' : '') + '</small></button>';
    }).join('');
    var portControls = selectedPort ? '<div class="port-fields">' +
      '<label>Connector X <input id="insp-port-x" type="number" min="0" max="' + el.w + '" value="' + selectedPort.x + '"></label>' +
      '<label>Connector Y <input id="insp-port-y" type="number" min="0" max="' + el.h + '" value="' + selectedPort.y + '"></label>' +
      '<label>Direction <select id="insp-port-dir">' + ['N', 'E', 'S', 'W'].map(function (d) { return '<option value="' + d + '"' + (selectedPort.dir === d ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select></label>' +
      '<button id="insp-port-del" class="danger" type="button">Delete connector</button></div>' : '';
    var portEditor = '<section class="connector-editor"><h4>Connectors · ' + ports.length + '</h4>' +
      '<p class="hint">Custom changes affect this placed symbol only. Turn on edit mode to drag connectors; adding one arms a click on the symbol.</p>' +
      '<div class="row"><button id="insp-port-mode" type="button" aria-pressed="' + editor.portEditMode + '">' + (editor.portEditMode ? 'Finish editing' : 'Edit connectors') + '</button>' +
      '<button id="insp-port-add" type="button"' + (editor.addPortMode ? ' class="active"' : '') + '>+ Add</button></div>' +
      (editor.addPortMode ? '<p class="hint connector-prompt">Click the symbol to place the new connector.</p>' : '') +
      '<div class="connector-list">' + (portRows || '<p class="hint">No connectors on this symbol.</p>') + '</div>' + portControls + '</section>';
    box.innerHTML =
      '<h3>' + sym.name + '</h3><p class="hint">' + sym.desc + '</p>' +
      systemSelectMarkup('insp-system', el.system) +
      '<label>Tag <input id="insp-tag" value="' + escapeHtml(el.tag) + '" placeholder="e.g. P-101"></label>' +
      '<label>Label <input id="insp-label" value="' + escapeHtml(el.label) + '"></label>' +
      '<p class="hint">Drag the component name/tag on the canvas to move it clear of pipe lines.</p>' +
      '<label>Rotation <select id="insp-rot">' +
        [0, 90, 180, 270].map(function (r) { return '<option value="' + r + '"' + (el.rotation === r ? ' selected' : '') + '>' + r + '°</option>'; }).join('') +
      '</select></label>' +
      '<label>X <input id="insp-x" type="number" value="' + el.x + '"></label>' +
      '<label>Y <input id="insp-y" type="number" value="' + el.y + '"></label>' +
      portEditor +
      '<div class="row"><button id="insp-rot-btn">Rotate 90°</button><button id="insp-dup">Duplicate</button></div>' +
      '<button id="insp-del" class="danger">Delete symbol</button>';
    $('insp-system').addEventListener('change', function (e) { editor.setElementsSystem([el.uid], e.target.value); });
    $('insp-tag').addEventListener('change', function (e) { el.tag = e.target.value.trim(); editor.render(); editor.onChange(); });
    $('insp-label').addEventListener('change', function (e) { el.label = e.target.value.trim(); editor.render(); editor.onChange(); });
    $('insp-rot').addEventListener('change', function (e) { el.rotation = +e.target.value; editor.render(); editor.onChange(); });
    $('insp-x').addEventListener('change', function (e) { el.x = +e.target.value || 0; editor.render(); editor.onChange(); });
    $('insp-y').addEventListener('change', function (e) { el.y = +e.target.value || 0; editor.render(); editor.onChange(); });
    $('insp-port-mode').onclick = function () {
      editor.portEditMode = !editor.portEditMode; editor.addPortMode = false;
      editor.render(); renderInspector();
      setStatus(editor.portEditMode ? 'Connector editing enabled: drag a highlighted connector to move it.' : 'Connector editing finished.');
    };
    $('insp-port-add').onclick = function () {
      editor.portEditMode = true; editor.addPortMode = true;
      editor.render(); renderInspector();
      setStatus('Click the selected symbol where the new connector should go.');
    };
    box.querySelectorAll('[data-inspect-port]').forEach(function (button) {
      button.onclick = function () { editor.selectPort(el.uid, button.getAttribute('data-inspect-port')); };
    });
    if (selectedPort) {
      $('insp-port-x').addEventListener('change', function (e) {
        editor.updatePort(el.uid, selectedPort.id, { x: +e.target.value }); renderInspector();
      });
      $('insp-port-y').addEventListener('change', function (e) {
        editor.updatePort(el.uid, selectedPort.id, { y: +e.target.value }); renderInspector();
      });
      $('insp-port-dir').addEventListener('change', function (e) {
        editor.updatePort(el.uid, selectedPort.id, { dir: e.target.value }); renderInspector();
      });
      $('insp-port-del').onclick = function () { editor.removePort(el.uid, selectedPort.id); };
    }
    $('insp-rot-btn').onclick = function () { editor.rotateSelected(); renderInspector(); };
    $('insp-dup').onclick = function () { editor.duplicate(el.uid); };
    $('insp-del').onclick = function () { editor.removeElement(el.uid); };
  }
  function escapeHtml(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

  /* ---------- status / keyboard ---------- */
  function setStatus(msg) {
    $('status-msg').textContent = msg;
    $('btn-dimension').classList.toggle('tool-active', !!editor._dimensionPlacement);
    $('btn-dn-tag').classList.toggle('tool-active', !!editor._dnPlacement);
  }
  function updateStatus() {
    $('status-info').textContent =
      editor.elements.length + ' symbols · ' + editor.connections.length + ' pipes · ' + editor.dimensions.length + ' dimensions · ' + editor.texts.length + ' text · 1:' + editor.sheetScale + ' · zoom ' + Math.round(editor.view.zoom * 100) + '%';
    if ($('scale-select')) $('scale-select').value = String(editor.sheetScale);
  }
  document.getElementById('canvas').addEventListener('pointermove', function (e) {
    var w = editor._toWorld(e);
    $('status-coords').textContent = 'x ' + Math.round(w.x) + ', y ' + Math.round(w.y);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !settingsMenu.hidden) { closeSettingsMenu(); e.preventDefault(); return; }
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'Escape') { editor._placement = null; editor._textPlacement = false; editor._dimensionPlacement = null; editor._dimensionHoverConnId = null; editor._dnPlacement = false; editor._wireDraw = null; editor._drag = null; editor.tempG.innerHTML = ''; editor.clearSelection(); document.querySelectorAll('.palette-item').forEach(function (n) { n.classList.remove('placing'); }); setStatus('Action cancelled.'); }
    else if ((e.key === 'Delete' || e.key === 'Backspace')) deleteSelection();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); editor.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); editor.redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); editor.duplicate(editor.selectedId); }
    else if (e.key.toLowerCase() === 'r') editor.rotateSelected();
    else if (e.key === '+' || e.key === '=') editor.zoomBy(1.2);
    else if (e.key === '-') editor.zoomBy(0.8);
    else if (e.key.startsWith('Arrow')) {
      var el = editor.getElement(editor.selectedId); if (!el) return;
      e.preventDefault();
      var step = e.shiftKey ? 1 : 10;
      if (e.key === 'ArrowLeft') el.x -= step;
      if (e.key === 'ArrowRight') el.x += step;
      if (e.key === 'ArrowUp') el.y -= step;
      if (e.key === 'ArrowDown') el.y += step;
      editor.render(); editor.onChange();
    }
  });

  // Start with a clean sheet; drawings are opened explicitly by the user.
  renderInspector();
  setStatus('Blank sheet — add symbols or text. Left-drag blank paper to select; middle-drag to pan.');
  updateStatus();
})();
