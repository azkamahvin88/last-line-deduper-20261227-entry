// Last-Line Deduper: keep each distinct line once, at its last occurrence,
// in the order of those last occurrences. Byte-exact; LF is the only line
// separator. Reads the single file in /input, writes the same id in /output.
//
// Method: one backward walk over the raw bytes. The first time a line is met
// from the end is its last occurrence, so kept lines are compacted in place
// toward the end of the buffer (the write cursor only moves left, into space
// already scanned) and the answer is the buffer's tail. Lines of one or two
// bytes are remembered in a direct bitmap, three-byte lines by their exact
// packed bytes, and longer lines in an open-addressing hash table whose hits
// are always verified byte for byte, so hash collisions can never merge two
// different lines. The table stores each kept line's compacted position,
// which never moves again once written.
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');

const name = readdirSync('/input')[0];
const buf = readFileSync('/input/' + name);
const n = buf.length;
const outPath = '/output/' + name.replace(/\.in$/, '.out');

// A single line is its own answer.
if (n === 0 || buf.indexOf(10) === n - 1) {
  writeFileSync(outPath, buf);
} else {
  let cap = 1024;
  while (cap < n / 8) cap <<= 1;
  let mask = cap - 1;
  let pmask = mask * 2 + 1;
  // Interleaved slots: [compacted start + 1, key]; start 0 means empty.
  let tab = new Int32Array(cap * 2);
  let limit = (cap * 0.75) | 0;
  let inserted = 0;
  // Exact presence for lines of length 0, 1 and 2 (index 256 is length 0).
  const bmp = new Uint8Array(131072);

  let w = n; // output suffix is buf[w..n]
  let end = n; // current line is buf[s..end], LF included at end - 1
  let h = 0x811c9dc5 | 0; // running hash of the current line, bytes reversed

  for (let i = n - 2; ; i--) {
    const b = i >= 0 ? buf[i] : 10;
    if (b !== 10) {
      h = Math.imul(h ^ b, 0x01000193);
      continue;
    }
    const s = i + 1;
    const len = end - 1 - s;

    if (len <= 2) {
      const idx = len === 2 ? 65536 + (buf[s] << 8) + buf[s + 1]
        : len === 1 ? buf[s] : 256;
      if (!bmp[idx]) {
        bmp[idx] = 1;
        w -= end - s;
        if (w !== s) {
          if (w > s) for (let k = len; k >= 0; k--) buf[w + k] = buf[s + k];
          else for (let k = 0; k <= len; k++) buf[w + k] = buf[s + k];
        }
      }
    } else {
      // Three-byte lines pack exactly into 24 bits, tagged with bit 24 and
      // bits 25-31 clear. Longer lines store an avalanched hash with bit 25
      // set and bit 24 clear, so the two kinds of key can never be confused
      // and a packed key match needs no further comparison.
      let x;
      let exact = false;
      if (len === 3) {
        x = (buf[s] | (buf[s + 1] << 8) | (buf[s + 2] << 16) | 0x1000000) | 0;
        exact = true;
      } else {
        x = Math.imul((h ^ len) ^ ((h ^ len) >>> 16), 0x45d9f3b);
        x = ((x ^ (x >>> 16)) & ~0x1000000) | 0x2000000;
      }
      let p = (exact ? Math.imul(x, 0x9e3779b1) & mask : x & mask) * 2;
      for (;;) {
        const st = tab[p];
        if (st === 0) {
          w -= end - s;
          if (w !== s) {
            if (len < 48) {
              if (w > s) for (let k = len; k >= 0; k--) buf[w + k] = buf[s + k];
              else for (let k = 0; k <= len; k++) buf[w + k] = buf[s + k];
            } else {
              buf.copyWithin(w, s, end);
            }
          }
          tab[p] = w + 1;
          tab[p + 1] = x;
          if (++inserted > limit) {
            // Grow and rehash from the stored keys; positions stay valid.
            const old = tab;
            const ocap = cap;
            cap <<= 1;
            mask = cap - 1;
            pmask = mask * 2 + 1;
            limit = (cap * 0.75) | 0;
            tab = new Int32Array(cap * 2);
            for (let j = 0; j < ocap * 2; j += 2) {
              const ost = old[j];
              if (ost === 0) continue;
              const ox = old[j + 1];
              let q = ((ox & 0x3000000) === 0x1000000
                ? Math.imul(ox, 0x9e3779b1) & mask
                : ox & mask) * 2;
              while (tab[q] !== 0) q = (q + 2) & pmask;
              tab[q] = ost;
              tab[q + 1] = ox;
            }
          }
          break;
        }
        if (tab[p + 1] === x) {
          if (exact) break;
          const cs = st - 1;
          let eq = buf[cs + len] === 10;
          if (eq) {
            for (let k = 0; k < len; k++) {
              if (buf[cs + k] !== buf[s + k]) { eq = false; break; }
            }
          }
          if (eq) break;
        }
        p = (p + 2) & pmask;
      }
    }

    end = s;
    h = 0x811c9dc5 | 0;
    if (i < 0) break;
  }

  writeFileSync(outPath, buf.subarray(w));
}
