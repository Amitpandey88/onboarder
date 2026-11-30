import * as zlib from 'node:zlib';
const { deflateSync, crc32 } = zlib;
const digits = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
    '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];
function chunk(type, data) {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(data.length);
    header.write(type, 4);
    const checksum = Buffer.alloc(4);
    const name = header.subarray(4);
    // crc32 was added after Node 20. Use the PNG polynomial on older runtimes.
    let crc = 0xffffffff;
    if (!crc32)
        for (const bytes of [name, data])
            for (const byte of bytes) {
                crc ^= byte;
                for (let bit = 0; bit < 8; bit++)
                    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
            }
    checksum.writeUInt32BE(crc32 ? crc32(data, crc32(name)) : (crc ^ 0xffffffff) >>> 0);
    return Buffer.concat([header, data, checksum]);
}
/** Render the strongest directed folder connections, with labels keyed to the caption. */
export function telegramGraph(folderEdges) {
    const edges = [...folderEdges].sort((a, b) => b.count - a.count).slice(0, 6);
    if (!edges.length)
        return null;
    const folders = [...new Set(edges.flatMap(edge => [edge.from, edge.to]))];
    const width = 420, height = 18 + edges.length * 51;
    const stride = width * 3 + 1;
    const pixels = Buffer.alloc(stride * height, 248);
    const ink = [31, 65, 56], green = [83, 143, 116], pale = [218, 235, 222];
    function rect(x, y, w, h, color) {
        for (let row = y; row < y + h; row++)
            for (let col = x; col < x + w; col++) {
                pixels.set(color, row * stride + col * 3 + 1);
            }
    }
    function number(value, center, y) {
        const text = String(value);
        const start = center - (text.length * 16 - 4) / 2;
        [...text].forEach((digit, i) => [...digits[Number(digit)]].forEach((pixel, j) => {
            if (pixel === '1')
                rect(start + i * 16 + (j % 3) * 4, y + Math.floor(j / 3) * 4, 4, 4, ink);
        }));
    }
    for (let y = 0; y < height; y++)
        pixels[y * stride] = 0;
    edges.forEach(({ from, to, count }, row) => {
        const y = 14 + row * 51;
        rect(16, y, 62, 37, pale);
        rect(342, y, 62, 37, pale);
        rect(88, y + 27, 242, 3, green);
        for (let i = 0; i < 8; i++)
            rect(326 + i, y + 21 + i, 1, 15 - i * 2, green);
        number(folders.indexOf(from) + 1, 47, y + 8);
        number(folders.indexOf(to) + 1, 373, y + 8);
        number(Math.min(count, 999999), 210, y + 3);
    });
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 2;
    return {
        png: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]),
        caption: ['Folder dependencies · strongest connections', 'Numbers over the arrows count imports.', ...folders.map((folder, i) => (i + 1) + '  ' + (folder || '(root)').slice(-50))].join('\n'),
    };
}
//# sourceMappingURL=telegramGraph.js.map