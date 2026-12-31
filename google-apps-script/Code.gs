/**
 * Google Apps Script Web App — Cầu nối đồng bộ RSVP trực tiếp cho Lữ đoàn 162
 *
 * Hướng dẫn cài đặt:
 * 1. Mở Google Sheet danh sách đại biểu:
 *    https://docs.google.com/spreadsheets/d/1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU/edit
 * 2. Chọn Tiện ích mở rộng (Extensions) → Apps Script
 * 3. Xóa code mặc định, dán toàn bộ file này vào Code.gs rồi bấm Lưu (Ctrl+S)
 * 4. Bấm Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment)
 *    - Loại: Ứng dụng web (Web app)
 *    - Thực thi với tư cách (Execute as): Tôi (Me)
 *    - Ai có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 * 5. Cấp quyền truy cập khi Google hỏi, sau đó copy URL kết thúc bằng /exec
 * 6. Dán URL đó vào biến môi trường GOOGLE_APPS_SCRIPT_URL trên Vercel rồi Redeploy.
 */

const DEFAULT_SPREADSHEET_ID = '1u32nVYPtzmFcMxWQKuE3Z7iulqxAJ6LFXZHFMGAGynU';
const OPTIONAL_SHARED_SECRET = ''; // Để trống nếu không dùng khóa bảo mật riêng
const TIMEZONE = 'Asia/Ho_Chi_Minh';

const REQUIRED_ATTENDANCE_COLUMNS = {
  yes: 'Có tham gia',
  no: 'Không tham gia',
  late: 'Đến muộn (phút)',
  note: 'Ghi chú',
  updatedAt: 'Cập nhật lần cuối',
};

function jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function normalizeText_(value) {
  return String(value === null || value === undefined ? '' : value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNamePart_(raw) {
  var text = String(raw === null || raw === undefined ? '' : raw)
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  text = text.replace(/^\d+\s*[.)]\s+/, '').trim();
  var dashMatch = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch && dashMatch[1]) {
    text = dashMatch[1].trim();
  }
  return text.replace(/[,;:\s-]+$/, '').trim();
}

function getTargetSheet_(spreadsheetId, sheetTitle) {
  var id = String(spreadsheetId || DEFAULT_SPREADSHEET_ID).trim();
  var ss = null;
  if (id) {
    try {
      ss = SpreadsheetApp.openById(id);
    } catch (err) {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    }
  } else {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }
  if (!ss) {
    throw new Error('Không mở được Google Sheet. Vui lòng kiểm tra ID bảng tính.');
  }

  var sheet = null;
  var title = String(sheetTitle || '').trim();
  if (title) {
    sheet = ss.getSheetByName(title);
  }
  if (!sheet) {
    var sheets = ss.getSheets();
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].getSheetId() === 0) {
        sheet = sheets[i];
        break;
      }
    }
    if (!sheet && sheets.length > 0) {
      sheet = sheets[0];
    }
  }
  if (!sheet) {
    throw new Error('Không tìm thấy trang tính (tab) trong Google Sheet.');
  }
  return { ss: ss, sheet: sheet };
}

function readAllRowsFromA1_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) {
    return [];
  }
  // QUAN TRỌNG: Luôn đọc từ A1 (KHÔNG dùng getDataRange) để index i luôn đúng với dòng i + 1
  return sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
}

