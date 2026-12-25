const HEADER = 16
const SNAP = 0
const STEP = 1
const PREDICT = 2
const BLOCK = 3
const BLOCK_SIZE = 32

function packBlocks(coords, previous) {
  const bytes = new Uint8Array(coords.length + Math.ceil(coords.length / (BLOCK_SIZE * 2)) * 3)
  let offset = 0
  for (let first = 0; first < coords.length; first += BLOCK_SIZE * 2) {
    const end = Math.min(first + BLOCK_SIZE * 2, coords.length)
    let minX = 127, minZ = 127, maxX = -128, maxZ = -128
    for (let pos = first; pos < end; pos += 2) {
      const deltaX = coords[pos] - previous[pos]
      const deltaZ = coords[pos+1] - previous[pos+1]
      minX = Math.min(minX,deltaX)
      minZ = Math.min(minZ,deltaZ)
      maxX = Math.max(maxX,deltaX)
      maxZ = Math.max(maxZ,deltaZ)
    }
    const bitsX = 32 - Math.clz32(maxX-minX)
    const bitsZ = 32 - Math.clz32(maxZ-minZ)
    bytes[offset++] = minX
    bytes[offset++] = minZ
    bytes[offset++] = (bitsX << 4) | bitsZ
    let carry = 0, bits = 0
    for (let pos = first; pos < end; pos += 2) {
      carry |= (coords[pos] - previous[pos] - minX) << bits
      bits += bitsX
      carry |= (coords[pos+1] - previous[pos+1] - minZ) << bits
      bits += bitsZ
      while (bits >= 8) {
        bytes[offset++] = carry
        carry >>>= 8
        bits -= 8
      }
    }
    if (bits) bytes[offset++] = carry
  }
  return bytes.subarray(0,offset)
}

function unpackBlocks(view, coords, previous) {
  let offset = HEADER
  for (let first = 0; first < coords.length; first += BLOCK_SIZE * 2) {
    const end = Math.min(first + BLOCK_SIZE * 2, coords.length)
    const minX = view.getInt8(offset++)
    const minZ = view.getInt8(offset++)
    const sizes = view.getUint8(offset++)
    const bitsX = sizes >> 4, bitsZ = sizes & 15
    if (bitsX > 8 || bitsZ > 8) throw Error('分组位宽越界')
    let carry = 0, bits = 0
    for (let pos = first; pos < end; pos += 2) {
      while (bits < bitsX + bitsZ) {
        carry |= view.getUint8(offset++) << bits
        bits += 8
      }
      const east = previous[pos] + minX + (carry & ((1 << bitsX) - 1))
      carry >>>= bitsX
      const south = previous[pos+1] + minZ + (carry & ((1 << bitsZ) - 1))
      carry >>>= bitsZ
      bits -= bitsX + bitsZ
      if (east < 0 || east > 65535 || south < 0 || south > 65535) throw Error('位置超出区间')
      coords[pos] = east
      coords[pos+1] = south
    }
  }
  if (offset !== view.byteLength) throw Error('分组长度错误')
}

