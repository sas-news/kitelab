import { createDefaultWorldStorageImplementation } from '@xrift/world-components'
import { describe, expect, it } from 'vitest'
import { EACH, fetchPhotos, fetchWhole, LARGEST, PLACES_ON_BOARD, putUp, readPhoto, SMALL, takeDown, toBytes, toText } from '../../src/photos'

const jpeg = (size: number, salt = 0) => { const b = new Uint8Array(size).map((_, i) => (i * 31 + salt) & 255); b[0] = 0xff; b[1] = 0xd8; return b }
const kay = { id: 'kay', name: 'Kay' }

describe('the photo board', () => {
  it('turns bytes into text and back, as everybody else does', () => {
    for (const n of [1, 2, 3, 100, 101]) { const b = jpeg(n + 2); expect(toText(b)).toBe(Buffer.from(b).toString('base64')); expect(toBytes(toText(b))).toEqual(b) }
    expect(toBytes('no!')).toBeNull()
  })
  it('gives back the largest picture whole', async () => {
    const storage = createDefaultWorldStorageImplementation(), whole = jpeg(LARGEST, 7)
    const { photo } = await putUp(storage, kay, whole, jpeg(SMALL), 5)
    expect(await fetchPhotos(storage)).toEqual([photo])
    expect(await fetchWhole(storage, photo)).toEqual(whole)
  })
  it('keeps only a few of each player, and clears away the rest', async () => {
    const storage = createDefaultWorldStorageImplementation(), seqs: number[] = []
    for (let i = 0; i < EACH + 2; i += 1) seqs.push((await putUp(storage, kay, jpeg(300), jpeg(200), i)).photo.seq)
    expect((await fetchPhotos(storage)).map((p) => p.seq)).toEqual(seqs.slice(-EACH).reverse())
    expect((await storage.shared.list()).length).toBe(1 + EACH * 3)
  })
  it('never grows beyond its places, and the newest stay', async () => {
    const storage = createDefaultWorldStorageImplementation()
    for (let i = 0; i < PLACES_ON_BOARD + 9; i += 1) { await storage.player.delete('photos'); await putUp(storage, { id: `p${i}`, name: '' }, jpeg(300), jpeg(200), i) }
    const list = await fetchPhotos(storage)
    expect(list).toHaveLength(PLACES_ON_BOARD)
    expect(list[0]!.by).toBe(`p${PLACES_ON_BOARD + 8}`)
    expect((await storage.shared.list()).length).toBe(1 + PLACES_ON_BOARD * 3)
  })
  it('takes down only what is meant', async () => {
    const storage = createDefaultWorldStorageImplementation(), { photo } = await putUp(storage, kay, jpeg(300), jpeg(200), 1)
    await takeDown(storage, photo.seq, 'somebody else')
    await takeDown(storage, photo.seq + PLACES_ON_BOARD, 'kay')
    expect(await fetchPhotos(storage)).toHaveLength(1)
    await takeDown(storage, photo.seq, 'kay')
    expect(await fetchPhotos(storage)).toHaveLength(0)
  })
  it('believes nothing that could not be a picture', () => {
    const good = { seq: 3, by: 'a', name: 'b', at: 1, thumb: '' }
    expect(readPhoto(good, 3)).toEqual(good)
    for (const bad of [null, 'x', { ...good, seq: 4 }, { ...good, seq: 'NaN' }, { ...good, name: {} }, { ...good, at: Infinity }, { ...good, thumb: 'A'.repeat(99_999) }]) expect(readPhoto(bad, 3)).toBeNull()
  })
})