function scoreHeaderRow_(row) {
  var score = 0;
  var nonEmpty = 0;

  for (var c = 0; c < row.length; c++) {
    var raw = String(row[c] === null || row[c] === undefined ? '' : row[c]).trim();
    if (!raw) continue;
    nonEmpty++;
    var h = normalizeText_(raw);
    if (!h) continue;

    if (
      h.indexOf('ho va ten') !== -1 ||
      h.indexOf('ho ten') !== -1 ||
      h.indexOf('ten dai bieu') !== -1 ||
      h.indexOf('ten khach') !== -1 ||
      h === 'ten' ||
      h.indexOf('full name') !== -1 ||
      h === 'name'
    ) {
      score += 6;
    } else if (
      h.indexOf('danh xung') !== -1 ||
      h.indexOf('xung ho') !== -1 ||
      h.indexOf('dong chi') !== -1 ||
      h.indexOf('ong ba') !== -1 ||
      h.indexOf('cap bac') !== -1 ||
      h.indexOf('quan ham') !== -1 ||
      h.indexOf('cap ham') !== -1 ||
      h.indexOf('chuc vu') !== -1 ||
      h.indexOf('chuc danh') !== -1 ||
      h.indexOf('title') !== -1 ||
      h.indexOf('position') !== -1
    ) {
      score += 4;
    } else if (
      h.indexOf('don vi') !== -1 ||
      h.indexOf('co quan') !== -1 ||
      h.indexOf('to chuc') !== -1 ||
      h.indexOf('unit') !== -1 ||
      h.indexOf('organization') !== -1
    ) {
      score += 4;
    } else if (h === 'stt' || h === 'tt' || h === 'so tt') {
      score += 3;
    } else if (
      h.indexOf('co tham gia') !== -1 ||
      h.indexOf('khong tham gia') !== -1 ||
      h.indexOf('den muon') !== -1 ||
      h.indexOf('ghi chu') !== -1
    ) {
      score += 3;
    }
  }

  if (nonEmpty < 2) return score > 0 ? 1 : 0;
  return score;
}

function findHeaderIndex_(normalizedHeaders, matcher) {
  for (var i = 0; i < normalizedHeaders.length; i++) {
    if (normalizedHeaders[i].length > 0 && matcher(normalizedHeaders[i])) {
      return i;
    }
  }
  return -1;
}

