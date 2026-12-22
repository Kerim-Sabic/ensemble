import type { Ctx } from './ctx'
import { mediaRecord, shortenedReceipt } from '../../src/main/providers/codex-media'

// The activity limit can fall inside a field name, between items or inside a data block.
// The client keeps both ends of the record. The missing middle is never evidence.
export default async function mediaReceipts({ check, same }: Ctx): Promise<void> {
  const cut = '…1000000 chars truncated…'
  const label = (text: string) => ({ type: 'text', text })
  const frame = (at: number) => [label('Frame at ' + at + ' seconds.'), { type: 'image', data: 'aW1hZ2U=' }]
  const sound = (start: number, end: number) => [label('Audio [' + start + 's, ' + end + 's]'), { type: 'audio', data: 'c291bmQ=' }]
  const header = JSON.stringify({ window_seconds: [0, 30], next_cursor: 'private-cursor', frame_count: 12 })
  const start = [label(header), ...frame(2.4), ...sound(0, 10)]
  const end = [...frame(2.767), ...sound(20, 30)]
  const broken = (before: object[], after: object[], join: string, extra = '') => {
    const prefix = JSON.stringify({ content: before }).slice(0, -2)
    return mediaRecord([label(prefix + ',' + join + ',' + JSON.stringify(after).slice(1, -1) + '],"isError":false' + extra + '}')])
  }
  const brokenField = '{"type":"image","data":"aW1h' + cut + 'type":"audio","data":"c291bmQ="}'
  const both = broken(start, end, brokenField)
  same('a cut across fields keeps the two intact picture labels', both.pictureTimes, [2.4, 2.767])
  same('a cut across fields keeps both sound labels without bridging the middle', both.soundTimes, [[0, 10], [20, 30]])
  check('the page header still controls frame count and pagination', both.images === 12 && both.header === header && !both.partialImages)
  check('the activity summary has no cursor, media bytes or claimed missing sound', both.sound === 2 &&
    /at least 2 audio/.test(shortenedReceipt(both)) && !/private|c291|aW1h|truncated/.test(shortenedReceipt(both)))
  const split = broken([...start, label('Frame at 12 seconds.')], [frame(24)[1], ...end], cut)
  same('a timestamp cannot reach across an omission to an unrelated block', split.pictureTimes, [2.4, 2.767])
  const tail = broken([label(header)], end, '{"type":"' + cut + 'bad')
  same('an intact tail can supply the only sound label in a shortened result', tail.soundTimes, [[20, 30]])
  const onlyStart = mediaRecord([label(JSON.stringify({ content: start }).slice(0, -2) + ',{"type":"au' + cut + 'tail')])
  same('intact pairs survive an unreadable remainder', onlyStart.pictureTimes, [2.4])
  same('unreadable tails cannot contribute more sound', onlyStart.soundTimes, [[0, 10]])
  const shown = mediaRecord([label(JSON.stringify({ content: [label(header), ...frame(1), label('Frame at 2 seconds.'),
    { type: 'image', data: 'data' + cut + 'other' }, ...frame(3)] }))])
  same('a label on the cut block itself stays unverified', shown.pictureTimes, [1, 3])
  const noPair = broken([label(header), label('Audio [0s, 20s]')], [sound(10, 20)[1], label('Frame at 14 seconds.')], cut)
  check('an unpaired label never supplies a timestamp', !noPair.soundTimes && !noPair.pictureTimes)
  const nested = broken([label(header)], [label(JSON.stringify(end))], cut, ',"details":{"content":' + JSON.stringify(end) + '}')
  check('a media-shaped string or extra field cannot provide a label', !nested.pictureTimes && !nested.soundTimes)
  const error = mediaRecord([label(JSON.stringify({ content: start }).slice(0, -2) + ',"' + cut + 'bad],"isError":true}')])
  check('a partial error cannot advance the timeline', error.failed && !error.images && !error.sound && !error.header)

  // Exercise cuts through keys, punctuation, data, types and labels. Some cuts yield
  // perfectly valid JSON that joins items from different places in the recording.
  const pairs = [frame(1), sound(2, 3), frame(3), sound(4, 5), frame(5)]
  const blocks = pairs.map(([tag, data]) => [tag, { ...data, mimeType: data.type === 'image' ? 'image/png' : 'audio/wav' }])
  const source = JSON.stringify({ content: [label(header), ...blocks.flat()], isError: false })
  const ranges = blocks.map(pair => {
    const value = JSON.stringify(pair).slice(1, -1)
    const start = source.indexOf(value)
    return { start, end: start + value.length }
  })
  let cuts = 0, invented = 0, lost = 0
  for (let left = ranges[0].start; left < source.length - 18; left += 2) {
    for (let right = left + 1; right < source.length - 18; right += 3) {
      const record = mediaRecord([label(source.slice(0, left) + cut + source.slice(right))])
      const got = [...record.pictureTimes || [], ...(record.soundTimes || []).map(([a]) => a)]
      ranges.forEach(({ start, end }, i) => {
        const intact = right <= start || left >= end
        if (got.includes(i + 1) && !intact) invented++
        if (!got.includes(i + 1) && intact) lost++
      })
      cuts++
    }
  }
  check('the omission sweep exercised over 20,000 distinct cuts', cuts > 20000)
  same('no timestamps attached to damaged pairs in the omission sweep', invented, 0)
  same('every intact timestamp pair retained in the omission sweep', lost, 0)
}
