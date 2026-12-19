/* SPDX-FileCopyrightText: 2026 Anzar Sajid and other applicable rights holders
 * SPDX-License-Identifier: AGPL-3.0-only */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const file = $('file');
  const sheet = $('sheet');
  const reference = $('reference');
  const east = $('east');
  const north = $('north');
  const confirm = $('confirm');
  const convert = $('convert');
  const cancel = $('cancel');
  const output = $('export');
  const status = $('status');
  const body = $('rows');
  const selectAll = $('select-all');
  const clearAll = $('clear-all');
  const previous = $('previous');
  const next = $('next');
  const pageInfo = $('page-info');
  const pageSize = 100;
  let book, worker, pendingReject;
  let results = [];
  let generation = 0;
  let page = 0;

  function clearResults() {
    results = [];
    page = 0;
    body.replaceChildren();
    output.disabled = selectAll.disabled = clearAll.disabled = true;
    previous.disabled = next.disabled = true;
    pageInfo.textContent = '';
  }

  function stop() {
    generation++;
    if (worker) worker.terminate();
    worker = null;
    if (pendingReject) {
      const reject = pendingReject;
      pendingReject = null;
      reject(Error('Cancelled'));
    }
    cancel.disabled = true;
    convert.disabled = !book || !confirm.checked;
  }

  function option(select, value, label) {
    const node = document.createElement('option');
    node.value = value;
    node.textContent = label;
    select.append(node);
  }

  function columns() {
    confirm.checked = false;
    convert.disabled = true;
    clearResults();
    const ws = book.Sheets[sheet.value];
    for (const select of [reference, east, north]) {
      select.replaceChildren();
      option(select, '', select === reference ? 'None' : 'Choose a column');
      if (ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref']);
        for (let c = 0; c <= range.e.c; c++) {
          const letter = XLSX.utils.encode_col(c);
          const cell = ws[XLSX.utils.encode_cell({r: 0, c})];
          option(select, String(c), letter + ' — ' + (cell?.w ?? cell?.v ?? '(blank heading)'));
        }
      }
      select.disabled = !ws['!ref'];
    }
    status.textContent = ws['!ref']
      ? 'Assign columns and confirm the input CRS before converting.'
      : 'This worksheet is empty. Choose another worksheet.';
  }

  file.addEventListener('change', async () => {
    stop();
    const token = generation;
    book = null;
    clearResults();
    sheet.replaceChildren();
    sheet.disabled = true;
    for (const select of [reference, east, north]) select.disabled = true;
    convert.disabled = true;
    if (!file.files.length) {
      status.textContent = 'Choose a workbook to begin.';
      return;
    }
    try {
      if (file.files[0].size > 20 * 1024 * 1024) throw Error('Workbook exceeds 20 MB.');
      const bytes = await file.files[0].arrayBuffer();
      if (token !== generation) return;
      book = ICMWorkbookReader.read(bytes, {cellDates: true});
      book.SheetNames.forEach((name, index) => {
        const hidden = book.Workbook?.Sheets?.[index]?.Hidden;
        option(sheet, name, name + (hidden ? ' (hidden)' : ''));
      });
      sheet.disabled = false;
      columns();
    } catch (error) {
      if (token === generation) status.textContent = 'Could not open workbook: ' + error.message;
    }
  });

  sheet.addEventListener('change', () => { stop(); columns(); });
  for (const select of [reference, east, north]) {
    select.addEventListener('change', () => {
      stop();
      confirm.checked = false;
      convert.disabled = true;
      clearResults();
      status.textContent = 'Assignments changed. Convert again to preview.';
    });
  }
  confirm.addEventListener('change', () => {
    stop();
    clearResults();
    convert.disabled = !book || !confirm.checked || !book.Sheets[sheet.value]['!ref'];
    status.textContent = confirm.checked ? 'CRS confirmed. Convert to preview.' : 'Confirm the input CRS to convert.';
  });
  cancel.addEventListener('click', () => {
    stop();
    clearResults();
    status.textContent = 'Conversion cancelled.';
  });

  function updateSelection() {
    const included = results.filter(item => item.included).length;
    const pages = Math.ceil(results.length / pageSize);
    pageInfo.textContent = results.length
      ? 'Page ' + (page + 1) + ' of ' + pages + ' · ' + included + ' rows included in download.' : '';
    selectAll.disabled = !results.some(item => !item.error);
    clearAll.disabled = output.disabled = included === 0;
  }

  function draw() {
    body.replaceChildren();
    const pages = Math.ceil(results.length / pageSize);
    page = Math.max(0, Math.min(page, pages - 1));
    previous.disabled = page <= 0;
    next.disabled = page >= pages - 1;
    updateSelection();
    for (const item of results.slice(page * pageSize, (page + 1) * pageSize)) {
      const tr = document.createElement('tr');
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = !!item.included;
      check.disabled = !!item.error;
      check.setAttribute('aria-label', 'Include source row ' + item.row + ' in download');
      check.addEventListener('change', () => { item.included = check.checked; updateSelection(); });
      const td = document.createElement('td');
      td.append(check);
      tr.append(td);
      for (const value of [item.row, item.ref, item.x, item.y, item.lon, item.lat, item.error || 'Converted']) {
        const cell = document.createElement('td');
        cell.textContent = value ?? '';
        tr.append(cell);
      }
      body.append(tr);
    }
  }

  function batch(points) {
    return new Promise((resolve, reject) => {
      pendingReject = reject;
      worker.onmessage = event => {
        pendingReject = null;
        if (event.data.error) reject(Error(event.data.error));
        else resolve(event.data.points);
      };
      worker.onerror = () => {
        pendingReject = null;
        reject(Error('Coordinate worker unavailable.'));
      };
      worker.postMessage({points}, [points.buffer]);
    });
  }

  async function transform(items, token) {
    if (token !== generation) return;
    try {
      const points = new Float64Array(items.flatMap(item => [item.x, item.y]));
      const converted = await batch(points);
      if (token !== generation) return;
      items.forEach((item, index) => {
        item.lon = converted[index * 2];
        item.lat = converted[index * 2 + 1];
      });
    } catch (error) {
      if (token !== generation) return;
      if (!error.message.includes('outside the supported grid')) throw error;
      if (items.length === 1) {
        items[0].error = 'Outside grid or conversion unavailable; check source and grid.';
        return;
      }
      const middle = Math.floor(items.length / 2);
      await transform(items.slice(0, middle), token);
      await transform(items.slice(middle), token);
    }
  }

  function isFormula(cell) {
    return cell && ['f', 'F', 'D'].some(key => Object.hasOwn(cell, key));
  }

  function isNumericCoordinate(cell) {
    return cell?.t === 'n' && Number.isFinite(cell.v);
  }

  convert.addEventListener('click', async () => {
    stop();
    clearResults();
    if (!book || !confirm.checked) {
      status.textContent = 'Confirm the input CRS before conversion.';
      return;
    }
    if (east.value === '' || north.value === '' || east.value === north.value) {
      status.textContent = 'Choose different easting and northing columns.';
      return;
    }
    const ws = book.Sheets[sheet.value];
    if (!ws['!ref']) {
      status.textContent = 'This worksheet is empty. Choose another worksheet.';
      return;
    }
    const range = XLSX.utils.decode_range(ws['!ref']);
    const ec = Number(east.value), nc = Number(north.value);
    const rc = reference.value === '' ? null : Number(reference.value);
    for (let r = 1; r <= range.e.r; r++) {
      const a = ws[XLSX.utils.encode_cell({r, c: ec})];
      const b = ws[XLSX.utils.encode_cell({r, c: nc})];
      const ref = rc === null ? null : ws[XLSX.utils.encode_cell({r, c: rc})];
      if (!a && !b && !ref) continue;
      // Preserve text identifiers and the displayed format of numeric identifiers.
      const item = {row: r + 1, ref: ref?.w ?? ref?.v ?? '', x: a?.v ?? '', y: b?.v ?? ''};
      if (isFormula(a) || isFormula(b)) item.error = 'Formula in coordinate cell.';
      else if (isFormula(ref)) item.error = 'Formula in reference cell.';
      else if (a?.t === 'e' || b?.t === 'e') item.error = 'Spreadsheet error in coordinate cell.';
      else if (ref?.t === 'e') item.error = 'Spreadsheet error in reference cell.';
      else if (a?.t === 'd' || b?.t === 'd') item.error = 'Date or time in coordinate cell.';
      else if (!isNumericCoordinate(a) || !isNumericCoordinate(b)) item.error = 'Both coordinates must be numeric.';
      if (item.error) {
        item.x = a?.w ?? item.x;
        item.y = b?.w ?? item.y;
      }
      results.push(item);
    }
    if (!results.length) {
      status.textContent = 'No data rows found.';
      return;
    }
    const good = results.filter(item => !item.error);
    if (!good.length) {
      draw();
      status.textContent = 'No valid coordinate rows. Check the errors below.';
      return;
    }
    const token = ++generation;
    const build = document.querySelector('meta[name="icm-build-sha"]')?.content;
    if (!/^(?:local|[a-f0-9]{40})$/.test(build || '')) {
      clearResults();
      status.textContent = 'Application version unavailable. Reload and try again.';
      return;
    }
    convert.disabled = true;
    cancel.disabled = false;
    status.textContent = 'Converting locally…';
    try {
      worker = new Worker('../assets/network-coordinate-worker.js?v=' + build);
      for (let i = 0; i < good.length; i += 6000) {
        await transform(good.slice(i, i + 6000), token);
        if (token !== generation) return;
      }
    } catch (error) {
      if (token !== generation) return;
      stop();
      clearResults();
      status.textContent = 'Conversion unavailable. Check the fixed application resources and try again.';
      return;
    }
    if (token !== generation) return;
    worker.terminate();
    worker = null;
    cancel.disabled = true;
    convert.disabled = !confirm.checked;
    draw();
    status.textContent = results.length + ' rows: ' + good.filter(item => !item.error).length +
      ' converted, ' + results.filter(item => item.error).length + ' with errors.';
  });

  selectAll.addEventListener('click', () => {
    for (const item of results) if (!item.error) item.included = true;
    draw();
  });
  clearAll.addEventListener('click', () => {
    for (const item of results) item.included = false;
    draw();
  });
  previous.addEventListener('click', () => { page--; draw(); });
  next.addEventListener('click', () => { page++; draw(); });
  output.addEventListener('click', () => {
    const selected = results.filter(item => item.included && !item.error);
    if (!selected.length) return;
    const rows = [
      ['Source sheet', 'Source row', 'Reference', 'Easting (m), BNG', 'Northing (m), BNG',
        'Longitude (degrees), ETRS89', 'Latitude (degrees), ETRS89', 'Status', 'Operation'],
      ...selected.map(item => [sheet.value, item.row, String(item.ref), item.x, item.y,
        item.lon, item.lat, 'Converted', 'OSTN15 BNG to ETRS89'])
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Converted');
    XLSX.writeFile(workbook, 'converted-coordinates.xlsx');
  });
})();