function detectHeaderAndColumns_(rows) {
  var headerRowIndex = 0;
  var bestScore = -1;
  var maxScan = Math.min(15, rows.length);

  for (var i = 0; i < maxScan; i++) {
    var score = scoreHeaderRow_(rows[i] || []);
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = i;
    }
  }

  var headerRow = rows[headerRowIndex] || [];
  var headers = [];
  var normalized = [];
  for (var c = 0; c < headerRow.length; c++) {
    var hText = String(headerRow[c] === null || headerRow[c] === undefined ? '' : headerRow[c]).trim();
    headers.push(hText);
    normalized.push(normalizeText_(hText));
  }

  var salutationIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('danh xung') !== -1 ||
      h.indexOf('xung ho') !== -1 ||
      h.indexOf('dong chi') !== -1 ||
      h.indexOf('ong ba') !== -1 ||
      h.indexOf('kinh gui') !== -1 ||
      h.indexOf('tu cach') !== -1 ||
      h.indexOf('dai tu') !== -1 ||
      h.indexOf('salutation') !== -1
    );
  });

  var rankIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('cap bac') !== -1 ||
      h.indexOf('quan ham') !== -1 ||
      h.indexOf('cap ham') !== -1 ||
      h.indexOf('hoc ham') !== -1 ||
      h === 'rank'
    );
  });

  var nameIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('ho va ten') !== -1 ||
      h.indexOf('ho ten') !== -1 ||
      h.indexOf('ten dai bieu') !== -1 ||
      h.indexOf('ten khach') !== -1 ||
      h === 'ten' ||
      h.indexOf('full name') !== -1 ||
      h === 'name'
    );
  });

  var titleIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('chuc vu') !== -1 ||
      h.indexOf('chuc danh') !== -1 ||
      h.indexOf('title') !== -1 ||
      h.indexOf('position') !== -1
    );
  });

  var inviteLevelIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('cap moi') !== -1 ||
      h.indexOf('don vi moi') !== -1 ||
      h.indexOf('nguon moi') !== -1 ||
      h.indexOf('invite level') !== -1
    );
  });

  var unitIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('don vi moi') === -1 &&
      (h.indexOf('don vi') !== -1 ||
        h.indexOf('co quan') !== -1 ||
        h.indexOf('to chuc') !== -1 ||
        h.indexOf('unit') !== -1 ||
        h.indexOf('organization') !== -1)
    );
  });

  var sttIdx = findHeaderIndex_(normalized, function (h) {
    return h === 'stt' || h === 'tt' || h === 'so tt' || h === 'no';
  });

  var noIdx = findHeaderIndex_(normalized, function (h) {
    return h.indexOf('khong tham gia') !== -1 || h.indexOf('vang') !== -1 || h.indexOf('absent') !== -1;
  });

  var yesIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('khong') === -1 &&
      (h.indexOf('co tham gia') !== -1 ||
        h === 'tham gia' ||
        h === 'co mat' ||
        h.indexOf('attending') !== -1)
    );
  });

  var lateIdx = findHeaderIndex_(normalized, function (h) {
    return (
      h.indexOf('den muon') !== -1 ||
      h.indexOf('tre') !== -1 ||
      h.indexOf('muon phut') !== -1 ||
      h.indexOf('late') !== -1
    );
  });

  var noteIdx = findHeaderIndex_(normalized, function (h) {
    return h.indexOf('ghi chu') !== -1 || h === 'note' || h === 'notes';
  });

  var updatedAtIdx = findHeaderIndex_(normalized, function (h) {
    return h.indexOf('cap nhat') !== -1 || h.indexOf('thoi gian') !== -1 || h.indexOf('updated') !== -1;
  });

  if (nameIdx === -1) {
    var maxCols = headers.length;
    for (var r = headerRowIndex + 1; r < Math.min(rows.length, headerRowIndex + 16); r++) {
      if ((rows[r] || []).length > maxCols) {
        maxCols = rows[r].length;
      }
    }
    var bestCol = headers.length > 1 ? 1 : 0;
    var bestColScore = -1;
    for (var col = 0; col < maxCols; col++) {
      if (col === yesIdx || col === noIdx || col === lateIdx || col === noteIdx || col === updatedAtIdx) {
        continue;
      }
      var colScore = 0;
      for (var rowIdx = headerRowIndex + 1; rowIdx < Math.min(rows.length, headerRowIndex + 20); rowIdx++) {
        var val = String((rows[rowIdx] || [])[col] || '').trim();
        if (!val) continue;
        if (/[a-zA-Z\u00C0-\u1EF9]/.test(val) && !/^\d+$/.test(val)) {
          colScore += val.indexOf(' ') !== -1 ? 3 : 1;
        }
      }
      if (colScore > bestColScore) {
        bestColScore = colScore;
        bestCol = col;
      }
    }
    nameIdx = bestCol;
  }

  if (sttIdx === -1 && nameIdx > 0) {
    var numCount = 0;
    var nonEmptyCount = 0;
    for (var sIdx = headerRowIndex + 1; sIdx < Math.min(rows.length, headerRowIndex + 25); sIdx++) {
      var sVal = String((rows[sIdx] || [])[0] || '').trim();
      if (!sVal) continue;
      nonEmptyCount++;
      if (/^\d+$/.test(sVal)) numCount++;
    }
    if (nonEmptyCount > 0 && numCount >= Math.ceil(nonEmptyCount * 0.7)) {
      sttIdx = 0;
    }
  }

  return {
    headerRowIndex: headerRowIndex,
    headerRowNumber: headerRowIndex + 1,
    headers: headers,
    columnMap: {
      sttIdx: sttIdx,
      salutationIdx: salutationIdx,
      rankIdx: rankIdx,
      nameIdx: nameIdx,
      titleIdx: titleIdx,
      unitIdx: unitIdx,
      inviteLevelIdx: inviteLevelIdx,
      yesIdx: yesIdx,
      noIdx: noIdx,
      lateIdx: lateIdx,
      noteIdx: noteIdx,
      updatedAtIdx: updatedAtIdx,
    },
  };
}

function ensureAttendanceColumns_(sheet, detected) {
  var headers = detected.headers.slice();
  var headerRowNumber = detected.headerRowNumber;
  var cm = detected.columnMap;

  function ensureCol(idx, label) {
    if (idx !== -1) return idx;
    var newIdx = headers.length;
    headers.push(label);
    sheet.getRange(headerRowNumber, newIdx + 1).setValue(label);
    return newIdx;
  }

  cm.yesIdx = ensureCol(cm.yesIdx, REQUIRED_ATTENDANCE_COLUMNS.yes);
  cm.noIdx = ensureCol(cm.noIdx, REQUIRED_ATTENDANCE_COLUMNS.no);
  cm.lateIdx = ensureCol(cm.lateIdx, REQUIRED_ATTENDANCE_COLUMNS.late);
  cm.noteIdx = ensureCol(cm.noteIdx, REQUIRED_ATTENDANCE_COLUMNS.note);
  cm.updatedAtIdx = ensureCol(cm.updatedAtIdx, REQUIRED_ATTENDANCE_COLUMNS.updatedAt);

  detected.headers = headers;
  return cm;
}

