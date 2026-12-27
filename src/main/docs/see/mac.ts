// The same helper on a Mac: Apple's Vision reads the picture, PDFKit draws the page of a PDF, asked by the Mac's own
// osascript in JavaScript. One line in, one line out, as on Windows; places come as corners, in shares of the page.
export const MAC = String.raw`
ObjC.import('Foundation'); ObjC.import('Vision'); ObjC.import('Quartz'); ObjC.import('AppKit');
const io = $.NSFileHandle.fileHandleWithStandardInput, oi = $.NSFileHandle.fileHandleWithStandardOutput;
const say = (o) => oi.writeData($(JSON.stringify(o) + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
const fresh = () => { const r = $.VNRecognizeTextRequest.alloc.init; r.recognitionLevel = 0; r.usesLanguageCorrection = false; try { r.automaticallyDetectsLanguage = true } catch (e) {} return r };
let langs = []; try { langs = ObjC.deepUnwrap(fresh().supportedRecognitionLanguagesAndReturnError($())) || [] } catch (e) {}
say({ ready: 1, langs: langs.join(' '), use: langs[0] || 'en-US' });
let doc = null, docAt = '';
const read = (q) => {
  const url = $.NSURL.fileURLWithPath(q.f); let data, w = 0, h = 0;
  if (q.page) {
    if (docAt !== q.f) { doc = $.PDFDocument.alloc.initWithURL(url); docAt = q.f }
    if (doc.isNil() || doc.isLocked) { docAt = ''; throw 'locked' }
    const p = doc.pageAtIndex(q.page - 1); if (p.isNil()) throw 'broken';
    let b = p.boundsForBox(1), pw = b.size.width, ph = b.size.height; if (p.rotation % 180) { const x = pw; pw = ph; ph = x }
    const k = q.max / Math.max(pw, ph) / 2; w = Math.round(pw * k); h = Math.round(ph * k);
    data = p.thumbnailOfSizeForBox($.NSMakeSize(w, h), 1).TIFFRepresentation;
  } else data = $.NSData.dataWithContentsOfURL(url);
  if (!data || data.isNil()) throw 'broken';
  const im = $.NSBitmapImageRep.imageRepWithData(data); if (im.isNil()) throw 'kind';
  w = Number(im.pixelsWide); h = Number(im.pixelsHigh); if (w * h > 1.5e8) throw 'large';
  // A photo taken upright lies on its side in the file, and says so: NSImage has turned it, and so has Vision.
  const up = $.NSImage.alloc.initWithData(data); if (!up.isNil() && (up.size.width - up.size.height) * (w - h) < 0) { const x = w; w = h; h = x }
  if ((q.turn || 0) % 180) { const x = w; w = h; h = x }
  if (q.jpg) {
    const k = Math.min(1, q.max / Math.max(w, h)), size = $.NSMakeSize(Math.round(w * k / 2), Math.round(h * k / 2)), to = $.NSImage.alloc.initWithSize(size);
    to.lockFocus; up.drawInRect($.NSMakeRect(0, 0, size.width, size.height)); to.unlockFocus;
    return { w: w, h: h, full: Math.max(w, h), jpg: ObjC.unwrap($.NSBitmapImageRep.imageRepWithData(to.TIFFRepresentation).representationUsingTypeProperties(3, $({})).base64EncodedStringWithOptions(0)) };
  }
  const turned = { 0: 1, 90: 6, 180: 3, 270: 8 }[q.turn || 0];
  const hand = turned === 1 ? $.VNImageRequestHandler.alloc.initWithDataOptions(data, $({})) : $.VNImageRequestHandler.alloc.initWithDataOrientationOptions(data, turned, $({}));
  const r = fresh(); if (!hand.performRequestsError($([r]), $())) throw 'broken';
  const all = r.results, words = [];
  for (let i = 0; i < Number(all.count); i++) {
    const o = all.objectAtIndex(i), c = o.topCandidates(1); if (!Number(c.count)) continue;
    const top = c.objectAtIndex(0), text = ObjC.unwrap(top.string), whole = [o.topLeft, o.topRight, o.bottomRight, o.bottomLeft].map((p) => [p.x, 1 - p.y]);
    for (const m of text.matchAll(/\S+/g)) {
      let q4 = null;
      try { const x = top.boundingBoxForRangeError($.NSMakeRange(m.index, m[0].length), $()); if (!x.isNil()) q4 = [x.topLeft, x.topRight, x.bottomRight, x.bottomLeft].map((p) => [p.x, 1 - p.y]) } catch (e) {}
      // By its share of the line, where a word has no box of its own.
      if (!q4) { const a = m.index / text.length, b = (m.index + m[0].length) / text.length, on = (s, e, k) => [s[0] + (e[0] - s[0]) * k, s[1] + (e[1] - s[1]) * k]; q4 = [on(whole[0], whole[1], a), on(whole[0], whole[1], b), on(whole[3], whole[2], b), on(whole[3], whole[2], a)] }
      words.push([i, ...q4.flat().map((n) => Math.round(n * 1e5) / 1e5), m[0]].join('\t'));
    }
  }
  return { w: w, h: h, full: Math.max(w, h), corners: 1, words: words.join('\n') };
};
let held = $.NSMutableData.data;
for (;;) {
  const more = io.availableData; if (!Number(more.length)) break;
  held.appendData(more);
  let text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(held, $.NSUTF8StringEncoding)), at;
  if (text === undefined) continue;
  while ((at = text.indexOf('\n')) >= 0) {
    const line = text.slice(0, at); text = text.slice(at + 1);
    if (!line) continue;
    const q = JSON.parse(line); let a;
    try { a = read(q) } catch (e) { a = { no: /^(away|large|locked|kind)$/.test(String(e)) ? String(e) : 'broken', why: String(e) } }
    a.id = q.id; say(a);
  }
  held = $.NSMutableData.dataWithData($(text).dataUsingEncoding($.NSUTF8StringEncoding));
}
`