export class PositionStream {
  constructor(count) {
    this.count = count
    this.last = new Uint16Array(2 * count)
    this.older = new Uint16Array(2 * count)
    this.seq = -1
  }
  grow(count) {
    if(count===this.count)return
    if(count<this.count||count>65535)throw Error('位置容量无效')
    const last=new Uint16Array(count*2),older=new Uint16Array(count*2)
    last.set(this.last)
    older.set(this.older)
    this.count=count
    this.last=last
    this.older=older
  }
  commit(coords, seq) {
    this.older.set(seq === 0 ? coords : this.last)
    this.last.set(coords)
    this.seq = seq
  }
  encode(coords, tick) {
    const buffer = new ArrayBuffer(HEADER + this.count * 5)
    const view = new DataView(buffer)
    const octets = new Uint8Array(buffer)
    let cursor = 2 * HEADER
    const put = value => {
      if (cursor & 1) octets[cursor >> 1] |= value & 15
      else octets[cursor >> 1] = (value & 15) << 4
      cursor++
    }
    let run = 0
    const flush = () => {
      if (run <= 2) {
        for (let idx = 0; idx < run; idx++) put(4)
        run = 0
      } else if (run <= 18) { put(14); put(run-3); run = 0 }
      else { put(9); put((run - 1) >> 4); put(run - 1); run = 0 }
    }
    let compact = this.seq >= 0
    if (compact) {
      for (let pos = 0; pos < coords.length; pos += 2) {
        const diffX = coords[pos] - this.last[pos]
        const diffZ = coords[pos+1] - this.last[pos+1]
        if (diffX < -128 || diffX > 127 || diffZ < -128 || diffZ > 127) compact = false
        const errX = diffX - this.last[pos] + this.older[pos]
        const errZ = diffZ - this.last[pos+1] + this.older[pos+1]
        if (!(errX || errZ)) {
          if (++run === 256) flush()
          continue
        }
        flush()
        if (Math.max(Math.abs(errX), Math.abs(errZ)) <= 1) {
          put((errX + 1) * 3 + errZ + 1)
        } else if (!diffX && !diffZ) {
          put(13)
        } else if (errX >= -8 && errX < 8 && errZ >= -8 && errZ < 8) {
          put(10); put(errX); put(errZ)
        } else if (errX >= -32 && errX < 32 && errZ >= -32 && errZ < 32) {
          put(15); put(errX >> 2); put((errX << 2) | ((errZ >> 4) & 3)); put(errZ)
        } else if (errX >= -128 && errX < 128 && errZ >= -128 && errZ < 128) {
          put(11); put(errX >> 4); put(errX); put(errZ >> 4); put(errZ)
        } else {
          put(12)
          for (const shift of [12,8,4,0]) put(coords[pos] >> shift)
          for (const shift of [12,8,4,0]) put(coords[pos+1] >> shift)
        }
      }
      flush()
    }
    const predictedBytes = Math.ceil(cursor / 2)
    const simpleBytes = HEADER + this.count * (compact ? 2 : 4)
    let mode = this.seq >= 0 && predictedBytes < simpleBytes ? PREDICT : compact ? STEP : SNAP
    let length = mode === PREDICT ? predictedBytes : simpleBytes
    if (compact && length > HEADER + Math.ceil(this.count / BLOCK_SIZE) * 3) {
      const blocks = packBlocks(coords,this.last)
      if (HEADER + blocks.length < length) {
        mode = BLOCK
        length = HEADER + blocks.length
        octets.set(blocks,HEADER)
      }
    }
    if (mode === STEP) {
      for (let pos = 0; pos < coords.length; pos++) view.setInt8(HEADER + pos, coords[pos] - this.last[pos])
    } else if (mode === SNAP) {
      for (let pos = 0; pos < coords.length; pos++) view.setUint16(HEADER + 2 * pos, coords[pos], true)
    }
    view.setUint8(0, 1)
    view.setUint8(1, mode)
    view.setUint16(2, this.count, true)
    view.setUint32(4, this.seq + 1, true)
    view.setUint32(8, mode === SNAP ? 0xffffffff : this.seq, true)
    view.setUint32(12, tick, true)
    this.commit(coords, this.seq + 1)
    if (mode === SNAP) this.older.set(coords)
    return buffer.slice(0, length)
  }
  decode(buffer) {
    const view = new DataView(buffer)
    const mode = view.getUint8(1)
    const seq = view.getUint32(4, true)
    const base = view.getUint32(8, true)
    this.tick=view.getUint32(12,true)
    if (view.getUint8(0) !== 1 || view.getUint16(2,true) !== this.count || mode > BLOCK) throw Error('位置包格式不匹配')
    if (seq <= this.seq || (mode === SNAP ? base !== 0xffffffff : base !== this.seq || seq !== base + 1)) throw Error('位置包基线失效')
    const coords = new Uint16Array(this.count * 2)
    if (mode === BLOCK) {
      unpackBlocks(view, coords, this.last)
      this.commit(coords, seq)
      return coords
    }
    let cursor = HEADER * 2
    const get = () => {
      const value = view.getUint8(cursor >> 1)
      return cursor++ & 1 ? value & 15 : value >> 4
    }
    let run = 0
    for (let pos = 0; pos < coords.length; pos += 2) {
      let east, south
      if (mode === SNAP) {
        east = view.getUint16(HEADER + pos * 2, true)
        south = view.getUint16(HEADER + pos * 2 + 2, true)
      } else if (mode === STEP) {
        east = this.last[pos] + view.getInt8(HEADER + pos)
        south = this.last[pos+1] + view.getInt8(HEADER + pos + 1)
      } else {
        east = this.last[pos] * 2 - this.older[pos]
        south = this.last[pos+1] * 2 - this.older[pos+1]
        if (run) run--
        else {
          const token = get()
          if (token <= 8) {
            east += Math.floor(token / 3) - 1
            south += token % 3 - 1
          } else if (token === 9) run = get() * 16 + get()
          else if (token === 10) {
            east += get() << 28 >> 28
            south += get() << 28 >> 28
          } else if (token === 11) {
            east += (get() * 16 + get()) << 24 >> 24
            south += (get() * 16 + get()) << 24 >> 24
          } else if (token === 12) {
            east = get() * 4096 + get() * 256 + get() * 16 + get()
            south = get() * 4096 + get() * 256 + get() * 16 + get()
          } else if (token === 13) {
            east = this.last[pos]
            south = this.last[pos+1]
          } else if (token === 14) run = get() + 2
          else if (token === 15) {
            const packed = get() * 256 + get() * 16 + get()
            east += packed << 20 >> 26
            south += packed << 26 >> 26
          }
        }
      }
      if (east < 0 || east > 65535 || south < 0 || south > 65535) throw Error('位置超出区间')
      coords[pos] = east
      coords[pos+1] = south
    }
    const expected = mode === PREDICT ? Math.ceil(cursor / 2) : HEADER + this.count * (mode === STEP ? 2 : 4)
    if (run || expected !== buffer.byteLength) throw Error('位置包长度错误')
    this.commit(coords, seq)
    if (mode === SNAP) this.older.set(coords)
    return coords
  }
}
