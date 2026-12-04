import { describe, expect, it } from 'vitest'
import { noteRecords, seenRecord } from './seenRecords'

describe('seenRecords', () => {
  it('keeps records from profile rows, summaries, and the pinned record, without anyone’s copy', () => {
    noteRecords({
      rows: [
        {
          key: '1:2',
          value: JSON.stringify({ id: 10, title: 'Blue', artist: 'Joni Mitchell', year: 1971, cover: 'c.jpg', copy: { rating: 5 } }),
          updatedAt: 1,
        },
      ],
      more: false,
    })
    noteRecords({ pinned: { id: 20, title: 'Aja', artist: 'Steely Dan', thumb: 't.jpg' } })
    noteRecords({ value: JSON.stringify({ topRecords: [{ item: { id: 10, title: 'Blue', artist: 'Joni Mitchell', thumb: 'b.jpg' } }] }) })

    expect(seenRecord(10)).toEqual({ id: 10, title: 'Blue', artist: 'Joni Mitchell', year: 1971, cover: 'c.jpg', thumb: 'b.jpg' })
    expect(seenRecord(20)).toEqual({ id: 20, title: 'Aja', artist: 'Steely Dan', thumb: 't.jpg' })
    expect(seenRecord(30)).toBeUndefined()
  })
})
