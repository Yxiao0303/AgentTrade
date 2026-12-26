// Small, offline OOXML writer for tabular AgentTrade deliveries.
(function () {
  'use strict';
  const utf8 = new TextEncoder();
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const clean = value => String(value ?? '').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
  const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function sheetName(name, used) {
    const base = clean(name).replace(/[\\/:*?\[\]\n\t]/g, ' ').trim()
      .replace(/^'+|'+$/g, '').trim() || '工作表';
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? '' : ' (' + n + ')';
      const title = base.slice(0, 31 - suffix.length).replace(/[\uD800-\uDBFF]$/, '')
        .replace(/['\s]+$/, '') + suffix;
      const key = title.toUpperCase();
      if (!used.has(key)) {
        used.add(key);
        return title;
      }
    }
  }

  function column(index) {
    let key = '';
    for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) {
      key = String.fromCharCode(65 + (n - 1) % 26) + key;
    }
    return key;
  }

  function width(line) {
    let size = 0;
    for (const ch of line) size += ch.charCodeAt(0) >= 0x2e80 || ch === '\t' ? 2 : 1;
    return size;
  }

  function worksheet({ headers, rows }) {
    if (!Array.isArray(headers) || !headers.length || headers.length > 16384 ||
        !Array.isArray(rows) || rows.length > 1048575) {
      throw new Error('请提供有效表头和数据，且不要超出 Excel 的行列限制');
    }
    const widths = Array(headers.length).fill(13);
    const letters = widths.map((_, i) => column(i));
    const data = [headers, ...rows];
    const range = 'A1:' + letters.at(-1) + data.length;
    for (const row of data) {
      if (!Array.isArray(row) || row.length > headers.length) throw new Error('数据列数与表头不匹配');
      row.forEach((value, i) => {
        const text = clean(value);
        if (text.length > 32767) throw new Error('单元格文本超出 Excel 的 32767 字符上限');
        for (const line of text.split('\n')) {
          widths[i] = Math.min(58, Math.max(widths[i], width(line) + (row === headers ? 6 : 3)));
        }
      });
    }
    const cols = widths.map((w, i) =>
      '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('');
    const body = data.map((row, r) => {
      let lines = 1;
      const style = !r ? 1 : r % 2 ? 2 : 3;
      const cells = letters.map((letter, i) => {
        const value = row[i], text = clean(value);
        const usable = widths[i] - (r ? 2 : 5);
        const count = text.split('\n').reduce((sum, line) =>
          sum + Math.max(1, Math.ceil(width(line) / usable)), 0);
        lines = Math.max(lines, count);
        const start = '<c r="' + letter + (r + 1) + '" s="' + style + '"';
        if (r && Number.isFinite(value) && Math.abs(value) < 1e15) {
          return start + ' t="n"><v>' + value + '</v></c>';
        }
        // Text (even a leading =, +, - or @) never becomes a formula or hyperlink.
        return start + ' t="inlineStr"><is><t xml:space="preserve">' +
          escape(text) + '</t></is></c>';
      }).join('');
      const height = Math.min(409, lines * 17 + (r ? 8 : 14));
      return '<row r="' + (r + 1) + '" ht="' + height + '" customHeight="1">' + cells + '</row>';
    }).join('');
    return '<worksheet xmlns="' + main + '"><dimension ref="' + range + '"/>' +
      '<sheetViews><sheetView showGridLines="0" workbookViewId="0">' +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '</sheetView></sheetViews><cols>' + cols + '</cols><sheetData>' + body +
      '</sheetData><autoFilter ref="' + range + '"/></worksheet>';
  }

  const styles = '<styleSheet xmlns="' + main + '">' +
    '<fonts count="2"><font><sz val="11"/><color rgb="FF192B46"/><name val="Microsoft YaHei"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF30459B"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF0F5FF"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    [2, 0, 3].map(fill =>
      '<xf numFmtId="0" fontId="' + (fill === 2 ? 1 : 0) + '" fillId="' + fill +
      '" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1">' +
      '<alignment vertical="center" wrapText="1"/></xf>').join('') +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  // ZIP method 0 (stored) works offline without compression libraries.
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
    return n;
  });

  function archive(files) {
    const entries = Object.entries(files).map(([path, content]) => {
      const name = utf8.encode(path), data = utf8.encode(xml + content);
      let crc = 0xffffffff;
      for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
      return { name, data, crc: ~crc };
    });
    const length = entries.reduce((sum, e) => sum + 76 + 2 * e.name.length + e.data.length, 22);
    if (length >= 2 ** 32) throw new Error('工作簿过大，请分批导出');
    const bytes = new Uint8Array(length), view = new DataView(bytes.buffer);
    let pos = 0;
    function word(v) { view.setUint16(pos, v, true); pos += 2; }
    function dword(v) { view.setUint32(pos, v, true); pos += 4; }
    function put(arr) { bytes.set(arr, pos); pos += arr.length; }
    function header(e) {
      word(20); word(0x800); word(0); word(0); word(0x21);
      dword(e.crc); dword(e.data.length); dword(e.data.length);
      word(e.name.length); word(0);
    }
    for (const e of entries) {
      e.offset = pos;
      dword(0x04034b50); header(e); put(e.name); put(e.data);
    }
    const start = pos;
    for (const e of entries) {
      dword(0x02014b50); word(20); header(e);
      word(0); word(0); word(0); dword(0); dword(e.offset); put(e.name);
    }
    const size = pos - start;
    dword(0x06054b50); word(0); word(0); word(entries.length); word(entries.length);
    dword(size); dword(start); word(0);
    return bytes;
  }

  function create(sheets) {
    if (!Array.isArray(sheets) || !sheets.length || sheets.length > 65530) {
      throw new Error('请提供至少一张工作表，最多 65530 张');
    }
    const used = new Set(['HISTORY']);
    const files = { 'xl/styles.xml': styles };
    const types = [], links = [], tabs = [];
    function part(path, kind, contentType, id) {
      types.push('<Override PartName="/xl/' + path +
        '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
        contentType + '+xml"/>');
      return '<Relationship Id="rId' + id + '" Type="' + rel + '/' + kind +
        '" Target="' + (kind === 'officeDocument' ? 'xl/' : '') + path + '"/>';
    }
    const relationships = inner => '<Relationships xmlns="' + pkg +
      '/relationships">' + inner + '</Relationships>';
    files['_rels/.rels'] = relationships(part('workbook.xml', 'officeDocument', 'sheet.main', 1));
    links.push(part('styles.xml', 'styles', 'styles', 1));
    sheets.forEach((sheet, i) => {
      const path = 'worksheets/sheet' + (i + 1) + '.xml';
      files['xl/' + path] = worksheet(sheet);
      links.push(part(path, 'worksheet', 'worksheet', i + 2));
      tabs.push('<sheet name="' + escape(sheetName(sheet.name, used)) + '" sheetId="' +
        (i + 1) + '" r:id="rId' + (i + 2) + '"/>');
    });
    files['xl/workbook.xml'] = '<workbook xmlns="' + main + '" xmlns:r="' +
      rel + '"><sheets>' + tabs.join('') + '</sheets></workbook>';
    files['xl/_rels/workbook.xml.rels'] = relationships(links.join(''));
    files['[Content_Types].xml'] = '<Types xmlns="' + pkg +
      '/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' + types.join('') + '</Types>';
    return archive(files);
  }

  globalThis.TradeBook = Object.freeze({ create });
})();