function buildRowCandidateNorms_(row, cm) {
  var rawName = String((row || [])[cm.nameIdx] || '').trim();
  var rawSalutation = cm.salutationIdx !== -1 ? String((row || [])[cm.salutationIdx] || '').trim() : '';
  var rawRank = cm.rankIdx !== -1 ? String((row || [])[cm.rankIdx] || '').trim() : '';

  var namePart = extractNamePart_(rawName);
  var normPart = normalizeText_(namePart);
  var normRaw = normalizeText_(rawName);

  var combined = [rawSalutation, rawRank, namePart].filter(Boolean).join(' ');
  var normCombined = normalizeText_(combined);

  return {
    rawName: rawName,
    normPart: normPart,
    normRaw: normRaw,
    normCombined: normCombined,
  };
}

function isExactMatch_(rowNorms, targetNorms) {
  if (!rowNorms.normRaw && !rowNorms.normPart) return false;
  for (var i = 0; i < targetNorms.length; i++) {
    var t = targetNorms[i];
    if (!t) continue;
    if (t === rowNorms.normPart || t === rowNorms.normRaw || t === rowNorms.normCombined) {
      return true;
    }
  }
  return false;
}

function isBoundaryMatch_(rowNorms, targetNorms) {
  if (!rowNorms.normRaw && !rowNorms.normPart) return false;
  for (var i = 0; i < targetNorms.length; i++) {
    var t = targetNorms[i];
    if (!t || t.length < 6) continue;
    var paddedTarget = ' ' + t + ' ';
    var paddedPart = ' ' + rowNorms.normPart + ' ';
    var paddedRaw = ' ' + rowNorms.normRaw + ' ';
    var paddedCombined = ' ' + rowNorms.normCombined + ' ';
    if (
      paddedPart.indexOf(paddedTarget) !== -1 ||
      paddedRaw.indexOf(paddedTarget) !== -1 ||
      paddedCombined.indexOf(paddedTarget) !== -1 ||
      (rowNorms.normPart.length >= 6 && paddedTarget.indexOf(paddedPart) !== -1)
    ) {
      return true;
    }
  }
  return false;
}

