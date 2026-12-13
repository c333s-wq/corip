'use strict'
// Lists and optionally extracts the files inside a UnityWebData archive.
const fs = require('node:fs')
const path = require('node:path')

const input = process.argv[2]
const outDir = process.argv[3]
const data = fs.readFileSync(path.resolve(input))
if (data.toString('utf8', 0, 16) !== 'UnityWebData1.0\0') throw Error('Not UnityWebData')
let offset = 16
const headerEnd = data.readUInt32LE(offset)
offset += 4
const entries = []
while (offset < headerEnd) {
  const start = data.readUInt32LE(offset)
  const end = data.readUInt32LE(offset + 4)
  const nameLength = data.readUInt32LE(offset + 8)
  const name = data.toString('utf8', offset + 12, offset + 12 + nameLength)
  entries.push({name, start, end})
  offset += 12 + nameLength
}
for (const entry of entries) {
  console.log(entry.name, entry.end - entry.start)
  if (outDir) {
    const target = path.join(path.resolve(outDir), entry.name)
    fs.mkdirSync(path.dirname(target), {recursive: true})
    fs.writeFileSync(target, data.subarray(entry.start, entry.end))
  }
}
