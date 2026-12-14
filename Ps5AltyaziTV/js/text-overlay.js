/* global window */
(function (root) {
  "use strict";
  function number(value) { return typeof value === "number" && isFinite(value); }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

  root.Ps5TextOverlay = function (layer, clock) {
    var boxes = Object.create(null);
    var frameWidth = 16, frameHeight = 9;
    var size = 34, style = "outline", fit = "contain";
    var counts = { moved: 0, smaller: 0, grid: false };

    function remove(id) {
      var box = boxes[id];
      if (!box) return;
      clock.clearTimeout(box.timer);
      layer.removeChild(box.element);
      delete boxes[id];
    }

    function measure(box, area, fontSize, widthHint) {
      var element = box.element, bounds = box.bounds;
      var readableWidth = Math.max(5, Math.min(24, element.textContent.length)) * fontSize * 0.55 + fontSize;
      var width = Math.min(area.w, Math.max(widthHint, readableWidth));
      var centerX = area.x + (bounds.x + bounds.w / 2) * area.w;
      var top = area.y + bounds.y * area.h;
      element.className = "text-box " + style;
      element.style.fontSize = fontSize + "px";
      element.style.width = width + "px";
      element.style.maxHeight = area.h + "px";
      element.style.left = clamp(centerX - width / 2, area.x, area.x + area.w - width) + "px";
      var height = element.offsetHeight;
      return { element: element, x: parseFloat(element.style.left), y: clamp(top, area.y, area.y + area.h - height),
        w: width, h: height };
    }

    function videoArea() {
      var width = layer.clientWidth, height = layer.clientHeight;
      var w = width, h = height;
      if (fit === "contain") {
        var scale = Math.min(width / frameWidth, height / frameHeight);
        w = frameWidth * scale;
        h = frameHeight * scale;
      }
      return {x: (width - w) / 2, y: (height - h) / 2, w: w, h: h};
    }

    function position(rect, area, placed, nearby) {
      var gap = 2;
      var xs = [rect.x], ys = [rect.y];
      placed.forEach(function (other) {
        if (!nearby) xs.push(other.x - rect.w - gap, other.x + other.w + gap);
        if (!nearby || (other.x < rect.x + rect.w + gap && other.x + other.w + gap > rect.x)) {
          ys.push(other.y - rect.h - gap, other.y + other.h + gap);
        }
      });
      if (!nearby) {
        xs.push(area.x, area.x + area.w - rect.w);
        ys.push(area.y, area.y + area.h - rect.h);
      }
      var best = null, score = Infinity;
      xs.forEach(function (x) {
        if (x < area.x - .01 || x + rect.w > area.x + area.w + .01) return;
        ys.forEach(function (y) {
          if ((nearby && Math.abs(y - rect.y) > area.h * .04) || y < area.y - .01 || y + rect.h > area.y + area.h + .01) return;
          var distance = Math.abs(y - rect.y) + Math.abs(x - rect.x) * 1.3;
          if (distance >= score) return;
          var blocked = placed.some(function (other) {
            return x < other.x + other.w + gap - .01 && x + rect.w + gap > other.x + .01 &&
              y < other.y + other.h + gap - .01 && y + rect.h + gap > other.y + .01;
          });
          if (!blocked) { best = { x: x, y: y }; score = distance; }
        });
      });
      return best;
    }

    // Optional v1 metadata. Legacy boxes continue to use the general placement engine.
    function chatStyle(block) {
      var b = block.bubble;
      if (!b || b.v !== 1 || !number(b.rgb) || Math.floor(b.rgb) !== b.rgb ||
          b.rgb < 0 || b.rgb > 16777215 || !number(b.lines) ||
          Math.floor(b.lines) !== b.lines || b.lines < 1 || b.lines > 20 ||
          (b.align !== "left" && b.align !== "right" && b.align !== "center")) return null;
      return b;
    }

    // Estimate the handset from the densest stack of source rows, not a
    // fixed game coordinate. A stray HUD label must not widen the handset.
    var handset = null;
    function sideColumn(rows, area) {
      var anchor, score = -1;
      rows.forEach(function (row) {
        var cx = row.bounds.x + row.bounds.w / 2, weight = 0;
        rows.forEach(function (other) {
          var b = other.bounds;
          if (Math.abs(cx - b.x - b.w / 2) <= .145) weight += other.fallback ? 1 : 2;
        });
        if (weight > score) { score = weight; anchor = cx; }
      });
      var l = 1, r = 0;
      rows.forEach(function (row) {
        var b = row.bounds;
        if (b.x > anchor + .15 || b.x + b.w < anchor - .15) return;
        l = Math.min(l, b.x);
        r = Math.max(r, b.x + b.w);
      });
      // Retain the known edges while a conversation scrolls down to a
      // single short reply. A horizontal move outside the edges reanchors.
      if (handset && l >= handset.l - .003 && r <= handset.r + .003) {
        l = handset.l;
        r = handset.r;
      } else handset = { l: l, r: r };
      var span = r - l, margin = .035 + Math.max(0, .20 - span) * .8;
      var edge = .012, left = l - margin, right = r + margin;
      var width = clamp(span * 1.12, .20, .32);
      var useLeft = left - edge >= width * .76 || left >= 1 - right;
      var room = (useLeft ? left : 1 - right) - edge;
      // Very wide OCR panels can exhaust both gutters. Never cover the
      // source row just to fit a caption.
      if (room < .075) {
        left = l - .008;
        right = r + .008;
        useLeft = left >= 1 - right;
        room = (useLeft ? left : 1 - right) - edge;
      }
      width = Math.min(room, width);
      return { x: area.x + (useLeft ? left - width : right) * area.w,
        w: Math.floor(width * area.w), room: Math.floor(room * area.w), left: useLeft };
    }

    function placeChat(rows, area) {
      if (!rows.length) { handset = null; return; }
      var lane = sideColumn(rows, area), gap = 2;
      var top = Math.ceil(area.y), bottom = Math.floor(area.y + area.h);
      rows.sort(function (a, b) { return a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x; });
      // Each source top owns the interval up to the next row. Reserve a
      // minimum slot only for coincident anchors, without accumulating drift.
      var min = Math.max(1, Math.min(Math.floor(area.h * .023),
        Math.floor((bottom - top + gap) / rows.length) - gap));
      var cursor = bottom + gap;
      var anchors = rows.map(function (row) { return Math.round(area.y + row.bounds.y * area.h); });
      var i;
      for (i = rows.length - 1; i >= 0; i--) {
        anchors[i] = Math.min(anchors[i], cursor - min - gap);
        cursor = anchors[i];
      }
      cursor = top;
      for (i = 0; i < rows.length; i++) {
        anchors[i] = Math.max(cursor, anchors[i]);
        cursor = anchors[i] + min + gap;
      }
      rows.forEach(function (row, index) {
        if (lane.w < 12) {
          row.element.style.visibility = "hidden";
          row.dirty = true;
          return;
        }
        var b = row.bounds, align = row.chat.align;
        var y = anchors[index], available = (index + 1 < rows.length ? anchors[index + 1] - gap : bottom) - y;
        var h = Math.min(available, Math.max(min, Math.floor(b.h * area.h)));
        var w = Math.min(lane.w, Math.ceil(Math.max(.055, b.w * 1.10) * area.w));
        var x = lane.x + (lane.w - w) * (align === "right" ? 1 : align === "left" ? 0 : .5);
        // Grow away from the phone before reducing the font. Use spare
        // vertical space only within this row's slot.
        var readable = Math.max(12, Math.round(area.h * .018));
        var ink = b.text.length * readable * readable * .74;
        var extra = Math.max(0, Math.min(lane.room - lane.w, Math.ceil(ink / h) - w));
        if (lane.left) x -= extra;
        w += extra;
        h = Math.min(available, Math.max(h, Math.ceil(ink / w)));
        paintChat(row, area, { x: Math.round(x), y: y, w: w, h: h });
      });
    }

    function paintChat(box, area, rect) {
      var b = box.bounds, meta = box.chat, el = box.element, css = el.style;
      var x = rect.x, y = rect.y, w = rect.w, h = rect.h;
      if (box.x !== x) css.left = x + "px";
      if (box.y !== y) css.top = y + "px";
      box.x = x;
      box.y = y;
      if (!box.dirty && box.w === w && box.h === h) return;
      box.w = w;
      box.h = h;
      box.dirty = false;
      el.className = "text-box chat";
      css.width = w + "px";
      css.height = h + "px";
      css.maxHeight = h + "px";
      css.textAlign = meta.align === "center" ? "center" : "left";
      var rgb = meta.rgb;
      css.backgroundColor = "#" + ("000000" + rgb.toString(16)).slice(-6);
      css.color = ((rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114) > 150000 ? "#000" : "#fff";
      var pad = Math.min(Math.floor(w / 12), Math.ceil(h / meta.lines * .12));
      css.padding = "0 " + pad + "px";
      css.visibility = "visible";
      // Measure actual Turkish glyphs. Keep the bounded rectangle even on an overfull line.
      var cap = Math.max(1, Math.floor(Math.min(area.h * .035, h / (meta.lines * 1.12))));
      var low = 1, high = cap, best = 0, mid;
      function fits() { return el.scrollHeight <= h && el.scrollWidth <= w; }
      if (el.textContent !== b.text) el.textContent = b.text;
      while (low <= high) {
        mid = Math.floor((low + high) / 2);
        css.fontSize = mid + "px";
        css.lineHeight = "1.12";
        if (!fits()) css.lineHeight = "1.02";
        if (fits()) { best = mid; low = mid + 1; } else high = mid - 1;
      }
      css.fontSize = (best || 1) + "px";
      css.lineHeight = "1.12";
      if (!fits()) css.lineHeight = "1.02";
    }

    function layout() {
      var area = videoArea(), placed = [];
      counts = { moved: 0, smaller: 0, grid: false };
      if (!area.w || !area.h) return;
      var all = Object.keys(boxes);
      var rows = all.map(function (id) { return boxes[id]; }).filter(function (box) { return box.chat; });
      placeChat(rows, area);
      var ids = all.filter(function (id) { return !boxes[id].chat; }).sort(function (a, b) {
        var first = boxes[a].bounds, second = boxes[b].bounds;
        return Number(second.text.length > 60) - Number(first.text.length > 60) ||
          first.y - second.y || first.x - second.x || (a < b ? -1 : 1);
      });
      var font = Math.max(16, size * .72), small = Math.max(14, font * .80);
      for (var i = 0; i < ids.length; i++) {
        var box = boxes[ids[i]], width = box.bounds.w * area.w;
        var rect = measure(box, area, font, width);
        var best = position(rect, area, placed, true);
        if (!best) {
          var wide = box.bounds.text.length > 60 ? Math.max(width, area.w * .24) : width * .85;
          rect = measure(box, area, small, wide);
          best = position(rect, area, placed, true) || position(rect, area, placed, false);
          if (!best) break;
          counts.smaller++;
        }
        if (rect.x !== best.x || rect.y !== best.y) counts.moved++;
        rect.x = best.x;
        rect.y = best.y;
        rect.element.style.left = rect.x + "px";
        rect.element.style.top = rect.y + "px";
        rect.element.style.visibility = "visible";
        placed.push(rect);
      }
      if (i === ids.length) return;
      // Only an overfull scene needs a grid. Keep every box accessible and avoid
      // layering unreadable text over another box when no free rectangle exists.
      counts.grid = true;
      ids.sort(function (a, b) { return boxes[a].bounds.y - boxes[b].bounds.y || boxes[a].bounds.x - boxes[b].bounds.x; });
      var columns = Math.min(ids.length, Math.max(1, Math.ceil(Math.sqrt(ids.length * area.w / area.h))));
      var cellWidth = area.w / columns, cellHeight = area.h / Math.ceil(ids.length / columns);
      ids.forEach(function (id, index) {
        var element = boxes[id].element, css = element.style;
        element.className = "text-box " + style;
        css.fontSize = small + "px";
        css.width = Math.max(1, cellWidth - 2) + "px";
        css.maxHeight = Math.max(1, cellHeight - 2) + "px";
        css.left = area.x + (index % columns) * cellWidth + "px";
        css.top = area.y + Math.floor(index / columns) * cellHeight + "px";
        css.visibility = "visible";
      });
    }

    this.diagnostics = function () { return counts; };

    function valid(block) {
      return block && typeof block.id === "string" && block.id.length <= 40 &&
        typeof block.text === "string" && block.text.length > 0 && block.text.length <= 1200 &&
        number(block.x) && number(block.y) && number(block.w) && number(block.h) && number(block.ttlMs) &&
        block.x >= 0 && block.y >= 0 && block.w > 0 && block.h > 0 &&
        block.x + block.w <= 1.000001 && block.y + block.h <= 1.000001 && block.ttlMs > 0;
    }

    function arm(box, id, ttl) {
      clock.clearTimeout(box.timer);
      box.timer = clock.setTimeout(function () { remove(id); layout(); }, clamp(ttl, 1, 15000));
    }

    // A heartbeat can extend an existing snapshot, never recreate its DOM.
    this.renewPhone = function (ttl, count) {
      var ids = Object.keys(boxes);
      if (!number(ttl) || ttl <= 0 || !ids.length || ids.length !== count ||
          !ids.every(function (id) { return !!boxes[id].chat; })) return false;
      ids.forEach(function (id) { arm(boxes[id], id, ttl); });
      return true;
    };

    this.update = function (message) {
      if (!Array.isArray(message.blocks) || message.blocks.length > 24 ||
          !number(message.frameWidth) || !number(message.frameHeight) ||
          message.frameWidth <= 0 || message.frameHeight <= 0 || !message.blocks.every(valid)) return false;
      var resized = frameWidth !== message.frameWidth || frameHeight !== message.frameHeight;
      frameWidth = message.frameWidth;
      frameHeight = message.frameHeight;
      // Android 4.2.1 identifies only detected bubbles. 4.2.2 also
      // identifies smart phone lists, notifications and plain OCR rows.
      var phone = message.phone === true || message.blocks.some(chatStyle);
      var seen = Object.create(null), needsLayout = resized;
      message.blocks.forEach(function (block) {
        var box = boxes[block.id];
        var changed = !box || resized || box.bounds.x !== block.x || box.bounds.y !== block.y ||
          box.bounds.w !== block.w || box.bounds.h !== block.h;
        if (!box) {
          box = {element: layer.ownerDocument.createElement("div"), timer: null};
          boxes[block.id] = box;
          layer.appendChild(box.element);
        }
        var chat = chatStyle(block), old = box.chat;
        var fallback = phone && !chat;
        if (fallback) chat = { rgb: 0x28374c, lines: 1, align: "left" };
        if (box.fallback !== fallback) changed = true;
        box.fallback = fallback;
        var dirty = !box.bounds || box.bounds.text !== block.text || !!chat !== !!old ||
          (chat && (old.rgb !== chat.rgb || old.lines !== chat.lines || old.align !== chat.align));
        if (old && !chat) {
          box.element.style.cssText = "";
          box.x = box.y = null;
        }
        box.chat = chat;
        if (dirty) { box.dirty = true; changed = true; }
        if (!chat && box.element.textContent !== block.text) {
          box.element.textContent = block.text;
          changed = true;
        }
        box.bounds = block;
        if (changed) needsLayout = true;
        seen[block.id] = true;
        arm(box, block.id, block.ttlMs);
      });
      Object.keys(boxes).forEach(function (id) { if (!seen[id]) { remove(id); needsLayout = true; } });
      if (needsLayout) layout();
      return message.blocks.length > 0;
    };
    this.appearance = function (fontSize, appearance, mode) {
      size = fontSize || 34;
      style = appearance;
      fit = mode;
      layout();
    };
    this.layout = layout;
    this.clear = function () { handset = null; Object.keys(boxes).forEach(remove); counts = { moved: 0, smaller: 0, grid: false }; };
  };
}(window));