function verifySecret_(provided) {
  if (!OPTIONAL_SHARED_SECRET) return true;
  return String(provided || '').trim() === OPTIONAL_SHARED_SECRET;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (!verifySecret_(params.secret)) {
      return jsonResponse_({ ok: false, error: 'Sai khóa bảo mật đồng bộ.' });
    }

    var target = getTargetSheet_(params.spreadsheetId, params.sheetTitle);
    var rows = readAllRowsFromA1_(target.sheet);

    return jsonResponse_({
      ok: true,
      spreadsheetId: target.ss.getId(),
      sheetTitle: target.sheet.getName(),
      rows: rows,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var locked = false;
  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var body = JSON.parse(rawBody);

    if (!verifySecret_(body.secret)) {
      return jsonResponse_({ ok: false, error: 'Sai khóa bảo mật đồng bộ.' });
    }

    var mode = String(body.mode || 'update').trim();
    if (mode !== 'append') {
      mode = 'update';
    }

    var rsvp = String(body.rsvp || '').trim();
    if (rsvp !== 'yes' && rsvp !== 'no') {
      return jsonResponse_({ ok: false, error: 'Trạng thái xác nhận không hợp lệ.' });
    }

    var guestName = String(body.guestName || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    var fullName = String(body.fullName || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    var guestUnit = String(body.guestUnit || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 250);
    if (!guestName && !fullName) {
      return jsonResponse_({ ok: false, error: 'Thiếu thông tin họ tên đại biểu.' });
    }

    var lateParsed = parseInt(String(body.lateMinutes === undefined ? '0' : body.lateMinutes), 10);
    var lateMinutes = 0;
    if (rsvp === 'yes' && isFinite(lateParsed) && lateParsed > 0) {
      lateMinutes = Math.min(480, lateParsed);
    }

    var note = String(body.note === undefined || body.note === null ? '' : body.note)
      .trim()
      .slice(0, 500);

    var requestedRow = Number(body.rowNumber);

    locked = lock.tryLock(15000);
    if (!locked) {
      return jsonResponse_({
        ok: false,
        error: 'Hệ thống đang bận ghi dữ liệu, vui lòng bấm Xác Nhận lại sau vài giây.',
      });
    }

    var target = getTargetSheet_(body.spreadsheetId, body.sheetTitle);
    var sheet = target.sheet;
    var rows = readAllRowsFromA1_(sheet);
    if (rows.length === 0) {
      return jsonResponse_({ ok: false, error: 'Bảng tính Google Sheet đang trống.' });
    }

    var detected = detectHeaderAndColumns_(rows);
    var cm = ensureAttendanceColumns_(sheet, detected);

    var updatedAt = Utilities.formatDate(new Date(), TIMEZONE, 'HH:mm:ss dd/MM/yyyy');
    var yesVal = rsvp === 'yes' ? 'X' : '';
    var noVal = rsvp === 'no' ? 'X' : '';
    var lateVal = rsvp === 'yes' && lateMinutes > 0 ? lateMinutes : '';

    var targetRow = -1;

    if (mode === 'append') {
      var cleanDisplayName = (guestName || fullName).replace(/:/g, ' ').replace(/\s+/g, ' ').trim();
      var combinedLabel = guestUnit ? cleanDisplayName + ' - ' + guestUnit : cleanDisplayName;
      var normCombinedTarget = normalizeText_(combinedLabel);
      var normNameTarget = normalizeText_(cleanDisplayName);

      // Check if an identical guest row already exists (prevents duplicates on repeat submit)
      var supplementHeaderIdx = -1;
      for (var j = detected.headerRowIndex + 1; j < rows.length; j++) {
        var existingRaw = String((rows[j] || [])[cm.nameIdx] || '').trim();
        if (!existingRaw) continue;
        var normExisting = normalizeText_(existingRaw);
        if (normExisting.indexOf('khach moi bo sung') !== -1) {
          supplementHeaderIdx = j;
          continue;
        }
        var existingNorms = buildRowCandidateNorms_(rows[j], cm);
        if (
          normExisting === normCombinedTarget ||
          (!guestUnit && existingNorms.normPart === normNameTarget)
        ) {
          targetRow = j + 1;
          break;
        }
      }

      if (targetRow === -1) {
        var totalCols = Math.max(detected.headers.length, sheet.getLastColumn(), cm.updatedAtIdx + 1);
        var templateRow = rows.length > detected.headerRowNumber ? rows.length : -1;
        var nextStt = 1;

        if (supplementHeaderIdx === -1) {
          var sectionRow = rows.length + 1;
          sheet
            .getRange(sectionRow, cm.nameIdx + 1)
            .setValue('VI. KHÁCH MỜI BỔ SUNG:')
            .setFontWeight('bold');
          targetRow = sectionRow + 1;
        } else {
          var maxStt = 0;
          var countAfter = 0;
          for (var k = supplementHeaderIdx + 1; k < rows.length; k++) {
            var afterName = String((rows[k] || [])[cm.nameIdx] || '').trim();
            if (!afterName) continue;
            countAfter++;
            if (cm.sttIdx !== -1) {
              var parsedStt = parseInt(String((rows[k] || [])[cm.sttIdx] || '').trim(), 10);
              if (isFinite(parsedStt) && parsedStt > maxStt) {
                maxStt = parsedStt;
              }
            }
          }
          nextStt = maxStt > 0 ? maxStt + 1 : countAfter + 1;
          targetRow = rows.length + 1;
        }

        if (templateRow !== -1) {
          try {
            sheet
              .getRange(templateRow, 1, 1, totalCols)
              .copyTo(
                sheet.getRange(targetRow, 1, 1, totalCols),
                SpreadsheetApp.CopyPasteType.PASTE_FORMAT,
                false
              );
            sheet.getRange(targetRow, 1, 1, totalCols).setFontWeight('normal').setBackground(null);
          } catch (fmtErr) {
            // Ignore formatting copy issues
          }
        }

        if (cm.sttIdx !== -1) {
          sheet.getRange(targetRow, cm.sttIdx + 1).setValue(nextStt);
        }
        sheet.getRange(targetRow, cm.nameIdx + 1).setNumberFormat('@').setValue(combinedLabel);
        if (cm.titleIdx !== -1 && guestUnit) {
          sheet.getRange(targetRow, cm.titleIdx + 1).setNumberFormat('@').setValue(guestUnit);
        }
        if (cm.unitIdx !== -1 && guestUnit) {
          sheet.getRange(targetRow, cm.unitIdx + 1).setNumberFormat('@').setValue(guestUnit);
        }
        if (cm.inviteLevelIdx !== -1) {
          sheet.getRange(targetRow, cm.inviteLevelIdx + 1).setValue('Bổ sung');
        }
      }
    } else {
      var targetNorms = [];
      var normGuest = normalizeText_(guestName);
      var normFull = normalizeText_(fullName);
      var normGuestPart = normalizeText_(extractNamePart_(guestName));
      if (normGuest) targetNorms.push(normGuest);
      if (normFull && targetNorms.indexOf(normFull) === -1) targetNorms.push(normFull);
      if (normGuestPart && targetNorms.indexOf(normGuestPart) === -1) targetNorms.push(normGuestPart);

      // 1. Ưu tiên kiểm tra dòng được gửi lên nếu khớp tên đại biểu
      if (
        isFinite(requestedRow) &&
        requestedRow > detected.headerRowNumber &&
        requestedRow <= rows.length
      ) {
        var reqNorms = buildRowCandidateNorms_(rows[requestedRow - 1], cm);
        if (isExactMatch_(reqNorms, targetNorms) || isBoundaryMatch_(reqNorms, targetNorms)) {
          targetRow = requestedRow;
        }
      }

      // 2. Nếu dòng bị lệch (do BTC thêm/xóa dòng trên Sheet), tự tìm lại theo tên
      if (targetRow === -1) {
        var fallbackRow = -1;
        for (var i = detected.headerRowIndex + 1; i < rows.length; i++) {
          var rowNorms = buildRowCandidateNorms_(rows[i], cm);
          if (isExactMatch_(rowNorms, targetNorms)) {
            targetRow = i + 1;
            break;
          }
          if (fallbackRow === -1 && isBoundaryMatch_(rowNorms, targetNorms)) {
            fallbackRow = i + 1;
          }
        }
        if (targetRow === -1 && fallbackRow !== -1) {
          targetRow = fallbackRow;
        }
      }

      if (targetRow === -1) {
        return jsonResponse_({
          ok: false,
          error: 'Không tìm thấy dòng đại biểu tương ứng trong Google Sheet.',
        });
      }
    }

    sheet.getRange(targetRow, cm.yesIdx + 1).setValue(yesVal);
    sheet.getRange(targetRow, cm.noIdx + 1).setValue(noVal);
    sheet.getRange(targetRow, cm.lateIdx + 1).setValue(lateVal);
    sheet.getRange(targetRow, cm.noteIdx + 1).setNumberFormat('@').setValue(note);
    sheet.getRange(targetRow, cm.updatedAtIdx + 1).setNumberFormat('@').setValue(updatedAt);

    SpreadsheetApp.flush();

    return jsonResponse_({
      ok: true,
      mode: mode,
      rowNumber: targetRow,
      sheetTitle: sheet.getName(),
      rsvp: rsvp,
      lateMinutes: lateMinutes,
      note: note,
      updatedAt: updatedAt,
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    if (locked) {
      try {
        lock.releaseLock();
      } catch (releaseErr) {
        // Ignore lock release error
      }
    }
  }
}
